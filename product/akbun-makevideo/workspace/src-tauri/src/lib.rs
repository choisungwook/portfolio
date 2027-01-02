mod ai;
mod ai_edit;
mod ai_workflow;
mod commands;
mod mcp;
mod playback;
mod queue;
mod store;
mod viewport;
mod youtube;

use commands::AppState;
use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::{Arc, Mutex};
use tauri::Manager;

pub fn run() {
    let mut builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init());

    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_process::init())
            .plugin(tauri_plugin_updater::Builder::new().build());
    }

    builder
        .setup(|app| {
            ai::setup(app)?;
            let handle = app.handle();
            let settings = store::load_settings(handle);
            commands::apply_theme(handle, &settings.theme);

            // The app opens on an empty project of whatever shape new projects
            // are set to, so there is an edit to send commands to before the
            // page has finished loading.
            let document = makevideo_edit::Document::opened(makevideo_edit::Project::empty(makevideo_edit::ProjectSettings {
                width: settings.default_width,
                height: settings.default_height,
                rate: settings.default_rate,
            }));

            app.manage(AppState {
                current_path: Mutex::new(None),
                document: Arc::new(Mutex::new(document)),
                settings: Mutex::new(settings),
                settings_transaction: Mutex::new(()),
                settings_generation: AtomicU64::new(0),
                playback_settings: commands::PlaybackSettingsGate::default(),
                render_slot: Default::default(),
                render: Arc::new(Mutex::new(None)),
                cancelled: Arc::new(AtomicBool::new(false)),
                accel: Mutex::new(None),
                compositor: Mutex::new(Vec::new()),
                playback: Mutex::new(None),
                playback_epoch: AtomicU64::new(0),
                proxies: Arc::new(Mutex::new(commands::ProxyState::default())),
                proxy_workers: Mutex::new(Vec::new()),
                waveforms: Arc::new(Mutex::new(commands::WaveformState::default())),
                waveform_workers: Mutex::new(Vec::new()),
            });
            app.manage(ai::AiRuntime::default());
            app.manage(ai_edit::AiEditRuntime::default());
            app.manage(ai_workflow::SamplingRuntime::default());
            youtube::setup(app.handle());
            queue::setup(app.handle());
            mcp::setup(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::bootstrap,
            commands::graphics_devices,
            commands::list_fonts,
            commands::validate_lut,
            commands::measure_clip_loudness,
            commands::save_settings,
            commands::report_error,
            commands::list_projects,
            commands::create_project,
            commands::delete_project,
            commands::import_assets,
            commands::proxy_status,
            commands::start_proxies,
            commands::waveform_status,
            commands::start_waveforms,
            commands::edit_state,
            commands::edit_apply,
            ai_workflow::ai_preview_plan,
            ai_workflow::ai_apply_plan,
            ai_workflow::ai_load_library,
            ai_workflow::ai_save_library,
            ai_workflow::ai_sample_asset,
            ai_workflow::ai_asset_fingerprints,
            ai_workflow::ai_cancel_sampling,
            commands::edit_undo,
            commands::edit_redo,
            commands::describe_asset,
            commands::import_srt,
            commands::export_srt,
            commands::export_timeline,
            commands::new_document,
            commands::open_project,
            commands::save_project,
            queue::render_queue,
            queue::queue_render,
            queue::queue_remove,
            queue::queue_start,
            commands::cancel_render,
            commands::preview_frame,
            commands::playback_attach,
            commands::playback_refresh,
            commands::playback_release,
            commands::playback_play,
            commands::playback_pause,
            commands::playback_seek,
            commands::playback_redraw,
            commands::playback_place,
            commands::playback_visible,
            commands::playback_status,
            commands::process_memory_bytes,
            commands::process_metrics,
            commands::read_error_log,
            commands::save_quality_report,
            ai::ai_start_server,
            ai::ai_send_rpc,
            ai::ai_stop_server,
            ai::ai_runtime_directory,
            ai::ai_list_sessions,
            ai::ai_load_session,
            ai::ai_save_session,
            ai::ai_delete_session,
            ai::ai_attach_image,
            ai::ai_copy_image,
            ai_edit::ai_edit_set_credential,
            ai_edit::ai_edit_credential_status,
            ai_edit::ai_edit_status,
            ai_edit::ai_edit_cancel,
            ai_edit::ai_edit_start_captions,
            ai_edit::ai_edit_start_silence_removal,
            ai_edit::ai_edit_start_filler_analysis,
            ai_edit::ai_edit_apply_fillers,
            youtube::youtube_state,
            youtube::youtube_set_client,
            youtube::youtube_connect,
            youtube::youtube_cancel_connect,
            youtube::youtube_set_default,
            youtube::youtube_disconnect,
            youtube::youtube_upload,
            youtube::youtube_cancel_upload,
            youtube::youtube_open,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
