//! The sign in and the upload, run for real against a local stand-in for
//! Google. Nothing here leaves the machine.

use makevideo_youtube::accounts::Accounts;
use makevideo_youtube::oauth::{self, Client, Login};
use makevideo_youtube::upload::{self, Auth, Metadata, Options, UploadError, CHUNK_UNIT};
use makevideo_youtube::Endpoints;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

#[derive(Debug, Clone)]
struct Request {
    method: String,
    target: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

struct Response {
    status: u16,
    headers: Vec<(String, String)>,
    body: String,
}

fn respond(status: u16, body: &str) -> Response {
    Response {
        status,
        headers: Vec::new(),
        body: body.to_string(),
    }
}

impl Response {
    fn header(mut self, name: &str, value: &str) -> Self {
        self.headers.push((name.to_string(), value.to_string()));
        self
    }
}

fn read_request(stream: &mut TcpStream) -> Option<Request> {
    let mut bytes = Vec::new();
    let mut buffer = [0u8; 65536];
    let head_end = loop {
        let read = stream.read(&mut buffer).ok()?;
        if read == 0 {
            return None;
        }
        bytes.extend_from_slice(&buffer[..read]);
        if let Some(index) = bytes.windows(4).position(|window| window == b"\r\n\r\n") {
            break index + 4;
        }
    };
    let head = String::from_utf8_lossy(&bytes[..head_end]).to_string();
    let mut lines = head.lines();
    let mut first = lines.next()?.split_whitespace();
    let method = first.next()?.to_string();
    let target = first.next()?.to_string();
    let headers: HashMap<String, String> = lines
        .filter_map(|line| line.split_once(':'))
        .map(|(name, value)| (name.trim().to_ascii_lowercase(), value.trim().to_string()))
        .collect();
    let length: usize = headers.get("content-length").and_then(|value| value.parse().ok()).unwrap_or(0);
    let mut body = bytes[head_end..].to_vec();
    while body.len() < length {
        let read = stream.read(&mut buffer).ok()?;
        if read == 0 {
            break;
        }
        body.extend_from_slice(&buffer[..read]);
    }
    Some(Request {
        method,
        target,
        headers,
        body,
    })
}

/// Every request a stand-in server was sent, in order.
type Seen = Arc<Mutex<Vec<Request>>>;

/// A server on a free port that answers every request with `handler` and
/// remembers what it was asked.
fn serve(handler: impl Fn(&Request, usize) -> Response + Send + 'static) -> (String, Seen) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let seen = Arc::new(Mutex::new(Vec::new()));
    let log = Arc::clone(&seen);
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let Some(request) = read_request(&mut stream) else { continue };
            let index = {
                let mut log = log.lock().unwrap();
                log.push(request.clone());
                log.len() - 1
            };
            let response = handler(&request, index);
            let mut head = format!(
                "HTTP/1.1 {} X\r\nContent-Length: {}\r\nConnection: close\r\n",
                response.status,
                response.body.len()
            );
            for (name, value) in &response.headers {
                head.push_str(&format!("{name}: {value}\r\n"));
            }
            let _ = stream.write_all(format!("{head}\r\n{}", response.body).as_bytes());
        }
    });
    (base, seen)
}

fn endpoints(base: &str) -> Endpoints {
    Endpoints {
        auth: format!("{base}/auth"),
        token: format!("{base}/token"),
        revoke: format!("{base}/revoke"),
        api: format!("{base}/youtube/v3"),
        upload: format!("{base}/upload/youtube/v3"),
    }
}

fn client() -> Client {
    Client {
        id: "client-1".into(),
        secret: "shh".into(),
    }
}

fn form(body: &[u8]) -> HashMap<String, String> {
    String::from_utf8_lossy(body)
        .split('&')
        .filter_map(|pair| pair.split_once('='))
        .map(|(key, value)| (key.to_string(), value.replace("%3A", ":").replace("%2F", "/")))
        .collect()
}

const TOKEN: &str = r#"{"access_token":"at-1","expires_in":3599,"refresh_token":"rt-1","token_type":"Bearer"}"#;

/// What Google does for this app: token endpoint, channel lookup, and an
/// upload session that keeps what it is sent. `fail_chunk` makes that chunk
/// request (by count) lose its answer once, after the bytes have landed.
fn google(fail_chunk: Option<usize>, expire_token_at_chunk: Option<usize>) -> (String, Seen, Arc<Mutex<Vec<u8>>>) {
    let stored = Arc::new(Mutex::new(Vec::<u8>::new()));
    let store = Arc::clone(&stored);
    let chunks = Arc::new(Mutex::new(0usize));
    let base_slot = Arc::new(Mutex::new(String::new()));
    let base_for_handler = Arc::clone(&base_slot);
    let (base, seen) = serve(move |request, _| {
        let path = request.target.split('?').next().unwrap_or("");
        match (request.method.as_str(), path) {
            ("POST", "/token") => respond(200, TOKEN),
            ("POST", "/revoke") => respond(200, "{}"),
            ("GET", "/youtube/v3/channels") => respond(
                200,
                r#"{"items":[{"id":"UC-brand","snippet":{"title":"Brand channel"}}]}"#,
            ),
            ("POST", "/upload/youtube/v3/videos") => respond(200, "").header(
                "Location",
                &format!("{}/session/1", base_for_handler.lock().unwrap()),
            ),
            ("PUT", "/session/1") => {
                let range = request.headers.get("content-range").cloned().unwrap_or_default();
                let total: usize = range.rsplit('/').next().unwrap().parse().unwrap();
                let mut store = store.lock().unwrap();
                if !range.starts_with("bytes */") {
                    let count = {
                        let mut chunks = chunks.lock().unwrap();
                        *chunks += 1;
                        *chunks
                    };
                    if expire_token_at_chunk == Some(count) {
                        return respond(401, r#"{"error":{"message":"Invalid Credentials"}}"#);
                    }
                    let start: usize = range
                        .trim_start_matches("bytes ")
                        .split('-')
                        .next()
                        .unwrap()
                        .parse()
                        .unwrap();
                    assert_eq!(start, store.len(), "a chunk must start where the last one ended");
                    store.extend_from_slice(&request.body);
                    if fail_chunk == Some(count) {
                        return respond(503, "");
                    }
                }
                if store.len() == total {
                    respond(200, r#"{"id":"vid123","status":{"privacyStatus":"private"}}"#)
                } else if store.is_empty() {
                    respond(308, "")
                } else {
                    respond(308, "").header("Range", &format!("bytes=0-{}", store.len() - 1))
                }
            }
            _ => respond(404, r#"{"error":{"message":"no such thing"}}"#),
        }
    });
    *base_slot.lock().unwrap() = base.clone();
    (base, seen, stored)
}

fn video(dir: &tempfile::TempDir, size: usize) -> (std::path::PathBuf, Vec<u8>) {
    let bytes: Vec<u8> = (0..size).map(|index| (index % 251) as u8).collect();
    let path = dir.path().join("out.mp4");
    std::fs::write(&path, &bytes).unwrap();
    (path, bytes)
}

fn options() -> Options {
    Options {
        chunk_size: CHUNK_UNIT,
        retries: 3,
        retry_delay: Duration::from_millis(1),
    }
}

fn metadata() -> Metadata {
    Metadata {
        title: "Episode 1".into(),
        description: "0:00 Intro".into(),
        ..Metadata::default()
    }
}

#[tokio::test]
async fn sign_in_ends_with_a_named_channel_in_the_accounts() {
    let (base, seen, _) = google(None, None);
    let endpoints = endpoints(&base);
    let http = makevideo_youtube::client().unwrap();
    let login = Login::start(&endpoints, &client().id).unwrap();

    // The browser: follows the URL's redirect_uri back with a code. A favicon
    // request and a redirect with somebody else's state come first, and
    // neither may end the wait.
    let redirect = login.redirect_uri().to_string();
    let state = login
        .url
        .split('&')
        .find_map(|pair| pair.strip_prefix("state="))
        .unwrap()
        .to_string();
    let browser = std::thread::spawn(move || {
        let address = redirect.trim_start_matches("http://").to_string();
        for target in [
            "/favicon.ico".to_string(),
            "/?state=not-ours&code=stolen".to_string(),
            format!("/?state={state}&code=4%2F0code"),
        ] {
            let mut stream = TcpStream::connect(&address).unwrap();
            stream
                .write_all(format!("GET {target} HTTP/1.1\r\nHost: x\r\n\r\n").as_bytes())
                .unwrap();
            let mut answer = String::new();
            let _ = stream.read_to_string(&mut answer);
        }
    });
    let code = login.wait(&AtomicBool::new(false), Duration::from_secs(5)).unwrap();
    browser.join().unwrap();
    assert_eq!(code, "4/0code");

    let tokens = oauth::exchange_code(&http, &endpoints, &client(), &code, login.verifier(), login.redirect_uri())
        .await
        .unwrap();
    let channel = oauth::my_channel(&http, &endpoints, &tokens.access_token).await.unwrap();
    let mut accounts = Accounts::default();
    accounts.set_client(&client().id, &client().secret);
    accounts.connect(&channel.id, &channel.title, tokens.refresh_token.as_deref().unwrap());
    assert_eq!(accounts.view().channels[0].title, "Brand channel");
    assert!(accounts.view().channels[0].is_default);

    let seen = seen.lock().unwrap();
    let exchange = form(&seen[0].body);
    assert_eq!(exchange["grant_type"], "authorization_code");
    assert_eq!(exchange["code_verifier"], login.verifier());
    assert_eq!(exchange["client_secret"], "shh");
    assert_eq!(exchange["redirect_uri"], login.redirect_uri());
    assert_eq!(seen[1].headers["authorization"], "Bearer at-1");
    assert!(seen[1].target.contains("mine=true"));
}

#[test]
fn sign_in_can_be_cancelled_and_times_out() {
    let login = Login::start(&Endpoints::google(), "c").unwrap();
    let cancel = AtomicBool::new(true);
    assert_eq!(login.wait(&cancel, Duration::from_secs(5)).unwrap_err(), oauth::CANCELLED);
    let error = login.wait(&AtomicBool::new(false), Duration::from_millis(120)).unwrap_err();
    assert!(error.contains("timed out"), "{error}");
}

#[test]
fn a_refused_consent_is_reported_as_such() {
    let login = Login::start(&Endpoints::google(), "c").unwrap();
    let address = login.redirect_uri().trim_start_matches("http://").to_string();
    let state = login.url.split('&').find_map(|pair| pair.strip_prefix("state=")).unwrap().to_string();
    let browser = std::thread::spawn(move || {
        let mut stream = TcpStream::connect(address).unwrap();
        stream
            .write_all(format!("GET /?error=access_denied&state={state} HTTP/1.1\r\n\r\n").as_bytes())
            .unwrap();
        let mut answer = String::new();
        let _ = stream.read_to_string(&mut answer);
        answer
    });
    let error = login.wait(&AtomicBool::new(false), Duration::from_secs(5)).unwrap_err();
    assert_eq!(error, "Access was not granted.");
    assert!(browser.join().unwrap().contains("Not connected"));
}

#[tokio::test]
async fn a_secretless_client_sends_no_secret() {
    let (base, seen, _) = google(None, None);
    let http = makevideo_youtube::client().unwrap();
    let public = Client { id: "client-1".into(), secret: " ".into() };
    oauth::refresh(&http, &endpoints(&base), &public, "rt-1").await.unwrap();
    let body = form(&seen.lock().unwrap()[0].body);
    assert_eq!(body["grant_type"], "refresh_token");
    assert!(!body.contains_key("client_secret"));
}

#[tokio::test]
async fn upload_sends_every_byte_in_chunks_and_reports_progress() {
    let (base, seen, stored) = google(None, None);
    let dir = tempfile::tempdir().unwrap();
    let (path, bytes) = video(&dir, CHUNK_UNIT * 2 + 1000);
    let http = makevideo_youtube::client().unwrap();
    let mut auth = Auth::new(client(), "rt-1");
    let mut reports = Vec::new();
    let done = upload::upload(
        &http,
        &endpoints(&base),
        &mut auth,
        &path,
        &metadata(),
        options(),
        &AtomicBool::new(false),
        |sent, total| reports.push((sent, total)),
    )
    .await
    .unwrap();

    assert_eq!(done.id, "vid123");
    assert_eq!(done.privacy, "private");
    assert_eq!(*stored.lock().unwrap(), bytes);
    let total = bytes.len() as u64;
    assert_eq!(reports.first(), Some(&(0, total)));
    assert_eq!(reports.last(), Some(&(total, total)));
    assert!(reports.windows(2).all(|pair| pair[0].0 <= pair[1].0));

    let seen = seen.lock().unwrap();
    // One token for the whole upload, then the session, then three chunks.
    assert_eq!(seen.iter().filter(|request| request.target == "/token").count(), 1);
    let open = seen.iter().find(|request| request.method == "POST" && request.target.contains("/videos")).unwrap();
    assert!(open.target.contains("uploadType=resumable") && open.target.contains("part=snippet,status"));
    assert_eq!(open.headers["x-upload-content-length"], total.to_string());
    assert_eq!(open.headers["x-upload-content-type"], "video/mp4");
    let body: serde_json::Value = serde_json::from_slice(&open.body).unwrap();
    assert_eq!(body["snippet"]["title"], "Episode 1");
    assert_eq!(body["status"]["privacyStatus"], "private");
    let ranges: Vec<_> = seen
        .iter()
        .filter(|request| request.method == "PUT")
        .map(|request| request.headers["content-range"].clone())
        .collect();
    assert_eq!(
        ranges,
        [
            format!("bytes 0-262143/{total}"),
            format!("bytes 262144-524287/{total}"),
            format!("bytes 524288-{}/{total}", total - 1),
        ]
    );
}

#[tokio::test]
async fn a_lost_answer_resumes_from_what_arrived_instead_of_resending() {
    // The second chunk lands but its answer is a 503. The stand-in asserts
    // that no chunk ever starts anywhere but the end of what it holds, so a
    // blind resend of that chunk fails this test.
    let (base, seen, stored) = google(Some(2), None);
    let dir = tempfile::tempdir().unwrap();
    let (path, bytes) = video(&dir, CHUNK_UNIT * 3);
    let http = makevideo_youtube::client().unwrap();
    let mut auth = Auth::new(client(), "rt-1");
    let done = upload::upload(&http, &endpoints(&base), &mut auth, &path, &metadata(), options(), &AtomicBool::new(false), |_, _| {})
        .await
        .unwrap();
    assert_eq!(done.id, "vid123");
    assert_eq!(*stored.lock().unwrap(), bytes);
    let total = bytes.len();
    assert!(seen
        .lock()
        .unwrap()
        .iter()
        .any(|request| request.headers.get("content-range") == Some(&format!("bytes */{total}"))));
}

#[tokio::test]
async fn an_expired_token_is_renewed_mid_upload() {
    let (base, seen, stored) = google(None, Some(2));
    let dir = tempfile::tempdir().unwrap();
    let (path, bytes) = video(&dir, CHUNK_UNIT * 2);
    let http = makevideo_youtube::client().unwrap();
    let mut auth = Auth::new(client(), "rt-1");
    upload::upload(&http, &endpoints(&base), &mut auth, &path, &metadata(), options(), &AtomicBool::new(false), |_, _| {})
        .await
        .unwrap();
    assert_eq!(*stored.lock().unwrap(), bytes);
    assert_eq!(seen.lock().unwrap().iter().filter(|request| request.target == "/token").count(), 2);
}

#[tokio::test]
async fn cancel_stops_between_chunks() {
    let (base, _, stored) = google(None, None);
    let dir = tempfile::tempdir().unwrap();
    let (path, _) = video(&dir, CHUNK_UNIT * 4);
    let http = makevideo_youtube::client().unwrap();
    let mut auth = Auth::new(client(), "rt-1");
    let cancel = AtomicBool::new(false);
    let result = upload::upload(&http, &endpoints(&base), &mut auth, &path, &metadata(), options(), &cancel, |sent, _| {
        if sent >= CHUNK_UNIT as u64 {
            cancel.store(true, Ordering::SeqCst);
        }
    })
    .await;
    assert_eq!(result, Err(UploadError::Cancelled));
    assert_eq!(stored.lock().unwrap().len(), CHUNK_UNIT);
}

#[tokio::test]
async fn a_server_that_keeps_failing_ends_the_upload_with_its_message() {
    let (base, seen) = serve(|request, _| match request.target.split('?').next().unwrap() {
        "/token" => respond(200, TOKEN),
        "/upload/youtube/v3/videos" => respond(200, "").header("Location", &format!("http://{}/s", request.headers["host"])),
        _ => respond(503, r#"{"error":{"message":"Backend Error"}}"#),
    });
    let dir = tempfile::tempdir().unwrap();
    let (path, _) = video(&dir, 1000);
    let http = makevideo_youtube::client().unwrap();
    let mut auth = Auth::new(client(), "rt-1");
    let result = upload::upload(&http, &endpoints(&base), &mut auth, &path, &metadata(), options(), &AtomicBool::new(false), |_, _| {}).await;
    assert_eq!(result, Err(UploadError::Failed("YouTube answered 503: Backend Error".into())));
    // The first try and three retries, no more.
    assert_eq!(seen.lock().unwrap().iter().filter(|request| request.method == "PUT").count(), 4);
}

#[tokio::test]
async fn refusals_are_not_retried_and_say_why() {
    let (base, seen) = serve(|request, _| match request.target.split('?').next().unwrap() {
        "/token" => respond(200, TOKEN),
        _ => respond(403, r#"{"error":{"message":"The user has exceeded the number of videos they may upload."}}"#),
    });
    let dir = tempfile::tempdir().unwrap();
    let (path, _) = video(&dir, 1000);
    let http = makevideo_youtube::client().unwrap();
    let mut auth = Auth::new(client(), "rt-1");
    let result = upload::upload(&http, &endpoints(&base), &mut auth, &path, &metadata(), options(), &AtomicBool::new(false), |_, _| {}).await;
    assert_eq!(
        result,
        Err(UploadError::Failed(
            "YouTube answered 403: The user has exceeded the number of videos they may upload.".into()
        ))
    );
    assert_eq!(seen.lock().unwrap().len(), 2);
}

#[tokio::test]
async fn a_revoked_grant_asks_to_connect_again() {
    let (base, _) = serve(|_, _| respond(400, r#"{"error":"invalid_grant","error_description":"Token has been expired or revoked."}"#));
    let dir = tempfile::tempdir().unwrap();
    let (path, _) = video(&dir, 1000);
    let http = makevideo_youtube::client().unwrap();
    let mut auth = Auth::new(client(), "rt-old");
    let result = upload::upload(&http, &endpoints(&base), &mut auth, &path, &metadata(), options(), &AtomicBool::new(false), |_, _| {}).await;
    let Err(UploadError::Failed(message)) = result else { panic!("expected a failure") };
    assert!(message.contains("expired or revoked") && message.ends_with("Connect this channel again."), "{message}");
}

#[tokio::test]
async fn a_session_that_never_advances_ends_instead_of_looping() {
    let (base, seen) = serve(|request, _| match request.target.split('?').next().unwrap() {
        "/token" => respond(200, TOKEN),
        "/upload/youtube/v3/videos" => respond(200, "").header("Location", &format!("http://{}/s", request.headers["host"])),
        _ => respond(308, ""),
    });
    let dir = tempfile::tempdir().unwrap();
    let (path, _) = video(&dir, 1000);
    let http = makevideo_youtube::client().unwrap();
    let mut auth = Auth::new(client(), "rt-1");
    let result = upload::upload(&http, &endpoints(&base), &mut auth, &path, &metadata(), options(), &AtomicBool::new(false), |_, _| {}).await;
    let Err(UploadError::Failed(message)) = result else { panic!("expected a failure") };
    assert!(message.contains("not accepting"), "{message}");
    assert_eq!(seen.lock().unwrap().iter().filter(|request| request.method == "PUT").count(), 4);
}
