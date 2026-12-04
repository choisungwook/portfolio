//! Locating a running AWS Emulator and validating what the page asks to send.
//! Mirrors identity() and send() checks in server.mjs.

use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Identity {
    pub access_key_id: String,
    pub secret_access_key: String,
    pub region: String,
    pub endpoint: String,
    /// "off" when the emulator runs with `-a off`; then it serves any request.
    pub auth: String,
}

/// `~/.aws/emulator`, or `EMULATOR_HOME` when set.
pub fn emulator_home() -> PathBuf {
    if let Some(dir) = std::env::var_os("EMULATOR_HOME") {
        return PathBuf::from(dir);
    }
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).unwrap_or_default();
    PathBuf::from(home).join(".aws").join("emulator")
}

/// The emulator writes ca.pem, emulator_credentials and config here on start
/// and deletes them on a clean stop.
pub fn emulator_dir(home: &Path, port: u16) -> PathBuf {
    home.join(port.to_string())
}

/// INI as the AWS CLI writes it. `[profile x]` is read as `x`.
pub fn parse_ini(text: &str) -> HashMap<String, HashMap<String, String>> {
    let mut out: HashMap<String, HashMap<String, String>> = HashMap::new();
    let mut section: Option<String> = None;
    for raw in text.lines() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with(';') {
            continue;
        }
        if line.starts_with('[') && line.ends_with(']') {
            let name = line[1..line.len() - 1].trim();
            let name = name.strip_prefix("profile ").unwrap_or(name).trim().to_string();
            out.entry(name.clone()).or_default();
            section = Some(name);
        } else if let (Some(s), Some(eq)) = (&section, line.find('=')) {
            if eq > 0 {
                out.get_mut(s).unwrap().insert(line[..eq].trim().to_string(), line[eq + 1..].trim().to_string());
            }
        }
    }
    out
}

/// `aws-emulator -a off` writes no credentials file and serves any request, so
/// a CA without credentials means auth is off and placeholder keys will do.
/// Mirrors AUTH_OFF_KEYS in server.mjs.
pub fn identity(home: &Path, port: u16) -> Result<Identity, String> {
    let dir = emulator_dir(home, port);
    let region = std::fs::read_to_string(dir.join("config"))
        .ok()
        .and_then(|t| parse_ini(&t).remove("default"))
        .and_then(|mut d| d.remove("region"))
        .unwrap_or_else(|| "us-east-1".into());
    let endpoint = format!("https://127.0.0.1:{port}");
    let Ok(text) = std::fs::read_to_string(dir.join("emulator_credentials")) else {
        let ca = dir.join("ca.pem");
        if !ca.exists() {
            // Shown on screen, so the path is relative to home, never the home itself.
            return Err(format!("No emulator on port {port}: ~/.aws/emulator/{port}/ca.pem does not exist. Start the emulator first."));
        }
        return Ok(Identity {
            access_key_id: "EMULATORAUTHOFF00000".into(),
            secret_access_key: "auth-off".into(),
            region,
            endpoint,
            auth: "off".into(),
        });
    };
    let creds = parse_ini(&text).remove("default").unwrap_or_default();
    Ok(Identity {
        access_key_id: creds.get("aws_access_key_id").cloned().unwrap_or_default(),
        secret_access_key: creds.get("aws_secret_access_key").cloned().unwrap_or_default(),
        region,
        endpoint,
        auth: "on".into(),
    })
}

/// The URL a request goes to: the emulator the user set, an IP literal or
/// localhost. A hostname is refused so a typo cannot send keys elsewhere.
/// Mirrors lib.validHost in the page.
pub fn target_url(host: &str, port: u16, path: &str) -> Result<String, String> {
    if port == 0 {
        return Err("Invalid port: 0".into());
    }
    if !path.starts_with('/') || path.starts_with("//") {
        return Err("path must start with a single /".into());
    }
    let authority = match host.parse::<std::net::IpAddr>() {
        Ok(std::net::IpAddr::V6(ip)) => format!("[{ip}]"),
        Ok(ip) => ip.to_string(),
        Err(_) if host == "localhost" => host.to_string(),
        Err(_) => return Err(format!("Invalid host: {host}")),
    };
    Ok(format!("https://{authority}:{port}{path}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_credentials_and_profile_sections() {
        let ini = parse_ini("[default]\naws_access_key_id = AK\naws_secret_access_key=SK\n# c\n[profile default]\nregion = eu-west-1\n");
        assert_eq!(ini["default"]["aws_access_key_id"], "AK");
        assert_eq!(ini["default"]["region"], "eu-west-1");
    }

    #[test]
    fn reads_identity_and_explains_a_stopped_emulator() {
        let home = std::env::temp_dir().join(format!("emu-core-{}", std::process::id()));
        let dir = emulator_dir(&home, 9297);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("emulator_credentials"), "[default]\naws_access_key_id=AK\naws_secret_access_key=SK\n").unwrap();
        let id = identity(&home, 9297).unwrap();
        assert_eq!(id.access_key_id, "AK");
        assert_eq!(id.region, "us-east-1");
        assert_eq!(id.auth, "on");
        assert!(identity(&home, 1).unwrap_err().contains("Start the emulator"));
        // -a off: a CA and no credentials file.
        let off = emulator_dir(&home, 9298);
        std::fs::create_dir_all(&off).unwrap();
        std::fs::write(off.join("ca.pem"), "x").unwrap();
        let id = identity(&home, 9298).unwrap();
        assert_eq!((id.auth.as_str(), id.access_key_id.as_str()), ("off", "EMULATORAUTHOFF00000"));
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn target_url_accepts_ip_literals_and_localhost_only() {
        assert_eq!(target_url("127.0.0.1", 9297, "/b?x=1").unwrap(), "https://127.0.0.1:9297/b?x=1");
        assert_eq!(target_url("::1", 9297, "/").unwrap(), "https://[::1]:9297/");
        assert_eq!(target_url("localhost", 9297, "/").unwrap(), "https://localhost:9297/");
        assert!(target_url("evil.example", 9297, "/").is_err());
        assert!(target_url("127.0.0.1", 9297, "http://evil/").is_err());
        assert!(target_url("127.0.0.1", 9297, "//evil/").is_err());
        assert!(target_url("127.0.0.1", 0, "/").is_err());
    }
}
