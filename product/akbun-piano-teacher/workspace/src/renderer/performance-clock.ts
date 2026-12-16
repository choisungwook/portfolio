import type { Hand, TimelineNote } from '../core/model.ts'
import { fullRange, keys } from './key-layout.ts'
import { arrivalLead, isolatedTravelTime, LEAP, palmCenter } from './travel.ts'

type Landing = { ms: number; x: number; chord: boolean }
type Segment = { score: number; real: number; rate: number }
type Edge = { ms: number; hand: Hand; rate: number }
const keyX = new Map(keys.map((k) => [k.pitch, k.center - fullRange.end / 2]))

function landings(notes: TimelineNote[], hand: Hand): Landing[] {
  const sorted = notes.filter((n) => n.hand === hand && n.finger && keyX.has(n.pitch)).sort((a, b) => a.startMs - b.startMs)
  const result: Landing[] = []
  for (let i = 0; i < sorted.length;) {
    const ms = sorted[i].startMs
    const chord = []
    while (i < sorted.length && sorted[i].startMs < ms + 1) {
      const n = sorted[i++]
      chord.push({ f: n.finger! - 1, key: { x: keyX.get(n.pitch)! } })
    }
    result.push({ ms, chord: chord.length > 1, x: palmCenter(chord, hand === 'R' ? 1 : -1) })
  }
  return result
}

function segmentAt(segments: Segment[], field: 'score' | 'real', ms: number) {
  let lo = 0
  let hi = segments.length
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (segments[mid][field] <= ms) lo = mid
    else hi = mid
  }
  return segments[lo]
}

export class PerformanceClock {
  private segments: Segment[]
  private paths = new Map<Hand, Landing[]>()

  constructor(scale: number, notes: TimelineNote[] = [], hands: Hand[] = []) {
    const edges: Edge[] = []
    for (const hand of hands) {
      const path = landings(notes, hand)
      this.paths.set(hand, path)
      for (let i = 1; i < path.length; i++) {
        const from = path[i - 1]
        const to = path[i]
        const distance = Math.abs(to.x - from.x)
        if (distance <= LEAP) continue
        // A fingertip can stay on its key as the wrist starts moving and reach the
        // next key during braking. Reserve full braking time for a change of direction.
        const before = path[i - 2]
        const after = path[i + 1]
        const isolated = !from.chord && !to.chord && (!before || before.x === from.x) && (!after || after.x === to.x)
        const required = isolated ? isolatedTravelTime(distance) : arrivalLead(distance) + (from.chord ? 38 : 0)
        const rate = (to.ms - from.ms) / required
        if (rate >= scale) continue
        edges.push({ ms: from.ms, hand, rate }, { ms: to.ms, hand, rate: scale })
      }
    }
    // Both hands share one clock. Overlapping leaps use the slower rate once.
    const rates = { L: scale, R: scale }
    this.segments = [{ score: 0, real: 0, rate: scale }]
    for (const { ms, hand, rate } of edges.sort((a, b) => a.ms - b.ms)) {
      rates[hand] = rate
      const prev = this.segments.at(-1)!
      const real = prev.real + (ms - prev.score) / prev.rate
      this.segments.push({ score: ms, real, rate: Math.min(rates.L, rates.R) })
    }
  }

  afterScheduled(previous: PerformanceClock, boundary: number): PerformanceClock {
    const real = previous.realMs(boundary)
    const offset = real - this.realMs(boundary)
    const clock = new PerformanceClock(1)
    clock.paths = this.paths
    clock.segments = [
      ...previous.segments.filter((s) => s.score < boundary),
      { score: boundary, real, rate: this.rateAt(boundary) },
      ...this.segments.filter((s) => s.score > boundary).map((s) => ({ ...s, real: s.real + offset })),
    ]
    return clock
  }

  realMs(scoreMs: number): number {
    const s = segmentAt(this.segments, 'score', scoreMs)
    return s.real + (scoreMs - s.score) / s.rate
  }

  scoreMs(realMs: number): number {
    const s = segmentAt(this.segments, 'real', realMs)
    return s.score + (realMs - s.real) * s.rate
  }

  rateAt(scoreMs: number): number {
    return segmentAt(this.segments, 'score', scoreMs).rate
  }

  leadIn(start: number, end: number, positions: Partial<Record<Hand, number>>): number {
    let lead = 0
    for (const [hand, path] of this.paths) {
      const first = path.find((n) => n.ms >= start && n.ms < end)
      const x = positions[hand]
      if (!first || x === undefined || !Number.isFinite(x)) continue
      const distance = Math.abs(first.x - x)
      if (distance > LEAP) lead = Math.max(lead, arrivalLead(distance) - (this.realMs(first.ms) - this.realMs(start)))
    }
    return lead
  }
}
