import { isBlackKey } from '../core/pitch.ts'
import type { TimelineNote } from '../core/model.ts'

export type KeyRange = { start: number; end: number }

const pitches = Array.from({ length: 88 }, (_, i) => 21 + i)
const whites = pitches.filter((pitch) => !isBlackKey(pitch))
export const fullRange = { start: 0, end: whites.length }

export const keys = [...whites, ...pitches.filter(isBlackKey)].map((pitch) => {
  const black = isBlackKey(pitch)
  const center = black ? whites.indexOf(pitch - 1) + 1 : whites.indexOf(pitch) + 0.5
  return { pitch, center, black, label: pitch % 12 === 0 ? 'C' + (pitch / 12 - 1) : '' }
})

const centers = new Map(keys.map((key) => [key.pitch, key.center]))

export function songRange(notes: Pick<TimelineNote, 'pitch'>[]): KeyRange {
  let low = fullRange.end
  let high = 0
  for (const note of notes) {
    const center = centers.get(note.pitch)
    if (center === undefined) continue
    low = Math.min(low, center)
    high = Math.max(high, center)
  }
  if (low > high) return fullRange
  const size = Math.min(fullRange.end, Math.max(21, Math.ceil(high - low) + 6))
  const start = Math.max(0, Math.min(fullRange.end - size, Math.floor((low + high - size) / 2)))
  return { start, end: start + size }
}

export function noteEnd(note: TimelineNote): number {
  return Math.min(note.startMs + note.durationMs, note.releaseMs ?? Infinity)
}

export function visibleBar(note: TimelineNote, now: number, windowMs: number, height: number) {
  const end = noteEnd(note)
  if (end <= now || note.startMs >= now + windowMs || end <= note.startMs) return null
  const y = (ms: number) => height - (ms - now) * height / windowMs
  return { top: Math.max(0, y(end)), bottom: Math.min(height, y(note.startMs)) }
}

export const WHITE = { w: 0.977, h: 0.7, d: 6 }
export const BLACK = { w: 0.59, h: 0.6, d: 3.8, z: -1.1 }
