//! Clipboard history, snippets and window snapping: the parts that need no OS.

use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

/// Entries larger than this are not kept; they are files pasted as text or
/// logs, and holding them costs memory without being useful to pick from.
pub const CLIP_MAX_CHARS: usize = 20_000;
pub const CLIP_KEEP: usize = 50;

/// Puts `text` at the front, moving it there if it was already kept.
/// Returns false when the text is not worth keeping or is already first.
pub fn remember(history: &mut VecDeque<String>, text: String) -> bool {
    if text.trim().is_empty() || text.chars().count() > CLIP_MAX_CHARS {
        return false;
    }
    if history.front() == Some(&text) {
        return false;
    }
    history.retain(|t| t != &text);
    history.push_front(text);
    history.truncate(CLIP_KEEP);
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Snippet {
    pub name: String,
    pub text: String,
}

/// Written on first use so there is a file to edit and a format to copy.
pub fn default_snippets() -> Vec<Snippet> {
    vec![Snippet {
        name: "Example snippet".into(),
        text: "Edit snippets.json to add your own. Each entry has a name and a text.".into(),
    }]
}

/// A broken file shows no snippets rather than stopping the app.
pub fn parse_snippets(text: &str) -> Vec<Snippet> {
    serde_json::from_str(text).unwrap_or_default()
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Snap {
    LeftHalf,
    RightHalf,
    TopHalf,
    BottomHalf,
    Maximize,
    Center,
}

impl Snap {
    pub fn from_id(id: &str) -> Option<Snap> {
        Some(match id {
            "left-half" => Snap::LeftHalf,
            "right-half" => Snap::RightHalf,
            "top-half" => Snap::TopHalf,
            "bottom-half" => Snap::BottomHalf,
            "maximize" => Snap::Maximize,
            "center" => Snap::Center,
            _ => return None,
        })
    }

    /// Where the window goes inside the screen's work area (the screen minus
    /// the menu bar, Dock or taskbar). Center is two thirds of the area, so it
    /// needs no knowledge of the window's current size.
    pub fn place(self, a: Rect) -> Rect {
        let (hw, hh) = (a.w / 2, a.h / 2);
        match self {
            Snap::LeftHalf => Rect { w: hw, ..a },
            Snap::RightHalf => Rect { x: a.x + hw, w: a.w - hw, ..a },
            Snap::TopHalf => Rect { h: hh, ..a },
            Snap::BottomHalf => Rect { y: a.y + hh, h: a.h - hh, ..a },
            Snap::Maximize => a,
            Snap::Center => {
                let (w, h) = (a.w * 2 / 3, a.h * 2 / 3);
                Rect { x: a.x + (a.w - w) / 2, y: a.y + (a.h - h) / 2, w, h }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remember_dedupes_caps_and_skips_blank() {
        let mut h = VecDeque::new();
        assert!(remember(&mut h, "a".into()));
        assert!(remember(&mut h, "b".into()));
        assert!(!remember(&mut h, "b".into()));
        assert!(remember(&mut h, "a".into()));
        assert_eq!(h, ["a", "b"]);
        assert!(!remember(&mut h, "  \n".into()));
        assert!(!remember(&mut h, "x".repeat(CLIP_MAX_CHARS + 1)));
        for i in 0..100 {
            remember(&mut h, i.to_string());
        }
        assert_eq!(h.len(), CLIP_KEEP);
    }

    #[test]
    fn snippets_parse_or_empty() {
        assert_eq!(parse_snippets(r#"[{"name":"sig","text":"hi"}]"#)[0].text, "hi");
        assert!(parse_snippets("{").is_empty());
    }

    #[test]
    fn snap_places_inside_work_area() {
        // A second monitor to the right, below a 25px menu bar.
        let a = Rect { x: 1920, y: 25, w: 1441, h: 875 };
        assert_eq!(Snap::LeftHalf.place(a), Rect { x: 1920, y: 25, w: 720, h: 875 });
        assert_eq!(Snap::RightHalf.place(a), Rect { x: 2640, y: 25, w: 721, h: 875 });
        assert_eq!(Snap::BottomHalf.place(a), Rect { x: 1920, y: 462, w: 1441, h: 438 });
        assert_eq!(Snap::Center.place(a), Rect { x: 2160, y: 171, w: 960, h: 583 });
        assert_eq!(Snap::from_id("nope"), None);
    }
}
