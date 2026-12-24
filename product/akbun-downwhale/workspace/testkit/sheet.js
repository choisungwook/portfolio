// The character sheet: every pose of the game, drawn by the game itself, side by side. Open /testkit/sheet.html
// on the development server after changing `poses.js`, `tricks.js` or the rider. It is not part of the page
// that is uploaded.

import { lightAt } from '/js/light.js';
import { add, mul, norm, reject, sub } from '/js/math.js';
import { Mountain, courseYaw, furnish } from '/js/mountain.js';
import { LEVELS } from '/js/quality.js';
import { Renderer } from '/js/render.js';
import { Rider } from '/js/rider.js';
import { Puffs, Tracks } from '/js/snow.js';
import { GRABS } from '/js/tricks.js';

const CELL = 400, ACROSS = 6;
const S = 236, FAST = 20;
const away = { air: 1, landIn: 1, load: 0 };
// name, what the ride says at that moment, then the camera: 0 is behind, 1.57 on the right, 3.14 in front.
const riding = [
  ['Cruise', {}], ['Fast', { crouch: 1 }], ['Left, on the heels', { lean: -1 }], ['Right, on the toes', { lean: 1 }], ['Deep snow', { still: 1, speed: 9 }], ['At the top', { stand: 1, speed: 0 }],
  ['Pop', { ...away, rise: 5.5 }], ['Float', away], ['Reach', { ...away, landIn: 0.05 }], ['Land', { landed: 1, load: 1.8 }], ['Tail first', { back: true }], ['Harbour', { stand: 1, speed: 0, cheer: 1 }],
];
const ROWS = [
  ...riding.slice(0, 6).map(([n, at]) => [`${n}, from the front`, at, 2.2]), ...riding.slice(0, 6).map(([n, at]) => [`${n}, from behind`, at, 0.35]),
  ...riding.slice(6).map(([n, at]) => [`${n}, from the front`, at, 2.2]), ...riding.slice(6).map(([n, at]) => [`${n}, from behind`, at, 0.35]),
  ...Object.entries(GRABS).map(([grab, g]) => [g.name, { ...away, grab }, 1.9]), ['Turnaround, back', { stand: 1, speed: 0 }, -0.94],
];

const mountain = new Mountain();
while (!mountain.bake(200)) await new Promise((r) => setTimeout(r));
const renderer = new Renderer(document.getElementById('view'), LEVELS[0]);
for (const slow of renderer.build(mountain, furnish(mountain))) if (slow) await new Promise((r) => setTimeout(r, 30));

const sheet = document.getElementById('sheet');
sheet.width = CELL * ACROSS;
sheet.height = CELL * Math.ceil(ROWS.length / ACROSS);
const pen = sheet.getContext('2d');
pen.font = '600 19px sans-serif';
const asked = new URLSearchParams(location.search);
const plain = asked.has('plain'); // without words, for the picture in the wiki
const near = asked.has('near'); // hands and arms only
const yaw = courseYaw(S);
const x = 6;
const ground = [x, mountain.height(x, -S), -S];
const up = mountain.normal(x, -S);

ROWS.forEach(([name, { back, landed, speed = FAST, ...at }, turn], i) => {
  const rider = new Rider();
  const way = norm(reject([Math.sin(yaw), 0, -Math.cos(yaw)], up));
  const pos = at.air ? add(ground, [0, 0.9, 0]) : ground;
  for (let k = 0; k < 90; k++) {
    if (landed && k > 80) rider.thump(k === 81 ? 7 : 0);
    rider.pose({ pos, up, forward: mul(way, back ? -1 : 1), vel: mul(way, speed), lean: 0, crouch: 0, air: 0, ...at }, 1 / 60);
  }
  const a = -yaw + turn;
  const eye = add(pos, [Math.sin(a) * 4, 1.5, Math.cos(a) * 4]);
  eye[1] = Math.max(eye[1], mountain.height(eye[0], eye[2]) + 0.6);
  renderer.frame({ eye, look: add(pos, near ? sub(rider.hip, sub(pos, [0, 0.2, 0])) : [0, 1, 0]), fov: near ? 0.36 : 0.72, roll: 0, light: lightAt(S, eye[1]), time: 3, rider, tracks: new Tracks(), puffs: new Puffs(), look0: pos, fade: 0 });
  const [cx, cy] = [(i % ACROSS) * CELL, Math.floor(i / ACROSS) * CELL];
  pen.drawImage(renderer.canvas, cx, cy, CELL, CELL);
  if (plain) return;
  pen.fillStyle = '#0e2a38';
  pen.fillRect(cx, cy, CELL, 30);
  pen.fillStyle = '#fbf7ec';
  pen.fillText(name, cx + 12, cy + 21);
});
document.title = 'Character sheet, ready';
