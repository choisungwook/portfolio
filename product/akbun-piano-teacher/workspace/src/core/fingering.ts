// Suggests a finger for every timeline note the score leaves unfingered, so the score, the keyboard and the 3D hands
// can show a number on each note. Printed fingering always wins. splitHands first gives notes a hand cannot reach to
// the other hand when it is free; then each hand's fingering is the cheapest path through its onsets under the rules a
// pianist fingers by (see COMFORT and pairCost), which favor playing connected notes legato.

import type { Hand, TimelineNote } from './model.ts'
import { isBlackKey } from './pitch.ts'

// Position on the keyboard in white-key steps; a black key sits halfway between its neighbors.
export function keyPosition(midi: number): number {
  let whites = 0
  for (let p = 0; p < midi; p++) if (!isBlackKey(p)) whites += 1
  return isBlackKey(midi) ? whites - 0.5 : whites
}

// Widest a beginner's hand holds at once, thumb to little finger, in white-key steps: one octave.
export const REACH = 7
const HELD_REACH = 5
const STRIKE_MS = 100

// Fingering counts a key as held only until the hand lets go of it (releaseMs); the pedal keeps it sounding after that.
const endMs = (n: TimelineNote) => Math.min(n.startMs + n.durationMs, n.releaseMs ?? Infinity)
const spanOf = (notes: TimelineNote[]) => {
  const ps = notes.map((n) => keyPosition(n.pitch))
  return Math.max(...ps) - Math.min(...ps)
}

// The staff a note is printed on is not always the hand that plays it: a melody and its accompaniment often share the
// treble staff while the left hand rests. At every onset, when the notes one hand holds would span more than REACH,
// the notes starting there on the far side (the low ones of the right hand, the high ones of the left) go to the other
// hand if that hand stays within REACH for as long as they sound. Held notes and printed fingering stay put.
// ponytail: greedy per onset, O(onsets × notes) in the fit check; sweep with an interval index if long scores lag.
// A figure stays in one hand: once some of its notes moved, the notes that carry the same line on (starting as a moved
// note ends, within a fifth of it, not the outer note of their hand) follow them when the other hand can reach them.
export function splitHands(notes: TimelineNote[], pedal = false): void {
  if (pedal) jumpAfterBass(notes)
  const sorted = [...notes].sort((a, b) => a.startMs - b.startMs)
  let active: TimelineNote[] = []
  const moved: TimelineNote[] = []
  for (let i = 0; i < sorted.length; ) {
    const t = sorted[i].startMs
    let j = i
    while (j < sorted.length && sorted[j].startMs - t < 1) j++
    active = active.filter((n) => endMs(n) > t + 1).concat(sorted.slice(i, j))
    i = j
    for (const hand of ['R', 'L'] as Hand[]) {
      const dir = hand === 'R' ? 1 : -1
      const mine = active.filter((n) => n.hand === hand && endMs(n) > t + 1)
      if (mine.length < 2) continue
      // Keep the outer side (top of the right hand, bottom of the left) and measure reach from there. Under a held
      // melody note a running voice already strains the hand past a sixth (5 on the melody, 3 a sixth below), so it
      // goes to the free hand from there; notes struck together keep the full octave.
      const top = mine.reduce((a, b) => (dir * keyPosition(b.pitch) > dir * keyPosition(a.pitch) ? b : a))
      const outer = dir * keyPosition(top.pitch)
      const limit = top.startMs < t - 1 ? HELD_REACH : REACH
      const far = mine.filter((n) => Math.abs(n.startMs - t) < 1 && !n.finger && outer - dir * keyPosition(n.pitch) > limit)
      if (!far.length) continue
      move(far, hand)
    }
    for (const hand of ['R', 'L'] as Hand[]) {
      const dir = hand === 'R' ? 1 : -1
      const mine = active.filter((n) => n.hand === hand && endMs(n) > t + 1)
      if (mine.length < 2) continue
      const outer = Math.max(...mine.map((n) => dir * keyPosition(n.pitch)))
      const other: Hand = hand === 'R' ? 'L' : 'R'
      const line = mine.filter(
        (n) =>
          Math.abs(n.startMs - t) < 1 &&
          !n.finger &&
          dir * keyPosition(n.pitch) < outer &&
          moved.some((m) => m.hand === other && Math.abs(endMs(m) - t) < 40 && Math.abs(m.pitch - n.pitch) <= 7),
      )
      if (line.length) move(line, hand)
    }
  }
  if (pedal) jumpAfterBass(notes)

  function move(group: TimelineNote[], hand: Hand): void {
    const other: Hand = hand === 'R' ? 'L' : 'R'
    const start = Math.min(...group.map((n) => n.startMs))
    const end = Math.max(...group.map(endMs))
    let theirs = notes.filter((n) => n.hand === other && n.startMs < end - 1 && endMs(n) > start + 1)
    if (spanOf([...theirs, ...group]) > REACH) {
      // With the pedal down a pianist strikes a long bass note and takes the hand away to play above it. Notes the
      // other hand struck at least STRIKE_MS earlier can be let go that way; notes struck together with these cannot.
      const struck = theirs.filter((n) => n.startMs < start - STRIKE_MS)
      const rest = theirs.filter((n) => !struck.includes(n))
      if (!pedal || !struck.length || (rest.length && spanOf([...rest, ...group]) > REACH)) return
      for (const n of struck) n.releaseMs = start
      theirs = rest
    }
    for (const n of group) n.hand = other
    moved.push(...group)
  }
}

// Comfortable distances between two fingers of one hand, in semitones toward the little finger (negative is a
// crossing: thumb under or finger over). Per pair: [practical min, comfortable min, relaxed min, relaxed max,
// comfortable max, practical max], the span table pianists' fingering is usually measured against (Parncutt et al.).
const COMFORT: Record<string, number[]> = {
  '1-2': [-5, -3, 1, 5, 8, 10],
  '1-3': [-4, -2, 3, 7, 10, 12],
  '1-4': [-3, -1, 5, 9, 12, 14],
  '1-5': [-1, 1, 7, 10, 13, 15],
  '2-3': [1, 1, 1, 2, 3, 5],
  '2-4': [1, 1, 3, 4, 5, 7],
  '2-5': [2, 2, 5, 6, 8, 10],
  '3-4': [1, 1, 1, 2, 2, 4],
  '3-5': [1, 1, 3, 4, 5, 7],
  '4-5': [1, 1, 1, 2, 3, 5],
}

type Fingered = { pitch: number; finger: number }

// Effort of playing b right after (or together with) a in one hand. dir is 1 for the right hand, -1 for the left, so
// a positive distance always runs from thumb toward little finger. Same finger on another key cannot be connected.
function pairCost(a: Fingered, b: Fingered, dir: number, spanOnly = false): number {
  if (a.finger === b.finger) return a.pitch === b.pitch ? 0 : SAME_FINGER
  let [f1, f2, d] = [a.finger, b.finger, dir * (b.pitch - a.pitch)]
  if (f1 > f2) [f1, f2, d] = [f2, f1, -d]
  const [minPrac, minComf, minRel, maxRel, maxComf, maxPrac] = COMFORT[`${f1}-${f2}`]
  let cost = 0
  if (d < minPrac || d > maxPrac) cost += IMPRACTICAL + 2 * Math.max(minPrac - d, d - maxPrac)
  if (d < minComf) cost += 2 * (minComf - d)
  if (d > maxComf) cost += 2 * (d - maxComf)
  if (spanOnly) return cost
  // Without a crossing the hand prefers its natural position, one finger per white key (a fifth is 1-5, a third 1-3).
  if (d > 0) cost += 0.75 * Math.abs(f2 - f1 - Math.min(4, Math.abs(keyPosition(b.pitch) - keyPosition(a.pitch))))
  if (d < minRel) cost += (f1 === 1 ? 2 : 1) * (minRel - d)
  if (d > maxRel) cost += (f1 === 1 ? 1 : 2) * (d - maxRel)
  // 3 and 4 move together badly, worse with 3 on a white key and 4 on a black one.
  if (f1 === 3 && f2 === 4) cost += 1 + (a.finger === 3 ? Number(!isBlackKey(a.pitch) && isBlackKey(b.pitch)) : Number(!isBlackKey(b.pitch) && isBlackKey(a.pitch)))
  // A thumb crossing is easiest between keys of the same color, hardest with the thumb on black under a white key.
  if (f1 === 1 && d < 0) {
    const thumb = a.finger === 1 ? a.pitch : b.pitch
    const other = a.finger === 1 ? b.pitch : a.pitch
    cost += isBlackKey(thumb) && !isBlackKey(other) ? 3 : isBlackKey(thumb) === isBlackKey(other) ? 1 : 0
  }
  return cost
}

const SAME_FINGER = 10
const IMPRACTICAL = 10
const JUMP = 8

// Effort of one finger on one key: the thumb and little finger sit badly on black keys, and 4 and 5 are weak for a
// melody note (holding the outside of a chord is what they are for, so chords skip that).
function fingerCost(n: Fingered, inChord: boolean): number {
  return (!inChord && n.finger >= 4 ? 1 : 0) + (isBlackKey(n.pitch) ? (n.finger === 1 ? 2 : n.finger === 5 ? 1 : 0) : 0)
}



// Every way to finger k notes ordered thumb side first: strictly increasing fingers, printed ones fixed.
function options(notes: TimelineNote[]): number[][] {
  const out: number[][] = []
  const walk = (k: number, from: number, acc: number[]) => {
    if (k === notes.length) return void out.push(acc)
    for (let f = from; f <= 5 - (notes.length - k - 1); f++) if (!notes[k].finger || notes[k].finger === f) walk(k + 1, f + 1, [...acc, f])
  }
  walk(0, 1, [])
  return out.length ? out : [notes.map((n, k) => n.finger ?? Math.min(5, k + 1))]
}

type Group = { notes: TimelineNote[]; t: number; end: number }

// A figure that has moved to the left hand still starts each bar in the right hand when its first note is struck with
// the bass: one hand cannot strike the bass and a note two octaves up at once. With the pedal down a pianist plays the
// bass on the beat and jumps, so the figure's first note comes a 32nd late in the left hand and the right hand keeps
// only the melody. This applies when the note sits under a right-hand melody note struck with it, the next note of its
// line is already in the left hand or the note lies beyond the right hand's reach from the melody, and every left-hand
// note struck with it is a long bass the pedal can hold. It runs before the reach split too, so the notes that follow
// an unreachable first note can join the left hand once the bass is let go.
// ponytail: the jump is a fixed third of the note; a real player's jump time varies with the distance.
function jumpAfterBass(notes: TimelineNote[]): void {
  const at = (t: number, hand: Hand) => notes.filter((m) => m.hand === hand && Math.abs(m.startMs - t) < 1)
  for (const n of notes) {
    if (n.hand !== 'R' || n.finger || !n.line) continue
    const t = n.startMs
    const next = notes.filter((m) => m.line === n.line && m.startMs > t + 1).reduce<TimelineNote | null>((a, b) => (!a || b.startMs < a.startMs ? b : a), null)
    const bass = at(t, 'L')
    const above = at(t, 'R').filter((m) => m.pitch > n.pitch)
    if (!above.length || !bass.length) continue
    // Too far under the melody for the right hand to take at all (a final chord with a run below it).
    const unreachable = Math.max(...above.map((m) => keyPosition(m.pitch))) - keyPosition(n.pitch) > REACH
    if (next?.hand !== 'L' && !unreachable) continue
    if (bass.some((b) => b.durationMs < 4 * n.durationMs)) continue
    const jump = n.durationMs / 3
    n.startMs += jump
    n.durationMs -= jump
    n.hand = 'L'
    for (const b of bass) b.releaseMs = n.startMs
  }
}

// With the pedal down the hand may let go of a long bass note to play above it; without it the note must be held.
// measureStarts (the ms each played measure starts) lets repeated patterns share one fingering; see unifyPatterns.
export function suggestFingering(notes: TimelineNote[], pedal = false, measureStarts: number[] = []): void {
  const printed = new Set(notes.filter((n) => n.finger))
  splitHands(notes, pedal)
  followLeftCopies(notes, measureStarts)
  for (const hand of ['R', 'L'] as Hand[]) {
    const dir = hand === 'R' ? 1 : -1
    const groups: Group[] = []
    const mine = notes.filter((n) => n.hand === hand).sort((a, b) => a.startMs - b.startMs)
    let held: TimelineNote[] = []
    for (let i = 0; i < mine.length; ) {
      const t = mine[i].startMs
      let j = i
      while (j < mine.length && Math.abs(mine[j].startMs - t) < 1) j++
      // Thumb side first: ascending for the right hand, descending for the left.
      let group = mine.slice(i, j).sort((a, b) => (a.pitch - b.pitch) * dir)
      i = j
      // The hand keeps what it already holds. New notes join from the outer side (the melody side, as in splitHands)
      // while everything held stays within an octave, five at most; the rest stay unfingered: the key lights, no finger.
      held = held.filter((n) => endMs(n) > t + 1)
      const kept: TimelineNote[] = []
      for (const n of [...group].reverse()) if (kept.length < 5 && (n.finger || spanOf([...held, ...kept, n]) <= REACH)) kept.push(n)
      group = group.filter((n) => kept.includes(n))
      if (!group.length) continue
      held.push(...group)
      groups.push({ notes: group, t, end: Math.max(...group.map(endMs)) })
    }
    fingerGroups(groups, dir)
  }
  unifyPatterns(notes, measureStarts, printed)
}

// Half-measure cell boundaries in ms, the unit repeated figures are compared in.
function cellEdges(notes: TimelineNote[], measureStarts: number[]): number[] {
  const end = Math.max(...notes.map((n) => n.startMs + n.durationMs))
  return measureStarts.flatMap((ms, i) => [ms, (ms + (measureStarts[i + 1] ?? end)) / 2]).concat(end)
}

// A figure the left hand plays together with its bass somewhere is played by the left hand wherever that same bass and
// figure come again, even where the right hand would be free to take it, as in an introduction before the melody
// enters: the hand keeps one shape from the first bar on instead of switching hands when the melody arrives. A cell's
// right-hand notes move when another cell's left hand holds all of this cell's left-hand notes plus them, at the same
// offsets, pitches and lengths, and the left hand can reach them from what it holds at the time.
export function followLeftCopies(notes: TimelineNote[], measureStarts: number[]): void {
  if (!measureStarts.length) return
  const edges = cellEdges(notes, measureStarts)
  const item = (n: TimelineNote, edge: number) => `${Math.round((n.startMs - edge) / 5)}:${n.pitch}:${Math.round(n.durationMs / 5)}`
  const cells = edges.slice(0, -1).map((edge, i) => ({ edge, notes: notes.filter((n) => n.startMs >= edge - 1 && n.startMs < edges[i + 1] - 1) }))
  const lefts = cells.map((c) => new Set(c.notes.filter((n) => n.hand === 'L').map((n) => item(n, c.edge))))
  cells.forEach((cell, i) => {
    const left = [...lefts[i]]
    if (left.length < 2) return
    const right = cell.notes.filter((n) => n.hand === 'R' && !n.finger)
    // The copy that explains the most of this cell's right-hand notes.
    let take: TimelineNote[] = []
    for (const [j, other] of lefts.entries()) {
      if (j === i || !left.every((k) => other.has(k))) continue
      const found = right.filter((n) => other.has(item(n, cell.edge)))
      if (found.length > take.length) take = found
    }
    const reach = (n: TimelineNote) => spanOf([...notes.filter((m) => m.hand === 'L' && m.startMs < endMs(n) - 1 && endMs(m) > n.startMs + 1), n])
    if (take.length && take.every((n) => reach(n) <= REACH)) for (const n of take) n.hand = 'L'
  })
}

// A pianist learns a figure once and plays it the same way each time, while the search above can break a tie
// differently from one copy to the next. Cells are half measures; among cells of one hand with the same notes in the
// same rhythm, the fingering used most often (the first on a tie) goes to every copy whose neighbors still let it:
// no finger may be on another key of the same hand at the same moment, or on the key just before or after in its line. Cells with printed or missing fingers stay.
// ponytail: half-measure cells and ms offsets; a figure that starts mid-beat or a tempo change between copies is not matched.
export function unifyPatterns(notes: TimelineNote[], measureStarts: number[], printed = new Set<TimelineNote>()): void {
  if (!measureStarts.length) return
  const edges = cellEdges(notes, measureStarts)
  for (const hand of ['R', 'L'] as Hand[]) {
    const mine = notes.filter((n) => n.hand === hand)
    const copies = new Map<string, TimelineNote[][]>()
    for (let i = 0; i + 1 < edges.length; i++) {
      const cell = mine.filter((n) => n.startMs >= edges[i] - 1 && n.startMs < edges[i + 1] - 1).sort((a, b) => a.startMs - b.startMs || a.pitch - b.pitch)
      if (!cell.length || cell.some((n) => !n.finger || printed.has(n))) continue
      const key = cell.map((n) => `${Math.round((n.startMs - edges[i]) / 5)}:${n.pitch}:${Math.round(n.durationMs / 5)}`).join(' ')
      copies.set(key, [...(copies.get(key) ?? []), cell])
    }
    for (const cells of copies.values()) {
      const votes = new Map<string, number>()
      for (const c of cells) votes.set(c.map((n) => n.finger).join(), (votes.get(c.map((n) => n.finger).join()) ?? 0) + 1)
      const best = [...votes].reduce((a, b) => (b[1] > a[1] ? b : a))[0].split(',').map(Number)
      for (const cell of cells) {
        const clash = cell.some((n, k) =>
          mine.some(
            (m) =>
              !cell.includes(m) &&
              m.finger === best[k] &&
              m.pitch !== n.pitch &&
              // sounding together, or joined legato in one line
              ((m.startMs < endMs(n) - 1 && endMs(m) > n.startMs + 1) ||
                (m.line === n.line && (Math.abs(endMs(m) - n.startMs) < 40 || Math.abs(endMs(n) - m.startMs) < 40))),
          ),
        )
        if (!clash) cell.forEach((n, k) => (n.finger = best[k]))
      }
    }
  }
}

// Cheapest fingering through a hand's onsets (Viterbi). A state is the fingering of every key sounding at an onset,
// held keys included, so a note held under a running inner voice gets the finger that leaves the voice room (5 on the
// melody, 1-2-3 below it) rather than one fixed before the voice began. A move costs pairCost from the keys just let
// go (full when they join legato in one line, light when the hand lifts), the reach to every key still held, and a
// finger still holding a key cannot take another.
function fingerGroups(groups: Group[], dir: number): void {
  if (!groups.length) return
  type State = { cost: number; prev: string; fingers: Map<TimelineNote, number>; fs: number[] }
  const local = (g: Group, fs: number[]) => {
    let c = 0
    g.notes.forEach((n, k) => {
      c += fingerCost({ pitch: n.pitch, finger: fs[k] }, g.notes.length > 1)
      if (k) c += pairCost({ pitch: g.notes[k - 1].pitch, finger: fs[k - 1] }, { pitch: n.pitch, finger: fs[k] }, dir)
    })
    return c
  }
  const keyOf = (fingers: Map<TimelineNote, number>) => [...fingers].map(([n, f]) => `${n.eventId}:${n.pitch}:${f}`).join(' ')
  const rows: Map<string, State>[] = []
  groups.forEach((g, i) => {
    const row = new Map<string, State>()
    const prevRow = i ? rows[i - 1] : new Map<string, State>([['', { cost: 0, prev: '', fingers: new Map(), fs: [] }]])
    const prevGroup = i ? groups[i - 1] : null
    const legato = !!prevGroup && g.t - prevGroup.end < 40
    for (const [prevKey, p] of prevRow) {
      const held = [...p.fingers].filter(([n]) => endMs(n) > g.t + 1)
      const taken = new Set(held.map(([, f]) => f))
      for (const fs of options(g.notes)) {
        if (fs.some((f, k) => taken.has(f) && !held.some(([h, hf]) => hf === f && h.pitch === g.notes[k].pitch))) continue
        let c = p.cost + local(g, fs)
        g.notes.forEach((n, k) => {
          const b = { pitch: n.pitch, finger: fs[k] }
          for (const [h, f] of held) c += pairCost({ pitch: h.pitch, finger: f }, b, dir, true)
          prevGroup?.notes.forEach((m) => {
            if (endMs(m) > g.t + 1) return // still held: counted above
            const a = { pitch: m.pitch, finger: p.fingers.get(m)! }
            // A leap of more than an octave is a hand jump whatever the fingers, so it costs the same for all of them.
            const step = pairCost(a, b, dir)
            const move = Math.abs(b.pitch - a.pitch) > 12 ? Math.min(JUMP, step) : step
            // Legato only joins notes of one line; moving from the bass to an inner voice, the hand lifts.
            c += (legato && m.line === n.line ? move : Math.min(2, 0.3 * move)) / prevGroup.notes.length
          })
        })
        const fingers = new Map(held)
        g.notes.forEach((n, k) => fingers.set(n, fs[k]))
        const key = keyOf(fingers)
        const seen = row.get(key)
        if (!seen || c < seen.cost) row.set(key, { cost: c, prev: prevKey, fingers, fs })
      }
    }
    if (!row.size) {
      // Every fingering collides with a held key (more notes than free fingers): keep the cheapest prior path and
      // leave this onset unfingered rather than lose the whole hand.
      const [prevKey, p] = [...prevRow].reduce((a, b) => (b[1].cost < a[1].cost ? b : a))
      row.set(prevKey, { ...p, prev: prevKey, fs: [] })
    }
    rows.push(row)
  })
  let key = [...rows[rows.length - 1]].reduce((a, b) => (b[1].cost < a[1].cost ? b : a))[0]
  for (let i = rows.length - 1; i >= 0; i--) {
    const state = rows[i].get(key)!
    groups[i].notes.forEach((n, k) => {
      if (state.fs.length) n.finger = state.fs[k]
    })
    key = state.prev
  }
}
