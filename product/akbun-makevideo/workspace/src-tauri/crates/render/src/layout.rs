//! Where every clip lands in the output frame.
//!
//! This is the one place that answers "what is on screen at frame N, and
//! where". Before it existed the answer was given twice — as CSS object-fit in
//! the preview and as scale plus pad in the ffmpeg filter graph — and two
//! implementations of the same arithmetic drift. Both the compositor and the
//! decoder command now read their geometry from here.
//!
//! Everything is in output pixels and integers, and every time is a frame
//! index on the project rate. Floats would let the two callers round
//! differently, which is exactly the divergence this removes.

use crate::{
    Asset, AssetKind, BlendMode, Clip, Crop, KeyframeTrack, Project, Rate, RationalTime, Stroke,
    Track, TrackKind, VisualContent,
};

/// Whether a clip's picture is mirrored, left to right and top to bottom.
///
/// It is carried out by ffmpeg where the frame is decoded, not by the
/// compositor: a mirrored frame is just a frame, so neither backend, the
/// preview or the render needs to know it happened.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Flip {
    pub horizontal: bool,
    pub vertical: bool,
}

impl Flip {
    pub fn of(clip: &Clip) -> Flip {
        Flip {
            horizontal: clip.picture.flip_h,
            vertical: clip.picture.flip_v,
        }
    }

    /// The ffmpeg filters for it, each followed by a comma so the result can
    /// be put in front of the next filter in a chain. Empty when nothing is
    /// mirrored.
    pub fn filter(self) -> String {
        let mut filter = String::new();
        if self.horizontal {
            filter.push_str("hflip,");
        }
        if self.vertical {
            filter.push_str("vflip,");
        }
        filter
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

/// Everything about one clip that does not change while it is on screen. The
/// render reads this once per clip to start a decoder; the preview reads it
/// every frame through `layers_at`. One list, so the two cannot disagree.
#[derive(Debug, Clone, PartialEq)]
pub struct Placement {
    pub clip_id: String,
    pub asset_id: String,
    pub path: String,
    pub kind: AssetKind,
    /// Where the clip sits on the timeline, and how long it lasts, in frames.
    pub start_frame: i64,
    pub duration_frames: i64,
    /// Where it starts inside the source, in frames of the project rate.
    pub in_frame: i64,
    pub dst: Rect,
    pub opacity: f32,
    pub speed: f32,
    pub blend_mode: BlendMode,
    pub crop: Crop,
    pub flip: Flip,
    pub overlay_style: Option<OverlayStyle>,
    pub fade_in: i64,
    pub fade_out: i64,
    pub head_pad_frames: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct OverlayStyle {
    pub corner_radius: f32,
    pub border: Option<Stroke>,
}

impl Placement {
    pub fn end_frame(&self) -> i64 {
        self.start_frame + self.duration_frames
    }

    pub fn covers(&self, frame: i64) -> bool {
        frame >= self.start_frame && frame < self.end_frame()
    }

    /// Where to seek the source, as a time rather than a frame index, because
    /// that is what ffmpeg's `-ss` takes.
    pub fn in_time(&self, rate: Rate) -> RationalTime {
        RationalTime::new(self.in_frame, rate)
    }

    pub fn duration(&self, rate: Rate) -> RationalTime {
        RationalTime::new(self.duration_frames, rate)
    }

    pub fn opacity_at(&self, frame: i64) -> f32 {
        let offset = frame.saturating_sub(self.start_frame);
        let mut opacity = self.opacity;
        if self.fade_in > 0 {
            opacity *= ((offset + 1) as f32 / self.fade_in as f32).clamp(0.0, 1.0);
        }
        let remaining = self.end_frame().saturating_sub(frame);
        if self.fade_out > 0 {
            opacity *= (remaining as f32 / self.fade_out as f32).clamp(0.0, 1.0);
        }
        opacity.clamp(0.0, 1.0)
    }

    pub fn source_frame_at(&self, frame: i64) -> i64 {
        let offset = frame.saturating_sub(self.start_frame);
        if offset < self.head_pad_frames {
            return self.in_frame;
        }
        self.in_frame + ((offset - self.head_pad_frames) as f64 * self.speed as f64).floor() as i64
    }
}

/// Everything about one clip's sound that does not change while it plays.
///
/// The audio counterpart of `Placement`, and it exists for the same reason: the
/// render mixes with `amix` and playback mixes in Rust, and the two have to
/// agree on which clips are audible and where they sit. Times are frames of the
/// project rate here; the sample offsets both sides use come from
/// `RationalTime::to_samples`, so neither of them does the arithmetic twice.
#[derive(Debug, Clone, PartialEq)]
pub struct AudioPlacement {
    pub clip_id: String,
    pub asset_id: String,
    pub path: String,
    pub kind: AssetKind,
    pub start_frame: i64,
    pub duration_frames: i64,
    /// Where it starts inside the source, in frames of the project rate.
    pub in_frame: i64,
    pub volume: f32,
    pub volume_keyframes: KeyframeTrack,
    pub fade_in: i64,
    pub fade_out: i64,
    pub speed: f32,
    pub preserve_pitch: bool,
    pub denoise: f32,
    /// The clip's loudness multiplier, applied after the fader and the fades.
    pub gain: f32,
}

impl AudioPlacement {
    pub fn end_frame(&self) -> i64 {
        self.start_frame + self.duration_frames
    }

    pub fn covers(&self, frame: i64) -> bool {
        frame >= self.start_frame && frame < self.end_frame()
    }

    pub fn in_time(&self, rate: Rate) -> RationalTime {
        RationalTime::new(self.in_frame, rate)
    }

    pub fn duration(&self, rate: Rate) -> RationalTime {
        RationalTime::new(self.duration_frames, rate)
    }

    pub fn volume_at(&self, frame: i64) -> f32 {
        let mut volume = self
            .volume_keyframes
            .value_at(frame, self.volume)
            .clamp(0.0, 1.0);
        let offset = frame.saturating_sub(self.start_frame);
        if self.fade_in > 0 {
            volume *= (offset as f32 / self.fade_in as f32).clamp(0.0, 1.0);
        }
        let remaining = self.end_frame().saturating_sub(frame + 1);
        if self.fade_out > 0 {
            volume *= (remaining as f32 / self.fade_out as f32).clamp(0.0, 1.0);
        }
        volume
    }
}

/// Whether this asset on this track puts sound into the output.
///
/// Written once because it is a rule with three parts and two callers. A hidden
/// track is out whatever kind it is — hiding a video track to see what is under
/// it silences it too. A muted track is out whichever kind it is, which for a
/// video track means the picture stays and the sound goes. And an asset with no
/// sound track contributes nothing to mix in the first place; a still never
/// does.
pub fn carries_sound(asset: &Asset, track: &Track) -> bool {
    if track.hidden || track.muted {
        return false;
    }
    match asset.kind {
        AssetKind::Audio => true,
        AssetKind::Video => asset.has_audio,
        AssetKind::Image => false,
    }
}

/// A linked video/audio pair has one source stream but two timeline clips.
/// The audio-track clip is the mix source; keeping the video-track clip in the
/// mix too would make the same samples play twice.
pub fn linked_audio_track_has_group(project: &Project, clip: &Clip) -> bool {
    let Some(group) = clip.link_group.as_deref() else {
        return false;
    };
    project.tracks.iter().any(|track| {
        track.kind == TrackKind::Audio
            && track
                .clips
                .iter()
                .any(|candidate| candidate.link_group.as_deref() == Some(group))
    })
}

pub fn clip_carries_sound(project: &Project, asset: &Asset, track: &Track, clip: &Clip) -> bool {
    carries_sound(asset, track)
        && !(track.kind == TrackKind::Video && linked_audio_track_has_group(project, clip))
}

/// Every clip that is audible, video tracks first and then audio tracks, each
/// in track order. The order does not change a sum, but keeping it the same as
/// the render's input order means a report from either side lists the clips the
/// same way.
pub fn audio_placements(project: &Project) -> Vec<AudioPlacement> {
    let mut placements = Vec::new();
    for kind in [TrackKind::Video, TrackKind::Audio] {
        for track in project.tracks.iter().filter(|track| track.kind == kind) {
            let mut clips: Vec<_> = track
                .clips
                .iter()
                .filter(|clip| clip.duration_frames() > 0)
                .collect();
            clips.sort_by_key(|clip| clip.start);
            for clip in clips {
                let Some(asset) = project.asset(&clip.asset_id) else {
                    continue;
                };
                if !clip_carries_sound(project, asset, track, clip) {
                    continue;
                }
                placements.push(AudioPlacement {
                    clip_id: clip.id.clone(),
                    asset_id: asset.id.clone(),
                    path: asset.path.clone(),
                    kind: asset.kind,
                    start_frame: clip.start,
                    duration_frames: clip.duration_frames(),
                    in_frame: clip.in_point,
                    volume: clip.volume.max(0.0),
                    volume_keyframes: clip.volume_keyframes.clone(),
                    fade_in: clip.fade_in,
                    fade_out: clip.fade_out,
                    speed: clip.speed,
                    preserve_pitch: clip.preserve_pitch,
                    denoise: clip.denoise,
                    gain: clip.gain,
                });
            }
        }
    }
    for track in project
        .tracks
        .iter()
        .filter(|track| track.kind == TrackKind::Video && track.contributes())
    {
        for item in &track.visual_items {
            let VisualContent::VideoOverlay {
                asset_id,
                in_point,
                audio_enabled: true,
                ..
            } = &item.content
            else {
                continue;
            };
            let Some(asset) = project.asset(asset_id) else {
                continue;
            };
            if !asset.has_audio || item.duration <= 0 {
                continue;
            }
            placements.push(AudioPlacement {
                clip_id: item.id.clone(),
                asset_id: asset.id.clone(),
                path: asset.path.clone(),
                kind: asset.kind,
                start_frame: item.start,
                duration_frames: item.duration,
                in_frame: *in_point,
                volume: 1.0,
                volume_keyframes: KeyframeTrack::default(),
                fade_in: 0,
                fade_out: 0,
                speed: 1.0,
                preserve_pitch: true,
                denoise: 0.0,
                gain: 1.0,
            });
        }
    }
    placements
}

/// One thing to draw for one frame, bottom layer first.
#[derive(Debug, Clone, PartialEq)]
pub struct Layer {
    pub clip_id: String,
    pub asset_id: String,
    pub path: String,
    pub kind: AssetKind,
    /// Which frame of the source this instant is.
    pub source_frame: i64,
    pub dst: Rect,
    pub opacity: f32,
    pub blend_mode: BlendMode,
    pub crop: Crop,
    pub flip: Flip,
    pub overlay_style: Option<OverlayStyle>,
}

impl Layer {
    pub fn source_time(&self, rate: Rate) -> RationalTime {
        RationalTime::new(self.source_frame, rate)
    }
}

/// Scalers want even dimensions, and so does h264.
fn even(value: f64) -> u32 {
    let rounded = value.round().max(2.0) as u32;
    rounded - (rounded % 2)
}

/// Fit a source into the frame without cropping it, centred. This is the whole
/// of "object-fit: contain" and of "scale=force_original_aspect_ratio=decrease
/// then pad", written once.
///
/// A source of unknown size — an asset imported with no ffprobe to measure it —
/// fills the frame, because guessing an aspect ratio would be worse than
/// showing everything.
pub fn fit_rect(source_width: u32, source_height: u32, out_width: u32, out_height: u32) -> Rect {
    if source_width == 0 || source_height == 0 {
        return Rect {
            x: 0,
            y: 0,
            w: even(out_width as f64),
            h: even(out_height as f64),
        };
    }
    let scale =
        (out_width as f64 / source_width as f64).min(out_height as f64 / source_height as f64);
    let w = even(source_width as f64 * scale).min(even(out_width as f64));
    let h = even(source_height as f64 * scale).min(even(out_height as f64));
    Rect {
        x: (out_width as i32 - w as i32) / 2,
        y: (out_height as i32 - h as i32) / 2,
        w,
        h,
    }
}

/// Whether the incoming picture, getting more solid on top, is the whole mix.
///
/// It is when it hides everything under it once solid. Fading the outgoing clip
/// as well would then let the black behind both show through, and the middle of
/// the dissolve would dip to three quarters of the light. A picture of another
/// shape or one that stays see-through does need the outgoing clip to fade.
fn dissolves_by_covering(project: &Project, track: &Track, from: &Clip, entry: &crate::Transition) -> bool {
    let shape = |clip: &Clip| project.asset(&clip.asset_id).map(|asset| (asset.width, asset.height));
    track.clip(&entry.to_clip_id).is_some_and(|to| {
        to.opacity >= 1.0 && to.blend_mode == BlendMode::Normal && shape(to) == shape(from)
    })
}

/// Every clip that can draw, in paint order: video tracks in array order, so
/// track 1 is underneath, which is the order the timeline shows and the render
/// composites.
pub fn placements(project: &Project, out_width: u32, out_height: u32) -> Vec<Placement> {
    let mut placements = Vec::new();
    for track in project
        .tracks
        .iter()
        .filter(|track| track.kind == TrackKind::Video && track.contributes())
    {
        let mut clips: Vec<_> = track
            .clips
            .iter()
            .filter(|clip| clip.duration_frames() > 0)
            .collect();
        clips.sort_by_key(|clip| clip.start);
        for clip in clips {
            let Some(asset) = project.asset(&clip.asset_id) else {
                continue;
            };
            if !matches!(asset.kind, AssetKind::Video | AssetKind::Image) {
                continue;
            }
            let fade_in = project
                .transitions
                .iter()
                .find(|entry| entry.from_clip_id.is_empty() && entry.to_clip_id == clip.id)
                .map(|entry| entry.duration)
                .unwrap_or(0);
            let fade_out = project
                .transitions
                .iter()
                .find(|transition| transition.from_clip_id == clip.id)
                .filter(|transition| !dissolves_by_covering(project, track, clip, transition))
                .map(|transition| transition.duration)
                .unwrap_or(0);
            placements.push(Placement {
                clip_id: clip.id.clone(),
                asset_id: asset.id.clone(),
                path: asset.path.clone(),
                kind: asset.kind,
                start_frame: clip.start,
                duration_frames: clip.duration_frames(),
                in_frame: clip.in_point,
                dst: fit_rect(asset.width, asset.height, out_width, out_height),
                opacity: clip.opacity.clamp(0.0, 1.0),
                speed: clip.speed,
                blend_mode: clip.blend_mode,
                crop: Crop::default(),
                flip: Flip::of(clip),
                overlay_style: None,
                fade_in,
                fade_out,
                head_pad_frames: 0,
            });
        }
        for transition in project
            .transitions
            .iter()
            .filter(|entry| entry.track_id == track.id && !entry.from_clip_id.is_empty())
        {
            let Some(incoming) = track.clip(&transition.to_clip_id) else {
                continue;
            };
            let Some(asset) = project.asset(&incoming.asset_id) else {
                continue;
            };
            let source_span = (transition.duration as f64 * incoming.speed as f64).ceil() as i64;
            let missing_source = (source_span - incoming.in_point).max(0);
            let head_pad_frames =
                (missing_source as f64 / incoming.speed.max(0.0001) as f64).ceil() as i64;
            placements.push(Placement {
                clip_id: format!("transition:{}", transition.id),
                asset_id: asset.id.clone(),
                path: asset.path.clone(),
                kind: asset.kind,
                start_frame: incoming.start - transition.duration,
                duration_frames: transition.duration,
                in_frame: incoming.in_point.saturating_sub(source_span).max(0),
                dst: fit_rect(asset.width, asset.height, out_width, out_height),
                opacity: incoming.opacity.clamp(0.0, 1.0),
                speed: incoming.speed,
                blend_mode: incoming.blend_mode,
                crop: Crop::default(),
                flip: Flip::of(incoming),
                overlay_style: None,
                fade_in: transition.duration,
                fade_out: 0,
                head_pad_frames,
            });
        }
        let scale_x = out_width as f32 / project.settings.width.max(1) as f32;
        let scale_y = out_height as f32 / project.settings.height.max(1) as f32;
        let mut items: Vec<_> = track
            .visual_items
            .iter()
            .filter(|item| {
                matches!(
                    item.content,
                    VisualContent::VideoOverlay { .. } | VisualContent::Image { .. }
                )
            })
            .collect();
        items.sort_by_key(|item| item.z_index);
        for item in items {
            let none = None;
            let (asset_id, in_point, crop, corner_radius, border) = match &item.content {
                VisualContent::VideoOverlay {
                    asset_id,
                    in_point,
                    crop,
                    corner_radius,
                    border,
                    ..
                } => (asset_id, *in_point, *crop, *corner_radius, border),
                VisualContent::Image { asset_id } => (asset_id, 0, Crop::default(), 0.0, &none),
                _ => continue,
            };
            let Some(asset) = project.asset(asset_id) else {
                continue;
            };
            let transform = item.transform_at(item.start);
            let width = even((transform.width * scale_x) as f64).max(2);
            let height = even((transform.height * scale_y) as f64).max(2);
            placements.push(Placement {
                clip_id: item.id.clone(),
                asset_id: asset.id.clone(),
                path: asset.path.clone(),
                kind: asset.kind,
                start_frame: item.start,
                duration_frames: item.duration,
                in_frame: in_point,
                dst: Rect {
                    x: (transform.x * scale_x).round() as i32,
                    y: (transform.y * scale_y).round() as i32,
                    w: width,
                    h: height,
                },
                opacity: transform.opacity.clamp(0.0, 1.0),
                speed: 1.0,
                blend_mode: item.blend_mode,
                crop,
                flip: Flip::default(),
                overlay_style: Some(OverlayStyle {
                    corner_radius: corner_radius * scale_x.min(scale_y),
                    border: border.clone().map(|mut stroke| {
                        stroke.width *= scale_x.min(scale_y);
                        stroke
                    }),
                }),
                fade_in: 0,
                fade_out: 0,
                head_pad_frames: 0,
            });
        }
    }
    placements
}

/// What to draw on `frame`, bottom layer first. Derived from `placements` so
/// the frame the preview shows and the frames the render encodes are chosen by
/// one piece of code rather than two that agree by accident.
pub fn layers_at(project: &Project, frame: i64, out_width: u32, out_height: u32) -> Vec<Layer> {
    placements(project, out_width, out_height)
        .into_iter()
        .filter(|placement| placement.covers(frame))
        .map(|placement| {
            let source_frame = placement.source_frame_at(frame);
            let opacity = placement.opacity_at(frame);
            Layer {
                source_frame,
                clip_id: placement.clip_id,
                asset_id: placement.asset_id,
                path: placement.path,
                kind: placement.kind,
                dst: placement.dst,
                opacity,
                blend_mode: placement.blend_mode,
                crop: placement.crop,
                flip: placement.flip,
                overlay_style: placement.overlay_style,
            }
        })
        .collect()
}

/// How many frames the whole render is, so the frame loop and the progress bar
/// agree on where the end is.
///
/// It used to be a length in milliseconds multiplied by a rate and rounded up,
/// which is where a render could end up a frame short of its own last clip.
/// The project already counts frames, so there is nothing left to work out.
pub fn frame_count(project: &Project) -> i64 {
    project.duration_frames()
}

/// The instant frame `index` samples. Frames are sampled at their start, which
/// is what ffmpeg's own fps filter does, so a clip starting exactly on a frame
/// boundary appears on that frame and not the one after.
///
/// This is the function that used to be `index * 1000 / fps` in whole
/// milliseconds — 66 for the second frame of 30 fps where the truth is 66.67,
/// and an error that grew with the index. A frame index simply is a time now,
/// so there is nothing to divide.
pub fn frame_time(index: i64, rate: Rate) -> RationalTime {
    RationalTime::new(index, rate)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Asset, Clip, ProjectSettings, Track, Transition, TransitionKind};

    fn asset(id: &str, kind: AssetKind, width: u32, height: u32) -> Asset {
        Asset {
            id: id.into(),
            path: format!("/m/{id}.mp4"),
            name: id.into(),
            kind,
            duration_ms: 10_000,
            width,
            height,
            has_audio: false,
        }
    }

    fn clip(id: &str, asset_id: &str, start: i64, in_point: i64, out_point: i64) -> Clip {
        Clip {
            id: id.into(),
            asset_id: asset_id.into(),
            link_group: None,
            lut_path: None,
            start,
            in_point,
            out_point,
            volume: 1.0,
            opacity: 1.0,
            speed: 1.0,
            preserve_pitch: true,
            denoise: 0.0,
            gain: 1.0,
            picture: Default::default(),
            fade_in: 0,
            fade_out: 0,
            volume_keyframes: Default::default(),
            blend_mode: Default::default(),
        }
    }

    fn project(tracks: Vec<Track>, assets: Vec<Asset>) -> Project {
        Project {
            bins: Default::default(),
            timeline_name: Default::default(),
            timelines: Default::default(),
            version: crate::FORMAT_VERSION,
            settings: ProjectSettings {
                width: 1920,
                height: 1080,
                rate: Rate::fps(30),
            },
            assets,
            tracks,
            transitions: Vec::new(),
            markers: Vec::new(),
        }
    }

    fn video_track(id: &str, clips: Vec<Clip>) -> Track {
        Track {
            id: id.into(),
            kind: TrackKind::Video,
            name: id.into(),
            clips,
            visual_items: Vec::new(),
            subtitle_style: None,
            muted: false,
            hidden: false,
            locked: false,
        }
    }

    #[test]
    fn linked_video_and_audio_mix_once() {
        let mut video = clip("v", "a", 0, 0, 120);
        video.link_group = Some("g1".into());
        let mut audio = clip("a", "a", 0, 0, 120);
        audio.link_group = Some("g1".into());
        let mut source = asset("a", AssetKind::Video, 1920, 1080);
        source.has_audio = true;
        let project = project(
            vec![
                video_track("V1", vec![video]),
                audio_track("A1", vec![audio]),
            ],
            vec![source],
        );

        let placements = audio_placements(&project);
        assert_eq!(placements.len(), 1);
        assert_eq!(placements[0].clip_id, "a");
    }

    #[test]
    fn a_matching_aspect_fills_the_frame() {
        assert_eq!(
            fit_rect(1280, 720, 1920, 1080),
            Rect {
                x: 0,
                y: 0,
                w: 1920,
                h: 1080
            }
        );
    }

    #[test]
    fn a_fade_is_one_clip_getting_lighter_or_darker() {
        let mut project = project(
            vec![video_track("V1", vec![clip("c1", "a1", 30, 0, 60)])],
            vec![asset("a1", AssetKind::Video, 1920, 1080)],
        );
        for (id, from, to) in [("in", "", "c1"), ("out", "c1", "")] {
            project.transitions.push(Transition {
                id: id.into(),
                track_id: "V1".into(),
                from_clip_id: from.into(),
                to_clip_id: to.into(),
                duration: 10,
                kind: TransitionKind::Dissolve,
            });
        }
        let placements = placements(&project, 1920, 1080);
        assert_eq!(placements.len(), 1);
        assert_eq!((placements[0].fade_in, placements[0].fade_out), (10, 10));
    }

    #[test]
    fn a_dissolve_decodes_both_clips_only_before_the_boundary() {
        let mut incoming = clip("c2", "a2", 60, 30, 90);
        incoming.opacity = 0.8;
        let mut project = project(
            vec![video_track(
                "V1",
                vec![clip("c1", "a1", 0, 0, 60), incoming],
            )],
            vec![
                asset("a1", AssetKind::Video, 1920, 1080),
                asset("a2", AssetKind::Video, 1920, 1080),
            ],
        );
        project.transitions.push(Transition {
            id: "x1".into(),
            track_id: "V1".into(),
            from_clip_id: "c1".into(),
            to_clip_id: "c2".into(),
            duration: 15,
            kind: TransitionKind::Dissolve,
        });

        assert_eq!(layers_at(&project, 44, 1920, 1080).len(), 1);
        let start = layers_at(&project, 45, 1920, 1080);
        assert_eq!(start.len(), 2);
        assert_eq!(start[1].source_frame, 15);
        assert!(start[0].opacity > start[1].opacity);
        let end = layers_at(&project, 59, 1920, 1080);
        assert_eq!(end.len(), 2);
        assert_eq!(end[1].source_frame, 29);
        assert!(end[0].opacity < end[1].opacity);
        let after = layers_at(&project, 60, 1920, 1080);
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].clip_id, "c2");
        assert!((after[0].opacity - 0.8).abs() < f32::EPSILON);
    }

    #[test]
    fn a_dissolve_between_equal_pictures_keeps_its_light() {
        let mut project = project(
            vec![video_track(
                "V1",
                vec![clip("c1", "a1", 0, 0, 60), clip("c2", "a1", 60, 60, 120)],
            )],
            vec![asset("a1", AssetKind::Video, 1920, 1080)],
        );
        project.transitions.push(Transition {
            id: "x1".into(),
            track_id: "V1".into(),
            from_clip_id: "c1".into(),
            to_clip_id: "c2".into(),
            duration: 20,
            kind: TransitionKind::Dissolve,
        });
        let middle = layers_at(&project, 49, 1920, 1080);
        assert_eq!((middle[0].opacity, middle[1].opacity), (1.0, 0.5));
    }

    #[test]
    fn a_dissolve_without_source_handles_holds_the_first_incoming_frame() {
        let mut project = project(
            vec![video_track(
                "V1",
                vec![clip("c1", "a1", 0, 0, 60), clip("c2", "a2", 60, 0, 60)],
            )],
            vec![
                asset("a1", AssetKind::Video, 1920, 1080),
                asset("a2", AssetKind::Video, 1920, 1080),
            ],
        );
        project.transitions.push(Transition {
            id: "x1".into(),
            track_id: "V1".into(),
            from_clip_id: "c1".into(),
            to_clip_id: "c2".into(),
            duration: 15,
            kind: TransitionKind::Dissolve,
        });

        assert_eq!(layers_at(&project, 45, 1920, 1080)[1].source_frame, 0);
        assert_eq!(layers_at(&project, 59, 1920, 1080)[1].source_frame, 0);
    }

    #[test]
    fn a_four_by_three_source_is_pillarboxed_and_centred() {
        // This is the case the render was checked against pixel by pixel: the
        // middle is the clip and the bars either side show the track below.
        let rect = fit_rect(640, 480, 1920, 1080);
        assert_eq!(
            rect,
            Rect {
                x: 240,
                y: 0,
                w: 1440,
                h: 1080
            }
        );
        assert_eq!(rect.x as u32 * 2 + rect.w, 1920, "the bars are equal");
    }

    #[test]
    fn a_vertical_source_in_a_landscape_frame_is_letterboxed_sideways() {
        let rect = fit_rect(1080, 1920, 1920, 1080);
        assert_eq!(
            rect,
            Rect {
                x: 656,
                y: 0,
                w: 608,
                h: 1080
            }
        );
    }

    #[test]
    fn a_source_never_grows_past_the_frame() {
        let rect = fit_rect(3840, 2160, 1920, 1080);
        assert_eq!(
            rect,
            Rect {
                x: 0,
                y: 0,
                w: 1920,
                h: 1080
            }
        );
    }

    #[test]
    fn every_fitted_size_is_even() {
        for (sw, sh) in [(1999u32, 1001u32), (33, 17), (101, 99)] {
            let rect = fit_rect(sw, sh, 1920, 1080);
            assert_eq!(rect.w % 2, 0, "{sw}x{sh} gave width {}", rect.w);
            assert_eq!(rect.h % 2, 0, "{sw}x{sh} gave height {}", rect.h);
        }
    }

    #[test]
    fn an_unmeasured_source_fills_the_frame_rather_than_guessing() {
        assert_eq!(
            fit_rect(0, 0, 1920, 1080),
            Rect {
                x: 0,
                y: 0,
                w: 1920,
                h: 1080
            }
        );
    }

    #[test]
    fn layers_come_back_bottom_track_first() {
        let project = project(
            vec![
                video_track("V1", vec![clip("c1", "a1", 0, 0, 120)]),
                video_track("V2", vec![clip("c2", "a2", 0, 0, 120)]),
            ],
            vec![
                asset("a1", AssetKind::Video, 1280, 720),
                asset("a2", AssetKind::Video, 640, 480),
            ],
        );
        let layers = layers_at(&project, 30, 1920, 1080);
        assert_eq!(layers.len(), 2);
        assert_eq!(layers[0].clip_id, "c1", "V1 is drawn first, underneath");
        assert_eq!(layers[1].clip_id, "c2");
        assert_eq!(
            layers[1].dst,
            Rect {
                x: 240,
                y: 0,
                w: 1440,
                h: 1080
            }
        );
    }

    #[test]
    fn a_layer_knows_which_frame_of_its_source_it_is() {
        let project = project(
            vec![video_track("V1", vec![clip("c1", "a1", 60, 45, 180)])],
            vec![asset("a1", AssetKind::Video, 1920, 1080)],
        );
        // Thirty frames into a clip that starts 45 frames into its source.
        assert_eq!(layers_at(&project, 90, 1920, 1080)[0].source_frame, 75);
    }

    #[test]
    fn nothing_is_drawn_outside_a_clip() {
        let project = project(
            vec![video_track("V1", vec![clip("c1", "a1", 30, 0, 60)])],
            vec![asset("a1", AssetKind::Video, 1920, 1080)],
        );
        assert!(layers_at(&project, 29, 1920, 1080).is_empty());
        assert_eq!(
            layers_at(&project, 30, 1920, 1080).len(),
            1,
            "inclusive start"
        );
        assert!(
            layers_at(&project, 90, 1920, 1080).is_empty(),
            "exclusive end"
        );
    }

    #[test]
    fn a_hidden_track_draws_nothing() {
        let mut project = project(
            vec![video_track("V1", vec![clip("c1", "a1", 0, 0, 120)])],
            vec![asset("a1", AssetKind::Video, 1920, 1080)],
        );
        project.tracks[0].hidden = true;
        assert!(layers_at(&project, 30, 1920, 1080).is_empty());
    }

    #[test]
    fn a_muted_video_track_still_draws() {
        let mut project = project(
            vec![video_track("V1", vec![clip("c1", "a1", 0, 0, 120)])],
            vec![asset("a1", AssetKind::Video, 1920, 1080)],
        );
        project.tracks[0].muted = true;
        assert_eq!(layers_at(&project, 30, 1920, 1080).len(), 1);
    }

    #[test]
    fn an_audio_asset_on_a_video_track_is_not_a_layer() {
        let project = project(
            vec![video_track("V1", vec![clip("c1", "a1", 0, 0, 120)])],
            vec![asset("a1", AssetKind::Audio, 0, 0)],
        );
        assert!(layers_at(&project, 30, 1920, 1080).is_empty());
    }

    fn audio_track(id: &str, clips: Vec<Clip>) -> Track {
        Track {
            id: id.into(),
            kind: TrackKind::Audio,
            name: id.into(),
            clips,
            visual_items: Vec::new(),
            subtitle_style: None,
            muted: false,
            hidden: false,
            locked: false,
        }
    }

    fn sounding(id: &str, kind: AssetKind) -> Asset {
        Asset {
            has_audio: true,
            ..asset(id, kind, 1920, 1080)
        }
    }

    fn audible(project: &Project) -> Vec<String> {
        audio_placements(project)
            .into_iter()
            .map(|placement| placement.clip_id)
            .collect()
    }

    #[test]
    fn a_video_clip_with_sound_is_audible_and_a_silent_one_is_not() {
        let mut project = project(
            vec![video_track("V1", vec![clip("c1", "a1", 0, 0, 120)])],
            vec![sounding("a1", AssetKind::Video)],
        );
        assert_eq!(audible(&project), vec!["c1"]);
        project.assets[0].has_audio = false;
        assert!(audible(&project).is_empty());
    }

    #[test]
    fn a_still_is_never_audible_however_it_is_labelled() {
        let project = project(
            vec![video_track("V1", vec![clip("c1", "a1", 0, 0, 120)])],
            vec![sounding("a1", AssetKind::Image)],
        );
        assert!(audible(&project).is_empty());
    }

    #[test]
    fn muting_takes_the_sound_from_either_kind_of_track() {
        // The asymmetry worth pinning: a muted video track keeps its picture
        // and loses its sound, which is the pair of assertions here and next
        // door in `a_muted_video_track_still_draws`.
        let mut on_video = project(
            vec![video_track("V1", vec![clip("c1", "a1", 0, 0, 120)])],
            vec![sounding("a1", AssetKind::Video)],
        );
        on_video.tracks[0].muted = true;
        assert!(audible(&on_video).is_empty());
        assert_eq!(layers_at(&on_video, 30, 1920, 1080).len(), 1);

        let mut on_audio = project(
            vec![audio_track("A1", vec![clip("c1", "a1", 0, 0, 120)])],
            vec![sounding("a1", AssetKind::Audio)],
        );
        assert_eq!(audible(&on_audio), vec!["c1"]);
        on_audio.tracks[0].muted = true;
        assert!(audible(&on_audio).is_empty());
    }

    #[test]
    fn hiding_a_track_silences_it_too() {
        // Hiding a track to see what is under it takes its sound with it, which
        // is the point: what is left is what the render would produce.
        let mut project = project(
            vec![video_track("V1", vec![clip("c1", "a1", 0, 0, 120)])],
            vec![sounding("a1", AssetKind::Video)],
        );
        project.tracks[0].hidden = true;
        assert!(audible(&project).is_empty());
    }

    #[test]
    fn audible_clips_come_back_video_tracks_first_then_audio_tracks() {
        // Not because a sum has an order, but because the render feeds its
        // inputs to ffmpeg in this order and a report from either side should
        // list the same clips the same way.
        let project = project(
            vec![
                audio_track("A1", vec![clip("c3", "a2", 0, 0, 120)]),
                video_track("V1", vec![clip("c1", "a1", 60, 0, 120)]),
                video_track("V2", vec![clip("c2", "a1", 0, 0, 120)]),
            ],
            vec![
                sounding("a1", AssetKind::Video),
                sounding("a2", AssetKind::Audio),
            ],
        );
        assert_eq!(audible(&project), vec!["c1", "c2", "c3"]);
    }

    #[test]
    fn an_audible_clip_carries_its_own_volume_and_span() {
        let mut project = project(
            vec![video_track("V1", vec![clip("c1", "a1", 60, 45, 180)])],
            vec![sounding("a1", AssetKind::Video)],
        );
        project.tracks[0].clips[0].volume = 0.25;
        let placement = &audio_placements(&project)[0];
        assert_eq!(placement.start_frame, 60);
        assert_eq!(placement.duration_frames, 135);
        assert_eq!(placement.end_frame(), 195);
        assert_eq!(placement.in_frame, 45);
        assert_eq!(placement.volume, 0.25);
        assert!(placement.covers(60) && placement.covers(194));
        assert!(!placement.covers(59) && !placement.covers(195));

        // A negative volume is a file that has been edited by hand rather than
        // an instruction to invert the phase.
        project.tracks[0].clips[0].volume = -2.0;
        assert_eq!(audio_placements(&project)[0].volume, 0.0);
    }

    #[test]
    fn a_clip_pointing_at_an_asset_that_is_gone_is_simply_not_there() {
        let project = project(
            vec![video_track("V1", vec![clip("c1", "missing", 0, 0, 120)])],
            vec![sounding("a1", AssetKind::Video)],
        );
        assert!(audible(&project).is_empty());
    }

    #[test]
    fn the_render_is_exactly_as_long_as_the_timeline() {
        let mut project = project(
            vec![video_track("V1", vec![clip("c1", "a1", 0, 0, 30)])],
            vec![asset("a1", AssetKind::Video, 1920, 1080)],
        );
        assert_eq!(frame_count(&project), 30);
        project.tracks[0].clips[0].out_point = 31;
        assert_eq!(frame_count(&project), 31, "no partial frame to round up");
        project.tracks[0].clips.clear();
        assert_eq!(frame_count(&project), 0);
    }

    #[test]
    fn a_frame_index_is_its_own_time_at_every_rate() {
        // The old version of this divided by the frame rate in milliseconds and
        // gave 33 for frame 1 of 30 fps, then 66 for frame 2 where the truth is
        // 66.67. Ten seconds of 29.97 is where it showed.
        assert_eq!(frame_time(0, Rate::fps(30)).to_seconds(), 0.0);
        assert_eq!(frame_time(30, Rate::fps(30)).seconds_text(6), "1.000000");
        assert_eq!(frame_time(1, Rate::fps(30)).seconds_text(6), "0.033333");
        assert_eq!(frame_time(300, Rate::ntsc(30)).seconds_text(6), "10.010000");
    }

    #[test]
    fn a_still_visual_item_is_placed_like_a_video_overlay() {
        let mut track = video_track("v", Vec::new());
        track.visual_items.push(crate::VisualItem {
            id: "panel".into(),
            start: 30,
            duration: 90,
            transform: crate::VisualTransform {
                x: 0.0,
                y: 0.0,
                width: 1920.0,
                height: 1080.0,
                rotation: 0.0,
                opacity: 1.0,
            },
            animation: Default::default(),
            blend_mode: Default::default(),
            z_index: 0,
            content: VisualContent::Image {
                asset_id: "png".into(),
            },
        });
        let p = project(
            vec![track],
            vec![asset("png", AssetKind::Image, 1920, 1080)],
        );

        let placed = placements(&p, 1920, 1080);

        assert_eq!(placed.len(), 1);
        assert_eq!(placed[0].kind, AssetKind::Image);
        assert_eq!((placed[0].start_frame, placed[0].duration_frames), (30, 90));
        assert_eq!((placed[0].dst.w, placed[0].dst.h), (1920, 1080));
        assert_eq!(layers_at(&p, 60, 1920, 1080).len(), 1);
        assert!(layers_at(&p, 120, 1920, 1080).is_empty());
    }
}
