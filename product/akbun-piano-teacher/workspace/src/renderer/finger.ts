import { MathUtils, Vector3 } from 'three'

const { clamp, degToRad } = MathUtils
const lengths = [
  [1.12, 0.93],
  [1.46, 0.91, 0.65],
  [1.59, 1.04, 0.69],
  [1.51, 0.96, 0.64],
  [1.23, 0.72, 0.56],
]
const bend = [23, 39, 45, 38, 33]
const distal = [0, 0.6, 0.46, 0.53, 0.61]
export const radii = [0.39, 0.335, 0.35, 0.327, 0.286]
export const homeX = [-1.97, -1.07, -0.24, 0.56, 1.31]

export function knuckles(spread: number): Vector3[] {
  return [
    new Vector3(-1.54 - spread * 0.64, -0.97 + spread * 0.32, 0.16),
    new Vector3(-1.11, -0.15, 0.02),
    new Vector3(-0.35, 0, -0.12),
    new Vector3(0.45 + spread * 0.1, -0.13, 0.04),
    new Vector3(1.12 + spread * 0.25, -0.46, 0.3 - spread * 0.12),
  ]
}

function projection(index: number, angle: number) {
  const [a, b, c = 0] = lengths[index]
  const last = angle * (1 + distal[index])
  const x = a + b * Math.cos(angle) + c * Math.cos(last)
  const y = b * Math.sin(angle) + c * Math.sin(last)
  return { span: Math.hypot(x, y), tilt: Math.atan2(y, x) }
}

// The pad can slide along the key. Choose its depth before bending the finger.
export function contactDepth(base: Vector3, x: number, y: number, index: number, lift: number): number {
  const { span } = projection(index, degToRad(bend[index] + lift * 10))
  const depth = Math.sqrt(Math.max(0.25, span * span - (base.x - x) ** 2 - (base.y - y) ** 2))
  return base.z - depth
}

export function fingerPath(base: Vector3, tip: Vector3, index: number): Vector3[] {
  const axis = tip.clone().sub(base)
  const span = axis.length()
  axis.normalize()
  const normal = new Vector3(0, 1, 0).addScaledVector(axis, -axis.y).normalize()
  if (index === 0) normal.applyAxisAngle(axis, -0.82)
  let low = 0
  let high = degToRad(index === 0 ? 35 : 63)
  for (let i = 0; i < 12; i++) {
    const mid = (low + high) / 2
    if (projection(index, mid).span > span) low = mid
    else high = mid
  }
  const { span: reach, tilt } = projection(index, low)
  const scale = clamp(span / reach, 0.9, 1.04)
  const path = [base]
  let angle = tilt
  for (const length of lengths[index]) {
    path.push(path.at(-1)!.clone()
      .addScaledVector(axis, scale * length * Math.cos(angle))
      .addScaledVector(normal, scale * length * Math.sin(angle)))
    angle -= path.length === 2 ? low : low * distal[index]
  }
  return path
}
