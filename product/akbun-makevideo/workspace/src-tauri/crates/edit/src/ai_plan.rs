use crate::{Command, Document, DocumentState, Project};

pub fn validate(commands: &[Command]) -> Result<(), String> {
    if commands.is_empty() {
        return Err("An edit needs at least one operation.".into());
    }
    for command in commands {
        let allowed = match command {
            Command::SetBin { .. }
            | Command::SaveTimeline { .. }
            | Command::CreateTimeline { .. }
            | Command::SwitchTimeline { .. }
            | Command::RenameTimeline { .. }
            | Command::LoadTimeline { .. }
            | Command::DeleteTimeline { .. }
            | Command::SlipClip { .. }
            | Command::ReplaceSource { .. }
            | Command::AddTrack { .. }
            | Command::AddClip { .. }
            | Command::InsertSource { .. }
            | Command::MoveClip { .. }
            | Command::TrimClip { .. }
            | Command::SplitAt { .. }
            | Command::RemoveClip { .. }
            | Command::RemoveRanges { .. }
            | Command::SetClipGain { .. }
            | Command::SetClipDenoise { .. }
            | Command::SetClipLoudness { .. }
            | Command::SetClipPicture { .. }
            | Command::SetClipPlayback { .. }
            | Command::SetClipVolumeKeyframe { .. }
            | Command::SetVisualKeyframe { .. }
            | Command::SetVisualTransform { .. }
            | Command::SetVisualTiming { .. }
            | Command::RemoveVisualItem { .. }
            | Command::SetSubtitleStyle { .. }
            | Command::SetTrackFlags { .. }
            | Command::AddTransition { .. }
            | Command::AddMarker { .. }
            | Command::SetMarker { .. }
            | Command::RemoveMarker { .. }
            | Command::SetTransitionDuration { .. }
            | Command::RemoveTransition { .. }
            | Command::RemoveAsset { .. }
            | Command::RemoveTrack { .. }
            | Command::OverwriteSource { .. }
            | Command::AppendSource { .. }
            | Command::LinkClips { .. }
            | Command::UnlinkClips { .. }
            | Command::RippleDelete { .. }
            | Command::RippleDeleteGap { .. }
            | Command::RemoveClipVolumeKeyframe { .. }
            | Command::RemoveVisualKeyframe { .. }
            | Command::SetVisualZIndex { .. }
            | Command::SetLayerBlendMode { .. }
            | Command::SetClipLut { .. }
            | Command::AddOverlayVisualItem { .. }
            | Command::AddVisualItem { .. }
            | Command::SetVisualContent { .. }
            | Command::SetSettings { .. } => true,
            _ => false,
        };
        if !allowed {
            return Err("This operation is not available over CLI or MCP.".into());
        }
    }
    Ok(())
}

pub fn preview(project: &Project, commands: Vec<Command>) -> Result<DocumentState, String> {
    validate(&commands)?;
    let mut preview = Document::opened(project.clone());
    preview.apply_all(commands)?;
    Ok(preview.state())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ProjectSettings;

    fn marker() -> Command {
        Command::AddMarker {
            frame: 10,
            name: "Hook".into(),
            color: "#2f6df0".into(),
            id: None,
        }
    }

    #[test]
    fn a_voice_over_cut_gets_five_audio_tracks_and_a_muted_one() {
        let doc = Document::new(ProjectSettings::default());
        let existing = doc.project().tracks_of(crate::TrackKind::Audio).count();
        let mut commands: Vec<Command> = (existing..crate::MAX_AUDIO_TRACKS)
            .map(|index| Command::AddTrack {
                track_kind: crate::TrackKind::Audio,
                id: Some(format!("a{index}")),
            })
            .collect();
        commands.push(Command::SetTrackFlags {
            track_id: format!("a{existing}"),
            muted: Some(true),
            hidden: None,
            locked: None,
            name: Some("GAME".into()),
        });
        let state = preview(doc.project(), commands.clone()).unwrap();
        let audio: Vec<_> = state.project.tracks_of(crate::TrackKind::Audio).collect();
        assert_eq!(audio.len(), crate::MAX_AUDIO_TRACKS);
        assert!(audio.iter().any(|track| track.id == format!("a{existing}")
            && track.muted
            && track.name == "GAME"));
        commands.push(Command::AddTrack {
            track_kind: crate::TrackKind::Audio,
            id: None,
        });
        assert!(
            preview(doc.project(), commands).is_err(),
            "the limit still holds"
        );
    }

    #[test]
    fn preview_is_detached() {
        let doc = Document::new(ProjectSettings::default());
        let before = doc.project().clone();
        assert_eq!(
            preview(&before, vec![marker(), marker()])
                .unwrap()
                .project
                .markers
                .len(),
            2
        );
        assert!(doc.project().markers.is_empty());
    }

    #[test]
    fn rejects_file_commands_and_nested_transactions() {
        assert!(validate(&[Command::AddAssets { assets: vec![] }]).is_err());
        assert!(validate(&[Command::Transaction {
            commands: vec![marker()]
        }])
        .is_err());
    }
}

#[cfg(test)]
mod fixture_tests {
    use super::*;

    #[test]
    fn a_generated_motion_graphic_round_trips_through_the_editor() {
        let commands: Vec<Command> =
            serde_json::from_str(include_str!("../fixtures/motion-graphic.json")).unwrap();
        let mut doc = Document::new(crate::ProjectSettings::default());
        let before = doc.state();
        let after = {
            validate(&commands).unwrap();
            doc.apply_all(commands).unwrap();
            doc.state()
        };
        let title = after
            .project
            .tracks
            .iter()
            .flat_map(|t| &t.visual_items)
            .find(|item| item.id == "hello-title-1")
            .unwrap();
        assert_eq!(title.transform_at(0).opacity, 0.0);
        assert_eq!(title.transform_at(15).opacity, 1.0);
        doc.undo().unwrap();
        assert_eq!(*doc.project(), before.project);
        doc.redo().unwrap();
        assert_eq!(*doc.project(), after.project);
        if let Ok(path) = std::env::var("MAKEVIDEO_QA_SNAPSHOT") {
            std::fs::write(
                path,
                serde_json::to_vec(&serde_json::json!({"before": before, "after": after})).unwrap(),
            )
            .unwrap();
        }
    }
}
