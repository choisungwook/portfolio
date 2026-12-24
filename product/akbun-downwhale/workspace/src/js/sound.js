// All sound is worked out here: noise for wind and snow, a few sines for a piano, a bell.

import { clamp, lerp, rng } from './math.js';

const hz = (n) => 440 * 2 ** ((n - 69) / 12);

// Four slow chords, bass first, and the notes that may be picked over them.
const CHORDS = [
  { bass: 38, pad: [57, 62, 66, 69], pick: [69, 74, 76, 78, 81, 86] },
  { bass: 35, pad: [54, 59, 62, 69], pick: [66, 71, 74, 78, 81, 83] },
  { bass: 43, pad: [59, 62, 66, 71], pick: [67, 71, 74, 78, 79, 83] },
  { bass: 33, pad: [57, 61, 64, 71], pick: [69, 73, 76, 81, 83, 85] },
];
const BEAT = 60 / 63;

export class Sound {
  constructor() {
    this.mode = 2; // 2 everything, 1 no music, 0 nothing
    this.ctx = null;
    this.lines = {}; // the voice, still packed: unpacked, all of it would be 7 MB
    this.learning = false;
    this.saying = null;
    this.kept = null; // the two long sounds that are worked out once
    this.doubt = false; // the page was away since the last touch
    this.dead = false; // waking did not help
    this.since = 0; // the clock of the sound at the last touch that woke it
    this.asleep = false; // on purpose, because nobody is looking
    this.waking = false;
  }

  /** Browsers want a touch or a key first. What is there already is woken by `touched`. */
  start() {
    if (this.ctx) return;
    const C = window.AudioContext ?? window.webkitAudioContext;
    if (!C) return;
    const c = new C();
    this.ctx = c;
    this.doubt = this.dead = this.asleep = this.waking = false;
    // A call or another app took the sound away and gives it back.
    c.onstatechange = () => {
      if (c === this.ctx && c.state !== 'running' && c.state !== 'closed' && !this.asleep && !this.waking) c.resume().catch(() => {});
    };
    if (this.kept?.rate !== c.sampleRate) this.kept = { rate: c.sampleRate, room: this.room(3.8), noise: this.rustle() };
    const squeeze = c.createDynamicsCompressor();
    squeeze.threshold.value = -14;
    squeeze.ratio.value = 4;
    squeeze.connect(c.destination);
    this.out = c.createGain();
    this.out.connect(squeeze);
    this.music = c.createGain();
    this.music.connect(this.out);
    this.voice = c.createGain();
    this.voice.gain.value = 1.15;
    this.voice.connect(this.out);
    this.hall = c.createConvolver();
    this.hall.buffer = this.kept.room;
    const wet = c.createGain();
    wet.gain.value = 0.5;
    this.hall.connect(wet).connect(this.music);

    this.noise = this.kept.noise;
    this.wind = this.hiss('bandpass', 420, 0.5);
    this.howl = this.hiss('bandpass', 760, 7);
    this.glide = this.hiss('lowpass', 520, 0.3);
    this.carve = this.hiss('bandpass', 2300, 0.7);
    this.next = c.currentTime + 0.4;
    this.beat = 0;
    this.r = rng(12);
    this.last = 2;
    this.setMode(this.mode, true);
  }

  /**
   * Off and on again. After another app was in front, Safari on a phone may say that the sound is running while
   * nothing is heard, so what it says is not asked. Neither promise is waited for: they may never settle. In a
   * touch it is resumed at once as well, because what is asked for later may no longer count as part of it.
   */
  revive(inTouch) {
    const c = this.ctx;
    this.waking = true;
    const on = () => {
      if (c !== this.ctx) return;
      this.waking = false;
      if (!this.asleep) c.resume().catch(() => {});
    };
    const off = c.suspend().catch(() => {});
    if (inTouch) c.resume().catch(() => {});
    off.then(on);
    setTimeout(on, 250);
  }

  /** The page is seen again. Without a touch this may not be enough, so the next touch does it once more. */
  back() {
    this.asleep = false;
    if (!this.ctx) return;
    this.doubt = true;
    this.revive(false);
  }

  /** A finger went up or a key down, which is when the browser lets sound begin. Not for a finger going down. */
  touched() {
    const c = this.ctx;
    if (!c) return;
    this.asleep = false;
    if (this.dead && !this.goes()) return this.renew();
    this.dead = false;
    if (this.doubt) this.revive(true);
    else if (c.state !== 'running') c.resume().catch(() => {});
    else return;
    this.since = c.currentTime;
    // One touch is told as two or three events, and which of them counts differs. All of them are used.
    setTimeout(() => {
      if (c === this.ctx) this.doubt = false;
    }, 400);
    setTimeout(() => {
      if (c === this.ctx && !this.asleep) this.dead = !this.goes();
    }, 1000);
  }

  /** Whether its clock has moved since the touch. */
  goes() {
    return this.ctx.state === 'running' && this.ctx.currentTime > this.since + 0.1;
  }

  /** A new beginning, for sound that does not come back. Only from a touch. */
  renew() {
    const old = this.ctx;
    this.silence();
    this.ctx = null;
    if (old) {
      old.onstatechange = null;
      old.close().catch(() => {});
    }
    this.start();
    this.ctx?.resume().catch(() => {});
  }

  /** Nobody is looking: without this the wind would blow on at its last strength. */
  hush() {
    this.asleep = true;
    this.ctx?.suspend().catch(() => {});
  }

  /**
   * Fetches the recordings that are not here yet, one after another. A line that does not arrive is only read and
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
    try {
      if (s?.buffer) s.stop();
    } catch {
      // It had not begun yet.
    }
  }

  room(seconds) {
    const c = this.ctx;
    const b = c.createBuffer(2, c.sampleRate * seconds, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const r = rng(40 + ch);
      const d = b.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / d.length;
        low += (r() * 2 - 1 - low) * lerp(0.55, 0.08, t); // it grows darker as it dies
        d[i] = low * (1 - t) ** 2.6;
      }
    }
    return b;
  }

  /** Three seconds of noise that close on themselves. */
  rustle() {
    const c = this.ctx;
    const r = rng(1);
    const noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    // Close the loop without a click.
    const n = 2000;
    for (let i = 0; i < n; i++) d[d.length - n + i] = lerp(d[d.length - n + i], d[i], i / n);
    return noise;
  }

  hiss(type, freq, q) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.value = 0;
    src.connect(f).connect(g).connect(this.out);
    src.start(0, Math.random() * 2);
    return { f, g };
  }

  setMode(mode, now) {
    this.mode = mode;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(mode ? 0.9 : 0, t, now ? 0.01 : 0.08);
    this.music.gain.setTargetAtTime(mode === 2 ? 0.75 : 0, t, now ? 0.01 : 0.25);
  }

  /** Once a frame. */
  update({ speed, spray, grounded, high, calm }) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const v = clamp(speed / 32);
    const gust = 0.5 + 0.5 * Math.sin(t * 0.37) * Math.sin(t * 0.83 + 1);
    const to = (p, x, k = 0.12) => p.setTargetAtTime(x, t, k);
    const rest = this.saying ? 0.5 : 1; // all else steps back for the voice
    to(this.music.gain, this.mode === 2 ? 0.75 * rest : 0, 0.3);
    to(this.wind.g.gain, (0.03 + gust * 0.04 * high + v * v * 0.42 * (grounded ? 1 : 1.25)) * rest, 0.2);
    to(this.wind.f.frequency, 260 + gust * 120 + v * 900);
    to(this.howl.g.gain, 0.016 * high * gust);
    to(this.howl.f.frequency, 520 + gust * 330, 0.5);
    to(this.glide.g.gain, grounded ? clamp(speed / 14) * 0.17 * rest : 0, 0.05);
    to(this.glide.f.frequency, 260 + v * 700);
    to(this.carve.g.gain, grounded ? spray * 0.34 * rest : 0, 0.05);
    to(this.carve.f.frequency, 1500 + spray * 1300 + v * 700);
    this.play(t, v, calm);
  }

  play(t, v, calm) {
    if (this.next < t) this.next = t + 0.05; // the page was away for a while
    while (this.next < t + 0.25) {
      const at = this.next;
      const b = this.beat++;
      this.next += BEAT / 2;
      if (this.mode !== 2) continue;
      const chord = CHORDS[Math.floor(b / 16) % 4];
      const step = b % 16;
      if (step === 0) this.pad(chord, at);
      if (step === 0 || (step === 10 && !calm)) this.pluck(chord.bass + (step ? 7 : 0), at, 0.2, 3.6);
      // The faster the ride, the more notes; at the top and in the village there are few.
      const want = calm ? (step % 4 === 2 ? 0.6 : 0.08) : lerp(0.3, 0.7, v) * (step % 2 ? 0.75 : 1);
      if (this.r() < want) {
        this.last = clamp(this.last + Math.round((this.r() - 0.5) * 3.6), 0, 5);
        this.pluck(chord.pick[this.last], at + this.r() * 0.02, 0.07 + this.r() * 0.06, 2.6);
        if (this.r() < 0.16) this.pluck(chord.pick[Math.max(0, this.last - 2)], at + 0.015, 0.05, 2.4);
      }
    }
  }

  /** A soft hammer on a string. */
  pluck(note, at, gain, hold) {
    const c = this.ctx;
    const f = hz(note);
    const out = c.createGain();
    out.gain.value = gain;
    out.connect(this.music);
    out.connect(this.hall);
    for (const [k, a, d] of [[1, 1, 1], [2.001, 0.42, 0.6], [3.004, 0.16, 0.4], [4.01, 0.08, 0.25], [6.03, 0.03, 0.12]]) {
      if (f * k > 9000) continue;
      const o = c.createOscillator();
      o.frequency.value = f * k;
      const g = c.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(a, at + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0005, at + hold * d);
      o.connect(g).connect(out);
      o.start(at);
      o.stop(at + hold * d + 0.02);
    }
  }

  pad(chord, at) {
    const c = this.ctx;
    const long = BEAT * 8;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(420, at);
    f.frequency.linearRampToValueAtTime(980, at + long * 0.5);
    f.frequency.linearRampToValueAtTime(420, at + long + 1.6);
    const g = c.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.03, at + 2.2);
    g.gain.setValueAtTime(0.03, at + long - 0.4);
    g.gain.linearRampToValueAtTime(0, at + long + 1.9);
    f.connect(g);
    g.connect(this.music);
    g.connect(this.hall);
    for (const n of chord.pad)
      for (const cents of [-6, 5]) {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = hz(n);
        o.detune.value = cents;
        o.connect(f);
        o.start(at);
        o.stop(at + long + 2);
      }
  }

  burst(freq, q, gain, length, type = 'bandpass') {
    if (!this.ctx || !this.mode) return;
    const c = this.ctx, t = c.currentTime;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(freq * 0.4, t + length);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random() * 2, length + 0.05);
  }
  thud(gain, from = 95) {
    if (!this.ctx || !this.mode) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator();
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(36, t + 0.18);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + 0.32);
  }

  jump() {
    this.burst(1700, 0.8, 0.3, 0.2);
    this.thud(0.18, 130);
  }
  land(hit) {
    const k = clamp(hit / 8, 0.1, 1);
    this.thud(0.65 * k);
    this.burst(1100, 0.4, 0.55 * k, 0.45);
  }
  bump(hit) {
    const k = clamp(hit / 14, 0.3, 1);
    this.thud(0.8 * k, 150);
    this.burst(3200, 0.5, 0.4 * k, 0.7, 'highpass');
  }
  /** The church, when you arrive. */
  bell() {
    if (!this.ctx || !this.mode) return;
    const c = this.ctx;
    for (let i = 0; i < 4; i++) {
      const t = c.currentTime + 0.2 + i * 2.1;
      for (const [k, a, d] of [[0.5, 0.5, 5], [1, 0.6, 4], [1.19, 0.35, 3], [1.5, 0.25, 2.4], [2, 0.4, 2], [2.74, 0.18, 1.3], [4.1, 0.08, 0.7]]) {
        const o = c.createOscillator();
        o.frequency.value = 294 * k;
        const g = c.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(a * 0.075, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0002, t + d);
        o.connect(g);
        g.connect(this.out);
        g.connect(this.hall);
        o.start(t);
        o.stop(t + d);
      }
    }
  }
}
