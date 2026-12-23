import test from 'node:test';
import assert from 'node:assert/strict';
import { dist, len, sub, vec } from '../src/js/math.js';
import { ground, play } from './pilot.js';
import { R, toPlane } from '../src/js/ground.js';

const between = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * 57.2958;

test('the camera never cuts, jerks, or goes into the ground, all the way round', () => {
  let q = null, turned = null, off = null, moved = null, modes = new Set(), mode = '';
  const uv = [0, 0], o = vec(), worst = { turn: 0, jerk: 0, step: 0, kick: 0, low: 99, far: 0 };
  play(260, {
    each: (t, cam, j) => {
      modes.add(j.mode);
      const at = `${j.mode}${j.mode === mode ? '' : ' (first frame)'} at ${t.toFixed(1)} s`;
      mode = j.mode;
      sub(o, cam.eye, j.pos);
      if (q) {
        const turn = between(q, cam.q), move = dist(o, off);
        worst.turn = Math.max(worst.turn, turn);
        assert.ok(turn < 1.6, `turned ${turn.toFixed(2)} degrees in one frame: ${at}`);
        assert.ok(move < 0.6, `moved ${move.toFixed(2)} m against the traveller in one frame: ${at}`);
        if (turned !== null) {
          assert.ok(Math.abs(turn - turned) < 0.2, `turning changed by ${(turn - turned).toFixed(2)} degrees in one frame: ${at}`);
          assert.ok(Math.abs(move - moved) < 0.12, `speed of the camera changed by ${(move - moved).toFixed(3)} m in one frame: ${at}`);
          worst.jerk = Math.max(worst.jerk, Math.abs(turn - turned));
          worst.kick = Math.max(worst.kick, Math.abs(move - moved));
        }
        turned = turn;
        moved = move;
      }
      q = [...cam.q];
      off = [...o];
      worst.far = Math.max(worst.far, len(o));
      if (len(cam.eye) < R + 100) {
        toPlane(uv, cam.eye);
        const over = len(cam.eye) - R - ground.height(uv[0], uv[1]);
        worst.low = Math.min(worst.low, over);
        assert.ok(over > 0.3, `eye ${over.toFixed(2)} m over the ground: ${at}`);
      }
    },
  });
  assert.deepEqual([...modes].sort(), ['drift', 'fall', 'launch', 'moon']);
  assert.ok(worst.far < 40, JSON.stringify(worst));
});

test('left alone in space, the camera drifts far off, and comes back without a jump', () => {
  let off = null, far = 0, k = 0;
  const o = vec();
  play(80, {
    how: () => {},
    busy: (t) => t > 60,
    each: (t, cam, j) => {
      sub(o, cam.eye, j.pos);
      if (off) assert.ok(dist(o, off) < 1.2, `${dist(o, off)} at ${t}`);
      off = [...o];
      far = Math.max(far, len(o));
      k = len(o);
    },
  });
  assert.ok(far > 60, `${far}`);
  assert.ok(k < 12, `${k}`);
});
