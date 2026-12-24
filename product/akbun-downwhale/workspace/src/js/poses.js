// The pose sheet: how a rider stands at each moment, as numbers. `Rider` mixes these poses and solves the
// limbs, so a new way to stand is a new row here. No picture and no recorded motion: a few hundred bytes.
//
// legs   from the deck to the hips, in metres; about 0.95 is a straight leg
// pull   0: short legs bring the hips down, 1: they bring the board up
// back   how far the hips sit behind the heels (toward the toes when negative)
// fold   how far the chest bends forward, over: how far it leans toward the nose, in radians
// chest  how far the chest is turned from the toes toward the nose, look: the same for the face. 1.57 is
//        straight ahead, because a rider stands side on
// nod    the face up (positive) or down
// front, rear   where each hand is, from its own shoulder: [toward the nose, up, toward the toes]
// curl   the fingers: 0 straight on from the arm, 1 hanging
export const POSES = {
  // On the snow.
  top: { legs: 0.95, pull: 0, back: 0, fold: 0.03, over: 0, chest: 0.5, look: 0.72, nod: 0.02, front: [0.12, -0.47, 0.08], rear: [-0.1, -0.48, 0.1], curl: 0.9 },
  cruise: { legs: 0.76, pull: 0, back: 0.05, fold: 0.34, over: 0.04, chest: 0.72, look: 1.42, nod: -0.06, front: [0.35, -0.22, 0.25], rear: [-0.31, -0.25, 0.0], curl: 0.45 },
  easy: { legs: 0.87, pull: 0, back: 0.02, fold: 0.14, over: -0.02, chest: 0.6, look: 1.2, nod: 0.06, front: [0.18, -0.44, 0.13], rear: [-0.14, -0.46, 0.12], curl: 0.85 },
  tuck: { legs: 0.56, pull: 0, back: 0.14, fold: 0.88, over: 0.12, chest: 0.85, look: 1.46, nod: -0.02, front: [0.3, -0.3, 0.2], rear: [-0.12, -0.3, 0.27], curl: 0.3 },
  // Left, on the heels: sitting into the turn, the front hand leads it. Right, on the toes: knees and hips first.
  heels: { legs: 0.66, pull: 0, back: 0.17, fold: 0.5, over: 0.04, chest: 1.08, look: 1.86, nod: -0.06, front: [0.36, -0.14, 0.04], rear: [-0.2, -0.2, 0.36], curl: 0.3 },
  toes: { legs: 0.7, pull: 0, back: -0.1, fold: 0.2, over: 0.03, chest: 0.45, look: 1.02, nod: -0.1, front: [0.33, -0.2, 0.27], rear: [-0.36, -0.14, 0.06], curl: 0.3 },
  // Off the snow: up on straight legs with the arms swung high, the board drawn up at the top, the legs let
  // down to meet the snow, and the knees taking the weight.
  pop: { legs: 0.94, pull: 0, back: 0, fold: 0.1, over: 0, chest: 0.6, look: 1.38, nod: 0.12, front: [0.36, 0.14, 0.28], rear: [-0.35, 0.12, -0.16], curl: 0 },
  float: { legs: 0.5, pull: 1, back: 0.04, fold: 0.52, over: 0.08, chest: 0.62, look: 1.4, nod: -0.24, front: [0.34, -0.04, 0.34], rear: [-0.27, 0.24, -0.33], curl: 0.1 },
  reach: { legs: 0.86, pull: 0.4, back: 0.03, fold: 0.3, over: 0.05, chest: 0.66, look: 1.4, nod: -0.36, front: [0.35, 0.02, 0.32], rear: [-0.33, 0.08, -0.24], curl: 0.1 },
  land: { legs: 0.54, pull: 0, back: 0.13, fold: 0.72, over: 0.04, chest: 0.7, look: 1.42, nod: -0.12, front: [0.36, -0.16, 0.3], rear: [-0.33, -0.04, -0.12], curl: 0.2 },
};

const NAMES = Object.keys(POSES);
const FLAT = NAMES.map((name) => {
  const p = POSES[name];
  return Float64Array.of(p.legs, p.pull, p.back, p.fold, p.over, p.chest, p.look, p.nod, ...p.front, ...p.rear, p.curl);
});
export const WIDE = FLAT[0].length;

const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * How much of each pose this moment asks for. All of them together make 1.
 * at: { stand, still, crouch, lean, speed, air, rise, landIn, landed }
 *   stand 1 at the top; still 1 in deep snow; air 1 off the snow; rise: how quickly it leaves the snow, m/s;
 *   landIn: seconds until it is back; landed: 1 at the landing, dying away
 */
export function moment(at, out = {}) {
  for (const name of NAMES) out[name] = 0;
  let left = 1;
  const take = (name, share) => {
    const w = left * clamp(share);
    out[name] += w;
    left -= w;
  };
  const air = clamp(at.air);
  if (air > 0) {
    const reach = 1 - smooth(0.12, 0.42, at.landIn);
    const pop = smooth(2.4, 4.4, at.rise);
    out.reach = air * reach;
    out.pop = air * (1 - reach) * pop;
    out.float = air * (1 - reach) * (1 - pop);
    left = 1 - air;
  }
  take('top', at.stand);
  take('land', at.landed);
  const edge = Math.abs(at.lean) ** 0.8 * clamp(at.speed / 7);
  take(at.lean < 0 ? 'heels' : 'toes', edge * 0.9);
  take('tuck', at.crouch * 1.1);
  take('easy', at.still * 0.9 + 0.5 * (1 - clamp(at.speed / 9)));
  out.cruise += left;
  return out;
}

/** The poses mixed by those shares, as one row of numbers in the order of `FLAT`. */
export function mixed(shares, out = new Float64Array(WIDE)) {
  out.fill(0);
  NAMES.forEach((name, i) => {
    const w = shares[name];
    if (w) for (let k = 0; k < WIDE; k++) out[k] += FLAT[i][k] * w;
  });
  return out;
}
