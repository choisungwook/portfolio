//! Command line access to decks without the app, for scripts and the MCP
//! server. Reads and writes the same pptx the app does. Output is JSON.

use makepresentation_deck::{pptx, Animation, Deck};
use serde_json::{json, Value};
use std::fs::File;
use std::io::{BufReader, BufWriter, Read};

const HELP: &str = "makepresentation-cli <command>

  summary <deck.pptx>                       slides, shapes (index, kind, box, text) and animations
  read <deck.pptx>                          the whole deck as JSON (images as data URLs)
  write <deck.json|-> <deck.pptx>           write a deck JSON as pptx
  animate <deck.pptx> <slide> <shape> <effect> [--order N] [--duration MS] [--from SIDE]
                                            set an entrance animation; effect none removes it
                                            effect: appear | fade | fly | zoom, side: left | right | top | bottom
                                            slide and shape are 1-based; --order defaults to the next click";

fn open(path: &str) -> Result<Deck, String> {
    let file = File::open(path).map_err(|e| format!("{path}: {e}"))?;
    pptx::read(BufReader::new(file))
}

fn save(deck: &Deck, path: &str) -> Result<(), String> {
    // Same directory temp file and rename, so a reader never sees half a zip.
    let tmp = format!("{path}.tmp-{}", std::process::id());
    let file = File::create(&tmp).map_err(|e| format!("{tmp}: {e}"))?;
    let result = pptx::write(deck, BufWriter::new(file));
    if let Err(e) = result {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

fn summary(deck: &Deck) -> Value {
    let slides: Vec<Value> = deck
        .slides
        .iter()
        .enumerate()
        .map(|(i, slide)| {
            let shapes: Vec<Value> = slide
                .shapes
                .iter()
                .enumerate()
                .map(|(j, s)| {
                    let text: String = s.text.chars().take(120).collect();
                    let mut v = json!({ "shape": j + 1, "kind": s.kind, "x": s.x, "y": s.y, "w": s.w, "h": s.h });
                    if !text.is_empty() {
                        v["text"] = json!(text);
                    }
                    if let Some(a) = &s.animation {
                        v["animation"] = json!(a);
                    }
                    v
                })
                .collect();
            let steps = slide.shapes.iter().filter_map(|s| s.animation.as_ref().map(|a| a.order)).max().unwrap_or(0);
            json!({ "slide": i + 1, "background": slide.background, "clicks": steps, "notes": slide.notes, "shapes": shapes })
        })
        .collect();
    json!({ "slideWidth": deck.slide_width, "slideHeight": deck.slide_height, "slides": slides })
}

fn flag(args: &[String], name: &str) -> Option<String> {
    args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned()
}

fn index(value: Option<&String>, what: &str, len: usize) -> Result<usize, String> {
    let n: usize = value.ok_or(format!("{what} is required"))?.parse().map_err(|_| format!("{what} must be a number"))?;
    if n == 0 || n > len {
        return Err(format!("{what} {n} is out of range 1..={len}"));
    }
    Ok(n - 1)
}

fn animate(args: &[String]) -> Result<Value, String> {
    let path = args.first().ok_or("deck path is required")?;
    let mut deck = open(path)?;
    let si = index(args.get(1), "slide", deck.slides.len())?;
    let slide = &mut deck.slides[si];
    let hi = index(args.get(2), "shape", slide.shapes.len())?;
    let effect = args.get(3).ok_or("effect is required")?.as_str();
    if effect == "none" {
        slide.shapes[hi].animation = None;
    } else {
        if !["appear", "fade", "fly", "zoom"].contains(&effect) {
            return Err(format!("unknown effect {effect}"));
        }
        let next = slide.shapes.iter().filter_map(|s| s.animation.as_ref().map(|a| a.order)).max().unwrap_or(0) + 1;
        let order = match flag(args, "--order") {
            Some(v) => v.parse::<u32>().ok().filter(|n| *n >= 1).ok_or("--order must be 1 or more")?,
            None => slide.shapes[hi].animation.as_ref().map(|a| a.order).unwrap_or(next),
        };
        let duration = match flag(args, "--duration") {
            Some(v) => v.parse::<u32>().ok().filter(|n| (1..=60_000).contains(n)).ok_or("--duration must be 1..60000 ms")?,
            None => makepresentation_deck::default_animation_duration(),
        };
        let from = flag(args, "--from").unwrap_or_else(makepresentation_deck::default_animation_from);
        if !["left", "right", "top", "bottom"].contains(&from.as_str()) {
            return Err(format!("unknown side {from}"));
        }
        slide.shapes[hi].animation = Some(Animation { effect: effect.into(), order, duration, from });
    }
    save(&deck, path)?;
    Ok(summary(&deck)["slides"][si].clone())
}

fn run(args: Vec<String>) -> Result<Value, String> {
    let cmd = args.first().map(String::as_str).unwrap_or("help");
    let rest = &args[1.min(args.len())..];
    match cmd {
        "summary" => Ok(summary(&open(rest.first().ok_or("deck path is required")?)?)),
        "read" => serde_json::to_value(open(rest.first().ok_or("deck path is required")?)?).map_err(|e| e.to_string()),
        "write" => {
            let src = rest.first().ok_or("deck json is required")?;
            let out = rest.get(1).ok_or("output pptx is required")?;
            let mut text = String::new();
            if src == "-" {
                std::io::stdin().read_to_string(&mut text).map_err(|e| e.to_string())?;
            } else {
                text = std::fs::read_to_string(src).map_err(|e| format!("{src}: {e}"))?;
            }
            let deck: Deck = serde_json::from_str(&text).map_err(|e| format!("deck json: {e}"))?;
            save(&deck, out)?;
            Ok(json!({ "written": out, "slides": deck.slides.len() }))
        }
        "animate" => animate(rest),
        _ => Err(HELP.into()),
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() || matches!(args[0].as_str(), "help" | "-h" | "--help") {
        println!("{HELP}");
        return;
    }
    match run(args) {
        Ok(v) => println!("{v}"),
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    }
}
