// Every sound is made here from noise and a few oscillators; there are no audio files.
import { clamp } from './math.js';

const HORN = [[392, 494], [349, 440], [415, 523]];

export class Sound {
  constructor(ctx) {
    this.ctx = ctx; this.out = ctx.createGain(); this.out.gain.value = 0.8;
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -10; limit.ratio.value = 12; this.out.connect(limit).connect(ctx.destination);
    const rate = ctx.sampleRate, noise = ctx.createBuffer(2, rate * 7, rate), left = noise.getChannelData(0), right = noise.getChannelData(1); let a = 0, b = 0;
    for (let i = 0; i < left.length; i++) { // a little of both ears in each, so that the street is wide but has a middle
      const m = Math.random() * 2 - 1, u = m + (Math.random() * 2 - 1) * 0.6, w = m + (Math.random() * 2 - 1) * 0.6; a = a * 0.96 + u * 0.04; b = b * 0.96 + w * 0.04; left[i] = u * 0.21 + a * 1.7; right[i] = w * 0.21 + b * 1.7;
    }
    this.noise = noise;
    const ticks = ctx.createBuffer(1, rate, rate), t = ticks.getChannelData(0); // one turn of a freewheel
    for (let k = 0; k < 24; k++) for (let i = 0; i < 160; i++) t[Math.floor(k * rate / 24) + i] = (Math.random() * 2 - 1) * Math.exp(-i / 22) * (k % 2 ? 0.8 : 1);
    this.wind = this.loop(noise, 'bandpass', 520, 0.5); this.tyres = this.loop(noise, 'lowpass', 200, 0.4); this.town = this.loop(noise, 'lowpass', 230, 0.5); this.hum = this.loop(noise, 'bandpass', 400, 0.7);
    // A car's hum: two smooth tones slightly out of tune. Separate firing strokes sound like a tractor.
    const wave = ctx.createPeriodicWave(new Float32Array(9), Float32Array.from({ length: 9 }, (_, k) => (k ? 0.16 / k ** 1.2 : 0)), { disableNormalization: true }), f = ctx.createBiquadFilter(), g = ctx.createGain(); f.frequency.value = 800; g.gain.value = 0; f.connect(g);
    this.engine = { g, s: [1, 1.007].map((k) => { const o = ctx.createOscillator(); o.setPeriodicWave(wave); o.detune.value = 1200 * Math.log2(k); o.connect(f); o.start(); return o; }) };
    this.pass = this.loop(noise, 'bandpass', 600, 0.9); this.side = ctx.createStereoPanner(); this.pass.g.disconnect(); this.pass.g.connect(this.side).connect(this.out); this.engine.g.connect(this.side);
    this.free = this.loop(ticks, 'highpass', 1800, 0.7); this.skid = this.loop(noise, 'bandpass', 1500, 2.5);
    this.motor = ctx.createOscillator(); this.motor.type = 'triangle'; this.motorGain = ctx.createGain(); this.motorGain.gain.value = 0; this.motor.connect(this.motorGain).connect(this.out); this.motor.start();
  }
  loop(buffer, type, freq, q) {
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = buffer; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0; s.connect(f).connect(g).connect(this.out); s.start(0, Math.random()); return { s, f, g };
  }
  set(param, v, quick = 0.08) { param.setTargetAtTime(v, this.ctx.currentTime, quick); }
  mute(off) { this.set(this.out.gain, off ? 0 : 0.8); }
  /** Follow the bike. crowd is how busy the neighbourhood is, 0 to 1; car the nearest one that moves, { d, side, v }. */
  update(r, crowd, quiet, car) {
    const v = Math.abs(r.v), on = quiet ? 0 : 1, roll = r.air ? 0 : on;
    this.set(this.wind.g.gain, on * clamp(v / 11) ** 2 * 0.16); this.set(this.wind.f.frequency, 380 + v * 60);
    this.set(this.tyres.g.gain, roll * clamp(v / 9) * 0.13);
    const swell = 0.94 + 0.06 * Math.sin(this.ctx.currentTime * 0.31);
    this.set(this.town.g.gain, (0.04 + 0.05 * crowd) * swell, 0.6); this.set(this.hum.g.gain, (0.015 + 0.02 * crowd) * swell, 0.6);
    const near = car ? on * clamp(car.v / 8) / (1 + (car.d / 5) ** 2) : 0; this.set(this.pass.g.gain, near * 0.12, 0.12); this.set(this.pass.f.frequency, 500 + 400 * near, 0.12); this.set(this.engine.g.gain, near * 0.22, 0.12); if (car) for (const o of this.engine.s) this.set(o.frequency, 50 + car.v * 3, 0.3); if (car) this.set(this.side.pan, clamp(car.side, -1, 1), 0.12);
    this.set(this.free.g.gain, v > 0.5 && r.effort < 0.4 ? on * 0.09 : 0); this.set(this.free.s.playbackRate, clamp(v * 0.42, 0.1, 5));
    this.set(this.motorGain.gain, on * r.effort * clamp(v / 2) * 0.018); this.set(this.motor.frequency, 90 + v * 34);
    this.set(this.skid.g.gain, roll * clamp(Math.abs(r.skid) * 2) * clamp(v / 4) * 0.35);
  }
  tone(freq, gain, decay, at = 0, type = 'sine') {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at; o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + decay); o.connect(g).connect(this.out); o.start(t); o.stop(t + decay + 0.02);
  }
  burst(freq, gain, decay, type = 'lowpass') {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime; s.buffer = this.noise; f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + decay); s.connect(f).connect(g).connect(this.out); s.start(t, Math.random() * 2); s.stop(t + decay);
  }
  bell() { for (const at of [0, 0.13]) for (const [k, g] of [[1, 0.2], [2.76, 0.09], [5.4, 0.035]]) this.tone(1870 * k, g, 1.1 / Math.sqrt(k), at); }
  horn(distance) { const g = 0.13 / (1 + distance / 12), h = HORN[Math.floor(Math.random() * HORN.length)]; for (const f of h) { const c = this.ctx, o = c.createOscillator(), a = c.createGain(), k = c.createBiquadFilter(), t = c.currentTime; o.type = 'sawtooth'; o.frequency.value = f; k.type = 'lowpass'; k.frequency.value = 1700; a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + 0.02); a.gain.setValueAtTime(g, t + 0.35); a.gain.linearRampToValueAtTime(0, t + 0.42); o.connect(k).connect(a).connect(this.out); o.start(t); o.stop(t + 0.45); } }
  event(kind, force) { if (kind === 'hop') this.burst(900, 0.12, 0.12); else if (kind === 'find') [660, 880, 1320].forEach((f, i) => { this.tone(f, 0.09, 0.7, i * 0.09); }); else if (kind === 'dock') { this.burst(2400, 0.4, 0.05, 'bandpass'); this.tone(180, 0.25, 0.12); } else { this.burst(240, 0.5 * force + 0.15, 0.16); this.tone(70, 0.3 * force, 0.14); } }
}
