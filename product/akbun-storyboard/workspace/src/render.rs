//! Text exports of a whole project: a full storyboard in Markdown (for people
//! and AI agents), a narration script, a shot list CSV for spreadsheets, the
//! list a video generation model works through, and the text for a YouTube
//! upload.

use crate::store::Store;
use anyhow::{Result, bail};
use serde_json::Value;
use std::fmt::Write;

fn mmss(sec: f64) -> String {
    let s = sec.round() as i64;
    format!("{:02}:{:02}", s / 60, s % 60)
}

fn s(v: &Value) -> String {
    match v {
        Value::String(x) => x.trim().to_string(),
        Value::Null => String::new(),
        Value::Number(n) => n.to_string(),
        other => other.to_string(),
    }
}

/// One Markdown line per non-empty field; multi-line text stays readable.
fn line(out: &mut String, label: &str, v: &Value) {
    let t = s(v);
    if !t.is_empty() && t != "[]" && t != "null" {
        let _ = writeln!(out, "- **{label}**: {}", t.replace('\n', "\n  "));
    }
}

fn cell(t: &str) -> String {
    t.replace('|', "\\|").replace('\n', " ")
}

pub fn render(store: &Store, id: i64, format: &str) -> Result<String> {
    let p = store.project_tree(id)?;
    match format {
        "markdown" => Ok(markdown(store, &p)),
        "narration" => Ok(narration(&p)),
        "csv" => Ok(csv(store, &p)),
        "video" => Ok(video(store, &p)),
        "youtube" => Ok(youtube(&p)),
        _ => bail!("format must be markdown, narration, csv, video or youtube"),
    }
}

fn markdown(store: &Store, p: &Value) -> String {
    let empty = vec![];
    let arr = |k: &str| p[k].as_array().unwrap_or(&empty);
    let mut o = String::new();
    let _ = writeln!(o, "# {}\n", s(&p["title"]));
    let _ = writeln!(
        o,
        "> Exported from akbun-storyboard. Project id {}, {} scenes, {}. Ids in parentheses identify rows: change them with the akbun-storyboard tools (scene_update id=...), not by editing this file.\n",
        p["id"], arr("scenes").len(), mmss(p["total_dur"].as_f64().unwrap_or(0.0))
    );
    o.push_str("## Plan\n\n");
    for (label, k) in [("Status", "status"), ("Frame", "aspect"), ("Genre", "genre"), ("Core message", "message"), ("Audience", "audience"), ("Intent", "intent"), ("Source summary", "source_summary"), ("Answer scene", "answer_scene"), ("Motion style", "motion_style")] {
        line(&mut o, label, &p[k]);
    }
    if p["reaction"].is_object() {
        let _ = writeln!(o, "- **Reaction**: scene {}, {}", s(&p["reaction"]["scene"]), s(&p["reaction"]["text"]));
    }
    for r in p["production"].as_array().unwrap_or(&empty) {
        let _ = writeln!(o, "- **Production rule**: {}", s(r));
    }
    let sheets = arr("sheets");
    if !sheets.is_empty() {
        o.push_str("\n## Sheets\n\nWhat must look the same in every scene. Use the pictures as references and put the fixed look in every prompt. An empty cell is not drawn yet: do not make up what it would show.\n");
        for sh in sheets {
            let _ = writeln!(o, "\n### {} (sheet id {}, {}, {})\n", s(&sh["name"]), sh["id"], s(&sh["type"]), s(&sh["status"]));
            for (label, k) in [("Fixed look", "look"), ("Never", "avoid"), ("Note", "note")] {
                line(&mut o, label, &sh[k]);
            }
            let used: Vec<String> = arr("scenes").iter().filter(|x| x["sheet_ids"].as_array().is_some_and(|a| a.contains(&sh["id"]))).map(|x| s(&x["number"])).collect();
            if !used.is_empty() {
                let _ = writeln!(o, "- **In scenes**: {}", used.join(", "));
            }
            o.push_str("\n| Cell | Section | Name | Picture |\n|---|---|---|---|\n");
            for c in sh["cells"].as_array().unwrap_or(&empty) {
                let picture = if c["path"].is_null() { "not drawn yet".into() } else { s(&c["path"]) };
                let _ = writeln!(o, "| {} | {} | {} | {} |", c["id"], cell(&s(&c["section"])), cell(&s(&c["name"])), cell(&picture));
            }
        }
    }
    o.push_str("\n## Scenes\n");
    let comments = arr("comments");
    let parts = arr("parts");
    let mut current: Option<String> = None;
    for sc in arr("scenes") {
        let part = s(&sc["part"]);
        if current.as_deref() != Some(part.as_str()) {
            let title = parts.iter().find(|x| s(&x["key"]) == part).map(|x| s(&x["title"])).unwrap_or_else(|| if part.is_empty() { "No part".into() } else { part.clone() });
            let _ = writeln!(o, "\n### {title} ({})\n", if part.is_empty() { "-" } else { &part });
            current = Some(part);
        }
        let start = sc["start"].as_f64().unwrap_or(0.0);
        let dur = sc["dur"].as_f64().unwrap_or(0.0);
        let _ = writeln!(o, "#### Scene {} · {}–{} ({}s) (id {}, {})\n", sc["number"], mmss(start), mmss(start + dur), s(&sc["dur"]), sc["id"], s(&sc["status"]));
        line(&mut o, "Screen", &sc["description"]);
        line(&mut o, "Narration", &sc["narration"]);
        let shot: Vec<String> = ["shot", "move", "source"].iter().map(|k| s(&sc[*k])).filter(|x| !x.is_empty()).collect();
        if !shot.is_empty() {
            let _ = writeln!(o, "- **Shot**: {}", shot.join(" · "));
        }
        let used: Vec<String> = sheets.iter().filter(|x| sc["sheet_ids"].as_array().is_some_and(|a| a.contains(&x["id"]))).map(|x| format!("{} (sheet id {})", s(&x["name"]), x["id"])).collect();
        if !used.is_empty() {
            let _ = writeln!(o, "- **Sheets**: {}", used.join(", "));
        }
        for (label, k) in [("Move note", "move_note"), ("Overlay", "overlay"), ("Intent", "intent"), ("Voice", "voice"), ("Why ADR", "adr_reason")] {
            line(&mut o, label, &sc[k]);
        }
        let sfx: Vec<String> = sc["sfx"].as_array().unwrap_or(&empty).iter().map(s).collect();
        if !sfx.is_empty() {
            let _ = writeln!(o, "- **Sound effects**: {}", sfx.join(", "));
        }
        let frames = sc["keyframes"].as_array().unwrap_or(&empty);
        if !frames.is_empty() {
            o.push_str("- **Keyframes** (seconds from scene start)\n\n  | ID | Time | Focus x,y | Zoom | Easing | Action | Prompt | Caption | SFX | Image |\n  |---|---|---|---|---|---|---|---|---|---|\n");
            for k in frames {
                let image = k["media_id"].as_i64().and_then(|id| store.media_path(id).ok())
                    .map(|p| p.display().to_string()).unwrap_or_default();
                let _ = writeln!(o, "  | {} | {} | {},{} | {} | {} | {} | {} | {} | {} | {} |",
                    k["id"], k["at"], k["x"], k["y"], k["zoom"], s(&k["easing"]),
                    cell(&s(&k["visual"])), cell(&s(&k["prompt"])), cell(&s(&k["caption"])),
                    cell(&s(&k["sfx"])), cell(&image));
            }
            o.push('\n');
        }
        let beats = sc["beats"].as_array().unwrap_or(&empty);
        if !beats.is_empty() {
            o.push_str("- **Beats**:\n\n  | Time | Screen | Caption · sound |\n  |---|---|---|\n");
            for b in beats {
                let _ = writeln!(o, "  | {} | {} | {} |", cell(&s(&b[0])), cell(&s(&b[1])), cell(&s(&b[2])));
            }
            o.push('\n');
        }
        for (label, k) in [("Sketch prompt", "sketch"), ("How to record", "record"), ("AI video prompt", "ai_prompt")] {
            line(&mut o, label, &sc[k]);
        }
        if let Some(mid) = sc["media_id"].as_i64()
            && let Ok(path) = store.media_path(mid)
        {
            let _ = writeln!(o, "- **Image**: media {mid}, {}", path.display());
        }
        for c in comments.iter().filter(|c| c["scene_id"] == sc["id"] && c["resolved"] == 0) {
            let pin = match (c["x"].as_f64(), c["y"].as_f64()) {
                (Some(x), Some(y)) => format!(" at image {:.0}% from left, {:.0}% from top", x * 100.0, y * 100.0),
                _ => String::new(),
            };
            let _ = writeln!(o, "- **Open comment** (id {}, {}){pin}: {}", c["id"], s(&c["author"]), s(&c["body"]).replace('\n', " "));
        }
        o.push('\n');
    }
    let music = arr("music");
    if !music.is_empty() {
        o.push_str("## Music and sound effects\n\n| Type | Key | Scenes | Track | Mood · Genre | BPM | Search keywords | Id |\n|---|---|---|---|---|---|---|---|\n");
        for m in music {
            let track = [s(&m["title"]), s(&m["url"])].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" ");
            let mood = [s(&m["mood"]), s(&m["genre"])].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" · ");
            let kind = if m["type"] == "sfx" { "SFX" } else { "BGM" };
            let _ = writeln!(o, "| {kind} | {} | {}–{} | {} | {} | {} | {} | {} |", cell(&s(&m["key"])), s(&m["from_scene"]), s(&m["to_scene"]), cell(&track), cell(&mood), s(&m["bpm"]), cell(&s(&m["search_keywords"])), m["id"]);
        }
        o.push('\n');
    }
    let ideas = arr("ideas");
    if !ideas.is_empty() {
        o.push_str("## Ideas\n\n");
        for i in ideas {
            let _ = writeln!(o, "- (id {}) {}", i["id"], s(&i["body"]).replace('\n', " "));
        }
        o.push('\n');
    }
    let open: Vec<&Value> = comments.iter().filter(|c| c["scene_id"].is_null() && c["resolved"] == 0).collect();
    if !open.is_empty() {
        o.push_str("## Open project comments\n\n");
        for c in open {
            let _ = writeln!(o, "- (id {}, {}) {}", c["id"], s(&c["author"]), s(&c["body"]).replace('\n', " "));
        }
    }
    o
}

/// Just the words to record, in order with timing, for voice-over or a prompter.
fn narration(p: &Value) -> String {
    let mut o = String::new();
    let scenes = p["scenes"].as_array().cloned().unwrap_or_default();
    let _ = writeln!(o, "# {} — narration\n", s(&p["title"]));
    let _ = writeln!(o, "{} scenes, {}\n", scenes.len(), mmss(p["total_dur"].as_f64().unwrap_or(0.0)));
    for sc in &scenes {
        let start = sc["start"].as_f64().unwrap_or(0.0);
        let dur = sc["dur"].as_f64().unwrap_or(0.0);
        let text = s(&sc["narration"]);
        let chars = text.chars().filter(|c| !c.is_whitespace()).count();
        let rate = if dur > 0.0 { chars as f64 / dur } else { 0.0 };
        let _ = writeln!(o, "**Scene {}** · {}–{} · {}s{}\n", sc["number"], mmss(start), mmss(start + dur), s(&sc["dur"]),
            if rate > 7.0 { format!(" · {rate:.1} chars/s, fast") } else { String::new() });
        let _ = writeln!(o, "{}\n", if text.is_empty() { "_(no narration)_".into() } else { text });
    }
    o
}

/// What a video generation model needs for each scene, and nothing else: how
/// long, the first frame, the prompt, and the fixed look of what appears.
/// Scenes that cannot be generated yet are named at the top, so the gaps are
/// found before a batch is started rather than in the middle of it.
fn video(store: &Store, p: &Value) -> String {
    let empty = vec![];
    let scenes = p["scenes"].as_array().unwrap_or(&empty);
    let sheets = p["sheets"].as_array().unwrap_or(&empty);
    let numbers = |missing: &dyn Fn(&Value) -> bool| -> Vec<String> {
        scenes.iter().filter(|sc| missing(sc)).map(|sc| s(&sc["number"])).collect()
    };
    let mut o = String::new();
    let _ = writeln!(o, "# {} — video generation list\n", s(&p["title"]));
    let _ = writeln!(o, "{} scenes, {}. One clip per scene, as long as the scene. Name each clip by its scene number so the edit can be laid out in order.\n", scenes.len(), mmss(p["total_dur"].as_f64().unwrap_or(0.0)));
    line(&mut o, "Frame for every clip", &p["aspect"]);
    line(&mut o, "Style for every clip", &p["motion_style"]);
    let no_prompt = numbers(&|sc| s(&sc["ai_prompt"]).is_empty());
    if !no_prompt.is_empty() {
        let _ = writeln!(o, "- **No prompt yet**: scene {}", no_prompt.join(", "));
    }
    let no_frame = numbers(&|sc| sc["media_id"].as_i64().is_none());
    if !no_frame.is_empty() {
        let _ = writeln!(o, "- **No first frame yet**: scene {}", no_frame.join(", "));
    }
    for sc in scenes {
        let _ = writeln!(o, "\n## Scene {} · {}s (id {})\n", sc["number"], s(&sc["dur"]), sc["id"]);
        let prompt = s(&sc["ai_prompt"]);
        let _ = writeln!(o, "- **Prompt**: {}", if prompt.is_empty() { "_(not written yet)_".into() } else { prompt.replace('\n', "\n  ") });
        let frame = sc["media_id"].as_i64().and_then(|m| store.media_path(m).ok()).map(|path| path.display().to_string());
        let _ = writeln!(o, "- **First frame**: {}", frame.unwrap_or_else(|| "_(not drawn yet)_".into()));
        let camera: Vec<String> = ["shot", "move"].iter().map(|k| s(&sc[*k])).filter(|x| !x.is_empty()).collect();
        if !camera.is_empty() {
            let _ = writeln!(o, "- **Camera**: {}", camera.join(" · "));
        }
        line(&mut o, "Screen", &sc["description"]);
        for sh in sheets.iter().filter(|x| sc["sheet_ids"].as_array().is_some_and(|a| a.contains(&x["id"]))) {
            let look = s(&sh["look"]);
            if !look.is_empty() {
                let _ = writeln!(o, "- **Keep {}**: {}", s(&sh["name"]), look.replace('\n', " "));
            }
        }
    }
    o
}

fn chapter_time(sec: f64, hours: bool) -> String {
    let t = sec.floor() as i64;
    if hours { format!("{}:{:02}:{:02}", t / 3600, t % 3600 / 60, t % 60) } else { format!("{}:{:02}", t / 60, t % 60) }
}

/// Chapters from the parts, or why YouTube would ignore them. YouTube wants
/// at least three, the first at 0:00, each ten seconds or longer.
fn chapters(p: &Value) -> std::result::Result<String, String> {
    let empty = vec![];
    let parts = p["parts"].as_array().unwrap_or(&empty);
    let mut starts: Vec<(f64, String)> = Vec::new();
    let mut current: Option<String> = None;
    for sc in p["scenes"].as_array().unwrap_or(&empty) {
        let part = s(&sc["part"]);
        if current.as_deref() != Some(part.as_str()) {
            let title = parts.iter().find(|x| s(&x["key"]) == part).map(|x| s(&x["title"])).filter(|t| !t.is_empty()).unwrap_or_else(|| part.clone());
            if title.is_empty() {
                return Err(format!("scene {} is in no part", s(&sc["number"])));
            }
            starts.push((sc["start"].as_f64().unwrap_or(0.0).floor(), title));
            current = Some(part);
        }
    }
    if starts.len() < 3 {
        return Err("fewer than three parts".into());
    }
    let total = p["total_dur"].as_f64().unwrap_or(0.0);
    for (i, (start, title)) in starts.iter().enumerate() {
        let end = starts.get(i + 1).map(|x| x.0).unwrap_or(total);
        if end - start < 10.0 {
            return Err(format!("\"{title}\" is shorter than 10 seconds"));
        }
    }
    let hours = starts.last().is_some_and(|x| x.0 >= 3600.0);
    Ok(starts.iter().map(|(start, title)| format!("{} {title}", chapter_time(*start, hours))).collect::<Vec<_>>().join("\n"))
}

/// YouTube shows a vertical video as a Short up to this many seconds.
const SHORT_SECONDS: f64 = 180.0;

/// The text a YouTube upload asks for: a title and a description that ends
/// in chapters. The description block is ready to paste as it is.
fn youtube(p: &Value) -> String {
    let mut o = String::new();
    let _ = writeln!(o, "# {} — YouTube upload text\n", s(&p["title"]));
    let title: String = s(&p["title"]).replace(['<', '>'], "");
    let _ = writeln!(o, "## Title\n\n```text\n{}\n```\n", title.chars().take(100).collect::<String>());
    let mut description = s(&p["message"]).replace(['<', '>'], "");
    let total = p["total_dur"].as_f64().unwrap_or(0.0);
    let vertical = p["aspect"] == "9:16";
    let short = vertical && total <= SHORT_SECONDS;
    let listed = if short { Err("a Short has no chapter list".into()) } else { chapters(p) };
    if let Ok(text) = &listed {
        if !description.is_empty() {
            description.push_str("\n\n");
        }
        description.push_str(text);
    }
    let _ = writeln!(o, "## Description\n\n```text\n{description}\n```");
    if short {
        let _ = writeln!(o, "\nVertical and {}, so YouTube makes this a Short. Chapters are left out. The link to the full video is the Related video field in YouTube Studio, which appears after processing.", mmss(total));
    } else if vertical {
        let _ = writeln!(o, "\nVertical but {}, which is over 3 minutes: YouTube does not make this a Short. Cut {} seconds to make it one.", mmss(total), (total - SHORT_SECONDS).ceil());
    }
    if let (Err(why), false) = (listed, short) {
        let _ = writeln!(o, "\nChapters are left out: {why}. YouTube shows chapters only with three or more, each at least 10 seconds.");
    }
    o
}

/// Shot list for a spreadsheet. A BOM makes Excel read Korean text as UTF-8.
fn csv(store: &Store, p: &Value) -> String {
    // A leading = + - @ makes spreadsheets run the cell as a formula; a quote keeps it text.
    let q = |t: String| {
        let t = if t.starts_with(['=', '+', '-', '@']) { format!("'{t}") } else { t };
        if t.contains([',', '"', '\n']) { format!("\"{}\"", t.replace('"', "\"\"")) } else { t }
    };
    let mut o = String::from("\u{FEFF}scene,part,start,end,seconds,shot,move,source,screen,narration,voice,overlay,sfx,status,image\n");
    for sc in p["scenes"].as_array().cloned().unwrap_or_default() {
        let start = sc["start"].as_f64().unwrap_or(0.0);
        let dur = sc["dur"].as_f64().unwrap_or(0.0);
        let sfx: Vec<String> = sc["sfx"].as_array().cloned().unwrap_or_default().iter().map(s).collect();
        let image = sc["media_id"].as_i64().and_then(|m| store.media_path(m).ok()).map(|p| p.display().to_string()).unwrap_or_default();
        let row = [s(&sc["number"]), s(&sc["part"]), mmss(start), mmss(start + dur), s(&sc["dur"]), s(&sc["shot"]), s(&sc["move"]), s(&sc["source"]),
            s(&sc["description"]), s(&sc["narration"]), s(&sc["voice"]), s(&sc["overlay"]), sfx.join("; "), s(&sc["status"]), image];
        o.push_str(&row.into_iter().map(q).collect::<Vec<_>>().join(","));
        o.push('\n');
    }
    o
}

#[cfg(test)]
mod tests {
    use crate::store::{COMMENT, PART, PROJECT, SCENE, Store};
    use serde_json::json;

    #[test]
    fn youtube_text_has_chapters_only_when_youtube_would_show_them() {
        let dir = std::env::temp_dir().join(format!("akbun-sb-youtube-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let s = Store::open(&dir).unwrap();
        let pid = s.add(&PROJECT, &json!({"title": "A <b> video", "message": "What this is about."})).unwrap()["id"].as_i64().unwrap();
        for (key, title) in [("hook", "Hook"), ("body", "How it works"), ("end", "Wrap up")] {
            s.add(&PART, &json!({"project_id": pid, "key": key, "title": title})).unwrap();
        }
        let mut ids = Vec::new();
        for (part, dur) in [("hook", 12), ("body", 20), ("body", 15), ("end", 10)] {
            ids.push(s.add(&SCENE, &json!({"project_id": pid, "part": part, "dur": dur})).unwrap()["id"].as_i64().unwrap());
        }
        let text = super::render(&s, pid, "youtube").unwrap();
        assert!(text.contains("```text\nA b video\n```"), "{text}");
        assert!(text.contains("What this is about.\n\n0:00 Hook\n0:12 How it works\n0:47 Wrap up\n```"), "{text}");
        assert!(!text.contains("left out"), "{text}");
        // A last part under ten seconds: no chapter list at all, and the reason.
        s.update(&SCENE, &json!({"id": ids[3], "dur": 9})).unwrap();
        let text = super::render(&s, pid, "youtube").unwrap();
        assert!(!text.contains("0:00 Hook") && text.contains("Chapters are left out: \"Wrap up\" is shorter than 10 seconds"), "{text}");
        s.update(&SCENE, &json!({"id": ids[3], "dur": 10, "part": "body"})).unwrap();
        assert!(super::render(&s, pid, "youtube").unwrap().contains("fewer than three parts"));
        // Vertical: a Short up to three minutes, an ordinary video past that.
        s.update(&PROJECT, &json!({"id": pid, "aspect": "9:16"})).unwrap();
        s.update(&SCENE, &json!({"id": ids[3], "part": "end", "dur": 133})).unwrap();
        let text = super::render(&s, pid, "youtube").unwrap();
        assert!(text.contains("makes this a Short") && !text.contains("0:00 Hook") && !text.contains("fewer than"), "{text}");
        s.update(&SCENE, &json!({"id": ids[3], "dur": 133.5})).unwrap();
        let text = super::render(&s, pid, "youtube").unwrap();
        assert!(text.contains("Cut 1 seconds") && text.contains("0:00 Hook"), "{text}");
        assert!(super::render(&s, pid, "video").unwrap().contains("**Frame for every clip**: 9:16"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn exports_carry_ids_and_escape() {
        let dir = std::env::temp_dir().join(format!("akbun-sb-render-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let s = Store::open(&dir).unwrap();
        let pid = s.add(&PROJECT, &json!({"title": "T"})).unwrap()["id"].as_i64().unwrap();
        let sc = s.add(&SCENE, &json!({"project_id": pid, "dur": 2, "narration": "열네 글자가 넘는 아주 긴 내레이션 문장입니다", "description": "a, \"b\""})).unwrap();
        s.add(&COMMENT, &json!({"project_id": pid, "scene_id": sc["id"], "author": "me", "body": "shorter"})).unwrap();
        s.add(&COMMENT, &json!({"project_id": pid, "scene_id": sc["id"], "body": "this box", "x": 0.25, "y": 0.5})).unwrap();
        let sheet = s.sheet_add(&json!({"project_id": pid, "type": "prop", "name": "Pole", "look": "blue shaft"})).unwrap()["id"].as_i64().unwrap();
        s.sheet_link(sheet, &[sc["id"].as_i64().unwrap()], true).unwrap();
        let md = super::render(&s, pid, "markdown").unwrap();
        assert!(md.contains("**Fixed look**: blue shaft") && md.contains("| Whole | not drawn yet |") && md.contains("**Sheets**: Pole"), "{md}");
        assert!(md.contains("at image 25% from left, 50% from top: this box"), "{md}");
        assert!(md.contains(&format!("(id {}, todo)", sc["id"])) && md.contains("**Open comment**"), "{md}");
        assert!(super::render(&s, pid, "narration").unwrap().contains("fast"));
        let csv = super::render(&s, pid, "csv").unwrap();
        assert!(csv.lines().nth(1).unwrap().contains("\"a, \"\"b\"\"\""), "{csv}");
        assert!(super::render(&s, pid, "pdf").is_err());
        let list = super::render(&s, pid, "video").unwrap();
        assert!(list.contains("**No prompt yet**: scene 1") && list.contains("**No first frame yet**: scene 1"), "{list}");
        assert!(list.contains("## Scene 1 · 2s") && list.contains("**Keep Pole**: blue shaft") && list.contains("_(not written yet)_"), "{list}");
        s.update(&SCENE, &json!({"id": sc["id"], "ai_prompt": "slow push in"})).unwrap();
        let list = super::render(&s, pid, "video").unwrap();
        assert!(list.contains("**Prompt**: slow push in") && !list.contains("No prompt yet"), "{list}");
        s.update(&SCENE, &json!({"id": sc["id"], "narration": "=HYPERLINK(1)"})).unwrap();
        assert!(super::render(&s, pid, "csv").unwrap().contains(",'=HYPERLINK(1),"), "formula neutralized");
    }
}
