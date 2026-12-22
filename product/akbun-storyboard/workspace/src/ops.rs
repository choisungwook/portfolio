//! The one operation registry. The web UI, the CLI and the MCP server all list
//! and call operations from here, so an agent and a person see the same surface.

use crate::store::{self, ENTITIES, Entity, Kind, Store, id_of};
use anyhow::{Result, anyhow, bail};
use base64::Engine;
use rusqlite::types::Value as Sql;
use serde_json::{Map, Value, json};
use std::path::Path;

/// The agent playbook. Compiled in so every install carries the version that matches its operations.
pub const SKILL: &str = include_str!("../skill/akbun-storyboard/SKILL.md");

pub struct Op {
    pub name: String,
    pub description: String,
    pub schema: Value,
}

fn op(name: &str, description: &str, props: Value, required: &[&str]) -> Op {
    Op {
        name: name.into(),
        description: description.into(),
        schema: json!({"type": "object", "properties": props, "required": required}),
    }
}

fn props(e: &Entity, with_id: bool) -> Value {
    let mut m = Map::new();
    if with_id {
        m.insert("id".into(), json!({"type": "integer", "description": format!("{} id", e.name)}));
    }
    for (name, kind, desc) in e.cols {
        if with_id && *name == e.parent {
            continue;
        }
        let t = match (e.name, *name) {
            ("keyframe", "scene_id") => json!({"type": "integer", "description": desc}),
            ("keyframe", "at") => json!({"type": "number", "minimum": 0, "description": desc}),
            ("keyframe", "x" | "y") => json!({"type": "number", "minimum": 0, "maximum": 1, "description": desc}),
            ("keyframe", "zoom") => json!({"type": "number", "minimum": 1, "maximum": 20, "description": desc}),
            ("sheet", "type") => json!({"type": "string", "enum": ["character", "prop", "place", "effect"], "description": desc}),
            ("sheet", "status") => json!({"type": "string", "enum": ["draft", "changes", "approved"], "description": desc}),
            ("keyframe", "easing") => json!({"type": "string", "enum": ["linear", "ease-in-out", "hold"], "description": desc}),
            _ => match kind {
                Kind::Text => json!({"type": "string", "description": desc}),
                Kind::Int => json!({"type": ["integer", "null"], "description": desc}),
                Kind::Real => json!({"type": ["number", "null"], "description": desc}),
                Kind::Json => json!({"description": desc}),
            },
        };
        m.insert(name.to_string(), t);
    }
    if e.ordered && !with_id {
        m.insert("after_id".into(), json!({"type": "integer", "description": "Insert right after this row; default is the end"}));
    }
    Value::Object(m)
}

pub fn list() -> Vec<Op> {
    let id = json!({"id": {"type": "integer"}});
    let mut ops = vec![
        op(
            "agent_guide",
            "Read this first. The full playbook for working with akbun-storyboard: data model, rules, and step-by-step recipes for drafting, applying comments, reviewing, sketches, sound, export and backup.",
            json!({}),
            &[],
        ),
        op("project_list", "List projects with scene count, total length and open comment count.", json!({}), &[]),
        op(
            "project_get",
            "Read a whole project: fields, parts, scenes (numbered, with start seconds, board position, timed keyframes and sheet_ids), sheets, music, comments, ideas. Read this before editing.",
            id.clone(),
            &["id"],
        ),
        op(
            "project_import",
            "Import a storyboard.json made by the akbun-youtube-storyboard skills. Sketches in sketches/cut_NN.png next to it are attached to scenes.",
            json!({"path": {"type": "string", "description": "Absolute path to storyboard.json"}}),
            &["path"],
        ),
        op(
            "project_export",
            "Export a project in the storyboard.json shape the storyboard skills read. Keyframes and sheets are left out; project_save keeps them. Without path it returns the JSON; with path it writes the file and sketches/.",
            json!({"id": {"type": "integer"}, "path": {"type": "string", "description": "Absolute output path for storyboard.json"}}),
            &["id"],
        ),
        op(
            "project_render",
            "Export a whole project as text. markdown: every scene with all fields, ids, image paths and open comments, the best way to read a full board at once. narration: the words to record, in order with timing. csv: a shot list for spreadsheets. video: what a video generation model needs per scene (seconds, prompt, first frame, fixed looks), with the scenes still missing a prompt or a first frame named at the top. youtube: the title and description for the upload, with chapters from the parts. With path the file is written; otherwise the text is returned.",
            json!({"id": {"type": "integer"}, "format": {"type": "string", "enum": ["markdown", "narration", "csv", "video", "youtube"]}, "path": {"type": "string", "description": "Absolute output file path"}}),
            &["id"],
        ),
        op(
            "project_save",
            "Save a whole project with its images: project.json plus media/, including keyframes, sheets, comments, ideas, statuses and sound effects. A path ending in .zip writes one zip file (best for moving or backing up); any other path is a folder.",
            json!({"id": {"type": "integer"}, "path": {"type": "string", "description": "Absolute .zip file or folder path"}}),
            &["id", "path"],
        ),
        op(
            "project_load",
            "Open a project zip or folder written by project_save as a new project, images included.",
            json!({"path": {"type": "string", "description": "Absolute .zip, folder or project.json path"}}),
            &["path"],
        ),
        op("settings_get", "Show the data folder and the image folder (media_root).", json!({}), &[]),
        op(
            "settings_update",
            "Change the image folder. Existing images are moved there. Empty media_root goes back to the default.",
            json!({"media_root": {"type": "string", "description": "Absolute folder path"}}),
            &["media_root"],
        ),
        op("storage_info", "Disk use: database size, image folder size, unused images, and image size per project.", json!({}), &[]),
        op("media_gc", "Delete images that no scene, keyframe, sheet or idea uses any more.", json!({}), &[]),
        op(
            "keyframe_list",
            "List one scene's keyframes by local time. Use the returned ids for editing.",
            json!({"scene_id": {"type": "integer"}}),
            &["scene_id"],
        ),
        op(
            "scene_move",
            "Move a scene right after another scene, or to the start when after_id is null.",
            json!({"id": {"type": "integer"}, "after_id": {"type": ["integer", "null"]}}),
            &["id"],
        ),
        op(
            "board_get",
            "Read the board's layout: every scene and note as {type, id, x, y, w, h, text} in pixels, scenes in play order, plus the outer bounds and any overlapping cards. x grows to the right, y grows downward, and x, y is the top left corner. Read it before placing cards. A note's h is an estimate.",
            json!({"project_id": {"type": "integer"}}),
            &["project_id"],
        ),
        op(
            "board_arrange",
            "Place cards on the board: one, several or all. items: [{type: scene | idea, id, x, y}] in pixels; items from board_get can be changed and passed back. Cards you leave out stay where they are. A scene card is 320 by 330, so leave 400 between left edges and 440 between top edges. Returns the cards that overlap afterwards. Without items the whole board, notes included, goes back to automatic rows in play order. Positions never change the play order; use scene_move for that.",
            json!({"project_id": {"type": "integer"}, "items": {"type": "array", "items": {"type": "object", "properties": {
                "type": {"type": "string", "enum": ["scene", "idea"]}, "id": {"type": "integer"},
                "x": {"type": ["number", "null"]}, "y": {"type": ["number", "null"]}}, "required": ["type", "id"]}}}),
            &["project_id"],
        ),
        op(
            "board_show",
            "Bring a project into view on the person's open board: one scene (scene_id), one note (idea_id), one sheet (sheet_id) on the Sheets page, or the whole board. Use it after creating or changing something they should look at.",
            json!({"project_id": {"type": "integer"}, "scene_id": {"type": "integer"}, "idea_id": {"type": "integer"}, "sheet_id": {"type": "integer"}}),
            &["project_id"],
        ),
        op(
            "sheet_list",
            "List a project's sheets: the characters, props, places and effects that must look the same in every scene. Each has its fixed look, its cells with picture paths (path null = not drawn yet) and the scenes it appears in.",
            json!({"project_id": {"type": "integer"}}),
            &["project_id"],
        ),
        op(
            "sheet_link",
            "Put a sheet in scenes, so everyone knows to draw them from it. Scenes that already have it stay as they are. Returns the sheet.",
            json!({"id": {"type": "integer", "description": "sheet id"}, "scene_ids": {"type": "array", "items": {"type": "integer"}}}),
            &["id", "scene_ids"],
        ),
        op(
            "sheet_unlink",
            "Take a sheet out of scenes. Returns the sheet.",
            json!({"id": {"type": "integer", "description": "sheet id"}, "scene_ids": {"type": "array", "items": {"type": "integer"}}}),
            &["id", "scene_ids"],
        ),
        op(
            "scene_brief",
            "Read this right before drawing a scene. One answer with the scene's words, and for every sheet in it the fixed look for the prompt, what to avoid, the reference picture files, and the cells still missing. An image model invents whatever a sheet does not show, so draw a missing cell first when the scene needs it.",
            json!({"scene_id": {"type": "integer"}}),
            &["scene_id"],
        ),
        op(
            "comment_list",
            "List comments of a project. Open comments are requests from the person; resolve them with comment_update resolved=1 after acting.",
            json!({"project_id": {"type": "integer"}, "open_only": {"type": "boolean"}}),
            &["project_id"],
        ),
        op(
            "idea_list",
            "List ideas. Without project_id it lists every idea; with project_id only that project's.",
            json!({"project_id": {"type": "integer"}}),
            &[],
        ),
        op(
            "media_add",
            "Add an image (sketch, iPad drawing, photo). Give path, or base64 with name. Returns a media id to set as scene.media_id, idea.media_id, cell.media_id or keyframe.media_id (supply project_id for keyframes).",
            json!({"path": {"type": "string"}, "base64": {"type": "string"}, "name": {"type": "string"}, "project_id": {"type": "integer"}}),
            &[],
        ),
        op(
            "media_view",
            "Look at an image. MCP returns the picture itself when it is 1 MB or less, otherwise its file path to read; the CLI always returns the path.",
            id,
            &["id"],
        ),
    ];
    let a = |name: &str| if name.starts_with('i') { format!("an {name}") } else { format!("a {name}") };
    for e in ENTITIES {
        let req: &[&str] = match e.name {
            "keyframe" => &["scene_id", "at"],
            "sheet" => &["project_id", "type"],
            _ if e.parent.is_empty() => &[],
            _ => &[e.parent],
        };
        let extra = match e.name {
            "sheet" => " It starts with the usual empty cells for its type; rename, add or delete them with the cell operations. Returns it with those cells.",
            "cell" => ", one picture slot in a sheet. Returns the new row.",
            _ => ". Returns the new row.",
        };
        let dot = if e.name == "sheet" { "." } else { "" };
        ops.push(op(&format!("{}_add", e.name), &format!("Create {}{dot}{extra}", a(e.name)), props(e, false), req));
        ops.push(op(
            &format!("{}_update", e.name),
            &format!("Change fields of {}. Only the fields you pass change. Returns the row.", a(e.name)),
            props(e, true),
            &["id"],
        ));
        ops.push(op(&format!("{}_delete", e.name), &format!("Delete {}.", a(e.name)), json!({"id": {"type": "integer"}}), &["id"]));
    }
    ops
}

pub fn call(s: &Store, name: &str, args: &Value) -> Result<Value> {
    let args = if args.is_null() { &json!({}) } else { args };
    let path = |k: &str| args.get(k).and_then(Value::as_str).map(Path::new);
    let project = || args.get("project_id").map(store::num).transpose()?.map(|n| n as i64).ok_or_else(|| anyhow!("project_id is required"));
    if matches!(name, "scene_add" | "scene_update") && args.get("keyframes").is_some() {
        bail!("edit keyframes separately using keyframe_add, keyframe_update or keyframe_delete");
    }
    if matches!(name, "scene_add" | "scene_update") && args.get("sheet_ids").is_some() {
        bail!("use sheet_link and sheet_unlink to change which sheets a scene has");
    }
    if matches!(name, "sheet_add" | "sheet_update") && (args.get("cells").is_some() || args.get("scene_ids").is_some()) {
        bail!("edit cells with cell_add, cell_update or cell_delete, and scenes with sheet_link or sheet_unlink");
    }
    match name {
        "agent_guide" => Ok(json!({"text": SKILL})),
        "project_list" => s.project_list(),
        "project_get" => s.project_tree(id_of(args)?),
        "project_import" => s.import_skill_json(path("path").ok_or_else(|| anyhow!("path is required"))?),
        "project_export" => s.export_skill_json(id_of(args)?, path("path")),
        "project_render" => {
            let format = args.get("format").and_then(Value::as_str).unwrap_or("markdown");
            let text = crate::render::render(s, id_of(args)?, format)?;
            match path("path") {
                Some(p) => {
                    std::fs::write(p, &text)?;
                    Ok(json!({"written": p.display().to_string(), "bytes": text.len()}))
                }
                None => Ok(json!({"format": format, "text": text})),
            }
        }
        "project_save" => s.project_save(id_of(args)?, path("path").ok_or_else(|| anyhow!("path is required"))?),
        "project_load" => s.project_load(path("path").ok_or_else(|| anyhow!("path is required"))?),
        "settings_get" => s.settings(),
        "settings_update" => s.set_media_root(args.get("media_root").and_then(Value::as_str).ok_or_else(|| anyhow!("media_root is required"))?),
        "storage_info" => s.storage(),
        "media_gc" => s.media_gc(),
        "keyframe_list" => s.keyframes(args["scene_id"].as_i64().ok_or_else(|| anyhow!("integer scene_id is required"))?),
        "scene_move" => {
            let id = id_of(args)?;
            s.move_after(&store::SCENE, id, args.get("after_id").and_then(Value::as_i64))?;
            s.get(&store::SCENE, id)
        }
        "board_arrange" => {
            let items = match args.get("items") {
                None | Some(Value::Null) => None,
                Some(v) => Some(v.as_array().ok_or_else(|| anyhow!("items must be an array"))?),
            };
            s.board_arrange(project()?, items)
        }
        "board_get" => s.board_get(project()?),
        "board_show" => {
            let id = |k: &str| args.get(k).and_then(Value::as_i64);
            s.board_show(project()?, id("scene_id"), id("idea_id"), id("sheet_id"))
        }
        "sheet_add" => s.sheet_add(args),
        "sheet_list" => {
            let pid = project()?;
            s.get(&store::PROJECT, pid)?;
            Ok(json!(s.sheets(pid)?))
        }
        "sheet_link" | "sheet_unlink" => {
            let scenes = args["scene_ids"].as_array().and_then(|a| a.iter().map(Value::as_i64).collect::<Option<Vec<i64>>>());
            s.sheet_link(id_of(args)?, &scenes.ok_or_else(|| anyhow!("scene_ids must be an array of scene ids"))?, name == "sheet_link")
        }
        "scene_brief" => s.scene_brief(args.get("scene_id").map(store::num).transpose()?.ok_or_else(|| anyhow!("scene_id is required"))? as i64),
        "comment_list" => {
            let pid = project()?;
            let open = args.get("open_only").and_then(Value::as_bool).unwrap_or(false);
            let f = if open { "project_id=?1 AND resolved=0" } else { "project_id=?1" };
            Ok(json!(s.select(&store::COMMENT, f, &[Sql::Integer(pid)])?))
        }
        "idea_list" => match args.get("project_id").and_then(Value::as_i64) {
            Some(pid) => Ok(json!(s.select(&store::IDEA, "project_id=?1", &[Sql::Integer(pid)])?)),
            None => Ok(json!(s.select(&store::IDEA, "1", &[])?)),
        },
        "media_add" => {
            let pid = args.get("project_id").and_then(Value::as_i64);
            if let Some(p) = path("path") {
                let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("image");
                s.media_add(&std::fs::read(p)?, name, pid)
            } else if let Some(b) = args.get("base64").and_then(Value::as_str) {
                let b = b.split_once(";base64,").map_or(b, |x| x.1); // accept data URLs
                let bytes = base64::engine::general_purpose::STANDARD.decode(b.trim())?;
                s.media_add(&bytes, args.get("name").and_then(Value::as_str).unwrap_or("image"), pid)
            } else {
                bail!("give path or base64")
            }
        }
        "media_view" => {
            let id = id_of(args)?;
            let p = s.media_path(id)?;
            let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("");
            Ok(json!({"id": id, "path": p.display().to_string(), "mime": store::mime(ext), "url": format!("/media/{id}")}))
        }
        _ => {
            let (ent, verb) = name.rsplit_once('_').ok_or_else(|| anyhow!("unknown operation {name}"))?;
            let e = ENTITIES.iter().find(|e| e.name == ent).ok_or_else(|| anyhow!("unknown operation {name}"))?;
            // Placing one card on an automatic board must not move the others.
            if matches!(ent, "scene" | "idea") && matches!(verb, "add" | "update") && ["x", "y"].iter().any(|k| args.get(k).is_some_and(|v| store::num(v).is_ok())) {
                let of = if verb == "add" { args["project_id"].as_i64() } else { s.get(e, id_of(args)?)?["project_id"].as_i64() };
                if let Some(p) = of {
                    s.board_pin(p, ent == "scene")?;
                }
            }
            match verb {
                "add" => s.add(e, args),
                "update" => s.update(e, args),
                "delete" => s.delete(e, id_of(args)?),
                _ => bail!("unknown operation {name}"),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_listed_op_dispatches() {
        let dir = std::env::temp_dir().join(format!("akbun-sb-ops-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let s = Store::open(&dir).unwrap();
        for o in list() {
            let err = call(&s, &o.name, &json!({})).err().map(|e| e.to_string()).unwrap_or_default();
            assert!(!err.contains("unknown operation"), "{} is listed but not handled", o.name);
        }
        let p = call(&s, "project_add", &json!({"title": "x"})).unwrap();
        let c = call(&s, "comment_add", &json!({"project_id": p["id"], "body": "fix scene 2", "author": "me"})).unwrap();
        assert_eq!(call(&s, "comment_list", &json!({"project_id": p["id"], "open_only": true})).unwrap().as_array().unwrap().len(), 1);
        call(&s, "comment_update", &json!({"id": c["id"], "resolved": 1})).unwrap();
        assert_eq!(call(&s, "comment_list", &json!({"project_id": p["id"], "open_only": true})).unwrap(), json!([]));
        // Agents follow the docs: every operation they name must exist.
        let names: Vec<String> = list().into_iter().map(|o| o.name).collect();
        for (doc, text) in [("SKILL.md", include_str!("../skill/akbun-storyboard/SKILL.md")), ("manual.md", include_str!("../../manual.md")), ("README.md", include_str!("../../README.md"))] {
            for word in text.split(|c: char| !(c.is_ascii_lowercase() || c == '_')) {
                let verbs = ["_add", "_update", "_delete", "_get", "_list", "_import", "_export", "_save", "_load", "_move", "_view", "_gc", "_info", "_render", "_arrange", "_show", "_link", "_unlink", "_brief"];
                if word.contains('_') && !word.starts_with('_') && verbs.iter().any(|v| word.ends_with(v)) {
                    assert!(names.iter().any(|n| n == word), "{doc} mentions {word}, which is not an operation");
                }
            }
        }
        let png = base64::engine::general_purpose::STANDARD.encode([0x89, b'P', b'N', b'G', 1]);
        let m = call(&s, "media_add", &json!({"base64": format!("data:image/png;base64,{png}"), "name": "a.png"})).unwrap();
        assert!(call(&s, "media_view", &json!({"id": m["id"]})).unwrap()["path"].as_str().unwrap().ends_with(".png"));
    }

    #[test]
    fn placing_one_card_moves_no_other() {
        let dir = std::env::temp_dir().join(format!("akbun-sb-board-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let s = Store::open(&dir).unwrap();
        let p = call(&s, "project_add", &json!({"title": "x"})).unwrap();
        let pid = &p["id"];
        let add = |op: &str, body: Value| call(&s, op, &body).unwrap()["id"].clone();
        let scenes: Vec<Value> = (0..7).map(|i| add("scene_add", json!({"project_id": pid, "description": format!("s{i}")}))).collect();
        let notes: Vec<Value> = (0..3).map(|_| add("idea_add", json!({"project_id": pid, "body": "a note\nof two lines"}))).collect();
        let layout = || call(&s, "board_get", &json!({"project_id": pid})).unwrap();
        let at = |b: &Value, kind: &str, id: &Value| {
            let i = b["items"].as_array().unwrap().iter().find(|i| i["type"] == kind && i["id"] == *id).unwrap();
            (i["x"].as_f64().unwrap(), i["y"].as_f64().unwrap())
        };
        let others = |a: &Value, b: &Value| {
            scenes.iter().filter(|i| **i != scenes[2]).all(|i| at(a, "scene", i) == at(b, "scene", i)) && notes[1..].iter().all(|i| at(a, "idea", i) == at(b, "idea", i))
        };
        let start = layout();
        assert_eq!((start["board"].as_str(), &start["overlaps"]), (Some("auto"), &json!([])));
        call(&s, "idea_update", &json!({"id": notes[0], "x": 3000, "y": 0})).unwrap();
        let b = layout();
        assert!(others(&start, &b) && b["board"] == "auto", "moving a note keeps the rows");
        call(&s, "scene_update", &json!({"id": scenes[2], "x": 2500, "y": 900})).unwrap();
        let b = layout();
        assert!(others(&start, &b) && b["board"] == "free" && at(&b, "scene", &scenes[2]) == (2500.0, 900.0));
        call(&s, "board_arrange", &json!({"project_id": pid})).unwrap();
        let on_top = json!({"project_id": pid, "items": [{"type": "scene", "id": scenes[2], "x": 200, "y": 10}]});
        let r = call(&s, "board_arrange", &on_top).unwrap();
        assert!(others(&start, &layout()));
        assert_eq!(r["overlaps"].as_array().unwrap().len(), 2, "scenes 1 and 2: {r}");
        assert!(call(&s, "board_arrange", &json!({"project_id": pid, "items": [{"type": "scene", "id": scenes[2], "x": 10}]})).is_err());
        // What board_get returns can go straight back.
        call(&s, "board_arrange", &json!({"project_id": pid, "items": layout()["items"]})).unwrap();
    }
}
