/** A graphics card that draws nothing and counts what it is given. */
export function card() {
  const state = { lost: false };
  const count = { now: 0, peak: 0, largest: 0, textures: 0 };
  const sizes = new Map();
  const bound = {};
  const SIZE = { R32F: 4, RGBA16F: 8, R11F_G11F_B10F: 4, RGBA8: 4, R8: 1, R16F: 2, DEPTH_COMPONENT24: 4 };
  const hold = (o, bytes) => {
    count.now += bytes - (sizes.get(o) ?? 0);
    sizes.set(o, bytes);
    count.peak = Math.max(count.peak, count.now);
  };
  const seen = (data) => (count.largest = Math.max(count.largest, data?.byteLength ?? 0));
  const drop = (o) => hold(o, 0);
  const does = {
    getExtension: () => ({}), getProgramParameter: (_, k) => (k === 'ACTIVE_UNIFORMS' ? 0 : true), isContextLost: () => state.lost,
    bindTexture: (t, o) => (bound.tex = o), bindBuffer: (t, o) => (bound[t] = o), bindRenderbuffer: (t, o) => (bound.rb = o),
    texImage2D(t, l, inside, w, h, b, f, y, data) { hold(bound.tex, w * h * SIZE[inside]); seen(data); },
    texImage3D(t, l, inside, w, h, d, b, f, y, data) { hold(bound.tex, w * h * d * SIZE[inside]); seen(data); },
    texSubImage2D: (...a) => seen(a[8]),
    renderbufferStorageMultisample: (t, n, inside, w, h) => hold(bound.rb, w * h * Math.max(1, n) * SIZE[inside]),
    bufferData(t, data) { hold(bound[t], data.byteLength); seen(data); },
    deleteTexture: drop, deleteRenderbuffer: drop,
  };
  // The name of a constant is its value, so that the counting above can read it.
  const gl = new Proxy({}, { get: (_, k) => does[k] ?? (/^[A-Z][A-Z0-9_]*$/.test(k) ? k : k.startsWith('create') ? () => ({ k }) : () => undefined) });
  return { gl, count, state };
}
