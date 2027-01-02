//! Locked tracks: what an edit is not allowed to touch.
//!
//! A lock is checked in one place, after a command has landed, rather than in
//! each command. There are several dozen commands and most of them reach a
//! track indirectly — a ripple on V1 moves clips on every other track, a linked
//! clip drags its partner along, removing an asset removes clips wherever they
//! are. A check written into each of them is a check the next command forgets.
//! Comparing what a locked track held before with what it holds after covers
//! all of them, including the ones not written yet.
//!
//! Undo and redo do not come through here. They replay edits that were allowed
//! when they were made, and refusing them would leave the history with a step
//! that can never be taken.

use crate::{Clip, Project, TextStyle, Track, Transition, VisualItem};

/// Everything on a locked track that has to be the same after an edit. The
/// flags are left out on purpose: a locked track can still be muted, hidden,
/// renamed and, above all, unlocked.
pub(crate) struct LockedTrack {
    id: String,
    name: String,
    clips: Vec<Clip>,
    visual_items: Vec<VisualItem>,
    subtitle_style: Option<TextStyle>,
    transitions: Vec<Transition>,
}

/// What was locked, and in which timeline.
pub(crate) struct Locked {
    timeline: String,
    tracks: Vec<LockedTrack>,
}

fn transitions_on(transitions: &[Transition], track_id: &str) -> Vec<Transition> {
    transitions
        .iter()
        .filter(|transition| transition.track_id == track_id)
        .cloned()
        .collect()
}

/// The locked tracks as they are now. Empty for a project with no lock, which
/// is every project until somebody asks for one, so the common edit pays for
/// one pass over the track list and copies nothing.
pub(crate) fn snapshot(project: &Project) -> Locked {
    let tracks = project
        .tracks
        .iter()
        .filter(|track| track.locked)
        .map(|track| LockedTrack {
            id: track.id.clone(),
            name: track.name.clone(),
            clips: track.clips.clone(),
            visual_items: track.visual_items.clone(),
            subtitle_style: track.subtitle_style.clone(),
            transitions: transitions_on(&project.transitions, &track.id),
        })
        .collect();
    Locked { timeline: project.timeline_name.clone(), tracks }
}

/// The reason an edit has to be refused, or None when it left every locked
/// track as it was. Opening another timeline puts the locked one away whole,
/// so that is where it is looked for.
pub(crate) fn violation(before: &Locked, project: &Project) -> Option<String> {
    let (tracks, transitions): (&[Track], &[Transition]) = match project
        .timelines
        .get(&before.timeline)
        .filter(|_| project.timeline_name != before.timeline)
    {
        Some(stored) => (&stored.tracks, &stored.transitions),
        None => (&project.tracks, &project.transitions),
    };
    before.tracks.iter().find_map(|locked| {
        let track = tracks.iter().find(|track| track.id == locked.id);
        let unchanged = track.is_some_and(|track| {
            track.clips == locked.clips
                && track.visual_items == locked.visual_items
                && track.subtitle_style == locked.subtitle_style
                && transitions_on(transitions, &locked.id) == locked.transitions
        });
        (!unchanged).then(|| {
            format!(
                "{} is locked. Unlock the track to change what is on it",
                locked.name
            )
        })
    })
}

#[cfg(test)]
mod tests {
    use crate::{Asset, AssetKind, Command, Document, ProjectSettings};

    fn document() -> Document {
        let mut document = Document::new(ProjectSettings::default());
        document
            .apply(Command::AddAssets {
                assets: vec![Asset {
                    id: "v".into(),
                    path: "/media/v".into(),
                    name: "v".into(),
                    kind: AssetKind::Video,
                    duration_ms: 10_000,
                    width: 1920,
                    height: 1080,
                    has_audio: true,
                }],
            })
            .unwrap();
        document
    }

    fn add(document: &mut Document, track: usize, start: i64) -> String {
        let track_id = document.project().tracks[track].id.clone();
        document
            .apply(Command::AddClip {
                track_id,
                asset_id: "v".into(),
                start,
                id: None,
                link_group: None,
            })
            .unwrap();
        document.project().tracks[track]
            .clips
            .last()
            .unwrap()
            .id
            .clone()
    }

    fn set_lock(document: &mut Document, track: usize, locked: bool) {
        let track_id = document.project().tracks[track].id.clone();
        document
            .apply(Command::SetTrackFlags {
                track_id,
                muted: None,
                hidden: None,
                locked: Some(locked),
                name: None,
            })
            .unwrap();
    }

    #[test]
    fn a_locked_track_refuses_an_edit_and_keeps_its_clips() {
        let mut document = document();
        let clip = add(&mut document, 0, 0);
        set_lock(&mut document, 0, true);
        let before = document.project().clone();

        let error = document
            .apply(Command::RemoveClip { clip_id: clip })
            .unwrap_err();

        assert!(error.contains("is locked"), "{error}");
        assert_eq!(document.project(), &before);
    }

    #[test]
    fn a_refused_edit_leaves_no_undo_step() {
        let mut document = document();
        add(&mut document, 0, 0);
        set_lock(&mut document, 0, true);
        let revision = document.revision();

        assert!(document
            .apply(Command::SplitAt {
                frame: 30,
                clip_id: None,
                ids: Vec::new(),
                link_groups: Vec::new(),
            })
            .is_err());

        assert_eq!(document.revision(), revision);
        document.undo().unwrap();
        assert!(!document.project().tracks[0].locked);
    }

    #[test]
    fn adding_to_a_locked_track_is_refused() {
        let mut document = document();
        set_lock(&mut document, 0, true);
        let track_id = document.project().tracks[0].id.clone();

        assert!(document
            .apply(Command::AddClip {
                track_id,
                asset_id: "v".into(),
                start: 0,
                id: None,
                link_group: None,
            })
            .is_err());
        assert!(document.project().tracks[0].clips.is_empty());
    }

    #[test]
    fn removing_a_locked_track_is_refused() {
        let mut document = document();
        add(&mut document, 0, 0);
        set_lock(&mut document, 0, true);
        let track_id = document.project().tracks[0].id.clone();

        assert!(document.apply(Command::RemoveTrack { track_id }).is_err());
        assert_eq!(document.project().tracks[0].clips.len(), 1);
    }

    #[test]
    fn other_tracks_stay_editable_and_unlocking_restores_editing() {
        let mut document = document();
        let clip = add(&mut document, 0, 0);
        let other = add(&mut document, 1, 0);
        set_lock(&mut document, 0, true);

        document
            .apply(Command::RemoveClip { clip_id: other })
            .unwrap();
        assert!(document.project().tracks[1].clips.is_empty());

        set_lock(&mut document, 0, false);
        document
            .apply(Command::RemoveClip { clip_id: clip })
            .unwrap();
        assert!(document.project().tracks[0].clips.is_empty());
    }

    #[test]
    fn a_locked_track_can_still_be_muted_and_renamed() {
        let mut document = document();
        set_lock(&mut document, 0, true);
        let track_id = document.project().tracks[0].id.clone();

        document
            .apply(Command::SetTrackFlags {
                track_id,
                muted: Some(true),
                hidden: None,
                locked: None,
                name: Some("LOCKED".into()),
            })
            .unwrap();

        let track = &document.project().tracks[0];
        assert!(track.muted && track.locked);
        assert_eq!(track.name, "LOCKED");
    }

    #[test]
    fn a_lock_does_not_stop_a_switch_to_another_timeline() {
        let mut document = document();
        add(&mut document, 0, 0);
        set_lock(&mut document, 0, true);

        document
            .apply(Command::CreateTimeline { name: "Short".into(), settings: None })
            .unwrap();
        document
            .apply(Command::SwitchTimeline { name: "Timeline 1".into() })
            .unwrap();
        assert!(document.project().tracks[0].locked);
        assert_eq!(document.project().tracks[0].clips.len(), 1);
        assert!(document
            .apply(Command::LoadTimeline { name: "Short".into() })
            .is_err());
    }

    #[test]
    fn a_project_file_without_the_field_opens_unlocked() {
        let track: crate::Track =
            serde_json::from_str(r#"{"id":"t1","kind":"video","name":"V1"}"#).unwrap();
        assert!(!track.locked);
    }
}
