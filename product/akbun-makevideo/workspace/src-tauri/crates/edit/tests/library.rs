use makevideo_edit::{ai_plan, Command, Document, Project};
use serde_json::{from_value, json, to_value};

#[test]
fn organize_restore_and_slip_without_moving_the_cut() {
    let project: Project = from_value(json!({
        "assets":[{"id":"a","path":"/a.mov","kind":"video","durationMs":4000},
                  {"id":"b","path":"/b.mov","kind":"video","durationMs":4000}],
        "tracks":[{"id":"t1","kind":"video","clips":[
          {"id":"c1","assetId":"a","start":10,"in":4,"out":20}
        ]}]
    }))
    .unwrap();
    let mut doc = Document::opened(project);
    let edits: Vec<Command> = from_value(json!([
      {"op":"setBin","name":"Choir","assetIds":["a"]},
      {"op":"saveTimeline","name":"v1"},
      {"op":"slipClip","clipId":"c1","frames":-1},
      {"op":"replaceSource","clipId":"c1","assetId":"b"}
    ]))
    .unwrap();
    ai_plan::validate(&edits).unwrap();
    doc.apply_all(edits).unwrap();
    let saved = doc.project().clone();
    let clip = saved.clip("c1").unwrap();
    assert_eq!((clip.start, clip.in_point, clip.out_point), (10, 3, 19));
    assert_eq!(clip.asset_id, "b");
    doc.undo().unwrap();
    assert!(doc.project().bins.is_empty());
    doc.redo().unwrap();
    assert_eq!(doc.project(), &saved);
    let mut restored = Document::opened(from_value(to_value(&saved).unwrap()).unwrap());
    assert!(restored
        .apply(Command::RemoveAsset {
            asset_id: "a".into()
        })
        .is_err());
    assert!(restored
        .apply(Command::SlipClip {
            clip_id: "c1".into(),
            frames: 999
        })
        .is_err());
    assert_eq!(restored.project(), &saved);
    restored
        .apply(Command::LoadTimeline { name: "v1".into() })
        .unwrap();
    assert_eq!(restored.project().clip("c1").unwrap().asset_id, "a");
    assert_eq!(restored.project().clip("c1").unwrap().in_point, 4);
    restored.undo().unwrap();
    assert_eq!(restored.project(), &saved);
}
