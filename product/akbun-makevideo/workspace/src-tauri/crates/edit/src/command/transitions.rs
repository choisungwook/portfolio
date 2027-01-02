//! Dissolves between two clips, fades at the edge of one, and keeping both
//! where they belong while the clips under them change.

use super::*;

pub(super) fn add_transition(
    project: &mut Project,
    ids: &mut Ids,
    from_clip_id: String,
    to_clip_id: String,
    duration: i64,
    id: Option<String>,
) -> Result<Applied, String> {
    let anchor = if from_clip_id.is_empty() {
        &to_clip_id
    } else {
        &from_clip_id
    };
    let (track_index, _) = project
        .locate(anchor)
        .ok_or("the transition clip is not on the timeline")?;
    if project.transitions.iter().any(|transition| {
        (!from_clip_id.is_empty() && transition.from_clip_id == from_clip_id)
            || (!to_clip_id.is_empty() && transition.to_clip_id == to_clip_id)
    }) {
        return Err("that clip boundary already has a transition".into());
    }
    let id = id.unwrap_or_else(|| ids.make('x'));
    if project.transition(&id).is_some() {
        return Err("that transition already exists".into());
    }
    let transition = Transition {
        id: id.clone(),
        track_id: project.tracks[track_index].id.clone(),
        from_clip_id: from_clip_id.clone(),
        to_clip_id: to_clip_id.clone(),
        duration,
        kind: TransitionKind::Dissolve,
    };
    check_length(project, &transition, duration)?;
    project.transitions.push(transition);
    Ok(Applied {
        resolved: Command::AddTransition {
            from_clip_id,
            to_clip_id,
            duration,
            id: Some(id.clone()),
        },
        inverse: Command::DropTransitions {
            transition_ids: vec![id],
        },
    })
}

fn check_length(project: &Project, transition: &Transition, duration: i64) -> Result<(), String> {
    if duration <= 0 || duration > project.transition_limit(transition)? {
        return Err("the transition duration must fit inside its clips".into());
    }
    Ok(())
}

pub(super) fn set_transition_duration(
    project: &mut Project,
    transition_id: String,
    duration: i64,
) -> Result<Applied, String> {
    let index = project
        .transitions
        .iter()
        .position(|transition| transition.id == transition_id)
        .ok_or("that transition is not on the timeline")?;
    check_length(project, &project.transitions[index], duration)?;
    let previous = std::mem::replace(&mut project.transitions[index].duration, duration);
    Ok(Applied {
        resolved: Command::SetTransitionDuration {
            transition_id: transition_id.clone(),
            duration,
        },
        inverse: Command::SetTransitionDuration {
            transition_id,
            duration: previous,
        },
    })
}

pub(super) fn remove_transition(
    project: &mut Project,
    transition_id: String,
) -> Result<Applied, String> {
    let index = project
        .transitions
        .iter()
        .position(|transition| transition.id == transition_id)
        .ok_or("that transition is not on the timeline")?;
    let transition = project.transitions.remove(index);
    Ok(Applied {
        resolved: Command::RemoveTransition { transition_id },
        inverse: Command::RestoreTransitions {
            entries: vec![TransitionAt { index, transition }],
        },
    })
}

/// What the transitions need after an edit moved the clips under them.
///
/// A transition must never be the reason a cut is refused. It follows its clip
/// to another track and onto the last piece of a split, shrinks when a clip
/// became shorter than it, and goes when its two clips no longer touch. `known`
/// is every clip from before the edit, which is how a piece a split just made
/// is told from a neighbour that was always there.
pub(crate) fn settle_transitions(project: &Project, known: &HashSet<String>) -> Command {
    let mut gone = Vec::new();
    let mut entries = Vec::new();
    for (index, transition) in project.transitions.iter().enumerate() {
        let mut next = transition.clone();
        if let Some((track, mut at)) = project.locate(&transition.from_clip_id) {
            let track = &project.tracks[track];
            while let Some(piece) = track.clips.get(at + 1) {
                let last = &track.clips[at];
                if !known.contains(&transition.from_clip_id)
                    || known.contains(&piece.id)
                    || piece.id == transition.to_clip_id
                    || piece.asset_id != last.asset_id
                    || piece.start != last.end_frame()
                    || piece.in_point < last.out_point
                {
                    break;
                }
                at += 1;
            }
            next.track_id = track.id.clone();
            next.from_clip_id = track.clips[at].id.clone();
        } else if let Some((track, _)) = project.locate(&transition.to_clip_id) {
            next.track_id = project.tracks[track].id.clone();
        }
        match project.transition_limit(&next) {
            Ok(limit) => next.duration = next.duration.min(limit),
            Err(_) => {
                gone.push(transition.id.clone());
                continue;
            }
        }
        if next != *transition {
            entries.push(TransitionAt {
                index,
                transition: next,
            });
        }
    }
    let mut commands = Vec::new();
    if !entries.is_empty() {
        commands.push(Command::RestoreTransitions { entries });
    }
    if !gone.is_empty() {
        commands.push(Command::DropTransitions {
            transition_ids: gone,
        });
    }
    Command::Transaction { commands }
}
