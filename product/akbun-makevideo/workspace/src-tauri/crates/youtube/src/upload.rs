//! The resumable upload.
//!
//! One request opens a session and gets back an address; the file then goes
//! to that address a chunk at a time. Chunks are what make progress, cancel
//! and resume possible: after a dropped connection the app asks the session
//! how much arrived and carries on from there instead of starting over.

use crate::oauth::{self, Client};
use crate::{google_error, Endpoints};
use serde::{Deserialize, Serialize};
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Chunks must be a multiple of 256 KiB, except the last.
pub const CHUNK_UNIT: usize = 256 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Privacy {
    #[default]
    Private,
    Unlisted,
    Public,
}

impl Privacy {
    pub fn as_str(self) -> &'static str {
        match self {
            Privacy::Private => "private",
            Privacy::Unlisted => "unlisted",
            Privacy::Public => "public",
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Metadata {
    pub title: String,
    pub description: String,
    pub tags: Vec<String>,
    pub privacy: Privacy,
    pub made_for_kids: bool,
    /// YouTube's disclosure for altered or synthetic content, which is what
    /// footage from a video generation model is.
    pub synthetic_media: bool,
}

impl Metadata {
    /// YouTube's own limits, checked here so a mistake is a message before
    /// the upload rather than a 400 after it.
    pub fn validate(&self) -> Result<(), String> {
        let title = self.title.trim();
        if title.is_empty() {
            return Err("Enter a title.".into());
        }
        if title.chars().count() > 100 {
            return Err("The title is over 100 characters.".into());
        }
        if self.description.chars().count() > 5000 {
            return Err("The description is over 5,000 characters.".into());
        }
        if title.contains(['<', '>']) || self.description.contains(['<', '>']) {
            return Err("YouTube does not accept < or > in a title or description.".into());
        }
        // A tag with a space is quoted by YouTube, and the quotes count.
        let tags: usize = self
            .clean_tags()
            .iter()
            .map(|tag| tag.chars().count() + if tag.contains(' ') { 2 } else { 0 })
            .sum::<usize>()
            + self.clean_tags().len().saturating_sub(1);
        if tags > 500 {
            return Err("The tags are over 500 characters in total.".into());
        }
        Ok(())
    }

    fn clean_tags(&self) -> Vec<String> {
        let mut seen = Vec::<String>::new();
        for tag in &self.tags {
            let tag = tag.trim();
            if !tag.is_empty() && !seen.iter().any(|kept| kept == tag) {
                seen.push(tag.to_string());
            }
        }
        seen
    }

    /// The `snippet,status` body of `videos.insert`. The privacy is always
    /// written: left out, YouTube's default is public.
    pub fn body(&self) -> serde_json::Value {
        serde_json::json!({
            "snippet": {
                "title": self.title.trim(),
                "description": self.description,
                "tags": self.clean_tags(),
                // People & Blogs, the category YouTube Studio starts on.
                "categoryId": "22",
            },
            "status": {
                "privacyStatus": self.privacy.as_str(),
                "selfDeclaredMadeForKids": self.made_for_kids,
                "containsSyntheticMedia": self.synthetic_media,
            },
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Uploaded {
    pub id: String,
    /// What YouTube says the video is, which can differ from what was asked.
    pub privacy: String,
}

#[derive(Debug, PartialEq, Eq)]
pub enum UploadError {
    Cancelled,
    Failed(String),
}

impl From<String> for UploadError {
    fn from(message: String) -> Self {
        UploadError::Failed(message)
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Options {
    pub chunk_size: usize,
    /// How many times in a row one chunk may fail before giving up.
    pub retries: u32,
    /// The first wait before a retry; it doubles each time.
    pub retry_delay: Duration,
}

impl Default for Options {
    fn default() -> Self {
        Options {
            chunk_size: 32 * CHUNK_UNIT,
            retries: 5,
            retry_delay: Duration::from_secs(1),
        }
    }
}

/// An access token for one channel, renewed from its refresh token shortly
/// before it runs out. A long upload outlives the hour a token lasts.
pub struct Auth {
    client: Client,
    refresh_token: String,
    access: Option<(String, Instant)>,
}

impl Auth {
    pub fn new(client: Client, refresh_token: impl Into<String>) -> Self {
        Auth {
            client,
            refresh_token: refresh_token.into(),
            access: None,
        }
    }

    pub async fn token(&mut self, http: &reqwest::Client, endpoints: &Endpoints) -> Result<String, String> {
        if let Some((token, expires)) = &self.access {
            if Instant::now() + Duration::from_secs(300) < *expires {
                return Ok(token.clone());
            }
        }
        let tokens = oauth::refresh(http, endpoints, &self.client, &self.refresh_token).await?;
        self.access = Some((
            tokens.access_token.clone(),
            Instant::now() + Duration::from_secs(tokens.expires_in),
        ));
        Ok(tokens.access_token)
    }

    fn forget(&mut self) {
        self.access = None;
    }
}

fn content_type(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("mp4" | "m4v") => "video/mp4",
        Some("mov") => "video/quicktime",
        Some("webm") => "video/webm",
        Some("mkv") => "video/x-matroska",
        _ => "video/*",
    }
}

/// `Range: bytes=0-N` says bytes 0 through N arrived, so the next is N + 1.
/// No header means nothing arrived.
fn next_offset(range: Option<&str>) -> u64 {
    range
        .and_then(|value| value.trim().strip_prefix("bytes=0-"))
        .and_then(|end| end.parse::<u64>().ok())
        .map(|end| end + 1)
        .unwrap_or(0)
}

fn uploaded(body: &str) -> Result<Uploaded, String> {
    let parsed: serde_json::Value = serde_json::from_str(body).unwrap_or_default();
    let id = parsed["id"].as_str().unwrap_or("");
    if id.is_empty() {
        return Err("YouTube accepted the file but returned no video id".into());
    }
    Ok(Uploaded {
        id: id.to_string(),
        privacy: parsed["status"]["privacyStatus"].as_str().unwrap_or("").to_string(),
    })
}

enum Sent {
    /// The session has this many bytes.
    Progress(u64),
    Done(Uploaded),
    /// Worth another try: no answer, or 500, 502, 503, 504.
    Retry(String),
    /// The access token ran out mid-upload.
    Unauthorized,
}

async fn put(
    http: &reqwest::Client,
    session: &str,
    token: &str,
    range: String,
    body: Vec<u8>,
) -> Result<Sent, String> {
    let response = match http
        .put(session)
        .header("Authorization", format!("Bearer {token}"))
        .header("Content-Length", body.len())
        .header("Content-Range", range)
        .body(body)
        .send()
        .await
    {
        Ok(response) => response,
        Err(error) => return Ok(Sent::Retry(format!("cannot reach YouTube: {error}"))),
    };
    let status = response.status().as_u16();
    let range = response
        .headers()
        .get("Range")
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    let text = response.text().await.unwrap_or_default();
    match status {
        200 | 201 => uploaded(&text).map(Sent::Done),
        308 => Ok(Sent::Progress(next_offset(range.as_deref()))),
        401 => Ok(Sent::Unauthorized),
        404 => Err("The upload session expired. Start the upload again.".into()),
        500 | 502 | 503 | 504 => Ok(Sent::Retry(google_error(status, &text))),
        _ => Err(google_error(status, &text)),
    }
}

async fn open_session(
    http: &reqwest::Client,
    endpoints: &Endpoints,
    token: &str,
    path: &Path,
    total: u64,
    metadata: &Metadata,
) -> Result<String, String> {
    let response = http
        .post(format!(
            "{}/videos?uploadType=resumable&part=snippet,status",
            endpoints.upload
        ))
        .header("Authorization", format!("Bearer {token}"))
        .header("Content-Type", "application/json; charset=UTF-8")
        .header("X-Upload-Content-Length", total)
        .header("X-Upload-Content-Type", content_type(path))
        .body(metadata.body().to_string())
        .send()
        .await
        .map_err(|error| format!("cannot reach YouTube: {error}"))?;
    let status = response.status().as_u16();
    let location = response
        .headers()
        .get("Location")
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    if status != 200 {
        return Err(google_error(status, &response.text().await.unwrap_or_default()));
    }
    location.ok_or_else(|| "YouTube did not open an upload session".to_string())
}

/// Upload one file. `progress` is called with bytes sent and the total after
/// every chunk; `cancel` is looked at between chunks.
#[allow(clippy::too_many_arguments)]
pub async fn upload(
    http: &reqwest::Client,
    endpoints: &Endpoints,
    auth: &mut Auth,
    path: &Path,
    metadata: &Metadata,
    options: Options,
    cancel: &AtomicBool,
    mut progress: impl FnMut(u64, u64),
) -> Result<Uploaded, UploadError> {
    metadata.validate()?;
    if options.chunk_size == 0 || !options.chunk_size.is_multiple_of(CHUNK_UNIT) {
        return Err("the chunk size must be a multiple of 256 KiB".to_string().into());
    }
    let mut file = std::fs::File::open(path).map_err(|error| format!("cannot open {path:?}: {error}"))?;
    let total = file
        .metadata()
        .map_err(|error| format!("cannot read {path:?}: {error}"))?
        .len();
    if total == 0 {
        return Err(format!("{path:?} is empty").into());
    }
    let cancelled = || cancel.load(Ordering::SeqCst);

    let token = auth.token(http, endpoints).await?;
    if cancelled() {
        return Err(UploadError::Cancelled);
    }
    let session = open_session(http, endpoints, &token, path, total, metadata).await?;
    progress(0, total);

    let mut offset = 0u64;
    let mut failures = 0u32;
    // After a failure the next request asks the session where it is rather
    // than guessing: the chunk may have arrived even though the answer did not.
    let mut ask = false;
    loop {
        if cancelled() {
            return Err(UploadError::Cancelled);
        }
        let token = auth.token(http, endpoints).await?;
        let sent = if ask {
            put(http, &session, &token, format!("bytes */{total}"), Vec::new()).await?
        } else {
            let length = (total - offset).min(options.chunk_size as u64) as usize;
            let mut chunk = vec![0u8; length];
            file.seek(SeekFrom::Start(offset))
                .and_then(|_| file.read_exact(&mut chunk))
                .map_err(|error| format!("cannot read {path:?}: {error}"))?;
            let range = format!("bytes {}-{}/{}", offset, offset + length as u64 - 1, total);
            put(http, &session, &token, range, chunk).await?
        };
        match sent {
            Sent::Done(video) => {
                progress(total, total);
                return Ok(video);
            }
            Sent::Progress(received) => {
                if received > offset {
                    failures = 0;
                } else if !ask {
                    // A chunk was sent and the session is no further on. Sent
                    // again without a limit this would never end.
                    failures += 1;
                    if failures > options.retries {
                        return Err("YouTube is not accepting the file. Start the upload again."
                            .to_string()
                            .into());
                    }
                }
                offset = received.min(total);
                ask = false;
                progress(offset, total);
            }
            Sent::Unauthorized => {
                failures += 1;
                if failures > options.retries {
                    return Err("YouTube stopped accepting the sign in. Connect this channel again."
                        .to_string()
                        .into());
                }
                auth.forget();
            }
            Sent::Retry(message) => {
                failures += 1;
                if failures > options.retries {
                    return Err(message.into());
                }
                let wait = options.retry_delay * 2u32.saturating_pow(failures - 1);
                let until = Instant::now() + wait;
                while Instant::now() < until {
                    if cancelled() {
                        return Err(UploadError::Cancelled);
                    }
                    tokio::time::sleep(Duration::from_millis(50).min(wait)).await;
                }
                ask = true;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn metadata(title: &str) -> Metadata {
        Metadata {
            title: title.into(),
            ..Metadata::default()
        }
    }

    #[test]
    fn limits_are_youtubes() {
        assert!(metadata("ok").validate().is_ok());
        assert!(metadata("  ").validate().is_err());
        assert!(metadata(&"가".repeat(100)).validate().is_ok());
        assert!(metadata(&"가".repeat(101)).validate().is_err());
        assert!(metadata("a < b").validate().is_err());
        let mut long = metadata("ok");
        long.description = "d".repeat(5001);
        assert!(long.validate().is_err());
        long.description = "1 > 0".into();
        assert!(long.validate().is_err());
    }

    #[test]
    fn tags_count_separators_and_quotes() {
        let mut video = metadata("ok");
        // 5 tags of 99 characters and 4 separators: 499.
        video.tags = (0..5).map(|index| format!("{index}{}", "t".repeat(98))).collect();
        assert!(video.validate().is_ok());
        video.tags[0] = format!("a b{}", "t".repeat(96));
        assert!(video.validate().is_err());
    }

    #[test]
    fn body_always_states_the_privacy_and_cleans_tags() {
        let mut video = metadata("  Title  ");
        video.tags = vec![" a ".into(), "".into(), "a".into(), "b".into()];
        let body = video.body();
        assert_eq!(body["snippet"]["title"], "Title");
        assert_eq!(body["snippet"]["tags"], serde_json::json!(["a", "b"]));
        assert_eq!(body["status"]["privacyStatus"], "private");
        assert_eq!(body["status"]["selfDeclaredMadeForKids"], false);
        video.privacy = Privacy::Unlisted;
        video.synthetic_media = true;
        assert_eq!(video.body()["status"]["privacyStatus"], "unlisted");
        assert_eq!(video.body()["status"]["containsSyntheticMedia"], true);
    }

    #[test]
    fn range_header_gives_the_next_byte() {
        assert_eq!(next_offset(Some("bytes=0-262143")), 262144);
        assert_eq!(next_offset(None), 0);
        assert_eq!(next_offset(Some("garbage")), 0);
    }

    #[test]
    fn privacy_reads_from_the_page() {
        let parsed: Metadata = serde_json::from_str(r#"{"title":"t","privacy":"public","madeForKids":true}"#).unwrap();
        assert_eq!(parsed.privacy, Privacy::Public);
        assert!(parsed.made_for_kids);
        assert!(serde_json::from_str::<Metadata>(r#"{"privacy":"everyone"}"#).is_err());
    }
}
