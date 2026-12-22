//! YouTube: connecting channels and uploading a rendered file.
//!
//! The flow itself — sign in, token renewal, the resumable upload — is the
//! makevideo-youtube crate, tested there against a fake of Google. What is
//! here is the part that needs the app: where the accounts file lives, the
//! threads the slow work runs on, and the events the page hears.
//!
//! The page never receives a token or the client secret. It gets channel
//! names and ids, and everything else stays on this side.

use makevideo_youtube::accounts::{Accounts, View};
use makevideo_youtube::oauth::{self, Login};
use makevideo_youtube::upload::{self, Auth, Metadata, Options, UploadError};
use makevideo_youtube::Endpoints;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

/// How long the browser tab may sit before the sign in gives up.
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(300);

#[derive(Default)]
pub struct YoutubeRuntime {
    /// Held across every read-change-write of the accounts file.
    file: Arc<Mutex<()>>,
    connecting: Arc<AtomicBool>,
    cancel_connect: Arc<AtomicBool>,
    uploading: Arc<AtomicBool>,
    cancel_upload: Arc<AtomicBool>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Connected {
    ok: bool,
    cancelled: bool,
    message: String,
    /// The channel just connected, so the page can select it.
    channel_id: String,
    state: View,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UploadProgress {
    sent_bytes: u64,
    total_bytes: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UploadDone {
    ok: bool,
    cancelled: bool,
    message: String,
    video_id: String,
    /// What YouTube made the video, which is what the page reports.
    privacy: String,
}

fn accounts_path(app: &AppHandle) -> Result<PathBuf, String> {
    crate::store::file_path(app, "youtube.json")
}

fn read(app: &AppHandle) -> Result<Accounts, String> {
    Ok(Accounts::load(&accounts_path(app)?))
}

/// Change the accounts file under the lock and return what the page may see.
fn change(
    app: &AppHandle,
    file: &Mutex<()>,
    apply: impl FnOnce(&mut Accounts) -> Result<(), String>,
) -> Result<View, String> {
    let _held = file.lock().unwrap();
    let path = accounts_path(app)?;
    let mut accounts = Accounts::load(&path);
    apply(&mut accounts)?;
    accounts.save(&path)?;
    Ok(accounts.view())
}

fn block_on<T>(future: impl std::future::Future<Output = T>) -> Result<T, String> {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|error| format!("cannot start the network runtime: {error}"))?;
    Ok(runtime.block_on(future))
}

fn open_in_browser(url: &str) -> Result<(), String> {
    let (program, args) = oauth::browser_command(url);
    std::process::Command::new(program)
        .args(args)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("cannot open the browser: {error}"))
}

#[tauri::command]
pub fn youtube_state(app: AppHandle) -> Result<View, String> {
    Ok(read(&app)?.view())
}

#[tauri::command]
pub fn youtube_set_client(
    app: AppHandle,
    runtime: State<'_, YoutubeRuntime>,
    client_id: String,
    client_secret: String,
) -> Result<View, String> {
    if client_id.trim().is_empty() {
        return Err("Enter the OAuth client ID.".into());
    }
    change(&app, &runtime.file, |accounts| {
        accounts.set_client(&client_id, &client_secret);
        Ok(())
    })
}

fn connect(app: &AppHandle, file: &Mutex<()>, cancel: &AtomicBool) -> Result<(String, View), String> {
    let client = read(app)?.client();
    let endpoints = Endpoints::google();
    let login = Login::start(&endpoints, &client.id)?;
    open_in_browser(&login.url)?;
    let code = login.wait(cancel, SIGN_IN_TIMEOUT)?;
    let http = makevideo_youtube::client()?;
    let (tokens, channel) = block_on(async {
        let tokens = oauth::exchange_code(
            &http,
            &endpoints,
            &client,
            &code,
            login.verifier(),
            login.redirect_uri(),
        )
        .await?;
        let channel = oauth::my_channel(&http, &endpoints, &tokens.access_token).await?;
        Ok::<_, String>((tokens, channel))
    })??;
    let refresh_token = tokens
        .refresh_token
        .ok_or("Google did not return a refresh token. Try connecting again.")?;
    let view = change(app, file, |accounts| {
        accounts.connect(&channel.id, &channel.title, &refresh_token);
        Ok(())
    })?;
    Ok((channel.id, view))
}

/// Open Google's sign in and return at once. The outcome arrives as one
/// `youtube:connected` event.
#[tauri::command]
pub fn youtube_connect(app: AppHandle, runtime: State<'_, YoutubeRuntime>) -> Result<(), String> {
    if runtime.connecting.swap(true, Ordering::SeqCst) {
        return Err("A sign in is already open in the browser.".into());
    }
    runtime.cancel_connect.store(false, Ordering::SeqCst);
    let file = Arc::clone(&runtime.file);
    let connecting = Arc::clone(&runtime.connecting);
    let cancel = Arc::clone(&runtime.cancel_connect);
    std::thread::spawn(move || {
        let outcome = connect(&app, &file, &cancel);
        connecting.store(false, Ordering::SeqCst);
        let state = read(&app).map(|accounts| accounts.view()).unwrap_or_else(|_| Accounts::default().view());
        let payload = match outcome {
            Ok((channel_id, state)) => Connected {
                ok: true,
                cancelled: false,
                message: String::new(),
                channel_id,
                state,
            },
            Err(message) => Connected {
                ok: false,
                cancelled: message == oauth::CANCELLED,
                message,
                channel_id: String::new(),
                state,
            },
        };
        let _ = app.emit("youtube:connected", payload);
    });
    Ok(())
}

#[tauri::command]
pub fn youtube_cancel_connect(runtime: State<'_, YoutubeRuntime>) {
    runtime.cancel_connect.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub fn youtube_set_default(
    app: AppHandle,
    runtime: State<'_, YoutubeRuntime>,
    channel_id: String,
) -> Result<View, String> {
    change(&app, &runtime.file, |accounts| accounts.set_default(&channel_id))
}

/// Forget a channel. The token is revoked at Google on a thread of its own:
/// the local copy is already gone, so a failed revoke only leaves a grant the
/// user can also remove from their Google account page.
#[tauri::command]
pub fn youtube_disconnect(
    app: AppHandle,
    runtime: State<'_, YoutubeRuntime>,
    channel_id: String,
) -> Result<View, String> {
    let mut removed = None;
    let view = change(&app, &runtime.file, |accounts| {
        removed = accounts.disconnect(&channel_id);
        Ok(())
    })?;
    if let Some(channel) = removed {
        std::thread::spawn(move || {
            if let Ok(http) = makevideo_youtube::client() {
                let _ = block_on(oauth::revoke(&http, &Endpoints::google(), &channel.refresh_token));
            }
        });
    }
    Ok(view)
}

/// Start an upload and return at once. Progress arrives as `youtube:progress`
/// events and the outcome as one `youtube:done`.
#[tauri::command]
pub fn youtube_upload(
    app: AppHandle,
    runtime: State<'_, YoutubeRuntime>,
    channel_id: String,
    path: String,
    metadata: Metadata,
) -> Result<(), String> {
    metadata.validate()?;
    let accounts = read(&app)?;
    let channel = accounts
        .channel(&channel_id)
        .ok_or("That channel is not connected.")?
        .clone();
    let file = PathBuf::from(&path);
    if !file.is_file() {
        return Err(format!("{path} is not a file."));
    }
    if runtime.uploading.swap(true, Ordering::SeqCst) {
        return Err("An upload is already running.".into());
    }
    runtime.cancel_upload.store(false, Ordering::SeqCst);
    let uploading = Arc::clone(&runtime.uploading);
    let cancel = Arc::clone(&runtime.cancel_upload);
    std::thread::spawn(move || {
        let progress_app = app.clone();
        let outcome = makevideo_youtube::client().and_then(|http| {
            block_on(async {
                let mut auth = Auth::new(accounts.client(), channel.refresh_token);
                upload::upload(
                    &http,
                    &Endpoints::google(),
                    &mut auth,
                    &file,
                    &metadata,
                    Options::default(),
                    &cancel,
                    |sent_bytes, total_bytes| {
                        let _ = progress_app.emit(
                            "youtube:progress",
                            UploadProgress {
                                sent_bytes,
                                total_bytes,
                            },
                        );
                    },
                )
                .await
            })
        });
        uploading.store(false, Ordering::SeqCst);
        let failed = |cancelled: bool, message: String| UploadDone {
            ok: false,
            cancelled,
            message,
            video_id: String::new(),
            privacy: String::new(),
        };
        let payload = match outcome {
            Ok(Ok(video)) => UploadDone {
                ok: true,
                cancelled: false,
                message: String::new(),
                video_id: video.id,
                privacy: video.privacy,
            },
            Ok(Err(UploadError::Cancelled)) => failed(true, "Upload cancelled.".into()),
            Ok(Err(UploadError::Failed(message))) | Err(message) => failed(false, message),
        };
        let _ = app.emit("youtube:done", payload);
    });
    Ok(())
}

#[tauri::command]
pub fn youtube_cancel_upload(runtime: State<'_, YoutubeRuntime>) {
    runtime.cancel_upload.store(true, Ordering::SeqCst);
}

/// Open one of three known pages. The page names which, never the address, so
/// nothing it can send becomes an arbitrary URL handed to the system.
#[tauri::command]
pub fn youtube_open(target: String, video_id: String) -> Result<(), String> {
    let safe_id = !video_id.is_empty()
        && video_id.len() <= 32
        && video_id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_');
    let url = match target.as_str() {
        "video" if safe_id => format!("https://youtu.be/{video_id}"),
        "studio" if safe_id => format!("https://studio.youtube.com/video/{video_id}/edit"),
        "credentials" => "https://console.cloud.google.com/apis/credentials".to_string(),
        _ => return Err("unknown page".into()),
    };
    open_in_browser(&url)
}

pub fn setup(app: &AppHandle) {
    app.manage(YoutubeRuntime::default());
}
