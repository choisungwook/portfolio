// The pose sheet: every moment of the traveller, drawn by the game itself, side by side. Open
// /testkit/sheet.html on the development server after changing `poses.js` or the suit. It is not uploaded.

import { Dust } from '/js/dust.js';
import { context } from '/js/gl.js';
import { Ground, R, toSphere } from '/js/ground.js';
import { Guide } from '/js/guide.js';
import { Journey, hands } from '/js/journey.js';
import { cross, mad, norm, scale, set, vec } from '/js/math.js';
import { Renderer } from '/js/render.js';
import { Longing } from '/js/sky.js';
import { Suit } from '/js/suit.js';
import { MOMENTS } from './moments.js';

const CELL = 400, VIEWS = [['behind', 0.45], ['the side', 1.57], ['the front', 2.75]];
const canvas = document.getElementById('view');
const ground = new Ground(), renderer = new Renderer(context(canvas), ground);
for (const _ of renderer.make()) await new Promise((r) => setTimeout(r));

const wanted = new URLSearchParams(location.search).get('only')?.split(',');
const list = MOMENTS.filter((m) => !wanted || wanted.some((w) => m.name.toLowerCase().includes(w)));
const across = Math.max(1, Math.min(9, VIEWS.length * Number(new URLSearchParams(location.search).get('across') ?? 3)));
const sheet = document.getElementById('sheet');
sheet.width = CELL * across;
sheet.height = CELL * Math.ceil((list.length * VIEWS.length) / across);
const pen = sheet.getContext('2d');
pen.font = '600 19px sans-serif';

let cell = 0;
for (const { name, moon, at, seconds = 4, play } of list) {
  const j = new Journey(ground), suit = new Suit(), dust = new Dust(ground), hand = hands();
  if (moon) {
    toSphere(j.pos, 4, 6, R + ground.height(4, 6));
    set(j.vel, 0, 0, 0);
    j.hold();
    j.mode = 'moon';
    j.axes();
    for (let i = 0; i < 240; i++) j.step(hands());
  }
  for (let t = 0; t < seconds; t += 1 / 60) {
    play?.(j, t, hand);
    Object.assign(j, typeof at === 'function' ? at(j, t) : at);
    suit.reach = j.reach ?? 0;
    suit.pose(j, 1 / 60);
    dust.jet(j, suit, 1 / 60);
  }
  const side = norm(vec(), cross(vec(), j.fwd, j.up)), middle = mad(vec(), mad(vec(), j.pos, norm(vec(), j.pos), 0.95), j.up, 0.3);
  for (const [from, turn] of VIEWS) {
    const cam = { x: vec(), y: vec(), z: vec(), eye: vec(), angle: () => 0.62 };
    mad(cam.z, mad(cam.z, scale(cam.z, j.fwd, -Math.cos(turn)), side, Math.sin(turn)), j.up, 0.16);
    norm(cam.z, cam.z);
    mad(cam.eye, middle, cam.z, 5.2);
    norm(cam.x, cross(cam.x, j.up, cam.z));
    cross(cam.y, cam.z, cam.x);
    const s = { j, cam, suit, dust, longing: new Longing(), lesson: new Guide().lesson, width: CELL, height: CELL, clock: 0, wave: 0, byFlag: true };
    renderer.frame(s, 1);
    const x = (cell % across) * CELL, y = Math.floor(cell / across) * CELL;
    pen.drawImage(canvas, x, y);
    pen.fillStyle = '#000a';
    pen.fillRect(x, y, CELL, 30);
    pen.fillStyle = '#fff';
    pen.fillText(`${name}, from ${from}`, x + 12, y + 21);
    cell++;
  }
}
document.title = 'Pose sheet, ready';
