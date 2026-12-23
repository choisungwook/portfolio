// The day on the mountain. It is afternoon at the top and dusk in the village, so the
// light follows the way down and not the clock.

import { CLOUD_TOP, FINISH } from './mountain.js';
import { clamp, lerp, norm, smooth } from './math.js';

const AT = [
  { // The summit, above the clouds
    k: 0, high: 13, side: -17, sun: [4.1, 3.25, 2.2], zenith: [0.022, 0.105, 0.44], horizon: [0.32, 0.56, 0.82], glow: [1.5, 1.18, 0.72],
    up: [0.30, 0.42, 0.66], down: [0.26, 0.30, 0.36], haze: 0.00010, night: 0, exposure: 0.92, snow: 0.18, cloud: 1.05,
  },
  { // The ridge
    k: 0.2, high: 11.5, side: -15, sun: [3.9, 2.85, 1.75], zenith: [0.036, 0.115, 0.40], horizon: [0.44, 0.58, 0.70], glow: [1.35, 0.98, 0.56],
    up: [0.30, 0.40, 0.62], down: [0.26, 0.28, 0.33], haze: 0.00012, night: 0, exposure: 0.86, snow: 0.12, cloud: 1.0,
  },
  { // Out from under the cloud
    k: 0.42, high: 8.5, side: -12, sun: [3.9, 2.35, 1.1], zenith: [0.05, 0.125, 0.37], horizon: [0.66, 0.58, 0.52], glow: [1.45, 0.82, 0.36],
    up: [0.28, 0.34, 0.52], down: [0.25, 0.24, 0.27], haze: 0.00024, night: 0, exposure: 1.0, snow: 0.45, cloud: 0.95,
  },
  { // Midway, the sun low
    k: 0.61, high: 4.6, side: -9, sun: [3.5, 1.55, 0.52], zenith: [0.06, 0.095, 0.25], horizon: [0.80, 0.42, 0.28], glow: [1.5, 0.62, 0.22],
    up: [0.21, 0.23, 0.38], down: [0.2, 0.16, 0.19], haze: 0.00030, night: 0.12, exposure: 1.08, snow: 0.35, cloud: 0.9,
  },
  { // In the forest, sunset
    k: 0.76, high: 1.2, side: -7, sun: [1.5, 0.52, 0.2], zenith: [0.035, 0.055, 0.17], horizon: [0.52, 0.25, 0.25], glow: [1.15, 0.42, 0.2],
    up: [0.105, 0.125, 0.25], down: [0.085, 0.085, 0.14], haze: 0.00036, night: 0.5, exposure: 1.3, snow: 0.5, cloud: 0.8,
  },
  { // The village at dusk
    k: 0.93, high: -4.5, side: -6, sun: [0.0, 0.0, 0.0], zenith: [0.012, 0.022, 0.082], horizon: [0.17, 0.115, 0.19], glow: [0.62, 0.22, 0.17],
    up: [0.042, 0.062, 0.145], down: [0.034, 0.042, 0.085], haze: 0.00034, night: 1, exposure: 1.62, snow: 0.8, cloud: 0.7,
  },
];

const mix = (a, b, t) => (Array.isArray(a) ? a.map((v, i) => lerp(v, b[i], t)) : lerp(a, b, t));

/** All the weather at a place on the way down. `eyeY` tells how deep in the cloud we are. */
export function lightAt(s, eyeY) {
  const p = clamp(s / FINISH);
  let i = 0;
  while (i < AT.length - 2 && p > AT[i + 1].k) i++;
  const t = smooth(AT[i].k, AT[i + 1].k, p);
  const l = {};
  for (const k in AT[i]) l[k] = mix(AT[i][k], AT[i + 1][k], t);
  const e = (l.high * Math.PI) / 180, a = (l.side * Math.PI) / 180;
  l.dir = norm([Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)]);
  // Snow in the air is thickest under the cloud.
  const inside = smooth(CLOUD_TOP + 30, CLOUD_TOP - 30, eyeY) * smooth(CLOUD_TOP - 125, CLOUD_TOP - 70, eyeY);
  l.mist = inside * 0.0085;
  l.clouds = 1 - smooth(CLOUD_TOP - 110, CLOUD_TOP - 300, eyeY) * 0.96;
  l.snow = Math.max(l.snow, inside);
  return l;
}
