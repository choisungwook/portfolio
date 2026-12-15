import type { Measure, NoteEvent, TimelineNote } from './model.ts'

export const levels = { ppp: 0.22, pp: 0.3, p: 0.4, mp: 0.51, mf: 0.62, f: 0.74, ff: 0.87, fff: 1 }
export type Level = keyof typeof levels
export type Dynamic = { offset: number; level?: Level; velocity?: number; wedge?: 'crescendo' | 'diminuendo' | 'stop' }
export type DynamicsMode = 'auto' | 'score' | 'even'

export function isLevel(name: string): name is Level {
  return Object.hasOwn(levels, name)
}

export function nearestLevel(value: number): Level {
  const names = Object.keys(levels) as Level[]
  return names.reduce((a, b) => Math.abs(levels[a] - value) <= Math.abs(levels[b] - value) ? a : b)
}

export function attack(note: TimelineNote, mode: DynamicsMode): number {
  if (mode === 'even') return 0.7
  return note.velocity ?? (mode === 'auto' ? note.suggestedVelocity : undefined) ?? 0.7
}

export function estimate(event: NoteEvent, measure: Measure, index: number, tpq: number): number {
  const beat = (event.startTick - measure.startTick) / (tpq * 4 / measure.time.beatType)
  const accent = beat === 0 ? 0.11 : Number.isInteger(beat) ? 0.045 : -0.035
  const topVoice = event.staff === 1 && event.pitches.every((p) => p.midi <= event.pitches[index].midi)
  const melody = topVoice ? 0.66 : 0.48
  const sustain = event.durationTick >= tpq ? 0.05 : 0
  return melody + accent + sustain
}

// Resolve directions in written score time, so repeats and seeking give the same attack.
export function scoreVelocity(measures: Measure[]): (tick: number) => number | undefined {
  const marks = measures.flatMap((m) => (m.dynamics ?? []).map((d) => ({
    tick: m.startTick + d.offset, value: d.velocity ?? (d.level && levels[d.level]), wedge: d.wedge,
  }))).sort((a, b) => a.tick - b.tick)
  const points: { tick: number; value: number; ramp?: boolean }[] = []
  let start: { tick: number; change: number } | undefined
  for (const mark of marks) {
    if (start && mark.wedge === 'stop' && mark.tick > start.tick) {
      const from = points.at(-1)!
      const end = marks.find((m) => m.tick === mark.tick && m.value !== undefined)
      if (from.tick < mark.tick) {
        from.ramp = true
        points.push({ tick: mark.tick, value: end?.value ?? Math.min(1, Math.max(0.15, from.value + start.change)) })
      }
      start = undefined
    }
    if (mark.value !== undefined) {
      if (start && mark.tick > start.tick) {
        points.at(-1)!.ramp = true
        start = undefined
      }
      points.push({ tick: mark.tick, value: mark.value })
    }
    if (mark.wedge === 'crescendo' || mark.wedge === 'diminuendo') {
      start = { tick: mark.tick, change: mark.wedge === 'crescendo' ? 0.22 : -0.22 }
      points.push({ tick: mark.tick, value: points.at(-1)?.value ?? levels.mf })
    }
  }
  return (tick) => {
    const i = points.findLastIndex((p) => p.tick <= tick)
    const point = points[i]
    if (!point?.ramp) return point?.value
    const next = points[i + 1]
    return point.value + (next.value - point.value) * (tick - point.tick) / (next.tick - point.tick)
  }
}
