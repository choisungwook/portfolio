import type { Hand, Timeline, TimelineNote } from '../core/model.ts'
import { keys, visibleBar, type KeyRange } from './key-layout.ts'

export type KeyMark = { pitch: number; hand?: Hand; finger?: number; progress?: number; untilMs?: number; velocity?: number; tone: 'guide' | 'played' | 'wrong' | 'missed' }

function surface(canvas: HTMLCanvasElement, range: KeyRange) {
  const ratio = window.devicePixelRatio || 1
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  const pixels = Math.round(width * ratio)
  const rows = Math.round(height * ratio)
  if (canvas.width !== pixels) canvas.width = pixels
  if (canvas.height !== rows) canvas.height = rows
  const g = canvas.getContext('2d')!
  g.setTransform(ratio, 0, 0, ratio, 0, 0)
  const style = getComputedStyle(canvas)
  const color = (name: string) => style.getPropertyValue('--' + name).trim()
  const unit = width / (range.end - range.start)
  const columns = keys.filter((key) => key.center > range.start && key.center < range.end).map((key) => ({
    ...key, x: (key.center - range.start) * unit, w: unit * (key.black ? 0.62 : 1),
  }))
  const handColor = (hand?: Hand) => color(hand === 'L' ? 'left' : 'right')
  return { g, width, height, unit, columns, color, handColor }
}

function gradient(line: CanvasGradient, ...colors: string[]) {
  for (const [i, color] of colors.entries()) line.addColorStop(i / (colors.length - 1), color)
  return line
}

export function drawKeyboard(canvas: HTMLCanvasElement, marks: KeyMark[], range: KeyRange): void {
  const { g, width, height, unit, columns, color, handColor } = surface(canvas, range)
  if (!width || !height) return
  const dark = color('black-key')
  const white = color('white-key')
  const ivory = gradient(g.createLinearGradient(0, 0, 0, height), '#b6bdce', '#eef1f8', white, '#f4f5f8')
  const ebony = gradient(g.createLinearGradient(0, 0, 0, height * 0.62), '#060a13', '#262b3a', dark)
  g.fillStyle = color('key-border')
  g.fillRect(0, 0, width, height)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  for (const { pitch, x, w, black, label } of columns) {
    const mark = marks.find((m) => m.pitch === pitch && m.tone !== 'played')
    const played = marks.some((m) => m.pitch === pitch && m.tone === 'played')
    const tint = mark?.tone === 'guide' ? handColor(mark.hand) : mark && color(mark.tone)
    const left = x - w / 2 + 0.5
    const h = height * (black ? 0.62 : 1)
    const lip = mark ? 2 : black ? 6 : 5
    const radius = Math.min(4, w * 0.17)
    g.beginPath()
    g.roundRect(left, -radius, w - 1, h + radius, radius)
    g.fillStyle = black ? '#070912' : '#b5bccc'
    if (black) {
      g.shadowColor = '#0b122a88'
      g.shadowBlur = 5
      g.shadowOffsetY = 3
    }
    g.fill()
    g.shadowColor = 'transparent'
    g.shadowOffsetY = 0
    g.beginPath()
    g.roundRect(left, -radius, w - 1, h + radius - lip, radius)
    g.fillStyle = tint ? gradient(g.createLinearGradient(0, 0, 0, h), white, tint, tint) : black ? ebony : ivory
    g.fill()
    if (black && !tint) {
      g.strokeStyle = '#ffffff40'
      g.lineWidth = 1
      g.stroke()
    }
    if (played) {
      g.lineWidth = Math.min(3, w / 4)
      g.strokeStyle = color('played')
      g.stroke()
    }
    const text = mark?.finger || (!mark && unit > 15 && label)
    if (text) {
      const size = mark ? Math.min(20, w * 0.76, h * 0.26) : Math.min(12, unit * 0.49)
      g.font = (mark ? '800 ' : '600 ') + size + 'px system-ui'
      g.fillStyle = mark ? dark : color('key-border')
      g.fillText(String(text), x, h - lip - size)
    }
  }
}

const hash = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453
  return x - Math.floor(x)
}

function strike(g: CanvasRenderingContext2D, x: number, y: number, unit: number, tint: string, elapsed: number) {
  const radius = Math.min(unit * 2.4, 96)
  g.save()
  g.globalCompositeOperation = 'lighter'
  g.fillStyle = gradient(g.createRadialGradient(x, y, 0, x, y, radius), tint, tint + '40', tint + '00')
  g.fillRect(x - radius, y - radius, radius * 2, radius)
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (let i = 0; i < 18; i++) {
      const age = (elapsed / 850 + i / 18) % 1
      const sx = x + (hash(i + x) - 0.5) * radius * (0.35 + age * 1.6)
      const sy = y - age * radius * (0.5 + hash(i + 1))
      g.globalAlpha = 1 - age
      g.fillStyle = tint
      g.beginPath()
      g.ellipse(sx, sy, 0.9, 1 + 2 * (1 - age), 0, 0, 2 * Math.PI)
      g.fill()
    }
  }
  g.restore()
}

type Roll = { notes: TimelineNote[]; beats: Timeline['beats']; now: number; windowMs: number; range: KeyRange }

export function drawWaterfall(canvas: HTMLCanvasElement, roll: Roll): void {
  const { notes, beats, now, windowMs, range } = roll
  const { g, width, height, columns, unit, color, handColor } = surface(canvas, range)
  if (!width || !height) return
  g.fillStyle = gradient(g.createLinearGradient(0, 0, 0, height), '#090f20', color('stage'), '#1b2944')
  g.fillRect(0, 0, width, height)
  const visible = new Map<number, TimelineNote[]>()
  for (const note of notes) {
    const list = visible.get(note.pitch) ?? []
    list.push(note)
    visible.set(note.pitch, list)
  }
  for (const { x, w, black, label } of columns) {
    if (black) {
      g.fillStyle = '#02061630'
      g.fillRect(x - w / 2, 0, w, height)
    } else if (label) {
      g.fillStyle = '#9fbaff36'
      g.fillRect(x - w / 2, 0, 1, height)
    }
  }
  for (const beat of beats) {
    if (beat.ms < now || beat.ms > now + windowMs) continue
    g.fillStyle = beat.downbeat ? '#b2ceff42' : '#b2ceff1a'
    g.fillRect(0, Math.round(height * (1 - (beat.ms - now) / windowMs)), width, 1)
  }
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  for (const { pitch, x, w, black } of columns) {
    for (const note of visible.get(pitch) ?? []) {
      const bar = visibleBar(note, now, windowMs, height)
      if (!bar) continue
      const tint = handColor(note.hand)
      const bw = Math.max(2, w * (black ? 0.88 : 0.8))
      const left = x - bw / 2
      const length = bar.bottom - bar.top
      const h = length - Math.min(length * 0.1, 2)
      const face = gradient(g.createLinearGradient(left, 0, x + bw / 2, 0), tint + 'be', tint, tint, tint + 'bc')
      g.beginPath()
      g.roundRect(left, bar.bottom - h, bw, h, Math.min(bw / 3, 6))
      g.shadowColor = tint + '80'
      g.shadowBlur = 10
      g.fillStyle = face
      g.fill()
      g.shadowBlur = 0
      g.strokeStyle = black ? '#090f20' : '#ffffff92'
      g.lineWidth = black ? 1.6 : 1
      g.stroke()
      if (h > 9) {
        g.fillStyle = '#ffffff52'
        g.fillRect(left + bw * 0.22, bar.bottom - h + 1.5, bw * 0.56, 1.2)
      }
      if (note.startMs <= now) strike(g, x, height, unit, tint, now - note.startMs)
      const size = Math.min(18, bw * 0.78)
      if (note.finger && h >= size + 3) {
        g.fillStyle = color('stage')
        g.font = '800 ' + size + 'px system-ui'
        g.fillText(String(note.finger), x, bar.bottom - Math.min(h / 2, size * 0.85))
      }
    }
  }
  g.fillStyle = gradient(g.createLinearGradient(0, 0, 0, height * 0.12), '#090f20bb', '#090f2000')
  g.fillRect(0, 0, width, height * 0.12)
  g.fillStyle = '#c6e4ff'
  g.fillRect(0, height - 2, width, 2)
}
