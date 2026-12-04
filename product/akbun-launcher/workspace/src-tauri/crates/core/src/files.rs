//! File and folder search over an in-memory index of the home directory.
//!
//! The index is names and relative paths only, built by one walk that skips
//! hidden directories and known build and cache trees. A search scans it
//! without allocating per entry, so a keystroke costs a few milliseconds and
//! never touches the disk.

use serde::Serialize;
use std::collections::VecDeque;
use std::fs;
use std::path::{Path, PathBuf};

/// Directories that hold many files nobody searches for by name.
const SKIP: &[&str] = &[
    "node_modules",
    "target",
    "__pycache__",
    "venv",
    "Library",
    "AppData",
    "vendor",
];

pub struct Entry {
    /// Relative to the index root, with `/` or `\` as the OS uses.
    rel: Box<str>,
    /// Byte offset of the file name inside `rel`.
    name_at: u32,
    is_dir: bool,
}

impl Entry {
    fn name(&self) -> &str {
        &self.rel[self.name_at as usize..]
    }
}

pub struct Index {
    pub root: PathBuf,
    pub entries: Vec<Entry>,
}

#[derive(Debug, Serialize)]
pub struct Hit {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

impl Index {
    pub fn empty(root: PathBuf) -> Self {
        Index {
            root,
            entries: Vec::new(),
        }
    }

    /// Walks `root` breadth first, at most `depth` levels down, and stops at
    /// `cap` entries. Breadth first means a cap hit drops the deepest files,
    /// never a whole top-level folder. Symlinks are listed but not followed,
    /// so a link loop cannot hang it.
    pub fn build(root: PathBuf, depth: usize, cap: usize) -> Self {
        let mut entries = Vec::new();
        let mut queue = VecDeque::from([(root.clone(), depth)]);
        while let Some((dir, left)) = queue.pop_front() {
            if !list(&root, &dir, cap, &mut entries, |sub| {
                if left > 0 {
                    queue.push_back((sub, left - 1));
                }
            }) {
                break;
            }
        }
        Index { root, entries }
    }

    /// Best `limit` matches by file name, ASCII case ignored.
    pub fn search(&self, query: &str, limit: usize) -> Vec<Hit> {
        let q = query.trim().as_bytes();
        if q.is_empty() {
            return Vec::new();
        }
        let mut found: Vec<(u8, &Entry)> = self
            .entries
            .iter()
            .filter_map(|e| Some((score(e.name().as_bytes(), q)?, e)))
            .collect();
        // Better score first, then folders, then the path closer to home.
        // ponytail: full sort of every match; a two-letter query can match
        // tens of thousands, still under 10 ms. Use select_nth if it shows.
        found.sort_unstable_by(|a, b| {
            b.0.cmp(&a.0)
                .then(b.1.is_dir.cmp(&a.1.is_dir))
                .then(a.1.rel.len().cmp(&b.1.rel.len()))
        });
        found
            .into_iter()
            .take(limit)
            .map(|(_, e)| Hit {
                name: e.name().to_string(),
                path: self.root.join(&*e.rel).to_string_lossy().into_owned(),
                is_dir: e.is_dir,
            })
            .collect()
    }
}

/// Adds `dir`'s children and hands each searchable subdirectory to `descend`.
/// Returns false once the cap is reached.
fn list(root: &Path, dir: &Path, cap: usize, out: &mut Vec<Entry>, mut descend: impl FnMut(PathBuf)) -> bool {
    let Ok(read) = fs::read_dir(dir) else {
        return true;
    };
    for entry in read.flatten() {
        if out.len() >= cap {
            return false;
        }
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with('.') {
            continue;
        }
        let path = entry.path();
        let Ok(rel) = path.strip_prefix(root) else {
            continue;
        };
        let rel: Box<str> = rel.to_string_lossy().into();
        let is_dir = entry.file_type().is_ok_and(|t| t.is_dir());
        out.push(Entry {
            name_at: (rel.len() - name.len()) as u32,
            rel,
            is_dir,
        });
        if is_dir && !SKIP.contains(&&*name) {
            descend(path);
        }
    }
    true
}

/// 3 exact, 2 prefix, 1 word prefix, 0 anywhere, None for no match.
fn score(name: &[u8], q: &[u8]) -> Option<u8> {
    let at = |i: usize| name.get(i..i + q.len()).is_some_and(|w| w.eq_ignore_ascii_case(q));
    if name.len() == q.len() && at(0) {
        return Some(3);
    }
    if at(0) {
        return Some(2);
    }
    let mut best = None;
    for i in 1..name.len().saturating_sub(q.len()) + 1 {
        if at(i) {
            if matches!(name[i - 1], b' ' | b'-' | b'_' | b'.') {
                return Some(1);
            }
            best = Some(0);
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn walk_skips_hidden_and_heavy_dirs_and_search_ranks() {
        let root = std::env::temp_dir().join(format!("launcher-files-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        for dir in ["Documents/report", "project/node_modules/report-lib", ".git/report"] {
            fs::create_dir_all(root.join(dir)).unwrap();
        }
        for file in ["Documents/Report.pdf", "Documents/q3-report.txt", "Documents/reporting.md", "project/node_modules/x.txt"] {
            fs::write(root.join(file), "").unwrap();
        }
        let index = Index::build(root.clone(), 8, 1000);
        // node_modules itself is listed, its contents are not; .git is skipped.
        let names: Vec<_> = index.entries.iter().map(Entry::name).collect();
        assert!(names.contains(&"node_modules") && !names.contains(&"report-lib"));
        assert!(!names.contains(&".git"));

        let hits: Vec<_> = index.search("REPORT", 10).into_iter().map(|h| h.name).collect();
        assert_eq!(hits, ["report", "Report.pdf", "reporting.md", "q3-report.txt"]);
        assert!(index.search("report", 1)[0].is_dir);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn cap_stops_the_walk() {
        let root = std::env::temp_dir().join(format!("launcher-cap-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        for i in 0..20 {
            fs::write(root.join(format!("f{i}")), "").unwrap();
        }
        assert_eq!(Index::build(root.clone(), 2, 5).entries.len(), 5);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn score_tiers() {
        assert_eq!(score(b"notes", b"notes"), Some(3));
        assert_eq!(score(b"notes.md", b"note"), Some(2));
        assert_eq!(score(b"my-notes", b"note"), Some(1));
        assert_eq!(score(b"keynotes", b"note"), Some(0));
        assert_eq!(score(b"keys", b"note"), None);
    }
}
