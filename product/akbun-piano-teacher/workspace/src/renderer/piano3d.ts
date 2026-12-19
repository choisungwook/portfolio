import * as THREE from 'three'
import { REACH } from '../core/fingering.ts'
import type { Hand } from '../core/model.ts'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { BLACK, WHITE, fullRange, keys, type KeyRange } from './key-layout.ts'
import { radii } from './finger.ts'
import { poseHand, strikeLift } from './hand-pose.ts'
import { HandTravel } from './travel.ts'
import { Pianist } from './pianist.ts'
import { buildSkin } from './hand.ts'
import { PianoCamera, wireCamera } from './piano-camera.ts'
import type { KeyMark } from './keyboard.ts'

const LOW = 21
const HIGH = 108
const W = 1 // white key pitch
const PRESS = 0.32
type Key = { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial; base: THREE.Color; x: number; black: boolean; press: number; number?: THREE.Sprite }
type HandModel = { rest: number; travel: HandTravel; palm: THREE.Group; skin: ReturnType<typeof buildSkin>; tips: THREE.Vector3[]; anchor: number; dir: 1 | -1 }

function cssColor(name: string, fallback: string): THREE.Color {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return new THREE.Color(value || fallback)
}

// Finger numbers 1-5 drawn on a sounding key, on a disc tinted by hand.
const FINGER_TEXTURES: THREE.CanvasTexture[] = []
function fingerTexture(finger: number): THREE.CanvasTexture {
  if (!FINGER_TEXTURES[finger]) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const g = canvas.getContext('2d')!
    g.fillStyle = '#ffffff'
    g.beginPath()
    g.arc(32, 32, 31, 0, Math.PI * 2)
    g.fill()
    g.lineWidth = 3
    g.strokeStyle = '#10182b80'
    g.stroke()
    g.fillStyle = '#081329'
    g.font = '800 44px system-ui'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(String(finger), 32, 35)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    FINGER_TEXTURES[finger] = texture
  }
  return FINGER_TEXTURES[finger]
}

function labelTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 64
  const g = canvas.getContext('2d')!
  g.fillStyle = '#5a6375'
  g.font = '700 48px system-ui'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, 64, 34)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export class Piano3D {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private view = new PianoCamera()
  private pianist = new Pianist()
  private pedal = 0
  private lastFrame = 0
  private updateCamera: () => void
  private upcoming: KeyMark[] = []
  private colors = {
    R: cssColor('--right', '#559fff'), L: cssColor('--left', '#42d7ad'),
    played: cssColor('--played', '#ffae45'), wrong: cssColor('--wrong', '#bb3044'), missed: cssColor('--missed', '#909ab0'),
  }
  private keys = new Map<number, Key>()
  private hands: Record<Hand, HandModel>
  private handsVisible = true
  private activeHands: Hand[] = ['R', 'L']
  private numbersVisible = true
  private marks: KeyMark[] = []
  private frame = 0
  private remaining = 0
  private running = false
  private observer: ResizeObserver
  private container: HTMLElement

  constructor(container: HTMLElement) {
    this.container = container
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    container.append(this.renderer.domElement)

    this.scene.add(new THREE.HemisphereLight(0xfff9ee, 0x939cbf, 1.18))
    const sun = new THREE.DirectionalLight(0xfff7ee, 2.18)
    sun.position.set(-19, 63, 16)
    sun.target.position.set(0, -4, 10)
    this.scene.add(sun.target)
    sun.shadow.normalBias = 0.025
    sun.shadow.bias = -0.0002
    sun.shadow.radius = 2
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 125 })
    const rim = new THREE.DirectionalLight(0xb5d7ff, 1.15)
    rim.position.set(4, 3, -12)
    this.scene.add(sun, rim)

    this.buildPiano()
    this.scene.add(this.pianist.stage, this.pianist.body, this.pianist.arms)
    const fill = new THREE.DirectionalLight(0xf5edff, 1.3)
    fill.position.set(25, 18, 14)
    this.scene.add(fill)
    this.hands = { R: this.buildHand(1), L: this.buildHand(-1) }
    this.hands.R.anchor = this.keyX(60)
    this.hands.L.anchor = this.keyX(55)

    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(container)
    this.updateCamera = wireCamera(container, this.view, () => this.redraw())
    this.resize()
  }

  setNumbersVisible(visible: boolean): void {
    this.numbersVisible = visible
  }

  setHandsVisible(visible: boolean): void {
    this.handsVisible = visible
    this.redraw()
  }

  // Hands with nothing to play around now are hidden, so an idle hand does not sit on the keys the other hand plays.
  setActiveHands(active: Hand[]): void {
    this.activeHands = active
  }

  private showHands(): void {
    const wide = this.view.mode !== 'keys'
    this.pianist.stage.visible = wide
    this.pianist.bench.visible = this.view.mode !== 'pedals'
    this.pianist.body.visible = wide && this.handsVisible
    // Keys is the close-up for learning the hand shape: only the hands, no arms or body crossing the keys.
    this.pianist.arms.visible = wide
    for (const [name, hand] of Object.entries(this.hands) as [Hand, HandModel][]) {
      const visible = this.handsVisible && (wide || this.activeHands.includes(name))
      hand.palm.visible = visible
    }
  }

  palmPositions() {
    return { L: this.hands.L.travel.x, R: this.hands.R.travel.x }
  }

  setMarks(marks: KeyMark[], upcoming: KeyMark[], pedal: number): void {
    this.pedal = pedal
    this.upcoming = upcoming
    this.marks = marks
    this.redraw()
  }

  start(): void {
    this.running = true
    this.redraw()
  }

  private redraw(): void {
    if (!this.running) return
    this.remaining = 24
    if (this.frame) return
    const loop = (time: number) => {
      const elapsed = THREE.MathUtils.clamp(time - this.lastFrame, 1, 100)
      this.lastFrame = time
      this.showHands()
      this.step(elapsed)
      if (this.hands.L.travel.moving || this.hands.R.travel.moving) this.remaining = 24
      const palms = this.activeHands.map((h) => this.hands[h].palm.position.x)
      this.view.frame(palms)
      this.renderer.render(this.scene, this.view.camera)
      this.frame = --this.remaining > 0 ? requestAnimationFrame(loop) : 0
    }
    this.frame = requestAnimationFrame(loop)
  }

  stop(): void {
    this.running = false
    cancelAnimationFrame(this.frame)
    this.frame = 0
  }

  private keyX(pitch: number): number {
    const key = this.keys.get(Math.min(HIGH, Math.max(LOW, pitch)))
    return key ? key.x : 0
  }

  private buildPiano(): void {
    const whiteGeometry = new RoundedBoxGeometry(WHITE.w, WHITE.h, WHITE.d, 2, 0.055)
    const blackGeometry = new RoundedBoxGeometry(BLACK.w, BLACK.h, BLACK.d, 2, 0.075)
    const ivory = new THREE.Color('#eeece7')
    const ebony = new THREE.Color('#151828')
    for (const { pitch, center, label, black } of keys) {
      const base = black ? ebony : ivory
      const material = new THREE.MeshStandardMaterial({ color: base, roughness: black ? 0.29 : 0.42 })
      const mesh = new THREE.Mesh(black ? blackGeometry : whiteGeometry, material)
      const x = center - fullRange.end / 2
      mesh.position.set(x, black ? BLACK.h / 2 : -WHITE.h / 2, black ? BLACK.z : 0)
      mesh.castShadow = mesh.receiveShadow = true
      if (label) {
        const text = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.58), new THREE.MeshBasicMaterial({ map: labelTexture(label), transparent: true }))
        text.rotation.x = -Math.PI / 2
        text.position.set(0, WHITE.h / 2 + 0.01, 2.45)
        mesh.add(text)
      }
      this.scene.add(mesh)
      this.keys.set(pitch, { mesh, material, base, x, black, press: 0 })
    }
    const lacquer = new THREE.MeshStandardMaterial({ color: '#1b2130', roughness: 0.26, metalness: 0.36 })
    const brass = new THREE.MeshStandardMaterial({ color: '#dbaf6a', roughness: 0.3, metalness: 0.42 })
    const felt = new THREE.MeshStandardMaterial({ color: '#a7223c', roughness: 1 })
    const part = (w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material) => {
      const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, 0.09), material)
      mesh.position.set(x, y, z)
      mesh.castShadow = mesh.receiveShadow = true
      this.scene.add(mesh)
    }
    part(54, 1, 9, 0, -1.55, -0.77, lacquer)
    part(54, 2.1, 1.95, 0, -0.2, -4.24, lacquer)
    part(52, 0.28, 0.22, 0, 0.09, -3.13, felt)
    part(52, 0.06, 0.07, 0, 0.854, -3.66, brass)
    part(53.9, 0.06, 0.09, 0, -1.32, 3.73, brass)
    for (const x of [-26.5, 26.5]) part(0.96, 2.03, 7, x, -0.39, 0.18, lacquer)
  }

  private buildHand(dir: 1 | -1): HandModel {
    const palm = new THREE.Group()
    palm.scale.x = dir
    const skin = buildSkin()
    const cuff = new THREE.MeshStandardMaterial({ color: dir === 1 ? this.colors.R : this.colors.L, roughness: 0.87 })
    const band = new THREE.Mesh(new RoundedBoxGeometry(2.76, 1.86, 0.5, 5, 0.24), cuff)
    band.position.set(0, -0.49, 4.49)
    palm.add(skin.mesh, ...skin.nails, band)
    band.castShadow = band.receiveShadow = true
    this.scene.add(palm)
    return { rest: 0, travel: new HandTravel(), palm, skin, tips: radii.map(() => new THREE.Vector3()), anchor: 0, dir }
  }

  setRange(range: KeyRange): void {
    if (this.view.range === range) return
    this.view.range = range
    this.updateCamera()
  }

  private resize(): void {
    const width = this.container.clientWidth
    const height = this.container.clientHeight
    if (!width || !height) return
    this.renderer.setSize(width, height)
    this.view.aspect = width / height
    this.updateCamera()
  }

  // Which finger takes which key for one hand. Finger 1 is the thumb: lowest for the right hand, highest for the left.
  private assign(hand: HandModel, notes: { pitch: number; finger?: number }[]): Map<number, number> {
    const result = new Map<number, number>()
    const slot = (f: number) => hand.anchor + hand.dir * (f - 1) * W
    const fingered = notes.filter((n) => n.finger)
    if (fingered.length) {
      hand.anchor = fingered.reduce((s, n) => s + this.keyX(n.pitch) - hand.dir * (n.finger! - 1) * W, 0) / fingered.length
    } else if (notes.length) {
      // Move the hand only as far as needed to reach every note.
      const xs = notes.map((n) => this.keyX(n.pitch))
      const low = Math.min(...xs)
      const high = Math.max(...xs)
      const span = 4 * W
      const left = hand.dir === 1 ? hand.anchor : hand.anchor - span
      const shift = low < left ? low - left : high > left + span ? high - (left + span) : 0
      hand.anchor += shift
    }
    for (const note of fingered) result.set(note.finger! - 1, note.pitch)
    const rest = notes.filter((n) => !n.finger).sort((a, b) => (a.pitch - b.pitch) * hand.dir)
    for (const note of rest) {
      const x = this.keyX(note.pitch)
      // Beyond an octave from the thumb the key only lights; a finger stretched there would show an impossible hand.
      const fromThumb = (hand.dir * (x - hand.anchor)) / W
      if (fromThumb < -1 || fromThumb > REACH) continue
      const free = [0, 1, 2, 3, 4].filter((f) => !result.has(f))
      if (!free.length) break
      free.sort((a, b) => Math.abs(slot(a + 1) - x) - Math.abs(slot(b + 1) - x))
      result.set(free[0], note.pitch)
    }
    return result
  }

  private step(elapsed: number): void {
    const ease = (ms: number) => 1 - Math.exp(-elapsed / ms)
    const colors = this.colors
    const byPitch = new Map<number, KeyMark>()
    for (const mark of this.marks) if (!byPitch.has(mark.pitch) || mark.tone !== 'played') byPitch.set(mark.pitch, mark)

    for (const [pitch, key] of this.keys) {
      const mark = byPitch.get(pitch)
      const repeat = this.upcoming.find((n) => n.pitch === pitch)
      const lift = repeat ? strikeLift(repeat.progress ?? 0) : 0
      key.press += ((mark ? PRESS * (1 - lift) : 0) - key.press) * ease(23)
      const depth = key.black ? BLACK.d : WHITE.d
      key.mesh.rotation.x = Math.asin(key.press / depth)
      key.mesh.position.y = (key.black ? BLACK.h / 2 : -WHITE.h / 2) - key.press / 2
      const target = !mark ? key.base : mark.tone === 'guide' ? colors[mark.hand ?? 'R'] : colors[mark.tone]
      key.material.color.lerp(target, ease(28))
      key.material.emissive.copy(target)
      key.material.emissiveIntensity = key.press * 0.85
      const finger = mark?.tone === 'guide' && this.numbersVisible ? mark.finger : undefined
      if (finger) {
        if (!key.number) {
          key.number = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, depthWrite: false }))
          key.number.renderOrder = 2
          key.number.position.set(0, (key.black ? BLACK.h : WHITE.h) / 2 + 0.01, key.black ? -1.34 : -1.36)
          key.mesh.add(key.number)
        }
        key.number.scale.setScalar(0.92 - 0.32 * THREE.MathUtils.smoothstep(Math.abs(this.view.yaw), 35, 78))
        const material = key.number.material
        material.color.copy(target)
        if (material.map !== fingerTexture(finger)) {
          material.map = fingerTexture(finger)
          material.needsUpdate = true
        }
        key.number.visible = true
      } else if (key.number) key.number.visible = false
    }

    for (const handName of ['R', 'L'] as Hand[]) {
      const hand = this.hands[handName]
      const marks = this.marks.filter((m) => m.hand === handName && this.keys.has(m.pitch))
      const assigned = this.assign(hand, marks)
      const upcoming = this.upcoming.filter((note) => note.hand === handName && this.keys.has(note.pitch))
      const active = this.activeHands.includes(handName)
      hand.rest += (Number(!active) - hand.rest) * ease(145)
      const palmX = active ? hand.anchor + hand.dir * 2.29 : hand.dir * 8
      const held = [...assigned].map(([f, pitch]) => ({ f, key: this.keys.get(pitch)! }))
      const ready = upcoming.map((n) => ({ f: n.finger! - 1, key: this.keys.get(n.pitch)!, phase: n.progress ?? 0, untilMs: n.untilMs ?? Infinity }))
      const paths = poseHand(hand, held, ready, palmX, marks, elapsed)
      if (hand.palm.visible) hand.skin.pose(paths)
    }
    this.pianist.pose({ R: this.hands.R.palm, L: this.hands.L.palm }, this.activeHands, this.pedal, elapsed)
  }
}
