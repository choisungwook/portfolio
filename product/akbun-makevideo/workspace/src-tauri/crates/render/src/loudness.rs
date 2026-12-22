//! Loudness levelling: measure a clip once, then hold one number.
//!
//! The obvious way to level a clip is a filter in its audio chain that rides
//! the level as it goes, and it is the wrong way for this app. Such a filter
//! carries state, and playback starts a clip's decoder wherever the playhead
//! happens to be, so the same second of sound would come out at a different
//! level depending on where playback began — and at a different level again in
//! the render, which always starts at the clip's first frame.
//!
//! So the measuring is done once, over the span of the source the clip uses,
//! and what is kept is the multiplier that puts that span on the target. A
//! multiplier has no state: playback and the render apply the same number to
//! the same samples, whatever came before them.

use crate::ffmpeg::{denoise_audio_filter, AUDIO_HZ};
use crate::RationalTime;

/// Integrated loudness to level to. -16 LUFS is where speech for the web is
/// commonly mastered; a streaming site turns a louder upload down and leaves a
/// quieter one as it is, so this errs a little under their -14.
pub const TARGET_LUFS: f64 = -16.0;

/// The highest true peak the levelled clip may reach. A decibel of room is what
/// keeps a lossy encode of it from clipping.
pub const PEAK_CEILING_DBTP: f64 = -1.0;

/// What ffmpeg measured about a span of sound.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Measurement {
    /// Integrated loudness in LUFS.
    pub integrated: f64,
    /// True peak in dBTP.
    pub true_peak: f64,
}

/// One clip's source span through `ebur128`, with nothing written.
///
/// The clip's noise reduction is in front of the meter because it is in front
/// of everything else in the clip's chain too: what is measured has to be what
/// will be heard. Speed is left out. Changing it moves the samples in time and
/// does not change how loud they are.
pub fn measure_args(
    path: &str,
    in_time: RationalTime,
    duration: RationalTime,
    denoise: f32,
) -> Vec<String> {
    let denoise = denoise_audio_filter(denoise);
    vec![
        "-hide_banner".into(),
        "-nostdin".into(),
        "-nostats".into(),
        "-ss".into(),
        format!("{:.6}", in_time.to_seconds()),
        "-t".into(),
        format!("{:.6}", duration.to_seconds()),
        "-i".into(),
        path.to_string(),
        "-vn".into(),
        "-af".into(),
        format!(
            "aformat=sample_fmts=flt:sample_rates={AUDIO_HZ}:channel_layouts=stereo{denoise},ebur128=peak=true:framelog=quiet"
        ),
        "-f".into(),
        "null".into(),
        "-".into(),
    ]
}

/// The summary `ebur128` prints on stderr when the input ends.
///
/// Only the block after the last "Summary:" is read. With `framelog=quiet` the
/// per-frame lines are not there, but a build that ignores the option prints
/// "I:" on every one of them, and the first of those is a measurement of the
/// first tenth of a second.
pub fn parse_summary(log: &str) -> Result<Measurement, String> {
    let summary = log
        .rfind("Summary:")
        .map(|at| &log[at..])
        .ok_or("ffmpeg did not report a loudness summary")?;
    let integrated = number_after(summary, "I:", "LUFS")
        .ok_or("the loudness summary has no integrated loudness")?;
    let true_peak = number_after(summary, "Peak:", "dBFS")
        .ok_or("the loudness summary has no true peak")?;
    Ok(Measurement {
        integrated,
        true_peak,
    })
}

fn number_after(text: &str, label: &str, unit: &str) -> Option<f64> {
    for line in text.lines() {
        let line = line.trim();
        let Some(rest) = line.strip_prefix(label) else {
            continue;
        };
        let Some(value) = rest.trim().strip_suffix(unit) else {
            continue;
        };
        if let Ok(number) = value.trim().parse::<f64>() {
            return Some(number);
        }
    }
    None
}

/// The multiplier that puts a measured span on the target without letting its
/// peak past the ceiling, or the reason there is none.
///
/// `-70 LUFS` is the meter's floor: it reports that for silence, and no gain
/// levels silence. The result is capped at `max_gain` so a nearly silent clip
/// is not turned into its own noise floor.
pub fn gain_for(measured: Measurement, max_gain: f32) -> Result<f32, String> {
    if !measured.integrated.is_finite() || measured.integrated <= -69.9 {
        return Err("this clip is silent, so there is nothing to level".into());
    }
    let to_target = TARGET_LUFS - measured.integrated;
    let to_ceiling = PEAK_CEILING_DBTP - measured.true_peak;
    let decibels = if measured.true_peak.is_finite() {
        to_target.min(to_ceiling)
    } else {
        to_target
    };
    let gain = 10f64.powf(decibels / 20.0) as f32;
    Ok(gain.clamp(0.01, max_gain))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Rate;

    const LOG: &str = "\
[Parsed_ebur128_1 @ 0x5581] Summary:

  Integrated loudness:
    I:         -23.4 LUFS
    Threshold: -33.9 LUFS

  Loudness range:
    LRA:         4.1 LU
    Threshold: -43.9 LUFS
    LRA low:   -26.0 LUFS
    LRA high:  -21.9 LUFS

  True peak:
    Peak:       -6.2 dBFS
";

    #[test]
    fn the_summary_gives_integrated_loudness_and_true_peak() {
        assert_eq!(
            parse_summary(LOG).unwrap(),
            Measurement {
                integrated: -23.4,
                true_peak: -6.2
            }
        );
    }

    #[test]
    fn only_the_last_summary_is_read() {
        let log = format!("t: 0.1 TARGET:-23 LUFS M: -50.0 S:-120.7 I: -50.0 LUFS\nSummary:\n    I: -40.0 LUFS\n    Peak: -30.0 dBFS\n{LOG}");
        assert_eq!(parse_summary(&log).unwrap().integrated, -23.4);
    }

    #[test]
    fn a_log_without_a_summary_is_an_error() {
        assert!(parse_summary("Error opening input").is_err());
    }

    #[test]
    fn a_quiet_clip_is_raised_to_the_target() {
        // 7.4 dB up reaches -16 LUFS and leaves the peak at +1.2, so the peak
        // decides: 5.2 dB, which is the ceiling minus the measured peak.
        let gain = gain_for(parse_summary(LOG).unwrap(), 16.0).unwrap();
        assert!((20.0 * gain.log10() - 5.2).abs() < 0.01, "{gain}");
    }

    #[test]
    fn the_target_decides_when_the_peak_has_room() {
        let gain = gain_for(
            Measurement {
                integrated: -20.0,
                true_peak: -12.0,
            },
            16.0,
        )
        .unwrap();
        assert!((20.0 * gain.log10() - 4.0).abs() < 0.01, "{gain}");
    }

    #[test]
    fn a_loud_clip_is_turned_down() {
        let gain = gain_for(
            Measurement {
                integrated: -9.0,
                true_peak: -0.1,
            },
            16.0,
        )
        .unwrap();
        assert!((20.0 * gain.log10() + 7.0).abs() < 0.01, "{gain}");
    }

    #[test]
    fn silence_is_refused_and_a_whisper_is_capped() {
        assert!(gain_for(
            Measurement {
                integrated: -70.0,
                true_peak: f64::NEG_INFINITY
            },
            16.0
        )
        .is_err());
        let gain = gain_for(
            Measurement {
                integrated: -60.0,
                true_peak: -50.0,
            },
            16.0,
        )
        .unwrap();
        assert_eq!(gain, 16.0);
    }

    #[test]
    fn the_meter_reads_the_clip_span_after_its_noise_reduction() {
        let rate = Rate::fps(30);
        let args = measure_args(
            "/m/a.wav",
            RationalTime::new(30, rate),
            RationalTime::new(60, rate),
            0.5,
        )
        .join(" ");
        assert!(args.contains("-ss 1.000000 -t 2.000000 -i /m/a.wav"), "{args}");
        assert!(args.contains(",afftdn=nr=24.0:nf=-42.5,ebur128=peak=true"), "{args}");
        assert!(args.ends_with("-f null -"), "{args}");
    }
}
