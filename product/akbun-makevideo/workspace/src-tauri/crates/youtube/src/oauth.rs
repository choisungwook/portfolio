//! The installed-app sign in: authorization code with PKCE over a loopback
//! redirect.
//!
//! The app opens Google's page in the user's own browser and waits on
//! 127.0.0.1 for the redirect that carries a one-time code. The code is
//! exchanged for an access token that lasts about an hour and a refresh token
//! that gets the next one. No password passes through the app, and
//! disconnecting a channel revokes its refresh token at Google.

use crate::{decode, form, google_error, Endpoints};
use base64::Engine;
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Upload, plus read-only so the app can ask which channel it was given.
/// `youtube.upload` alone cannot call `channels.list`.
pub const SCOPES: &str =
    "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly";

pub const CANCELLED: &str = "Sign in cancelled.";

/// The OAuth client the user made in Google Cloud. A desktop client is a
/// public client, so the secret is optional and is sent only when present.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Client {
    pub id: String,
    pub secret: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tokens {
    pub access_token: String,
    /// Absent on a refresh: the one already held stays valid.
    pub refresh_token: Option<String>,
    pub expires_in: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChannelInfo {
    pub id: String,
    pub title: String,
}

fn random_token() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|error| format!("no random source: {error}"))?;
    Ok(base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes))
}

/// The S256 challenge for a verifier.
pub fn challenge(verifier: &str) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

/// What one request to the loopback listener turned out to be.
#[derive(Debug, PartialEq, Eq)]
pub enum Redirect {
    Code(String),
    /// Google sent the user back with an error, e.g. `access_denied`.
    Denied(String),
    /// Not the redirect: a favicon request, or a state that is not ours.
    Ignore,
}

/// Read the first line of an HTTP request (`GET /?code=…&state=… HTTP/1.1`).
pub fn parse_redirect(request_line: &str, expected_state: &str) -> Redirect {
    let mut parts = request_line.split_whitespace();
    if parts.next() != Some("GET") {
        return Redirect::Ignore;
    }
    let target = parts.next().unwrap_or("");
    let Some((path, query)) = target.split_once('?') else {
        return Redirect::Ignore;
    };
    if path != "/" {
        return Redirect::Ignore;
    }
    let mut code = None;
    let mut state = None;
    let mut error = None;
    for pair in query.split('&') {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        match key {
            "code" => code = Some(decode(value)),
            "state" => state = Some(decode(value)),
            "error" => error = Some(decode(value)),
            _ => {}
        }
    }
    // The state is what ties the redirect to the request this app made; a
    // request without ours is somebody else's and is not answered.
    if state.as_deref() != Some(expected_state) {
        return Redirect::Ignore;
    }
    match (code, error) {
        (_, Some(error)) => Redirect::Denied(error),
        (Some(code), None) if !code.is_empty() => Redirect::Code(code),
        _ => Redirect::Ignore,
    }
}

/// One sign in under way: the listener is bound and `url` is ready to open.
pub struct Login {
    listener: TcpListener,
    verifier: String,
    state: String,
    redirect_uri: String,
    pub url: String,
}

impl Login {
    pub fn start(endpoints: &Endpoints, client_id: &str) -> Result<Login, String> {
        if client_id.trim().is_empty() {
            return Err("Enter the OAuth client ID first.".into());
        }
        // Port 0: the system picks a free one. Google accepts any port on the
        // loopback address for a desktop client.
        let listener = TcpListener::bind("127.0.0.1:0")
            .map_err(|error| format!("cannot listen for the sign in: {error}"))?;
        let port = listener
            .local_addr()
            .map_err(|error| format!("cannot listen for the sign in: {error}"))?
            .port();
        let verifier = random_token()?;
        let state = random_token()?;
        let redirect_uri = format!("http://127.0.0.1:{port}");
        let url = format!(
            "{}?{}",
            endpoints.auth,
            form(&[
                ("client_id", client_id.trim()),
                ("redirect_uri", &redirect_uri),
                ("response_type", "code"),
                ("scope", SCOPES),
                ("code_challenge", &challenge(&verifier)),
                ("code_challenge_method", "S256"),
                ("state", &state),
                // Without this Google skips the account and channel choice for
                // someone already signed in, and a second channel could never
                // be added.
                ("prompt", "consent select_account"),
            ])
        );
        Ok(Login {
            listener,
            verifier,
            state,
            redirect_uri,
            url,
        })
    }

    pub fn verifier(&self) -> &str {
        &self.verifier
    }

    pub fn redirect_uri(&self) -> &str {
        &self.redirect_uri
    }

    /// Block until the browser comes back with a code, the user cancels, or
    /// the timeout passes.
    pub fn wait(&self, cancel: &AtomicBool, timeout: Duration) -> Result<String, String> {
        self.listener
            .set_nonblocking(true)
            .map_err(|error| format!("cannot listen for the sign in: {error}"))?;
        let deadline = Instant::now() + timeout;
        loop {
            if cancel.load(Ordering::SeqCst) {
                return Err(CANCELLED.into());
            }
            if Instant::now() >= deadline {
                return Err("Sign in timed out. Try again.".into());
            }
            match self.listener.accept() {
                Ok((stream, _)) => match self.answer(stream) {
                    Redirect::Code(code) => return Ok(code),
                    Redirect::Denied(error) => {
                        return Err(if error == "access_denied" {
                            "Access was not granted.".into()
                        } else {
                            format!("Google refused the sign in: {error}")
                        })
                    }
                    Redirect::Ignore => {}
                },
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(50));
                }
                Err(error) => return Err(format!("cannot listen for the sign in: {error}")),
            }
        }
    }

    fn answer(&self, mut stream: TcpStream) -> Redirect {
        let _ = stream.set_nonblocking(false);
        let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
        let mut buffer = [0u8; 8192];
        let mut length = 0;
        while length < buffer.len() {
            match stream.read(&mut buffer[length..]) {
                Ok(0) | Err(_) => break,
                Ok(read) => {
                    length += read;
                    if buffer[..length].windows(2).any(|pair| pair == b"\r\n") {
                        break;
                    }
                }
            }
        }
        let text = String::from_utf8_lossy(&buffer[..length]);
        let outcome = parse_redirect(text.lines().next().unwrap_or(""), &self.state);
        let (status, message) = match &outcome {
            Redirect::Code(_) => ("200 OK", "Connected. You can close this tab and return to akbun-makevideo."),
            Redirect::Denied(_) => ("200 OK", "Not connected. You can close this tab and return to akbun-makevideo."),
            Redirect::Ignore => ("404 Not Found", "Nothing here."),
        };
        let body = format!(
            "<!doctype html><meta charset=\"utf-8\"><title>akbun-makevideo</title>\
             <body style=\"font:16px system-ui;margin:4rem auto;max-width:28rem\">{message}</body>"
        );
        let _ = stream.write_all(
            format!(
                "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            )
            .as_bytes(),
        );
        outcome
    }
}

async fn token_request(
    http: &reqwest::Client,
    endpoints: &Endpoints,
    body: String,
) -> Result<Tokens, String> {
    let response = http
        .post(&endpoints.token)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .await
        .map_err(|error| format!("cannot reach Google: {error}"))?;
    let status = response.status().as_u16();
    let text = response
        .text()
        .await
        .map_err(|error| format!("cannot read Google's answer: {error}"))?;
    if status != 200 {
        return Err(google_error(status, &text));
    }
    let parsed: serde_json::Value =
        serde_json::from_str(&text).map_err(|_| "Google's token answer was not JSON".to_string())?;
    let access_token = parsed["access_token"]
        .as_str()
        .filter(|token| !token.is_empty())
        .ok_or("Google's answer had no access token")?
        .to_string();
    Ok(Tokens {
        access_token,
        refresh_token: parsed["refresh_token"].as_str().map(str::to_string),
        expires_in: parsed["expires_in"].as_u64().unwrap_or(3600),
    })
}

fn with_secret<'a>(mut pairs: Vec<(&'a str, &'a str)>, client: &'a Client) -> String {
    if !client.secret.trim().is_empty() {
        pairs.push(("client_secret", client.secret.trim()));
    }
    form(&pairs)
}

pub async fn exchange_code(
    http: &reqwest::Client,
    endpoints: &Endpoints,
    client: &Client,
    code: &str,
    verifier: &str,
    redirect_uri: &str,
) -> Result<Tokens, String> {
    let body = with_secret(
        vec![
            ("grant_type", "authorization_code"),
            ("code", code),
            ("code_verifier", verifier),
            ("client_id", client.id.trim()),
            ("redirect_uri", redirect_uri),
        ],
        client,
    );
    token_request(http, endpoints, body).await
}

pub async fn refresh(
    http: &reqwest::Client,
    endpoints: &Endpoints,
    client: &Client,
    refresh_token: &str,
) -> Result<Tokens, String> {
    let body = with_secret(
        vec![
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh_token),
            ("client_id", client.id.trim()),
        ],
        client,
    );
    token_request(http, endpoints, body).await.map_err(|error| {
        // The one failure a person can act on: the grant is gone (revoked, or
        // the seven days of a consent screen left in Testing have passed).
        if error.contains("400") || error.contains("401") {
            format!("{error}. Connect this channel again.")
        } else {
            error
        }
    })
}

/// Tell Google to forget a token. Best effort: the caller removes its own
/// copy whether or not this succeeds.
pub async fn revoke(http: &reqwest::Client, endpoints: &Endpoints, token: &str) -> Result<(), String> {
    let response = http
        .post(&endpoints.revoke)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(form(&[("token", token)]))
        .send()
        .await
        .map_err(|error| format!("cannot reach Google: {error}"))?;
    match response.status().as_u16() {
        200 => Ok(()),
        status => Err(google_error(status, &response.text().await.unwrap_or_default())),
    }
}

/// The channel an access token speaks for. One authorization is one channel:
/// the user chose it on Google's page.
pub async fn my_channel(
    http: &reqwest::Client,
    endpoints: &Endpoints,
    access_token: &str,
) -> Result<ChannelInfo, String> {
    let response = http
        .get(format!("{}/channels?part=snippet&mine=true", endpoints.api))
        .header("Authorization", format!("Bearer {access_token}"))
        .send()
        .await
        .map_err(|error| format!("cannot reach YouTube: {error}"))?;
    let status = response.status().as_u16();
    let text = response
        .text()
        .await
        .map_err(|error| format!("cannot read YouTube's answer: {error}"))?;
    if status != 200 {
        return Err(google_error(status, &text));
    }
    let parsed: serde_json::Value = serde_json::from_str(&text).unwrap_or_default();
    let item = &parsed["items"][0];
    let id = item["id"].as_str().unwrap_or("");
    if id.is_empty() {
        return Err("This Google account has no YouTube channel. Create one on youtube.com first.".into());
    }
    Ok(ChannelInfo {
        id: id.to_string(),
        title: item["snippet"]["title"].as_str().unwrap_or(id).to_string(),
    })
}

/// The program that opens a URL in the default browser on this system.
pub fn browser_command(url: &str) -> (&'static str, Vec<String>) {
    if cfg!(target_os = "macos") {
        ("open", vec![url.to_string()])
    } else if cfg!(target_os = "windows") {
        ("rundll32", vec!["url.dll,FileProtocolHandler".into(), url.to_string()])
    } else {
        ("xdg-open", vec![url.to_string()])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::encode;

    #[test]
    fn challenge_matches_the_rfc_7636_example() {
        assert_eq!(
            challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }

    #[test]
    fn redirect_needs_our_state() {
        assert_eq!(
            parse_redirect("GET /?state=s1&code=4%2F0abc&scope=x HTTP/1.1", "s1"),
            Redirect::Code("4/0abc".into())
        );
        assert_eq!(parse_redirect("GET /?state=other&code=abc HTTP/1.1", "s1"), Redirect::Ignore);
        assert_eq!(parse_redirect("GET /?code=abc HTTP/1.1", "s1"), Redirect::Ignore);
        assert_eq!(parse_redirect("GET /favicon.ico HTTP/1.1", "s1"), Redirect::Ignore);
        assert_eq!(parse_redirect("POST /?state=s1&code=abc HTTP/1.1", "s1"), Redirect::Ignore);
        assert_eq!(
            parse_redirect("GET /?error=access_denied&state=s1 HTTP/1.1", "s1"),
            Redirect::Denied("access_denied".into())
        );
    }

    #[test]
    fn login_url_carries_pkce_and_asks_which_channel() {
        let login = Login::start(&Endpoints::google(), " client-1 ").unwrap();
        assert!(login.url.starts_with("https://accounts.google.com/o/oauth2/v2/auth?client_id=client-1&"));
        assert!(login.url.contains(&format!("code_challenge={}", challenge(login.verifier()))));
        assert!(login.url.contains("code_challenge_method=S256"));
        assert!(login.url.contains("prompt=consent%20select_account"));
        assert!(login.url.contains(&format!("redirect_uri={}", encode(login.redirect_uri()))));
        assert!(login.redirect_uri().starts_with("http://127.0.0.1:"));
        assert!(Login::start(&Endpoints::google(), "  ").is_err());
    }

    #[test]
    fn two_logins_do_not_share_secrets() {
        let first = Login::start(&Endpoints::google(), "c").unwrap();
        let second = Login::start(&Endpoints::google(), "c").unwrap();
        assert_ne!(first.verifier(), second.verifier());
        assert_ne!(first.state, second.state);
        assert!(first.verifier().len() >= 43);
    }
}
