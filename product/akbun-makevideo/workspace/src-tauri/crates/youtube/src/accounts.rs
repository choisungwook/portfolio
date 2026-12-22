//! The connected channels and which one is the default.
//!
//! One file in the app's config directory, readable only by the user. It holds
//! the refresh tokens, so nothing here is ever handed to the page: the page
//! gets a [`View`], which has names and ids and no secrets.

use crate::oauth::Client;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Channel {
    pub id: String,
    pub title: String,
    pub refresh_token: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Accounts {
    pub client_id: String,
    pub client_secret: String,
    /// Channel id. Empty only while no channel is connected.
    pub default_channel: String,
    pub channels: Vec<Channel>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelView {
    pub id: String,
    pub title: String,
    pub is_default: bool,
}

/// What the page may know.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    /// An OAuth client ID has been entered.
    pub configured: bool,
    pub client_id: String,
    pub has_secret: bool,
    pub channels: Vec<ChannelView>,
}

impl Accounts {
    pub fn client(&self) -> Client {
        Client {
            id: self.client_id.clone(),
            secret: self.client_secret.clone(),
        }
    }

    /// A refresh token belongs to the client that asked for it, so a different
    /// client ID means every connection has to be made again.
    pub fn set_client(&mut self, id: &str, secret: &str) {
        let id = id.trim();
        if id != self.client_id {
            self.channels.clear();
            self.default_channel.clear();
        }
        self.client_id = id.to_string();
        self.client_secret = secret.trim().to_string();
    }

    /// Add a channel, or renew the token of one already here. The first
    /// channel becomes the default; later ones leave the default alone.
    pub fn connect(&mut self, id: &str, title: &str, refresh_token: &str) {
        match self.channels.iter_mut().find(|channel| channel.id == id) {
            Some(channel) => {
                channel.title = title.to_string();
                channel.refresh_token = refresh_token.to_string();
            }
            None => self.channels.push(Channel {
                id: id.to_string(),
                title: title.to_string(),
                refresh_token: refresh_token.to_string(),
            }),
        }
        if self.channel(&self.default_channel).is_none() {
            self.default_channel = id.to_string();
        }
    }

    /// Remove a channel and hand it back so its token can be revoked. When
    /// the default goes, the first one left takes over.
    pub fn disconnect(&mut self, id: &str) -> Option<Channel> {
        let index = self.channels.iter().position(|channel| channel.id == id)?;
        let removed = self.channels.remove(index);
        if self.default_channel == id {
            self.default_channel = self
                .channels
                .first()
                .map(|channel| channel.id.clone())
                .unwrap_or_default();
        }
        Some(removed)
    }

    pub fn set_default(&mut self, id: &str) -> Result<(), String> {
        if self.channel(id).is_none() {
            return Err("That channel is not connected.".into());
        }
        self.default_channel = id.to_string();
        Ok(())
    }

    pub fn channel(&self, id: &str) -> Option<&Channel> {
        self.channels.iter().find(|channel| channel.id == id)
    }

    pub fn view(&self) -> View {
        View {
            configured: !self.client_id.is_empty(),
            client_id: self.client_id.clone(),
            has_secret: !self.client_secret.is_empty(),
            channels: self
                .channels
                .iter()
                .map(|channel| ChannelView {
                    id: channel.id.clone(),
                    title: channel.title.clone(),
                    is_default: channel.id == self.default_channel,
                })
                .collect(),
        }
    }

    /// A missing or broken file is "nothing connected yet", not a failure.
    pub fn load(path: &Path) -> Accounts {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    /// Written to a temp file and renamed, so a crash cannot leave half a
    /// file. The temp file is created owner-only before anything is written
    /// to it, so the tokens are never on disk under looser permissions.
    pub fn save(&self, path: &Path) -> Result<(), String> {
        use std::io::Write;
        let temp = path.with_extension("tmp");
        let text = serde_json::to_string_pretty(self).map_err(|error| error.to_string())?;
        let _ = std::fs::remove_file(&temp);
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options
            .open(&temp)
            .map_err(|error| format!("cannot write {temp:?}: {error}"))?;
        file.write_all(text.as_bytes())
            .map_err(|error| format!("cannot write {temp:?}: {error}"))?;
        drop(file);
        std::fs::rename(&temp, path).map_err(|error| format!("cannot replace {path:?}: {error}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn two() -> Accounts {
        let mut accounts = Accounts::default();
        accounts.set_client("client", "secret");
        accounts.connect("UC1", "Main", "r1");
        accounts.connect("UC2", "Brand", "r2");
        accounts
    }

    #[test]
    fn first_channel_is_the_default_and_stays_it() {
        let accounts = two();
        assert_eq!(accounts.default_channel, "UC1");
        let view = accounts.view();
        assert_eq!(view.channels.iter().map(|c| c.is_default).collect::<Vec<_>>(), [true, false]);
    }

    #[test]
    fn reconnecting_renews_the_token_without_a_duplicate() {
        let mut accounts = two();
        accounts.connect("UC2", "Brand renamed", "r2-new");
        assert_eq!(accounts.channels.len(), 2);
        assert_eq!(accounts.channel("UC2").unwrap().refresh_token, "r2-new");
        assert_eq!(accounts.channel("UC2").unwrap().title, "Brand renamed");
        assert_eq!(accounts.default_channel, "UC1");
    }

    #[test]
    fn default_follows_a_choice_and_survives_a_disconnect() {
        let mut accounts = two();
        accounts.set_default("UC2").unwrap();
        assert!(accounts.set_default("UC9").is_err());
        assert_eq!(accounts.default_channel, "UC2");
        assert_eq!(accounts.disconnect("UC2").unwrap().refresh_token, "r2");
        assert_eq!(accounts.default_channel, "UC1");
        assert!(accounts.disconnect("UC2").is_none());
        accounts.disconnect("UC1");
        assert_eq!(accounts.default_channel, "");
        assert!(accounts.view().channels.is_empty());
    }

    #[test]
    fn another_client_id_drops_the_connections() {
        let mut accounts = two();
        accounts.set_client(" client ", "other-secret");
        assert_eq!(accounts.channels.len(), 2);
        accounts.set_client("client-2", "");
        assert!(accounts.channels.is_empty());
        assert_eq!(accounts.default_channel, "");
        assert!(!accounts.view().has_secret);
    }

    #[test]
    fn the_view_has_no_secrets() {
        let text = serde_json::to_string(&two().view()).unwrap();
        assert!(!text.contains("r1") && !text.contains("secret\":\""));
        assert!(!text.contains("refresh"));
    }

    #[test]
    fn saved_file_round_trips_and_is_owner_only() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("youtube.json");
        assert_eq!(Accounts::load(&path), Accounts::default());
        let accounts = two();
        accounts.save(&path).unwrap();
        accounts.save(&path).unwrap();
        assert_eq!(Accounts::load(&path), accounts);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        }
        std::fs::write(&path, "{broken").unwrap();
        assert_eq!(Accounts::load(&path), Accounts::default());
    }
}
