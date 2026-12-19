import { attack, nearestLevel, type DynamicsMode } from '../core/dynamics.ts'
import type { Hand, Score, Timeline, TimelineNote } from '../core/model.ts'
import { measureToNotation, parseNotationSystem } from '../core/notation.ts'
import type { Availability, MeasureOrigin, TaskProgress } from '../core/ports.ts'
import { suggestFingering } from '../core/fingering.ts'
import { addFingering } from '../core/musicxml.ts'
import { buildTimeline, msAtTick, pedalDepth } from '../core/timeline.ts'
import { drawKeyboard, drawWaterfall, type KeyMark } from './keyboard.ts'
import { fullRange, noteEnd, songRange } from './key-layout.ts'
import { exampleStudy } from './study.ts'
import { icon, paintIcons, setIcon } from './icons.ts'
import { LOOKAHEAD } from './travel.ts'
import { Piano3D } from './piano3d.ts'
import { loadSynth, setVoice, TimelinePlayer, type Voice } from './player.ts'
import { ScoreView } from './score-view.ts'

type SongSummary = { id: string; title: string; source: string; measures: number }
type Settings = { vision: 'codex' | 'claude-api'; codexPath: string; codexModel: string; claudeModel: string; hasApiKey: boolean; root: string }

declare global {
  interface Window {
    api: {
      listSongs(): Promise<SongSummary[]>
      loadSong(id: string): Promise<{ score: Score; musicxml: string; origins: MeasureOrigin[] | null }>
      importSong(): Promise<{ id: string } | null>
      saveScore(score: Score, origins?: MeasureOrigin[]): Promise<void>
      cancelTask(): Promise<void>
      onTaskProgress(listener: (p: unknown) => void): () => void
      onTaskLog(listener: (p: unknown) => void): () => void
      getSettings(): Promise<Settings>
      saveSettings(settings: Partial<Settings>): Promise<void>
      setApiKey(key: string | null): Promise<void>
      visionStatus(): Promise<Availability>
      openLibraryFolder(): Promise<void>
    }
  }
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector(selector) as T
const api = window.api

const state = {
  song: null as { score: Score; musicxml: string; origins: MeasureOrigin[] | null } | null,
  timeline: null as Timeline | null,
  player: null as TimelinePlayer | null,
  view: null as ScoreView | null,
  range: fullRange,
  played: new Set<number>(),
  scoreStale: false,
}

// Toast at the top right, as in akbun-taskq: it stays until clicked or replaced.
function notice(message: string, error = false): void {
  const el = $('#notice')
  el.textContent = message
  if (message) el.dataset.kind = error ? 'error' : 'ok'
  else delete el.dataset.kind
}

async function guard(work: () => Promise<void>): Promise<void> {
  try {
    await work()
  } catch (error) {
    notice(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(error), true)
  }
}

type View = 'library' | 'practice' | 'review' | 'settings'

function show(view: View): void {
  for (const section of document.querySelectorAll<HTMLElement>('main > section')) section.hidden = section.id !== `view-${view}`
  for (const button of document.querySelectorAll<HTMLButtonElement>('#nav [data-view]')) {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page')
    else button.removeAttribute('aria-current')
  }
  // OSMD lays the score out by its container's width; a score loaded while Practice was hidden needs a fresh layout.
  if (view === 'practice') {
    if (state.scoreStale) state.view?.refresh()
    state.scoreStale = false
    applyViewMode()
  } else {
    piano3d?.stop()
    state.player?.followPalms()
    if (state.view) state.scoreStale = true
  }
  if (view === 'library') void guard(renderLibrary)
  if (view === 'settings') void guard(renderSettings)
}

// ---------- Library ----------

async function renderLibrary(): Promise<void> {
  const songs = await api.listSongs()
  const list = $('#song-list')
  list.replaceChildren()
  $('#empty-library').hidden = songs.length !== 0
  for (const song of songs) {
    const row = document.createElement('button')
    row.className = 'song'
    row.innerHTML = `<strong></strong><span></span>`
    row.querySelector('strong')!.textContent = song.title
    row.querySelector('span')!.textContent = `${song.measures} measures · ${song.source}`
    row.prepend(icon('music'))
    row.append(icon('next', 16))
    row.addEventListener('click', () => void guard(() => openSong(song.id)))
    list.append(row)
  }
}

function paintExample(): void {
  if ($('#empty-library').hidden || $('#view-library').hidden) return
  const { notes, beats } = buildTimeline(exampleStudy().score)
  const range = songRange(notes)
  const marks: KeyMark[] = notes.filter((n) => n.startMs === 0).map((n) => ({ pitch: n.pitch, hand: n.hand, tone: 'guide' }))
  drawWaterfall($('#preview-roll'), { notes, beats, now: 0, windowMs: 3900, range })
  drawKeyboard($('#preview-keys'), marks, range)
}

async function importSong(): Promise<void> {
  const result = await api.importSong()
  if (!result) return
  notice('Imported.')
  await openSong(result.id)
}

// ---------- Practice ----------

async function openSong(id: string, view: View = 'practice'): Promise<void> {
  await openScore(await api.loadSong(id), view)
}

async function openScore(song: NonNullable<typeof state.song>, view: View): Promise<void> {
  state.player?.pause()
  state.song = song
  $<HTMLButtonElement>('[data-view="practice"]').disabled = false
  state.timeline = buildTimeline(song.score)
  suggestFingering(state.timeline.notes, pressed('#pedal'), state.timeline.measureStarts.map((m) => m.ms))
  state.range = songRange(state.timeline.notes)
  const last = song.score.measures.at(-1)?.number ?? 1
  state.player = new TimelinePlayer(state.timeline)
  state.player.onPosition((p) => {
    $('#position').textContent = `Measure ${p.measure} / ${last}`
    // Follow the note that started last: a held note (a whole note in the left hand) started earlier and would pin the
    // cursor to the start of the measure.
    const latest = state.player!.activeNotes().reduce<TimelineNote | null>((a, b) => (!a || b.startMs > a.startMs ? b : a), null)
    if (latest) state.view?.moveTo(latest.tick)
    syncPlayButton()
    paintKeyboard()
  })
  state.scoreStale = false
  show(view)
  $('#song-title').title = $('#song-title').textContent = song.score.title
  const from = $<HTMLInputElement>('#loop-from')
  const to = $<HTMLInputElement>('#loop-to')
  from.max = to.max = String(last)
  from.value = String(song.score.measures[0]?.number ?? 1)
  to.value = String(Math.min(last, Number(from.value) + 7))
  state.view ??= new ScoreView($('#score'))
  await state.view.load(scoreXml(), song.score.ticksPerQuarter)
  state.scoreStale = view !== 'practice'
  applyControls()
  renderOmrPanel()
  state.player.seek(0)
}

// The MusicXML the score view draws: with the finger numbers switched on, the fingering the keyboard and hands use
// (printed or suggested) is written onto the notes, so the score and the hands always agree.
function scoreXml(): string {
  const { song, timeline } = state
  if (!song) return ''
  if (!timeline || !pressed('#fingers-toggle')) return song.musicxml
  const staffOf = new Map(song.score.events.map((e) => [e.id, e.staff]))
  const fingers = new Map<string, { finger: number; hand: Hand }>()
  for (const n of timeline.notes) {
    const key = `${staffOf.get(n.eventId)}:${n.tick}:${n.pitch}`
    if (n.finger && !fingers.has(key)) fingers.set(key, { finger: n.finger, hand: n.hand })
  }
  const doc = new DOMParser().parseFromString(song.musicxml, 'text/xml')
  addFingering(doc, (staff, tick, midi) => fingers.get(`${staff}:${tick}:${midi}`))
  return new XMLSerializer().serializeToString(doc)
}

function hands(): Hand[] {
  return [$<HTMLInputElement>('#hand-r').checked ? 'R' : null, $<HTMLInputElement>('#hand-l').checked ? 'L' : null].filter(Boolean) as Hand[]
}

function loopRange() {
  return { fromMeasure: Number($<HTMLInputElement>('#loop-from').value), toMeasure: Number($<HTMLInputElement>('#loop-to').value) }
}

function applyControls(): void {
  const player = state.player
  if (!player) return
  const scale = Number($<HTMLInputElement>('#tempo').value)
  $('#tempo-label').textContent = `${scale.toFixed(2)}×`
  player.dynamics = $<HTMLSelectElement>('#dynamics').value as DynamicsMode
  player.setTempoScale(scale)
  player.setHands(hands())
  player.setMetronome(pressed('#metronome'))
  player.setPedal(pressed('#pedal'))
  const range = loopRange()
  const last = state.song?.score.measures.at(-1)?.number ?? 1
  const valid = range.fromMeasure >= 1 && range.fromMeasure <= range.toMeasure && range.toMeasure <= last
  if (pressed('#loop-on') && !valid) notice(`Repeat range ${range.fromMeasure}–${range.toMeasure} is not valid; the whole piece plays.`, true)
  player.setLoop(pressed('#loop-on') && valid ? range : null)
}

let piano3d: Piano3D | null = null
// How far ahead the waterfall shows, in score time: a bar or two at a moderate tempo, so short notes still read as bars.
const WATERFALL_MS = 2500
const HAND_IDLE_MS = 1500

// Draws the score again with the current finger numbers and keeps the cursor where it was.
function reloadScore(): void {
  const { view, song, player } = state
  if (view && song)
    void guard(async () => {
      await view.load(scoreXml(), song.score.ticksPerQuarter)
      if (player) player.seek(player.position)
    })
}

// The pedal changes which notes a hand must keep holding (and when a hand jumps after a bass), so the fingering is
// worked out again on a fresh timeline whose notes replace those of the timeline the player holds.
function refinger(): void {
  const { song, timeline } = state
  if (!song || !timeline) return
  const fresh = buildTimeline(song.score)
  suggestFingering(fresh.notes, pressed('#pedal'), fresh.measureStarts.map((m) => m.ms))
  timeline.notes.splice(0, timeline.notes.length, ...fresh.notes)
  state.player?.refreshClock()
  paintKeyboard()
  reloadScore()
}

// Icon toggles keep their state in aria-pressed and remember it per machine under their id.
// The repeat range resets to measures 1–8 on every song, so a remembered Repeat would silently loop the first eight
// bars of the next song. It starts off each time.
const TOGGLES = ['#metronome', '#pedal', '#keys-toggle', '#fingers-toggle', '#hands-toggle', '#fit-toggle']

// A field the user types text into: keys there belong to the field, not to playback.
function typing(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement) return true
  if (target instanceof HTMLInputElement) return !['button', 'checkbox', 'radio', 'range'].includes(target.type)
  return target instanceof HTMLElement && target.isContentEditable
}

function pressed(id: string): boolean {
  return $(id).getAttribute('aria-pressed') === 'true'
}

function setPressed(id: string, on: boolean): void {
  $(id).setAttribute('aria-pressed', String(on))
  try {
    localStorage.setItem(`toggle${id}`, on ? 'on' : 'off')
  } catch {}
}

function restoreToggles(): void {
  for (const id of TOGGLES) {
    try {
      const saved = localStorage.getItem(`toggle${id}`)
      if (saved) $(id).setAttribute('aria-pressed', String(saved === 'on'))
    } catch {}
  }
}

type ViewMode = '2d' | '3d' | 'waterfall'
let mode: ViewMode = '2d'

function readPalms() {
  return piano3d?.palmPositions() ?? {}
}

function applyViewMode(): void {
  const is3d = mode === '3d'
  const panel = pressed('#keys-toggle')
  for (const button of document.querySelectorAll<HTMLElement>('[data-mode]')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode))
  }
  $('#fit-toggle').hidden = !panel
  $('#keyboard').hidden = is3d || !panel
  $('#waterfall').hidden = mode !== 'waterfall' || !panel
  $('#piano3d').hidden = !is3d || !panel
  $('#hands-toggle').hidden = !is3d || !panel
  $('#view-mode').hidden = !panel
  if (is3d && panel) {
    try {
      piano3d ??= new Piano3D($('#piano3d'))
    } catch (error) {
      console.error(error)
      notice('3D is unavailable. Using the 2D keyboard.', true)
      mode = '2d'
      applyViewMode()
      return
    }
    piano3d.setHandsVisible(pressed('#hands-toggle'))
    piano3d.start()
  } else piano3d?.stop()
  state.player?.followPalms(is3d && panel && pressed('#hands-toggle') ? readPalms : undefined)
  paintKeyboard()
}

function showDynamics(notes: TimelineNote[]): void {
  const player = state.player
  const label = $('#level')
  const loudest = player && notes.reduce<TimelineNote | undefined>((a, b) =>
    !a || attack(a, player.dynamics) < attack(b, player.dynamics) ? b : a, undefined)
  if (!loudest || !player || player.dynamics === 'even' || (player.dynamics === 'score' && loudest.velocity === undefined)) {
    label.textContent = '–'
    return
  }
  const estimated = loudest.velocity === undefined
  const value = attack(loudest, player.dynamics)
  const text = (estimated ? '≈' : '') + nearestLevel(value)
  if (label.textContent !== text) label.textContent = text
}

function upcomingMarks(shown: Hand[]): KeyMark[] {
  const player = state.player
  if (!player?.playing) return []
  const ms = player.position
  const upcoming: KeyMark[] = []
  const end = player.loopRange?.toMs ?? Infinity
  for (const n of state.timeline?.notes ?? []) {
    if (!n.finger || n.startMs < ms || n.startMs >= end || !shown.includes(n.hand)) continue
    const untilMs = player.untilMs(n.startMs)
    if (untilMs > 0 && untilMs <= LOOKAHEAD) {
      upcoming.push({ pitch: n.pitch, hand: n.hand, finger: n.finger, untilMs, progress: Math.max(0, 1 - untilMs / 170), tone: 'guide' })
    }
  }
  upcoming.sort((a, b) => a.untilMs! - b.untilMs!)
  return upcoming
}

function paintKeyboard(): void {
  if ($('#view-practice').hidden) return
  const player = state.player
  if (player) {
    const label = $('#tempo-label')
    const tempo = `${player.tempo.toFixed(2)}×`
    if (label.textContent !== tempo) label.textContent = tempo
  }
  const activeNotes = player?.activeNotes() ?? []
  showDynamics(activeNotes)
  if (!pressed('#keys-toggle')) return
  const range = pressed('#fit-toggle') ? state.range : fullRange
  const ms = state.player?.position ?? 0
  // A key the hand already let go of (the pedal still holds its sound) is no longer shown as pressed.
  const marks: KeyMark[] = activeNotes
    .filter((n) => n.releaseMs === undefined || ms < n.releaseMs)
    .map((n) => ({ pitch: n.pitch, hand: n.hand, finger: n.finger, progress: (ms - n.startMs) / n.durationMs, velocity: attack(n, state.player!.dynamics), tone: 'guide' }))
  for (const pitch of state.played) marks.push({ pitch, tone: 'played' })
  // The finger icon only hides the numbers; the 3D hands still use the fingers to place themselves.
  const numbers = pressed('#fingers-toggle')
  if (mode === '3d') {
    piano3d?.setRange(range)
    piano3d?.setNumbersVisible(numbers)
    // An idle hand pulls away in full-body view and hides in the close-up.
    const shown = hands()
    const active = (['R', 'L'] as Hand[]).filter(
      (h) =>
        shown.includes(h) &&
        (state.timeline?.notes ?? []).some(
          (n) => n.hand === h && n.startMs < ms + HAND_IDLE_MS && noteEnd(n) > ms - HAND_IDLE_MS,
        ),
    )
    piano3d?.setActiveHands(active)
    const upcoming = upcomingMarks(shown)
    const pedal = state.timeline && pressed('#pedal') ? pedalDepth(state.timeline, ms) : 0
    const switch3d = $('#stage-pedal')
    const enabled = pressed('#pedal')
    if (pressed('#stage-pedal') !== enabled) {
      switch3d.setAttribute('aria-pressed', String(enabled))
      switch3d.querySelector('b')!.textContent = enabled ? 'On' : 'Off'
    }
    switch3d.classList.toggle('down', pedal > 0.4)
    piano3d?.setMarks(marks, upcoming, pedal)
    return
  }
  if (!numbers) for (const mark of marks) mark.finger = undefined
  drawKeyboard($('#keyboard'), marks, range)
  if (mode === 'waterfall' && state.timeline) {
    const shown = hands()
    const notes = state.timeline.notes.filter((n) => n.startMs < ms + WATERFALL_MS && noteEnd(n) > ms && shown.includes(n.hand))
    drawWaterfall($('#waterfall'), {
      notes: numbers ? notes : notes.map((n) => ({ ...n, finger: undefined })),
      beats: state.timeline.beats, now: ms, windowMs: WATERFALL_MS, range,
    })
  }
}

async function stepNote(dir: -1 | 1): Promise<void> {
  const player = state.player
  if (!player || player.playing) return
  await loadSynth()
  if (player === state.player && !player.playing) player.stepNote(dir)
}

async function togglePlay(): Promise<void> {
  const player = state.player
  if (!player) return
  await loadSynth()
  if (player !== state.player) return
  if (player.playing) {
    player.pause()
  } else {
    applyControls()
    player.setMuted(false)
    player.play()
  }
  syncPlayButton()
}

// A click on a note or measure plays from there. A repeat range that does not hold the spot is switched off, since
// the player would otherwise jump back to the range start.
// A click on the score moves there and keeps the player as it was: playing goes on from the spot, paused stays
// paused so the hand shape can be studied (and stepped with the arrow keys).
function seekToClick(event: MouseEvent): void {
  const { player, timeline, view } = state
  if (!player || !timeline || !view) return
  const tick = view.tickAt(event.clientX, event.clientY)
  const ms = tick === null ? null : msAtTick(timeline, tick)
  if (ms === null) return
  const loop = player.loopRange
  if (loop && (ms < loop.fromMs || ms >= loop.toMs)) {
    setPressed('#loop-on', false)
    applyControls()
  }
  player.seek(ms)
}

// The play button shows what a click will do, and follows the player when it stops by itself at the end.
function syncPlayButton(): void {
  const button = $('#play')
  const next = state.player?.playing ? 'pause' : 'play'
  if (button.dataset.icon === next) return
  $<HTMLButtonElement>('#previous').disabled = next === 'pause'
  $<HTMLButtonElement>('#next').disabled = next === 'pause'
  button.dataset.icon = next
  button.setAttribute('aria-label', next === 'play' ? 'Play' : 'Pause')
  button.classList.toggle('playing', next === 'pause')
  setIcon(button, next)
}

// ---------- MIDI input ----------

let midiAccess: MIDIAccess | null = null

async function setupMidi(): Promise<void> {
  const select = $<HTMLSelectElement>('#midi-device')
  try {
    if (!navigator.requestMIDIAccess) throw new Error('Web MIDI is not available.')
    midiAccess = await navigator.requestMIDIAccess()
  } catch {
    // Say it in the selector itself, so an empty box never stands there unexplained.
    select.replaceChildren(new Option('Not available', ''))
    select.disabled = true
    return
  }
  const refresh = () => {
    const current = select.value
    select.replaceChildren(new Option('No MIDI input', ''))
    for (const input of midiAccess!.inputs.values()) select.append(new Option(input.name ?? input.id, input.id))
    select.value = [...select.options].some((o) => o.value === current) ? current : (select.options[1]?.value ?? '')
    connectMidi()
  }
  midiAccess.onstatechange = refresh
  select.addEventListener('change', connectMidi)
  refresh()
}

function connectMidi(): void {
  const id = $<HTMLSelectElement>('#midi-device').value
  for (const input of midiAccess?.inputs.values() ?? []) input.onmidimessage = input.id === id ? onMidiMessage : null
}

function onMidiMessage(message: MIDIMessageEvent): void {
  const [status, data1, data2] = message.data ?? []
  const type = status & 0xf0
  if (type === 0x90 && data2 > 0) state.played.add(data1)
  else if (type === 0x80 || (type === 0x90 && data2 === 0)) state.played.delete(data1)
  else return
  paintKeyboard()
}

// ---------- OMR review ----------

const STATUS_LABEL: Record<string, string> = { ok: 'ok', invalid: 'check failed', uncertain: 'uncertain', disagree: 'disagree', 'user-edited': 'edited' }

function renderOmrPanel(): void {
  const origins = state.song?.origins
  $('#nav-review').hidden = !origins
  const list = $('#omr-list')
  list.replaceChildren()
  if (!origins) return
  for (const origin of origins) {
    const item = document.createElement('div')
    item.className = `omr-measure status-${origin.status}`
    const head = document.createElement('div')
    head.textContent = `m. ${origin.measureNumber} · page ${origin.page} · ${STATUS_LABEL[origin.status]}${origin.issues.length ? ` · ${origin.issues.join('; ')}` : ''}`
    const text = document.createElement('textarea')
    text.value = JSON.stringify(origin.notation)
    text.rows = 2
    const apply = document.createElement('button')
    apply.textContent = 'Apply'
    apply.addEventListener('click', () => void guard(() => applyMeasureEdit(origin, text.value)))
    item.append(head, text, apply)
    list.append(item)
  }
}

// Re-parses one measure from edited notation and replaces its events. The measure keeps its key, time and position.
async function applyMeasureEdit(origin: MeasureOrigin, text: string): Promise<void> {
  const song = state.song!
  const score = song.score
  const measure = score.measures.find((m) => m.number === origin.measureNumber)!
  const staves = JSON.parse(text) as Record<string, Record<string, string>>
  const parsed = parseNotationSystem(
    { measureCount: 1, measures: [{ number: measure.number, staves }] },
    { key: measure.key, time: measure.time, clefs: measure.clefs, octaveShift: measure.octaveShift ?? { 1: 0, 2: 0 }, nextTick: measure.startTick, measuresSoFar: measure.isPickup ? 0 : 1 },
  )
  const problems = parsed.issues.filter((i) => i.kind !== 'range')
  if (problems.length) throw new Error(problems.map((i) => i.message).join('; '))
  score.events = [...score.events.filter((e) => e.measure !== measure.number), ...parsed.events].sort((a, b) => a.startTick - b.startTick)
  origin.status = 'user-edited'
  origin.issues = []
  origin.notation = measureToNotation(parsed.events)
  await api.saveScore(score, song.origins ?? undefined)
  notice(`Measure ${measure.number} saved.`)
  await openSong(score.id, 'review')
}

// ---------- Settings ----------

async function renderSettings(): Promise<void> {
  const settings = await api.getSettings()
  $<HTMLSelectElement>('#set-vision').value = settings.vision
  $<HTMLInputElement>('#set-codex-path').value = settings.codexPath
  $<HTMLInputElement>('#set-codex-model').value = settings.codexModel
  $<HTMLInputElement>('#set-claude-model').value = settings.claudeModel
  $<HTMLInputElement>('#set-api-key').placeholder = settings.hasApiKey ? 'Saved in the OS keychain' : 'sk-ant-…'
  $('#set-root').textContent = settings.root
  const status = await api.visionStatus()
  $('#set-status').textContent = status.ok ? 'Ready' : status.hint
}

async function saveSettings(): Promise<void> {
  await api.saveSettings({
    vision: $<HTMLSelectElement>('#set-vision').value as Settings['vision'],
    codexPath: $<HTMLInputElement>('#set-codex-path').value,
    codexModel: $<HTMLInputElement>('#set-codex-model').value,
    claudeModel: $<HTMLInputElement>('#set-claude-model').value,
  })
  const key = $<HTMLInputElement>('#set-api-key')
  if (key.value) {
    await api.setApiKey(key.value)
    key.value = ''
  }
  notice('Settings saved.')
  await renderSettings()
}

// ---------- Wiring ----------

function wire(): void {
  $('#notice').addEventListener('click', () => notice(''))
  for (const button of document.querySelectorAll<HTMLButtonElement>('#nav [data-view]')) {
    button.addEventListener('click', () => show(button.dataset.view as View))
  }
  new ResizeObserver(paintExample).observe($('#preview-roll'))
  $('#example').addEventListener('click', () => void guard(() => openScore(exampleStudy(), 'practice')))
  $('#previous').addEventListener('click', () => void guard(() => stepNote(-1)))
  $('#next').addEventListener('click', () => void guard(() => stepNote(1)))
  $('#import').addEventListener('click', () => void guard(importSong))
  $('#print').addEventListener('click', () => void guard(async () => state.view?.print()))
  $('#open-folder').addEventListener('click', () => void api.openLibraryFolder())
  $('#play').addEventListener('click', () => void guard(togglePlay))
  for (const id of ['#tempo', '#hand-r', '#hand-l', '#loop-from', '#loop-to']) {
    $(id).addEventListener('input', () => {
      applyControls()
      paintKeyboard()
    })
  }
  for (const id of ['#loop-on', '#metronome', '#pedal']) {
    $(id).addEventListener('click', () => {
      setPressed(id, !pressed(id))
      applyControls()
      if (id === '#pedal') refinger()
    })
  }
  $('#stage-pedal').addEventListener('click', () => $('#pedal').click())
  $('#keys-toggle').addEventListener('click', () => {
    setPressed('#keys-toggle', !pressed('#keys-toggle'))
    applyViewMode()
  })
  $('#fingers-toggle').addEventListener('click', () => {
    setPressed('#fingers-toggle', !pressed('#fingers-toggle'))
    paintKeyboard()
    reloadScore()
  })
  $('#hands-toggle').addEventListener('click', () => {
    setPressed('#hands-toggle', !pressed('#hands-toggle'))
    applyViewMode()
  })
  $('#loop-from').addEventListener('change', () => state.player?.seekMeasure(loopRange().fromMeasure))
  $('#score').addEventListener('click', seekToClick)
  $('#fit-toggle').addEventListener('click', () => {
    setPressed('#fit-toggle', !pressed('#fit-toggle'))
    paintKeyboard()
  })
  for (const button of document.querySelectorAll<HTMLElement>('[data-mode]')) {
    button.addEventListener('click', () => {
      mode = button.dataset.mode as ViewMode
      applyViewMode()
      try {
        localStorage.setItem('view-mode', mode)
      } catch {}
    })
  }
  $('#dynamics').addEventListener('change', () => {
    const mode = $<HTMLSelectElement>('#dynamics').value as DynamicsMode
    if (state.player) state.player.dynamics = mode
    paintKeyboard()
    try {
      localStorage.setItem('dynamics', mode)
    } catch {}
  })
  $('#voice').addEventListener('change', () => {
    const value = $<HTMLSelectElement>('#voice').value as Voice
    setVoice(value)
    try {
      localStorage.setItem('voice', value)
    } catch {}
  })
  $('#settings-save').addEventListener('click', () => void guard(saveSettings))
  $('#settings-clear-key').addEventListener('click', () => void guard(async () => {
    await api.setApiKey(null)
    await renderSettings()
  }))
  $('#task-cancel').addEventListener('click', () => void api.cancelTask())
  api.onTaskProgress((value) => {
    const p = value as TaskProgress | null
    $('#task').hidden = !p
    if (p) {
      $('#task-message').textContent = p.message ?? p.stage
      $<HTMLProgressElement>('#task-bar').value = p.ratio ?? 0
    }
  })
  api.onTaskLog((value) => {
    const log = value as { level: string; message: string }
    if (log.level !== 'info') notice(log.message, log.level === 'error')
  })
  const canvasSize = new ResizeObserver(paintKeyboard)
  canvasSize.observe($('#keyboard'))
  canvasSize.observe($('#waterfall'))
  // Controls give the keyboard back once used, so Space plays and the arrows step notes instead of pressing the last
  // button again or nudging the tempo slider. A menu lets go after a choice, not on the click that opens it.
  document.addEventListener('click', (event) => {
    const target = event.target
    // The target is often the icon's SVG inside a button, so look up from any element.
    if (!event.detail || !(target instanceof Element) || typing(target)) return
    target.closest<HTMLElement>('button, input')?.blur()
  })
  document.addEventListener('change', (event) => {
    if (event.target instanceof HTMLSelectElement) event.target.blur()
  })
  window.addEventListener('keydown', (event) => {
    // Leave Space and arrow keys to controls reached with Tab.
    const target = event.target
    const control = typing(target) || target instanceof HTMLSelectElement || target instanceof HTMLInputElement
    if (event.code === 'Space' && target instanceof HTMLButtonElement) return
    if (event.code === 'Space' && !control && !$('#view-practice').hidden) {
      event.preventDefault()
      void guard(togglePlay)
    }
    // Left and right step one note back or forward while paused, to study the hand shape chord by chord.
    const dir = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (dir && !control && !$('#view-practice').hidden && state.player && !state.player.playing) {
      event.preventDefault()
      void guard(() => stepNote(dir))
    }
  })
}

paintIcons()
wire()
try {
  const dynamics = localStorage.getItem('dynamics')
  if (dynamics === 'even' || dynamics === 'score') $<HTMLSelectElement>('#dynamics').value = dynamics
  const savedMode = localStorage.getItem('view-mode') as ViewMode
  if (savedMode === '3d' || savedMode === 'waterfall') mode = savedMode
  $<HTMLSelectElement>('#voice').value = localStorage.getItem('voice') === 'digital' ? 'digital' : 'grand'
} catch {}
setVoice($<HTMLSelectElement>('#voice').value as Voice)
restoreToggles()
show('library')
void guard(setupMidi)
