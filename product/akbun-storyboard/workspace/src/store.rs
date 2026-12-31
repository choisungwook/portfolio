//! SQLite storage. Every surface (web, CLI, MCP) goes through these functions.

use anyhow::{Context, Result, anyhow, bail};
use rusqlite::{Connection, params, params_from_iter, types::Value as Sql};
use serde_json::{Map, Value, json};
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, PartialEq)]
pub enum Kind {
    Text,
    Int,
    Real,
    Json,
}
use Kind::*;

/// A table the generic add/update/delete ops work on.
pub struct Entity {
    pub name: &'static str,
    pub table: &'static str,
    /// Column that must be given on add (the owner), or "" for none.
    pub parent: &'static str,
    /// True when rows are ordered by a `pos` column.
    pub ordered: bool,
    pub cols: &'static [(&'static str, Kind, &'static str)],
}

pub const PROJECT: Entity = Entity {
    name: "project",
    table: "projects",
    parent: "",
    ordered: false,
    cols: &[
        ("title", Text, "Working title"),
        ("genre", Text, "Genre id, e.g. it-handson"),
        ("message", Text, "Core message in one sentence"),
        ("audience", Text, "Who watches"),
        ("intent", Text, "Why the video is structured this way"),
        ("source_summary", Text, "Summary of the source idea or post"),
        ("motion_style", Text, "English style sentence for motion graphic scenes"),
        ("production", Json, "Array of shared production rules"),
        ("answer_scene", Int, "Scene number where the hook's promise is shown"),
        ("reaction", Json, "{scene, text}: the element that makes viewers respond"),
        ("status", Text, "draft | ready | recording | editing | published"),
        ("aspect", Text, "Shape of the picture: 16:9, or 9:16 for a vertical video such as a YouTube Short"),
    ],
};

pub const PART: Entity = Entity {
    name: "part",
    table: "parts",
    parent: "project_id",
    ordered: true,
    cols: &[
        ("project_id", Int, "Owner project"),
        ("key", Text, "Short id scenes refer to, e.g. hook"),
        ("title", Text, "Part title"),
    ],
};

pub const SCENE: Entity = Entity {
    name: "scene",
    table: "scenes",
    parent: "project_id",
    ordered: true,
    cols: &[
        ("project_id", Int, "Owner project"),
        ("part", Text, "Part key"),
        ("dur", Real, "Length in seconds"),
        ("shot", Text, "Shot id, e.g. screen-zoom"),
        ("move", Text, "Camera move id, e.g. punch-in"),
        ("move_note", Text, "Numbers for the move, e.g. 100->140%, 0.3s"),
        ("source", Text, "screen recording | filming | motion graphic | photo"),
        ("sketch", Text, "English description used to draw the sketch"),
        ("description", Text, "What is on screen"),
        ("intent", Text, "Why the scene is drawn this way"),
        ("narration", Text, "Script spoken in this scene"),
        ("voice", Text, "live | adr | none"),
        ("adr_reason", Text, "Why the voice is recorded afterwards"),
        ("overlay", Text, "Captions or motion graphics laid on top"),
        ("sfx", Json, "Array of sound effect descriptions"),
        ("beats", Json, "Array of [time, screen, caption/sound]"),
        ("record", Text, "How to record it"),
        ("ai_prompt", Text, "English prompt for AI video generation"),
        ("media_id", Int, "Image shown on the card (sketch or photo)"),
        ("status", Text, "todo | sketched | changes | approved | recorded | done. changes = the person asked for a redo, approved = keep as is"),
        ("x", Real, "Board position of the card's left edge in pixels, or null to place it automatically. Moving a card does not change the play order"),
        ("y", Real, "Board position of the card's top edge in pixels, or null to place it automatically"),
    ],
};

pub const KEYFRAME: Entity = Entity {
    name: "keyframe",
    table: "keyframes",
    parent: "scene_id",
    ordered: false,
    cols: &[
        ("scene_id", Int, "Owner scene, fixed on creation"),
        ("at", Real, "Unique seconds from scene start, up to and including scene duration"),
        ("visual", Text, "On-screen action or continuity cue"),
        ("prompt", Text, "English image generation prompt"),
        ("caption", Text, "Caption at this instant"),
        ("sfx", Text, "Sound cue at this instant"),
        ("zoom", Real, "Camera magnification, 1 to 20"),
        ("x", Real, "Horizontal focus from left, 0 to 1 (default 0.5)"),
        ("y", Real, "Vertical focus from top, 0 to 1 (default 0.5)"),
        ("easing", Text, "Interpolation to the next keyframe"),
        ("media_id", Int, "Image uploaded with this scene's project_id, or null to detach"),
    ],
};

pub const MUSIC: Entity = Entity {
    name: "music",
    table: "music",
    parent: "project_id",
    ordered: true,
    cols: &[
        ("project_id", Int, "Owner project"),
        ("type", Text, "bgm (background music) | sfx (sound effect)"),
        ("key", Text, "Short id, e.g. bgm1 or whoosh"),
        ("from_scene", Int, "First scene number (inclusive)"),
        ("to_scene", Int, "Last scene number (inclusive)"),
        ("title", Text, "Chosen track title"),
        ("url", Text, "Where the track lives"),
        ("mood", Text, "Mood in a word or two"),
        ("genre", Text, "Music genre"),
        ("bpm", Real, "Tempo"),
        ("instruments", Text, "Lead instruments"),
        ("energy", Text, "How energy changes across the range"),
        ("search_keywords", Text, "English keywords for a music library"),
        ("generation_prompt", Text, "English prompt for music generation"),
        ("note", Text, "Free note"),
    ],
};

pub const IDEA: Entity = Entity {
    name: "idea",
    table: "ideas",
    parent: "",
    ordered: false,
    cols: &[
        ("project_id", Int, "Project it belongs to, or null for the inbox"),
        ("body", Text, "The idea. Shown as a sticky note on the project's board"),
        ("tags", Text, "Comma separated tags"),
        ("media_id", Int, "Attached image"),
        ("x", Real, "Board position of the note's left edge in pixels, or null to place it automatically"),
        ("y", Real, "Board position of the note's top edge in pixels, or null to place it automatically"),
        ("w", Real, "Note width in pixels, or null for the default 220"),
    ],
};

pub const COMMENT: Entity = Entity {
    name: "comment",
    table: "comments",
    parent: "project_id",
    ordered: false,
    cols: &[
        ("project_id", Int, "Owner project"),
        ("scene_id", Int, "Scene the comment is on, or null for the project"),
        ("author", Text, "Who wrote it: me, claude, codex, gemini ..."),
        ("body", Text, "Comment text"),
        ("resolved", Int, "1 when handled"),
        ("x", Real, "Pin on the scene image, 0 (left) to 1 (right), or null for no pin"),
        ("y", Real, "Pin on the scene image, 0 (top) to 1 (bottom), or null for no pin"),
    ],
};

pub const SHEET: Entity = Entity {
    name: "sheet",
    table: "sheets",
    parent: "project_id",
    ordered: true,
    cols: &[
        ("project_id", Int, "Owner project"),
        ("type", Text, "character | prop | place | effect"),
        ("name", Text, "What it is called, e.g. Skier"),
        ("look", Text, "Fixed look: the sentences that go into every image prompt this appears in"),
        ("avoid", Text, "What must never appear or change"),
        ("note", Text, "Free note"),
        ("status", Text, "draft | changes | approved. changes = the person asked for a redo, approved = keep as is"),
    ],
};

pub const CELL: Entity = Entity {
    name: "cell",
    table: "cells",
    parent: "sheet_id",
    ordered: true,
    cols: &[
        ("sheet_id", Int, "Owner sheet"),
        ("section", Text, "Heading the cell sits under, e.g. Expressions"),
        ("name", Text, "What the picture shows, e.g. Side or Tired"),
        ("prompt", Text, "English prompt the picture was made with"),
        ("media_id", Int, "The picture, or null while there is none"),
    ],
};

/// The cells a new sheet starts with, as (section, names). Nothing depends on these names afterwards.
pub fn default_cells(kind: &str) -> Option<&'static [(&'static str, &'static [&'static str])]> {
    Some(match kind {
        "character" => &[
            ("Views", &["Face close-up", "Full body, front", "Full body, side", "Full body, three-quarter back"]),
            ("Expressions", &["Focused", "Surprised", "Straining", "Tired", "Happy"]),
        ],
        "prop" => &[("Views", &["Whole", "Another angle"]), ("States", &["Before", "After"])],
        "place" => &[("Views", &["Wide view", "Layout from above"]), ("Spots", &["Main spot"])],
        "effect" => &[("Stages", &["Weak", "Medium", "Strong"])],
        _ => return None,
    })
}

pub const ENTITIES: [&Entity; 9] = [&PROJECT, &PART, &SCENE, &KEYFRAME, &MUSIC, &IDEA, &COMMENT, &SHEET, &CELL];

/// Every place a picture can be used. Cleanup keeps what is listed here.
const USED_MEDIA: &str = "SELECT media_id FROM scenes WHERE media_id IS NOT NULL
    UNION ALL SELECT media_id FROM keyframes WHERE media_id IS NOT NULL
    UNION ALL SELECT media_id FROM ideas WHERE media_id IS NOT NULL
    UNION ALL SELECT media_id FROM cells WHERE media_id IS NOT NULL";

/// The pictures of project ?1: uploaded for it, or used in it. Keyframe pictures are always uploaded for it.
const PROJECT_MEDIA: &str = "SELECT id FROM media WHERE project_id=?1
    UNION SELECT media_id FROM scenes WHERE project_id=?1 AND media_id IS NOT NULL
    UNION SELECT media_id FROM ideas WHERE project_id=?1 AND media_id IS NOT NULL
    UNION SELECT media_id FROM cells WHERE media_id IS NOT NULL AND sheet_id IN (SELECT id FROM sheets WHERE project_id=?1)";

const SCHEMA: &str = r#"
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS media(id INTEGER PRIMARY KEY, project_id INTEGER, name TEXT NOT NULL DEFAULT '', ext TEXT NOT NULL DEFAULT 'png', bytes INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY, title TEXT NOT NULL DEFAULT 'Untitled', genre TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '', audience TEXT NOT NULL DEFAULT '', intent TEXT NOT NULL DEFAULT '', source_summary TEXT NOT NULL DEFAULT '', motion_style TEXT NOT NULL DEFAULT '', production TEXT NOT NULL DEFAULT '[]', answer_scene INTEGER, reaction TEXT NOT NULL DEFAULT 'null', status TEXT NOT NULL DEFAULT 'draft', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS parts(id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, pos REAL NOT NULL DEFAULT 0, key TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS scenes(id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, pos REAL NOT NULL DEFAULT 0, part TEXT NOT NULL DEFAULT '', dur REAL NOT NULL DEFAULT 5, shot TEXT NOT NULL DEFAULT '', move TEXT NOT NULL DEFAULT '', move_note TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', sketch TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', intent TEXT NOT NULL DEFAULT '', narration TEXT NOT NULL DEFAULT '', voice TEXT NOT NULL DEFAULT 'none', adr_reason TEXT NOT NULL DEFAULT '', overlay TEXT NOT NULL DEFAULT '', sfx TEXT NOT NULL DEFAULT '[]', beats TEXT NOT NULL DEFAULT '[]', record TEXT NOT NULL DEFAULT '', ai_prompt TEXT NOT NULL DEFAULT '', media_id INTEGER REFERENCES media(id) ON DELETE SET NULL, status TEXT NOT NULL DEFAULT 'todo');
CREATE TABLE IF NOT EXISTS keyframes(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scene_id INTEGER NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
    at REAL NOT NULL CHECK(at >= 0),
    visual TEXT NOT NULL DEFAULT '', prompt TEXT NOT NULL DEFAULT '',
    caption TEXT NOT NULL DEFAULT '', sfx TEXT NOT NULL DEFAULT '',
    zoom REAL NOT NULL DEFAULT 1 CHECK(zoom BETWEEN 1 AND 20),
    x REAL NOT NULL DEFAULT 0.5 CHECK(x BETWEEN 0 AND 1),
    y REAL NOT NULL DEFAULT 0.5 CHECK(y BETWEEN 0 AND 1),
    easing TEXT NOT NULL DEFAULT 'linear' CHECK(easing IN ('linear','ease-in-out','hold')),
    media_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
    UNIQUE(scene_id, at)
);
CREATE INDEX IF NOT EXISTS keyframe_media ON keyframes(media_id);
CREATE TRIGGER IF NOT EXISTS scene_duration_guard BEFORE UPDATE OF dur ON scenes
WHEN EXISTS(SELECT 1 FROM keyframes WHERE scene_id=NEW.id AND at>NEW.dur)
BEGIN SELECT RAISE(ABORT, 'Move or delete later keyframes before shortening the scene'); END;
CREATE TABLE IF NOT EXISTS music(id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, pos REAL NOT NULL DEFAULT 0, type TEXT NOT NULL DEFAULT 'bgm', key TEXT NOT NULL DEFAULT '', from_scene INTEGER, to_scene INTEGER, title TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', mood TEXT NOT NULL DEFAULT '', genre TEXT NOT NULL DEFAULT '', bpm REAL, instruments TEXT NOT NULL DEFAULT '', energy TEXT NOT NULL DEFAULT '', search_keywords TEXT NOT NULL DEFAULT '', generation_prompt TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS ideas(id INTEGER PRIMARY KEY, project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL, body TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '', media_id INTEGER REFERENCES media(id) ON DELETE SET NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, scene_id INTEGER REFERENCES scenes(id) ON DELETE CASCADE, author TEXT NOT NULL DEFAULT 'me', body TEXT NOT NULL DEFAULT '', resolved INTEGER NOT NULL DEFAULT 0, x REAL, y REAL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS sheets(
    id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, pos REAL NOT NULL DEFAULT 0,
    type TEXT NOT NULL CONSTRAINT sheet_type CHECK(type IN ('character','prop','place','effect')),
    name TEXT NOT NULL DEFAULT '', look TEXT NOT NULL DEFAULT '', avoid TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft'
);
-- No ON DELETE on media_id: an older version cleaning up pictures does not know this table, and must fail instead of deleting them.
CREATE TABLE IF NOT EXISTS cells(
    id INTEGER PRIMARY KEY, sheet_id INTEGER NOT NULL REFERENCES sheets(id) ON DELETE CASCADE, pos REAL NOT NULL DEFAULT 0,
    section TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '', prompt TEXT NOT NULL DEFAULT '', media_id INTEGER REFERENCES media(id)
);
CREATE INDEX IF NOT EXISTS cell_media ON cells(media_id);
CREATE TABLE IF NOT EXISTS scene_sheets(
    scene_id INTEGER NOT NULL REFERENCES scenes(id) ON DELETE CASCADE, sheet_id INTEGER NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
    PRIMARY KEY(scene_id, sheet_id)
);
CREATE INDEX IF NOT EXISTS scene_sheet ON scene_sheets(sheet_id);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rev(n INTEGER NOT NULL);
INSERT INTO rev SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM rev);
"#;

pub struct Store {
    pub conn: Connection,
    pub dir: PathBuf,
}

impl Store {
    pub fn open(dir: &Path) -> Result<Store> {
        std::fs::create_dir_all(dir)?;
        let dir = &std::fs::canonicalize(dir)?; // absolute paths in settings and messages
        let conn = Connection::open(dir.join("storyboard.db"))?;
        conn.busy_timeout(std::time::Duration::from_secs(5))?;
        conn.execute_batch("PRAGMA foreign_keys=ON;")?;
        conn.execute_batch(SCHEMA)?;
        // CREATE TABLE IF NOT EXISTS leaves existing tables alone, so later columns are added here.
        let aspect = "TEXT NOT NULL DEFAULT '16:9' CONSTRAINT aspect_is_16_9_or_9_16 CHECK(aspect IN ('16:9','9:16'))";
        for (table, col, decl) in [("comments", "x", "REAL"), ("comments", "y", "REAL"), ("scenes", "x", "REAL"), ("scenes", "y", "REAL"), ("ideas", "x", "REAL"), ("ideas", "y", "REAL"), ("ideas", "w", "REAL"), ("projects", "aspect", aspect)] {
            let known: bool = conn.query_row("SELECT COUNT(*)>0 FROM pragma_table_info(?1) WHERE name=?2", [table, col], |r| r.get(0))?;
            if !known {
                conn.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN {col} {decl};"))?;
            }
        }
        // Check the current duration and image owner in the same write as the edit.
        for event in ["INSERT", "UPDATE"] {
            conn.execute_batch(&format!(
                "CREATE TRIGGER IF NOT EXISTS keyframe_guard_{event} BEFORE {event} ON keyframes BEGIN
                   SELECT RAISE(ABORT, 'Keyframe exceeds scene duration')
                     WHERE NEW.at > (SELECT dur FROM scenes WHERE id=NEW.scene_id);
                   SELECT RAISE(ABORT, 'Keyframe image must belong to the same project')
                     WHERE NEW.media_id IS NOT NULL AND NOT EXISTS(
                       SELECT 1 FROM scenes s JOIN media m ON m.project_id=s.project_id
                       WHERE s.id=NEW.scene_id AND m.id=NEW.media_id);
                 END;"
            ))?;
        }
        // Every write bumps rev so open browsers notice changes made by the CLI or MCP.
        for t in ["projects", "parts", "scenes", "keyframes", "music", "ideas", "comments", "sheets", "cells", "scene_sheets", "media", "settings"] {
            for ev in ["INSERT", "UPDATE", "DELETE"] {
                conn.execute_batch(&format!(
                    "CREATE TRIGGER IF NOT EXISTS rev_{t}_{ev} AFTER {ev} ON {t} BEGIN UPDATE rev SET n=n+1; END;"
                ))?;
            }
        }
        Ok(Store { conn, dir: dir.to_path_buf() })
    }

    pub fn rev(&self) -> Result<i64> {
        Ok(self.conn.query_row("SELECT n FROM rev", [], |r| r.get(0))?)
    }

    fn col_kind(e: &Entity, name: &str) -> Option<Kind> {
        e.cols.iter().find(|c| c.0 == name).map(|c| c.1)
    }

    fn to_sql(kind: Kind, v: &Value) -> Result<Sql> {
        Ok(match (kind, v) {
            // Text and JSON columns are NOT NULL; only numbers and references may be empty.
            (Text, Value::Null) => Sql::Text(String::new()),
            (_, Value::Null) if kind != Json => Sql::Null,
            (Json, v) => Sql::Text(v.to_string()),
            (Text, Value::String(s)) => Sql::Text(s.clone()),
            (Text, v) => Sql::Text(v.to_string()),
            (Int, Value::Bool(b)) => Sql::Integer(*b as i64),
            (Int, v) => Sql::Integer(match v.as_i64() {
                Some(i) => i,
                None => num(v)? as i64,
            }),
            (Real, v) => Sql::Real(num(v)?),
        })
    }

    /// One row as a JSON object, with JSON columns parsed back.
    pub fn get(&self, e: &Entity, id: i64) -> Result<Value> {
        self.select(e, "id=?1", &[Sql::Integer(id)])?
            .pop()
            .ok_or_else(|| anyhow!("{} {id} not found", e.name))
    }

    pub fn select(&self, e: &Entity, filter: &str, args: &[Sql]) -> Result<Vec<Value>> {
        let order = if e.ordered { "pos, id" } else if e.table == KEYFRAME.table { "at, id" } else { "id" };
        let sql = format!("SELECT * FROM {} WHERE {filter} ORDER BY {order}", e.table);
        let mut st = self.conn.prepare(&sql)?;
        let names: Vec<String> = st.column_names().map(|s| s.to_string()).collect();
        let rows = st.query_map(params_from_iter(args.iter()), |r| {
            let mut m = Map::new();
            for (i, n) in names.iter().enumerate() {
                let v: Sql = r.get(i)?;
                let j = match v {
                    Sql::Null => Value::Null,
                    Sql::Integer(x) => json!(x),
                    // 7.0 -> 7 so exports match hand-written storyboard.json
                    Sql::Real(x) if x.fract() == 0.0 && x.abs() < 1e15 => json!(x as i64),
                    Sql::Real(x) => json!(x),
                    Sql::Text(s) if Self::col_kind(e, n) == Some(Json) => {
                        serde_json::from_str(&s).unwrap_or(Value::String(s))
                    }
                    Sql::Text(s) => Value::String(s),
                    Sql::Blob(_) => Value::Null,
                };
                m.insert(n.clone(), j);
            }
            Ok(Value::Object(m))
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn keyframes(&self, scene_id: i64) -> Result<Value> {
        Ok(Value::Array(self.select(&KEYFRAME, "scene_id=?1", &[Sql::Integer(scene_id)])?))
    }

    fn check_fields(e: &Entity, obj: &Map<String, Value>) -> Result<()> {
        if e.table == KEYFRAME.table {
            for (k, v) in obj {
                if k == "id" {
                    continue;
                }
                match Self::col_kind(e, k) {
                    Some(Int) if k == "media_id" && v.is_null() => (),
                    Some(Int) if v.as_i64().is_some() => (),
                    Some(Real) if v.as_f64().is_some() => (),
                    Some(Text) if v.is_string() => (),
                    _ => bail!("invalid keyframe field or value: {k}"),
                }
            }
        }
        if e.table != "comments" {
            return Ok(());
        }
        for k in ["x", "y"] {
            if let Some(v) = obj.get(k).and_then(Value::as_f64).filter(|v| !(0.0..=1.0).contains(v)) {
                bail!("{k} must be between 0 and 1 (fraction of the image), got {v}");
            }
        }
        Ok(())
    }

    pub fn add(&self, e: &Entity, args: &Value) -> Result<Value> {
        let obj = args.as_object().ok_or_else(|| anyhow!("arguments must be an object"))?;
        Self::check_fields(e, obj)?;
        if !e.parent.is_empty() && obj.get(e.parent).is_none_or(Value::is_null) {
            bail!("{} is required", e.parent);
        }
        if e.table == KEYFRAME.table && !obj.contains_key("at") {
            bail!("at is required");
        }
        let (mut cols, mut vals) = (vec![], vec![]);
        for (k, v) in obj {
            if let Some(kind) = Self::col_kind(e, k) {
                cols.push(k.clone());
                vals.push(Self::to_sql(kind, v)?);
            }
        }
        if e.ordered {
            let parent = obj.get(e.parent).map(num).transpose()?.unwrap_or(0.0) as i64;
            let pos: f64 = self.conn.query_row(
                &format!("SELECT COALESCE(MAX(pos),0)+1 FROM {} WHERE {}=?1", e.table, e.parent),
                [parent],
                |r| r.get(0),
            )?;
            cols.push("pos".into());
            vals.push(Sql::Real(pos));
        }
        let sql = if cols.is_empty() {
            format!("INSERT INTO {} DEFAULT VALUES", e.table)
        } else {
            let marks = (1..=cols.len()).map(|i| format!("?{i}")).collect::<Vec<_>>().join(",");
            format!("INSERT INTO {} ({}) VALUES ({marks})", e.table, cols.join(","))
        };
        self.conn.execute(&sql, params_from_iter(vals.iter()))?;
        let id = self.conn.last_insert_rowid();
        if let Some(after) = obj.get("after_id").and_then(Value::as_i64) {
            self.move_after(e, id, Some(after))?;
        }
        self.get(e, id)
    }

    pub fn update(&self, e: &Entity, args: &Value) -> Result<Value> {
        let id = id_of(args)?;
        let obj = args.as_object().unwrap();
        Self::check_fields(e, obj)?;
        if e.table == KEYFRAME.table && obj.contains_key("scene_id") {
            bail!("scene_id is fixed on creation");
        }
        let old_media = if obj.contains_key("media_id") { self.media_of(e, id) } else { None };
        let mut sets = vec![];
        let mut vals = vec![];
        for (k, v) in obj {
            if k == e.parent && !e.parent.is_empty() {
                continue; // moving rows between projects is not supported
            }
            if let Some(kind) = Self::col_kind(e, k) {
                vals.push(Self::to_sql(kind, v)?);
                sets.push(format!("{k}=?{}", vals.len()));
            }
        }
        if e.table == "projects" {
            sets.push("updated_at=CURRENT_TIMESTAMP".into());
        }
        if !sets.is_empty() {
            vals.push(Sql::Integer(id));
            let sql = format!("UPDATE {} SET {} WHERE id=?{}", e.table, sets.join(","), vals.len());
            if self.conn.execute(&sql, params_from_iter(vals.iter()))? == 0 {
                bail!("{} {id} not found", e.name);
            }
        }
        if let Some(m) = old_media {
            self.drop_media_if_unused(m)?; // a replaced picture should not keep using disk
        }
        self.get(e, id)
    }

    fn media_of(&self, e: &Entity, id: i64) -> Option<i64> {
        if !Self::col_kind(e, "media_id").is_some() {
            return None;
        }
        self.conn.query_row(&format!("SELECT media_id FROM {} WHERE id=?1", e.table), [id], |r| r.get(0)).ok().flatten()
    }

    fn ids(&self, sql: &str, id: i64) -> Result<Vec<i64>> {
        Ok(self.conn.prepare(sql)?.query_map([id], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?)
    }

    pub fn delete(&self, e: &Entity, id: i64) -> Result<Value> {
        let media: Vec<i64> = if e.table == "projects" {
            self.ids(PROJECT_MEDIA, id)?
        } else if e.table == SCENE.table {
            self.ids(
                "SELECT media_id FROM scenes WHERE id=?1 AND media_id IS NOT NULL
                 UNION SELECT media_id FROM keyframes WHERE scene_id=?1 AND media_id IS NOT NULL",
                id,
            )?
        } else if e.table == SHEET.table {
            self.ids("SELECT media_id FROM cells WHERE sheet_id=?1 AND media_id IS NOT NULL", id)?
        } else {
            self.media_of(e, id).into_iter().collect()
        };
        let n = self.conn.execute(&format!("DELETE FROM {} WHERE id=?1", e.table), [id])?;
        if n == 0 {
            bail!("{} {id} not found", e.name);
        }
        for m in media {
            self.drop_media_if_unused(m)?;
        }
        Ok(json!({"deleted": id}))
    }

    /// Put row `id` right after `after` (or first when None) and renumber pos.
    pub fn move_after(&self, e: &Entity, id: i64, after: Option<i64>) -> Result<()> {
        let parent: i64 = self.conn.query_row(
            &format!("SELECT {} FROM {} WHERE id=?1", e.parent, e.table),
            [id],
            |r| r.get(0),
        )?;
        let mut st = self
            .conn
            .prepare(&format!("SELECT id FROM {} WHERE {}=?1 AND id<>?2 ORDER BY pos, id", e.table, e.parent))?;
        let mut ids: Vec<i64> = st.query_map([parent, id], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?;
        let at = match after {
            None => 0,
            Some(a) => ids.iter().position(|x| *x == a).map(|i| i + 1).unwrap_or(ids.len()),
        };
        ids.insert(at, id);
        for (i, x) in ids.iter().enumerate() {
            self.conn
                .execute(&format!("UPDATE {} SET pos=?1 WHERE id=?2", e.table), params![i as f64 + 1.0, x])?;
        }
        Ok(())
    }

    // ---------- media ----------

    /// Folder holding image files: the `media_root` setting, or `<data>/media`.
    pub fn media_dir(&self) -> PathBuf {
        self.conn
            .query_row("SELECT value FROM settings WHERE key='media_root'", [], |r| r.get::<_, String>(0))
            .ok()
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| self.dir.join("media"))
    }

    pub fn media_path(&self, id: i64) -> Result<PathBuf> {
        let ext: String = self
            .conn
            .query_row("SELECT ext FROM media WHERE id=?1", [id], |r| r.get(0))
            .context("media not found")?;
        Ok(self.media_dir().join(format!("{id}.{ext}")))
    }

    pub fn media_add(&self, bytes: &[u8], name: &str, project_id: Option<i64>) -> Result<Value> {
        let ext = image_ext(name, bytes)?;
        let dir = self.media_dir();
        std::fs::create_dir_all(&dir)?;
        self.conn.execute(
            "INSERT INTO media(project_id, name, ext, bytes) VALUES (?1, ?2, ?3, ?4)",
            params![project_id, name, ext, bytes.len() as i64],
        )?;
        let id = self.conn.last_insert_rowid();
        std::fs::write(dir.join(format!("{id}.{ext}")), bytes)?;
        Ok(json!({"id": id, "url": format!("/media/{id}"), "name": name, "bytes": bytes.len()}))
    }

    fn drop_media_if_unused(&self, id: i64) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        let mut st = tx.prepare(&format!("DELETE FROM media WHERE id=?1 AND id NOT IN ({USED_MEDIA}) RETURNING ext"))?;
        let ext = st.query_map([id], |r| r.get::<_, String>(0))?.next().transpose()?;
        drop(st);
        if let Some(ext) = ext {
            // Keep the write lock until the old file is gone. SQLite can reuse media ids.
            let _ = std::fs::remove_file(self.media_dir().join(format!("{id}.{ext}")));
        }
        tx.commit()?;
        Ok(())
    }

    /// Check age and references in the delete itself. Fresh uploads may still be unattached.
    pub fn media_gc(&self) -> Result<Value> {
        let tx = self.conn.unchecked_transaction()?;
        let mut st = tx.prepare(&format!(
            "DELETE FROM media WHERE id NOT IN ({USED_MEDIA}) AND created_at < datetime('now', '-1 minute') RETURNING id, ext, bytes"
        ))?;
        let rows = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?)))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        drop(st);
        let root = self.media_dir();
        let mut freed = 0;
        for (id, ext, bytes) in &rows {
            let _ = std::fs::remove_file(root.join(format!("{id}.{ext}")));
            freed += bytes;
        }
        tx.commit()?;
        Ok(json!({"deleted": rows.len(), "freed_bytes": freed}))
    }

    pub fn settings(&self) -> Result<Value> {
        let default = self.dir.join("media");
        Ok(json!({"data_dir": self.dir.display().to_string(), "media_root": self.media_dir().display().to_string(),
            "default_media_root": default.display().to_string()}))
    }

    /// Change where images live and move the existing files there. An empty
    /// value goes back to `<data>/media`.
    pub fn set_media_root(&self, root: &str) -> Result<Value> {
        let new = if root.trim().is_empty() { self.dir.join("media") } else { PathBuf::from(root.trim()) };
        if !new.is_absolute() {
            bail!("media_root must be an absolute path");
        }
        let old = self.media_dir();
        std::fs::create_dir_all(&new)?;
        if new != old {
            let mut st = self.conn.prepare("SELECT id, ext FROM media")?;
            let files: Vec<String> = st.query_map([], |r| Ok(format!("{}.{}", r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?.collect::<rusqlite::Result<_>>()?;
            // Image files are named by id, so another folder's 1.png would be overwritten.
            if let Some(f) = files.iter().find(|f| new.join(f).exists()) {
                bail!("{} already has a file named {f}; choose an empty folder", new.display());
            }
            for f in files {
                let (from, to) = (old.join(&f), new.join(&f));
                if from.exists() && std::fs::rename(&from, &to).is_err() {
                    std::fs::copy(&from, &to)?; // across volumes rename fails
                    std::fs::remove_file(&from)?;
                }
            }
        }
        self.conn.execute(
            "INSERT INTO settings(key, value) VALUES ('media_root', ?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            [if root.trim().is_empty() { String::new() } else { new.display().to_string() }],
        )?;
        self.settings()
    }

    /// Disk use: database files, image folder, and images per project.
    pub fn storage(&self) -> Result<Value> {
        let size = |p: PathBuf| std::fs::metadata(p).map(|m| m.len()).unwrap_or(0);
        let db = ["storyboard.db", "storyboard.db-wal", "storyboard.db-shm"].iter().map(|f| size(self.dir.join(f))).sum::<u64>();
        let (count, bytes): (i64, i64) = self.conn.query_row("SELECT COUNT(*), COALESCE(SUM(bytes),0) FROM media", [], |r| Ok((r.get(0)?, r.get(1)?)))?;
        let (ucount, ubytes): (i64, i64) = self.conn.query_row(
            &format!("SELECT COUNT(*), COALESCE(SUM(bytes),0) FROM media WHERE id NOT IN ({USED_MEDIA})"),
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        Ok(json!({"data_dir": self.dir.display().to_string(), "db_bytes": db, "media_root": self.media_dir().display().to_string(),
            "media_count": count, "media_bytes": bytes, "unused_count": ucount, "unused_bytes": ubytes, "projects": self.project_list()?}))
    }

    // ---------- whole project ----------

    /// A project with everything it owns, scenes numbered, timed and placed on the board.
    pub fn project_tree(&self, id: i64) -> Result<Value> {
        let tx = self.conn.unchecked_transaction()?;
        let mut tree = self.read_project_tree(id)?;
        tx.commit()?;
        place(&mut tree);
        Ok(tree)
    }

    /// The layout alone: every card with its box, in the shape board_arrange takes back.
    pub fn board_get(&self, project: i64) -> Result<Value> {
        let t = self.project_tree(project)?;
        let short = |v: &Value| v.as_str().unwrap_or("").chars().take(60).collect::<String>();
        let mut items = vec![];
        for s in t["scenes"].as_array().into_iter().flatten() {
            let text = if s["description"] == "" { &s["narration"] } else { &s["description"] };
            items.push(json!({"type": "scene", "id": s["id"], "number": s["number"], "part": s["part"],
                "x": s["x"], "y": s["y"], "w": CARD.0, "h": CARD.1, "text": short(text)}));
        }
        for n in t["ideas"].as_array().into_iter().flatten() {
            let (w, h) = note_size(n);
            items.push(json!({"type": "idea", "id": n["id"], "picture": !n["media_id"].is_null(),
                "x": n["x"], "y": n["y"], "w": w, "h": h, "text": short(&n["body"])}));
        }
        let card = |v: &Value| (v["x"].as_f64().unwrap_or(0.0), v["y"].as_f64().unwrap_or(0.0), v["w"].as_f64().unwrap_or(0.0), v["h"].as_f64().unwrap_or(0.0));
        let name = |v: &Value| format!("{} {}", v["type"].as_str().unwrap_or(""), v["id"]);
        let mut overlaps = vec![];
        for (i, a) in items.iter().enumerate() {
            overlaps.extend(items[i + 1..].iter().filter(|b| crosses(card(a), card(b))).map(|b| json!([name(a), name(b)])));
        }
        let edges = items.iter().map(card).map(|b| (b.0, b.1, b.0 + b.2, b.1 + b.3));
        let bounds = edges.reduce(|a, b| (a.0.min(b.0), a.1.min(b.1), a.2.max(b.2), a.3.max(b.3)));
        let bounds = bounds.map(|b| json!({"left": b.0, "top": b.1, "right": b.2, "bottom": b.3}));
        Ok(json!({"project_id": project, "title": t["title"], "board": t["board"], "bounds": bounds, "overlaps": overlaps, "items": items}))
    }

    /// Store the positions the board shows now, so that placing one card moves no other.
    /// A scene fixes every card. A note fixes the notes and leaves the scenes in their grid.
    pub fn board_pin(&self, project: i64, scenes: bool) -> Result<()> {
        let mut t = self.read_project_tree(project)?;
        place(&mut t);
        for (key, table) in [("scenes", "scenes"), ("ideas", "ideas")] {
            if key == "scenes" && !scenes {
                continue;
            }
            for v in t[key].as_array().into_iter().flatten() {
                let sql = format!("UPDATE {table} SET x=?1, y=?2 WHERE id=?3 AND (x IS NULL OR y IS NULL)");
                self.conn.execute(&sql, params![v["x"].as_f64(), v["y"].as_f64(), id_of(v)?])?;
            }
        }
        Ok(())
    }

    /// Store board positions, all or none. Without items every card goes back to automatic placement.
    pub fn board_arrange(&self, project: i64, items: Option<&Vec<Value>>) -> Result<Value> {
        let tx = self.conn.unchecked_transaction()?;
        self.get(&PROJECT, project)?;
        let Some(items) = items else {
            tx.execute("UPDATE scenes SET x=NULL, y=NULL WHERE project_id=?1", [project])?;
            tx.execute("UPDATE ideas SET x=NULL, y=NULL WHERE project_id=?1", [project])?;
            tx.commit()?;
            return Ok(json!({"board": "auto"}));
        };
        let placed = |kind: &str| items.iter().any(|i| i["type"] == kind && !i["x"].is_null());
        if placed("scene") || placed("idea") {
            self.board_pin(project, placed("scene"))?;
        }
        for i in items {
            let e = match i["type"].as_str() {
                Some("scene") => &SCENE,
                Some("idea") => &IDEA,
                _ => bail!("item type must be scene or idea"),
            };
            if i["x"].is_null() != i["y"].is_null() {
                bail!("{} {}: give both x and y, or null for both", e.name, i["id"]);
            }
            let at = |k: &str| if i[k].is_null() { Ok(None) } else { num(&i[k]).map(Some) };
            let sql = format!("UPDATE {} SET x=?1, y=?2 WHERE id=?3 AND project_id=?4", e.table);
            if tx.execute(&sql, params![at("x")?, at("y")?, id_of(i)?, project])? == 0 {
                bail!("{} {} is not in project {project}", e.name, i["id"]);
            }
        }
        tx.commit()?;
        let now = self.board_get(project)?;
        Ok(json!({"moved": items.len(), "board": now["board"], "overlaps": now["overlaps"]}))
    }

    // ---------- sheets ----------

    /// A sheet with its first cells.
    pub fn sheet_add(&self, args: &Value) -> Result<Value> {
        let cells = args["type"].as_str().and_then(default_cells).context("type must be character, prop, place or effect")?;
        let tx = self.conn.unchecked_transaction()?;
        let mut sheet = self.add(&SHEET, args)?;
        for (section, names) in cells {
            for name in *names {
                self.add(&CELL, &json!({"sheet_id": sheet["id"], "section": section, "name": name}))?;
            }
        }
        self.fill_sheet(&mut sheet)?;
        tx.commit()?;
        Ok(sheet)
    }

    /// A project's sheets with their cells, the picture files and the scenes they appear in.
    pub fn sheets(&self, project: i64) -> Result<Vec<Value>> {
        let mut rows = self.select(&SHEET, "project_id=?1", &[Sql::Integer(project)])?;
        for s in &mut rows {
            self.fill_sheet(s)?;
        }
        Ok(rows)
    }

    fn fill_sheet(&self, sheet: &mut Value) -> Result<()> {
        let id = id_of(sheet)?;
        let mut cells = self.select(&CELL, "sheet_id=?1", &[Sql::Integer(id)])?;
        for c in &mut cells {
            c["path"] = match c["media_id"].as_i64() {
                Some(m) => json!(self.media_path(m)?.display().to_string()),
                None => Value::Null,
            };
        }
        sheet["cells"] = json!(cells);
        sheet["scene_ids"] =
            json!(self.ids("SELECT s.id FROM scenes s JOIN scene_sheets l ON l.scene_id=s.id WHERE l.sheet_id=?1 ORDER BY s.pos, s.id", id)?);
        Ok(())
    }

    /// Put a sheet in scenes, or take it out of them. All or none.
    pub fn sheet_link(&self, sheet: i64, scenes: &[i64], on: bool) -> Result<Value> {
        let tx = self.conn.unchecked_transaction()?;
        let mut row = self.get(&SHEET, sheet)?;
        for scene in scenes {
            if self.get(&SCENE, *scene)?["project_id"] != row["project_id"] {
                bail!("scene {scene} and sheet {sheet} belong to different projects");
            }
            let sql = if on { "INSERT OR IGNORE INTO scene_sheets(scene_id, sheet_id) VALUES (?1, ?2)" } else { "DELETE FROM scene_sheets WHERE scene_id=?1 AND sheet_id=?2" };
            tx.execute(sql, [*scene, sheet])?;
        }
        self.fill_sheet(&mut row)?;
        tx.commit()?;
        Ok(row)
    }

    /// Everything needed to draw one scene: its words, and for each sheet in it the
    /// fixed look, the picture files to use as references, and the cells nobody has drawn.
    pub fn scene_brief(&self, scene: i64) -> Result<Value> {
        let tx = self.conn.unchecked_transaction()?;
        let sc = self.get(&SCENE, scene)?;
        let project = self.read_project_tree(sc["project_id"].as_i64().context("scene has no project")?)?;
        tx.commit()?;
        let sc = project["scenes"].as_array().into_iter().flatten().find(|s| s["id"] == scene).context("scene not found")?;
        let mut sheets = vec![];
        for s in project["sheets"].as_array().into_iter().flatten().filter(|s| s["scene_ids"].as_array().is_some_and(|a| a.contains(&json!(scene)))) {
            let (drawn, empty): (Vec<&Value>, Vec<&Value>) = s["cells"].as_array().into_iter().flatten().partition(|c| !c["media_id"].is_null());
            let refs: Vec<Value> = drawn.iter().map(|c| json!({"cell_id": c["id"], "section": c["section"], "name": c["name"], "media_id": c["media_id"], "path": c["path"]})).collect();
            let missing: Vec<Value> = empty.iter().map(|c| json!({"cell_id": c["id"], "section": c["section"], "name": c["name"]})).collect();
            sheets.push(json!({"id": s["id"], "type": s["type"], "name": s["name"], "status": s["status"], "look": s["look"], "avoid": s["avoid"],
                "references": refs, "missing": missing}));
        }
        let mut out = json!({"project": {"id": project["id"], "title": project["title"], "aspect": project["aspect"], "motion_style": project["motion_style"], "production": project["production"]}, "sheets": sheets});
        let keys = ["id", "number", "dur", "shot", "move", "description", "intent", "narration", "overlay", "sketch", "ai_prompt", "status", "media_id", "keyframes"];
        out["scene"] = Value::Object(keys.iter().map(|k| (k.to_string(), sc[*k].clone())).collect());
        Ok(out)
    }

    /// Ask every open board to go to a project, and to one scene, note or sheet when given.
    pub fn board_show(&self, project: i64, scene: Option<i64>, idea: Option<i64>, sheet: Option<i64>) -> Result<Value> {
        self.get(&PROJECT, project)?;
        for (e, id) in [(&SCENE, scene), (&IDEA, idea), (&SHEET, sheet)] {
            if let Some(id) = id
                && self.get(e, id)?["project_id"] != project
            {
                bail!("{} {id} is not in project {project}", e.name);
            }
        }
        let n = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_millis() as i64;
        let show = json!({"project_id": project, "scene_id": scene, "idea_id": idea, "sheet_id": sheet, "n": n});
        self.conn.execute(
            "INSERT INTO settings(key, value) VALUES ('show', ?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            [show.to_string()],
        )?;
        Ok(show)
    }

    /// The last board_show request. A board compares `n` with the last one it followed.
    pub fn shown(&self) -> Value {
        self.conn
            .query_row("SELECT value FROM settings WHERE key='show'", [], |r| r.get::<_, String>(0))
            .ok()
            .and_then(|v| serde_json::from_str(&v).ok())
            .unwrap_or(Value::Null)
    }

    fn read_project_tree(&self, id: i64) -> Result<Value> {
        let mut p = self.get(&PROJECT, id)?;
        let pid = [Sql::Integer(id)];
        let mut start = 0.0;
        let mut scenes = self.select(&SCENE, "project_id=?1", &pid)?;
        for (i, s) in scenes.iter_mut().enumerate() {
            let dur = s["dur"].as_f64().unwrap_or(0.0);
            s["keyframes"] = self.keyframes(id_of(s)?)?;
            s["sheet_ids"] = json!(self.ids("SELECT sheet_id FROM scene_sheets WHERE scene_id=?1 ORDER BY sheet_id", id_of(s)?)?);
            s["number"] = json!(i + 1);
            s["start"] = json!(start);
            start += dur;
        }
        p["total_dur"] = json!(start);
        p["parts"] = json!(self.select(&PART, "project_id=?1", &pid)?);
        p["scenes"] = json!(scenes);
        p["music"] = json!(self.select(&MUSIC, "project_id=?1", &pid)?);
        p["comments"] = json!(self.select(&COMMENT, "project_id=?1", &pid)?);
        p["ideas"] = json!(self.select(&IDEA, "project_id=?1", &pid)?);
        p["sheets"] = json!(self.sheets(id)?);
        let mut st = self.conn.prepare(&format!("SELECT id, name, bytes FROM media WHERE id IN ({PROJECT_MEDIA}) ORDER BY id"))?;
        let media: Vec<Value> = st
            .query_map([id], |r| Ok(json!({"id": r.get::<_, i64>(0)?, "name": r.get::<_, String>(1)?, "bytes": r.get::<_, i64>(2)?})))?
            .collect::<rusqlite::Result<_>>()?;
        p["media_bytes"] = json!(media.iter().map(|m| m["bytes"].as_i64().unwrap_or(0)).sum::<i64>());
        p["media"] = json!(media);
        Ok(p)
    }

    pub fn project_list(&self) -> Result<Value> {
        let media = PROJECT_MEDIA.replace("?1", "p.id");
        let mut st = self.conn.prepare(&format!(
            "SELECT p.id, p.title, p.status, p.updated_at,
               (SELECT COUNT(*) FROM scenes s WHERE s.project_id=p.id),
               (SELECT COALESCE(SUM(dur),0) FROM scenes s WHERE s.project_id=p.id),
               (SELECT COUNT(*) FROM comments c WHERE c.project_id=p.id AND c.resolved=0),
               (SELECT COUNT(*) || ',' || COALESCE(SUM(bytes),0) FROM media m WHERE m.id IN ({media}))
             FROM projects p ORDER BY p.updated_at DESC, p.id DESC",
        ))?;
        let rows = st.query_map([], |r| {
            let m: String = r.get(7)?;
            let media = m.split_once(',').map(|(a, b)| (a.parse::<i64>().unwrap_or(0), b.parse::<i64>().unwrap_or(0))).unwrap_or((0, 0));
            Ok(json!({"id": r.get::<_, i64>(0)?, "title": r.get::<_, String>(1)?, "status": r.get::<_, String>(2)?,
                "updated_at": r.get::<_, String>(3)?, "scene_count": r.get::<_, i64>(4)?,
                "total_dur": r.get::<_, f64>(5)?, "open_comments": r.get::<_, i64>(6)?,
                "media_count": media.0, "media_bytes": media.1}))
        })?;
        Ok(json!(rows.collect::<rusqlite::Result<Vec<_>>>()?))
    }

    /// Import a storyboard.json written by the akbun-youtube-storyboard skills.
    /// Sketches are picked up from `sketches/cut_NN.png` next to the file.
    pub fn import_skill_json(&self, path: &Path) -> Result<Value> {
        let text = std::fs::read_to_string(path).with_context(|| format!("read {}", path.display()))?;
        let d: Value = serde_json::from_str(&text)?;
        let dir = path.parent().unwrap_or(Path::new("."));
        let mut written = vec![];
        self.conn.execute_batch("BEGIN")?;
        let r = (|| -> Result<i64> {
            let mut p = d.clone();
            p["answer_scene"] = d["answer_cut"].clone();
            if let Some(r) = d.get("reaction").filter(|r| r.is_object()) {
                p["reaction"] = json!({"scene": r["cut"], "text": r["text"]});
            }
            let pid = self.add(&PROJECT, &p)?["id"].as_i64().unwrap();
            for part in d["parts"].as_array().into_iter().flatten() {
                self.add(&PART, &json!({"project_id": pid, "key": part["id"], "title": part["title"]}))?;
            }
            for m in d["music"].as_array().into_iter().flatten() {
                let mut m = m.clone();
                m["project_id"] = json!(pid);
                m["key"] = m["id"].take();
                m["from_scene"] = m["from_cut"].clone();
                m["to_scene"] = m["to_cut"].clone();
                self.add(&MUSIC, &m)?;
            }
            for (i, c) in d["cuts"].as_array().into_iter().flatten().enumerate() {
                let mut c = c.clone();
                c["project_id"] = json!(pid);
                c["description"] = c["desc"].clone();
                let sketch = dir.join("sketches").join(format!("cut_{:02}.png", i + 1));
                if let Ok(bytes) = std::fs::read(&sketch) {
                    let m = self.media_add(&bytes, &format!("cut_{:02}.png", i + 1), Some(pid))?["id"].clone();
                    written.push(self.media_path(m.as_i64().unwrap())?);
                    c["media_id"] = m;
                }
                self.add(&SCENE, &c)?;
            }
            Ok(pid)
        })();
        let pid = self.finish_tx(r, &written)?;
        let t = self.project_tree(pid)?;
        Ok(json!({"id": pid, "title": t["title"], "scenes": t["scenes"].as_array().map_or(0, Vec::len)}))
    }

    /// Export back to the skill's storyboard.json shape. When `out` is a path,
    /// write it there with images under `sketches/`.
    pub fn export_skill_json(&self, id: i64, out: Option<&Path>) -> Result<Value> {
        let t = self.project_tree(id)?;
        let pick = |src: &Value, keys: &[&str]| {
            let mut m = Map::new();
            for k in keys {
                let v = &src[*k];
                let empty = v.is_null() || v == "" || v.as_array().is_some_and(Vec::is_empty);
                if !empty {
                    m.insert(k.to_string(), v.clone());
                }
            }
            m
        };
        let mut d = pick(
            &t,
            &["title", "genre", "message", "audience", "intent", "source_summary", "motion_style", "production"],
        );
        if !t["answer_scene"].is_null() {
            d.insert("answer_cut".into(), t["answer_scene"].clone());
        }
        if t["aspect"] == "9:16" {
            d.insert("aspect".into(), t["aspect"].clone());
        }
        if t["reaction"].is_object() {
            d.insert("reaction".into(), json!({"cut": t["reaction"]["scene"], "text": t["reaction"]["text"]}));
        }
        let parts: Vec<Value> =
            t["parts"].as_array().unwrap().iter().map(|p| json!({"id": p["key"], "title": p["title"]})).collect();
        d.insert("parts".into(), json!(parts));
        let music: Vec<Value> = t["music"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|m| m["type"] != "sfx") // the skill format has no sound effect list
            .map(|m| {
                let mut o = pick(m, &["mood", "genre", "bpm", "instruments", "energy", "search_keywords", "generation_prompt", "title", "url", "note"]);
                o.insert("id".into(), m["key"].clone());
                o.insert("from_cut".into(), m["from_scene"].clone());
                o.insert("to_cut".into(), m["to_scene"].clone());
                Value::Object(o)
            })
            .collect();
        d.insert("music".into(), json!(music));
        let mut cuts = vec![];
        for s in t["scenes"].as_array().unwrap() {
            let mut c = pick(
                s,
                &["part", "dur", "shot", "move", "move_note", "source", "sketch", "intent", "voice", "adr_reason", "overlay", "sfx", "beats", "record", "ai_prompt"],
            );
            c.insert("desc".into(), s["description"].clone());
            c.insert("narration".into(), s["narration"].clone());
            cuts.push(Value::Object(c));
            if let (Some(out), Some(mid)) = (out, s["media_id"].as_i64()) {
                let src = self.media_path(mid)?;
                let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("png");
                let dir = out.parent().unwrap_or(Path::new(".")).join("sketches");
                std::fs::create_dir_all(&dir)?;
                std::fs::copy(&src, dir.join(format!("cut_{:02}.{ext}", s["number"].as_u64().unwrap())))?;
            }
        }
        d.insert("cuts".into(), json!(cuts));
        let d = Value::Object(d);
        if let Some(out) = out {
            std::fs::write(out, serde_json::to_string_pretty(&d)?)?;
            return Ok(json!({"written": out.display().to_string(), "cuts": cuts.len()}));
        }
        Ok(d)
    }
}

impl Store {
    /// A project as files: project.json with everything (comments, ideas,
    /// statuses, sound effects) and every image it uses under media/.
    pub fn project_bundle(&self, id: i64) -> Result<Vec<(String, Vec<u8>)>> {
        // Hold other writers until both the references and their files have been read.
        let tx = rusqlite::Transaction::new_unchecked(&self.conn, rusqlite::TransactionBehavior::Immediate)?;
        let mut t = self.read_project_tree(id)?;
        let mut files = Map::new();
        let mut out = vec![];
        for m in t["media"].as_array().cloned().unwrap_or_default() {
            let mid = m["id"].as_i64().unwrap();
            let src = self.media_path(mid)?;
            let name = src.file_name().unwrap().to_string_lossy().to_string();
            out.push((format!("media/{name}"), std::fs::read(&src).with_context(|| format!("read {}", src.display()))?));
            files.insert(mid.to_string(), json!(name));
        }
        tx.commit()?;
        t["media_files"] = Value::Object(files);
        let timed = t["scenes"].as_array().unwrap().iter()
            .any(|s| s["keyframes"].as_array().is_some_and(|k| !k.is_empty()));
        // The lowest version that can hold everything, so an older app opens what it can and refuses what it would drop.
        let sheets = t["sheets"].as_array().is_some_and(|s| !s.is_empty());
        let vertical = t["aspect"] == "9:16";
        t["format"] = json!(if vertical { "akbun-storyboard/4" } else if sheets { "akbun-storyboard/3" } else if timed { "akbun-storyboard/2" } else { "akbun-storyboard/1" });
        out.insert(0, ("project.json".into(), serde_json::to_vec_pretty(&t)?));
        Ok(out)
    }

    /// Zip of project_bundle. Images are stored, not deflated: png and jpg are
    /// already compressed, so deflating them only costs time.
    pub fn project_zip(&self, id: i64) -> Result<Vec<u8>> {
        use zip::write::SimpleFileOptions;
        let mut z = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        for (name, bytes) in self.project_bundle(id)? {
            let method = if name.ends_with(".json") { zip::CompressionMethod::Deflated } else { zip::CompressionMethod::Stored };
            z.start_file(name, SimpleFileOptions::default().compression_method(method))?;
            std::io::Write::write_all(&mut z, &bytes)?;
        }
        Ok(z.finish()?.into_inner())
    }

    /// Save to `<name>.zip`, or to a folder for any other path.
    pub fn project_save(&self, id: i64, path: &Path) -> Result<Value> {
        if path.extension().is_some_and(|e| e.eq_ignore_ascii_case("zip")) {
            let bytes = self.project_zip(id)?;
            std::fs::write(path, &bytes)?;
            return Ok(json!({"written": path.display().to_string(), "bytes": bytes.len()}));
        }
        for (name, bytes) in self.project_bundle(id)? {
            let f = path.join(&name);
            std::fs::create_dir_all(f.parent().unwrap())?;
            std::fs::write(f, bytes)?;
        }
        Ok(json!({"written": path.join("project.json").display().to_string()}))
    }

    /// Open a project zip, folder or project.json as a new project.
    pub fn project_load(&self, path: &Path) -> Result<Value> {
        if path.is_file() && path.extension().is_some_and(|e| e.eq_ignore_ascii_case("zip")) {
            return self.project_load_zip(&std::fs::read(path)?);
        }
        let file = if path.is_dir() { path.join("project.json") } else { path.to_path_buf() };
        let dir = file.parent().unwrap_or(Path::new(".")).to_path_buf();
        let json = std::fs::read(&file).with_context(|| format!("read {}", file.display()))?;
        self.project_unbundle(&json, |name| Ok(std::fs::read(dir.join("media").join(name))?))
    }

    pub fn project_load_zip(&self, bytes: &[u8]) -> Result<Value> {
        let z = std::cell::RefCell::new(zip::ZipArchive::new(std::io::Cursor::new(bytes)).context("not a zip file")?);
        let read = |name: &str| -> Result<Vec<u8>> {
            let mut z = z.borrow_mut();
            let mut f = z.by_name(name).with_context(|| format!("{name} missing from the zip"))?;
            let mut v = vec![];
            std::io::Read::read_to_end(&mut f, &mut v)?;
            Ok(v)
        };
        let json = read("project.json")?;
        // Entries are looked up by exact name and never extracted, so a crafted path cannot escape.
        self.project_unbundle(&json, |name| read(&format!("media/{name}")))
    }

    fn project_unbundle(&self, json: &[u8], media_file: impl Fn(&str) -> Result<Vec<u8>>) -> Result<Value> {
        let t: Value = serde_json::from_slice(json).context("project.json is not valid JSON")?;
        let version = t["format"].as_str().and_then(|f| f.strip_prefix("akbun-storyboard/"));
        if !matches!(version, Some("1" | "2" | "3" | "4")) {
            if version.is_some() {
                bail!("this project was saved by a newer akbun-storyboard; update the app to open it");
            }
            bail!("not an akbun-storyboard project (use project_import for the skills' storyboard.json)");
        }
        let written = std::cell::RefCell::new(vec![]);
        self.conn.execute_batch("BEGIN")?;
        let r = (|| -> Result<i64> {
            let mut media = std::collections::HashMap::new();
            let mut map_media = |old: &Value, pid: i64| -> Result<Value> {
                let Some(o) = old.as_i64() else { return Ok(Value::Null) };
                if let Some(n) = media.get(&o) {
                    return Ok(json!(n));
                }
                let Some(name) = t["media_files"][o.to_string()].as_str() else { return Ok(Value::Null) };
                // Only the file name counts; "../x" in a hand-edited project.json reads nothing outside media/.
                let name = Path::new(name).file_name().and_then(|n| n.to_str()).unwrap_or_default();
                let n = self.media_add(&media_file(name)?, name, Some(pid))?["id"].as_i64().unwrap();
                written.borrow_mut().push(self.media_path(n)?);
                media.insert(o, n);
                Ok(json!(n))
            };
            let strip = |v: &Value| {
                let mut v = v.clone();
                if let Some(o) = v.as_object_mut() {
                    o.remove("id");
                }
                v
            };
            let pid = self.add(&PROJECT, &strip(&t))?["id"].as_i64().unwrap();
            for x in t["parts"].as_array().into_iter().flatten() {
                let mut x = strip(x);
                x["project_id"] = json!(pid);
                self.add(&PART, &x)?;
            }
            let mut scenes = std::collections::HashMap::new();
            for x in t["scenes"].as_array().into_iter().flatten() {
                let mut n = strip(x);
                n["project_id"] = json!(pid);
                n["media_id"] = map_media(&x["media_id"], pid)?;
                let sid = self.add(&SCENE, &n)?["id"].clone();
                if let Some(frames) = x.get("keyframes") {
                    for frame in frames.as_array().context("keyframes must be an array")? {
                        let mut k = strip(frame);
                        if !k.is_object() {
                            bail!("keyframe must be an object");
                        }
                        k["scene_id"] = sid.clone();
                        k["media_id"] = map_media(&frame["media_id"], pid)?;
                        if !frame["media_id"].is_null() && k["media_id"].is_null() {
                            bail!("keyframe image missing from media_files");
                        }
                        self.add(&KEYFRAME, &k)?;
                    }
                }
                scenes.insert(x["id"].as_i64().unwrap_or(0), sid);
            }
            let mut sheets = std::collections::HashMap::new();
            for x in t["sheets"].as_array().into_iter().flatten() {
                let mut n = strip(x);
                n["project_id"] = json!(pid);
                let sheet = self.add(&SHEET, &n)?["id"].clone();
                for cell in x["cells"].as_array().into_iter().flatten() {
                    let mut c = strip(cell);
                    c["sheet_id"] = sheet.clone();
                    c["media_id"] = map_media(&cell["media_id"], pid)?;
                    if !cell["media_id"].is_null() && c["media_id"].is_null() {
                        bail!("sheet image missing from media_files");
                    }
                    self.add(&CELL, &c)?;
                }
                sheets.insert(x["id"].as_i64().unwrap_or(0), sheet);
            }
            for x in t["scenes"].as_array().into_iter().flatten() {
                for old in x["sheet_ids"].as_array().into_iter().flatten() {
                    if let (Some(scene), Some(sheet)) = (scenes.get(&x["id"].as_i64().unwrap_or(0)), old.as_i64().and_then(|o| sheets.get(&o))) {
                        self.conn.execute("INSERT OR IGNORE INTO scene_sheets(scene_id, sheet_id) VALUES (?1, ?2)", params![scene.as_i64(), sheet.as_i64()])?;
                    }
                }
            }
            for x in t["music"].as_array().into_iter().flatten() {
                let mut x = strip(x);
                x["project_id"] = json!(pid);
                self.add(&MUSIC, &x)?;
            }
            for x in t["ideas"].as_array().into_iter().flatten() {
                let mut n = strip(x);
                n["project_id"] = json!(pid);
                n["media_id"] = map_media(&x["media_id"], pid)?;
                self.add(&IDEA, &n)?;
            }
            for x in t["comments"].as_array().into_iter().flatten() {
                let mut n = strip(x);
                n["project_id"] = json!(pid);
                n["scene_id"] = x["scene_id"].as_i64().and_then(|s| scenes.get(&s).cloned()).unwrap_or(Value::Null);
                self.add(&COMMENT, &n)?;
            }
            Ok(pid)
        })();
        self.finish_tx(r, &written.into_inner()).map(|pid| json!({"id": pid, "title": t["title"]}))
    }

    /// Commit, or roll back and delete the image files written meanwhile:
    /// rolled-back rows would otherwise leave files nothing points to.
    fn finish_tx(&self, r: Result<i64>, written: &[PathBuf]) -> Result<i64> {
        match r {
            Ok(pid) => {
                self.conn.execute_batch("COMMIT")?;
                Ok(pid)
            }
            Err(e) => {
                // Rollback makes these ids available to other uploaders.
                for f in written {
                    let _ = std::fs::remove_file(f);
                }
                self.conn.execute_batch("ROLLBACK")?;
                Err(e)
            }
        }
    }
}

type Box4 = (f64, f64, f64, f64); // left, top, width, height
const CARD: (f64, f64) = (320.0, 330.0);

fn crosses(a: Box4, b: Box4) -> bool {
    a.0 < b.0 + b.2 && b.0 < a.0 + a.2 && a.1 < b.1 + b.3 && b.1 < a.1 + a.3
}

/// ponytail: the height is an estimate, because only the page lays out text and pictures.
/// Store picture sizes with the media if notes with tall pictures end up overlapping.
fn note_size(v: &Value) -> (f64, f64) {
    let w = v["w"].as_f64().unwrap_or(220.0);
    let line = |l: &str| (l.chars().map(|c| if c.is_ascii() { 7.5 } else { 14.0 }).sum::<f64>() / (w - 24.0).max(20.0)).ceil().max(1.0);
    let body = v["body"].as_str().unwrap_or("");
    let text = body.split('\n').map(line).sum::<f64>() * 20.0 + 20.0;
    let h = match (v["media_id"].is_null(), body.is_empty()) {
        (true, _) => text,
        (false, true) => w * 0.75,
        (false, false) => w * 0.75 + text,
    };
    (w, h)
}

/// Give every scene and note without a stored position one. A board nobody has
/// arranged is a grid in play order, so scenes an agent inserts keep it tidy.
/// Once a person has moved a card, a new scene takes the first free spot to the
/// right of the scene before it and nothing else moves.
///
/// Card sizes match `.card` and `.note` in web/style.css.
fn place(t: &mut Value) {
    const STEP: (f64, f64) = (400.0, 440.0);
    const COLUMNS: usize = 5;
    let spot = |v: &Value| Some((v["x"].as_f64()?, v["y"].as_f64()?));
    let hit = |a: Box4, taken: &[Box4]| taken.iter().any(|b| crosses(a, *b));
    let set = |v: &mut Value, x: f64, y: f64| {
        v["x"] = json!(x);
        v["y"] = json!(y);
    };
    let note_box = |v: &Value| spot(v).map(|(x, y)| (x, y, note_size(v).0, note_size(v).1));
    let mut taken: Vec<Box4> = t["ideas"].as_array().into_iter().flatten().filter_map(note_box).collect();
    let scenes = t["scenes"].as_array_mut().unwrap();
    let pinned: Vec<(f64, f64)> = scenes.iter().filter_map(spot).collect();
    if let Some(first) = pinned.first() {
        taken.extend(pinned.iter().map(|p| (p.0, p.1, CARD.0, CARD.1)));
        let mut prev = (first.0 - 2.0 * STEP.0, first.1); // a new first scene goes to the left
        for s in scenes.iter_mut() {
            prev = spot(s).unwrap_or_else(|| {
                let mut x = prev.0 + STEP.0;
                while hit((x, prev.1, CARD.0, CARD.1), &taken) {
                    x += STEP.0;
                }
                set(s, x, prev.1);
                taken.push((x, prev.1, CARD.0, CARD.1));
                (x, prev.1)
            });
        }
    } else {
        for (i, s) in scenes.iter_mut().enumerate() {
            set(s, (i % COLUMNS) as f64 * STEP.0, (i / COLUMNS) as f64 * STEP.1);
        }
    }
    let corner = scenes.iter().filter_map(spot).reduce(|a, b| (a.0.min(b.0), a.1.min(b.1))).unwrap_or((0.0, 0.0));
    let free = !pinned.is_empty();
    let mut y = corner.1;
    for n in t["ideas"].as_array_mut().into_iter().flatten().filter(|n| spot(n).is_none()) {
        let (w, h) = note_size(n);
        let x = corner.0 - w - 100.0;
        while hit((x, y - 20.0, w, h + 40.0), &taken) {
            y += 20.0;
        }
        set(n, x, y);
        taken.push((x, y, w, h));
    }
    t["board"] = json!(if free { "free" } else { "auto" });
}

pub fn num(v: &Value) -> Result<f64> {
    match v {
        Value::Number(n) => Ok(n.as_f64().unwrap()),
        Value::String(s) => s.trim().parse().map_err(|_| anyhow!("not a number: {s}")),
        _ => bail!("not a number: {v}"),
    }
}

pub fn id_of(args: &Value) -> Result<i64> {
    args.get("id").and_then(|v| v.as_i64().or_else(|| v.as_str()?.parse().ok())).context("integer id is required")
}

/// Only images are accepted; the extension comes from the magic bytes, so a
/// renamed file cannot smuggle another type into the media folder.
fn image_ext(name: &str, b: &[u8]) -> Result<&'static str> {
    Ok(if b.starts_with(&[0x89, b'P', b'N', b'G']) {
        "png"
    } else if b.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "jpg"
    } else if b.starts_with(b"GIF8") {
        "gif"
    } else if b.len() > 12 && &b[0..4] == b"RIFF" && &b[8..12] == b"WEBP" {
        "webp"
    } else if b.len() > 12 && &b[4..8] == b"ftyp" && (&b[8..12] == b"heic" || &b[8..12] == b"heix" || &b[8..12] == b"mif1") {
        "heic"
    } else {
        bail!("{name}: only png, jpg, gif, webp and heic images are supported")
    })
}

pub fn mime(ext: &str) -> &'static str {
    match ext {
        "png" => "image/png",
        "jpg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "heic" => "image/heic",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp() -> (Store, PathBuf) {
        let dir = std::env::temp_dir().join(format!("akbun-sb-test-{}-{:?}", std::process::id(), std::thread::current().id()));
        let _ = std::fs::remove_dir_all(&dir);
        (Store::open(&dir).unwrap(), dir)
    }

    #[test]
    fn keyframes_follow_scenes_and_reject_invalid_edits() {
        let (s, dir) = tmp();
        let pid = s.add(&PROJECT, &json!({})).unwrap()["id"].clone();
        let sc = s.add(&SCENE, &json!({"project_id":pid, "dur":4})).unwrap()["id"].clone();
        let other = s.add(&SCENE, &json!({"project_id":pid, "dur":2})).unwrap();
        let rev = s.rev().unwrap();
        let end = s.add(&KEYFRAME, &json!({"scene_id":sc, "at":4, "visual":"steam"})).unwrap();
        let start = s.add(&KEYFRAME, &json!({"scene_id":sc, "at":0})).unwrap();
        assert!(s.rev().unwrap() > rev);
        assert_eq!(start["x"], 0.5);
        assert_eq!(start["zoom"], 1);
        assert!(s.add(&KEYFRAME, &json!({"scene_id":sc})).is_err());
        assert!(s.add(&KEYFRAME, &json!({"scene_id":sc,"at":0})).is_err());
        assert!(s.add(&KEYFRAME, &json!({"scene_id":999,"at":0})).is_err());
        assert!(s.update(&SCENE, &json!({"id":sc,"dur":3})).is_err());
        for bad in [json!({"at":-1}), json!({"at":5}), json!({"at":"NaN"}), json!({"at":null}),
                    json!({"x":1.01}), json!({"y":-1}), json!({"zoom":21}), json!({"zoom":0}),
                    json!({"easing":"jump"}), json!({"scene_id":other["id"]}), json!({"at":0})] {
            let mut change = bad;
            change["id"] = end["id"].clone();
            assert!(s.update(&KEYFRAME, &change).is_err(), "{change}");
        }
        s.move_after(&SCENE, id_of(&other).unwrap(), None).unwrap();
        let p = Store::open(&dir).unwrap().project_tree(pid.as_i64().unwrap()).unwrap();
        assert_eq!(p["scenes"][1]["start"], 2.0);
        assert_eq!(p["scenes"][1]["keyframes"], json!([start, end]));
        assert_eq!(p["scenes"][0]["keyframes"], json!([]));
        s.update(&KEYFRAME, &json!({"id":end["id"], "at":1.25, "easing":"hold"})).unwrap();
        s.update(&SCENE, &json!({"id":sc,"dur":2})).unwrap();
        assert_eq!(s.keyframes(sc.as_i64().unwrap()).unwrap()[1]["visual"], "steam");
    }

    #[test]
    fn keyframe_images_survive_backup_and_gc_until_the_last_use() {
        let (s, dir) = tmp();
        let pid = id_of(&s.add(&PROJECT, &json!({})).unwrap()).unwrap();
        let other = id_of(&s.add(&PROJECT, &json!({})).unwrap()).unwrap();
        let sc = id_of(&s.add(&SCENE, &json!({"project_id":pid})).unwrap()).unwrap();
        let png = b"\x89PNG";
        let foreign = s.media_add(png, "wrong.png", Some(other)).unwrap();
        let m = id_of(&s.media_add(png, "frame.png", Some(pid)).unwrap()).unwrap();
        let path = s.media_path(m).unwrap();
        assert!(s.add(&KEYFRAME, &json!({"scene_id":sc,"at":0,"media_id":foreign["id"]})).is_err());
        let k = s.add(&KEYFRAME, &json!({"scene_id":sc, "at":0, "media_id":m, "caption":"컵", "sfx":"clink"})).unwrap();
        assert!(s.update(&KEYFRAME, &json!({"id":k["id"],"media_id":foreign["id"]})).is_err());
        s.conn.execute("UPDATE media SET created_at='2000-01-01'", []).unwrap();
        assert_eq!(s.storage().unwrap()["unused_count"], 1);
        assert_eq!(s.media_gc().unwrap()["deleted"], 1);
        assert!(path.exists());
        let fresh = Store::open(&dir.join("import")).unwrap();
        fresh.add(&PROJECT, &json!({})).unwrap();
        fresh.add(&SCENE, &json!({"project_id":1})).unwrap();
        fresh.media_add(png, "other.png", Some(1)).unwrap();
        fresh.media_add(png, "second.png", Some(1)).unwrap();
        let copy = id_of(&fresh.project_load_zip(&s.project_zip(pid).unwrap()).unwrap()).unwrap();
        let tree = fresh.project_tree(copy).unwrap();
        let scene = &tree["scenes"][0];
        let frame = &scene["keyframes"][0];
        assert_ne!(scene["id"], sc);
        assert_eq!(frame["scene_id"], scene["id"]);
        assert_ne!(frame["media_id"], m);
        assert_eq!(frame["caption"], "컵");
        let image = fresh.media_path(frame["media_id"].as_i64().unwrap()).unwrap();
        assert_eq!(std::fs::read(&image).unwrap(), png);
        fresh.delete(&PROJECT, copy).unwrap();
        assert!(!image.exists());
        s.update(&SCENE, &json!({"id":sc,"media_id":m})).unwrap();
        s.update(&SCENE, &json!({"id":sc,"media_id":null})).unwrap();
        assert!(path.exists());
        s.delete(&SCENE, sc).unwrap();
        assert!(!path.exists());
        assert_eq!(s.keyframes(sc).unwrap(), json!([]));
    }

    #[test]
    fn sheet_pictures_survive_cleanup_and_backup() {
        let (s, dir) = tmp();
        let pid = id_of(&s.add(&PROJECT, &json!({})).unwrap()).unwrap();
        let scenes: Vec<i64> = (0..2).map(|_| id_of(&s.add(&SCENE, &json!({"project_id": pid})).unwrap()).unwrap()).collect();
        let version = || serde_json::from_slice::<Value>(&s.project_bundle(pid).unwrap()[0].1).unwrap()["format"].clone();
        assert_eq!(version(), "akbun-storyboard/1", "an older app can still open a project without sheets");
        assert!(s.sheet_add(&json!({"project_id": pid, "type": "animal"})).is_err());
        let sheet = s.sheet_add(&json!({"project_id": pid, "type": "character", "name": "Skier", "look": "red vest"})).unwrap();
        let id = id_of(&sheet).unwrap();
        assert_eq!(sheet["cells"].as_array().unwrap().len(), 9);
        let m = id_of(&s.media_add(b"\x89PNG", "face.png", None).unwrap()).unwrap(); // uploaded without a project
        let face = sheet["cells"][0]["id"].clone();
        s.update(&CELL, &json!({"id": face, "media_id": m})).unwrap();
        let path = s.media_path(m).unwrap();

        // Links stay inside a project, and one bad scene changes nothing.
        let other = s.add(&PROJECT, &json!({})).unwrap()["id"].clone();
        let foreign = id_of(&s.add(&SCENE, &json!({"project_id": other})).unwrap()).unwrap();
        assert!(s.sheet_link(id, &[scenes[0], foreign], true).is_err());
        assert_eq!(s.sheets(pid).unwrap()[0]["scene_ids"], json!([]));
        s.sheet_link(id, &scenes, true).unwrap();
        s.sheet_link(id, &scenes[..1], true).unwrap(); // twice is fine
        assert_eq!(s.sheet_link(id, &scenes[1..], false).unwrap()["scene_ids"], json!([scenes[0]]));
        let brief = s.scene_brief(scenes[0]).unwrap();
        assert_eq!(brief["sheets"][0]["references"][0]["path"], path.display().to_string());
        assert_eq!((brief["sheets"][0]["look"].as_str(), brief["sheets"][0]["missing"].as_array().unwrap().len()), (Some("red vest"), 8));
        assert_eq!(s.scene_brief(scenes[1]).unwrap()["sheets"], json!([]));

        s.conn.execute("UPDATE media SET created_at='2000-01-01'", []).unwrap();
        assert_eq!((s.storage().unwrap()["unused_count"].as_i64(), s.media_gc().unwrap()["deleted"].as_i64()), (Some(0), Some(0)));
        assert_eq!(s.project_list().unwrap().as_array().unwrap().iter().find(|p| p["id"] == pid).unwrap()["media_bytes"], 4);
        // The cleanup of 0.4.0 and earlier, which knows nothing about cells.
        assert!(s.conn.execute("DELETE FROM media WHERE id NOT IN (SELECT media_id FROM scenes WHERE media_id IS NOT NULL)", []).is_err());
        assert!(path.exists() && s.media_path(m).is_ok());

        assert_eq!(version(), "akbun-storyboard/3");
        let fresh = Store::open(&dir.join("import")).unwrap();
        fresh.add(&PROJECT, &json!({})).unwrap();
        fresh.add(&SCENE, &json!({"project_id": 1})).unwrap();
        fresh.sheet_add(&json!({"project_id": 1, "type": "prop"})).unwrap();
        fresh.media_add(b"\x89PNGx", "other.png", None).unwrap();
        let copy = id_of(&fresh.project_load_zip(&s.project_zip(pid).unwrap()).unwrap()).unwrap();
        let t = fresh.project_tree(copy).unwrap();
        let (sheet, cells) = (&t["sheets"][0], t["sheets"][0]["cells"].as_array().unwrap());
        assert_eq!((t["scenes"][0]["sheet_ids"][0].clone(), sheet["scene_ids"][0].clone()), (sheet["id"].clone(), t["scenes"][0]["id"].clone()));
        assert_eq!((cells.len(), cells[0]["name"].as_str(), cells[4]["section"].as_str()), (9, Some("Face close-up"), Some("Expressions")));
        let image = PathBuf::from(cells[0]["path"].as_str().unwrap());
        assert_eq!(std::fs::read(&image).unwrap(), b"\x89PNG");
        fresh.delete(&PROJECT, copy).unwrap();
        assert!(!image.exists());
        let newer = json!({"format": "akbun-storyboard/5"}).to_string();
        assert!(s.project_unbundle(newer.as_bytes(), |_| Ok(vec![])).unwrap_err().to_string().contains("newer"));

        // The last use decides.
        s.update(&SCENE, &json!({"id": scenes[1], "media_id": m})).unwrap();
        s.delete(&SHEET, id).unwrap();
        assert!(path.exists());
        assert_eq!(s.project_tree(pid).unwrap()["scenes"][0]["sheet_ids"], json!([]));
        s.delete(&SCENE, scenes[1]).unwrap();
        assert!(!path.exists());
    }

    #[test]
    fn cleanup_skips_a_new_upload_that_reuses_an_old_id() {
        let (s, dir) = tmp();
        let writer = Store::open(&dir).unwrap();
        let old = s.media_add(b"\x89PNG", "old.png", None).unwrap();
        s.conn.execute("UPDATE media SET created_at='2000-01-01'", []).unwrap();
        assert_eq!(s.media_gc().unwrap(), json!({"deleted":1, "freed_bytes":4}));
        let new = writer.media_add(b"\x89PNGfresh", "new.png", None).unwrap();
        assert_eq!(old["id"], new["id"]);
        assert_eq!(s.media_gc().unwrap()["deleted"], 0);
        assert_eq!(std::fs::read(s.media_path(id_of(&new).unwrap()).unwrap()).unwrap(), b"\x89PNGfresh");
    }

    #[test]
    fn a_failed_backup_releases_the_writer_lock() {
        let (s, dir) = tmp();
        let other = Store::open(&dir).unwrap();
        let pid = id_of(&s.add(&PROJECT, &json!({})).unwrap()).unwrap();
        let scene = s.add(&SCENE, &json!({"project_id":pid})).unwrap();
        let m = id_of(&s.media_add(b"\x89PNG", "a.png", Some(pid)).unwrap()).unwrap();
        let k = s.add(&KEYFRAME, &json!({"scene_id":scene["id"], "at":0, "media_id":m})).unwrap();
        std::fs::remove_file(s.media_path(m).unwrap()).unwrap();
        assert!(s.project_bundle(pid).is_err());
        other.update(&KEYFRAME, &json!({"id":k["id"], "media_id":null})).unwrap();
        assert!(s.project_bundle(pid).is_ok());
    }

    #[test]
    fn old_projects_load_and_invalid_keyframes_roll_back() {
        let (s, _) = tmp();
        let mut doc = json!({"format":"akbun-storyboard/1","scenes":[{"id":77,"dur":2}]});
        let load = |v: &Value| s.project_unbundle(&serde_json::to_vec(v).unwrap(), |_| Ok(b"\x89PNG".to_vec()));
        let pid = id_of(&load(&doc).unwrap()).unwrap();
        assert_eq!(s.project_tree(pid).unwrap()["scenes"][0]["keyframes"], json!([]));
        doc["format"] = json!("akbun-storyboard/2");
        doc["media_files"] = json!({"4":"a.png"});
        for bad in [json!(true), json!([null]), json!([{"at":0,"media_id":7}]),
                    json!([{"at":1,"media_id":4},{"at":3}])] {
            doc["scenes"][0]["keyframes"] = bad;
            assert!(load(&doc).is_err());
            assert_eq!(s.project_list().unwrap().as_array().unwrap().len(), 1);
            assert_eq!(s.storage().unwrap()["media_count"], 0);
        }
        assert_eq!(std::fs::read_dir(s.media_dir()).unwrap().count(), 0);
    }

    #[test]
    fn old_database_gets_later_columns() {
        let (s, dir) = tmp();
        let pid = s.add(&PROJECT, &json!({})).unwrap()["id"].clone();
        for (table, cols) in [("comments", "xy"), ("scenes", "xy"), ("ideas", "xyw")] {
            for c in cols.chars() {
                s.conn.execute_batch(&format!("ALTER TABLE {table} DROP COLUMN {c}")).unwrap();
            }
        }
        drop(s);
        Store::open(&dir).unwrap();
        let s = Store::open(&dir).unwrap(); // second open must not add the columns again
        for (e, w) in [(&COMMENT, None), (&SCENE, None), (&IDEA, Some(300))] {
            let mut row = json!({"project_id": pid, "x": 0.1, "y": 0.9});
            if let Some(w) = w {
                row["w"] = json!(w);
            }
            let r = s.add(e, &row).unwrap();
            assert_eq!((r["x"].as_f64(), r["y"].as_f64(), r["w"].as_i64()), (Some(0.1), Some(0.9), w), "{}", e.name);
        }
    }

    #[test]
    fn comment_pins_stay_inside_the_picture() {
        let (s, _) = tmp();
        let pid = s.add(&PROJECT, &json!({})).unwrap()["id"].clone();
        let c = s.add(&COMMENT, &json!({"project_id": pid, "x": 0, "y": 1})).unwrap();
        assert!(s.add(&COMMENT, &json!({"project_id": pid, "x": 25})).is_err());
        assert!(s.update(&COMMENT, &json!({"id": c["id"], "y": -0.1})).is_err());
    }

    #[test]
    fn board_is_a_grid_until_a_card_is_moved() {
        let (s, _) = tmp();
        let pid = id_of(&s.add(&PROJECT, &json!({})).unwrap()).unwrap();
        let ids: Vec<i64> = (0..6).map(|_| id_of(&s.add(&SCENE, &json!({"project_id": pid})).unwrap()).unwrap()).collect();
        let note = id_of(&s.add(&IDEA, &json!({"project_id": pid, "body": "n"})).unwrap()).unwrap();
        let xy = |t: &Value, id: i64| {
            let all = t["scenes"].as_array().unwrap();
            let v = all.iter().find(|v| v["id"] == id).unwrap();
            (v["x"].as_f64().unwrap(), v["y"].as_f64().unwrap())
        };
        let t = s.project_tree(pid).unwrap();
        assert_eq!(t["board"], "auto");
        assert_eq!((xy(&t, ids[0]), xy(&t, ids[4]), xy(&t, ids[5])), ((0.0, 0.0), (1600.0, 0.0), (0.0, 440.0)));
        assert!(t["ideas"][0]["x"].as_f64().unwrap() < -220.0, "notes start beside the scenes");
        // A backup must not freeze an automatic board.
        let copy = id_of(&s.project_load_zip(&s.project_zip(pid).unwrap()).unwrap()).unwrap();
        assert_eq!(s.project_tree(copy).unwrap()["board"], "auto");
        // On a board arranged by hand an inserted scene moves nothing and overlaps nothing.
        s.board_arrange(pid, Some(&vec![json!({"type": "scene", "id": ids[0], "x": 0, "y": 0})])).unwrap();
        s.board_arrange(pid, Some(&vec![json!({"type": "idea", "id": note, "x": 2000, "y": 10})])).unwrap();
        let new = id_of(&s.add(&SCENE, &json!({"project_id": pid, "after_id": ids[1]})).unwrap()).unwrap();
        let after = s.project_tree(pid).unwrap();
        assert_eq!(after["board"], "free");
        assert!(ids.iter().all(|i| xy(&after, *i) == xy(&t, *i)));
        assert_eq!(xy(&after, new), (2400.0, 0.0), "first free spot in the row, past the note");
        let head = id_of(&s.add(&SCENE, &json!({"project_id": pid})).unwrap()).unwrap();
        s.move_after(&SCENE, head, None).unwrap();
        assert_eq!(xy(&s.project_tree(pid).unwrap(), head), (-400.0, 0.0), "a new first scene goes to the left");
        // All or none, and only cards of this project.
        let foreign = id_of(&s.project_tree(copy).unwrap()["scenes"][0]).unwrap();
        let mixed = vec![json!({"type": "scene", "id": ids[0], "x": 9, "y": 9}), json!({"type": "scene", "id": foreign, "x": 9, "y": 9})];
        assert!(s.board_arrange(pid, Some(&mixed)).is_err());
        assert_eq!(xy(&s.project_tree(pid).unwrap(), ids[0]), (0.0, 0.0));
        s.board_arrange(pid, None).unwrap();
        assert_eq!(s.project_tree(pid).unwrap()["board"], "auto");
        assert!(s.board_show(pid, Some(foreign), None, None).is_err());
        s.board_show(pid, None, Some(note), None).unwrap();
        assert_eq!(s.shown()["idea_id"], note);
    }

    #[test]
    fn crud_order_and_rev() {
        let (s, _) = tmp();
        let r0 = s.rev().unwrap();
        let p = s.add(&PROJECT, &json!({"title": "t"})).unwrap();
        let pid = p["id"].as_i64().unwrap();
        let a = s.add(&SCENE, &json!({"project_id": pid, "narration": "a", "dur": 3})).unwrap();
        let b = s.add(&SCENE, &json!({"project_id": pid, "narration": "b", "dur": "2.5"})).unwrap();
        let c = s.add(&SCENE, &json!({"project_id": pid, "narration": "c", "after_id": a["id"]})).unwrap();
        let t = s.project_tree(pid).unwrap();
        let order: Vec<&str> = t["scenes"].as_array().unwrap().iter().map(|x| x["narration"].as_str().unwrap()).collect();
        assert_eq!(order, ["a", "c", "b"]);
        assert_eq!(t["scenes"][2]["start"], json!(8.0));
        assert!(s.rev().unwrap() > r0);
        s.update(&SCENE, &json!({"id": b["id"], "beats": [["0–1초", "x", ""]]})).unwrap();
        assert_eq!(s.get(&SCENE, b["id"].as_i64().unwrap()).unwrap()["beats"][0][1], "x");
        assert!(s.add(&SCENE, &json!({"narration": "orphan"})).is_err());
        s.delete(&PROJECT, pid).unwrap();
        assert!(s.get(&SCENE, c["id"].as_i64().unwrap()).is_err(), "cascade");
    }

    #[test]
    fn replaced_and_deleted_images_leave_disk() {
        let (s, _) = tmp();
        let png = [0x89, b'P', b'N', b'G', 0];
        let pid = s.add(&PROJECT, &json!({})).unwrap()["id"].as_i64().unwrap();
        let a = s.media_add(&png, "a.png", Some(pid)).unwrap()["id"].as_i64().unwrap();
        let b = s.media_add(&png, "b.png", Some(pid)).unwrap()["id"].as_i64().unwrap();
        let sc = s.add(&SCENE, &json!({"project_id": pid, "media_id": a})).unwrap()["id"].as_i64().unwrap();
        let pa = s.media_path(a).unwrap();
        s.update(&SCENE, &json!({"id": sc, "media_id": b})).unwrap();
        assert!(!pa.exists() && s.media_path(a).is_err(), "replaced image removed");
        let pb = s.media_path(b).unwrap();
        s.delete(&PROJECT, pid).unwrap();
        assert!(!pb.exists(), "project delete removes its images");
    }

    #[test]
    fn save_load_and_media_root() {
        let (s, dir) = tmp();
        let png = [0x89, b'P', b'N', b'G', 0];
        let pid = s.add(&PROJECT, &json!({"title": "keep"})).unwrap()["id"].as_i64().unwrap();
        let m = s.media_add(&png, "a.png", Some(pid)).unwrap()["id"].clone();
        let sc = s.add(&SCENE, &json!({"project_id": pid, "media_id": m, "status": "done"})).unwrap()["id"].clone();
        s.add(&COMMENT, &json!({"project_id": pid, "scene_id": sc, "body": "hi"})).unwrap();
        s.add(&MUSIC, &json!({"project_id": pid, "type": "sfx", "key": "whoosh"})).unwrap();
        assert_eq!(s.export_skill_json(pid, None).unwrap()["music"], json!([]), "sfx not in skill export");
        s.project_save(pid, &dir.join("saved")).unwrap();
        let n = s.project_load(&dir.join("saved")).unwrap()["id"].as_i64().unwrap();
        let t = s.project_tree(n).unwrap();
        assert_eq!((t["title"].as_str(), t["scenes"][0]["status"].as_str()), (Some("keep"), Some("done")));
        assert_eq!(t["comments"][0]["scene_id"], t["scenes"][0]["id"]);
        assert_eq!(t["music"][0]["type"], "sfx");
        assert_eq!(t["media_bytes"], 5);
        // A vertical board stays vertical, and an app that would flatten it refuses the file.
        assert_eq!(t["aspect"], "16:9");
        assert!(s.update(&PROJECT, &json!({"id": n, "aspect": "4:3"})).is_err());
        s.update(&PROJECT, &json!({"id": n, "aspect": "9:16"})).unwrap();
        let (_, saved) = s.project_bundle(n).unwrap().remove(0);
        assert_eq!(serde_json::from_slice::<Value>(&saved).unwrap()["format"], "akbun-storyboard/4");
        let v = s.project_load_zip(&s.project_zip(n).unwrap()).unwrap()["id"].as_i64().unwrap();
        assert_eq!(s.project_tree(v).unwrap()["aspect"], "9:16");
        let z = s.project_zip(pid).unwrap();
        let zi = s.project_load_zip(&z).unwrap()["id"].as_i64().unwrap();
        let zt = s.project_tree(zi).unwrap();
        assert!(s.media_path(zt["scenes"][0]["media_id"].as_i64().unwrap()).unwrap().exists(), "zip carries images");
        assert_eq!(zt["comments"][0]["scene_id"], zt["scenes"][0]["id"]);
        assert!(s.project_load_zip(b"not a zip").is_err());
        let busy = dir.join("busy");
        std::fs::create_dir_all(&busy).unwrap();
        std::fs::write(busy.join(s.media_path(1).unwrap().file_name().unwrap()), b"keep me").unwrap();
        assert!(s.set_media_root(busy.to_str().unwrap()).is_err(), "never overwrite files in the target folder");
        assert_eq!(std::fs::read(busy.join("1.png")).unwrap(), b"keep me");
        let root = dir.join("elsewhere");
        s.set_media_root(root.to_str().unwrap()).unwrap();
        assert!(s.media_path(t["scenes"][0]["media_id"].as_i64().unwrap()).unwrap().starts_with(&root));
        assert!(s.media_path(t["scenes"][0]["media_id"].as_i64().unwrap()).unwrap().exists(), "files moved");
    }

    #[test]
    fn skill_json_round_trip() {
        let (s, dir) = tmp();
        let src = json!({
            "title": "T", "genre": "it-handson", "message": "M", "audience": "A", "intent": "I",
            "source_summary": "S", "answer_cut": 2, "reaction": {"cut": 1, "text": "R"},
            "parts": [{"id": "hook", "title": "Hook"}, {"id": "wrap", "title": "Wrap"}],
            "music": [{"id": "bgm1", "from_cut": 1, "to_cut": 2, "mood": "calm", "genre": "lofi", "bpm": 80,
              "instruments": "piano", "energy": "low", "search_keywords": "k", "generation_prompt": "g"}],
            "cuts": [
              {"part": "hook", "dur": 7, "shot": "screen-zoom", "move": "punch-in", "source": "화면 녹화", "sketch": "s", "desc": "d1", "intent": "i", "narration": "n", "voice": "adr", "adr_reason": "r", "beats": [["0–7초", "x", ""]]},
              {"part": "wrap", "dur": 3, "shot": "title-card", "move": "hold", "source": "모션그래픽", "sketch": "s", "desc": "d2", "intent": "i", "narration": "", "voice": "none"}
            ]
        });
        let input = dir.join("in").join("storyboard.json");
        std::fs::create_dir_all(input.parent().unwrap().join("sketches")).unwrap();
        std::fs::write(&input, src.to_string()).unwrap();
        std::fs::write(input.parent().unwrap().join("sketches/cut_01.png"), [0x89, b'P', b'N', b'G']).unwrap();
        let before = std::fs::read_dir(s.media_dir()).map(|d| d.count()).unwrap_or(0);
        let bad = dir.join("bad").join("storyboard.json");
        std::fs::create_dir_all(bad.parent().unwrap().join("sketches")).unwrap();
        std::fs::write(bad.parent().unwrap().join("sketches/cut_01.png"), [0x89, b'P', b'N', b'G']).unwrap();
        std::fs::write(&bad, json!({"cuts": [{"dur": 1}, {"dur": "x"}]}).to_string()).unwrap();
        assert!(s.import_skill_json(&bad).is_err());
        assert_eq!(std::fs::read_dir(s.media_dir()).map(|d| d.count()).unwrap_or(0), before, "failed import leaves no files");
        let r = s.import_skill_json(&input).unwrap();
        let pid = r["id"].as_i64().unwrap();
        assert_eq!(r["scenes"], 2);
        assert!(s.project_tree(pid).unwrap()["scenes"][0]["media_id"].is_i64());
        let out = s.export_skill_json(pid, None).unwrap();
        assert_eq!(out, src, "export must match the skill format exactly");
        let file = dir.join("out").join("storyboard.json");
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        s.export_skill_json(pid, Some(&file)).unwrap();
        assert!(dir.join("out/sketches/cut_01.png").exists());
    }
}
