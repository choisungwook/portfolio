// The frame: shadows, the lit scene, then occlusion, bloom and tone mapping.
import { begin, finish, light, target, multisampled } from './gl.js';
import * as SH from './shaders.js';
import { noiseTexture, leafTexture, signTexture, adTexture, NamePlates, Gauge } from './textures.js';
import { clamp, lerp, mul, ortho, perspective, view, invert, frustum, norm3, cross3, dot3, smooth, translate } from './math.js';
import { NORTH } from './city.js';
import T from '../design/tokens.json' with { type: 'json' };

const UNIT = { uNoise: 0, uEnv: 1, uShadow: 2, uSigns: 3, uAds: 4, uNames: 5, uGauge: 6, uLeaf: 7, uTex: 8, uAO: 9, uB0: 10, uB1: 11, uB2: 12, uDepth: 13, uFar: 14 };
const FOG = 1 / T.air.hazeDistance;
export const QUALITY = {
  Low: { scale: 0.6, pixels: 1e6, samples: 0, shadow: 1024, ao: false, trees: 600, detail: 70 },
  Standard: { scale: 1.25, pixels: 2.1e6, samples: 4, shadow: 2048, ao: true, trees: 1300, detail: 90 },
  High: { scale: 1.5, pixels: 4e6, samples: 4, shadow: 3072, ao: true, trees: 2600, detail: 160 },
};

// Sun height in degrees, then colours: overhead, horizon, glow round the sun, sunlight, exposure.
const SKIES = T.sky.stops.map((s) => [s.sunHeight, s.overhead, s.horizon, s.glow, s.sunlight, s.exposure]);

/** Where the sun stands over the city in mid October, and what that does to the light. */
export function daylight(hour) {
  const lat = 40.75 * Math.PI / 180, dec = -8.5 * Math.PI / 180, H = (hour - 12.7) * Math.PI / 12;
  const up = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H);
  const east = -Math.cos(dec) * Math.sin(H), north = Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(H);
  const aim = (e, n, u) => { const yaw = Math.atan2(e, n) + NORTH, c = Math.sqrt(Math.max(0, 1 - u * u)); return [Math.sin(yaw) * c, u, -Math.cos(yaw) * c]; };
  const el = Math.asin(up) * 180 / Math.PI, sunDir = aim(east, north, up);
  let i = 0; while (i < SKIES.length - 2 && el > SKIES[i + 1][0]) i++;
  const a = SKIES[i], b = SKIES[i + 1], t = clamp((el - a[0]) / (b[0] - a[0])), mix = (k) => a[k].map((v, j) => lerp(v, b[k][j], t));
  const night = 1 - smooth(-5, 5, el);
  // Below the horizon the light that casts shadows is the moon.
  const sun = el > -2.5 ? norm3([sunDir[0], Math.max(sunDir[1], 0.035), sunDir[2]]) : aim(Math.sin(2.4), Math.cos(2.4), 0.72);
  return { el, sun, night, zen: mix(1), hor: mix(2), glow: mix(3), sunCol: mix(4), exposure: lerp(a[5], b[5], t) };
}

/** Start compiling every shader. Do this first and make the renderer last, so that both waits overlap. */
export const compile = (gl) => Object.fromEntries(Object.entries({
  solid: [SH.SOLID_VS, SH.SOLID_FS], leaf: [SH.SOLID_VS, SH.LEAF_FS], wall: [SH.WALL_VS, SH.WALL_FS], water: [SH.SOLID_VS, SH.WATER_FS],
  solidDepth: [SH.SOLID_DEPTH_VS, SH.DEPTH_FS], wallDepth: [SH.WALL_DEPTH_VS, SH.DEPTH_FS], box: [SH.BOX_VS, SH.BOX_FS],
  steam: [SH.STEAM_VS, SH.STEAM_FS], sky: [SH.FULL_VS, SH.SKY_FS], envP: [SH.FULL_VS, SH.ENV_FS], ao: [SH.FULL_VS, SH.AO_FS], blur: [SH.FULL_VS, SH.BLUR_FS], down: [SH.FULL_VS, SH.DOWN_FS], final: [SH.FULL_VS, SH.FINAL_FS],
}).map(([k, [vs, fs]]) => [k, begin(gl, vs, fs, k)]));

export class Renderer {
  constructor(gl, quality = 'Standard', programs = compile(gl)) {
    this.gl = gl;
    for (const k in programs) { const o = finish(gl, programs[k]); this[k] = o; gl.useProgram(o.p); for (const n in UNIT) if (o.u[n]) gl.uniform1i(o.u[n], UNIT[n]); }
    const bind = (unit, t, kind = gl.TEXTURE_2D) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(kind, t); };
    this.bind = bind;
    gl.activeTexture(gl.TEXTURE15); // uploads never disturb the units in use
    this.names = new NamePlates(gl); this.gauge = new Gauge(gl);
    const tex = { 0: noiseTexture(gl), 3: signTexture(gl), 4: adTexture(gl), 5: this.names.tex, 6: this.gauge.tex, 7: leafTexture(gl) };
    this.env = target(gl, 256, 128); bind(15, this.env.tex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.generateMipmap(gl.TEXTURE_2D);
    tex[1] = this.env.tex;
    for (const k in tex) bind(+k, tex[k]);
    gl.activeTexture(gl.TEXTURE15);
    this.empty = gl.createVertexArray(); this.lamps = new Float32Array(48); this.stats = { draws: 0, tris: 0 };
    this.shadowFb = gl.createFramebuffer();
    this.quality(quality); this.hour(14);
  }
  quality(name) {
    this.q = QUALITY[name]; this.qualityName = name;
    const gl = this.gl, n = this.q.shadow;
    if (this.shadowTex) gl.deleteTexture(this.shadowTex);
    this.shadowTex = gl.createTexture(); this.bind(UNIT.uShadow, this.shadowTex, gl.TEXTURE_2D_ARRAY);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT24, n, n, 3);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
    gl.activeTexture(gl.TEXTURE15);
    this.w = 0;
  }
  resize(cssW, cssH) {
    const gl = this.gl, dpr = Math.min(window.devicePixelRatio || 1, this.q.scale, Math.sqrt(this.q.pixels / (cssW * cssH))) * (this.res || 1), w = Math.max(2, Math.round(cssW * dpr)), h = Math.max(2, Math.round(cssH * dpr));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h; gl.canvas.width = w; gl.canvas.height = h;
    for (const t of this.targets || []) t.free();
    gl.activeTexture(gl.TEXTURE15);
    const half = (k) => [Math.max(1, w >> k), Math.max(1, h >> k)];
    this.ms = this.q.samples ? multisampled(gl, w, h, Math.min(this.q.samples, gl.getParameter(gl.MAX_SAMPLES))) : null;
    this.scene = target(gl, w, h, ...light(gl), true);
    this.ao1 = target(gl, ...half(1)); this.ao2 = target(gl, ...half(1));
    this.lum = target(gl, 128, 72); this.bind(15, this.lum.tex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST);
    this.mips = [1, 2, 3, 4, 5].map((k) => target(gl, ...half(k), ...light(gl)));
    this.targets = [this.ms, this.scene, this.ao1, this.ao2, this.lum, ...this.mips].filter(Boolean);
  }
  hour(h) { this.time = h; this.light = daylight(h); this.envDirty = true; }

  full(prog, tgt) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, tgt ? tgt.fb : null); gl.viewport(0, 0, tgt ? tgt.w : this.w, tgt ? tgt.h : this.h); gl.useProgram(prog.p); }
  tri() { this.gl.bindVertexArray(this.empty); this.gl.drawArrays(this.gl.TRIANGLES, 0, 3); }

  skyUniforms(u) {
    const gl = this.gl, L = this.light;
    gl.uniform3fv(u.uZen, L.zen); gl.uniform3fv(u.uHor, L.hor); gl.uniform3fv(u.uGlow, L.glow); gl.uniform3fv(u.uDisc, L.el > -2.5 ? L.sunCol : [0.6, 0.65, 0.75]); gl.uniform1f(u.uCloud, 0.58);
    gl.uniform3fv(u.uSun, L.sun); gl.uniform3fv(u.uSunCol, L.sunCol); gl.uniform1f(u.uNight, L.night);
  }
  drawEnv(time) {
    const gl = this.gl, L = this.light; gl.disable(gl.DEPTH_TEST);
    this.full(this.envP, this.env); const u = this.envP.u; this.skyUniforms(u); gl.uniform1f(u.uTime, time);
    gl.uniform3fv(u.uGround, [0, 1, 2].map((i) => (L.hor[i] * 0.3 + L.sunCol[i] * Math.max(L.sun[1], 0) * 0.32) * [0.24, 0.225, 0.2][i] + L.night * [0.03, 0.02, 0.012][i]));
    this.tri(); this.bind(15, this.env.tex); gl.generateMipmap(gl.TEXTURE_2D); this.envDirty = false;
  }

  /** Everything the lit shaders share. */
  common(prog, S) {
    const gl = this.gl, u = prog.u, L = this.light;
    gl.useProgram(prog.p);
    gl.uniformMatrix4fv(u.uVP, false, S.vp); gl.uniform3fv(u.uEye, S.eye); gl.uniform1f(u.uTime, S.time);
    gl.uniform3fv(u.uSun, L.sun); gl.uniform3fv(u.uSunCol, L.sunCol); gl.uniform1f(u.uNight, L.night); gl.uniform1f(u.uFog, FOG);
    gl.uniform3fv(u.uBounce, L.sunCol.map((c, i) => c * L.sun[1] * T.light.bounce * T.light.bounceTint[i]));
    gl.uniformMatrix4fv(u.uSM, false, this.sm); gl.uniform1f(u.uTexel, 1 / this.q.shadow);
    gl.uniform4fv(u.uLamps, this.lamps); gl.uniform4fv(u.uBeam, S.beam || [0, 0, -1, 0]);
  }
  identity() { const gl = this.gl; gl.vertexAttrib4f(5, 1, 0, 0, 0); gl.vertexAttrib4f(6, 0, 1, 0, 0); gl.vertexAttrib4f(7, 0, 0, 1, 0); gl.vertexAttrib4f(8, 1, 1, 1, 1); gl.vertexAttrib4f(9, 0, 0, 0, 0); }
  draw(mesh, depth = -1) {
    const gl = this.gl, count = mesh.casts?.[depth] ?? mesh.count; gl.bindVertexArray(mesh.vao);
    if (mesh.instances) { if (!mesh.n) return; gl.drawElementsInstanced(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0, mesh.n); this.stats.tris += mesh.count / 3 * mesh.n; } else { gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0); this.stats.tris += count / 3; }
    this.stats.draws++;
  }
  placeRel(r) { const gl = this.gl, m = r.m, t = r.tint || [1, 1, 1]; for (let i = 0; i < 3; i++) gl.vertexAttrib4f(5 + i, m[i], m[4 + i], m[8 + i], m[12 + i]); gl.vertexAttrib4f(8, t[0], t[1], t[2], 1); }

  /** Whole cells of buildings; rooftop clutter only where it can be made out. */
  walls(S, planes, clutter) {
    const gl = this.gl, e = S.eye;
    let start = -1, end = 0;
    const flush = () => { if (start >= 0) { gl.drawElements(gl.TRIANGLES, end - start, gl.UNSIGNED_INT, start * 4); this.stats.draws++; this.stats.tris += (end - start) / 3; } start = -1; };
    for (const { vao, chunks } of S.walls) {
      gl.bindVertexArray(vao);
      for (const c of chunks) if (seen(planes, c.box, e, 1e9) && !(clutter && this.behind(c, S))) {
        if (c.start !== end) flush();
        if (start < 0) start = c.start;
        end = c.start + (clutter && seen(planes, c.box, e, clutter) ? c.count : c.plain);
      }
      flush();
    }
  }
  /** Opaque things other than buildings. depth: which shadow map is being filled, or -1. */
  solids(S, prog, planes, depth) {
    const gl = this.gl, u = prog.u, cast = depth >= 0;
    gl.uniform1i(u.uKind, 0); if (cast) gl.uniform1i(u.uCut, 0); this.identity();
    for (const g of S.statics) if (!(cast && g.flat) && !(depth === 2 && g.near) && seen(planes, g.box, S.eye, g.reach || 1e9) && !(!cast && this.behind(g, S))) {
      if (g.flat && !cast) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, g.flat * 4); } else if (!cast) gl.disable(gl.POLYGON_OFFSET_FILL);
      this.draw(g.mesh, depth);
    }
    if (!cast) { gl.disable(gl.POLYGON_OFFSET_FILL); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); } // only the soft shade under cars and people is see-through
    for (const i of S.things) if (cast ? !i.ghost && !(depth === 2 && i.near) : !i.shadow) this.draw(i.mesh);
    if (S.people.length && depth < 1) { gl.uniform1i(u.uKind, 2); for (const i of S.people) if (cast ? !i.ghost : !i.shadow) this.draw(i.mesh); }
    if (S.rel.length && depth < 1) { gl.uniform1i(u.uKind, 1); for (const r of S.rel) if (cast ? !r.ghost : !r.shadow) { this.placeRel(r); this.draw(r.mesh); } this.identity(); }
    if (!cast) gl.disable(gl.BLEND);
  }
  leaves(S, prog, planes, reach, from = 0, to = 2) {
    const gl = this.gl; gl.uniform1i(prog.u.uKind, 3);
    for (const i of S.leaves) if (i.lod >= from && i.lod <= to && (!i.box || (seen(planes, i.box, S.eye, reach) && !(prog === this.leaf && this.behind(i, S))))) this.draw(i.mesh);
  }

  /**
   * Was this thing hidden when last asked? In a street most of the city stands behind the first row of
   * buildings. Anything new to the view, or close by, counts as seen until the card has said otherwise.
   */
  behind(o, S) {
    if (S.altitude > 60 || this.jumped) { o.hid = false; return false; }
    const b = o.box, e = S.eye, near = Math.hypot(Math.max(b[0] - e[0], 0, e[0] - b[3]), Math.max(b[2] - e[2], 0, e[2] - b[5])) < 25;
    if (o.at !== this.turn - 1 || near) o.hid = false;
    o.at = this.turn; if (!near) this.asked.push(o);
    return o.hid;
  }
  /** Steam, furthest first. */
  steamy(S) {
    const gl = this.gl, far = (p) => Math.hypot(p[0] - S.eye[0], p[2] - S.eye[2]), list = (S.steam || []).filter((p) => far(p) < 260).sort((a, b) => far(b) - far(a)); if (!list.length || S.altitude > 60) return;
    this.common(this.steam, S); gl.bindVertexArray(this.empty); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const p of list) { gl.uniform4f(this.steam.u.uAt, p[0] - S.eye[0], p[1] - S.eye[1], p[2] - S.eye[2], p[3]); gl.uniform1f(this.steam.u.uSeed, (p[0] * 0.37 + p[2] * 0.11) % 1); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    gl.disable(gl.BLEND);
  }
  /** Read the answers that have arrived, then ask again: hidden things every other frame, seen ones now and then. */
  ask(S) {
    const gl = this.gl, e = S.eye, u = this.box.u; gl.useProgram(this.box.p); gl.uniformMatrix4fv(u.uVP, false, S.vp); gl.bindVertexArray(this.empty); gl.colorMask(false, false, false, false); gl.depthMask(false);
    this.asked.forEach((o, i) => {
      if (o.wait) { if (!gl.getQueryParameter(o.query, gl.QUERY_RESULT_AVAILABLE)) return; o.hid = o.wait === this.scenes && !gl.getQueryParameter(o.query, gl.QUERY_RESULT); o.wait = 0; }
      if ((i + this.turn) % (o.hid ? 2 : 8)) return;
      const b = o.box; gl.uniform3f(u.uLo, b[0] - e[0] - 2, b[1] - e[1] - 2, b[2] - e[2] - 2); gl.uniform3f(u.uHi, b[3] - e[0] + 2, b[4] - e[1] + 2, b[5] - e[2] + 2);
      o.query ||= gl.createQuery(); gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, o.query); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 14); gl.endQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE); o.wait = this.scenes;
    });
    gl.colorMask(true, true, true, true); gl.depthMask(true);
  }

  /**
   * Three nested shadow maps. The wide ones are redrawn only now and then, or when the eye has moved
   * on; their matrices are rebuilt every frame because everything is measured from the eye.
   */
  shadows(S) {
    const gl = this.gl, n = this.q.shadow, sun = this.light.sun, high = S.altitude > 120, k = Math.max(1, S.altitude / 26);
    const right = norm3(cross3([0, 1, 0.001], sun)), up = cross3(sun, right), R = new Float32Array([right[0], up[0], sun[0], 0, right[1], up[1], sun[1], 0, right[2], up[2], sun[2], 0, 0, 0, 0, 1]);
    const key = `${sun}|${n}|${high}`; if (key !== this.shadowKey) { this.shadowKey = key; this.maps = []; }
    this.sm = new Float32Array(48); this.turn = (this.turn || 0) + 1;
    const flat = norm3([S.fwd[0], Math.min(0, S.fwd[1]), S.fwd[2]]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFb); gl.viewport(0, 0, n, n); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.colorMask(false, false, false, false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.6, 3);
    [12, 62, 330].forEach((range, c) => {
      if (high && c < 2) { this.sm[c * 16 + 12] = 5; this.sm[c * 16 + 15] = 1; return; } // out of range, so the shader moves on
      const r = range * k * 0.72, mid = S.eye.map((v, i) => v + flat[i] * range * k * 0.52), t = (2 * r) / n;
      let m = this.maps[c];
      const stale = !m || Math.hypot(mid[0] - m.mid[0], mid[1] - m.mid[1], mid[2] - m.mid[2]) > m.r * 0.1 || Math.abs(m.r / r - 1) > 0.05 || (!high && this.turn % [1, 2, 10][c] === [0, 0, 5][c]);
      if (stale) m = this.maps[c] = { mid, r, x: Math.round(dot3(right, mid) / t) * t, y: Math.round(dot3(up, mid) / t) * t, z: dot3(sun, mid) };
      const lx = m.x - dot3(right, S.eye), ly = m.y - dot3(up, S.eye), lz = m.z - dot3(sun, S.eye);
      const vp = mul(ortho(lx - m.r, lx + m.r, ly - m.r, ly + m.r, -lz - 700 - m.r, -lz + m.r * 1.6), R);
      this.sm.set(vp, c * 16);
      if (!stale) return;
      const planes = frustum(vp);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, this.shadowTex, 0, c); gl.clear(gl.DEPTH_BUFFER_BIT);
      const use = (p) => { gl.useProgram(p.p); gl.uniformMatrix4fv(p.u.uVP, false, vp); gl.uniform3fv(p.u.uEye, S.eye); gl.uniform1f(p.u.uTime, S.time); };
      use(this.wallDepth); this.walls(S, planes, 0);
      use(this.solidDepth); this.solids(S, this.solidDepth, planes, c);
      if (!high) { gl.uniform1i(this.solidDepth.u.uCut, 1); this.leaves(S, this.solidDepth, planes, 400, [0, 0, 1][c], [1, 2, 2][c]); }
    });
    gl.colorMask(true, true, true, true); gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  /** S: eye, fwd, up, fov, near, far, time, altitude, lamps, beam, walls, statics, things, people, rel, leaves, waters, rider: from the eye to the rider, when nothing green may stand between. */
  frame(S) {
    const gl = this.gl; this.stats.draws = this.stats.tris = 0;
    this.names.flush();
    if (this.envDirty) this.drawEnv(S.time);
    const proj = perspective(S.fov, this.w / this.h, S.near, S.far), V = view([0, 0, 0], S.fwd, S.up || [0, 1, 0]);
    S.vp = mul(proj, V); if (!Number.isFinite(S.vp[0] + S.vp[15] + S.eye[0])) return; // NaN would defeat culling
    const planes = frustum(S.vp);
    this.lamps.fill(0); (S.lamps || []).forEach((l, i) => { if (i < 12) this.lamps.set([l[0] - S.eye[0], l[1] - S.eye[1], l[2] - S.eye[2], l[3]], i * 4); });
    this.shadows(S); this.stats.shadow = this.stats.tris;
    const moved = this.from ? S.eye.map((v, i) => v - this.from[i]) : [0, 0, 0], was = this.was; this.was = S.vp; this.jumped = !this.from || Math.hypot(...S.eye.map((v, i) => v - this.from[i])) > 8; this.from = S.eye; this.asked = []; if (this.jumped) this.scenes = (this.scenes || 0) + 1;

    const out = this.ms || this.scene;
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fb); gl.viewport(0, 0, this.w, this.h); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.clear(gl.DEPTH_BUFFER_BIT);
    this.common(this.wall, S); this.walls(S, planes, 700);
    this.common(this.solid, S); this.solids(S, this.solid, planes, -1);
    this.common(this.water, S); gl.uniform1i(this.water.u.uKind, 0); this.identity();
    gl.enable(gl.POLYGON_OFFSET_FILL); // the sea stays under the ground, however steep the view
    for (const w of S.waters) {
      gl.polygonOffset(w.pond ? 0 : 2, w.pond ? 0 : 12);
      if (w.follow) { gl.vertexAttrib4f(5, 1, 0, 0, S.eye[0]); gl.vertexAttrib4f(7, 0, 0, 1, S.eye[2]); } this.draw(w.mesh); this.identity(); }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    if (this.ms) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    this.common(this.leaf, S); gl.uniform3fv(this.leaf.u.uRider, S.rider || [0, 0, 0]); this.leaves(S, this.leaf, planes, this.q.trees * clamp(S.altitude / 200, 1, 4));
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    if (!this.jumped) this.ask(S);
    this.common(this.sky, S); this.skyUniforms(this.sky.u); gl.uniformMatrix4fv(this.sky.u.uInv, false, invert(S.vp)); gl.depthMask(false); this.tri();
    this.steamy(S); gl.depthMask(true);
    if (this.ms) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.ms.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.scene.fb);
      gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    }

    gl.disable(gl.DEPTH_TEST);
    if (this.q.ao) {
      this.full(this.ao, this.ao1); const a = this.ao.u; this.bind(UNIT.uDepth, this.scene.depthTex); gl.uniformMatrix4fv(a.uProjInv, false, invert(proj)); gl.uniform2f(a.uSize, this.ao1.w, this.ao1.h); gl.uniform1f(a.uScale, 0.5 / Math.tan(S.fov / 2)); gl.uniform1f(a.uReach, 420 * Math.max(1, S.altitude / 60)); this.tri();
      for (const [from, to, x, y] of [[this.ao1, this.ao2, 1, 0], [this.ao2, this.ao1, 0, 1]]) { this.full(this.blur, to); this.bind(UNIT.uTex, from.tex); gl.uniform2f(this.blur.u.uStep, x / from.w, y / from.h); this.tri(); }
    }
    this.full(this.down, this.lum); this.bind(UNIT.uTex, this.scene.tex); gl.uniform2f(this.down.u.uStep, 0.25 / 128, 0.25 / 72); gl.uniform1f(this.down.u.uCut, 0); this.tri(); this.bind(15, this.lum.tex); gl.generateMipmap(gl.TEXTURE_2D);
    let src = this.scene;
    this.mips.forEach((m, i) => { this.full(this.down, m); this.bind(UNIT.uTex, src.tex); gl.uniform2f(this.down.u.uStep, (i ? 1 : 0.5) / src.w, (i ? 1 : 0.5) / src.h); gl.uniform1f(this.down.u.uCut, i ? 0 : 0.9); this.tri(); src = m; });
    this.full(this.final, null); const f = this.final.u;
    this.bind(UNIT.uTex, this.scene.tex); this.bind(UNIT.uAO, this.ao1.tex); this.bind(UNIT.uDepth, this.lum.tex); this.bind(UNIT.uB0, this.mips[1].tex); this.bind(UNIT.uB1, this.mips[2].tex); this.bind(UNIT.uB2, this.mips[4].tex);
    gl.uniform1f(f.uExposure, this.light.exposure); gl.uniform1f(f.uShade, this.q.ao ? 1 : 0); gl.uniform1f(f.uTime, S.time); gl.uniform1f(f.uNight, this.light.night); gl.uniform2f(f.uSize, this.w, this.h);
    // From where a point is on the screen to where it was a frame ago, for the smear of speed.
    this.bind(UNIT.uFar, this.scene.depthTex); gl.uniform1f(f.uBlur, was && !this.jumped ? T.finish.motionBlur * clamp(1.5 - S.altitude / 40) : 0); gl.uniform1f(f.uNear, S.near);
    gl.uniformMatrix4fv(f.uBack, false, was ? mul(mul(was, translate(...moved)), invert(S.vp)) : S.vp); this.tri();
    for (const k of [8, 9, 10, 11, 12, 13, 14]) this.bind(k, null);
    gl.activeTexture(gl.TEXTURE15);
  }
}

/** Is a world box inside eye-relative planes and near enough? */
function seen(planes, b, e, reach) {
  const x0 = b[0] - e[0], y0 = b[1] - e[1], z0 = b[2] - e[2], x1 = b[3] - e[0], y1 = b[4] - e[1], z1 = b[5] - e[2];
  if (reach < 1e8) { const dx = Math.max(x0, 0, -x1), dz = Math.max(z0, 0, -z1); if (dx * dx + dz * dz > reach * reach) return false; }
  for (const p of planes) if (p[0] * (p[0] > 0 ? x1 : x0) + p[1] * (p[1] > 0 ? y1 : y0) + p[2] * (p[2] > 0 ? z1 : z0) + p[3] < 0) return false;
  return true;
}
