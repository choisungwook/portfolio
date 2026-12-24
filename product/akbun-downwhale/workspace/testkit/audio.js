// An audio context that makes no sound and has the faults that were reported of Safari on phones: it says
// "running" and is silent, its promises never settle, or its clock stands still.

export const made = [];
export const world = { gesture: false, fault: 'silent' };
export class Context {
  constructor() {
    Object.assign(this, { sampleRate: 100, state: 'suspended', heard: false, went: 0, stuck: false, destination: {} });
    made.push(this);
  }
  get currentTime() { return this.went; }
  /** Another app is in front, then this one again. */
  leave() {
    this.heard = false;
    if (world.fault === 'interrupted') this.state = 'interrupted';
    if (world.fault === 'broken') this.stuck = true;
  }
  suspend() {
    if (world.fault === 'pending') return new Promise(() => {});
    if (this.state !== 'closed') this.state = 'suspended';
    return Promise.resolve();
  }
  resume() {
    if (this.stuck) return Promise.reject(new Error('interrupted'));
    if (this.state === 'running' && world.fault !== 'pending') return Promise.resolve(); // it thinks all is well
    if (world.needsTouch && !world.gesture) {
      this.state = 'running'; // so it says
      return Promise.resolve();
    }
    this.state = 'running';
    this.heard = true;
    return Promise.resolve();
  }
  close() { this.state = 'closed'; this.heard = false; return Promise.resolve(); }
  createBuffer(n, length) { return { getChannelData: () => new Float32Array(length) }; }
}
const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
const node = () => {
  const n = { gain: param(), frequency: param(), Q: param(), threshold: param(), ratio: param(), detune: param(), start() {}, stop() {}, connect: (to) => to };
  return n;
};
for (const what of ['Gain', 'DynamicsCompressor', 'Convolver', 'BufferSource', 'BiquadFilter', 'Oscillator']) Context.prototype[`create${what}`] = node;
