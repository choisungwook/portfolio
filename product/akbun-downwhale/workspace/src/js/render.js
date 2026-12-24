// Draws one frame: shadows, the ground, what stands on it, the sky, the snow in the air, the film.

import * as G from './gl.js';
import * as S from './shaders.js';
import * as M from './meshes.js';
import { CLOUD_TOP, GRID, KICKERS, LIFT, centre, halfWidth, liftX } from './mountain.js';
import { add, basis, clamp, cross, dot, lookAt, mad, mul, multiply, norm, ortho, perspective, rigidInverse, rng, smooth, sub } from './math.js';
import { gullMesh, penguinMesh, riderMesh, trimMesh } from './rider.js';
import { LEVELS, pictureSize } from './quality.js';

const TRACK_SIZE = 1024;
const TRACK_METRES = 52;
const STRIP = 120; // rows of the map that go to the card at a time
export const PUFFS = 900;

const yawQuat = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
const inst = (list, x, y, z, size, q = [0, 0, 0, 1], tint = [1, 1, 1]) => list.push(x, y, z, size, ...q, ...tint, 0);

export class Renderer {
  /** q: one of the LEVELS in quality.js. */
  constructor(canvas, q = LEVELS[0]) {
    this.canvas = canvas;
    this.q = q;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This browser has no WebGL2.');
    const float = gl.getExtension('EXT_color_buffer_float');
    if (!float && !gl.getExtension('EXT_color_buffer_half_float'))
      throw new Error('This graphics card cannot draw in high dynamic range.');
    gl.getExtension('OES_texture_float_linear');
    // Half the bytes, and no transparency, which nothing here reads back.
    this.color = q.small && float ? [gl.R11F_G11F_B10F, gl.RGB, gl.HALF_FLOAT] : [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT];
    this.gl = gl;
    this.scale = 1;
    this.size = [0, 0];
    this.eye = [0, 0, 0];
    this.stats = {};
  }

  /** Each step is short, so the page can breathe between them. */
  *build(mountain, things) {
    const gl = this.gl;
    this.programs = {};
    for (const [name, v, f] of [
      ['terrain', S.terrainVS, S.terrainFS], ['ring', S.ringVS, S.ringFS], ['things', S.thingsVS, S.thingFS],
      ['skin', S.skinVS, S.thingFS], ['thingsDepth', S.thingsDepthVS, S.depthFS], ['skinDepth', S.skinDepthVS, S.depthFS],
      ['line', S.lineVS, S.lineFS], ['sky', S.screenVS, S.skyFS], ['heaven', S.screenVS, S.heavenFS], ['open', S.screenVS, S.openFS], ['flake', S.flakeVS, S.dotFS], ['puff', S.puffVS, S.dotFS],
      ['track', S.trackVS, S.trackFS], ['down', S.screenVS, S.downFS], ['up', S.screenVS, S.upFS], ['final', S.screenVS, S.finalFS],
    ]) {
      this.programs[name] = new G.Program(gl, name, v, f);
    }
    yield;
    this.maps(mountain);
    yield;
    this.patches();
    this.noise = G.texture(gl, gl.TEXTURE_2D, gl.RGBA8, 512, 512, gl.RGBA, gl.UNSIGNED_BYTE, M.noiseImage(512), { mip: true, repeat: true });
    this.puff = G.texture(gl, gl.TEXTURE_3D, gl.R8, 64, 64, gl.RED, gl.UNSIGNED_BYTE, M.puffImage(64), { depth: 64, repeat: true, mip: true });
    yield;
    this.shadowTex = G.texture(gl, gl.TEXTURE_2D_ARRAY, gl.DEPTH_COMPONENT24, this.q.shadow, this.q.shadow, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null, { depth: 2, compare: true });
    this.shadowFbo = [0, 1].map((i) => {
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, this.shadowTex, 0, i);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      return f;
    });
    this.trackTex = G.texture(gl, gl.TEXTURE_2D, gl.R8, TRACK_SIZE, TRACK_SIZE, gl.RED, gl.UNSIGNED_BYTE, null);
    this.trackFbo = G.target(gl, this.trackTex);

    const mesh = (d, o) => G.mesh(gl, d, o);
    this.m = {
      spruce: [mesh(M.spruce(11, 14, 11)), mesh(M.spruce(23, 15, 12))], spruceFar: [mesh(M.spruceFar(1)), mesh(M.spruceFar(2))],
      rock: [1, 2, 3].map((i) => mesh(M.boulder(i))), house: [0, 1, 2].map((k) => mesh(M.chalet(k))),
      church: mesh(M.church()), fir: mesh(M.litFir()), lantern: mesh(M.lantern()), piste: mesh(M.piste()),
      flags: mesh(M.flags()), pylon: mesh(M.pylon()), chair: mesh(M.chair()), station: mesh(M.station()),
    };
    yield;
    this.rider = mesh(riderMesh(), { skinned: true });
    yield;
    this.board = mesh(stiff(M.board(), 13), { skinned: true });
    this.trim = mesh(stiff(trimMesh(), 2), { skinned: true });
    this.penguin = mesh(penguinMesh(), { skinned: true });
    this.gull = mesh(gullMesh(), { skinned: true });
    yield;
    const one = new Float32Array(12);
    for (const k of [this.rider, this.board, this.trim, this.penguin, this.gull]) G.setInstances(gl, k, one, 1);
    const ring = M.ringMesh();
    this.ring = simple(gl, ring.vertices, [3, 3], ring.indices);
    this.place(mountain, things);
    this.airborne();
    for (const p of Object.values(this.programs)) {
      while (!p.ready) yield 'wait';
      p.finish();
    }
  }

  maps(mountain) {
    const gl = this.gl;
    const { nx, ns, cell } = GRID;
    const H = mountain.heights;
    this.heights = G.texture(gl, gl.TEXTURE_2D, gl.R32F, nx, ns, gl.RED, gl.FLOAT, H, { nearest: true });
    // Slope, how open the place is to the sky, and where rock may show.
    // In strips that use the same memory again: the whole map at once is 28 MB that a phone would have to hold twice.
    this.ground = G.texture(gl, gl.TEXTURE_2D, gl.RGBA16F, nx, ns, gl.RGBA, gl.FLOAT, null);
    const g = new Float32Array(nx * STRIP * 4);
    const at = (i, j) => H[clamp(j, 0, ns - 1) * nx + clamp(i, 0, nx - 1)];
    for (let j = 0; j < ns; j++) {
      for (let i = 0; i < nx; i++) {
        const o = (j % STRIP) * nx + i;
        const h = H[j * nx + i];
        const s = GRID.s0 + j * cell, x = GRID.x0 + i * cell;
        const near = (at(i - 3, j) + at(i + 3, j) + at(i, j - 3) + at(i, j + 3)) / 4 - h;
        const wide = (at(i - 11, j) + at(i + 11, j) + at(i, j - 11) + at(i, j + 11)) / 4 - h;
        g[o * 4] = (at(i - 1, j) - at(i + 1, j)) / (2 * cell);
        g[o * 4 + 1] = (at(i, j + 1) - at(i, j - 1)) / (2 * cell); // z runs against s
        g[o * 4 + 2] = clamp(1.04 - Math.max(0, near) * 0.055 - Math.max(0, wide) * 0.011, 0.32, 1);
        g[o * 4 + 3] = smooth(halfWidth(s) + 2, halfWidth(s) + 16, Math.abs(x - centre(clamp(s, 0, 1750))));
      }
      const rows = (j % STRIP) + 1;
      if (rows === STRIP || j === ns - 1) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, j + 1 - rows, nx, rows, gl.RGBA, gl.FLOAT, g, 0);
    }
    const k = 4;
    const w = Math.ceil(nx / k), h = Math.ceil(ns / k);
    const far = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) far[j * w + i] = (at(i * k, j * k) + at(i * k + 2, j * k) + at(i * k, j * k + 2) + at(i * k + 2, j * k + 2)) / 4;
    this.far = G.texture(gl, gl.TEXTURE_2D, gl.R16F, w, h, gl.RED, gl.FLOAT, far);
    this.openSize = [nx >> 1, ns >> 1];
    this.open = G.texture(gl, gl.TEXTURE_2D, gl.R8, ...this.openSize, gl.RED, gl.UNSIGNED_BYTE, null);
    this.openFbo = G.target(gl, this.open);
    this.openFor = null;
  }

  patches() {
    const n = this.q.patch;
    const side = n * 2 + 1;
    const v = new Float32Array(side * side * 2);
    for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) v.set([i - n, j - n], (j * side + i) * 2);
    const build = (hole) => {
      const idx = [];
      const q = n / 2 - 3;
      for (let j = 0; j < side - 1; j++)
        for (let i = 0; i < side - 1; i++) {
          if (hole && i - n >= -q && i - n < q && j - n >= -q && j - n < q) continue;
          const a = j * side + i;
          (i + j) % 2 ? idx.push(a, a + side, a + 1, a + 1, a + side, a + side + 1) : idx.push(a, a + side + 1, a + 1, a, a + side, a + side + 1);
        }
      return new Uint32Array(idx);
    };
    this.patchFull = simple(this.gl, v, [2], build(false));
    this.patchRing = simple(this.gl, v, [2], build(true));
  }

  /** Stand everything where it belongs, once. Trees are sorted into near and far each frame. */
  place(mountain, things) {
    const gl = this.gl;
    this.things = things;
    const set = (m, list) => G.setInstances(gl, m, new Float32Array(list));
    this.trees = things.trees.map((t) => {
      const c = 0.8 + t.shade * 0.4;
      const a = [];
      inst(a, t.x, t.y, t.z, t.size, yawQuat(t.yaw), [c, c, 0.94 + (c - 1) * 0.5]);
      return { x: t.x, y: t.y + t.size / 2, z: t.z, r: t.size * 0.62, kind: t.kind, data: a };
    });
    this.treeNear = [new Float32Array(1400 * 12), new Float32Array(1400 * 12)];
    this.treeFar = [0, 1].map(() => new Float32Array(this.trees.length * 12));
    const rocks = [[], [], []];
    for (const r of things.rocks) inst(rocks[r.kind], r.x, r.y, r.z, r.size * (0.8 + r.tall * 0.25), yawQuat(r.yaw), [0.92, 0.94, 1]);
    rocks.forEach((l, i) => void set(this.m.rock[i], l));
    const houses = [[], [], []];
    const lights = [];
    for (const h of things.village.houses) {
      const w = 0.9 + (Math.abs(Math.sin(h.x * 7)) * 0.2);
      inst(houses[h.kind], h.x, h.y, h.z, h.size, yawQuat(h.yaw), [w, w, w]);
      // The square side of a house throws light on the snow before it.
      lights.push([h.x - Math.sign(h.x - centre(-h.z)) * 7.6 * h.size, h.y + 2.4, h.z, 1.5]);
    }
    houses.forEach((l, i) => void set(this.m.house[i], l));
    const { church, fir } = things.village;
    const single = (m, x, y, z, size, yaw) => {
      const a = [];
      inst(a, x, y, z, size, yawQuat(yaw));
      set(m, a);
    };
    single(this.m.church, church.x, church.y, church.z, 1, church.yaw);
    single(this.m.fir, fir.x, fir.y, fir.z, fir.size, 0.4);
    lights.push([fir.x, fir.y + 5, fir.z + 4, 3.2], [fir.x + 4, fir.y + 3, fir.z, 1.6], [church.x - 3, church.y + 3, church.z + 9, 2.2]);

    const lanterns = [];
    for (const { x, y, z, side } of things.lanterns) {
      inst(lanterns, x, y, z, 1, yawQuat(side > 0 ? Math.PI : 0));
      lights.push([x - side * 0.46, y + 2.0, z, 1.25]);
    }
    set(this.m.lantern, lanterns);
    const poles = [];
    for (let s = 60; s < 930; s += 46)
      for (const side of [-1, 1]) {
        const x = centre(s) + side * (halfWidth(s) - 1);
        inst(poles, x, mountain.height(x, -s), -s, 1);
      }
    // A gate of taller poles stands at the lip of every ramp, to be seen in time.
    for (const [ks, kd, kl, , kw] of KICKERS)
      for (const side of [-1, 1]) {
        const s = ks + kl;
        const x = centre(s) + kd * halfWidth(s) + side * kw * 0.95;
        inst(poles, x, mountain.height(x, -s), -s, 1.7, undefined, [1.25, 1.1, 1.05]);
      }
    set(this.m.piste, poles);
    const strings = [];
    for (const [off, s, yaw] of [[21, 34, 0.75], [30, 25, 0.2], [24, 500, 0.3], [-24, 1226, 0]]) {
      const x = centre(s) + off;
      const ends = [[x, s], [x + Math.cos(yaw) * 13, s + Math.sin(yaw) * 13]].map(([a, b]) => mountain.height(a, -b));
      inst(strings, x, Math.min(...ends) + 0.1, -s, 1, yawQuat(yaw));
    }
    set(this.m.flags, strings);

    // The lift.
    const pylons = [];
    const heads = things.pylons.map((p, i, all) => {
      const a = all[Math.max(0, i - 1)], b = all[Math.min(all.length - 1, i + 1)];
      const yaw = Math.atan2(b.x - a.x, b.z - a.z) + Math.PI;
      inst(pylons, p.x, p.y, p.z, 1, yawQuat(yaw));
      return { x: p.x, y: p.y + 11.8, z: p.z, side: [Math.cos(yaw), 0, -Math.sin(yaw)] };
    });
    set(this.m.pylon, pylons);
    const st = [];
    for (const s of [LIFT.top - 14, LIFT.bottom + 16]) {
      const x = liftX(s);
      inst(st, x, mountain.height(x, -s) + 0.2, -s, 1);
    }
    set(this.m.station, st);
    this.rope = heads;
    const cable = [];
    const line = (a, b) => {
      const d = sub(b, a);
      for (const [p, q, side] of [[a, d, 1], [a, d, -1], [b, d, 1], [b, d, 1], [a, d, -1], [b, d, -1]]) cable.push(...p, ...q, side);
    };
    for (const side of [-1, 1])
      for (let i = 1; i < heads.length; i++) for (let k = 0; k < 10; k++) line(this.onRope(i - 1 + k / 10, side), this.onRope(i - 1 + (k + 1) / 10, side));
    this.cable = simple(gl, new Float32Array(cable), [3, 4]);
    this.lights = lights;
    this.houses = things.village.houses;
  }

  /** A point on the rope: u counts pylons from the top; side -1 goes up, 1 comes down. */
  onRope(u, side) {
    const i = clamp(Math.floor(u), 0, this.rope.length - 2);
    const f = u - i;
    const a = this.rope[i], b = this.rope[i + 1];
    const pa = mad([a.x, a.y, a.z], a.side, side * 2.4), pb = mad([b.x, b.y, b.z], b.side, side * 2.4);
    const p = [0, 1, 2].map((k) => pa[k] + (pb[k] - pa[k]) * f);
    p[1] -= 4 * f * (1 - f) * 1.7;
    return p;
  }

  airborne() {
    const gl = this.gl;
    const r = rng(9);
    this.flakes = simple(gl, Float32Array.from({ length: this.q.flakes * 4 }, () => r()), [4]);
    this.puffs = simple(gl, new Float32Array(PUFFS * 5), [4, 1], null, true);
    this.tracks = simple(gl, new Float32Array(9000 * 4), [4], null, true);
    this.empty = gl.createVertexArray();
  }

  /** Give back the pictures of a frame. The next frame makes them again. */
  rest() {
    const gl = this.gl;
    for (const t of this.targets ?? []) {
      gl.deleteFramebuffer(t.fbo);
      t.tex && gl.deleteTexture(t.tex);
      t.buffers?.forEach((b) => void gl.deleteRenderbuffer(b));
    }
    this.targets = [];
    this.size = [0, 0];
  }

  resize() {
    const gl = this.gl;
    const [w, h] = pictureSize(this.q, this.canvas.clientWidth, this.canvas.clientHeight, window.devicePixelRatio || 1, this.scale);
    if (w === this.size[0] && h === this.size[1]) return;
    this.rest();
    this.size = [w, h];
    this.canvas.width = w;
    this.canvas.height = h;
    const buffer = (format) => {
      const b = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, b);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.q.samples, format, w, h);
      return b;
    };
    const color = buffer(this.color[0]), depth = buffer(gl.DEPTH_COMPONENT24);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    this.scene = { fbo, buffers: [color, depth] };
    const make = (tw, th, [inside, format, type] = this.color) => {
      const tex = G.texture(gl, gl.TEXTURE_2D, inside, tw, th, format, type, null);
      return { tex, fbo: G.target(gl, tex), w: tw, h: th };
    };
    this.flat = make(w, h);
    this.bloom = [];
    for (let i = 1; i <= this.q.bloom; i++) this.bloom.push(make(Math.max(2, w >> i), Math.max(2, h >> i)));
    this.skyHalf = make(Math.max(2, w >> 1), Math.max(2, h >> 1), [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT]); // its alpha is how open the sky is
    this.targets = [this.scene, this.flat, this.skyHalf, ...this.bloom];
  }

  /**
   * v: { eye, look, roll, fov, shift, light, time, rider, penguin, gull, tracks, puffs, chairs, fade }
   */
  frame(v) {
    this.resize();
    const gl = this.gl;
    const [w, h] = this.size;
    const L = v.light;
    const cam = lookAt(v.eye, v.look, v.roll ?? 0);
    const proj = perspective(v.fov, w / h, 0.12, 13500);
    // The title stands beside the words: slide the picture and not the camera.
    proj[8] = -(v.shift?.[0] ?? 0);
    proj[9] = -(v.shift?.[1] ?? 0);
    const view = rigidInverse(cam);
    const viewProj = multiply(proj, view);
    const T = this.programs;
    this.eye = v.eye;

    this.sort(viewProj, v);
    const shade = this.shadows(v, cam);
    this.farShadows(L.dir);
    this.drawTracks(v);

    const lights = this.nearLights(v.look, v.eye);
    const bind = [
      [gl.TEXTURE_2D, this.heights, 'uHeights'], [gl.TEXTURE_2D, this.ground, 'uGround'], [gl.TEXTURE_2D, this.far, 'uFar'],
      [gl.TEXTURE_2D, this.noise, 'uNoise'], [gl.TEXTURE_3D, this.puff, 'uPuff'], [gl.TEXTURE_2D_ARRAY, this.shadowTex, 'uShadow'],
      [gl.TEXTURE_2D, this.trackTex, 'uTrack'], [gl.TEXTURE_2D, this.open, 'uOpen'],
    ];
    const all = {
      uViewProj: viewProj, uEye: v.eye, uSun: L.dir, uSunCol: L.sun, uZenith: L.zenith, uHorizon: L.horizon, uGlow: L.glow,
      uAmbUp: L.up, uAmbDn: L.down, uCloud: [CLOUD_TOP, 105, L.clouds, L.cloud], uTime: v.time, uHaze: L.haze, uNight: L.night, uMist: L.mist,
      uShadowMat: shade, uShade: clamp(L.dir[1] * 30), uLight: lights, uView: [w, h],
      uTrackAt: [this.trackAt[0], this.trackAt[1], TRACK_METRES, 1],
      uCam: cam, uLens: [1 / proj[0], 1 / proj[5]],
    };
    bind.forEach(([target, tex, name], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(target, tex);
      all[name] = i;
    });

    // The sky first, at half the size.
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.empty);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.skyHalf.fbo);
    gl.viewport(0, 0, this.skyHalf.w, this.skyHalf.h);
    T.sky.use(all).set({ uShift: v.shift ?? [0, 0] });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0 + bind.length);
    gl.bindTexture(gl.TEXTURE_2D, this.skyHalf.tex);
    all.uSky = bind.length;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fbo);
    gl.viewport(0, 0, w, h);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);

    // Nearest first, so that what is hidden costs little.
    T.skin.use(all);
    this.skins(T.skin, v);
    T.things.use(all);
    this.scenery(v);
    T.terrain.use(all);
    for (let i = 0; i < this.q.levels; i++) {
      const cell = 0.75 * 2 ** i;
      const snap = cell * 2;
      T.terrain.set({ uLevel: [Math.round(v.eye[0] / snap) * snap, Math.round(v.eye[2] / snap) * snap, cell, this.q.patch] });
      drawSimple(gl, i ? this.patchRing : this.patchFull);
    }
    if (L.haze) {
      T.ring.use(all).set({ uShift: [0, CLOUD_TOP - 40, v.eye[2] * 0.72 - 500] });
      drawSimple(gl, this.ring);
    }
    // The sky fills what is left. With the lens slid, its rays must slide too.
    gl.depthMask(false);
    T.heaven.use(all).set({ uShift: v.shift ?? [0, 0] });
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);
    T.line.use(all).set({ uWide: 0.045 });
    gl.bindVertexArray(this.cable.vao);
    gl.drawArrays(gl.TRIANGLES, 0, this.cable.vertices);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (v.puffs?.count) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.puffs.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, v.puffs.data, 0, v.puffs.count * 5);
      T.puff.use(all).set({ uAlpha: 1 });
      gl.bindVertexArray(this.puffs.vao);
      gl.drawArrays(gl.POINTS, 0, v.puffs.count);
    }
    if (L.snow > 0.01) {
      T.flake.use(all).set({ uAlpha: 0.85, uBox: 26, uDrift: [v.time * 0.9, -v.time * 1.25, v.time * 0.5] });
      gl.bindVertexArray(this.flakes.vao);
      gl.drawArrays(gl.POINTS, 0, Math.floor(this.q.flakes * clamp(L.snow)));
    }
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);

    this.film(v, viewProj);
  }

  skins(program, v) {
    const gl = this.gl;
    program.set({ uBones: v.rider.flat });
    G.draw(gl, this.rider);
    G.draw(gl, this.board);
    G.draw(gl, this.trim);
    for (const [m, flat] of [[this.penguin, v.penguin], [this.gull, v.gull]])
      if (flat) {
        program.set({ uBones: flat });
        G.draw(gl, m);
      }
  }

  scenery() {
    const gl = this.gl, m = this.m;
    for (const k of ['spruce', 'spruceFar', 'rock', 'house']) m[k].forEach((x) => void G.draw(gl, x));
    for (const k of ['church', 'fir', 'lantern', 'piste', 'flags', 'pylon', 'chair', 'station']) G.draw(gl, m[k]);
  }

  /** Which trees are seen, and how closely. Also hangs the chairs. */
  sort(vp, v) {
    const gl = this.gl;
    const near = [0, 0], far = [0, 0];
    const [ex, , ez] = v.eye;
    const row = (i) => [vp[i], vp[i + 4], vp[i + 8], vp[i + 12]];
    const w = row(3), x = row(0), y = row(1);
    const planes = [[1, x], [-1, x], [1, y], [-1, y]].map(([s, r]) => {
      const p = w.map((q, i) => q + s * r[i]);
      const l = Math.hypot(p[0], p[1], p[2]);
      return p.map((q) => q / l);
    });
    for (const t of this.trees) {
      const dx = t.x - ex, dz = t.z - ez;
      const q = dx * dx + dz * dz;
      if (q > 1500 * 1500) continue;
      // Behind the camera a tree may still throw a shadow into the picture.
      const margin = q < 60 * 60 ? 26 : 0;
      let seen = true;
      for (const p of planes)
        if (p[0] * t.x + p[1] * t.y + p[2] * t.z + p[3] < -t.r - margin) {
          seen = false;
          break;
        }
      if (!seen) continue;
      const close = q < 85 * 85 && near[t.kind] < 1400;
      (close ? this.treeNear : this.treeFar)[t.kind].set(t.data, (close ? near : far)[t.kind]++ * 12);
    }
    for (const k of [0, 1]) {
      G.setInstances(gl, this.m.spruce[k], this.treeNear[k], near[k]);
      G.setInstances(gl, this.m.spruceFar[k], this.treeFar[k], far[k]);
    }
    const chairs = [];
    const n = this.rope.length - 1;
    const move = (v.time * 2.6) / LIFT.step;
    const count = n * 2;
    for (let i = 0; i < count; i++)
      for (const side of [-1, 1]) {
        const u = side < 0 ? n - ((i * 0.5 + move) % n) : (i * 0.5 + 0.25 + move) % n;
        this.hang(chairs, u, side, v.time + i);
      }
    if (v.seat != null) this.hang(chairs, v.seat, -1, v.time);
    G.setInstances(gl, this.m.chair, new Float32Array(chairs));
    this.stats.trees = near[0] + near[1] + far[0] + far[1];
  }

  hang(list, u, side, t) {
    const p = this.onRope(u, side);
    const q = this.onRope(Math.max(0, u - 0.05), side), r = this.onRope(u + 0.05, side);
    // The seat faces the way it goes; a chair is modelled facing +z.
    const d = side < 0 ? sub(q, r) : sub(r, q);
    const yaw = Math.atan2(d[0], d[2]);
    const swing = Math.sin(t * 1.1) * 0.03;
    const [, sy, , cy] = yawQuat(yaw);
    inst(list, p[0], p[1], p[2], 1, [swing * cy, sy, -swing * sy, cy]);
  }

  shadows(v, cam) {
    const gl = this.gl;
    const L = v.light;
    const mats = new Float32Array(32);
    if (L.dir[1] < 0.004) return mats;
    const ahead = norm([-cam[8], 0, -cam[10]]);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, this.q.shadow, this.q.shadow);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.6, 3);
    for (const [i, half, middle] of [[0, 11, v.look0 ?? v.rider.origin], [1, 95, mad(v.eye, ahead, 72)]]) {
      const z = L.dir;
      const x = norm(cross([0, 1, 0], z));
      const y = cross(z, x);
      // Step in whole texels, or the edges crawl.
      const px = (2 * half) / this.q.shadow;
      const a = Math.round(dot(middle, x) / px) * px, b = Math.round(dot(middle, y) / px) * px;
      const c = add(add(mul(x, a), mul(y, b)), mul(z, dot(middle, z)));
      const vp = multiply(ortho(half, half, -260, 260), rigidInverse(basis(x, y, z, c)));
      mats.set(vp, i * 16);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo[i]);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      this.programs.skinDepth.use({ uViewProj: vp });
      this.skins(this.programs.skinDepth, v);
      this.programs.thingsDepth.use({ uViewProj: vp });
      if (i) this.scenery(v);
      else for (const k of ['spruce', 'rock', 'lantern', 'piste', 'flags', 'chair', 'pylon']) [this.m[k]].flat().forEach((m) => void G.draw(gl, m));
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    return mats;
  }

  /** The mountain's own shadow, over the whole map, when the sun has moved enough to matter. */
  farShadows(sun) {
    if (this.openFor && dot(this.openFor, sun) > 0.9999995) return;
    this.openFor = [...sun];
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.openFbo);
    gl.viewport(0, 0, ...this.openSize);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.far);
    this.programs.open.use({ uFar: 0, uSun: sun });
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  drawTracks(v) {
    const gl = this.gl;
    const px = TRACK_METRES / TRACK_SIZE;
    const f = norm([v.look[0] - v.eye[0], 0, v.look[2] - v.eye[2]]);
    const c = mad(v.eye, f, TRACK_METRES * 0.36);
    this.trackAt = [Math.round(c[0] / px) * px, Math.round(c[2] / px) * px];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.trackFbo);
    gl.viewport(0, 0, TRACK_SIZE, TRACK_SIZE);
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!v.tracks?.count) return;
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MIN);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tracks.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, v.tracks.data, 0, v.tracks.count * 4);
    this.programs.track.use({ uTrackAt: [...this.trackAt, TRACK_METRES, 1] });
    gl.bindVertexArray(this.tracks.vao);
    gl.drawArrays(gl.TRIANGLES, 0, v.tracks.count);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
  }

  nearLights(look, eye) {
    const c = [eye[0] * 0.4 + look[0] * 0.6, 0, eye[2] * 0.4 + look[2] * 0.6];
    const f = norm(sub(look, eye));
    const at = mad(c, f, 12);
    const list = this.lights
      .map((l) => [l, (l[0] - at[0]) ** 2 + (l[2] - at[2]) ** 2])
      .filter(([, q]) => q < 75 * 75)
      .sort((a, b) => a[1] - b[1])
      .slice(0, S.LIGHTS);
    const out = new Float32Array(S.LIGHTS * 4);
    // Fade by rank and distance, so that a lamp never switches on in view.
    list.forEach(([l, q], i) => void out.set([l[0], l[1], l[2], l[3] * smooth(72, 38, Math.sqrt(q)) * (i > S.LIGHTS - 3 ? 0.6 : 1)], i * 4));
    return out;
  }

  film(v, viewProj) {
    const gl = this.gl;
    const [w, h] = this.size;
    const T = this.programs;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.scene.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.flat.fbo);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    gl.bindVertexArray(this.empty);
    gl.activeTexture(gl.TEXTURE0);
    let from = this.flat;
    this.bloom.forEach((to, i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
      gl.viewport(0, 0, to.w, to.h);
      gl.bindTexture(gl.TEXTURE_2D, from.tex);
      T.down.use({ uTex: 0, uTexel: [0.5 / to.w, 0.5 / to.h], uCut: i ? 0 : 2.1 / v.light.exposure });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      from = to;
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.bloom.length - 1; i > 0; i--) {
      const to = this.bloom[i - 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
      gl.viewport(0, 0, to.w, to.h);
      gl.bindTexture(gl.TEXTURE_2D, this.bloom[i].tex);
      T.up.use({ uTex: 0, uTexel: [1 / this.bloom[i].w, 1 / this.bloom[i].h], uAlpha: 0.95 });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
    const far = mad(v.eye, v.light.dir, 1000);
    const q = [0, 1, 3].map((r) => viewProj[r] * far[0] + viewProj[r + 4] * far[1] + viewProj[r + 8] * far[2] + viewProj[r + 12]);
    const sx = q[0] / q[2], sy = q[1] / q[2];
    const seen = q[2] > 0 ? smooth(1.7, 0.9, Math.max(Math.abs(sx), Math.abs(sy))) * smooth(-0.03, 0.02, v.light.dir[1]) : 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bloom[0].tex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.flat.tex);
    T.final.use({
      uTex: 0, uBloom: 1, uSunAt: [sx * 0.5 + 0.5, sy * 0.5 + 0.5, seen], uExposure: v.light.exposure, uFade: v.fade ?? 0,
      uTime: v.time % 10, uAspect: w / h,
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

/** What does not bend: all of it hangs on one bone. */
function stiff(d, bone) {
  for (let i = 0; i < d.vertices.length; i += G.VERTEX_BYTES) {
    d.vertices[i + 24] = bone;
    d.vertices[i + 28] = 255;
  }
  return d;
}

/** Plain floats, one after another. */
function simple(gl, data, parts, indices, dynamic) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
  const stride = parts.reduce((a, b) => a + b, 0);
  let o = 0;
  parts.forEach((n, i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride * 4, o * 4);
    o += n;
  });
  if (indices) {
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  }
  gl.bindVertexArray(null);
  return { vao, vbo, count: indices?.length ?? 0, vertices: data.length / stride };
}
function drawSimple(gl, m) {
  gl.bindVertexArray(m.vao);
  gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0);
}
