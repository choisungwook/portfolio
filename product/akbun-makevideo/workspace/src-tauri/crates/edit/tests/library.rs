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

#[test]
fn timelines_switch_without_losing_either_one() {
    let mut doc = Document::new(Default::default());
    let edit = |doc: &mut Document, value| {
        let commands: Vec<Command> = from_value(value).unwrap();
        ai_plan::validate(&commands).unwrap();
        doc.apply_all(commands)
    };
    edit(
        &mut doc,
        json!([{"op":"addMarker","frame":30,"name":"wide","color":"#fff"}]),
    )
    .unwrap();
    let wide = doc.project().clone();
    edit(
        &mut doc,
        json!([{"op":"createTimeline","name":"Short","settings":{"width":1080,"height":1920,"rate":{"num":60,"den":1}}}]),
    )
    .unwrap();
    assert_eq!(doc.project().timeline_name, "Short");
    assert_eq!(doc.project().settings.height, 1920);
    assert!(doc.project().markers.is_empty());
    let short = doc.project().clone();

    edit(&mut doc, json!([{"op":"switchTimeline","name":"Timeline 1"}])).unwrap();
    assert_eq!(doc.project().settings, wide.settings);
    assert_eq!(doc.project().markers, wide.markers);
    assert!(
        edit(&mut doc, json!([{"op":"deleteTimeline","name":"Timeline 1"}])).is_err(),
        "the timeline being edited stays"
    );
    assert!(edit(&mut doc, json!([{"op":"renameTimeline","name":"Short","to":"Timeline 1"}])).is_err());

    doc.undo().unwrap();
    assert_eq!(doc.project(), &short);
    doc.undo().unwrap();
    assert_eq!(doc.project(), &wide);
    doc.redo().unwrap();
    assert_eq!(doc.project(), &short);

    let reopened: Project = from_value(to_value(&short).unwrap()).unwrap();
    assert_eq!(reopened, short);
}

#[test]
fn a_file_from_before_timeline_names_gets_a_free_one() {
    let old: Project = from_value(json!({
        "settings":{"width":1280,"height":720},
        "timelines":{"Timeline 1":{"tracks":[],"transitions":[],"markers":[]}}
    }))
    .unwrap();
    assert_eq!(old.timeline_name, "Timeline 2");
    assert_eq!(old.timelines["Timeline 1"].settings, Some(old.settings));
}

#[test]
fn one_batch_takes_as_many_edits_as_it_needs() {
    let mut doc = Document::new(Default::default());
    let edits: Vec<Command> = from_value(json!((0..2000)
        .map(|frame| json!({"op":"addMarker","frame":frame,"name":"","color":"#fff"}))
        .collect::<Vec<_>>()))
    .unwrap();
    ai_plan::validate(&edits).unwrap();
    doc.apply_all(edits).unwrap();
    assert_eq!(doc.project().markers.len(), 2000);
    doc.undo().unwrap();
    assert!(doc.project().markers.is_empty());
}
