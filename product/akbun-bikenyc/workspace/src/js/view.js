// The bike and its rider as matrices, and the cameras that follow them.
import { uploadMesh } from './gl.js';
import { bikeFrame, bikeFront, bikeWheel, cranks, hands, rider, thigh, shin, BIKE, LEG } from './models.js';
import { chain, translate, rotX, rotY, rotZ, transform, clamp, damp, lerp, smooth, wrapAngle, norm3, cross3, sub3 } from './math.js';
import T from '../design/tokens.json' with { type: 'json' };

const A = T.lens.bars, C = T.lens.behind, U = T.lens.above;

const HEAD = 0.316, SILVER = [0.84, 0.86, 0.88];

export class BikeView {
  constructor(gl) {
    const up = (b) => uploadMesh(gl, b), C = cranks(); this.crankAt = C.origin;
    this.m = { frame: up(bikeFrame()), front: up(bikeFront()), wheel: up(bikeWheel()), cranks: up(C), hands: up(hands()), rider: up(rider()), thigh: up(thigh()), shin: up(shin()) };
    this.look = { yaw: 0, pitch: 0 }; this.dist = 4.2; this.camYaw = 0; this.up = U.distance; this.tilt = U.pitch;
  }
  /** World matrix of the bike, tipped about whichever wheel is on the ground. */
  root(r) {
    const pivot = r.pitch >= 0 ? [0, 0, BIKE.REAR_AXLE[2]] : [0, 0, BIKE.FRONT_AXLE[2]];
    return chain(translate(r.x, r.y + r.bump * 0.4, r.z), rotY(-r.yaw), rotZ(-r.lean), translate(...BIKE.FRONT_AXLE.map((v, i) => (i === 2 ? v : 0))), rotY(r.skid), translate(0, 0, -BIKE.FRONT_AXLE[2]), translate(...pivot), rotX(r.pitch), translate(...pivot.map((v) => -v)));
  }
  parts(r, eye, first) {
    const M = chain(translate(-eye[0], -eye[1], -eye[2]), this.root(r)), H = BIKE.HEAD_TOP, m = this.m, wobble = r.hands * 0.03 * Math.sin(r.odo * 1.7);
    const front = chain(M, translate(...H), rotX(HEAD), rotY(-(r.steer * 0.9 + wobble)), rotX(-HEAD), translate(...H.map((v) => -v)));
    const out = [], add = (mesh, mat, extra) => out.push({ mesh, m: mat, tint: SILVER, ...extra });
    add(m.frame, M); add(m.front, front); add(m.wheel, chain(front, translate(...BIKE.FRONT_AXLE), rotX(-r.roll))); add(m.wheel, chain(M, translate(...BIKE.REAR_AXLE), rotX(-r.roll))); add(m.cranks, chain(M, translate(...this.crankAt), rotX(-r.crank)));
    if (first) { const drop = r.hands; add(m.hands, chain(front, translate(0, -drop * 0.5, drop * 0.6)), { ghost: true }); }
    const only = first ? { shadow: true } : {}, rise = r.stand * 0.12, body = chain(M, translate(0, rise + Math.sin(r.crank * 2) * 0.008 * r.effort, -r.stand * 0.12), rotZ(Math.sin(r.crank) * 0.03 * r.effort));
    add(m.rider, body, only);
    for (const s of [-1, 1]) { // each leg reaches from the hip to its pedal
      const hip = transform(body, [LEG.HIP[0] * s, LEG.HIP[1], LEG.HIP[2]]).slice(0, 3), foot = transform(chain(M, translate(...this.crankAt), rotX(-r.crank)), [s * 0.13, s * 0.165 + 0.1, 0.02]).slice(0, 3);
      const d = sub3(foot, hip), l = Math.min(Math.hypot(...d), LEG.THIGH + LEG.SHIN - 0.01), n = norm3(d), fwd = transform(M, [0, 0.3, -1], 0).slice(0, 3), side = norm3(cross3(n, fwd)), bend = cross3(side, n);
      const a = Math.acos(clamp((LEG.THIGH ** 2 + l * l - LEG.SHIN ** 2) / (2 * LEG.THIGH * l), -1, 1)), k = [0, 1, 2].map((i) => hip[i] + (n[i] * Math.cos(a) + bend[i] * Math.sin(a)) * LEG.THIGH);
      add(m.thigh, bone(hip, k, side), only); add(m.shin, bone(k, foot, side), only);
    }
    return out;
  }
  /** Where the rider's eyes are. */
  head(r) { return transform(this.root(r), [0, A.height + r.stand * 0.1, A.back]); }
  /** Eye and gaze. mode: 'bars', 'behind', 'above' or 'photo'. */
  camera(r, mode, dt, glance, blocked) {
    const L = this.look, speed = Math.abs(r.v);
    if (mode === 'bars') {
      this.camYaw = r.yaw; const p = this.head(r), yaw = r.yaw + L.yaw + (glance ? Math.PI * 0.92 : 0) + r.steer * 0.14 + clamp(speed / 6) * Math.sin(r.odo * 0.39) * 0.006, shake = clamp(speed / 6), t = r.odo, sway = (a, b) => Math.sin(t * a) * 0.6 + Math.sin(t * b + 1.3) * 0.4;
      const pitch = clamp(L.pitch + A.pitch + r.pitch * 0.4 + shake * sway(0.83, 2.9) * 0.0035, -1.3, 1.2), roll = r.lean * 0.55 + shake * sway(0.47, 1.31) * 0.006 + Math.sin(r.crank) * 0.004 * r.effort;
      return this.pose([p[0], p[1] + Math.sin(r.crank * 2) * 0.006 * r.effort, p[2]], yaw, pitch, roll, A.fov + speed * A.fovPerSpeed);
    }
    this.camYaw = mode === 'photo' ? this.camYaw : damp(this.camYaw - Math.PI * 2 * Math.round((this.camYaw - r.yaw) / (Math.PI * 2)), r.yaw, 4, dt);
    if (mode === 'above') { // stands steeper where a house would be in the way
      const yaw = this.camYaw + L.yaw, lead = this.up * U.ahead, eye = (p) => (k) => [r.x + Math.sin(yaw) * (lead - Math.cos(p) * k), r.y + U.height - Math.sin(p) * k, r.z - Math.cos(yaw) * (lead - Math.cos(p) * k)], shut = (p) => [0.4, 0.7, 1].some((k) => { const e = eye(p)(this.up * k); return blocked(e[0], 1, e[2]); });
      let pitch = clamp(L.pitch + U.pitch, -1.45, -0.45); while (pitch > -1.45 && shut(pitch)) pitch -= 0.05;
      this.tilt = dt ? damp(this.tilt, pitch, 5, dt) : pitch; return this.pose(eye(this.tilt)(this.up), yaw, this.tilt, 0, U.fov);
    }
    const yaw = this.camYaw + L.yaw + (glance ? Math.PI : 0), pitch = clamp(L.pitch + C.pitch, -1.2, 0.5), d = mode === 'photo' ? this.dist : C.distance, cp = Math.cos(pitch), at = [r.x, r.y + C.height, r.z];
    let far = d; const spot = (k) => [at[0] - Math.sin(yaw) * cp * k, Math.max(at[1] - Math.sin(pitch) * k + 0.25, r.y + 0.25), at[2] + Math.cos(yaw) * cp * k];
    while (far > 1.2 && blocked(...spot(far))) far -= 0.3;
    return this.pose(spot(far), yaw, pitch, 0, C.fov);
  }
  pose(eye, yaw, pitch, roll, fov) {
    const cp = Math.cos(pitch), fwd = [Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp], right = [Math.cos(yaw), 0, Math.sin(yaw)], up0 = cross3(right, fwd), c = Math.cos(roll), s = Math.sin(roll);
    return { eye, fwd, up: [0, 1, 2].map((i) => up0[i] * c + right[i] * s), yaw, pitch, fov };
  }
}
const REACH = 0.35, STEEP = -1.38; // metres in front of the eye that the flight turns about, and how far down it looks on the way
/** The flight between a camera in the street (u = 0) and one over the city (u = 1). It rises over the place it
 *  looks at, so that it clears the houses, and turns north and leans back only above the roofs. turn: the
 *  difference in heading of the frame before, so that a rider going south does not flip from left to right. */
export function flight(view, low, high, u, turn) {
  const far = high.eye[1] / -Math.sin(high.pitch), d = REACH * (far / REACH) ** u, a = low.eye.map((v, i) => v + low.fwd[i] * REACH), b = high.eye.map((v, i) => v + high.fwd[i] * far);
  let by = wrapAngle(low.yaw - high.yaw); by += Math.PI * 2 * Math.round((turn - by) / (Math.PI * 2));
  const pitch = lerp(lerp(low.pitch, STEEP, smooth(0, 0.33, u)), high.pitch, smooth(0.62, 1, u)), drift = d / far * smooth(0.35, 0.9, u), at = a.map((v, i) => lerp(v, b[i], drift));
  const c = view.pose([0, 0, 0], high.yaw + by * (1 - smooth(0.5, 0.95, u)), pitch, 0, lerp(low.fov, high.fov, smooth(0, 0.6, u)));
  c.eye = at.map((v, i) => v - c.fwd[i] * d); c.turn = by; return c;
}
/** A limb modelled down -y from its joint, laid from a to b. */
function bone(a, b, side) { const y = norm3(sub3(a, b)), x = norm3(side), z = cross3(x, y); return new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, a[0], a[1], a[2], 1]); }
