//! The composited render, end to end, against a real ffmpeg.
//!
//! The unit tests in the crate prove the shader draws what it is told to. This
//! proves the whole route: decoders started per clip, frames read in step with
//! the timeline, the composite written to an encoder on a pipe, and a playable
//! file at the other end with the right pixels in it.
//!
//! It needs ffmpeg. A graphics device is optional — `Compositor::new()` falls
//! back to the software backend — so this runs the whole pipeline either way,
//! and the verify job installs a software Vulkan device so the GPU half is
//! exercised too. A render path nobody has run is the thing this crate exists
//! to avoid.

use makevideo_compositor::{pipeline, Compositor};
use makevideo_render::{
    ffmpeg, Asset, AssetKind, Clip, FrameRange, Project, ProjectSettings, Rate, Track, TrackKind,
    Transition, FORMAT_VERSION,
};
use std::process::Command;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

/// The editing canvas the fixtures use. The rendered file is bigger than this:
/// a preset sets the long edge, so a 16:9 project comes out 1920x1080 whatever
/// the canvas was. Every check below reads the size back rather than assuming.
const CANVAS_W: u32 = 320;
const CANVAS_H: u32 = 180;

fn output_size() -> (u32, u32) {
    ffmpeg::output_size(
        &ProjectSettings {
            width: CANVAS_W,
            height: CANVAS_H,
            rate: Rate::fps(30),
        },
        ffmpeg::Preset::FHD,
    )
}

fn ffmpeg_path() -> String {
    std::env::var("FFMPEG").unwrap_or_else(|_| "ffmpeg".into())
}

fn temp_dir() -> std::path::PathBuf {
    let dir = std::env::temp_dir().join("makevideo-render-test");
    std::fs::create_dir_all(&dir).expect("temp dir");
    dir
}

/// A solid colour clip of a given size, so the composite can be checked by
/// reading one pixel.
fn make_video(
    name: &str,
    colour: &str,
    width: u32,
    height: u32,
    seconds: f32,
    sound: bool,
) -> String {
    let path = temp_dir().join(name);
    if path.exists() {
        return path.to_string_lossy().to_string();
    }
    let mut args: Vec<String> = vec![
        "-hide_banner".into(),
        "-loglevel".into(),
        "error".into(),
        "-y".into(),
        "-f".into(),
        "lavfi".into(),
        "-i".into(),
        format!("color=c={colour}:s={width}x{height}:d={seconds}:r=30"),
    ];
    if sound {
        args.extend([
            "-f".into(),
            "lavfi".into(),
            "-i".into(),
            format!("sine=frequency=440:duration={seconds}"),
            "-c:a".into(),
            "aac".into(),
        ]);
    } else {
        args.push("-an".into());
    }
    args.extend([
        "-c:v".into(),
        "libx264".into(),
        "-pix_fmt".into(),
        "yuv420p".into(),
        "-shortest".into(),
        path.to_string_lossy().to_string(),
    ]);
    let status = Command::new(ffmpeg_path())
        .args(&args)
        .status()
        .expect("ffmpeg is needed for this test");
    assert!(status.success(), "could not build the {name} fixture");
    path.to_string_lossy().to_string()
}

fn asset(id: &str, path: &str, width: u32, height: u32, has_audio: bool) -> Asset {
    Asset {
        id: id.into(),
        path: path.into(),
        name: id.into(),
        kind: AssetKind::Video,
        duration_ms: 4000,
        width,
        height,
        has_audio,
    }
}

/// Times are frames of the project rate, which is 30 throughout this file, so
/// `clip("c1", "wide", 30, 60)` is a clip that starts a second in and runs for
/// two.
fn clip(id: &str, asset_id: &str, start: i64, out_point: i64) -> Clip {
    Clip {
        id: id.into(),
        asset_id: asset_id.into(),
        link_group: None,
        lut_path: None,
        start,
        in_point: 0,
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

fn track(id: &str, kind: TrackKind, clips: Vec<Clip>) -> Track {
    Track {
        id: id.into(),
        kind,
        name: id.into(),
        clips,
        visual_items: Vec::new(),
        subtitle_style: None,
        muted: false,
        hidden: false,
        locked: false,
    }
}

/// Reads one pixel out of a decoded frame at `seconds`.
fn pixel_at(file: &str, seconds: f32, x: u32, y: u32) -> (u8, u8, u8) {
    let (width, height) = output_size();
    let output = Command::new(ffmpeg_path())
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-ss",
            &seconds.to_string(),
            "-i",
            file,
            "-frames:v",
            "1",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-",
        ])
        .output()
        .expect("ffmpeg");
    let expected = (width * height * 3) as usize;
    assert_eq!(
        output.stdout.len(),
        expected,
        "frame at {seconds}s was {} bytes, wanted {expected}",
        output.stdout.len()
    );
    let index = ((y * width + x) * 3) as usize;
    (
        output.stdout[index],
        output.stdout[index + 1],
        output.stdout[index + 2],
    )
}

fn near(got: (u8, u8, u8), want: (u8, u8, u8)) -> bool {
    let diff = |a: u8, b: u8| (a as i32 - b as i32).abs();
    diff(got.0, want.0) <= 48 && diff(got.1, want.1) <= 48 && diff(got.2, want.2) <= 48
}

fn render(project: &Project, output: &str) -> Result<(), String> {
    render_section(project, output, None)
}

fn render_section(
    project: &Project,
    output: &str,
    section: Option<FrameRange>,
) -> Result<(), String> {
    let compositor = Compositor::new();
    let slot = Arc::new(Mutex::new(None));
    let cancelled = Arc::new(AtomicBool::new(false));
    let mut seen: Vec<u64> = Vec::new();
    let result = pipeline::run(
        &compositor,
        pipeline::Options {
            ffmpeg: &ffmpeg_path(),
            project,
            output,
            preset: ffmpeg::Preset::FHD,
            accel: None,
            section,
        },
        &slot,
        &cancelled,
        |position, _total| seen.push(position),
    );
    if result.is_ok() {
        assert!(!seen.is_empty(), "a render should report progress");
        assert!(
            seen.windows(2).all(|pair| pair[1] >= pair[0]),
            "progress went backwards: {seen:?}"
        );
    }
    result
}

/// A 16:9 clip under a 4:3 one. The middle must be the upper clip and the
/// sides must show the one underneath through its transparent letterbox — the
/// same thing the ffmpeg filter graph was checked for, now proved for the
/// route that draws it on the GPU instead.
#[test]
fn two_tracks_composite_the_way_the_timeline_says() {
    let wide = make_video("wide-red.mp4", "red", 320, 180, 4.0, true);
    let narrow = make_video("narrow-green.mp4", "green", 160, 120, 4.0, false);
    let project = Project {
        bins: Default::default(),
        timeline_name: Default::default(),
        timelines: Default::default(),
        version: FORMAT_VERSION,
        settings: ProjectSettings {
            width: CANVAS_W,
            height: CANVAS_H,
            rate: Rate::fps(30),
        },
        assets: vec![
            asset("wide", &wide, 320, 180, true),
            asset("narrow", &narrow, 160, 120, false),
        ],
        tracks: vec![
            track("V1", TrackKind::Video, vec![clip("c1", "wide", 0, 60)]),
            track("V2", TrackKind::Video, vec![clip("c2", "narrow", 30, 60)]),
        ],
        transitions: Vec::new(),
        markers: Vec::new(),
    };
    let output = temp_dir()
        .join("composited.mp4")
        .to_string_lossy()
        .to_string();
    render(&project, &output).expect("the render should succeed");

    let (out_w, out_h) = output_size();
    let (centre, middle) = (out_w / 2, out_h / 2);
    // Before the upper clip starts, the whole frame is the lower one.
    assert!(
        near(pixel_at(&output, 0.5, centre, middle), (255, 0, 0)),
        "at 0.5s the frame should be the bottom clip"
    );
    // While both are on, the middle is the upper clip.
    assert!(
        near(pixel_at(&output, 1.5, centre, middle), (0, 128, 0)),
        "at 1.5s the middle should be the top clip"
    );
    // And its pillarbox is transparent, so the lower clip shows at the edges.
    assert!(
        near(pixel_at(&output, 1.5, 8, middle), (255, 0, 0)),
        "at 1.5s the sides should show the bottom clip through the pad"
    );
    // After the lower clip ends, the sides fall through to the black base.
    assert!(
        near(pixel_at(&output, 2.5, 8, middle), (0, 0, 0)),
        "at 2.5s the sides should be the base"
    );
    assert!(
        near(pixel_at(&output, 2.5, centre, middle), (0, 128, 0)),
        "at 2.5s the middle should still be the top clip"
    );
}

#[test]
fn the_output_is_the_length_the_timeline_says_with_the_sound_on_it() {
    let wide = make_video("wide-red.mp4", "red", 320, 180, 4.0, true);
    let project = Project {
        bins: Default::default(),
        timeline_name: Default::default(),
        timelines: Default::default(),
        version: FORMAT_VERSION,
        settings: ProjectSettings {
            width: CANVAS_W,
            height: CANVAS_H,
            rate: Rate::fps(30),
        },
        assets: vec![asset("wide", &wide, 320, 180, true)],
        tracks: vec![track(
            "V1",
            TrackKind::Video,
            vec![clip("c1", "wide", 0, 90)],
        )],
        transitions: Vec::new(),
        markers: Vec::new(),
    };
    let output = temp_dir().join("length.mp4").to_string_lossy().to_string();
    render(&project, &output).expect("the render should succeed");

    let probe = Command::new(std::env::var("FFPROBE").unwrap_or_else(|_| "ffprobe".into()))
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration:stream=codec_type,width,height",
            "-of",
            "default=noprint_wrappers=1",
            &output,
        ])
        .output()
        .expect("ffprobe");
    let text = String::from_utf8_lossy(&probe.stdout);
    let (out_w, out_h) = output_size();
    assert!(text.contains(&format!("width={out_w}")), "{text}");
    assert!(text.contains(&format!("height={out_h}")), "{text}");
    assert!(
        text.contains("codec_type=audio"),
        "audio is still mixed by ffmpeg: {text}"
    );
    let seconds: f32 = text
        .lines()
        .find_map(|line| line.strip_prefix("duration="))
        .and_then(|value| value.parse().ok())
        .expect("a duration");
    assert!(
        (seconds - 3.0).abs() < 0.15,
        "the file is {seconds}s, the timeline is 3s"
    );
}

/// A clip whose file has gone draws nothing instead of failing the render,
/// which is the same thing the timeline shows for it.
#[test]
fn a_missing_source_leaves_a_hole_rather_than_an_error() {
    let wide = make_video("wide-red.mp4", "red", 320, 180, 4.0, true);
    let project = Project {
        bins: Default::default(),
        timeline_name: Default::default(),
        timelines: Default::default(),
        version: FORMAT_VERSION,
        settings: ProjectSettings {
            width: CANVAS_W,
            height: CANVAS_H,
            rate: Rate::fps(30),
        },
        assets: vec![
            asset("wide", &wide, 320, 180, true),
            asset("gone", "/nowhere/at/all.mp4", 320, 180, false),
        ],
        tracks: vec![
            track("V1", TrackKind::Video, vec![clip("c1", "wide", 0, 60)]),
            track("V2", TrackKind::Video, vec![clip("c2", "gone", 0, 60)]),
        ],
        transitions: Vec::new(),
        markers: Vec::new(),
    };
    let output = temp_dir().join("missing.mp4").to_string_lossy().to_string();
    render(&project, &output).expect("a missing file must not fail the render");
    assert!(
        near(
            pixel_at(&output, 1.0, output_size().0 / 2, output_size().1 / 2),
            (255, 0, 0)
        ),
        "the clip that is still there should draw"
    );
}

/// The preview frame is drawn by the same compositor and the same geometry, so
/// it has to match the frame the render puts in the file at that instant.
#[test]
fn the_preview_frame_matches_the_rendered_frame() {
    let wide = make_video("wide-red.mp4", "red", 320, 180, 4.0, true);
    let narrow = make_video("narrow-green.mp4", "green", 160, 120, 4.0, false);
    let project = Project {
        bins: Default::default(),
        timeline_name: Default::default(),
        timelines: Default::default(),
        version: FORMAT_VERSION,
        settings: ProjectSettings {
            width: CANVAS_W,
            height: CANVAS_H,
            rate: Rate::fps(30),
        },
        assets: vec![
            asset("wide", &wide, 320, 180, true),
            asset("narrow", &narrow, 160, 120, false),
        ],
        tracks: vec![
            track("V1", TrackKind::Video, vec![clip("c1", "wide", 0, 90)]),
            track("V2", TrackKind::Video, vec![clip("c2", "narrow", 30, 60)]),
        ],
        transitions: Vec::new(),
        markers: Vec::new(),
    };
    let output = temp_dir().join("match.mp4").to_string_lossy().to_string();
    render(&project, &output).expect("the render should succeed");

    let compositor = Compositor::new();
    let (out_w, out_h) = output_size();
    let preview = pipeline::preview_frame(&compositor, &ffmpeg_path(), &project, 45, out_w, out_h)
        .expect("a preview frame");
    assert_eq!(preview.len(), (out_w * out_h * 4) as usize);

    for (x, what) in [(out_w / 2, "the middle"), (8, "the left edge")] {
        let index = (((out_h / 2) * out_w + x) * 4) as usize;
        let shown = (preview[index], preview[index + 1], preview[index + 2]);
        let encoded = pixel_at(&output, 1.5, x, out_h / 2);
        assert!(
            near(shown, encoded),
            "{what}: the preview shows {shown:?} and the render wrote {encoded:?}"
        );
    }
}

/// Red on the left half and blue on the right, so a mirror is visible.
fn make_split_video(name: &str) -> String {
    let path = temp_dir().join(name);
    if !path.exists() {
        let status = Command::new(ffmpeg_path())
            .args([
                "-hide_banner", "-loglevel", "error", "-y",
                "-f", "lavfi", "-i", "color=c=red:s=160x180:d=2:r=30",
                "-f", "lavfi", "-i", "color=c=blue:s=160x180:d=2:r=30",
                "-filter_complex", "[0:v][1:v]hstack",
                "-c:v", "libx264", "-pix_fmt", "yuv420p",
            ])
            .arg(&path)
            .status()
            .expect("ffmpeg is needed for this test");
        assert!(status.success(), "could not build the {name} fixture");
    }
    path.to_string_lossy().to_string()
}

fn one_clip_project(path: &str, edit: impl FnOnce(&mut Clip)) -> Project {
    let mut only = clip("c1", "split", 0, 30);
    edit(&mut only);
    Project {
        bins: Default::default(),
        timeline_name: Default::default(),
        timelines: Default::default(),
        version: FORMAT_VERSION,
        settings: ProjectSettings {
            width: CANVAS_W,
            height: CANVAS_H,
            rate: Rate::fps(30),
        },
        assets: vec![asset("split", path, 320, 180, false)],
        tracks: vec![track("V1", TrackKind::Video, vec![only])],
        transitions: Vec::new(),
        markers: Vec::new(),
    }
}

#[test]
fn a_mirrored_clip_renders_with_its_sides_swapped() {
    let source = make_split_video("split-red-blue.mp4");
    let (out_w, out_h) = output_size();
    let (left, right, middle) = (out_w / 4, out_w * 3 / 4, out_h / 2);

    let plain = temp_dir().join("flip-off.mp4").to_string_lossy().to_string();
    render(&one_clip_project(&source, |_| {}), &plain).expect("the render should succeed");
    assert!(near(pixel_at(&plain, 0.5, left, middle), (255, 0, 0)));
    assert!(near(pixel_at(&plain, 0.5, right, middle), (0, 0, 255)));

    let mirrored = temp_dir().join("flip-on.mp4").to_string_lossy().to_string();
    render(
        &one_clip_project(&source, |clip| clip.picture.flip_h = true),
        &mirrored,
    )
    .expect("the render should succeed");
    assert!(
        near(pixel_at(&mirrored, 0.5, left, middle), (0, 0, 255)),
        "the left half should now be the blue one: {:?}",
        pixel_at(&mirrored, 0.5, left, middle)
    );
    assert!(near(pixel_at(&mirrored, 0.5, right, middle), (255, 0, 0)));
}

#[test]
fn a_colour_correction_reaches_the_rendered_file() {
    let source = make_split_video("split-red-blue.mp4");
    let (out_w, out_h) = output_size();
    let output = temp_dir().join("desaturated.mp4").to_string_lossy().to_string();
    render(
        &one_clip_project(&source, |clip| clip.picture.saturation = -1.0),
        &output,
    )
    .expect("the render should succeed");

    // No saturation leaves each pixel at its own luma: a grey, and a darker
    // grey where the blue was than where the red was.
    let diff = |a: u8, b: u8| (a as i32 - b as i32).abs();
    let (r, g, b) = pixel_at(&output, 0.5, out_w / 4, out_h / 2);
    assert!(diff(r, g) < 24 && diff(g, b) < 24, "red should be grey now: {r} {g} {b}");
    let (r2, g2, b2) = pixel_at(&output, 0.5, out_w * 3 / 4, out_h / 2);
    assert!(diff(r2, g2) < 24 && diff(g2, b2) < 24, "blue should be grey now: {r2} {g2} {b2}");
    assert!(g > g2, "red's luma is above blue's: {g} against {g2}");
}

#[test]
fn the_stopped_preview_frame_carries_the_colour_correction_too() {
    let source = make_split_video("split-red-blue.mp4");
    let project = one_clip_project(&source, |clip| clip.picture.saturation = -1.0);
    let (width, height) = output_size();
    let compositor = Compositor::new();
    let frame = pipeline::preview_frame(&compositor, &ffmpeg_path(), &project, 10, width, height)
        .expect("the preview frame should draw");
    let index = ((height / 2 * width + width / 4) * 4) as usize;
    let (r, g, b) = (frame[index] as i32, frame[index + 1] as i32, frame[index + 2] as i32);
    assert!((r - g).abs() < 24 && (g - b).abs() < 24, "red should be grey: {r} {g} {b}");
}

/// A section has to be the frames the full render has there. This one starts
/// inside a dissolve, which a copy of the project cut down to it would lose.
#[test]
fn a_section_starts_half_way_through_a_dissolve() {
    let red = make_video("wide-red.mp4", "red", 320, 180, 4.0, true);
    let blue = make_video("wide-blue.mp4", "blue", 320, 180, 4.0, true);
    let project = Project {
        bins: Default::default(),
        timeline_name: Default::default(),
        timelines: Default::default(),
        version: FORMAT_VERSION,
        settings: ProjectSettings {
            width: CANVAS_W,
            height: CANVAS_H,
            rate: Rate::fps(30),
        },
        assets: vec![
            asset("red", &red, 320, 180, true),
            asset("blue", &blue, 320, 180, true),
        ],
        tracks: vec![track(
            "V1",
            TrackKind::Video,
            vec![clip("c1", "red", 0, 40), clip("c2", "blue", 40, 60)],
        )],
        transitions: vec![Transition {
            id: "t1".into(),
            track_id: "V1".into(),
            from_clip_id: "c1".into(),
            to_clip_id: "c2".into(),
            duration: 20,
            kind: Default::default(),
        }],
        markers: Vec::new(),
    };
    let path = |name: &str| temp_dir().join(name).to_string_lossy().to_string();
    let (whole, output) = (path("section-whole.mp4"), path("section.mp4"));
    render(&project, &whole).expect("the whole should render");
    render_section(&project, &output, Some(FrameRange { start: 30, end: 75 }))
        .expect("the section should render");

    let (out_w, out_h) = output_size();
    let mut mixed = false;
    // Frames 30, 36, .. 60 of the timeline: before, inside and after it.
    for step in 0..6 {
        let at = step as f32 * 0.2;
        let want = pixel_at(&whole, 1.0 + at, out_w / 2, out_h / 2);
        let got = pixel_at(&output, at, out_w / 2, out_h / 2);
        let close = |a: u8, b: u8| (a as i32 - b as i32).abs() <= 8;
        assert!(
            close(got.0, want.0) && close(got.2, want.2),
            "{at}s into the section: got {got:?}, the full render has {want:?}"
        );
        mixed |= got.0 > 40 && got.2 > 40;
    }
    assert!(mixed, "the section should pass through the dissolve");

    // The filter graph route writes the same frames and the same length.
    let graph = temp_dir().join("section-graph.mp4").to_string_lossy().to_string();
    let section = Some(FrameRange { start: 30, end: 75 });
    let args =
        ffmpeg::build_section_args(&project, &graph, ffmpeg::Preset::FHD, None, &[], section)
            .unwrap();
    let ran = Command::new(ffmpeg_path()).args(&args).output().expect("ffmpeg");
    assert!(ran.status.success(), "{}", String::from_utf8_lossy(&ran.stderr));

    for file in [&output, &graph] {
        let probe = Command::new(std::env::var("FFPROBE").unwrap_or_else(|_| "ffprobe".into()))
            .args(["-v", "error", "-count_frames", "-show_entries"])
            .args(["stream=codec_type,nb_read_frames,duration", "-of", "csv=p=0", file])
            .output()
            .expect("ffprobe");
        let text = String::from_utf8_lossy(&probe.stdout);
        assert!(text.contains("video,1.500000,45"), "{file}: {text}");
        assert!(text.contains("audio,1.50"), "{file}: {text}");
    }
}
