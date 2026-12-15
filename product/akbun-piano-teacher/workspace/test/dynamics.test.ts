import assert from 'node:assert/strict'
import test from 'node:test'
import { attack, levels, scoreVelocity } from '../src/core/dynamics.ts'
import { midiToScore } from '../src/core/midi-file.ts'
import { writeMusicXml } from '../src/core/musicxml.ts'
import { parseNotationSystem } from '../src/core/notation.ts'
import { buildTimeline } from '../src/core/timeline.ts'
import { parseMusicXmlText } from '../src/main/library.ts'
import { exampleStudy } from '../src/renderer/study.ts'

test('crescendo and diminuendo reach the written levels, including after XML round trip', () => {
  const { musicxml } = exampleStudy()
  const score = parseMusicXmlText(musicxml, 'example')
  const at = scoreVelocity(score.measures)
  const bar = (index: number) => at(score.measures[index].startTick)
  assert.equal(bar(0), levels.p)
  assert.equal(bar(2), levels.p)
  assert.equal(bar(3), (levels.p + levels.f) / 2)
  assert.equal(bar(4), levels.f)
  assert.equal(bar(7), levels.mp)
  assert.ok(at(score.measures[6].startTick + 960)! < levels.f)
})

test('automatic dynamics emphasize strong beats and the highest upper staff note only without a written velocity', () => {
  const { score } = exampleStudy()
  for (const measure of score.measures) delete measure.dynamics
  const [bass, middle, melody, offbeat] = buildTimeline(score).notes
  assert.ok(attack(melody, 'auto') > attack(middle, 'auto'))
  assert.ok(attack(bass, 'auto') > attack(offbeat, 'auto'))
  assert.equal(attack(melody, 'score'), 0.7)
  melody.velocity = 0.25
  assert.equal(attack(melody, 'auto'), 0.25)
  assert.equal(attack(melody, 'score'), 0.25)
  assert.equal(attack(melody, 'even'), 0.7)
})

test('sound and note velocities override symbols, honor offsets, and remain separate within a chord', () => {
  const score = parseMusicXmlText(`<score-partwise><part id="P1"><measure number="1">
    <attributes><divisions>2</divisions></attributes>
    <direction><direction-type><dynamics><p/></dynamics></direction-type></direction>
    <direction><direction-type><dynamics><ff/></dynamics></direction-type><offset>2</offset><sound dynamics="100"/></direction>
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration></note>
    <note dynamics="50"><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration></note>
    <note><pitch><step>D</step><octave>4</octave></pitch><duration>6</duration></note>
  </measure></part></score-partwise>`, 'xml')
  for (const source of [score, parseMusicXmlText(writeMusicXml(score), 'copy')]) {
    const notes = buildTimeline(source).notes
    assert.deepEqual(notes.map((n) => n.velocity), [levels.p, 45 / 127, 90 / 127])
  }
})

test('MIDI chord velocities stay with their pitches after sorting', () => {
  const score = midiToScore({
    header: { ppq: 480, tempos: [], timeSignatures: [] },
    tracks: [{ notes: [
      { midi: 72, ticks: 0, durationTicks: 480, velocity: 0.85 },
      { midi: 64, ticks: 0, durationTicks: 480, velocity: 0.42 },
    ] }],
  }, 'midi', 'study')
  assert.deepEqual(buildTimeline(score).notes.map((n) => n.velocity), [0.42, 0.85])
})

test('photo notation reads only supported dynamics and offsets in quarter notes', () => {
  const parsed = parseNotationSystem({ measureCount: 1, measures: [{
    number: 1, attributes: ['dynamic:mp:0', 'dynamic:diminuendo:1', 'dynamic:stop:3'],
    staves: { 1: { 1: 'C4/w' } },
  }] })
  assert.deepEqual(parsed.issues, [])
  const at = scoreVelocity(parsed.measures)
  assert.equal(at(480), levels.mp)
  assert.ok(at(1440)! < at(960)!)
})
