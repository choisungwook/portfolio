// A WebGL2 context that draws nothing and keeps the books: bytes on the card, draws and triangles.
const BYTES = { RGBA8: 4, R16F: 2, RG16F: 4, RGB10_A2: 4, DEPTH_COMPONENT24: 4 };

export function card() {
  const books = { textures: 0, buffers: 0, largest: 0, made: 0, draws: 0, triangles: 0, paint: [], held: new Map() };
  let next = 1, room = new Map(), bound = null;
  const names = new Map();
  const code = (k) => {
    if (!names.has(k)) names.set(k, k === 'NO_ERROR' ? 0 : next++);
    return names.get(k);
  };
  const back = new Map();
  const count = (mode, n, many = 1) => {
    books.draws++;
    books.triangles += (mode === code('TRIANGLES') ? n / 3 : mode === code('POINTS') ? 0 : n - 2) * many;
  };
  const mips = (levels, n) => (levels > 1 ? (n * 4) / 3 : n);
  const real = {
    canvas: {},
    getExtension: (n) => (n === 'KHR_parallel_shader_compile' ? null : new Proxy({}, { get: () => () => 0 })),
    getError: () => 0,
    isContextLost: () => false,
    createShader: () => ({}), createProgram: () => ({}), createTexture: () => ({}), createVertexArray: () => ({}), createFramebuffer: () => ({}),
    createBuffer: () => (books.made++, {}),
    getProgramParameter: (_, k) => (k === code('ACTIVE_UNIFORMS') ? 0 : true),
    getShaderInfoLog: () => '', getProgramInfoLog: () => '',
    texStorage2D: (target, levels, f, w, h) => {
      books.made++;
      books.textures += mips(levels, w * h * BYTES[back.get(f)]) * (target === code('TEXTURE_CUBE_MAP') ? 6 : 1);
    },
    texStorage3D: (_, levels, f, w, h, d) => {
      books.made++;
      books.textures += mips(levels, w * h * d * BYTES[back.get(f)]);
    },
    bindBuffer: (_, b) => {
      bound = b;
    },
    bufferData: (_, data) => {
      books.made++;
      books.buffers += data.byteLength;
      books.largest = Math.max(books.largest, data.byteLength);
      room.set(bound, data.byteLength);
    },
    bufferSubData: (_, at, data) => {
      if (at + data.byteLength > room.get(bound)) throw new Error('writes past the end of a buffer');
      books.held.set(bound, data);
    },
    drawArrays: (m, _, n) => count(m, n), drawArraysInstanced: (m, _, n, k) => count(m, n, k),
    drawElements: (m, n) => count(m, n), drawElementsInstanced: (m, n, _t, _o, k) => count(m, n, k),
  };
  const gl = new Proxy(real, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k === 'string' && /^[A-Z0-9_]+$/.test(k)) {
        const c = code(k);
        back.set(c, k);
        return c;
      }
      return () => null;
    },
  });
  globalThis.document = {
    createElement: () => ({
      getContext: () => new Proxy({}, {
        // Every call is written down, whatever it is, so that nothing can be drawn unseen.
        get: (_, k) => (...args) => {
          books.paint.push(k === 'fillText' ? `fillText ${args[0]}` : k);
          return k === 'measureText' ? { width: 400 } : k === 'getImageData' ? { data: new Uint8ClampedArray(args[2] * args[3] * 4) } : undefined;
        },
        set: () => true,
      }),
    }),
  };
  return { gl, books };
}
