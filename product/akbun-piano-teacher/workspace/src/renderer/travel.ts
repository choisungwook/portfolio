import { MathUtils } from 'three'

// White-key widths per millisecond, independent of playback and display frame rates.
const SPEED = 0.052
const ACCEL = 0.00063
export const LEAP = 2.1

export function palmCenter(chord: { f: number; key: { x: number } }[], dir: number): number {
  return chord.reduce((sum, { key, f }) => sum + key.x + dir * (2.29 - f), 0) / chord.length
}

export function arrivalLead(distance: number): number {
  return travelTime(distance) + 36
}

export function isolatedTravelTime(distance: number): number {
  // At contact a fingertip can cover the last quarter of a white key while the palm brakes.
  return travelTime(distance) - Math.sqrt(2 * 0.27 / ACCEL)
}

export const LOOKAHEAD = arrivalLead(56)

export function travelTime(distance: number): number {
  const ramp = SPEED / ACCEL
  return distance < SPEED * ramp ? 2 * Math.sqrt(distance / ACCEL) : distance / SPEED + ramp
}

export class HandTravel {
  x = NaN
  speed = 0
  target = 0
  lift = 0

  get moving(): boolean {
    return Math.abs(this.target - this.x) > 0.01 || Math.abs(this.speed) > 0.0001
  }

  move(target: number, elapsed: number): void {
    if (!Number.isFinite(this.x)) this.x = target
    this.target = target
    for (let remaining = elapsed; remaining > 0; remaining -= 4) {
      const dt = Math.min(remaining, 4)
      const error = target - this.x
      const brake = Math.sqrt(2 * ACCEL * Math.abs(error))
      const goal = Math.sign(error) * Math.min(SPEED, brake, Math.abs(error) / dt)
      this.speed += MathUtils.clamp(goal - this.speed, -ACCEL * dt, ACCEL * dt)
      this.x += this.speed * dt
    }
    this.lift = MathUtils.smoothstep(Math.abs(this.speed), 0.012, SPEED)
  }
}
