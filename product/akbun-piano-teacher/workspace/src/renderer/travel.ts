import { MathUtils } from 'three'

// White-key widths per millisecond, independent of playback and display frame rates.
const SPEED = 0.052
const ACCEL = 0.00063
export const LOOKAHEAD = 1050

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
