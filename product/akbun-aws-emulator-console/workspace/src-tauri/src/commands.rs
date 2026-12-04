//! The page's whole IPC surface: read the emulator identity, forward one
//! signed request to the emulator host the user set. Mirrors /api/identity and /api/send in server.mjs.

use base64::{engine::general_purpose::STANDARD, Engine};
use emulator_console_core as core;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[tauri::command]
pub fn emulator_identity(port: u16) -> Result<core::Identity, String> {
    core::identity(&core::emulator_home(), port)
}

#[derive(Deserialize)]
pub struct SendRequest {
    #[serde(default = "loopback")]
    host: String,
    port: u16,
    method: String,
    path: String,
    headers: HashMap<String, String>,
    /// base64
    body: String,
}

fn loopback() -> String {
    "127.0.0.1".into()
}

#[derive(Serialize)]
pub struct SendResponse {
    status: u16,
    headers: HashMap<String, String>,
    /// base64
    body: String,
}

#[tauri::command]
pub async fn emulator_send(req: SendRequest) -> Result<SendResponse, String> {
    let url = core::target_url(&req.host, req.port, &req.path)?;
    // Trust only the CA this emulator run generated. It changes on every
    // start, so it is read per request rather than cached.
    let ca_file = core::emulator_dir(&core::emulator_home(), req.port).join("ca.pem");
    let pem = std::fs::read(&ca_file).map_err(|_| format!("~/.aws/emulator/{}/ca.pem not found. Start the emulator first.", req.port))?;
    let ca = reqwest::Certificate::from_pem(&pem).map_err(|e| e.to_string())?;
    let client = reqwest::Client::builder()
        .tls_certs_only([ca])
        .no_proxy()
        .build()
        .map_err(|e| e.to_string())?;

    let method = reqwest::Method::from_bytes(req.method.as_bytes()).map_err(|e| e.to_string())?;
    let mut builder = client.request(method, &url);
    for (name, value) in &req.headers {
        // reqwest sets these itself from the URL and body.
        if name != "host" && name != "content-length" {
            builder = builder.header(name, value);
        }
    }
    let body = STANDARD.decode(&req.body).map_err(|e| e.to_string())?;
    let res = builder
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Emulator on {}:{} unreachable: {e}", req.host, req.port))?;

    let status = res.status().as_u16();
    let headers = res
        .headers()
        .iter()
        .map(|(k, v)| (k.as_str().to_string(), v.to_str().unwrap_or_default().to_string()))
        .collect();
    let bytes = res.bytes().await.map_err(|e| e.to_string())?;
    Ok(SendResponse { status, headers, body: STANDARD.encode(bytes) })
}
