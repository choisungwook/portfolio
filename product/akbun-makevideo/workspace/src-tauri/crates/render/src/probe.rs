//! Reading what an imported file actually is.
//!
//! ffprobe's default output is `key=value` lines, which is less work to parse
//! than json and keeps this crate free of serde_json. As with ffmpeg.rs the
//! process is run by the caller; only the argument list and the parsing live
//! here, so both can be tested without ffprobe on the runner.

/// One asset's worth of what ffprobe found.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Probed {
    pub duration_ms: u64,
    pub width: u32,
    pub height: u32,
    pub has_audio: bool,
}

pub fn args(path: &str) -> Vec<String> {
    vec![
        "-v".into(),
        "error".into(),
        "-show_entries".into(),
        "stream=codec_type,width,height:stream_side_data=rotation:format=duration".into(),
        "-of".into(),
        "default=noprint_wrappers=1".into(),
        path.into(),
    ]
}

/// ffprobe prints one block per stream and then the format block, so width and
/// height are read from the first video stream and everything after it is
/// ignored. A file with a cover art image would otherwise report the size of
/// its album cover as the size of the song.
pub fn parse(text: &str) -> Probed {
    let mut probed = Probed::default();
    let mut current_type = "";
    let mut pending_width = 0u32;
    let mut pending_height = 0u32;
    let mut pending_rotation = 0i32;
    let mut have_video = false;

    for line in text.lines() {
        let Some((key, value)) = line.trim().split_once('=') else {
            continue;
        };
        match key {
            "codec_type" => {
                // The previous block is finished, so commit what it carried.
                if current_type == "video" && !have_video && pending_width > 0 {
                    (probed.width, probed.height) =
                        display_size(pending_width, pending_height, pending_rotation);
                    have_video = true;
                }
                current_type = match value {
                    "video" => "video",
                    "audio" => {
                        probed.has_audio = true;
                        "audio"
                    }
                    _ => "other",
                };
                pending_width = 0;
                pending_height = 0;
                pending_rotation = 0;
            }
            "width" => pending_width = value.parse().unwrap_or(0),
            "height" => pending_height = value.parse().unwrap_or(0),
            "rotation" => pending_rotation = value.parse().unwrap_or(0),
            // N/A for a still image, and for a stream with no known length.
            "duration" => {
                if let Ok(seconds) = value.parse::<f64>() {
                    if seconds.is_finite() && seconds > 0.0 {
                        probed.duration_ms = (seconds * 1000.0).round() as u64;
                    }
                }
            }
            _ => {}
        }
    }
    if current_type == "video" && !have_video && pending_width > 0 {
        (probed.width, probed.height) =
            display_size(pending_width, pending_height, pending_rotation);
    }
    probed
}

fn display_size(width: u32, height: u32, rotation: i32) -> (u32, u32) {
    if rotation.rem_euclid(180) == 90 {
        (height, width)
    } else {
        (width, height)
    }
}

/// What `parse_start` reads: the timecode a camera wrote, or the sample count
/// since midnight a sound recorder did.
pub fn start_args(path: &str) -> Vec<String> {
    vec![
        "-v".into(),
        "error".into(),
        "-show_entries".into(),
        "stream=r_frame_rate,sample_rate:stream_tags=timecode:format_tags=timecode,time_reference".into(),
        "-of".into(),
        "default=noprint_wrappers=1".into(),
        path.into(),
    ]
}

/// The time a file says it starts at, in seconds as a fraction. None for a
/// file that says nothing, which starts at zero.
pub fn parse_start(text: &str) -> Option<(i64, i64)> {
    let value = |key: &str| {
        text.lines().find_map(|line| line.trim().strip_prefix(key)?.strip_prefix('='))
    };
    if let Some(timecode) = value("TAG:timecode") {
        // An audio or data stream reports 0/0, so that one is passed over.
        let (num, den) = text.lines().find_map(|line| {
            let (num, den) = line.trim().strip_prefix("r_frame_rate=")?.split_once('/')?;
            let rate = (num.parse::<i64>().ok()?, den.parse::<i64>().ok()?);
            (rate.0 > 0 && rate.1 > 0).then_some(rate)
        })?;
        let parts: Vec<i64> =
            timecode.split([':', ';', '.']).map(|part| part.parse().ok()).collect::<Option<_>>()?;
        let [hours, minutes, seconds, frames] = parts[..] else {
            return None;
        };
        let whole = (num + den - 1) / den;
        let mut count = (hours * 3600 + minutes * 60 + seconds) * whole + frames;
        if timecode.contains(';') {
            // Drop-frame skips numbers, not frames: two a minute at 30, four at
            // 60, except in every tenth minute.
            let minutes = hours * 60 + minutes;
            count -= whole / 15 * (minutes - minutes / 10);
        }
        return Some((count * den, num));
    }
    let samples = value("TAG:time_reference")?.parse().ok()?;
    let rate = value("sample_rate")?.parse().ok().filter(|rate: &i64| *rate > 0)?;
    Some((samples, rate))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_recorded_start_time_is_read_as_a_fraction_of_seconds() {
        let camera = |rate: &str, code: &str| parse_start(&format!("r_frame_rate={rate}\nr_frame_rate=0/0\nTAG:timecode={code}\n"));
        assert_eq!(camera("25/1", "01:00:00:05"), Some((90_005, 25)));
        assert_eq!(camera("30000/1001", "00:01:00:00"), Some((1800 * 1001, 30_000)));
        // The first frame after 00:00:59;29 is called 00:01:00;02.
        assert_eq!(camera("30000/1001", "00:01:00;02"), Some((1800 * 1001, 30_000)));
        assert_eq!(parse_start("sample_rate=48000\nTAG:time_reference=96000\n"), Some((96_000, 48_000)));
        assert_eq!(parse_start("r_frame_rate=30/1\n"), None);
    }

    #[test]
    fn a_normal_video_reports_size_length_and_sound() {
        let probed = parse(
            "codec_type=video\nwidth=1920\nheight=1080\ncodec_type=audio\nduration=12.345000\n",
        );
        assert_eq!(
            probed,
            Probed {
                duration_ms: 12_345,
                width: 1920,
                height: 1080,
                has_audio: true,
            }
        );
    }

    #[test]
    fn a_silent_video_is_not_given_an_audio_stream_it_does_not_have() {
        let probed = parse("codec_type=video\nwidth=640\nheight=360\nduration=2.0\n");
        assert!(!probed.has_audio);
    }

    #[test]
    fn display_rotation_swaps_the_stored_video_dimensions() {
        for rotation in [-90, 90, 270] {
            let probed = parse(&format!(
                "codec_type=video\nwidth=1920\nheight=1080\nrotation={rotation}\nduration=3.0\n"
            ));
            assert_eq!((probed.width, probed.height), (1080, 1920));
        }
    }

    #[test]
    fn a_half_turn_keeps_the_stored_video_dimensions() {
        let probed = parse(
            "codec_type=video\nwidth=1920\nheight=1080\nrotation=180\nduration=3.0\n",
        );
        assert_eq!((probed.width, probed.height), (1920, 1080));
    }

    #[test]
    fn cover_art_does_not_become_the_size_of_the_song() {
        // ffprobe lists the embedded jpeg as a video stream first.
        let probed = parse(
            "codec_type=video\nwidth=600\nheight=600\ncodec_type=audio\nwidth=0\nheight=0\nduration=180.0\n",
        );
        assert_eq!(probed.width, 600);
        assert!(probed.has_audio);
        assert_eq!(probed.duration_ms, 180_000);
    }

    #[test]
    fn a_still_has_no_duration_to_report() {
        let probed = parse("codec_type=video\nwidth=800\nheight=600\nduration=N/A\n");
        assert_eq!(probed.duration_ms, 0);
        assert_eq!(probed.width, 800);
    }

    #[test]
    fn empty_output_is_not_a_panic() {
        assert_eq!(parse(""), Probed::default());
    }
}
