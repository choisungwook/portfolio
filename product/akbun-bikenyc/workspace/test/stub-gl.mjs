// A WebGL2 context that accepts every call and draws nothing, so that the real renderer can run in Node.
const context2d = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
globalThis.document = { createElement: () => ({ getContext: () => context2d, tagName: 'CANVAS' }) };
globalThis.window = { devicePixelRatio: 1 };
export const gl = new Proxy({ canvas: {} }, {
  get: (t, k) => (k in t ? t[k] : typeof k === 'string' && /^[A-Z0-9_]+$/.test(k) ? 1
    : () => (k === 'getActiveUniform' ? { name: 'x' } : k === 'getProgramParameter' || k === 'getParameter' ? 4 : {})),
});
