// What the traveller goes through, as the journey would say it. `at` is set again in every step.
const air = (j, more) => ({ air: true, alt: 0.7, flow: 0.7, vel: j.head.map((x, i) => x * 6 + j.up[i] * (more.rise ?? 0)), mark: { u: 0, v: 0, t: more.left ?? 1, on: true }, strides: more.strides ?? 1 });

/** A second of coming down, and then the ground. */
const landing = (t) => (t < 0 ? { mode: 'fall', alt: 4, since: 30 } : { mode: 'moon', air: false, strides: 0, squat: 0, since: t });
/** A second of crouching, and then the leap. */
const leaving = (t) => (t < 0 ? { mode: 'moon', air: false, squat: 0.95, charge: 1 } : { mode: 'launch', since: t, air: true });
/** The hands at the flag, `t` seconds after the key. */
const flag = (j, t) => {
  if (t < 0) return { air: false };
  if (!j.work) j.plant();
  if (t < 1 / 90) j.work = { t: 0, take: false };
  else j.labour(1 / 60);
  return { air: false };
};

export const MOMENTS = [
  { name: 'Drifting', at: { mode: 'drift', thrust: 0 } },
  { name: 'Slowing down', at: { mode: 'drift', thrust: 0, slowing: 1 } },
  { name: 'Pushing on', at: { mode: 'drift', thrust: 1 } },
  { name: 'Turning right', at: { mode: 'drift', thrust: 0, spin: [-0.75, 0] } },
  { name: 'Reaching for a world', at: { mode: 'drift', thrust: 0, reach: 1 } },
  { name: 'Falling', at: { mode: 'fall', alt: 1500, since: 9 } },
  { name: 'Braking', at: { mode: 'fall', alt: 250, since: 20 } },
  { name: 'About to land', at: { mode: 'fall', alt: 4, since: 30 } },
  { name: 'Landed, 0.3 s', moon: true, seconds: 1.3, at: (_, t) => landing(t - 1) },
  { name: 'Landed, 1.2 s', moon: true, seconds: 2.2, at: (_, t) => landing(t - 1) },
  { name: 'Standing', moon: true, at: { air: false, squat: 0, charge: 0, since: 9 } },
  { name: 'Bounding, up', moon: true, at: (j) => air(j, { rise: 1.6, left: 1.7 }) },
  { name: 'Bounding, down', moon: true, at: (j) => air(j, { rise: -1.4, left: 0.15 }) },
  { name: 'Crouching to leave', moon: true, at: { air: false, squat: 0.95, charge: 1 } },
  ...[0.25, 0.6, 0.95, 1.1, 1.2, 1.5].map((t) => ({ name: `Flag, ${t} s`, moon: true, seconds: t + 1, at: (j, now) => flag(j, now - 1) })),
  { name: 'Leaving, 0.5 s', moon: true, seconds: 1.5, at: (_, t) => leaving(t - 1) },
  { name: 'Leaving, 4 s', moon: true, seconds: 5, at: (_, t) => leaving(t - 1) },
  { name: 'Leaving, 9 s', moon: true, seconds: 10, at: (_, t) => leaving(t - 1) },
];
