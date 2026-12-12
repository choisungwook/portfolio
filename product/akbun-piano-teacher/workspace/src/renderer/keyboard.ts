// 88-key keyboard on a canvas. Guide notes are colored by hand with the finger number; the user's keys are outlined.

import type { Hand } from '../core/model.ts'
import { isBlackKey } from '../core/pitch.ts'

// progress: how much of a guide note has sounded (0 to 1); the 3D hands lift the finger near the end.
export type KeyMark = { pitch: number; hand?: Hand; finger?: number; progress?: number; tone: 'guide' | 'played' | 'wrong' | 'missed' }

const LOW = 21
const HIGH = 108

// White keys share the width evenly; a black key sits over the gap after the white key below it. The waterfall uses
// the same columns so a falling bar lands on its key.
function layout(width: number) {
  const whites = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i).filter((p) => !isBlackKey(p))
  const keyWidth = width / whites.length
  const x = new Map<number, number>()
  for (const [i, p] of whites.entries()) x.set(p, i * keyWidth)
  const column = (pitch: number) =>
    isBlackKey(pitch) ? { left: x.get(pitch - 1)! + keyWidth * 0.68, w: keyWidth * 0.64 } : { left: x.get(pitch)!, w: keyWidth }
  return { whites, keyWidth, x, column }
}

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

export function drawKeyboard(canvas: HTMLCanvasElement, marks: KeyMark[]): void {
  const ratio = window.devicePixelRatio || 1
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  if (canvas.width !== width * ratio) canvas.width = width * ratio
  if (canvas.height !== height * ratio) canvas.height = height * ratio
  const g = canvas.getContext('2d')!
  g.setTransform(ratio, 0, 0, ratio, 0, 0)
  g.clearRect(0, 0, width, height)

  const { whites, keyWidth, x } = layout(width)
  const color = (mark: KeyMark) =>
    mark.tone === 'wrong' ? cssVar('--wrong') : mark.tone === 'missed' ? cssVar('--missed') : mark.tone === 'played' ? cssVar('--played') : mark.hand === 'L' ? cssVar('--left') : cssVar('--right')
  const byPitch = new Map<number, KeyMark[]>()
  for (const mark of marks) byPitch.set(mark.pitch, [...(byPitch.get(mark.pitch) ?? []), mark])

  const paint = (pitch: number, left: number, w: number, h: number, base: string) => {
    const list = byPitch.get(pitch) ?? []
    const fill = list.find((m) => m.tone !== 'played')
    g.fillStyle = fill ? color(fill) : base
    g.fillRect(left, 0, w, h)
    g.strokeStyle = cssVar('--key-border')
    g.strokeRect(left + 0.5, 0.5, w - 1, h - 1)
    if (list.some((m) => m.tone === 'played')) {
      g.lineWidth = 3
      g.strokeStyle = cssVar('--played')
      g.strokeRect(left + 2, 2, w - 4, h - 4)
      g.lineWidth = 1
    }
    const finger = fill?.finger
    if (finger) {
      g.fillStyle = '#ffffff'
      g.font = `bold ${Math.max(10, w * 0.6)}px system-ui`
      g.textAlign = 'center'
      g.fillText(String(finger), left + w / 2, h - 8)
    }
  }

  for (const pitch of whites) paint(pitch, x.get(pitch)!, keyWidth, height, cssVar('--white-key'))
  for (let pitch = LOW; pitch <= HIGH; pitch++) {
    if (!isBlackKey(pitch)) continue
    const { left, w } = layout(width).column(pitch)
    paint(pitch, left, w, height * 0.62, cssVar('--black-key'))
  }
}

export type FallingNote = { pitch: number; startMs: number; endMs: number; hand?: Hand; finger?: number }

// Small deterministic hash so the sparks of one note stay put from frame to frame without keeping state.
const hash = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453
  return x - Math.floor(x)
}

// Notes fall toward the keyboard below on a black stage: the bottom edge is now, the top is windowMs ahead, and a bar
// is as long as the note sounds. Bars are rounded, outlined in light and glow in their hand's color; a glowing line
// marks where they meet the keys, and a sounding key throws a soft glow and sparks that rise and fade.
export function drawWaterfall(canvas: HTMLCanvasElement, notes: FallingNote[], nowMs: number, windowMs: number): void {
  const ratio = window.devicePixelRatio || 1
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  if (canvas.width !== width * ratio) canvas.width = width * ratio
  if (canvas.height !== height * ratio) canvas.height = height * ratio
  const g = canvas.getContext('2d')!
  g.setTransform(ratio, 0, 0, ratio, 0, 0)
  g.fillStyle = '#000000'
  g.fillRect(0, 0, width, height)
  const { keyWidth, column } = layout(width)
  const handColor = (hand?: Hand) => (hand === 'L' ? cssVar('--left') : cssVar('--right'))
  const y = (ms: number) => height - ((ms - nowMs) / windowMs) * height

  // Glow and sparks under the bars, at keys sounding now.
  for (const n of notes) {
    if (n.startMs > nowMs || n.endMs <= nowMs) continue
    const { left, w } = column(n.pitch)
    const cx = left + w / 2
    const glow = g.createRadialGradient(cx, height, 0, cx, height, keyWidth * 3)
    glow.addColorStop(0, handColor(n.hand))
    glow.addColorStop(1, 'transparent')
    g.globalCompositeOperation = 'lighter'
    g.globalAlpha = 0.7
    g.fillStyle = glow
    g.fillRect(cx - keyWidth * 3, height - keyWidth * 3, keyWidth * 6, keyWidth * 3)
    g.shadowColor = handColor(n.hand)
    g.shadowBlur = 6
    for (let k = 0; k < 28; k++) {
      const seed = n.pitch * 97 + Math.round(n.startMs) + k * 13
      const life = 1100
      const age = ((nowMs - n.startMs + hash(seed) * life) % life) / life // 0..1, repeating while the key is held
      const sx = cx + (hash(seed + 1) - 0.5) * keyWidth * 4 * (0.3 + age)
      const sy = height - age * height * (0.3 + hash(seed + 2) * 0.5)
      const size = 1.5 + hash(seed + 3) * 2.5
      g.globalAlpha = (1 - age) * 0.95
      g.fillStyle = hash(seed + 4) < 0.5 ? '#ffffff' : handColor(n.hand)
      g.fillRect(sx, sy, size, size)
    }
    g.shadowBlur = 0
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
  }

  const sorted = [...notes].sort((a, b) => Number(isBlackKey(a.pitch)) - Number(isBlackKey(b.pitch)))
  for (const n of sorted) {
    if (n.startMs > nowMs + windowMs || n.endMs < nowMs) continue
    const { left, w } = column(n.pitch)
    const top = Math.max(0, y(n.endMs))
    const bottom = Math.min(height, y(n.startMs))
    const barW = Math.max(4, w - 3)
    const x = left + (w - barW) / 2
    const radius = barW / 2 // pill-shaped
    g.beginPath()
    g.roundRect(x, top, barW, Math.max(barW, bottom - top), radius)
    g.shadowColor = handColor(n.hand)
    g.shadowBlur = 16
    g.fillStyle = handColor(n.hand)
    g.fill()
    g.shadowBlur = 0
    g.lineWidth = 1.5
    g.strokeStyle = 'rgba(255, 255, 255, 0.85)'
    g.stroke()
    if (n.finger && bottom - top > keyWidth * 0.9) {
      g.fillStyle = '#ffffff'
      g.font = `bold ${Math.max(9, barW * 0.6)}px system-ui`
      g.textAlign = 'center'
      g.fillText(String(n.finger), x + barW / 2, bottom - 5)
    }
  }

  // The glowing line where bars meet the keys.
  const line = g.createLinearGradient(0, height - 18, 0, height)
  line.addColorStop(0, 'transparent')
  line.addColorStop(1, 'rgba(90, 150, 255, 0.55)')
  g.fillStyle = line
  g.fillRect(0, height - 18, width, 18)
  g.shadowColor = '#5a96ff'
  g.shadowBlur = 14
  g.fillStyle = '#d6e6ff'
  g.fillRect(0, height - 3, width, 3)
  g.shadowBlur = 0
}
