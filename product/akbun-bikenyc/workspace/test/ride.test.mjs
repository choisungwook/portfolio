import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCity, crossing, facing, signalAt, streetAt } from '../src/js/plan.js';
import { PLACES, hood } from '../src/js/city.js';
import { SPANS, KERB } from '../src/js/world.js';
import { Ride, MPH } from '../src/js/ride.js';
import { FINDS, look } from '../src/js/finds.js';
import { inside } from '../src/js/geo.js';

const city = buildCity(), at = (a, b, word) => { const n = crossing(city, a, b), r = new Ride(city), yaw = facing(city, n, word); r.place(n.x, n.z, yaw); return r; };
const run = (r, seconds, key) => { for (let t = 0; t < seconds; t += 1 / 60) r.step(1 / 60, { turn: 0, ...key, hop: key.hop && t === 0 }); return r; };

test('the city is whole: streets, blocks and starting places', () => {
  assert.ok(city.blocks.length > 2000 && city.buildings.length > 60000);
  for (const p of PLACES) assert.ok(crossing(city, p.a, p.b), `${p.a} and ${p.b} do not meet`);
  assert.equal(streetAt(city, at('Perry Street', 'Bleecker Street', 'east').x, at('Perry Street', 'Bleecker Street', 'east').z).name.length > 0, true);
});

test('pedalling reaches a cruising speed, standing goes faster, brakes stop', () => {
  const r = at('Fifth Avenue', 'East 21st Street', 'north'); run(r, 14, { pedal: true }); const cruise = r.v * MPH;
  assert.ok(cruise > 15 && cruise < 21, `cruise ${cruise}`); run(r, 10, { pedal: true, stand: true }); assert.ok(r.v * MPH > cruise + 3); assert.ok(r.v * MPH > 24, 'the speed find must be reachable');
  const x = r.x, z = r.z; for (let i = 0; i < 300 && r.v > 0.2; i++) r.step(1 / 60, { turn: 0, brake: true }); assert.ok(Math.hypot(r.x - x, r.z - z) < 14);
});

test('D turns right, and the lean goes into the turn', () => {
  const r = at('Fifth Avenue', 'East 21st Street', 'north'); run(r, 2, { pedal: true }); const yaw = r.yaw; run(r, 0.6, { pedal: true, turn: 1 }); assert.ok(r.yaw > yaw && r.lean > 0.05);
});

test('nobody rides through a building, whichever way they push', () => {
  const r = at('Greene Street', 'Spring Street', 'north');
  for (let i = 0; i < 24; i++) { run(r, 2.5, { pedal: true, stand: true, turn: i % 3 ? 0 : i % 2 ? 1 : -1 }); for (const b of city.solid.at(r.x, r.z)) assert.ok(!inside(b.poly, r.x, r.z), `inside a building at ${r.x}, ${r.z}`); }
});

test('a hop leaves the ground and lands, and a kerb lifts the bike', () => {
  const r = at('Fifth Avenue', 'East 21st Street', 'north'); run(r, 3, { pedal: true }); r.step(1 / 60, { turn: 0, hop: true }); let top = 0; for (let i = 0; i < 90; i++) { r.step(1 / 60, { turn: 0 }); top = Math.max(top, r.y); } assert.ok(top > 0.3 && !r.air && r.y < 0.2);
  const b = city.blocks.find((k) => !k.park && k.curb.length > 3); const c = b.curb.reduce((s, p) => [s[0] + p.x / b.curb.length, s[1] + p.z / b.curb.length], [0, 0]); assert.equal(r.ground(...c), KERB);
});

test('the Brooklyn Bridge can be ridden up, over, and back off', () => {
  const s = SPANS.find((k) => k.name === 'Brooklyn Bridge'), r = new Ride(city); r.place(s.p.x + s.dx * 8, s.p.z + s.dz * 8, Math.atan2(s.dx, -s.dz)); let top = 0;
  for (let i = 0; i < 60 * 240 && r.along(s, r.x, r.z).t < 0.97; i++) { r.step(1 / 60, { turn: 0, pedal: true }); top = Math.max(top, r.y); }
  assert.ok(top > 30, `top ${top}`); assert.ok(r.along(s, r.x, r.z).t > 0.9, 'did not get across');
  r.yaw += Math.PI; for (let i = 0; i < 60 * 240 && r.deck; i++) r.step(1 / 60, { turn: 0, pedal: true }); assert.equal(r.deck, null); assert.ok(r.y < 1);
});

test('the river is not rideable', () => {
  const r = at('West Street', 'Canal Street', 'west'); run(r, 25, { pedal: true, stand: true }); assert.ok(inside(city.shore, r.x, r.z));
});

test('one direction has green while the other has red', () => {
  for (let t = 0; t < 60; t += 0.5) assert.ok(!(signalAt(100, -900, true, t) === 'go' && signalAt(100, -900, false, t) !== 'stop'), `both open at ${t}`);
});

test('finds are unique, on the island, and found by going there', () => {
  assert.equal(new Set(FINDS.map((f) => f.id)).size, FINDS.length);
  for (const f of FINDS.filter((k) => k.at)) {
    let reach = false; for (const e of city.edgeGrid.near(f.at[0], f.at[1], f.r)) { const a = city.nodes[e.a], b = city.nodes[e.b]; for (let k = 0; k <= 1; k += 0.05) if (Math.hypot(a.x + (b.x - a.x) * k - f.at[0], a.z + (b.z - a.z) * k - f.at[1]) < f.r) reach = true; }
    assert.ok(reach, `${f.title} cannot be reached from a street`); assert.ok(hood(...f.at));
    assert.ok(look({ ride: { x: f.at[0], z: f.at[1], v: 0 } }, new Set()).includes(f));
  }
});
