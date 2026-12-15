import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, Vector3 } from 'three'
import { buildTimeline } from '../src/core/timeline.ts'
import { fullRange, keys, songRange, visibleBar } from '../src/renderer/key-layout.ts'
import { poseHand, strikeLift } from '../src/renderer/hand-pose.ts'
import { buildSkin } from '../src/renderer/hand.ts'
import { fingerPath, radii } from '../src/renderer/finger.ts'
import { PianoCamera, wireCamera } from '../src/renderer/piano-camera.ts'
import { exampleStudy } from '../src/renderer/study.ts'

test('88 pitches share one coordinate system, with black keys centered over the gap', () => {
  assert.equal(keys.length, 88)
  assert.equal(keys.filter((k) => !k.black).length, 52)
  const centers = new Map(keys.map((k) => [k.pitch, k.center]))
  assert.equal(centers.get(21), 0.5)
  assert.equal(centers.get(108), 51.5)
  for (const { pitch, center, black } of keys) {
    if (!black) continue
    assert.equal(center, centers.get(pitch - 1)! + 0.5)
    assert.equal(center, centers.get(pitch + 1)! - 0.5)
  }
})

test('fitting the song keeps every key inside the crop including A0, C8 and black keys', () => {
  assert.deepEqual(songRange([]), fullRange)
  assert.deepEqual(songRange([{ pitch: 21 }, { pitch: 108 }]), fullRange)
  for (const a of keys) {
    for (const b of keys) {
      const { start, end } = songRange([a, b])
      assert.ok(0 <= start && end <= 52 && end - start >= 21)
      assert.ok(start < a.center && a.center < end)
      assert.ok(start < b.center && b.center < end)
    }
  }
})

test('short notes keep their start time, pedal release and preview clipping', () => {
  const note = { ...buildTimeline(exampleStudy().score).notes[0], startMs: 500, durationMs: 50 }
  assert.deepEqual(visibleBar(note, 0, 1000, 100), { top: 45, bottom: 50 })
  assert.equal(visibleBar(note, 550, 1000, 100), null)
  assert.equal(visibleBar(note, 0, 500, 100), null)
  assert.equal(visibleBar(note, 0, 525, 105)?.top, 0)
  const held = { ...note, durationMs: 2000, releaseMs: 750 }
  assert.deepEqual(visibleBar(held, 500, 1000, 100), { top: 75, bottom: 100 })
  assert.equal(visibleBar(held, 750, 1000, 100), null)
})

test('the curled middle finger bends more at its middle joint and reaches the pad without stretching', () => {
  const base = new Vector3(0, 2.15, 3.9)
  const tip = new Vector3(0, 0.3, 1.52)
  const path = fingerPath(base, tip, 2)
  assert.equal(path.length, 4)
  assert.equal(fingerPath(base, tip, 0).length, 3)
  const bones = path.slice(1).map((p, i) => p.clone().sub(path[i]))
  assert.ok(bones[0].angleTo(bones[1]) > bones[1].angleTo(bones[2]))
  assert.ok(path[1].y > path[2].y && path[2].y > tip.y)
  assert.ok(path[1].z > path[2].z && path[2].z > tip.z)
  assert.ok(path.at(-1)!.distanceTo(tip) < 1e-6)
  assert.ok(Math.abs(bones.reduce((sum, b) => sum + b.length(), 0) - 3.32) < 0.002)
})

test('both hands cup at rest and open for white and black octaves without losing contact', () => {
  for (const dir of [-1, 1]) {
    const hand = { palm: new Group(), tips: radii.map(() => new Vector3()), dir }
    hand.palm.scale.x = dir
    const rest = poseHand(hand, [], [], 0, [], 16)
    assert.ok(rest[2][0].y > rest[1][0].y && rest[2][0].y > rest[4][0].y)
    assert.ok(rest[0].at(-1)!.distanceTo(rest[4].at(-1)!) < 3.6)
    const skin = buildSkin()
    skin.pose(rest)
    assert.ok(skin.mesh.geometry.getAttribute('position').array.every(Number.isFinite))
    for (const black of [false, true]) {
      const chord = [0, 4].map((f) => ({ f, key: { black, x: f ? 7 * dir : 0, press: 0.32 } }))
      const pose = () => poseHand(hand, chord, [], dir * 3.79, [], 16)
      for (let i = 0; i < 25; i++) pose()
      const paths = pose()
      for (const { f, key } of chord) {
        const tip = hand.palm.localToWorld(paths[f].at(-1)!.clone())
        const top = (black ? 0.6 : 0) - key.press * (tip.z + 3) / (black ? 3.8 : 6)
        assert.ok(Math.abs(tip.x - key.x) < 0.06)
        assert.ok(Math.abs(tip.y - 0.86 * radii[f] - top) < 0.06)
      }
    }
  }
})

test('a repeated strike lifts shortly before the next note, then returns to the key', () => {
  assert.equal(strikeLift(0.48), 0)
  assert.equal(strikeLift(0.73), 1)
  assert.equal(strikeLift(1), 0)
})

test('side presets frame the hand and reset restores the fitted camera after dragging and zooming', () => {
  const view = new PianoCamera()
  view.aspect = 4
  view.range = { start: 5, end: 28 }
  view.frame([-10])
  const home = view.camera.position.clone()
  const width = view.camera.right
  for (const direction of [-1, 1] as const) {
    view.side(direction)
    view.frame([-10])
    assert.equal(Math.sign(view.camera.position.x + 10), direction)
    assert.equal(view.elevation, 14)
    const point = new Vector3(-10, 0, 1).project(view.camera)
    assert.ok(Math.abs(point.x) < 1 && Math.abs(point.y) < 1)
  }
  view.rotate(200, -120)
  assert.equal(view.yaw, -83)
  view.rotate(-360, 0)
  assert.equal(view.yaw, -83)
  assert.equal(view.elevation, 6)
  view.zoom = 2
  view.reset()
  view.frame([2])
  assert.deepEqual(view.camera.position, home)
  assert.equal(view.camera.right, width)
})

test('the sample has eight complete measures with both hands and fits a smaller keyboard', () => {
  const { score, musicxml } = exampleStudy()
  const { notes, durationMs } = buildTimeline(score)
  assert.equal(score.measures.length, 8)
  assert.equal(musicxml.match(/<measure number=/g)?.length, 8)
  assert.ok(Math.abs(durationMs - 32 * 60000 / 84) < 1e-6)
  for (const measure of score.measures) {
    for (const hand of ['L', 'R']) {
      const events = score.events.filter((e) => e.measure === measure.number && e.hand === hand)
      assert.equal(events.reduce((sum, e) => sum + e.durationTick, 0), measure.lengthTick)
    }
  }
  const range = songRange(notes)
  assert.ok(range.end - range.start < 52)
})

test('a full drag orbit crosses both sides and the rear without a framing jump', () => {
  const view = new PianoCamera()
  view.zoom = 1.8
  view.aspect = 3
  view.frame([-6, 6])
  const start = view.camera.position.clone()
  for (let i = 0; i < 360; i++) {
    const last = view.camera.position.clone()
    view.rotate(1, 0)
    view.frame([-6, 6])
    assert.ok(view.camera.position.distanceTo(last) < 1.5)
    if (i === 179) assert.ok(view.camera.position.z < 0)
  }
  assert.ok(view.camera.position.distanceTo(start) < 1e-6)
})

test('left drag uses the final pointer position and ignores movement after release', () => {
  const canvas = Object.assign(new EventTarget(), {
    clientWidth: 1250, setAttribute() {}, focus() {}, setPointerCapture() {},
  })
  const container = {
    dataset: {},
    querySelector: (selector: string) => selector === 'canvas' ? canvas : {},
    querySelectorAll: () => [],
  } as unknown as HTMLElement
  const view = new PianoCamera()
  wireCamera(container, view, () => {})
  const send = (type: string, x: number, button = 0) => canvas.dispatchEvent(Object.assign(new Event(type), {
    pointerId: 1, isPrimary: true, button, clientX: x, clientY: 100,
  }))
  send('pointerdown', 900, 2)
  send('pointermove', 800)
  assert.equal(view.yaw, 0)
  send('pointerdown', 900)
  send('pointermove', 600)
  assert.equal(view.yaw, 108)
  send('pointerup', 300)
  send('pointermove', 100)
  assert.equal(view.yaw, -144)
})
