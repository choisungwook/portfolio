import { attack, type DynamicsMode } from '../core/dynamics.ts'

// TimelinePlayer: plays a Timeline through a Tone.js sampler with a look-ahead scheduler driven by requestAnimationFrame.
// Position is derived from the audio clock, so the cursor and keyboard follow the sound, not the frame rate.

import * as Tone from 'tone'
import { PerformanceClock } from './performance-clock.ts'
import type { Hand, Timeline, TimelineNote } from '../core/model.ts'
import { nextOnset, soundEndMs } from '../core/timeline.ts'
import type { Player, PlayerPosition } from '../core/ports.ts'

const SALAMANDER = 'https://tonejs.github.io/audio/salamander/'
const LOOKAHEAD_MS = 250

function salamanderUrls(): Record<string, string> {
  const urls: Record<string, string> = { A0: 'A0.mp3', C8: 'C8.mp3' }
  for (let octave = 1; octave <= 7; octave++) {
    for (const [note, file] of [['C', 'C'], ['D#', 'Ds'], ['F#', 'Fs'], ['A', 'A']]) urls[`${note}${octave}`] = `${file}${octave}.mp3`
  }
  return urls
}

export type Voice = 'grand' | 'digital'

let sampler: Tone.Sampler | null = null
let fallback: Tone.PolySynth | null = null
let digital: Tone.PolySynth | null = null
let voice: Voice = 'grand'

// The digital piano is synthesized, so it needs no samples and carries no license: two-operator FM with a fast
// bright attack that decays to a soft sine, the classic electric/digital piano tone.
function digitalPiano(): Tone.PolySynth {
  const synth = new Tone.PolySynth(Tone.FMSynth, {
    harmonicity: 3,
    modulationIndex: 9,
    oscillator: { type: 'sine' },
    envelope: { attack: 0.002, decay: 1.6, sustain: 0.15, release: 0.9 },
    modulation: { type: 'sine' },
    modulationEnvelope: { attack: 0.002, decay: 0.35, sustain: 0.05, release: 0.6 },
  }).toDestination()
  synth.maxPolyphony = 64
  synth.volume.value = -11
  return synth
}

export function setVoice(next: Voice): void {
  instrument()?.releaseAll()
  voice = next
}
let click: Tone.MembraneSynth | null = null

// Salamander samples load from the network the first time; until then (or offline) a plain synth plays.
export async function loadSynth(): Promise<void> {
  await Tone.start()
  click ??= new Tone.MembraneSynth({ octaves: 2, envelope: { attack: 0.001, decay: 0.08, sustain: 0, release: 0.02 } }).toDestination()
  click.volume.value = -10
  fallback ??= new Tone.PolySynth(Tone.Synth).toDestination()
  fallback.volume.value = -12
  if (!sampler) {
    sampler = new Tone.Sampler({ urls: salamanderUrls(), baseUrl: SALAMANDER, release: 1 }).toDestination()
    await Tone.loaded().catch(() => undefined)
  }
}

function instrument(): Tone.Sampler | Tone.PolySynth | null {
  if (voice === 'digital') {
    digital ??= digitalPiano()
    return digital
  }
  return sampler?.loaded ? sampler : fallback
}

export function playNote(pitch: number, durationSec: number, atSec: number, velocity = 0.7): void {
  instrument()?.triggerAttackRelease(Tone.Frequency(pitch, 'midi').toFrequency(), durationSec, atSec, velocity)
}

export class TimelinePlayer implements Player {
  private timeline: Timeline
  dynamics: DynamicsMode = 'auto'
  private scale = 1
  private clock = new PerformanceClock(1)
  private plan = this.clock
  private palms?: () => Partial<Record<Hand, number>>
  private countdownMs = 0
  private hands: Hand[] = ['R', 'L']
  private loop: { fromMs: number; toMs: number } | null = null
  private metronome = false
  private pedal = false
  private muted = false
  private listeners = new Set<(p: PlayerPosition) => void>()
  private originSec = 0
  private originMs = 0
  private positionMs = 0
  private scheduledMs = 0
  private nextBeat = 0
  private frame = 0
  private pendingStep?: ReturnType<typeof setTimeout>
  playing = false

  constructor(timeline: Timeline) {
    this.timeline = timeline
  }

  setMuted(muted: boolean): void {
    this.muted = muted
  }

  play(): void {
    if (this.playing) return
    if (this.loop && (this.positionMs < this.loop.fromMs || this.positionMs >= this.loop.toMs)) this.positionMs = this.loop.fromMs
    if (this.positionMs >= this.timeline.durationMs) this.positionMs = 0
    this.playing = true
    this.restartAt(this.positionMs)
    const tick = () => {
      if (!this.playing) return
      this.step()
      this.frame = requestAnimationFrame(tick)
    }
    tick()
  }

  pause(): void {
    clearTimeout(this.pendingStep)
    this.playing = false
    this.clock = this.plan
    this.countdownMs = 0
    cancelAnimationFrame(this.frame)
    instrument()?.releaseAll()
    this.emit()
  }

  seekMeasure(measure: number): void {
    const start = this.timeline.measureStarts.find((m) => m.measure === measure)
    if (start) this.seek(start.ms)
  }

  // Paused stepping: move to the next or previous onset of the selected hands and sound just those notes, so a learner
  // can look at the hand shape one chord at a time.
  stepNote(dir: 1 | -1): void {
    const notes = this.timeline.notes.filter((n) => this.hands.includes(n.hand))
    const ms = nextOnset(notes, this.positionMs, dir)
    if (ms === null) return
    const lead = this.clock.leadIn(ms, ms + 1, this.palms?.() ?? {})
    this.seek(ms)
    if (this.muted) return
    const at = Math.max(Tone.now(), Tone.immediate() + lead / 1000)
    const sound = () => {
      for (const n of notes) {
        if (Math.abs(n.startMs - ms) >= 0.5) continue
        const duration = Math.min(1.5, Math.max(0.3, n.durationMs / 1000 / this.scale))
        playNote(n.pitch, duration, Math.max(at, Tone.immediate()), attack(n, this.dynamics))
      }
    }
    const delay = (at - Tone.now()) * 1000
    if (delay > 0) this.pendingStep = setTimeout(sound, delay)
    else sound()
  }

  seek(ms: number): void {
    clearTimeout(this.pendingStep)
    this.positionMs = ms
    if (this.playing) this.restartAt(ms)
    this.emit()
  }

  setTempoScale(scale: number): void {
    if (this.scale === scale) return
    this.scale = scale
    this.refreshClock()
  }

  followPalms(read?: () => Partial<Record<Hand, number>>): void {
    if (this.palms === read) return
    this.palms = read
    this.refreshClock()
  }

  refreshClock(): void {
    const loop = this.loop
    const notes = loop ? this.timeline.notes.filter((n) => n.startMs >= loop.fromMs && n.startMs < loop.toMs) : this.timeline.notes
    this.plan = new PerformanceClock(this.scale, notes, this.palms ? this.hands : [])
    // Tone already owns the attacks and clicks up to scheduledMs.
    this.clock = this.playing ? this.plan.afterScheduled(this.clock, this.scheduledMs) : this.plan
  }

  get tempo(): number {
    return this.playing ? this.clock.rateAt(this.positionMs) : this.scale
  }

  untilMs(ms: number): number {
    return this.clock.realMs(ms) - this.clock.realMs(this.positionMs) + this.countdownMs
  }

  setLoop(range: { fromMeasure: number; toMeasure: number } | null): void {
    const starts = this.timeline.measureStarts
    const from = range && starts.find((m) => m.measure === range.fromMeasure)
    const end = from ? starts.findIndex((m) => m.measure === range.toMeasure && m.ms >= from.ms) : -1
    const next = from && end >= 0 ? { fromMs: from.ms, toMs: starts[end + 1]?.ms ?? this.timeline.durationMs } : null
    if (this.loop?.fromMs === next?.fromMs && this.loop?.toMs === next?.toMs) return
    this.loop = next
    this.refreshClock()
  }

  setHands(hands: Hand[]): void {
    if (hands.join() === this.hands.join()) return
    this.hands = hands
    this.refreshClock()
  }

  setPedal(on: boolean): void {
    this.pedal = on
  }

  setMetronome(on: boolean): void {
    this.metronome = on
  }

  onPosition(listener: (p: PlayerPosition) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  get position(): number {
    return this.positionMs
  }

  get loopRange() {
    return this.loop
  }

  activeNotes(): TimelineNote[] {
    if (this.countdownMs > 0) return []
    const ms = this.positionMs
    return this.timeline.notes.filter((n) => n.startMs <= ms && ms < n.startMs + n.durationMs && this.hands.includes(n.hand))
  }

  private restartAt(ms: number): void {
    clearTimeout(this.pendingStep)
    this.clock = this.plan
    instrument()?.releaseAll()
    const lead = this.clock.leadIn(ms, this.loop?.toMs ?? this.timeline.durationMs, this.palms?.() ?? {})
    this.originSec = Math.max(Tone.now() + 0.05, Tone.immediate() + lead / 1000)
    this.countdownMs = (this.originSec - Tone.immediate()) * 1000
    this.originMs = ms
    this.positionMs = ms
    this.scheduledMs = ms
    this.nextBeat = this.timeline.beats.findIndex((b) => b.ms >= ms - 0.5)
  }

  private toSec(ms: number): number {
    return this.originSec + (this.clock.realMs(ms) - this.clock.realMs(this.originMs)) / 1000
  }

  private step(): void {
    const elapsed = (Tone.immediate() - this.originSec) * 1000
    this.countdownMs = Math.max(0, -elapsed)
    this.positionMs = elapsed <= 0 ? this.originMs : this.clock.scoreMs(this.clock.realMs(this.originMs) + elapsed)
    const end = this.loop?.toMs ?? this.timeline.durationMs
    if (this.positionMs >= end) {
      if (this.loop) this.restartAt(this.loop.fromMs)
      else {
        // The piece ends: stop on the last measure and let the final notes ring out (no releaseAll). The next play
        // starts again from the top.
        this.positionMs = end
        this.playing = false
        this.clock = this.plan
        cancelAnimationFrame(this.frame)
        this.emit()
        return
      }
    }
    const horizon = Math.min(end, this.clock.scoreMs(this.clock.realMs(this.positionMs) + LOOKAHEAD_MS - this.countdownMs))
    if (horizon <= this.scheduledMs) {
      this.emit()
      return
    }
    if (!this.muted) {
      for (const note of this.timeline.notes) {
        if (note.startMs >= this.scheduledMs && note.startMs < horizon && this.hands.includes(note.hand)) {
          const soundMs = this.clock.realMs(soundEndMs(this.timeline, note, this.pedal)) - this.clock.realMs(note.startMs)
          playNote(note.pitch, Math.max(0.05, soundMs / 1000), Math.max(Tone.now(), this.toSec(note.startMs)), attack(note, this.dynamics))
        }
      }
    }
    while (this.metronome && this.nextBeat >= 0 && this.nextBeat < this.timeline.beats.length && this.timeline.beats[this.nextBeat].ms < horizon) {
      const beat = this.timeline.beats[this.nextBeat++]
      click?.triggerAttackRelease(beat.downbeat ? 'C5' : 'G4', 0.05, Math.max(Tone.now(), this.toSec(beat.ms)))
    }
    if (!this.metronome && this.nextBeat >= 0) this.nextBeat = this.timeline.beats.findIndex((b) => b.ms >= horizon)
    this.scheduledMs = horizon
    this.emit()
  }

  private emit(): void {
    const ms = this.positionMs
    let measure = this.timeline.measureStarts[0]?.measure ?? 1
    for (const start of this.timeline.measureStarts) if (start.ms <= ms) measure = start.measure
    const position: PlayerPosition = { timelineMs: ms, measure, activeNoteIds: this.activeNotes().map((n) => n.eventId) }
    for (const listener of this.listeners) listener(position)
  }
}
