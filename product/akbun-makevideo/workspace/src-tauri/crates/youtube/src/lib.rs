//! Signing in to YouTube and uploading a rendered file.
//!
//! Three parts, each usable on its own:
//!
//! - [`oauth`]: the installed-app sign in. The browser does the signing in and
//!   hands a one-time code to a listener on 127.0.0.1; the app never sees a
//!   password. What comes back is a short-lived access token and a refresh
//!   token to get the next one.
//! - [`accounts`]: the connected channels and which one is the default. One
//!   sign in is one channel — Google asks which channel or brand account on
//!   its own page — so several channels are several entries here.
//! - [`upload`]: the resumable upload, in chunks so it reports progress, can
//!   be cancelled, and picks up where it was after a dropped connection.
//!
//! Every address comes from [`Endpoints`], which is what lets the tests run
//! the real code against a fake server.

pub mod accounts;
pub mod oauth;
pub mod upload;

use std::time::Duration;

/// Where Google is. Tests point these at a local server.
#[derive(Debug, Clone)]
pub struct Endpoints {
    pub auth: String,
    pub token: String,
    pub revoke: String,
    /// Base of the Data API, without a trailing slash.
    pub api: String,
    /// Base of the upload API, without a trailing slash.
    pub upload: String,
}

impl Endpoints {
    pub fn google() -> Self {
        Endpoints {
            auth: "https://accounts.google.com/o/oauth2/v2/auth".into(),
            token: "https://oauth2.googleapis.com/token".into(),
            revoke: "https://oauth2.googleapis.com/revoke".into(),
            api: "https://www.googleapis.com/youtube/v3".into(),
            upload: "https://www.googleapis.com/upload/youtube/v3".into(),
        }
    }
}

/// The HTTP client every call here takes. The timeout is per request, and a
/// request is at most one chunk, so ten minutes only ends a connection that
/// has stopped moving.
pub fn client() -> Result<reqwest::Client, String> {
    // Errors only when a provider is already installed, which is the goal.
    let _ = rustls::crypto::ring::default_provider().install_default();
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(600))
        .user_agent("akbun-makevideo")
        .build()
        .map_err(|error| format!("cannot create the YouTube client: {error}"))
}

/// Percent-encode for a query string or a form body: everything but the
/// RFC 3986 unreserved characters.
pub(crate) fn encode(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                out.push(byte as char)
            }
            other => out.push_str(&format!("%{other:02X}")),
        }
    }
    out
}

pub(crate) fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'%' if index + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[index + 1..index + 3]).unwrap_or("");
                match u8::from_str_radix(hex, 16) {
                    Ok(value) => {
                        out.push(value);
                        index += 3;
                        continue;
                    }
                    Err(_) => out.push(b'%'),
                }
            }
            b'+' => out.push(b' '),
            other => out.push(other),
        }
        index += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub(crate) fn form(pairs: &[(&str, &str)]) -> String {
    pairs
        .iter()
        .map(|(key, value)| format!("{}={}", encode(key), encode(value)))
        .collect::<Vec<_>>()
        .join("&")
}

/// Google's error bodies come in two shapes: OAuth's `error_description` and
/// the Data API's `error.message`. Either is more use to a person than the
/// status code alone.
pub(crate) fn google_error(status: u16, body: &str) -> String {
    let parsed: serde_json::Value = serde_json::from_str(body).unwrap_or_default();
    let detail = parsed["error"]["message"]
        .as_str()
        .or_else(|| parsed["error_description"].as_str())
        .or_else(|| parsed["error"].as_str())
        .unwrap_or("")
        .trim();
    if detail.is_empty() {
        format!("YouTube answered {status}")
    } else {
        format!("YouTube answered {status}: {detail}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encoding_round_trips_what_a_redirect_carries() {
        let text = "4/0Ab_c-d.e~f g+h/한";
        assert_eq!(decode(&encode(text)), text);
        assert_eq!(encode("a b&c=d"), "a%20b%26c%3Dd");
        assert_eq!(decode("a+b%2"), "a b%2");
        assert_eq!(decode("100%"), "100%");
    }

    #[test]
    fn errors_name_what_google_said() {
        assert_eq!(
            google_error(403, r#"{"error":{"code":403,"message":"The request cannot be completed because you have exceeded your quota."}}"#),
            "YouTube answered 403: The request cannot be completed because you have exceeded your quota."
        );
        assert_eq!(
            google_error(400, r#"{"error":"invalid_grant","error_description":"Token has been expired or revoked."}"#),
            "YouTube answered 400: Token has been expired or revoked."
        );
        assert_eq!(google_error(502, "<html>"), "YouTube answered 502");
    }
}
