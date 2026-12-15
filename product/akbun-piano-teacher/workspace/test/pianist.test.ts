import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, Vector3 } from 'three'
import { midiToScore } from '../src/core/midi-file.ts'
import { buildTimeline, pedalDepth, soundEndMs } from '../src/core/timeline.ts'
import { radii } from '../src/renderer/finger.ts'
import { poseHand } from '../src/renderer/hand-pose.ts'
import { elbowAt, Pianist } from '../src/renderer/pianist.ts'
import { PianoCamera } from '../src/renderer/piano-camera.ts'
import { exampleStudy } from '../src/renderer/study.ts'
import { HandTravel, travelTime } from '../src/renderer/travel.ts'

test('a hand accelerates and brakes without snapping, even on a large reversal', () => {
  for (const dt of [8, 16, 33]) {
    const travel = new HandTravel()
    travel.move(-10, dt)
    for (let ms = 0; ms < 1300; ms += dt) {
      const { speed, x } = travel
      travel.move(ms > 240 ? -15 : 14, dt)
      assert.ok(Math.abs(travel.x - x) <= dt * 0.052 + 1e-6)
      assert.ok(Math.abs(travel.speed - speed) <= dt * 0.00063 + 1e-6)
    }
    assert.equal(travel.moving, false)
    assert.equal(travel.x, -15)
  }
  assert.ok(travelTime(14) > travelTime(7))
})

test('a two-octave jump lifts the whole hand before the next attack and lands on the chord center', () => {
  const palm = new Group()
  const hand = { palm, dir: 1, tips: radii.map(() => new Vector3()) }
  const key = (x: number) => ({ x, black: false, press: 0.32 })
  const chord = [{ f: 0, key: key(14) }, { f: 4, key: key(18) }]
  const heights = []
  for (let remaining = 600; remaining > 0; remaining -= 10) {
    poseHand(hand, [{ f: 0, key: key(0) }], chord.map((n) => ({ ...n, untilMs: remaining, phase: 0 })),
      2.29, [{ pitch: 60, finger: 1, tone: 'guide', progress: 1 - remaining / 600 }], 10)
    heights.push(palm.position.y)
    if (remaining === 200) assert.ok(4 < palm.position.x && palm.position.x < 15)
  }
  assert.ok(Math.max(...heights) > heights[0] + 1)
  assert.ok(Math.abs(palm.position.x - 16.29) < 0.05)
  assert.ok(palm.position.y < 2.5)
})

test('elbows move with the wrists and preserve upper arm and forearm lengths for both arms', () => {
  for (const dir of [1, -1]) {
    const shoulder = new Vector3(7 * dir, 12, 22)
    const wrist = new Vector3(4 * dir, 1.5, 8.5)
    const elbow = elbowAt(shoulder, wrist, dir)
    assert.ok(Math.abs(shoulder.distanceTo(elbow) - 12.8) < 1e-6)
    assert.ok(Math.abs(wrist.distanceTo(elbow) - 11.1) < 1e-6)
    assert.ok(elbow.x * dir > 7)
    const shifted = elbowAt(shoulder, wrist.clone().add(new Vector3(6 * dir, 1, 0)), dir)
    assert.ok(elbow.distanceTo(shifted) > 1)
  }
})

test('full body and pedal cameras include the seated player and sustain pedal respectively', () => {
  const view = new PianoCamera()
  view.aspect = 3
  const visible = (p: Vector3) => p.project(view.camera).toArray().every((n) => Math.abs(n) < 1)
  view.pianist()
  view.frame([])
  assert.ok(visible(new Vector3(0, 24, 20)))
  assert.ok(visible(new Vector3(10, -30, 30)))
  view.pedals()
  view.frame([])
  assert.ok(visible(new Vector3(2.4, -29, 4.7)))
  assert.ok(visible(new Vector3(2.4, -30, 12.65)))
})

test('the sustain pedal lowers when pressed and the right shoe rotates while its heel stays put', () => {
  const model = new Pianist()
  const palms = { L: new Group(), R: new Group() }
  palms.L.position.set(-4, 2, 4)
  palms.R.position.set(5, 2, 4)
  model.pose(palms, ['L', 'R'], 0, 16)
  const foot = model.body.children.find((m) => m.position.x === 2.4)!
  const pedal = model.stage.children.find((m) => m.position.x === 2.4)!
  const heel = foot.position.clone()
  const toe = () => foot.localToWorld(new Vector3(0, -0.3, -8))
  const plate = () => pedal.localToWorld(new Vector3(0, 0.275, 3))
  const high = toe().y
  assert.ok(Math.abs(high - plate().y) < 0.08)
  for (let i = 0; i < 20; i++) model.pose(palms, ['L', 'R'], 1, 16)
  assert.ok(toe().y < high - 0.8)
  assert.ok(Math.abs(toe().y - plate().y) < 0.08)
  assert.deepEqual(foot.position, heel)
})

test('unmarked sustain releases at barlines and at the end, including after seeking', () => {
  const timeline = buildTimeline(exampleStudy().score)
  const bar = timeline.measureStarts[1].ms
  assert.equal(pedalDepth(timeline, bar + 150), 1)
  assert.equal(pedalDepth(timeline, bar), 0)
  assert.equal(pedalDepth(timeline, bar - 100), 1)
  assert.equal(pedalDepth(timeline, timeline.durationMs), 0)
})

test('imported MIDI sustain events drive both the foot and the sound at key release', () => {
  const score = midiToScore({
    header: { ppq: 480, tempos: [], timeSignatures: [] },
    tracks: [{
      controlChanges: { 64: [{ ticks: 240, value: 1 }, { ticks: 960, value: 0 }] },
      notes: [{ midi: 60, ticks: 0, durationTicks: 480 }, { midi: 64, ticks: 1200, durationTicks: 240 }],
    }],
  }, 'piece', 'test')
  const timeline = buildTimeline(score)
  assert.equal(pedalDepth(timeline, 125), 0)
  assert.equal(pedalDepth(timeline, 400), 1)
  assert.equal(pedalDepth(timeline, 1000), 0)
  assert.equal(soundEndMs(timeline, timeline.notes[0], true), 1000)
  assert.equal(soundEndMs(timeline, timeline.notes[0], false), 500)
  assert.equal(soundEndMs(timeline, timeline.notes[1], true), 1500)
})

test('continuous CC64 samples do not restart the foot motion until the pedal changes state', () => {
  const score = midiToScore({
    header: { ppq: 480, tempos: [], timeSignatures: [] },
    tracks: [{
      controlChanges: { 64: [0.7, 0.8, 1, 0.9, 0.8, 0.7, 0.9, 1, 0, 0.1, 1].map((value, i) => ({ ticks: 24 * i, value })) },
      notes: [{ midi: 60, ticks: 0, durationTicks: 120 }],
    }],
  }, 'pedal', 'test')
  const timeline = buildTimeline(score)
  assert.deepEqual(timeline.pedalChanges, [{ ms: 0, down: true }, { ms: 200, down: false }, { ms: 250, down: true }])
  assert.equal(pedalDepth(timeline, 80), 1)
  assert.equal(pedalDepth(timeline, 220), 0)
  assert.equal(pedalDepth(timeline, 350), 1)
  assert.equal(soundEndMs(timeline, timeline.notes[0], true), 200)
})
