//! The open timeline as FCPXML, the exchange format other editors import.
//!
//! Every time is a fraction of a second in the file, so a clip keeps its exact
//! place whatever rate its source runs at. Each track becomes one lane of
//! separate clips over an empty base; only clips joined by a dissolve share a
//! storyline, because a storyline holding gaps is imported as one sealed
//! compound clip. What the format has no word for is left out and named in
//! `left_out`, so nobody finds a missing effect by watching the result.

use crate::layout;
use makevideo_edit::{
    Asset, AssetKind, BlendMode, Clip, KeyframeTrack, Paint, Project, Rate, TextAlign, TextStyle, Track,
    TrackKind, VisualContent, VisualItem, VisualTransform, Transition,
};
use std::collections::{BTreeSet, HashMap};
use std::fmt::Write;

/// Where the timecode written in a file starts, in seconds as a fraction.
/// Editors address the source by it, so a camera file needs it to link.
pub type Starts = HashMap<String, (i64, i64)>;

#[derive(Debug, Clone, PartialEq)]
pub struct Exported {
    pub xml: String,
    pub left_out: Vec<String>,
}

fn gcd(a: i64, b: i64) -> i64 {
    if b == 0 { a.abs().max(1) } else { gcd(b, a % b) }
}

/// `num/den` seconds the way the format writes them.
fn seconds((num, den): (i64, i64)) -> String {
    let by = gcd(num, den);
    match (num / by, den / by) {
        (0, _) => "0s".into(),
        (num, 1) => format!("{num}s"),
        (num, den) => format!("{num}/{den}s"),
    }
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        // Control characters are not allowed in XML at all.
        .replace(|c: char| c.is_control() && c != '\n' && c != '\t', "")
}

fn file_url(path: &str) -> String {
    let mut url = String::from("file://");
    for byte in path.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'/' | b'-' | b'_' | b'.' | b'~' => url.push(byte as char),
            _ => write!(url, "%{byte:02X}").unwrap(),
        }
    }
    url
}

/// "#rrggbb" or "#rrggbbaa" as four numbers from 0 to 1.
fn colour(hex: &str) -> String {
    let digits = hex.trim_start_matches('#');
    let part = |at: usize| {
        digits
            .get(at..at + 2)
            .and_then(|pair| u8::from_str_radix(pair, 16).ok())
            .map(|value| f32::from(value) / 255.0)
    };
    format!(
        "{:.3} {:.3} {:.3} {:.3}",
        part(0).unwrap_or(1.0),
        part(2).unwrap_or(1.0),
        part(4).unwrap_or(1.0),
        part(6).unwrap_or(1.0)
    )
}

fn decibels(gain: f32) -> String {
    format!("{:.2}dB", if gain <= 0.0 { -96.0 } else { (20.0 * gain.log10()).max(-96.0) })
}

struct Writer<'a> {
    project: &'a Project,
    rate: Rate,
    starts: &'a Starts,
    left_out: BTreeSet<String>,
    titles: usize,
}

/// Stands for the lane and offset of an element until its lane is known. It is
/// the first attribute, so no text of the user's can come before it.
const PLACE: &str = "{place}";

/// One thing on a lane: where it is, how long it lasts, and its element.
struct Element {
    start: i64,
    duration: i64,
    xml: String,
}

impl Writer<'_> {
    fn time(&self, frames: i64) -> String {
        seconds((frames * i64::from(self.rate.den()), i64::from(self.rate.num())))
    }

    /// A point in a source, counted from the timecode the file starts at.
    fn source_time(&self, asset: &Asset, frames: f64) -> (i64, i64) {
        let (num, den) = self.starts.get(&asset.id).copied().unwrap_or((0, 1));
        // A speed change lands between frames, so those are kept to a thousandth.
        let (top, bottom) = if frames.fract() == 0.0 {
            (frames as i64 * i64::from(self.rate.den()), i64::from(self.rate.num()))
        } else {
            ((frames * 1000.0).round() as i64 * i64::from(self.rate.den()), i64::from(self.rate.num()) * 1000)
        };
        let (top, bottom) = (num * bottom + top * den, den * bottom);
        let by = gcd(top, bottom);
        (top / by, bottom / by)
    }

    fn left_out(&mut self, what: &str) {
        self.left_out.insert(what.into());
    }

    /// `<param>` holding one value for each frame something changes at.
    fn keyframes(&self, name: &str, start: i64, local: (i64, i64), frames: &BTreeSet<i64>, value: impl Fn(i64) -> String) -> String {
        let mut xml = format!("<param name=\"{name}\"><keyframeAnimation>");
        for frame in frames {
            let offset = (frame - start) * i64::from(self.rate.den());
            let num = i64::from(self.rate.num());
            let time = seconds((local.0 * num + offset * local.1, local.1 * num));
            write!(xml, "<keyframe time=\"{time}\" value=\"{}\"/>", value(*frame)).unwrap();
        }
        xml + "</keyframeAnimation></param>"
    }

    fn volume(&self, clip: &Clip, local: (i64, i64)) -> String {
        let end = clip.end_frame() - 1;
        let level = |frame: i64| decibels(clip.volume_at(frame) * clip.gain);
        if clip.fade_in == 0 && clip.fade_out == 0 && clip.volume_keyframes.keyframes.is_empty() {
            let level = level(clip.start);
            return if level == "0.00dB" || level == "-0.00dB" { String::new() } else { format!("<adjust-volume amount=\"{level}\"/>") };
        }
        let mut frames = BTreeSet::from([clip.start, end]);
        frames.extend(clip.volume_keyframes.keyframes.iter().map(|key| key.frame));
        // A fade is straight in loudness factor and the format's line is straight
        // in decibels, so a few points in between keep the same shape.
        for step in 0..=4 {
            frames.insert(clip.start + clip.fade_in * step / 4);
            frames.insert(end - clip.fade_out * step / 4);
        }
        frames.retain(|frame| (clip.start..=end).contains(frame));
        format!("<adjust-volume amount=\"0dB\">{}</adjust-volume>", self.keyframes("amount", clip.start, local, &frames, level))
    }

    fn blend(&self, opacity: f32) -> String {
        if opacity >= 1.0 { String::new() } else { format!("<adjust-blend amount=\"{opacity:.3}\"/>") }
    }

    fn clip(&mut self, clip: &Clip, asset: &Asset, sound: bool, enabled: bool) -> Element {
        let speed = f64::from(clip.speed);
        let duration = clip.duration_frames();
        let local = self.source_time(asset, clip.in_point as f64 / speed);
        let mut body = String::new();
        if (speed - 1.0).abs() > f64::from(f32::EPSILON) {
            let whole = asset.duration_frames(self.rate).max(clip.out_point);
            let (from, to) = (self.source_time(asset, 0.0), self.source_time(asset, whole as f64));
            let to_time = self.source_time(asset, whole as f64 / speed);
            write!(
                body,
                "<timeMap preservesPitch=\"{}\"><timept time=\"{}\" value=\"{}\" interp=\"linear\"/><timept time=\"{}\" value=\"{}\" interp=\"linear\"/></timeMap>",
                u8::from(clip.preserve_pitch), seconds(from), seconds(from), seconds(to_time), seconds(to)
            ).unwrap();
        }
        if sound {
            body += &self.volume(clip, local);
            if clip.denoise > 0.0 {
                self.left_out("noise reduction");
            }
        } else {
            if clip.picture.flip_h || clip.picture.flip_v {
                let side = |flipped: bool| if flipped { -1 } else { 1 };
                write!(body, "<adjust-transform scale=\"{} {}\"/>", side(clip.picture.flip_h), side(clip.picture.flip_v)).unwrap();
            }
            body += &self.blend(clip.opacity);
            if clip.picture.has_colour() {
                self.left_out("colour correction");
            }
            if clip.lut_path.is_some() {
                self.left_out("LUTs");
            }
            if clip.blend_mode != BlendMode::Normal {
                self.left_out("blend modes");
            }
        }
        let xml = self.media(asset, duration, local, sound, enabled, &body);
        Element { start: clip.start, duration, xml }
    }

    fn media(&self, asset: &Asset, duration: i64, local: (i64, i64), sound: bool, enabled: bool, body: &str) -> String {
        let id = escape(&reference(asset));
        let (tag, of, inner) = if asset.kind == AssetKind::Image {
            ("video", format!(" ref=\"{id}\""), String::new())
        } else {
            // The clip holds only its picture or only its sound. A clip of the
            // whole file with one half switched off is imported with both.
            let (half, channels) = if sound { ("audio", " srcCh=\"1, 2\" role=\"dialogue\"") } else { ("video", "") };
            let from = seconds(self.source_time(asset, 0.0));
            let whole = seconds((asset.duration_ms as i64, 1000));
            let inner = format!("<{half} ref=\"{id}\" offset=\"{from}\" start=\"{from}\" duration=\"{whole}\"{channels}/>");
            ("clip", String::new(), inner)
        };
        format!(
            "<{tag} {PLACE}{of} name=\"{}\" start=\"{}\" duration=\"{}\"{}>{body}{inner}</{tag}>",
            escape(&asset.name), seconds(local), self.time(duration),
            if enabled { "" } else { " enabled=\"0\"" },
        )
    }

    /// Position is counted from the centre of the frame, upwards, in hundredths
    /// of its height; scale is relative to the picture fitted into the frame.
    fn transform(&self, item: &VisualItem, size: (f32, f32), local: (i64, i64)) -> String {
        let frame = (self.project.settings.width as f32, self.project.settings.height as f32);
        let position = |at: VisualTransform| {
            format!(
                "{:.4} {:.4}",
                (at.x + at.width / 2.0 - frame.0 / 2.0) / frame.1 * 100.0,
                -(at.y + at.height / 2.0 - frame.1 / 2.0) / frame.1 * 100.0
            )
        };
        let scale = |at: VisualTransform| format!("{:.5} {:.5}", at.width / size.0, at.height / size.1);
        let rotation = |at: VisualTransform| format!("{:.3}", -at.rotation);
        let moving = &item.animation;
        let keys = |tracks: &[&KeyframeTrack]| -> BTreeSet<i64> {
            tracks.iter().flat_map(|track| &track.keyframes).map(|key| key.frame).collect()
        };
        let still = item.transform_at(item.start);
        let mut params = String::new();
        for (name, frames, value) in [
            ("position", keys(&[&moving.x, &moving.y, &moving.width, &moving.height]), &position as &dyn Fn(VisualTransform) -> String),
            ("scale", keys(&[&moving.width, &moving.height]), &scale),
            ("rotation", keys(&[&moving.rotation]), &rotation),
        ] {
            if !frames.is_empty() {
                params += &self.keyframes(name, item.start, local, &frames, |frame| value(item.transform_at(frame)));
            }
        }
        let mut xml = format!(
            "<adjust-transform position=\"{}\" scale=\"{}\" rotation=\"{}\">{params}</adjust-transform>",
            position(still), scale(still), rotation(still)
        );
        let fades = keys(&[&moving.opacity]);
        if fades.is_empty() {
            xml += &self.blend(still.opacity);
        } else {
            let amount = self.keyframes("amount", item.start, local, &fades, |frame| format!("{:.3}", item.transform_at(frame).opacity));
            write!(xml, "<adjust-blend>{amount}</adjust-blend>").unwrap();
        }
        xml
    }

    fn overlay(&mut self, item: &VisualItem, enabled: bool) -> Option<Element> {
        let xml = match &item.content {
            VisualContent::Image { asset_id } | VisualContent::VideoOverlay { asset_id, .. } => {
                let asset = self.project.asset(asset_id)?;
                let mut local = (0, 1);
                if let VisualContent::VideoOverlay { in_point, crop, corner_radius, border, .. } = &item.content {
                    local = self.source_time(asset, *in_point as f64);
                    if !crop.is_empty() || *corner_radius > 0.0 || border.is_some() {
                        self.left_out("crops, borders and round corners of overlays");
                    }
                }
                let frame = (self.project.settings.width as f32, self.project.settings.height as f32);
                let (width, height) = (asset.width.max(1) as f32, asset.height.max(1) as f32);
                let fit = (frame.0 / width).min(frame.1 / height);
                let body = self.transform(item, (width * fit, height * fit), local);
                self.media(asset, item.duration, local, false, enabled, &body)
            }
            VisualContent::Text { text, style } => self.title(item, text, style, enabled),
            VisualContent::Shape { .. } => {
                self.left_out("shapes");
                return None;
            }
            VisualContent::Adjustment { .. } => {
                self.left_out("LUTs");
                return None;
            }
        };
        if item.blend_mode != BlendMode::Normal {
            self.left_out("blend modes");
        }
        Some(Element { start: item.start, duration: item.duration, xml })
    }

    fn title(&mut self, item: &VisualItem, text: &str, style: &TextStyle, enabled: bool) -> String {
        self.titles += 1;
        if style.background.is_some() || style.visual_style.stroke.is_some() || style.visual_style.shadow.is_some() {
            self.left_out("outlines, shadows and backgrounds of text");
        }
        let fill = match style.visual_style.fills.first() {
            Some(Paint::Solid { color }) => color.as_str(),
            _ => "#ffffff",
        };
        let align = match style.align {
            TextAlign::Left => "left",
            TextAlign::Center => "center",
            TextAlign::Right => "right",
        };
        let frame = (self.project.settings.width as f32, self.project.settings.height as f32);
        let at = self.transform(item, (item.transform.width.max(1.0), item.transform.height.max(1.0)), (0, 1));
        format!(
            "<title {PLACE} ref=\"title\" name=\"{name}\" start=\"0s\" duration=\"{}\"{}><text><text-style ref=\"ts{id}\">{}</text-style></text><text-style-def id=\"ts{id}\"><text-style font=\"{}\" fontSize=\"{:.1}\" fontColor=\"{}\" alignment=\"{align}\"/></text-style-def>{at}</title>",
            self.time(item.duration), if enabled { "" } else { " enabled=\"0\"" },
            escape(text), escape(&style.font_family), style.font_size * 1080.0 / frame.1.max(1.0), colour(fill),
            name = escape(text.lines().next().unwrap_or("Text")), id = self.titles,
        )
    }

    /// One lane: each element on its own, or in a storyline with its dissolves.
    fn lane(&self, lane: i64, mut elements: Vec<Element>, track: Option<&Track>) -> String {
        elements.sort_by_key(|element| element.start);
        // The dissolve or fade whose clip, picked by `side`, is this element.
        let found = |element: &Element, side: fn(&Transition) -> &String| {
            let track = track?;
            self.project.transitions.iter().find(|entry| {
                entry.track_id == track.id && track.clip(side(entry)).is_some_and(|clip| clip.start == element.start)
            })
        };
        let dissolve = |offset: i64, duration: i64| {
            format!(
                "<transition name=\"Cross Dissolve\" offset=\"{}\" duration=\"{}\"><filter-video ref=\"dissolve\"/></transition>",
                self.time(offset), self.time(duration)
            )
        };
        let mut xml = String::new();
        // Where the open storyline starts. Offsets inside count from there.
        let mut open: Option<i64> = None;
        for (at, element) in elements.iter().enumerate() {
            let into = found(element, |entry| &entry.to_clip_id);
            let out = found(element, |entry| &entry.from_clip_id).filter(|entry| entry.to_clip_id.is_empty());
            let next = elements.get(at + 1).and_then(|next| found(next, |entry| &entry.to_clip_id));
            let joined = next.is_some_and(|entry| !entry.from_clip_id.is_empty());
            if open.is_none() && (into.is_some() || out.is_some() || joined) {
                write!(xml, "<spine lane=\"{lane}\" offset=\"{}\">", self.time(element.start)).unwrap();
                open = Some(element.start);
            }
            let Some(base) = open else {
                let place = format!("lane=\"{lane}\" offset=\"{}\"", self.time(element.start));
                xml += &element.xml.replacen(PLACE, &place, 1);
                continue;
            };
            let start = element.start - base;
            if let Some(entry) = into {
                let lead = if entry.from_clip_id.is_empty() { 0 } else { entry.duration };
                xml += &dissolve(start - lead, entry.duration);
            }
            xml += &element.xml.replacen(PLACE, &format!("offset=\"{}\"", self.time(start)), 1);
            if let Some(entry) = out {
                xml += &dissolve(start + element.duration - entry.duration, entry.duration);
            }
            if !joined {
                xml += "</spine>";
                open = None;
            }
        }
        xml
    }
}

fn reference(asset: &Asset) -> String {
    // An id in the file has to start with a letter and hold no spaces.
    format!("a-{}", asset.id.replace(|c: char| !c.is_ascii_alphanumeric(), "-"))
}

/// Elements that overlap cannot share a lane, so each goes to the first
/// one that is free at that point.
fn without_overlap(elements: Vec<Element>) -> Vec<Vec<Element>> {
    let mut lanes: Vec<Vec<Element>> = Vec::new();
    for element in elements {
        let free = lanes.iter_mut().find(|lane| {
            lane.iter().all(|other| other.start + other.duration <= element.start || element.start + element.duration <= other.start)
        });
        match free {
            Some(lane) => lane.push(element),
            None => lanes.push(vec![element]),
        }
    }
    lanes
}

pub fn export(project: &Project, starts: &Starts) -> Exported {
    let mut writer = Writer { project, rate: project.rate(), starts, left_out: BTreeSet::new(), titles: 0 };
    let total = writer.time(
        // Hidden and muted tracks are in the file too, switched off.
        project.tracks.iter().flat_map(|track| {
            track.clips.iter().map(Clip::end_frame).chain(track.visual_items.iter().map(VisualItem::end_frame))
        }).max().unwrap_or(0),
    );
    let mut lanes = String::new();
    let mut lane = 0;
    let mut sounds: Vec<Vec<Element>> = Vec::new();
    for track in project.tracks_of(TrackKind::Video) {
        let mut picture = Vec::new();
        let mut sound = Vec::new();
        for clip in track.clips.iter().filter(|clip| clip.duration_frames() > 0) {
            let Some(asset) = project.asset(&clip.asset_id) else { continue };
            picture.push(writer.clip(clip, asset, false, !track.hidden));
            // A picture with no partner on an audio track plays its own sound.
            if layout::clip_carries_sound(project, asset, track, clip) {
                sound.push(writer.clip(clip, asset, true, true));
            }
        }
        if !picture.is_empty() {
            lane += 1;
            lanes += &writer.lane(lane, picture, Some(track));
        }
        let mut items: Vec<_> = track.visual_items.iter().collect();
        items.sort_by_key(|item| item.z_index);
        let mut overlays = Vec::new();
        for item in items {
            if let VisualContent::VideoOverlay { asset_id, in_point, audio_enabled: true, .. } = &item.content {
                if let Some(asset) = project.asset(asset_id).filter(|asset| layout::carries_sound(asset, track)) {
                    let local = writer.source_time(asset, *in_point as f64);
                    let xml = writer.media(asset, item.duration, local, true, true, "");
                    sound.push(Element { start: item.start, duration: item.duration, xml });
                }
            }
            overlays.extend(writer.overlay(item, !track.hidden));
        }
        for overlays in without_overlap(overlays) {
            lane += 1;
            lanes += &writer.lane(lane, overlays, None);
        }
        sounds.extend(without_overlap(sound));
    }
    for track in project.tracks_of(TrackKind::Audio) {
        let clips = track.clips.iter().filter(|clip| clip.duration_frames() > 0);
        let sound = clips
            .filter_map(|clip| {
                let asset = project.asset(&clip.asset_id)?;
                Some(writer.clip(clip, asset, true, track.contributes()))
            })
            .collect();
        sounds.push(sound);
    }
    sounds.retain(|sound| !sound.is_empty());
    // The lowest lane is imported as the first audio track.
    let lowest = -(sounds.len() as i64);
    for (lane, sound) in (lowest..).zip(sounds) {
        lanes += &writer.lane(lane, sound, None);
    }
    for marker in &project.markers {
        write!(lanes, "<marker start=\"{}\" duration=\"{}\" value=\"{}\"/>", writer.time(marker.frame), writer.time(1), escape(&marker.name)).unwrap();
    }

    let settings = &project.settings;
    let mut resources = format!(
        "<format id=\"timeline\" name=\"FFVideoFormatRateUndefined\" frameDuration=\"{}\" width=\"{}\" height=\"{}\"/>\
         <format id=\"still\" name=\"FFVideoFormatRateUndefined\"/>\
         <effect id=\"title\" name=\"Basic Title\" uid=\".../Titles.localized/Bumper:Opener.localized/Basic Title.localized/Basic Title.moti\"/>\
         <effect id=\"dissolve\" name=\"Cross Dissolve\" uid=\"FxPlug:4731E73A-8DAC-4113-9A30-AE85B1761265\"/>",
        writer.time(1), settings.width, settings.height
    );
    for asset in &project.assets {
        let id = escape(&reference(asset));
        let start = seconds(writer.source_time(asset, 0.0));
        let duration = seconds((asset.duration_ms as i64, 1000));
        let kinds = match asset.kind {
            AssetKind::Image => "hasVideo=\"1\" format=\"still\"".to_string(),
            AssetKind::Audio => "hasAudio=\"1\" audioSources=\"1\" audioChannels=\"2\"".to_string(),
            AssetKind::Video if asset.has_audio => "hasVideo=\"1\" format=\"timeline\" hasAudio=\"1\" audioSources=\"1\" audioChannels=\"2\"".to_string(),
            AssetKind::Video => "hasVideo=\"1\" format=\"timeline\"".to_string(),
        };
        write!(
            resources,
            "<asset id=\"{id}\" name=\"{}\" start=\"{start}\" duration=\"{duration}\" {kinds}><media-rep kind=\"original-media\" src=\"{}\"/></asset>",
            escape(&asset.name), escape(&file_url(&asset.path))
        ).unwrap();
    }
    let name = escape(&project.timeline_name);
    let xml = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE fcpxml>\n<fcpxml version=\"1.9\"><resources>{resources}</resources>\
         <library><event name=\"{name}\"><project name=\"{name}\"><sequence format=\"timeline\" duration=\"{total}\" tcStart=\"0s\" tcFormat=\"NDF\">\
         <spine><gap name=\"Gap\" offset=\"0s\" start=\"0s\" duration=\"{total}\">{lanes}</gap></spine></sequence></project></event></library></fcpxml>\n"
    );
    Exported { xml, left_out: writer.left_out.into_iter().collect() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use makevideo_edit::{ProjectSettings, TransitionKind};

    fn clip(id: &str, start: i64, from: i64, to: i64) -> Clip {
        serde_json::from_value(serde_json::json!({
            "id": id, "assetId": "v 1", "start": start, "in": from, "out": to
        }))
        .unwrap()
    }

    fn project() -> Project {
        let mut project = Project::new(ProjectSettings::default());
        project.assets.push(Asset {
            id: "v 1".into(),
            path: "/media/한 글&.mp4".into(),
            name: "a & b".into(),
            kind: AssetKind::Video,
            duration_ms: 10_000,
            width: 1920,
            height: 1080,
            has_audio: true,
        });
        project.tracks[0].clips = vec![clip("one", 30, 0, 60), clip("two", 90, 60, 120)];
        project
    }

    #[test]
    fn clips_keep_their_place_and_their_source_time() {
        let mut project = project();
        let track_id = project.tracks[0].id.clone();
        project.transitions.push(Transition {
            id: "t".into(),
            track_id,
            from_clip_id: "one".into(),
            to_clip_id: "two".into(),
            duration: 15,
            kind: TransitionKind::Dissolve,
        });
        let mut fade = project.transitions[0].clone();
        fade.id = "f".into();
        fade.from_clip_id = "two".into();
        fade.to_clip_id.clear();
        project.transitions.push(fade);
        let starts = Starts::from([("v 1".to_string(), (3600, 1))]);
        let xml = export(&project, &starts).xml;
        assert!(xml.contains("src=\"file:///media/%ED%95%9C%20%EA%B8%80%26.mp4\""), "{xml}");
        // One storyline for the joined pair, counted from its own start.
        assert!(xml.contains("<spine lane=\"1\" offset=\"1s\"><clip offset=\"0s\" name=\"a &amp; b\" start=\"3600s\""), "{xml}");
        assert!(xml.contains("<transition name=\"Cross Dissolve\" offset=\"3/2s\" duration=\"1/2s\">"), "{xml}");
        assert!(xml.contains("<clip offset=\"2s\" name=\"a &amp; b\" start=\"3602s\" duration=\"2s\">"), "{xml}");
        assert!(xml.contains("<transition name=\"Cross Dissolve\" offset=\"7/2s\" duration=\"1/2s\">"), "{xml}");
        // No partner on an audio track, so the picture's own sound is there too.
        assert_eq!(xml.matches("<audio ref=").count(), 2);
    }

    #[test]
    fn clips_without_a_dissolve_stay_separate_and_hold_one_half_each() {
        let mut project = project();
        project.tracks[0].clips[1].start = 120;
        let xml = export(&project, &Starts::new()).xml;
        assert_eq!(xml.matches("<spine").count(), 1, "only the base: {xml}");
        assert_eq!(xml.matches("<gap").count(), 1, "{xml}");
        assert!(xml.contains("<clip lane=\"1\" offset=\"4s\" name=\"a &amp; b\" start=\"2s\" duration=\"2s\"><video ref=\"a-v-1\" offset=\"0s\" start=\"0s\" duration=\"10s\"/></clip>"), "{xml}");
        assert!(!xml.contains("srcEnable") && !xml.contains(PLACE), "{xml}");
    }

    #[test]
    fn the_first_audio_track_is_on_the_lowest_lane() {
        let mut project = project();
        project.tracks[0].clips.truncate(1);
        let mut music = project.assets[0].clone();
        music.id = "m".into();
        music.kind = AssetKind::Audio;
        project.assets.push(music);
        let mut song = clip("song", 0, 0, 30);
        song.asset_id = "m".into();
        let audio = project.tracks.iter_mut().find(|track| track.kind == TrackKind::Audio).unwrap();
        audio.clips = vec![song];
        let xml = export(&project, &Starts::new()).xml;
        assert!(xml.find("<clip lane=\"-2\"").unwrap() < xml.find("<clip lane=\"-1\"").unwrap(), "{xml}");
        assert!(xml.contains("<clip lane=\"-1\" offset=\"0s\"") && xml.contains("<clip lane=\"-2\" offset=\"1s\""), "{xml}");
    }

    #[test]
    fn speed_volume_and_what_is_left_out_are_written() {
        let mut project = project();
        let clip = &mut project.tracks[0].clips[0];
        clip.speed = 2.0;
        clip.volume = 0.5;
        clip.lut_path = Some("/l.cube".into());
        let exported = export(&project, &Starts::new());
        assert!(exported.xml.contains("<timept time=\"5s\" value=\"10s\""), "{}", exported.xml);
        assert!(exported.xml.contains("<adjust-volume amount=\"-6.02dB\"/>"));
        assert_eq!(exported.left_out, ["LUTs"]);
    }
}
