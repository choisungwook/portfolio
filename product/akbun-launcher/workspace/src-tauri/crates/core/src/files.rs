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
    depth: usize,
    cap: usize,
}

#[derive(Debug, Serialize)]
pub struct Hit {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

impl Index {
    /// Walks `root` breadth first, at most `depth` levels down, and stops at
    /// `cap` entries. Breadth first means a cap hit drops the deepest files,
    /// never a whole top-level folder. Symlinks are listed but not followed,
    /// so a link loop cannot hang it.
    pub fn build(root: PathBuf, depth: usize, cap: usize) -> Self {
        let mut index = Index { root, entries: Vec::new(), depth, cap };
        let root = index.root.clone();
        index.walk(root, depth);
        index
    }

    /// `apply` for a change to a path's contents or metadata rather than its
    /// existence. A folder already indexed is left alone: Windows reports
    /// every child change as a write to the parent too, and re-walking
    /// Documents on each save would hold the index for seconds. A folder
    /// that really appeared comes as a create or rename and goes to `apply`.
    pub fn touch(&mut self, path: &Path) {
        let indexed_dir = path.is_dir()
            && path.strip_prefix(&self.root).is_ok_and(|rel| {
                let rel = rel.iter().collect::<PathBuf>();
                let rel = rel.to_string_lossy();
                self.entries.iter().any(|e| e.is_dir && *e.rel == *rel)
            });
        if !indexed_dir {
            self.apply(path);
        }
    }

    fn walk(&mut self, dir: PathBuf, depth: usize) {
        let mut queue = VecDeque::from([(dir, depth)]);
        while let Some((dir, left)) = queue.pop_front() {
            if !list(&self.root, &dir, self.cap, &mut self.entries, |sub| {
                if left > 0 {
                    queue.push_back((sub, left - 1));
                }
            }) {
                break;
            }
        }
    }

    /// Brings one changed path up to date, whatever the change was: its old
    /// entry and everything under it go, and whatever is there now comes back
    /// in, a new folder with its contents. Paths the walk would not have
    /// listed (hidden, inside a skipped tree, too deep, outside the root) are
    /// ignored, so a file watcher can pass every event it gets. At the cap
    /// it keeps what arrives first rather than the shallowest entries a walk
    /// would keep.
    pub fn apply(&mut self, path: &Path) {
        let Ok(rel) = path.strip_prefix(&self.root) else {
            return;
        };
        let parts: Vec<_> = rel.iter().map(|p| p.to_string_lossy()).collect();
        let Some((name, parents)) = parts.split_last() else {
            return;
        };
        if parts.len() > self.depth + 1
            || name.starts_with('.')
            || parents.iter().any(|p| p.starts_with('.') || SKIP.contains(&&**p))
        {
            return;
        }
        // ponytail: linear scan per event, about 1 ms at the 300k cap. A
        // sorted index would make it a range removal if bursts ever show.
        // Rebuilt from its parts so the separators match the walk's on Windows.
        let rel_str = rel.iter().collect::<PathBuf>().to_string_lossy().into_owned();
        let under = |e: &Entry| {
            e.rel.strip_prefix(rel_str.as_str()).is_some_and(|rest| rest.is_empty() || rest.starts_with(std::path::is_separator))
        };
        self.entries.retain(|e| !under(e));
        let Ok(meta) = fs::symlink_metadata(path) else {
            return;
        };
        if self.entries.len() >= self.cap {
            return;
        }
        let rel: Box<str> = rel_str.into();
        self.entries.push(Entry { name_at: (rel.len() - name.len()) as u32, rel, is_dir: meta.is_dir() });
        if meta.is_dir() && !SKIP.contains(&&**name) && parts.len() <= self.depth {
            self.walk(path.to_path_buf(), self.depth - parts.len());
        }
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
    fn apply_adds_removes_and_ignores_like_the_walk() {
        let root = std::env::temp_dir().join(format!("launcher-apply-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("docs")).unwrap();
        let mut index = Index::build(root.clone(), 2, 1000);
        let names = |i: &Index| {
            let mut n: Vec<_> = i.entries.iter().map(|e| e.rel.replace('\\', "/")).collect();
            n.sort();
            n
        };

        fs::write(root.join("docs/plan.md"), "").unwrap();
        index.apply(&root.join("docs/plan.md"));
        index.apply(&root.join("docs/plan.md"));
        assert_eq!(names(&index), ["docs", "docs/plan.md"]);

        // A folder moved in arrives with its contents, depth limit kept.
        fs::create_dir_all(root.join("new/a/b")).unwrap();
        fs::write(root.join("new/a/note.txt"), "").unwrap();
        index.apply(&root.join("new"));
        assert_eq!(names(&index), ["docs", "docs/plan.md", "new", "new/a", "new/a/b", "new/a/note.txt"]);

        // Removing a folder drops everything under it but not a sibling
        // whose name only starts the same.
        fs::create_dir_all(root.join("newer")).unwrap();
        index.apply(&root.join("newer"));
        fs::remove_dir_all(root.join("new")).unwrap();
        index.apply(&root.join("new"));
        assert_eq!(names(&index), ["docs", "docs/plan.md", "newer"]);

        // Hidden, skipped, too deep and outside the root change nothing.
        for p in [".cache/x", "node_modules/x", "docs/.tmp", "a/b/c/d"] {
            let path = root.join(p);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, "").unwrap();
            index.apply(&path);
        }
        index.apply(Path::new("/elsewhere/file"));
        assert_eq!(names(&index), ["docs", "docs/plan.md", "newer"]);

        // A write to an indexed folder does not re-walk it; a file is applied.
        fs::write(root.join("docs/late.md"), "").unwrap();
        index.touch(&root.join("docs"));
        assert_eq!(names(&index), ["docs", "docs/plan.md", "newer"]);
        index.touch(&root.join("docs/late.md"));
        assert_eq!(names(&index), ["docs", "docs/late.md", "docs/plan.md", "newer"]);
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
