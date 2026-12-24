// Draws one moment. Everything goes straight to the screen: space is black, so there is no picture kept
// aside for glow or blur, and that keeps the page small on a phone.

import { N, R, RING, SUN, T, TILES, tileForCard, toPlane, toSphere } from './ground.js';
import { Program, draw, finishMips, mesh, texture } from './gl.js';
import { GM } from './journey.js';
import { TAU, clamp, cross, dot, ease, facing, len, mad, mat, norm, perspective, scale, smooth, square, sub, vec, viewOf } from './math.js';
import { GRAINS, MOTES, PRINTS, PUFFS } from './dust.js';
import { FACES, WORLDS } from './sky.js';
import { HALF, LEVELS, SHADERS } from './shaders.js';
import { Builder, LAMPS, globe, grid, lamp, lampPlaces, stars, stone, stonePlaces, stoneShadows, strip } from './shapes.js';
import { POLE, suitMesh } from './suit.js';
import { paintFlag } from './flag.js';

export const GLOBE = 512; // side of one of the six pictures of the Moon
export const SHADE = 1024;
/** Shells of equal pull around the Moon, in m/s². */
export const PULLS = [0.2, 0.3, 0.5, 0.8, 1.2];
const SHELLS = PULLS.map((g) => Math.sqrt(GM / g));

const FACE = [
  [[1, 0, 0], [0, 0, -1], [0, -1, 0]], [[-1, 0, 0], [0, 0, 1], [0, -1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, -1, 0], [1, 0, 0], [0, 0, -1]], [[0, 0, 1], [1, 0, 0], [0, -1, 0]], [[0, 0, -1], [-1, 0, 0], [0, -1, 0]],
];
const A = vec(), B = vec(), C = vec(), D = vec(), uv = [0, 0];
const WARM = new Float32Array([1, 0.74, 0.4]), PALE = new Float32Array([0.62, 0.78, 1]), DUST = new Float32Array([0.96, 0.94, 0.88]), GAS = new Float32Array([0.75, 0.9, 1.25]);

export class Renderer {
  /** make() yields between pieces of work, so that a page can show that it is alive. */
  constructor(gl, ground) {
    this.gl = gl;
    this.ground = ground;
    this.lens = [1, 1];
    this.view = mat();
    this.proj = mat();
    this.shadeAt = mat();
    this.sunny = 1;
    this.dot = 1;
    this.bag = {
      uProj: this.proj, uTurn: this.view, uEye: new Float32Array(3), uRight: new Float32Array(3), uUp: new Float32Array(3), uBack: new Float32Array(3),
      uLens: new Float32Array(2), uLens2: 1, uDot: 1, uPx: new Float32Array(2), uRing: new Float32Array([RING.u, RING.v]),
      uMid: new Float32Array(2), uCell: 0.4, uRelief: 1, uShadeAt: this.shadeAt, uShadeOn: 0, uGlare: 1, uGround: 0, uUpward: new Float32Array(3), uLamp: 0,
      uAt: new Float32Array(3), uSide: new Float32Array(3), uOver: new Float32Array(3), uSize: 1, uPad: 1, uKind: 0, uAxis: new Float32Array(3), uGlow: 1, uDisc: 0,
      uBones: null, uPole: mat(), uSwing: 0, uTime: 0, uWide: POLE.wide, uHigh: POLE.high, uInner: 0, uTint: PALE,
      uA: new Float32Array(3), uB: new Float32Array(3), uFrom: new Float32Array(3), uTo: new Float32Array(3), uRadius: 1, uWidth: 1, uDraw: 1, uDash: 20, uTall: 1, uFill: 0, uSolid: 0,
    };
    this.shells = PULLS.map((g) => ({ g, glow: 0, at: vec() })); // for the numbers beside them
    this.old = { planted: -1, prints: 0 };
  }

  *make() {
    const { gl, ground, bag } = this;
    this.p = {};
    for (const [name, [vs, fs]] of Object.entries(SHADERS)) this.p[name] = new Program(gl, name, vs, fs);
    yield 0.1;
    let k = 0;
    const all = Object.values(this.p), wait = gl.getExtension('KHR_parallel_shader_compile');
    for (const p of all) {
      for (let i = 0; wait && i < 600 && !gl.getProgramParameter(p.id, wait.COMPLETION_STATUS_KHR); i++) yield 0.1 + (0.4 * k) / all.length;
      p.finish();
      k++;
    }
    yield 0.5;
    const F = gl.FLOAT, U = gl.UNSIGNED_BYTE;
    this.none = gl.createVertexArray();

    // The Moon from afar, side by side.
    bag.uMoon = texture(gl, gl.RGBA8, GLOBE, GLOBE, { cube: true, mip: true });
    const fbo = gl.createFramebuffer();
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    for (let i = 0; i < 6; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, bag.uMoon.id, 0);
      gl.viewport(0, 0, GLOBE, GLOBE);
      [bag.uFace, bag.uS, bag.uT] = FACE[i];
      this.p.bake.use(bag);
      gl.bindVertexArray(this.none);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.flush();
      yield 0.5 + 0.05 * i;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    finishMips(gl, bag.uMoon);
    yield 0.8;

    bag.uHeight = texture(gl, gl.R16F, N, N, { format: gl.RED, type: F, data: ground.map });
    bag.uLook = texture(gl, gl.RGB10_A2, N, N, { format: gl.RGBA, type: gl.UNSIGNED_INT_2_10_10_10_REV, data: ground.look(), mip: true });
    const pair = new Float32Array(T * T * 2);
    for (let i = 0; i < T * T; i++) {
      pair[i * 2] = ground.tiles[0].h[i];
      pair[i * 2 + 1] = ground.tiles[1].h[i];
    }
    bag.uSmall = texture(gl, gl.RG16F, T, T, { format: gl.RG, type: F, data: pair, repeat: true });
    bag.uTiles = texture(gl, gl.RGBA8, T, T, { format: gl.RGBA, type: U, layers: TILES.length, data: ground.tiles.map(tileForCard), repeat: true, mip: true });
    yield 0.85;

    bag.uCloth = paintFlag(gl, texture);
    bag.uShade = texture(gl, gl.DEPTH_COMPONENT24, SHADE, SHADE, { compare: true });
    this.dark = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.dark);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, bag.uShade.id, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    const corner = [[0, 3, F, false, 0], [1, 3, gl.BYTE, true, 12], [2, 4, U, true, 16], [3, 4, U, true, 20]];
    const place = [[6, 4, F, false, 0], [7, 4, F, false, 16]];
    this.suit = mesh(gl, { ...suitMesh(), attributes: [...corner, [4, 4, U, false, 24, true], [5, 4, U, true, 28]] });
    yield 0.95;
    this.stones = stonePlaces(ground).map((data, i) => mesh(gl, { ...stone(i * 7 + 3), attributes: corner, instances: { data, stride: 32, attributes: place } }));
    this.lamps = mesh(gl, { ...lamp(), attributes: corner, instances: { data: lampPlaces(ground), stride: 32, attributes: place } });
    this.shadows = mesh(gl, { data: stoneShadows(ground), stride: 16, attributes: [[0, 4, F, false, 0]] });
    this.planted = mesh(gl, { ...pole(), attributes: corner, instances: { data: new Float32Array(8), stride: 32, attributes: place, dynamic: true } });
    this.globe = mesh(gl, { ...globe(), attributes: [[0, 3, F, false, 0]] });
    this.land = mesh(gl, { ...grid(HALF * 2), attributes: [[0, 2, F, false, 0]] });
    this.cloth = mesh(gl, { ...grid(22, 10, 1 / 22, 1 / 10), attributes: [[0, 2, F, false, 0]] });
    this.stars = mesh(gl, { ...stars(), attributes: [[0, 3, F, false, 0], [1, 4, U, true, 12]], mode: gl.POINTS });
    this.strip = mesh(gl, { ...strip(160), attributes: [[0, 2, F, false, 0]], mode: gl.TRIANGLE_STRIP });
    this.tower = mesh(gl, { ...grid(40, 12, TAU / 40, 1 / 12), attributes: [[0, 2, F, false, 0]] });
    this.grains = mesh(gl, { data: new Float32Array(GRAINS * 4), stride: 16, attributes: [[0, 4, F, false, 0]], dynamic: true, mode: gl.POINTS });
    this.puffs = mesh(gl, { data: new Float32Array(PUFFS * 4), stride: 16, attributes: [[0, 4, F, false, 0]], dynamic: true, mode: gl.POINTS });
    const foot = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    this.motes = mesh(gl, { data: foot, stride: 8, attributes: [[0, 2, F, false, 0]], mode: gl.TRIANGLE_STRIP, instances: { data: new Float32Array(MOTES * 4), stride: 16, attributes: [[1, 4, F, false, 0]], dynamic: true } });
    this.prints = mesh(gl, { data: foot, stride: 8, attributes: [[0, 2, F, false, 0]], mode: gl.TRIANGLE_STRIP, instances: { data: new Float32Array(PRINTS * 8), stride: 32, attributes: [[1, 4, F, false, 0], [2, 4, F, false, 16]], dynamic: true } });
    this.error = gl.getError();
    yield 1;
  }

  /** s: { j, cam, suit, dust, longing, lesson, width, height, clock } */
  frame(s, dt) {
    const { gl, bag, p } = this, { j, cam, suit } = s, eye = cam.eye;
    const aspect = s.width / s.height, fov = cam.angle(aspect), high = len(eye) - R;
    const surface = high < 2400 && eye[1] > 0.5 * len(eye);
    perspective(this.proj, fov, aspect, surface ? 0.25 : 0.4, surface ? 9000 : 400);
    viewOf(this.view, cam.x, cam.y, cam.z);
    bag.uEye.set(eye);
    bag.uRight.set(cam.x);
    bag.uUp.set(cam.y);
    bag.uBack.set(cam.z);
    const tan = Math.tan(fov / 2);
    this.lens[0] = bag.uLens[0] = tan * aspect;
    this.lens[1] = bag.uLens[1] = tan;
    bag.uDot = s.height / 900 * 1.7;
    bag.uLens2 = 1 / tan;
    bag.uPx[0] = 2 / s.width;
    bag.uPx[1] = 2 / s.height;
    bag.uTime = s.clock;
    bag.uGlare = 1;
    norm(A, j.pos);
    bag.uUpward.set(A);
    // The bright ground fills half the sky for a long way up, and lights the back that the Sun does not see.
    bag.uGround = (1 - 0.4 * smooth(20, 700, j.alt) - 0.6 * smooth(700, 6000, j.alt)) * smooth(-0.05, 0.2, dot(A, SUN));
    bag.uLamp = suit.lamp;
    this.shadow(s);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, s.width, s.height);
    gl.clearColor(0, 0, 0, 1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    p.band.use(bag);
    gl.bindVertexArray(this.none);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    p.stars.use(bag);
    draw(gl, this.stars);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.sun(1, 0.0125, 1);
    this.worlds(s.longing);
    gl.disable(gl.BLEND);

    gl.enable(gl.CULL_FACE);
    if (surface) {
      gl.enable(gl.DEPTH_TEST);
      this.ground_(high);
    } else {
      p.globe.use(bag);
      draw(gl, this.globe);
      gl.enable(gl.DEPTH_TEST);
    }
    if (high < 700) this.things(s);
    p.suit.use(this.hero(s));
    draw(gl, this.suit);
    gl.disable(gl.CULL_FACE);
    if (!j.flag.planted) this.flag(s, false);

    // What lets the dark through.
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    if (high < 700) this.marks(s);
    gl.blendFunc(gl.ONE, gl.ONE);
    if (surface) this.beacon(s, high);
    this.lesson(s);
    this.specks(s);
    gl.disable(gl.DEPTH_TEST);
    this.sunny += (this.seesSun(eye) - this.sunny) * ease(5, dt);
    if (this.sunny > 0.01) this.sun(0, 0.5, 0.85 * this.sunny);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }

  /** Where the traveller stands, seen from the eye: taken apart from doubles, so it never trembles. */
  hero({ j, cam, suit }) {
    sub(B, j.pos, cam.eye);
    this.bag.uAt.set(B);
    this.bag.uBones = suit.bones;
    return this.bag;
  }

  shadow(s) {
    const { gl, bag } = this, { j, cam } = s;
    bag.uShadeOn = j.alt < 40 || j.mode === 'drift' ? 1 : 0;
    if (!bag.uShadeOn) return;
    // A box along the light, wide enough for the flag; the ground behind it lies in the same box.
    norm(A, j.pos);
    square(A, A, SUN);
    cross(B, A, SUN);
    sub(C, j.pos, cam.eye);
    const near = j.flag.planted && s.byFlag, wide = near ? 4.4 : 2.1, mid = near ? 1.4 : 1.25, deep = 45, m = this.shadeAt;
    mad(C, C, A, mid);
    for (let i = 0; i < 3; i++) {
      m[i * 4] = B[i] / wide;
      m[i * 4 + 1] = A[i] / wide;
      m[i * 4 + 2] = -SUN[i] / deep;
      m[i * 4 + 3] = 0;
    }
    m[12] = -dot(B, C) / wide;
    m[13] = -dot(A, C) / wide;
    m[14] = dot(SUN, C) / deep;
    m[15] = 1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.dark);
    gl.viewport(0, 0, SHADE, SHADE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const shade = bag.uShade;
    this.p.suitDark.use(this.hero(s));
    draw(gl, this.suit);
    this.flag(s, true);
    bag.uShade = shade;
  }

  /** The flag on the back, or the one in the ground. */
  flag(s, dark) {
    const { bag } = this, { j, suit, cam } = s;
    if (j.flag.planted) {
      this.stand(j.flag);
      sub(B, this.foot, cam.eye);
      bag.uPole.set(this.frameOf);
      for (let i = 0; i < 3; i++) bag.uPole[12 + i] += B[i];
      bag.uSwing = s.wave;
    } else {
      sub(B, j.pos, cam.eye);
      bag.uPole.set(suit.pole);
      for (let i = 0; i < 3; i++) bag.uPole[12 + i] += B[i];
      bag.uSwing = suit.swing;
    }
    this.p[dark ? 'flagDark' : 'flag'].use(bag);
    draw(this.gl, this.cloth);
  }

  /** Works out once where a planted flag stands. */
  stand(f) {
    if (this.old.planted === f.u + f.v * 7) return;
    this.old.planted = f.u + f.v * 7;
    this.foot = vec();
    this.frameOf = mat();
    toSphere(this.foot, f.u, f.v, R + this.ground.height(f.u, f.v));
    const up = norm(vec(), this.foot), across = norm(vec(), cross(vec(), f.turn, up)), out = cross(vec(), across, up);
    for (let i = 0; i < 3; i++) {
      this.frameOf[i] = across[i];
      this.frameOf[4 + i] = up[i];
      this.frameOf[8 + i] = out[i];
      this.frameOf[12 + i] = up[i] * (2.1 - POLE.high / 2);
    }
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.planted.inst);
    // The same frame as the cloth has, so that the bar lies along its upper edge.
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array([...this.foot, 1, ...facing([0, 0, 0, 1], scale(vec(), out, -1), up)]));
  }

  sun(disc, size, glow) {
    const { gl, bag } = this;
    square(A, [0, 1, 0], SUN);
    cross(B, A, SUN);
    bag.uAt.set(SUN);
    bag.uSide.set(B);
    bag.uOver.set(A);
    bag.uSize = size;
    bag.uDisc = disc;
    bag.uGlow = glow;
    this.p.sun.use(bag);
    gl.bindVertexArray(this.none);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  worlds(longing) {
    const { gl, bag } = this;
    for (let i = 0; i < WORLDS.length; i++) {
      const w = WORLDS[i];
      bag.uAt.set(w.dir);
      bag.uSide.set(FACES[i].side);
      bag.uOver.set(FACES[i].over);
      bag.uAxis.set(w.axis);
      bag.uPad = w.pad;
      bag.uSize = w.size * w.pad * longing.grown[i];
      bag.uKind = w.kind;
      this.p.planet.use(bag);
      gl.bindVertexArray(this.none);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  ground_(high) {
    const { gl, bag } = this;
    toPlane(uv, bag.uEye);
    bag.uMid.set(uv);
    bag.uRelief = 1 - smooth(600, 1600, high);
    // From high up the finest grids would be smaller than a dot.
    const skip = clamp(Math.floor(Math.log2(Math.max(1, high / 60))), 0, 4);
    bag.uCell = 0.3 * 2 ** skip;
    this.p.land.use(bag);
    draw(gl, this.land, LEVELS - skip);
  }

  things(s) {
    const { gl, bag, p } = this;
    p.still.use(bag);
    for (const m of this.stones) draw(gl, m);
    bag.uLamp = 0.75 + 0.25 * Math.sin(s.clock * 1.3) + s.j.charge * 1.5;
    p.still.use(bag);
    draw(gl, this.lamps, LAMPS);
    if (s.j.flag.planted) {
      this.stand(s.j.flag);
      bag.uLamp = 0;
      p.still.use(bag);
      draw(gl, this.planted, 1);
      gl.disable(gl.CULL_FACE);
      this.flag(s, false);
      gl.enable(gl.CULL_FACE);
    }
    bag.uLamp = s.suit.lamp;
  }

  marks({ j, dust, lesson }) {
    const { gl, bag, p } = this;
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-2, -4);
    p.blade.use(bag);
    draw(gl, this.shadows);
    if (this.old.prints !== dust.version) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.prints.inst);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, dust.prints);
      this.old.prints = dust.version;
    }
    p.print.use(bag);
    draw(gl, this.prints, Math.min(dust.printed, PRINTS));
    const m = j.mark;
    if (j.mode === 'moon' && j.air && m.on && lesson.mark > 0.01) {
      // Shrinks onto the inner ring: that is the moment to push.
      toSphere(A, m.u, m.v, R + this.ground.height(m.u, m.v) + 0.07);
      sub(B, A, bag.uEye);
      bag.uAt.set(B);
      norm(A, A);
      square(B, j.head, A);
      bag.uOver.set(B);
      cross(C, B, A);
      bag.uSide.set(C);
      bag.uInner = 0.34;
      bag.uSize = (0.34 + m.t * 0.95) / 0.92;
      const now = m.t < 0.3;
      bag.uTint = now ? WARM : PALE;
      bag.uGlow = lesson.mark * (now ? 0.95 : 0.4 * smooth(2.4, 1, m.t));
      gl.blendFunc(gl.ONE, gl.ONE);
      p.mark.use(bag);
      gl.bindVertexArray(this.none);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  beacon({ j }, high) {
    const { gl, bag, p } = this;
    toSphere(C, RING.u, RING.v, R + this.ground.height(RING.u, RING.v));
    norm(A, C);
    sub(C, C, bag.uEye);
    bag.uAt.set(C);
    square(B, [1, 0, 0], A);
    bag.uA.set(B);
    cross(C, A, B);
    bag.uB.set(C);
    const up = bag.uUpward;
    B[0] = up[0]; B[1] = up[1]; B[2] = up[2];
    up.set(A);
    bag.uRadius = RING.r;
    bag.uTall = 260;
    bag.uGlow = (1 - smooth(900, 2200, high)) * (1 + j.charge * 2.5);
    bag.uFill = j.charge;
    p.column.use(bag);
    draw(gl, this.tower);
    up.set(B);
  }

  /** The pull of the Moon drawn into the dark: shells of equal g around it, and the line down. */
  lesson({ j, cam, lesson }) {
    const { gl, bag, p } = this;
    for (let i = 0; i < PULLS.length; i++) this.shells[i].glow = 0;
    if (lesson.rings < 0.01) return;
    bag.uKind = 0;
    bag.uTint = PALE;
    bag.uWidth = 1.3 * Math.max(1, bag.uDot * 0.6);
    const far = len(cam.eye);
    scale(C, cam.eye, -1 / far);
    square(A, cam.y, C, cam.x);
    cross(B, C, A);
    for (let i = 0; i < PULLS.length; i++) {
      // A shell is seen from outside only. It opens wide as you come, and is gone once you are in it.
      const s = SHELLS[i] / far, shell = this.shells[i];
      if (s > 0.995) continue;
      const wide = Math.sqrt(1 - s * s);
      shell.glow = lesson.rings * clamp(lesson.draw * 2.4 - (PULLS.length - i) * 0.16) * smooth(0.05, 0.3, wide);
      if (shell.glow < 0.01) continue;
      scale(shell.at, C, wide);
      mad(shell.at, shell.at, A, s * 0.42);
      mad(shell.at, shell.at, B, s * 0.9075);
      bag.uFrom.set(scale(D, C, wide * 100));
      bag.uA.set(scale(D, A, s * 100));
      bag.uB.set(scale(D, B, s * 100));
      bag.uDraw = clamp(lesson.draw * 2 - (PULLS.length - i) * 0.12);
      bag.uGlow = shell.glow * 0.42;
      p.line.use(bag);
      draw(gl, this.strip);
    }
    norm(A, j.pos);
    // From the traveller to the ground straight below.
    if (j.alt > 25 && j.mode !== 'drift') {
      sub(B, j.pos, bag.uEye);
      mad(B, B, A, -1.2);
      bag.uFrom.set(B);
      mad(B, B, A, -(j.alt - 2));
      bag.uTo.set(B);
      bag.uKind = 1;
      bag.uTint = WARM;
      bag.uDraw = clamp(lesson.draw * 1.3);
      bag.uDash = clamp(j.alt / 25, 10, 60);
      bag.uGlow = lesson.rings * 0.75 * smooth(25, 120, j.alt);
      p.line.use(bag);
      draw(gl, this.strip);
    }
  }

  specks({ j, dust, cam }) {
    const { gl, bag, p } = this, dot_ = bag.uDot;
    if (dust.alive) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.grains.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, dust.grains);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      bag.uFrom.set(bag.uEye);
      bag.uTint = DUST;
      bag.uSolid = 1;
      bag.uDot = dot_ * 6;
      p.specks.use(bag);
      draw(gl, this.grains);
      gl.blendFunc(gl.ONE, gl.ONE);
    }
    const alone = smooth(250, 900, j.alt);
    if (alone > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.motes.inst);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, dust.motes);
      sub(B, cam.eye, j.pos);
      bag.uFrom.set(B);
      bag.uA.set(dust.trail);
      bag.uTint = PALE;
      bag.uGlow = alone * (1 + 1.6 * j.thrust);
      bag.uDot = dot_ * 7;
      p.streaks.use(bag);
      draw(gl, this.motes);
    }
    if (dust.gas) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.puffs.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, dust.puffs);
      bag.uFrom.set(sub(B, cam.eye, j.pos));
      bag.uSolid = 0;
      bag.uTint = GAS;
      bag.uDot = dot_ * 44;
      p.specks.use(bag);
      draw(gl, this.puffs);
    }
    bag.uDot = dot_;
  }

  /** 0..1: whether the Moon, or a hill, stands before the Sun. */
  seesSun(eye) {
    const b = dot(eye, SUN), r = len(eye);
    if (b < 0) {
      const past = Math.sqrt(Math.max(0, r * r - b * b));
      if (past < R + 20) return 0;
      return smooth(R, R - b * 0.02 + 30, past);
    }
    if (r > R + 120) return 1;
    for (let d = 8; d < 700; d *= 1.35) {
      mad(C, eye, SUN, d);
      toPlane(uv, C);
      if (len(C) - R < this.ground.broad(uv[0], uv[1])) return 0;
    }
    return 1;
  }
}

function pole() {
  const b = new Builder(200);
  b.paint([190, 192, 198], [0.8, 0, 0, 0]).tube([[0, -0.3, 0], [0, 1, 0], [0, 2.12, 0]], 0.0115, 7);
  b.tube([[0, 2.09, 0], [POLE.wide, 2.09, 0]], 0.006, 6);
  return b.done();
}
