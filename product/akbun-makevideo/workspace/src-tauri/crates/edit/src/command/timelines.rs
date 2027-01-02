//! Several timelines in one project.
//!
//! The one being edited lives in the project itself, where everything that
//! draws, plays or renders already looks. The others wait in `timelines`, each
//! with the size and rate its frame numbers mean.

use super::*;
use crate::TimelineSnapshot;

fn working(project: &Project) -> TimelineSnapshot {
    TimelineSnapshot {
        settings: Some(project.settings),
        tracks: project.tracks.clone(),
        transitions: project.transitions.clone(),
        markers: project.markers.clone(),
    }
}

fn free_name(project: &Project, name: &str) -> Result<(), String> {
    check_name(name)?;
    if project.timeline_name == name || project.timelines.contains_key(name) {
        return Err("Timeline already exists".into());
    }
    Ok(())
}

pub(super) fn set_working_timeline(project: &mut Project, snapshot: TimelineSnapshot) -> Applied {
    let was = working(project);
    let resolved = snapshot.clone();
    project.settings = snapshot.settings.unwrap_or(project.settings);
    project.tracks = snapshot.tracks;
    project.transitions = snapshot.transitions;
    project.markers = snapshot.markers;
    Applied {
        resolved: Command::SetWorkingTimeline { snapshot: resolved },
        inverse: Command::SetWorkingTimeline { snapshot: was },
    }
}

pub(super) fn save_timeline(project: &mut Project, name: String) -> Result<Applied, String> {
    let snapshot = working(project);
    put_timeline(project, name, snapshot)
}

pub(super) fn put_timeline(
    project: &mut Project,
    name: String,
    snapshot: TimelineSnapshot,
) -> Result<Applied, String> {
    free_name(project, &name)?;
    project.timelines.insert(name.clone(), snapshot.clone());
    Ok(Applied {
        resolved: Command::PutTimeline {
            name: name.clone(),
            snapshot,
        },
        inverse: Command::DeleteTimeline { name },
    })
}

pub(super) fn create_timeline(
    project: &mut Project,
    name: String,
    settings: Option<ProjectSettings>,
) -> Result<Applied, String> {
    free_name(project, &name)?;
    let back = project.timeline_name.clone();
    let empty = Project::empty(settings.unwrap_or(project.settings));
    project.timelines.insert(name.clone(), working(&empty));
    switch_timeline(project, name.clone())?;
    Ok(Applied {
        resolved: Command::CreateTimeline {
            name: name.clone(),
            settings: Some(empty.settings),
        },
        inverse: Command::Transaction {
            commands: vec![
                Command::SwitchTimeline { name: back },
                Command::DeleteTimeline { name },
            ],
        },
    })
}

pub(super) fn switch_timeline(project: &mut Project, name: String) -> Result<Applied, String> {
    if name == project.timeline_name {
        return Ok(Applied {
            resolved: nothing(),
            inverse: nothing(),
        });
    }
    let next = project.timelines.remove(&name).ok_or("Unknown timeline")?;
    let back = std::mem::replace(&mut project.timeline_name, name.clone());
    project.timelines.insert(back.clone(), working(project));
    set_working_timeline(project, next);
    Ok(Applied {
        resolved: Command::SwitchTimeline { name },
        inverse: Command::SwitchTimeline { name: back },
    })
}

pub(super) fn rename_timeline(
    project: &mut Project,
    name: String,
    to: String,
) -> Result<Applied, String> {
    if name != to {
        free_name(project, &to)?;
    }
    if name == project.timeline_name {
        project.timeline_name = to.clone();
    } else {
        let snapshot = project.timelines.remove(&name).ok_or("Unknown timeline")?;
        project.timelines.insert(to.clone(), snapshot);
    }
    Ok(Applied {
        resolved: Command::RenameTimeline {
            name: name.clone(),
            to: to.clone(),
        },
        inverse: Command::RenameTimeline { name: to, to: name },
    })
}

pub(super) fn load_timeline(project: &mut Project, name: String) -> Result<Applied, String> {
    let snapshot = project.timelines.get(&name).ok_or("Unknown timeline")?;
    let snapshot = snapshot.clone();
    Ok(set_working_timeline(project, snapshot))
}

pub(super) fn delete_timeline(project: &mut Project, name: String) -> Result<Applied, String> {
    if name == project.timeline_name {
        return Err("Switch to another timeline before deleting this one".into());
    }
    let snapshot = project.timelines.remove(&name).ok_or("Unknown timeline")?;
    Ok(Applied {
        resolved: Command::DeleteTimeline { name: name.clone() },
        inverse: Command::PutTimeline { name, snapshot },
    })
}
