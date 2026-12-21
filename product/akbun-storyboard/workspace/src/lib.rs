//! akbun-storyboard without a window: the store, the operations, the MCP server,
//! the web board and the command line. The desktop app links this crate.

pub mod install;
mod mcp;
mod ops;
mod render;
mod store;
pub mod web;

use anyhow::{Result, bail};
use serde_json::{Map, Value};
use std::path::PathBuf;

const USAGE: &str = "akbun-storyboard - video storyboards for people and AI agents

usage:
  akbun-storyboard                                                 open the desktop app (from the app's own command)
  akbun-storyboard serve [--port 4780] [--host 127.0.0.1] [--open]   the board in a browser, or on an iPad
  akbun-storyboard mcp                                             MCP server on stdio
  akbun-storyboard ops                                             list operations as JSON
  akbun-storyboard <operation> [JSON | key=value ...]              run one operation
  akbun-storyboard skill                                           print the agent skill
  akbun-storyboard skill install                                   install it for Claude Code and Codex
  akbun-storyboard --version

examples:
  akbun-storyboard project_import path=/abs/storyboard-output/demo/storyboard.json
  akbun-storyboard project_get id=1
  akbun-storyboard scene_update id=3 narration=\"New line\" dur=4.5
  akbun-storyboard keyframe_add scene_id=3 at=1.5 zoom=1.2 x=0.4 visual=\"Follow the cup\"
  akbun-storyboard comment_add '{\"project_id\":1,\"scene_id\":3,\"author\":\"codex\",\"body\":\"done\"}'

data: --data <dir>, or AKBUN_STORYBOARD_DATA, default ~/.akbun-storyboard";

/// Run one command line and return the exit code.
pub fn cli(args: Vec<String>) -> i32 {
    match run(args) {
        Ok(()) => 0,
        Err(e) => {
            eprintln!("error: {e:#}");
            1
        }
    }
}

pub fn home() -> PathBuf {
    std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from).unwrap_or_default()
}

/// The data folder every surface shares unless told otherwise.
pub fn data_dir() -> PathBuf {
    std::env::var_os("AKBUN_STORYBOARD_DATA").map(PathBuf::from).unwrap_or_else(|| home().join(".akbun-storyboard"))
}

fn run(mut args: Vec<String>) -> Result<()> {
    let mut data = data_dir();
    if let Some(i) = args.iter().position(|a| a == "--data") {
        if i + 1 >= args.len() {
            bail!("--data needs a directory");
        }
        data = PathBuf::from(args.remove(i + 1));
        args.remove(i);
    }
    let Some(cmd) = args.first().cloned() else {
        println!("{USAGE}");
        return Ok(());
    };
    match cmd.as_str() {
        "-h" | "--help" | "help" => println!("{USAGE}"),
        "-V" | "--version" => println!("akbun-storyboard {}", env!("CARGO_PKG_VERSION")),
        "skill" if args.get(1).map(String::as_str) == Some("install") => {
            for f in install::install_skill(&home())? {
                println!("installed {}", f.display());
            }
        }
        "skill" => print!("{}", ops::SKILL),
        "ops" => {
            let list: Vec<Value> = ops::list()
                .into_iter()
                .map(|o| serde_json::json!({"name": o.name, "description": o.description, "inputSchema": o.schema}))
                .collect();
            println!("{}", serde_json::to_string_pretty(&list)?);
        }
        "serve" => {
            let flag = |n: &str| args.iter().position(|a| a == n).and_then(|i| args.get(i + 1)).cloned();
            let port = flag("--port").map(|p| p.parse()).transpose()?.unwrap_or(4780);
            let host = flag("--host").unwrap_or_else(|| "127.0.0.1".into());
            web::run(&store::Store::open(&data)?, &host, port, args.iter().any(|a| a == "--open"))?;
        }
        "mcp" => mcp::run(&store::Store::open(&data)?)?,
        op => {
            if !ops::list().iter().any(|o| o.name == op) {
                bail!("unknown command {op}\n\n{USAGE}");
            }
            let input = parse_args(&args[1..])?;
            let out = ops::call(&store::Store::open(&data)?, op, &input)?;
            match out.get("text").and_then(Value::as_str) {
                Some(text) if op == "project_render" || op == "agent_guide" => print!("{text}"), // raw, so `> file.md` works
                _ => println!("{}", serde_json::to_string_pretty(&out)?),
            }
        }
    }
    Ok(())
}

/// `{"a":1}`, `-` (JSON on stdin) or `key=value` pairs. Values that parse as
/// JSON (numbers, null, arrays) are used as such; anything else is a string.
fn parse_args(rest: &[String]) -> Result<Value> {
    match rest {
        [] => Ok(Value::Object(Map::new())),
        [one] if one == "-" => Ok(serde_json::from_reader(std::io::stdin())?),
        [one] if one.trim_start().starts_with('{') => Ok(serde_json::from_str(one)?),
        pairs => {
            let mut m = Map::new();
            for p in pairs {
                let Some((k, v)) = p.split_once('=') else { bail!("expected key=value, got {p}") };
                m.insert(k.into(), serde_json::from_str(v).unwrap_or_else(|_| Value::String(v.into())));
            }
            Ok(Value::Object(m))
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn key_value_args() {
        let v = super::parse_args(&["id=3".into(), "narration=hi there".into(), "media_id=null".into(), r#"items=[{"id":1}]"#.into()]).unwrap();
        assert_eq!(v, serde_json::json!({"id": 3, "narration": "hi there", "media_id": null, "items": [{"id": 1}]}));
    }
}
