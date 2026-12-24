// Riding with the body. No model and no library: the empty room is remembered, whatever
// differs from it is you, and the shape of that says how you stand. The pictures are 64 by 48
// dots, are looked at once, and never leave this file.

import { clamp } from './math.js';

export const W = 64;
export const H = 48;
const N = W * H;

/** Reads a stance from small RGBA pictures. Knows nothing of cameras, so that it can be tested. */
export class Stance {
  constructor() {
    this.forget();
  }
  forget() {
    this.room = null;
    this.still = 0;
    this.last = null;
    this.sum = null;
    this.frames = 0;
    this.level = null;
    this.samples = [];
    this.lost = 0;
    this.up = 0;
    this.mask = new Uint8Array(N);
    this.out = { steer: 0, tuck: 0, armsUp: false, jump: false, held: 0 };
    this.stage = 'empty'; // empty: remember the room, find: wait for you, ride
  }

  /** Brightness and two colours, so that a shadow counts for less than a sleeve. */
  static planes(rgba) {
    const p = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
      const y = 0.3 * r + 0.59 * g + 0.11 * b;
      p[i * 3] = y;
      p[i * 3 + 1] = (r - y) * 1.6;
      p[i * 3 + 2] = (b - y) * 1.6;
    }
    return p;
  }

  see(rgba, dt) {
    const p = Stance.planes(rgba);
    this.out.jump = false;
    if (this.stage === 'empty') this.learn(p, dt);
    else this.look(p, dt);
    this.last = p;
    return this.stage;
  }

  learn(p, dt) {
    let moved = 0;
    if (this.last) for (let i = 0; i < N; i++) if (Math.abs(p[i * 3] - this.last[i * 3]) > 14) moved++;
    if (!this.last || moved > N * 0.012) {
      this.still = 0;
      this.sum = null;
      return;
    }
    this.still += dt;
    if (this.still < 0.6) return;
    this.sum ??= { v: new Float32Array(N * 3), n: 0 };
    for (let i = 0; i < p.length; i++) this.sum.v[i] += p[i];
    this.sum.n++;
    if (this.still > 1.8) {
      this.room = this.sum.v.map((v) => v / this.sum.n);
      this.stage = 'find';
    }
  }

  look(p, dt) {
    const B = this.room;
    // Cameras brighten and darken by themselves: compare after evening that out.
    const ratios = [];
    for (let i = 0; i < N; i += 5) if (B[i * 3] > 12 && !this.mask[i]) ratios.push(p[i * 3] / B[i * 3]);
    ratios.sort((a, b) => a - b);
    const gain = ratios.length > 40 ? clamp(ratios[ratios.length >> 1], 0.6, 1.6) : 1;
    const raw = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const o = i * 3;
      const d = Math.abs(p[o] - B[o] * gain) * 0.8 + Math.abs(p[o + 1] - B[o + 1] * gain) + Math.abs(p[o + 2] - B[o + 2] * gain);
      raw[i] = d > 30 ? 1 : 0;
    }
    const body = largest(clean(raw));
    this.mask = body.mask;
    for (let i = 0; i < N; i++)
      if (!raw[i]) for (let k = 0; k < 3; k++) B[i * 3 + k] += (p[i * 3 + k] / (k ? 1 : gain) - B[i * 3 + k]) * 0.01;

    if (body.area < N * 0.035 || body.area > N * 0.8) {
      this.lost += dt;
      if (this.lost > 0.6) this.rest();
      if (this.stage === 'find') this.samples = [];
      return;
    }
    this.lost = 0;
    const m = measure(body.mask);
    if (this.stage === 'find') {
      this.samples.push(m);
      if (this.samples.length < 12) return;
      const recent = this.samples.slice(-12);
      const spread = (k) => Math.max(...recent.map((s) => s[k])) - Math.min(...recent.map((s) => s[k]));
      if (spread('lean') > 0.12 || spread('top') > 4) return;
      const mid = (k) => recent.map((s) => s[k]).sort((a, b) => a - b)[6];
      this.level = { lean: mid('lean'), top: mid('top'), tall: mid('tall') };
      this.stage = 'ride';
      return;
    }
    const o = this.out;
    const l = this.level;
    const rise = (l.top - m.top) / l.tall;
    const armsUp = rise > (o.armsUp ? 0.07 : 0.12);
    o.jump = armsUp && !o.armsUp;
    o.armsUp = armsUp;
    o.held = armsUp ? o.held + dt : 0;
    const ease = 1 - Math.exp(-14 * dt);
    if (!armsUp) {
      const lean = m.lean - l.lean;
      const want = Math.sign(lean) * clamp((Math.abs(lean) - 0.035) / 0.2);
      o.steer += (want - o.steer) * ease;
      o.tuck += (clamp((-rise - 0.09) / 0.16) - o.tuck) * ease;
      // People drift; what counts as upright drifts slowly with them.
      if (Math.abs(lean) < 0.06) l.lean += lean * 0.25 * dt;
    } else {
      o.steer *= 1 - ease;
      o.tuck *= 1 - ease;
    }
  }

  rest() {
    Object.assign(this.out, { steer: 0, tuck: 0, armsUp: false, jump: false, held: 0 });
  }
  get gone() {
    return this.stage === 'ride' && this.lost > 1.2;
  }
}

/** Drop lone dots, close small holes. */
function clean(a) {
  const o = new Uint8Array(N);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let n = 0, c = 0;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const u = x + i, v = y + j;
          if (u < 0 || v < 0 || u >= W || v >= H) continue;
          n += a[v * W + u];
          c++;
        }
      o[y * W + x] = n * 2 > c ? 1 : 0;
    }
  return o;
}

function largest(a) {
  const seen = new Int32Array(N);
  let best = 0, area = 0, id = 0;
  const stack = [];
  for (let s = 0; s < N; s++) {
    if (!a[s] || seen[s]) continue;
    id++;
    let n = 0;
    stack.push(s);
    seen[s] = id;
    while (stack.length) {
      const i = stack.pop();
      n++;
      const x = i % W;
      for (const [k, ok] of [[i - 1, x > 0], [i + 1, x < W - 1], [i - W, i >= W], [i + W, i < N - W]])
        if (ok && a[k] && !seen[k]) {
          seen[k] = id;
          stack.push(k);
        }
    }
    if (n > area) [area, best] = [n, id];
  }
  return { area, mask: Uint8Array.from(seen, (v) => (v === best && best ? 1 : 0)) };
}

/** lean: how far the upper body stands to the side of the lower (mirrored, right is +). */
export function measure(mask) {
  const rows = [];
  let total = 0;
  for (let y = 0; y < H; y++) {
    let n = 0, sx = 0;
    for (let x = 0; x < W; x++)
      if (mask[y * W + x]) {
        n++;
        sx += x;
      }
    rows.push([n, sx]);
    total += n;
  }
  const at = (part) => {
    let c = 0;
    for (let y = 0; y < H; y++) {
        c += rows[y][0];
        if (c >= total * part) return y;
      }
    return H - 1;
  };
  const top = at(0.012), bottom = at(0.99);
  const tall = Math.max(bottom - top, 6);
  const mean = (a, b) => {
    let n = 0, s = 0, h = 0;
    for (let y = Math.floor(top + tall * a); y <= top + tall * b; y++) {
      n += rows[y]?.[0] ?? 0;
      s += rows[y]?.[1] ?? 0;
      h += (rows[y]?.[0] ?? 0) * y;
    }
    return n ? [s / n, h / n] : null;
  };
  const hi = mean(0, 0.32), lo = mean(0.68, 1);
  const lean = hi && lo ? Math.atan2(-(hi[0] - lo[0]), Math.max(lo[1] - hi[1], 3)) : 0;
  return { lean, top, tall };
}

/** The camera, and the little picture of you. */
export class Body {
  constructor(on) {
    this.on = on;
    this.stance = new Stance();
    this.live = false;
  }

  /** Asking again while the browser still waits for an answer gives the same promise. */
  open(home) {
    this.opening ??= this.start(home)
      .catch((e) => {
        this.close();
        throw e;
      })
      .finally(() => (this.opening = null));
    return this.opening;
  }

  /** home: an element of the page. Safari may hold back a video that stands nowhere. */
  async start(home) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('none');
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 30 }, facingMode: 'user' },
    });
    this.video = document.createElement('video');
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.srcObject = this.stream;
    home?.append(this.video);
    await this.video.play();
    this.stream.getVideoTracks()[0].addEventListener('ended', () => {
      this.close();
      this.on('ended');
    });
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    this.small = c.getContext('2d', { willReadFrequently: true });
    this.stance.forget();
    this.live = true;
    this.last = performance.now();
    this.seen = -1;
  }

  update(now) {
    if (!this.live) return;
    if (this.video.readyState < 2 || this.video.currentTime === this.seen) {
      // The picture stands still, as after a call: the last lean must not steer on.
      const still = (now - this.last) / 1000;
      if (still > 0.6) {
        this.stance.rest();
        this.stance.lost = Math.max(this.stance.lost, still);
      }
      return;
    }
    this.seen = this.video.currentTime;
    const dt = clamp((now - this.last) / 1000, 0.001, 0.2);
    this.last = now;
    this.small.drawImage(this.video, 0, 0, W, H);
    const was = this.stance.stage;
    this.stance.see(this.small.getImageData(0, 0, W, H).data, dt);
    if (this.stance.stage !== was) this.on(this.stance.stage);
    if (this.stance.out.jump) this.on('jump');
  }

  /** Your outline, as in a mirror. */
  mirror(ctx) {
    const { width: w, height: h } = ctx.canvas;
    const cw = w / W, ch = h / H;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#ffffffe6';
    const m = this.stance.mask;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) if (m[y * W + x]) ctx.fillRect((W - 1 - x) * cw, y * ch, cw + 0.6, ch + 0.6);
  }

  /** The page is in front again. Safari leaves a video paused that it stopped behind. */
  resume() {
    if (this.live && this.video.paused) this.video.play().catch(() => {});
  }

  close() {
    this.stream?.getTracks().forEach((t) => void t.stop());
    this.stream = null;
    if (this.video) {
      this.video.srcObject = null;
      this.video.remove?.();
      this.video = null;
    }
    this.live = false;
  }

  get gone() {
    return this.live && this.stance.gone;
  }
}
