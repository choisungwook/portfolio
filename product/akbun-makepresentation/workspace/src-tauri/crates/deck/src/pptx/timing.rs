//! Entrance animations as the slide's `p:timing`: one click group per
//! `order`, every shape in a group starting with the click. Only entrance
//! effects are modelled; anything else in a file read here is ignored.

use crate::{Animation, Shape};
use quick_xml::events::Event;
use quick_xml::Reader;

/// PowerPoint preset ids for the effects the editor offers.
const APPEAR: u32 = 1;
const FLY: u32 = 2;
const FADE: u32 = 10;
const ZOOM: u32 = 53;

fn fly_subtype(from: &str) -> u32 {
    match from {
        "top" => 1,
        "right" => 2,
        "bottom" => 4,
        _ => 8,
    }
}

fn fly_from(subtype: u32) -> &'static str {
    match subtype {
        1 => "top",
        2 => "right",
        4 => "bottom",
        _ => "left",
    }
}

struct Ids(u32);

impl Ids {
    fn next(&mut self) -> u32 {
        self.0 += 1;
        self.0
    }
}

fn target(spid: u64) -> String {
    format!("<p:tgtEl><p:spTgt spid=\"{spid}\"/></p:tgtEl>")
}

fn anim(ids: &mut Ids, spid: u64, dur: u32, attr: &str, from: &str, to: &str) -> String {
    format!(
        "<p:anim calcmode=\"lin\" valueType=\"num\"><p:cBhvr additive=\"base\"><p:cTn id=\"{}\" dur=\"{dur}\" fill=\"hold\"/>{}\
<p:attrNameLst><p:attrName>{attr}</p:attrName></p:attrNameLst></p:cBhvr>\
<p:tavLst><p:tav tm=\"0\"><p:val><p:strVal val=\"{from}\"/></p:val></p:tav>\
<p:tav tm=\"100000\"><p:val><p:strVal val=\"{to}\"/></p:val></p:tav></p:tavLst></p:anim>",
        ids.next(),
        target(spid)
    )
}

fn fade(ids: &mut Ids, spid: u64, dur: u32) -> String {
    format!(
        "<p:animEffect transition=\"in\" filter=\"fade\"><p:cBhvr><p:cTn id=\"{}\" dur=\"{dur}\"/>{}</p:cBhvr></p:animEffect>",
        ids.next(),
        target(spid)
    )
}

fn effect_xml(ids: &mut Ids, a: &Animation, spid: u64, first: bool) -> String {
    let dur = a.duration.max(1);
    let (preset, subtype) = match a.effect.as_str() {
        "fade" => (FADE, 0),
        "fly" => (FLY, fly_subtype(&a.from)),
        "zoom" => (ZOOM, 16),
        _ => (APPEAR, 0),
    };
    let node = if first { "clickEffect" } else { "withEffect" };
    let effect_id = ids.next();
    let set = format!(
        "<p:set><p:cBhvr><p:cTn id=\"{}\" dur=\"1\" fill=\"hold\"><p:stCondLst><p:cond delay=\"0\"/></p:stCondLst></p:cTn>{}\
<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val=\"visible\"/></p:to></p:set>",
        ids.next(),
        target(spid)
    );
    let motion = match preset {
        FADE => fade(ids, spid, dur),
        FLY => {
            let (x0, y0) = match a.from.as_str() {
                "right" => ("1+#ppt_w/2", "#ppt_y"),
                "top" => ("#ppt_x", "0-#ppt_h/2"),
                "bottom" => ("#ppt_x", "1+#ppt_h/2"),
                _ => ("0-#ppt_w/2", "#ppt_y"),
            };
            anim(ids, spid, dur, "ppt_x", x0, "#ppt_x") + &anim(ids, spid, dur, "ppt_y", y0, "#ppt_y")
        }
        ZOOM => {
            anim(ids, spid, dur, "ppt_w", "0", "#ppt_w")
                + &anim(ids, spid, dur, "ppt_h", "0", "#ppt_h")
                + &fade(ids, spid, dur)
        }
        _ => String::new(),
    };
    format!(
        "<p:par><p:cTn id=\"{effect_id}\" presetID=\"{preset}\" presetClass=\"entr\" presetSubtype=\"{subtype}\" fill=\"hold\" nodeType=\"{node}\">\
<p:stCondLst><p:cond delay=\"0\"/></p:stCondLst><p:childTnLst>{set}{motion}</p:childTnLst></p:cTn></p:par>"
    )
}

/// The `p:timing` element for the written shapes, or "" when none animates.
pub(super) fn timing_xml(written: &[(&Shape, u64)]) -> String {
    let mut animated: Vec<(&Animation, u64)> = written
        .iter()
        .filter_map(|(shape, id)| shape.animation.as_ref().map(|a| (a, *id)))
        .collect();
    if animated.is_empty() {
        return String::new();
    }
    // Stable sort keeps z order inside one click.
    animated.sort_by_key(|(a, _)| a.order);
    let mut ids = Ids(2); // 1 is the root, 2 the main sequence
    let mut clicks = String::new();
    let mut i = 0;
    while i < animated.len() {
        let order = animated[i].0.order;
        let outer = ids.next();
        let inner = ids.next();
        let mut effects = String::new();
        let mut first = true;
        while i < animated.len() && animated[i].0.order == order {
            effects.push_str(&effect_xml(&mut ids, animated[i].0, animated[i].1, first));
            first = false;
            i += 1;
        }
        clicks.push_str(&format!(
            "<p:par><p:cTn id=\"{outer}\" fill=\"hold\"><p:stCondLst><p:cond delay=\"indefinite\"/></p:stCondLst><p:childTnLst>\
<p:par><p:cTn id=\"{inner}\" fill=\"hold\"><p:stCondLst><p:cond delay=\"0\"/></p:stCondLst><p:childTnLst>{effects}</p:childTnLst></p:cTn></p:par>\
</p:childTnLst></p:cTn></p:par>"
        ));
    }
    format!(
        "<p:timing><p:tnLst><p:par><p:cTn id=\"1\" dur=\"indefinite\" restart=\"never\" nodeType=\"tmRoot\"><p:childTnLst>\
<p:seq concurrent=\"1\" nextAc=\"seek\"><p:cTn id=\"2\" dur=\"indefinite\" nodeType=\"mainSeq\"><p:childTnLst>{clicks}</p:childTnLst></p:cTn>\
<p:prevCondLst><p:cond evt=\"onPrev\" delay=\"0\"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>\
<p:nextCondLst><p:cond evt=\"onNext\" delay=\"0\"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>\
</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>"
    )
}

/// One entrance effect found in a slide: which shape id and what to set.
#[derive(Debug, PartialEq)]
pub(super) struct Found {
    pub spid: u32,
    pub animation: Animation,
}

fn local(name: &[u8]) -> &[u8] {
    name.rsplit(|b| *b == b':').next().unwrap_or(name)
}

fn attr(e: &quick_xml::events::BytesStart, key: &[u8]) -> Option<String> {
    e.attributes()
        .flatten()
        .find(|a| local(a.key.as_ref()) == key)
        .and_then(|a| a.unescape_value().ok().map(|v| v.into_owned()))
}

/// Entrance effects of the main sequence, in file order. A clickEffect starts
/// the next click; with- and after-effects join the current one.
pub(super) fn parse_timing(slide_xml: &str) -> Vec<Found> {
    let mut reader = Reader::from_str(slide_xml);
    let mut found: Vec<(Found, u32, u32)> = Vec::new(); // (effect, preset, max dur)
    let mut open = false;
    // Every click group starts with cond delay="indefinite", whatever effect
    // it holds, so counting those numbers the clicks.
    let mut clicks = 0u32;
    loop {
        let e = match reader.read_event() {
            Ok(Event::Start(e)) | Ok(Event::Empty(e)) => e,
            Ok(Event::Eof) | Err(_) => break,
            _ => continue,
        };
        match local(e.name().as_ref()) {
            b"cTn" => {
                if let Some(class) = attr(&e, b"presetClass") {
                    open = class == "entr";
                    if !open {
                        continue;
                    }
                    let step = clicks.max(1);
                    let preset = attr(&e, b"presetID").and_then(|v| v.parse().ok()).unwrap_or(APPEAR);
                    let subtype: u32 = attr(&e, b"presetSubtype").and_then(|v| v.parse().ok()).unwrap_or(0);
                    let (effect, from) = match preset {
                        FADE => ("fade", "left"),
                        FLY => ("fly", fly_from(subtype)),
                        ZOOM => ("zoom", "left"),
                        _ => ("appear", "left"),
                    };
                    found.push((
                        Found {
                            spid: 0,
                            animation: Animation { effect: effect.into(), order: step, duration: 0, from: from.into() },
                        },
                        preset,
                        0,
                    ));
                } else if open {
                    if let (Some(last), Some(dur)) = (found.last_mut(), attr(&e, b"dur").and_then(|v| v.parse::<u32>().ok())) {
                        last.2 = last.2.max(dur);
                    }
                }
            }
            b"cond" if attr(&e, b"delay").as_deref() == Some("indefinite") => clicks += 1,
            b"spTgt" if open => {
                if let Some(last) = found.last_mut() {
                    if last.0.spid == 0 {
                        last.0.spid = attr(&e, b"spid").and_then(|v| v.parse().ok()).unwrap_or(0);
                    }
                }
            }
            _ => {}
        }
    }
    found
        .into_iter()
        .map(|(mut f, preset, dur)| {
            f.animation.duration = if preset == APPEAR || dur <= 1 { crate::default_animation_duration() } else { dur };
            f
        })
        .collect()
}

/// Gives each shape the first entrance effect that targets its file id.
pub(super) fn attach(shapes: &mut [Shape], found: &[Found]) {
    for f in found {
        if f.spid == 0 {
            continue;
        }
        if let Some(shape) = shapes.iter_mut().find(|s| s.pptx_id == f.spid && s.animation.is_none()) {
            shape.animation = Some(f.animation.clone());
        }
    }
}
