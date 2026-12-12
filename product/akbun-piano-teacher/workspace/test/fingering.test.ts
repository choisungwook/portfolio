import assert from 'node:assert/strict'
import test from 'node:test'
import { suggestFingering, unifyPatterns } from '../src/core/fingering.ts'
import type { Hand, TimelineNote } from '../src/core/model.ts'

const note = (startMs: number, pitch: number, hand: Hand, finger?: number): TimelineNote => ({
  eventId: `${startMs}-${pitch}`, playIndex: 0, measure: 1, tick: 0, pitch, startMs, durationMs: 500, hand, ...(finger ? { finger } : {}),
})

const timed = (startMs: number, durationMs: number, pitch: number, hand: Hand): TimelineNote => ({ ...note(startMs, pitch, hand), durationMs })

test('a left-hand open fifth, block or broken, is 5 on the bottom and 1 on top', () => {
  const block = [note(0, 48, 'L'), note(0, 55, 'L')]
  suggestFingering(block)
  assert.deepEqual(block.map((n) => n.finger), [5, 1])
  const broken = [0, 1, 2, 3].flatMap((bar) => [timed(bar * 1000, 125, 48, 'L'), timed(bar * 1000 + 125, 125, 55, 'L')])
  suggestFingering(broken)
  assert.deepEqual(broken.map((n) => n.finger), [5, 1, 5, 1, 5, 1, 5, 1])
})

const legato = (pitches: number[], hand: Hand) => pitches.map((p, i) => timed(i * 250, 250, p, hand))

test('a C major scale over an octave takes the standard fingering in both hands and both directions', () => {
  const up = [60, 62, 64, 65, 67, 69, 71, 72]
  const cases: [number[], Hand, number[]][] = [
    [up, 'R', [1, 2, 3, 1, 2, 3, 4, 5]],
    [[...up].reverse(), 'R', [5, 4, 3, 2, 1, 3, 2, 1]],
    [up.map((p) => p - 12), 'L', [5, 4, 3, 2, 1, 3, 2, 1]],
    [up.map((p) => p - 12).reverse(), 'L', [1, 2, 3, 1, 2, 3, 4, 5]],
  ]
  for (const [pitches, hand, want] of cases) {
    const notes = legato(pitches, hand)
    suggestFingering(notes)
    assert.deepEqual(notes.map((n) => n.finger), want, `${hand} ${pitches}`)
  }
})

test('a legato line never plays two different keys in a row with the same finger', () => {
  // A melody that turns around, steps and leaps a sixth, as accompaniment figures do.
  const line = [60, 62, 64, 62, 60, 64, 67, 65, 64, 62, 60, 69, 67, 65, 64, 62, 60, 59, 60]
  const notes = legato(line, 'R')
  suggestFingering(notes)
  for (let i = 1; i < notes.length; i++) {
    if (notes[i].pitch !== notes[i - 1].pitch) assert.notEqual(notes[i].finger, notes[i - 1].finger, `notes ${i - 1}-${i}: ${notes.map((n) => n.finger)}`)
  }
})

test('a right-hand five-note scale in place gets 1 to 5', () => {
  const notes = [60, 62, 64, 65, 67].map((p, i) => note(i * 500, p, 'R'))
  suggestFingering(notes)
  assert.deepEqual(notes.map((n) => n.finger), [1, 2, 3, 4, 5])
})

test('printed fingering is kept and moves the hand for the notes around it', () => {
  const notes = [note(0, 67, 'R', 1), note(500, 69, 'R'), note(1000, 71, 'R')]
  suggestFingering(notes)
  assert.deepEqual(notes.map((n) => n.finger), [1, 2, 3])
})

test('fingers in a chord stay in order and never repeat, even for an octave', () => {
  const notes = [note(0, 60, 'R'), note(0, 64, 'R'), note(0, 72, 'R')]
  suggestFingering(notes)
  const fingers = notes.map((n) => n.finger!)
  assert.equal(new Set(fingers).size, 3)
  assert.deepEqual([...fingers].sort(), fingers)
  assert.equal(fingers[0], 1)
  assert.equal(fingers[2], 5)
})


test('treble accompaniment far under a held melody goes to the free left hand', () => {
  // Left hand strikes C3+G3 and lets go; the treble staff holds G5 while 16ths start on C4, a twelfth below.
  const notes = [timed(0, 125, 48, 'L'), timed(0, 125, 55, 'L'), timed(0, 2000, 79, 'R'), timed(250, 125, 60, 'R'), timed(375, 125, 62, 'R')]
  suggestFingering(notes)
  assert.deepEqual(notes.map((n) => n.hand), ['L', 'L', 'R', 'L', 'L'])
})

test('a note out of reach stays in its hand, unfingered, when the other hand is busy', () => {
  // Left hand holds C2+C3 through the bar, so C4 cannot move there either.
  const notes = [timed(0, 2000, 36, 'L'), timed(0, 2000, 48, 'L'), timed(0, 2000, 79, 'R'), timed(250, 125, 60, 'R')]
  suggestFingering(notes)
  assert.equal(notes[3].hand, 'R')
  assert.equal(notes[3].finger, undefined)
  assert.ok(notes[2].finger)
})

test('every hand holds at most an octave of fingered notes at any moment', () => {
  const notes = [timed(0, 2000, 79, 'R'), timed(0, 500, 60, 'R'), timed(500, 500, 64, 'R'), timed(0, 2000, 36, 'L'), timed(0, 2000, 48, 'L')]
  suggestFingering(notes)
  for (const t of [0, 500]) {
    for (const hand of ['R', 'L'] as Hand[]) {
      const pitches = notes.filter((n) => n.hand === hand && n.finger && n.startMs <= t && t < n.startMs + n.durationMs).map((n) => n.pitch)
      if (pitches.length > 1) assert.ok(Math.max(...pitches) - Math.min(...pitches) <= 12, `${hand} at ${t}: ${pitches}`)
    }
  }
})

test('a held note never moves, and a new note out of its reach gets no finger', () => {
  // Right hand holds C4; G5 comes a twelfth above while the left hand is busy. C4 keeps its hand and finger.
  const notes = [timed(0, 2000, 36, 'L'), timed(0, 2000, 48, 'L'), timed(0, 2000, 60, 'R'), timed(250, 500, 79, 'R')]
  suggestFingering(notes)
  assert.deepEqual(notes.map((n) => n.hand), ['L', 'L', 'R', 'R'])
  assert.ok(notes[2].finger)
  assert.equal(notes[3].finger, undefined)
})

test('with the pedal down the left hand lets go of a struck bass to play the figure above it', () => {
  // Left hand strikes C2+C3 for the bar; the right hand holds C6 then B5 and runs a figure from E4 an octave and more below.
  const figure = [64, 67, 74, 72].map((p, i) => timed(150 * (i + 1), 150, p, 'R'))
  const make = () => [timed(0, 2400, 36, 'L'), timed(0, 2400, 48, 'L'), timed(0, 600, 84, 'R'), timed(600, 600, 83, 'R'), ...figure.map((n) => ({ ...n }))]
  const held = make()
  suggestFingering(held)
  assert.ok(held.slice(4).every((n) => n.hand === 'R'), 'without the pedal the bass is held and the figure stays up')
  const pedaled = make()
  suggestFingering(pedaled, true)
  assert.deepEqual(pedaled.slice(4).map((n) => n.hand), ['L', 'L', 'L', 'L'])
  assert.ok(pedaled.every((n) => n.finger), pedaled.map((n) => `${n.pitch}:${n.finger}`).join(' '))
  assert.equal(pedaled[0].releaseMs, 150, 'the bass is let go when the figure starts')
  assert.equal(held[0].releaseMs, undefined)
})

test('copies of one figure take the fingering most of them use, unless a neighbor still holds that finger', () => {
  // Three half-measure copies of E3 G3 B3 C4; the first was fingered differently. A fourth copy has its 5 still busy
  // on a key held from before, so it keeps its own fingering.
  const fig = (at: number, fingers: number[]) => [52, 55, 59, 60].map((p, i) => ({ ...timed(at + i * 250, 250, p, 'L'), finger: fingers[i] }))
  const a = fig(0, [3, 2, 1, 3]), b = fig(1000, [5, 3, 2, 1]), c = fig(2000, [5, 3, 2, 1])
  const held = { ...timed(3900, 400, 40, 'L'), finger: 5 }
  const d = fig(4000, [4, 3, 2, 1])
  unifyPatterns([...a, ...b, ...c, held, ...d], [0, 2000, 4000, 6000])
  assert.deepEqual(a.map((n) => n.finger), [5, 3, 2, 1])
  assert.deepEqual(d.map((n) => n.finger), [4, 3, 2, 1])
})

test('with the pedal down the left hand plays the bass on the beat and jumps to take the first note of its figure', () => {
  // Bass C2+C3 for the bar, melody D6 above, and a figure in the treble staff that starts on D5 with the bass and the
  // melody and runs on from E4. The figure is the left hand's; its first note comes a 32nd late after the jump.
  const make = () => [
    timed(0, 2400, 36, 'L'), timed(0, 2400, 48, 'L'), timed(0, 600, 86, 'R'),
    ...[74, 64, 67, 74].map((p, i) => ({ ...timed(i * 150, 150, p, 'R'), line: '1.2' })),
  ]
  const pedaled = make()
  suggestFingering(pedaled, true)
  const first = pedaled[3]
  assert.deepEqual([first.hand, first.startMs, first.durationMs], ['L', 50, 100])
  assert.ok(pedaled.slice(4).every((n) => n.hand === 'L'), 'the rest of the figure is in the left hand')
  assert.equal(pedaled[0].releaseMs, 50)
  assert.equal(pedaled[2].hand, 'R', 'the right hand keeps the melody')
  const held = make()
  suggestFingering(held)
  assert.deepEqual([held[3].hand, held[3].startMs], ['R', 0], 'without the pedal nothing moves')
})

test('with the pedal down a run too far under a held melody note goes to the left hand after its bass', () => {
  // Final bar: bass C2+C3 and melody C6 held, with a quick run C4 D4 E4 two octaves under the melody.
  const make = () => [
    timed(0, 2400, 36, 'L'), timed(0, 2400, 48, 'L'), timed(0, 2400, 84, 'R'),
    ...[60, 62, 64].map((p, i) => ({ ...timed(i * 75, i === 2 ? 2250 : 75, p, 'R'), line: '1.2' })),
  ]
  const notes = make()
  suggestFingering(notes, true)
  assert.deepEqual(notes.slice(3).map((n) => n.hand), ['L', 'L', 'L'])
  assert.ok(notes.every((n) => n.finger), notes.map((n) => `${n.pitch}:${n.finger}`).join(' '))
  assert.deepEqual(notes.slice(3).map((n) => n.finger), [3, 2, 1])
})

test('a figure the left hand plays with its bass later is the left hand\'s in the introduction too', () => {
  // Intro bar: bass C3 G3 in the left hand, then C4 D4 E4 in the treble staff with nothing else in the right hand.
  // Later bar: the same bass and figure, now under a melody, where the left hand already plays the figure.
  const bar = (at: number, figureHand: Hand) => [
    timed(at, 150, 48, 'L'), timed(at + 150, 150, 55, 'L'),
    ...[60, 62, 64].map((p, i) => timed(at + 300 + i * 150, 150, p, figureHand)),
  ]
  const intro = bar(0, 'R')
  const later = [...bar(2000, 'L'), timed(2000, 1800, 76, 'R')]
  const lonely = [timed(4300, 150, 67, 'R'), timed(4450, 150, 69, 'R')] // a right-hand line with no left-hand copy
  suggestFingering([...intro, ...later, ...lonely], false, [0, 2000, 4000])
  assert.deepEqual(intro.map((n) => n.hand), ['L', 'L', 'L', 'L', 'L'])
  assert.deepEqual(intro.map((n) => n.finger), later.slice(0, 5).map((n) => n.finger), 'the same shape as the later bar')
  assert.deepEqual(lonely.map((n) => n.hand), ['R', 'R'])
})
