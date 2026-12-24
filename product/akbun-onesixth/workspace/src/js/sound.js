// No air, no sound: only what comes through the suit. Breath, a fan, the boots, and very far away a tone.

import { clamp, ease, lerp, rng } from './math.js';

export class Sound {
  constructor() {
    this.on = true;
    this.ctx = null;
    this.asleep = this.doubt = this.dead = false; // put to sleep by the page; may be silent; is silent
    this.frail = false; // a phone, whose sound may break
    this.shaken = false; // it was stopped by something since it was made
    this.lines = {}; // the voice, still packed: unpacked, all of it would be 10 MB
    this.learning = false;
    this.saying = null;
    this.hushed = 0; // 0..1, how far the rest steps back for the voice
  }

  /** Browsers want a touch or a key first. */
  start() {
    if (this.ctx) return this.touch();
    this.open();
  }
  open(fade = 1.5) {
    const C = window.AudioContext ?? window.webkitAudioContext;
    if (!C) return;
    const c = new C();
    this.ctx = c;
    this.saying = null;
    this.asleep = this.doubt = this.dead = this.stopping = this.shaken = false;
    c.onstatechange = () => {
      if (c === this.ctx && this.asleep && c.state === 'running') return this.sleep(); // a start that was still under way
      // Stopped, and not from here: a telephone call and the like. It may come back silent.
      const own = this.stopping && c.state === 'suspended';
      if (own) this.stopping = false;
      else if (c === this.ctx && !this.asleep && c.state !== 'running') this.doubt = this.shaken = true;
    };
    this.out = c.createGain();
    this.out.gain.value = 0;
    this.out.connect(c.destination);
    this.out.gain.setTargetAtTime(this.on ? 0.9 : 0, c.currentTime, fade);
    if (this.noise?.sampleRate !== c.sampleRate) this.noise = this.murmur(c);
    this.air = this.hiss('bandpass', 900, 0.8);
    this.low = this.hiss('lowpass', 95, 0.5); // the push, felt more than heard
    this.fan = this.hum(118, 0.0035);
    this.deep = [this.hum(49, 0), this.hum(73.6, 0), this.hum(98.3, 0)]; // the Moon, coming nearer
    this.voice = c.createGain();
    this.voice.gain.value = 0.85;
    this.voice.connect(this.out);
    this.breath = 0;
    if (c.state !== 'running') c.resume().catch(() => {});
  }
  /** Two seconds of noise that close without a click. */
  murmur(c) {
    const r = rng(3), n = c.sampleRate * 2, noise = c.createBuffer(1, n, c.sampleRate), d = noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = r() * 2 - 1;
    for (let i = 0; i < 2000; i++) d[n - 2000 + i] = lerp(d[n - 2000 + i], d[i], i / 2000);
    return noise;
  }

  /** Nobody looks: no sound. */
  sleep() {
    this.asleep = true;
    if (this.ctx && this.ctx.state !== 'closed') this.ctx.suspend().catch(() => {});
  }
  /**
   * Back from another app. Safari on an iPhone may say "running" and stay silent, or stay "interrupted", or
   * never answer resume(). So nothing it says is believed: it is stopped and started, now, once more a moment later,
   * and on a phone once more at the next touch. If its clock then still stands, the next touch makes a new one.
   */
  back() {
    if (!this.ctx) return;
    this.asleep = false;
    this.shaken = true;
    this.doubt = this.frail;
    this.shake();
  }
  shake() {
    const c = this.ctx, from = c.currentTime;
    if (c.state === 'running' && this.frail) {
      this.stopping = true;
      c.suspend().catch(() => {});
    }
    c.resume().catch(() => {});
    setTimeout(() => {
      if (c === this.ctx && !this.asleep) c.resume().catch(() => {});
    }, 250);
    setTimeout(() => {
      if (c === this.ctx && !this.asleep && (c.state !== 'running' || c.currentTime <= from)) {
        this.dead = true;
        this.stood = c.currentTime;
      }
    }, 1000);
  }
  /** A key, or a finger that goes up: only then a browser lets sound begin. */
  touch() {
    const c = this.ctx;
    if (!c || this.asleep) return;
    if (this.dead && c.state === 'running' && c.currentTime > this.stood) this.dead = false; // only late
    if (this.dead) return this.renew();
    if (this.doubt) {
      this.doubt = false;
      this.shake();
    } else if (c.state !== 'running') c.resume().catch(() => {});
  }
  renew(fade) {
    const old = this.ctx;
    this.silence();
    old.onstatechange = null;
    old.close?.()?.catch?.(() => {});
    this.open(fade);
  }
  set(on) {
    // Silence with a clock that runs cannot be seen from here. Someone who comes back and switches the sound on
    // again may be hearing none, so that makes a new one.
    const again = on && !this.on && this.shaken;
    this.on = on;
    if (again && this.ctx) this.renew(0.3);
    else if (this.ctx) this.out.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.15);
  }

  hiss(type, freq, q) {
    const c = this.ctx, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = this.noise;
    src.loop = true;
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    g.gain.value = 0;
    src.connect(f).connect(g).connect(this.out);
    src.start();
    return { f, g };
  }
  hum(freq, gain) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.value = freq;
    g.gain.value = gain;
    o.connect(g).connect(this.out);
    o.start();
    return { f: o, g };
  }

  /** near: 0 far out, 1 on the ground. effort: how hard the body works. */
  update(dt, { thrust, near, effort, alone }) {
    if (this.ctx?.state !== 'running') return;
    const t = this.ctx.currentTime, to = (p, x, k = 0.12) => p.setTargetAtTime(x, t, k);
    this.breath = (this.breath + dt * lerp(0.19, 0.42, effort)) % 1;
    const b = this.breath, inn = Math.max(0, Math.sin((b / 0.42) * Math.PI)) * (b < 0.42), out = Math.max(0, Math.sin(((b - 0.48) / 0.46) * Math.PI)) * (b > 0.48 && b < 0.94);
    this.hushed += ((this.saying ? 1 : 0) - this.hushed) * ease(2.5, dt);
    const rest = 1 - 0.55 * this.hushed, loud = lerp(0.011, 0.03, effort) * lerp(1, 1.5, alone) * rest;
    to(this.air.g.gain, (inn * 0.8 + out) * loud, 0.06);
    to(this.air.f.frequency, inn ? 1250 : 620, 0.1);
    to(this.low.g.gain, thrust * 0.34 * rest, 0.18);
    this.deep.forEach((d, i) => {
      to(d.g.gain, near * [0.045, 0.02, 0.012][i] * (0.7 + 0.3 * Math.sin(t * (0.13 + i * 0.07))), 1.2);
    });
  }

  /**
   * Fetches the recordings that are not here yet, one after another. A line that does not arrive is only read,
   * not heard. Ask again after a connection was lost.
   */
  async learn(names) {
    if (this.learning) return;
    this.learning = true;
    for (const name of names) {
      if (this.lines[name]) continue;
      try {
        const r = await fetch(`voice/${name}.mp3`);
        if (r.ok) this.lines[name] = await r.arrayBuffer();
      } catch {
        break; // no connection: leave it for now
      }
    }
    this.learning = false;
  }
  async speak(name) {
    const c = this.ctx, packed = this.lines[name];
    this.silence();
    if (c?.state !== 'running' || !packed) return;
    const s = c.createBufferSource();
    this.saying = s;
    s.onended = () => {
      if (this.saying === s) this.saying = null;
    };
    try {
      s.buffer = await c.decodeAudioData(packed.slice(0)); // it takes the bytes away
    } catch {
      return s.onended();
    }
    if (this.saying !== s) return; // something else began meanwhile
    s.connect(this.voice);
    s.start();
  }
  silence() {
    const s = this.saying;
    this.saying = null;
    if (s?.buffer) s.stop();
  }

  /** Boots on the ground, heard through the legs. */
  thud(hard) {
    if (this.ctx?.state !== 'running') return;
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain(), k = clamp(0.1 + hard * 0.1, 0, 0.5);
    o.frequency.setValueAtTime(76, t);
    o.frequency.exponentialRampToValueAtTime(34, t + 0.18);
    g.gain.setValueAtTime(k, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.3);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + 0.32);
  }
  /** One partial or one band of noise that dies away. */
  ring(from, to, gain, hold, at, noise = 0) {
    const c = this.ctx, g = c.createGain();
    let o;
    if (noise) {
      const f = c.createBiquadFilter();
      o = c.createBufferSource();
      o.buffer = this.noise;
      f.type = 'bandpass';
      f.Q.value = noise;
      f.frequency.setValueAtTime(from, at);
      f.frequency.exponentialRampToValueAtTime(to, at + hold);
      o.connect(f).connect(g);
    } else {
      o = c.createOscillator();
      o.frequency.setValueAtTime(from, at);
      o.frequency.exponentialRampToValueAtTime(to, at + Math.min(hold, 0.12));
      o.connect(g);
    }
    g.gain.setValueAtTime(0.0002, at);
    g.gain.exponentialRampToValueAtTime(gain, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0002, at + hold);
    g.connect(this.out);
    o.start(at, ...(noise ? [Math.random()] : []));
    o.stop(at + hold + 0.02);
  }
  /**
   * The flag goes in. No air carries it: the blow comes up the staff into the gloves. A crack, a deep knock, the
   * grit that gives way, and the tube that goes on ringing, with partials as a bar has them, not a string.
   */
  strike() {
    if (this.ctx?.state !== 'running') return;
    const t = this.ctx.currentTime;
    this.ring(3200, 900, 0.5, 0.05, t, 0.7);
    this.ring(190, 41, 0.75, 0.42, t);
    this.ring(96, 36, 0.4, 0.7, t + 0.012);
    this.ring(520, 170, 0.42, 0.26, t + 0.008, 0.9);
    this.ring(1500, 420, 0.13, 0.5, t + 0.05, 1.2);
    [1, 2.76, 5.4, 8.93].forEach((k, i) => {
      this.ring(212 * k * 1.012, 212 * k, 0.085 / (1 + i * 0.9), 1.5 / (1 + i * 0.7), t + 0.004);
    });
  }
  /** Cloth and glove on the staff, before it comes down. */
  rustle(hold = 0.3) {
    if (this.ctx?.state !== 'running') return;
    this.ring(700, 2600, 0.05, hold, this.ctx.currentTime, 0.8);
  }
  /** A few slow tones, for the flag, for a stride in time, and for leaving. */
  tone(notes, gain = 0.03, hold = 4) {
    if (this.ctx?.state !== 'running') return;
    const c = this.ctx, t = c.currentTime;
    notes.forEach((f, i) => {
      const o = c.createOscillator(), g = c.createGain(), at = t + i * 0.16;
      o.frequency.value = f;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(gain, at + Math.min(0.5, hold * 0.12));
      g.gain.exponentialRampToValueAtTime(0.0003, at + hold);
      o.connect(g).connect(this.out);
      o.start(at);
      o.stop(at + hold + 0.05);
    });
  }
}
