import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { Group, Vector3 } from 'three'
import * as Tone from 'tone'
import type { Hand, TimelineNote } from '../src/core/model.ts'
import { radii } from '../src/renderer/finger.ts'
import { poseHand } from '../src/renderer/hand-pose.ts'
import { PerformanceClock } from '../src/renderer/performance-clock.ts'
import { TimelinePlayer } from '../src/renderer/player.ts'
import { arrivalLead, isolatedTravelTime } from '../src/renderer/travel.ts'

function note(hand: Hand, startMs: number, pitch: number, finger = 1): TimelineNote {
  return { hand, pitch, finger, startMs, durationMs: 150, eventId: String(pitch), playIndex: 0, measure: 1, tick: startMs }
}

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} should equal ${expected}`)
}

test('only a visible hand that needs more travel time slows the clock', () => {
  const notes = [note('R', 0, 60), note('R', 150, 69), note('R', 300, 69), note('L', 0, 36), note('L', 150, 60)]
  near(new PerformanceClock(1, notes, ['R']).realMs(600), 600)
  near(new PerformanceClock(1.5, notes).realMs(600), 400)
  near(new PerformanceClock(0.25, notes, ['L', 'R']).realMs(600), 2400)
  const clock = new PerformanceClock(1, notes, ['L', 'R'])
  near(clock.realMs(150), isolatedTravelTime(14))
  near(clock.rateAt(150), 1)
  near(clock.realMs(600) - clock.realMs(150), 450)
})

test('simultaneous leaps share time, chords use their finger positions, and score time round-trips', () => {
  const notes = [note('L', 100, 48), note('L', 200, 36), note('R', 100, 60), note('R', 200, 84), note('R', 200, 91, 5)]
  const clock = new PerformanceClock(1.5, notes.reverse(), ['R', 'L'])
  near(clock.realMs(200) - clock.realMs(100), arrivalLead(14))
  for (let t = 0; t <= 500; t += 5) near(clock.scoreMs(clock.realMs(t)), t)
  near(clock.rateAt(200), 1.5)
  near(clock.leadIn(100, 200, { R: -12.21 }), arrivalLead(12))
  near(clock.leadIn(201, 300, { R: -12.21 }), 0)
})

test('fast back-and-forth leaps land on each attack at different frame rates without snapping', () => {
  const notes = [48, 84, 48, 84, 48].map((pitch, i) => note('R', i * 50, pitch))
  const clock = new PerformanceClock(1.5, notes, ['R'])
  for (const dt of [8, 16, 33]) {
    const hand = { dir: 1, palm: new Group(), tips: radii.map(() => new Vector3()) }
    const contact = (i: number) => ({ f: 0, key: { x: i % 2 ? 21 : 0, black: false, press: 0.32 } })
    poseHand(hand, [contact(0)], [], 2.29, [], dt)
    let last = -1
    for (let t = 0; t < clock.realMs(200) + dt; t += dt) {
      const i = Math.min(4, Math.floor(clock.scoreMs(t) / 50))
      const target = contact(i).key.x + 2.29
      const untilMs = clock.realMs((i + 1) * 50) - t
      const ready = i < 4 ? [{ ...contact(i + 1), untilMs, phase: Math.max(0, 1 - untilMs / 170) }] : []
      const before = hand.palm.position.x
      poseHand(hand, [contact(i)], ready, target, [], dt)
      assert.ok(Math.abs(hand.palm.position.x - before) <= dt * 0.052 + 1e-6)
      if (i !== last) assert.ok(Math.abs(hand.palm.position.x - target) < 0.72)
      last = i
    }
    assert.equal(last, 4)
  }
})

function audioFrames(t: TestContext) {
  let time = 0
  t.mock.method(Tone.getContext(), 'immediate', () => time)
  t.mock.method(Tone.getContext(), 'now', () => time + 0.1)
  let tick: FrameRequestCallback = () => {}
  globalThis.requestAnimationFrame = (f) => { tick = f; return 1 }
  globalThis.cancelAnimationFrame = () => {}
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'requestAnimationFrame')
    Reflect.deleteProperty(globalThis, 'cancelAnimationFrame')
  })
  return (seconds: number) => {
    time = seconds
    tick(0)
  }
}

test('hiding hands keeps scheduled attacks and beats on the same clock until the scheduling boundary', (t) => {
  const frame = audioFrames(t)
  const notes = [note('R', 500, 60), note('R', 600, 96)]
  const player = new TimelinePlayer({
    notes, beats: [{ ms: 500, downbeat: true }], pedalUps: [], durationMs: 1200, measureStarts: [],
  })
  player.followPalms(() => ({}))
  player.setMetronome(true)
  player.play()
  frame(0.5)
  near(player.position, 350)
  const boundary = player['scheduledMs']
  assert.ok(boundary > 500 && boundary < 600)
  player.followPalms()
  near(player.untilMs(500), 150)
  assert.equal(player['nextBeat'], 1)
  near(player['scheduledMs'], boundary)
  frame(0.65)
  near(player.position, 500)
  frame(0.85)
  near(player.position, boundary + 100)
  near(player.tempo, 1)
  player.pause()
  player.seek(500)
  near(player.untilMs(600), 100)
})

test('loop changes exclude leaps across either boundary and restore them when disabled', () => {
  const player = new TimelinePlayer({
    notes: [note('R', 900, 60), note('R', 1000, 96)], beats: [], pedalUps: [], durationMs: 2000,
    measureStarts: [{ measure: 1, ms: 0, tick: 0 }, { measure: 2, ms: 1000, tick: 1000 }],
  })
  player.followPalms(() => ({}))
  player.seek(900)
  near(player.untilMs(1000), isolatedTravelTime(21))
  for (const measure of [1, 2]) {
    player.setLoop({ fromMeasure: measure, toMeasure: measure })
    near(player.untilMs(1000), 100)
  }
  player.setLoop(null)
  near(player.untilMs(1000), isolatedTravelTime(21))
})

test('the cursor and preparation countdown use the audible time across a leap and loop restart', (t) => {
  const frame = audioFrames(t)
  const notes = [note('R', 0, 60), note('R', 100, 84)]
  const player = new TimelinePlayer({ notes, beats: [], pedalUps: [], durationMs: 250, measureStarts: [{ measure: 1, tick: 0, ms: 0 }] })
  player.followPalms(() => ({ R: 13.79 }))
  player.setLoop({ fromMeasure: 1, toMeasure: 1 })
  player.play()
  near(player.untilMs(0), arrivalLead(14))
  assert.equal(player.activeNotes().length, 0)
  const landing = (arrivalLead(14) + isolatedTravelTime(14)) / 1000
  frame(landing - 0.001)
  near(player.untilMs(100), 1)
  assert.equal(player.activeNotes().at(-1)?.pitch, 60)
  frame(landing + 0.001)
  assert.equal(player.activeNotes().at(-1)?.pitch, 84)
  near(player.tempo, 1)
  frame(landing + 0.151)
  near(player.untilMs(0), arrivalLead(14))
  player.pause()
  player.followPalms()
  near(player.untilMs(100), 100)
})

test('the thumb and little finger open in flight and land inside both black keys of an octave', () => {
  const octave = [
    { f: 4, key: { x: -20, black: true, press: 0 } },
    { f: 0, key: { x: -13, black: true, press: 0 } },
  ]
  for (const dt of [8, 16, 33]) {
    const hand = { dir: -1, palm: new Group(), tips: radii.map(() => new Vector3()) }
    hand.palm.scale.x = -1
    const start = [{ f: 0, key: { x: 4.5, black: false, press: 0.32 } }]
    for (let remaining = 550; remaining > 0; remaining -= dt) {
      const ready = octave.map((n) => ({ ...n, untilMs: remaining, phase: Math.max(0, 1 - remaining / 170) }))
      poseHand(hand, start, ready, 2.21, [], dt)
    }
    const paths = poseHand(hand, octave, [], -16.79, [], dt)
    for (const { f, key } of octave) {
      const tip = hand.palm.localToWorld(paths[f].at(-1)!.clone())
      assert.ok(Math.abs(tip.x - key.x) < 0.295)
      assert.ok(tip.z <= 0.6)
    }
  }
})
