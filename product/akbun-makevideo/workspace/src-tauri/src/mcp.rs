use crate::{
    ai_edit, ai_workflow,
    commands::{self, AppState},
    queue,
};
use makevideo_control::{check, token, Checkpoints};
use makevideo_edit::{Command, Document, Project};
use serde_json::{json, Value};
use std::{path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Emitter, Listener, Manager};

#[derive(Default)]
pub struct Runtime {
    pub(crate) render: Mutex<Value>,
    pub(crate) session: Mutex<String>,
}

fn text<'a>(args: &'a Value, key: &str) -> Result<&'a str, String> {
    args[key]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("Missing {key}"))
}
fn file(args: &Value) -> Result<PathBuf, String> {
    let path = PathBuf::from(text(args, "path")?);
    if !path.is_absolute() {
        return Err("Use an absolute path".into());
    }
    Ok(path)
}
fn checkpoints(app: &AppHandle) -> Result<Checkpoints, String> {
    let session = app.state::<Runtime>().session.lock().unwrap().clone();
    let folder = if session == "default" {
        "mcp-checkpoints".into()
    } else {
        format!("mcp-checkpoints-{session}")
    };
    Ok(Checkpoints::new(
        app.path()
            .app_data_dir()
            .map_err(|e| e.to_string())?
            .join(folder),
    ))
}
fn state_value(doc: &Document) -> Value {
    json!({"document": doc.state(), "stateToken": token(doc)})
}
fn changed(app: &AppHandle, doc: &Document, checkpoint: String) -> Value {
    let value = json!({"document":doc.state(), "stateToken":token(doc), "checkpointId":checkpoint});
    let _ = app.emit("mcp:changed", &value);
    value
}

pub fn setup(app: &AppHandle) {
    app.manage(Runtime::default());
    let handle = app.clone();
    app.listen("render:done", move |event| {
        if let Ok(value) = serde_json::from_str(event.payload()) {
            *handle.state::<Runtime>().render.lock().unwrap() = value;
        }
    });
    #[cfg(unix)]
    {
        use makevideo_control::socket::{bind, session_path};
        let mut args = std::env::args().skip(1);
        let named = if args.any(|arg| arg == "--session") {
            Some(args.next().unwrap_or_default())
        } else {
            std::env::var("AKBUN_MAKEVIDEO_SESSION").ok()
        };
        let mut session = named.clone().unwrap_or_else(|| "default".into());
        let mut result = session_path(&session).and_then(|p| bind(&p));
        if result.is_err()
            && named.is_none()
            && std::env::var_os("AKBUN_MAKEVIDEO_SOCKET").is_none()
        {
            session = format!("pid-{}", std::process::id());
            result = session_path(&session).and_then(|p| bind(&p));
        }
        match result {
            Ok(listener) => {
                *app.state::<Runtime>().session.lock().unwrap() = session;
                let handle = app.clone();
                makevideo_control::socket::serve(listener, move |request| {
                    dispatch(&handle, request)
                });
            }
            Err(error) => eprintln!("MCP local connection unavailable: {error}"),
        }
    }
}

fn dispatch(app: &AppHandle, request: Value) -> Result<Value, String> {
    let method = text(&request, "method")?;
    let args = &request["args"];
    let state = app.state::<AppState>();
    match method {
        "get_project" => Ok(state_value(&state.document.lock().unwrap())),
        // A cheap health check: no project JSON, so a client can poll it.
        "get_status" => {
            // One lock at a time, and the document lock only for its own fields.
            let mut value = {
                let doc = state.document.lock().unwrap();
                let project = doc.project();
                json!({
                    "running": true,
                    "session": app.state::<Runtime>().session.lock().unwrap().clone(),
                    "pid": std::process::id(),
                    "projectPath": state.current_path.lock().unwrap().clone(),
                    "appVersion": app.package_info().version.to_string(),
                    "revision": doc.revision(),
                    "stateToken": token(&doc),
                    "assets": project.assets.len(),
                    "tracks": project.tracks.len(),
                    "durationFrames": project.duration().value(),
                    "timeline": project.timeline_name,
                    "missingFonts": makevideo_compositor::text::missing_fonts(project),
                })
            };
            value["rendering"] = json!(state.render_slot.path().is_some());
            value["proxies"] = json!(commands::proxy_counts(&state.proxies.lock().unwrap()));
            Ok(value)
        }
        "list_projects" => Ok(json!(commands::list_projects(app.clone(), state))),
        "list_checkpoints" => Ok(json!(checkpoints(app)?.list()?)),
        "create_checkpoint" => {
            let doc = state.document.lock().unwrap();
            Ok(
                json!({"checkpointId":checkpoints(app)?.save(doc.project(), text(args,"label")?)?, "stateToken":token(&doc)}),
            )
        }
        "get_library" => ai_workflow::ai_load_library(app.clone()),
        "sample_asset" => tauri::async_runtime::block_on(ai_workflow::ai_sample_asset(
            app.clone(),
            state,
            app.state(),
            text(args, "assetId")?.into(),
            args["startMs"].as_u64().unwrap_or(0),
            args["endMs"].as_u64().ok_or("Missing endMs")?,
        )),
        "render_status" => {
            let output = state.render_slot.path();
            let result = app.state::<Runtime>().render.lock().unwrap().clone();
            Ok(json!({"running":output.is_some(),"path":output,"result":result}))
        }
        "render_queue" => Ok(json!({"jobs": queue::list(app), "running": queue::running(app)})),
        "queue_render" => {
            let request = serde_json::from_value(args.clone()).map_err(|e| e.to_string())?;
            let expected = text(args, "stateToken")?;
            let job = queue::add(app, request, |doc| check(doc, expected))?;
            Ok(json!({"job":job,"next":"Call start_render_queue when every job is added."}))
        }
        "start_render_queue" => {
            queue::start(app)?;
            Ok(json!({"jobs": queue::list(app), "running": queue::running(app)}))
        }
        "remove_render_job" => {
            queue::remove(app, args["id"].as_u64().ok_or("Missing id")?)?;
            Ok(json!({"jobs": queue::list(app), "running": queue::running(app)}))
        }
        "list_fonts" => Ok(json!({"families": makevideo_compositor::text::font_faces()})),
        "measure_loudness" => {
            let gain = tauri::async_runtime::block_on(commands::measure_clip_loudness(
                app.clone(),
                state,
                text(args, "clipId")?.into(),
            ))?;
            Ok(json!({"gain":gain,"next":"Apply it with setClipLoudness {clipId,gain}."}))
        }
        "view_frame" => view_frame(app, args),
        "export_srt" => {
            let path = file(args)?;
            let contents = commands::srt_of_track(
                state.document.lock().unwrap().project(),
                text(args, "trackId")?,
            )?;
            // create_new, so a file that is already there is never replaced.
            std::fs::File::create_new(&path)
                .and_then(|mut file| std::io::Write::write_all(&mut file, contents.as_bytes()))
                .map_err(|error| format!("cannot write {}: {error}", path.display()))?;
            Ok(json!({"path":path}))
        }
        "export_timeline" => serde_json::to_value(commands::write_timeline(app, &file(args)?, false)?)
            .map_err(|error| error.to_string()),
        "cancel_render" => {
            commands::cancel_render(state);
            Ok(json!({"cancelRequested":true}))
        }
        "export_video" => {
            let path = file(args)?;
            let preset = commands::parse_preset(text(args, "preset")?, args["quality"].as_str())?;
            let range = serde_json::from_value(args["range"].clone()).map_err(|e| format!("Bad range: {e}"))?;
            let output = commands::reserve_output(app, path.to_string_lossy().into())?;
            if path.try_exists().map_err(|e| e.to_string())? || path.is_symlink() {
                return Err("Choose a new export path; existing files are not overwritten.".into());
            }
            let snapshot = {
                let doc = state.document.lock().unwrap();
                check(&doc, text(args, "stateToken")?)?;
                (doc.project().clone(), doc.revision())
            };
            commands::render_snapshot(
                app.clone(),
                state,
                app.state(),
                output,
                preset,
                snapshot,
                range,
            )?;
            Ok(
                json!({"started":true,"path":path,"next":"Poll render_status until result.ok is true."}),
            )
        }
        _ => mutate(app, method, args),
    }
}

/// The edit as it will render at one timeline frame, as a JPEG.
fn view_frame(app: &AppHandle, args: &Value) -> Result<Value, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use std::{io::Write, process::Stdio};
    let state = app.state::<AppState>();
    let frame = args["frame"].as_i64().ok_or("Missing frame")?;
    let width = args["maxWidth"].as_u64().unwrap_or(960).clamp(160, 1920) as u32;
    let configured = state.settings.lock().unwrap().ffmpeg_dir.clone();
    let ffmpeg = commands::find_tool(app, "ffmpeg", &configured).ok_or("ffmpeg was not found")?;
    let (width, height, pixels) = tauri::async_runtime::block_on(commands::composited_frame(
        app.clone(),
        state,
        frame,
        width,
    ))?;
    let mut child = std::process::Command::new(ffmpeg)
        .args(["-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s"])
        .arg(format!("{width}x{height}"))
        .args(["-i", "-", "-frames:v", "1", "-q:v", "3", "-f", "mjpeg", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| format!("cannot start ffmpeg: {error}"))?;
    let mut input = child.stdin.take().expect("stdin is piped");
    // Written from its own thread: ffmpeg may fill its output pipe first.
    let writer = std::thread::spawn(move || input.write_all(&pixels));
    let output = child.wait_with_output().map_err(|error| error.to_string())?;
    writer.join().map_err(|_| "the frame was not written")?.map_err(|error| error.to_string())?;
    if !output.status.success() || output.stdout.is_empty() {
        return Err("The frame could not be encoded.".into());
    }
    Ok(json!({"frame":frame,"width":width,"height":height,
        "url":format!("data:image/jpeg;base64,{}", STANDARD.encode(output.stdout))}))
}

/// A LUT the compositor cannot read would only show up as a failed render.
fn check_luts(commands: &Value) -> Result<(), String> {
    for command in commands.as_array().into_iter().flatten() {
        for path in [&command["lutPath"], &command["content"]["lutPath"]] {
            if let Some(path) = path.as_str() {
                makevideo_compositor::lut::Lut::from_cube_file(path)?;
            }
        }
    }
    Ok(())
}

fn mutate(app: &AppHandle, method: &str, args: &Value) -> Result<Value, String> {
    ai_edit::ensure_editable(&app.state())?;
    let state = app.state::<AppState>();
    let store = checkpoints(app)?;
    let incoming: Option<Project> = match method {
        "open_project" => Some(
            serde_json::from_slice(&std::fs::read(file(args)?).map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?,
        ),
        "restore_checkpoint" => Some(store.read(text(args, "checkpointId")?)?.project),
        "new_project" => Some(Project::new(
            serde_json::from_value(args["settings"].clone()).map_err(|e| e.to_string())?,
        )),
        _ => None,
    };
    let assets = if method == "import_media" {
        let paths: Vec<String> =
            serde_json::from_value(args["paths"].clone()).map_err(|e| e.to_string())?;
        if paths.is_empty()
            || paths.len() > 100
            || paths.iter().any(|p| !PathBuf::from(p).is_absolute())
        {
            return Err("Use 1–100 absolute media paths".into());
        }
        let configured = app
            .state::<AppState>()
            .settings
            .lock()
            .unwrap()
            .ffmpeg_dir
            .clone();
        let assets = commands::import_assets_blocking(app, &configured, paths.clone());
        if assets.len() != paths.len() {
            return Err(
                "One or more paths are missing or unsupported; nothing was imported".into(),
            );
        }
        Some(assets)
    } else {
        None
    };
    let mut doc = state.document.lock().unwrap();
    check(&doc, text(args, "stateToken")?)?;
    match method {
        "preview_edits" => {
            check_luts(&args["commands"])?;
            let edits: Vec<Command> =
                serde_json::from_value(args["commands"].clone()).map_err(|e| e.to_string())?;
            Ok(json!({"document":makevideo_edit::ai_plan::preview(doc.project(), edits)?}))
        }
        "apply_edits" => {
            check_luts(&args["commands"])?;
            let edits: Vec<Command> =
                serde_json::from_value(args["commands"].clone()).map_err(|e| e.to_string())?;
            let id = makevideo_control::apply_edits(
                &mut doc,
                &store,
                text(args, "stateToken")?,
                text(args, "label")?,
                edits,
            )?;
            Ok(changed(app, &doc, id))
        }
        "import_srt" => {
            let path = file(args)?;
            let edits =
                commands::srt_edits(doc.project(), text(args, "trackId")?, &path.to_string_lossy())?;
            let id = store.save(doc.project(), "Before MCP subtitle import")?;
            doc.apply_all(edits)?;
            Ok(changed(app, &doc, id))
        }
        "import_media" => {
            let id = store.save(doc.project(), "Before MCP media import")?;
            doc.apply(Command::AddAssets {
                assets: assets.unwrap(),
            })?;
            Ok(changed(app, &doc, id))
        }
        "open_project" | "new_project" | "restore_checkpoint" => {
            let project = incoming.unwrap();
            project.validate()?;
            let id = store.save(doc.project(), &format!("Before {method}"))?;
            for asset in &project.assets {
                commands::allow_asset_file(app, &asset.path);
            }
            doc.restore_checkpoint(project)?;
            let result = json!({"document":doc.state(),"stateToken":token(&doc),"checkpointId":id});
            let path = if method == "open_project" {
                args["path"].clone()
            } else {
                Value::Null
            };
            *state.current_path.lock().unwrap() = path.as_str().map(String::from);
            let _ = app.emit(
                "mcp:opened",
                json!({"path":path,"document":doc.state(),"saved":method == "open_project"}),
            );
            Ok(result)
        }
        "undo" => {
            let id = store.save(doc.project(), "Before MCP undo")?;
            doc.undo()?;
            Ok(changed(app, &doc, id))
        }
        "redo" => {
            let id = store.save(doc.project(), "Before MCP redo")?;
            doc.redo()?;
            Ok(changed(app, &doc, id))
        }
        "save_project" => {
            let path = file(args)?;
            if path.extension().is_none_or(|e| e != "akbunvideo") {
                return Err("Use an .akbunvideo project path".into());
            }
            if path.exists() {
                let previous: Project =
                    serde_json::from_slice(&std::fs::read(&path).map_err(|e| e.to_string())?)
                        .map_err(|e| format!("Existing file is not a project: {e}"))?;
                store.save(&previous, "Disk project before MCP save")?;
            }
            let id = store.save(doc.project(), "Before MCP save")?;
            makevideo_control::atomic_write(
                &path,
                &serde_json::to_vec_pretty(doc.project()).map_err(|e| e.to_string())?,
            )?;
            *state.current_path.lock().unwrap() = Some(path.to_string_lossy().into_owned());
            let _ = app.emit("mcp:saved", json!({"path":path,"revision":doc.revision()}));
            Ok(json!({"path":path,"checkpointId":id,"stateToken":token(&doc)}))
        }
        _ => Err(format!("Unknown tool: {method}")),
    }
}
