import * as THREE from 'three'
import { contactDepth, fingerPath, homeX, knuckles, radii } from './finger.ts'
import { arrivalLead, HandTravel, LEAP, palmCenter } from './travel.ts'
import { BLACK, WHITE } from './key-layout.ts'
import type { KeyMark } from './keyboard.ts'

type Hand = { palm: THREE.Group; dir: number; tips: THREE.Vector3[]; rest?: number; travel?: HandTravel; landing?: { x: number; untilMs: number } }
type Contact = { f: number; key: { x: number; black: boolean; press: number } }
type Ready = Contact & { phase: number; untilMs: number }

function chordSpread(contacts: Contact[]): number {
  const xs = contacts.map(({ key }) => key.x)
  return THREE.MathUtils.smoothstep(Math.max(...xs) - Math.min(...xs), 4, 7)
}

export function strikeLift(phase: number): number {
  return THREE.MathUtils.smoothstep(phase, 0.49, 0.73) * (1 - THREE.MathUtils.smoothstep(phase, 0.73, 1))
}

export function poseHand(hand: Hand, held: Contact[], upcoming: Ready[], palmX: number, marks: KeyMark[], elapsed: number) {
  const ease = (ms: number) => 1 - Math.exp(-elapsed / ms)
  hand.travel ??= new HandTravel()
  const travel = hand.travel
  const next = upcoming[0]
  const chord = upcoming.filter((n) => n.untilMs < next.untilMs + 1)
  const landing = next ? palmCenter(chord, hand.dir) : undefined
  if (hand.landing && (landing !== hand.landing.x || next.untilMs > hand.landing.untilMs)) hand.landing = undefined
  if (landing !== undefined) {
    const distance = Math.abs(landing - (Number.isFinite(travel.x) ? travel.x : palmX))
    if (hand.landing || (next.untilMs <= arrivalLead(distance) && (!held.length || distance > LEAP))) {
      hand.landing = { x: landing, untilMs: next.untilMs }
    }
  }
  travel.move(hand.landing?.x ?? palmX, elapsed)
  if (Math.abs(travel.x - palmX) > (hand.landing ? 0.72 : 1.1)) held = []
  const flying = travel.lift
  const drift = travel.speed * 34
  const rest = hand.rest ?? 0
  const opening = THREE.MathUtils.smoothstep(next?.phase ?? 0, 0.05, 0.83)
  const spread = Math.max(chordSpread(held), chordSpread(chord) * opening)
  const reach = ({ f, key }: Contact) => key.black ? [2.21, 1.09, 0.94, 1.19, 1.76][f] : 0
  const advance = Math.max(0, ...chord.map((n) => reach(n) * THREE.MathUtils.smoothstep(n.phase, 0, 0.8)))
  const forward = Math.max(advance * (held.length ? 0.32 : 1), ...held.map(reach))
  const palm = hand.palm.position
  const initial = palm.z === 0
  const pressure = marks.reduce((max, m) => Math.max(max, (m.velocity ?? 0.7) * Math.exp(-5 * (m.progress ?? 0))), 0)
  const lift = next ? Math.sin(Math.PI * next.phase) : 0
  const height = 2.15 + rest * 0.52 + forward * 0.12 - spread * 0.56 - pressure * 0.36 + lift * 0.23 + flying * 1.42
  const depth = 4.02 + rest * 3.55 + flying * 0.68 - Math.max(forward + spread * (0.3 + forward * 0.21), spread * 0.68)
  palm.x = travel.x
  palm.y += (height - palm.y) * (initial ? 1 : ease(34))
  palm.z += (depth - palm.z) * (initial ? 1 : ease(44))
  const roll = held.reduce((sum, { f }) => sum + 2 - f, 0) / Math.max(1, held.length)
  hand.palm.rotation.z += (hand.dir * roll * 0.067 + drift * 0.065 - hand.palm.rotation.z) * ease(58)
  hand.palm.rotation.x += (pressure * 0.092 - lift * 0.083 - flying * 0.15 - hand.palm.rotation.x) * ease(54)
  const yaw = THREE.MathUtils.clamp((palm.x - hand.dir * 6) * -0.017 - drift * 0.067, -0.3, 0.3) * (1 - spread * 0.8)
  hand.palm.rotation.y += (yaw - hand.palm.rotation.y) * ease(69)
  const bases = knuckles(spread)
  const world = (p: THREE.Vector3) => p.clone().multiply(hand.palm.scale).applyQuaternion(hand.palm.quaternion).add(palm)
  const inverse = hand.palm.quaternion.clone().invert()
  const paths = hand.tips.map((tip, f) => {
    const key = held.find((item) => item.f === f)?.key
    const ready = upcoming.find((n) => n.f === f)
    const phase = ready?.phase ?? 0
    const prep = THREE.MathUtils.smoothstep(phase, 0, 0.8)
    const arc = key ? strikeLift(phase) : Math.sin(phase * Math.PI)
    const base = world(bases[f])
    const home = palm.x + hand.dir * (homeX[f] + spread * (f - 2) * 0.36)
    const offset = ready ? THREE.MathUtils.clamp(ready.key.x - home, -1.4, 1.4) * prep : 0
    let x = key?.x ?? home + offset
    if (!key) {
      for (const other of held) {
        const sign = Math.sign(f - other.f) * hand.dir
        if ((x - other.key.x) * sign < 0.7 * Math.abs(f - other.f)) x = other.key.x + 0.7 * (f - other.f) * hand.dir
      }
    }
    const radius = radii[f] * 0.86
    const black = key?.black ?? (ready?.key.black && phase > 0.5)
    const floor = black ? BLACK.h : 0
    const hover = [0.18, 0.34, 0.29, 0.22, 0.15][f] * (1 - prep) + arc * 0.63 + flying * 1.14 + rest * 0.62
    let y = radius + (key ? floor - key.press * 0.77 + arc * 0.37 : Math.max(floor, forward * 0.49 * (1 - prep)) + hover)
    const preferred = contactDepth(base, x, y, f, arc)
    const contact = THREE.MathUtils.clamp(preferred, black ? -1.7 : 1.15 - 0.18 * forward, black ? 0.41 : 2.68)
    const z = key ? contact : THREE.MathUtils.lerp(preferred, contact, prep)
    if (key) y = floor - key.press * (z + 3) / (key.black ? BLACK.d : WHITE.d) + radius + arc * 0.37
    else if (z < 1.14) y = Math.max(y, BLACK.h + radius + 0.1)
    const target = new THREE.Vector3(x, y, z).sub(palm).applyQuaternion(inverse).multiply(hand.palm.scale)
    if (initial) tip.copy(target)
    else {
      const delta = target.sub(tip).multiplyScalar(ease(key ? 16 : 36 - 15 * prep))
      tip.add(delta.clampLength(0, elapsed * 0.035))
    }
    return fingerPath(bases[f], tip, f)
  })
  return paths
}
