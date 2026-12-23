// Puts the whole city on the graphics card and decides which trees to draw where.
import { Builder, M } from './mesh.js';
import { uploadMesh, Instances } from './gl.js';
import { triangulate } from './geo.js';
import { tree } from './models.js';
import { buildWalls, uploadWalls, buildGround, buildPaint, buildLandmarks, parkWaters, KERB } from './world.js';

const CELL = 320, KINDS = 3;

export class Scene {
  constructor(gl, city) {
    this.gl = gl; this.city = city;
    this.walls = []; for (const part of buildWalls(city)) this.walls.push(uploadWalls(gl, part));
    this.statics = []; this.waters = [];
    const ground = buildGround(city), add = (cells, opts) => { for (const { b, box } of cells.list()) this.statics.push({ mesh: uploadMesh(gl, b), box, ...opts }); };
    this.statics.push({ mesh: uploadMesh(gl, ground.plane), box: [-1e5, -5, -1e5, 1e5, 1, 1e5], flat: 2 });
    add(ground.cells, { flat: 1 }); add(buildPaint(city), { flat: 0.01, reach: 1600 }); add(buildLandmarks(city), {});
    const sea = new Builder(8), R = 24000; sea.color('203038', M.MATTE).quad([-R, -2.2, -R], [R, -2.2, -R], [R, -2.2, R], [-R, -2.2, R], undefined, [0, 1, 0]);
    this.waters.push({ mesh: uploadMesh(gl, sea), follow: true });
    const ponds = new Builder(400); ponds.color('203038', M.MATTE); for (const p of parkWaters()) ponds.cap(p, triangulate(p), KERB + 0.09);
    this.waters.push({ mesh: uploadMesh(gl, ponds), pond: true });
    this.plant();
  }
  plant() {
    const gl = this.gl, T = this.city.trees, cells = new Map();
    this.models = [0, 1, 2].map((lod) => Array.from({ length: KINDS }, (_, i) => tree(i + 1, lod)));
    for (let i = 0; i < T.length / 6; i++) { const k = `${Math.floor(T[i * 6] / CELL)},${Math.floor(T[i * 6 + 1] / CELL)}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); }
    this.treeCells = []; let n = 0;
    for (const list of cells.values()) {
      const mesh = uploadMesh(gl, this.models[2][n++ % KINDS], true), I = new Instances(mesh, list.length), box = [1e9, 0, 1e9, -1e9, 20, -1e9];
      for (const i of list) { this.put(I, i); const x = T[i * 6], z = T[i * 6 + 1]; box[0] = Math.min(box[0], x - 6); box[2] = Math.min(box[2], z - 6); box[3] = Math.max(box[3], x + 6); box[5] = Math.max(box[5], z + 6); }
      I.upload(gl); I.data = null; this.treeCells.push({ mesh, box, list, lod: 2 });
    }
    this.close = this.models.map((set) => set.map((b) => new Instances(uploadMesh(gl, b, true), 256)));
    this.at = null;
  }
  put(I, i) { const T = this.city.trees, o = i * 6, s = T[o + 2] / 10; I.place(T[o], T[o + 5] ? KERB + 0.04 : KERB - 0.02, T[o + 1], T[o + 3], s, s, 1, 1, 1, T[o + 4]); }
  /** Trees near the eye get branches; the rest come from their cell. */
  trees(eye) {
    const T = this.city.trees, near = 180;
    if (!this.at || Math.hypot(eye[0] - this.at[0], eye[2] - this.at[1]) > 6 || Math.abs(eye[1] - this.at[2]) > 12) {
      this.at = [eye[0], eye[2], eye[1]]; this.far = [];
      for (const l of this.close) for (const I of l) I.clear();
      for (const c of this.treeCells) {
        const b = c.box, d = Math.hypot(Math.max(b[0] - eye[0], 0, eye[0] - b[3]), Math.max(b[2] - eye[2], 0, eye[2] - b[5]), Math.max(0, eye[1] - 20));
        if (d > near) { this.far.push(c); continue; }
        for (const i of c.list) { const q = Math.hypot(T[i * 6] - eye[0], T[i * 6 + 1] - eye[2], Math.max(0, eye[1] - 8)), lod = q < 30 ? 0 : q < 110 ? 1 : 2; this.put(this.close[lod][i % KINDS], i); }
      }
      this.leaves = [...this.far];
      this.close.forEach((l, lod) => { for (const I of l) { I.upload(this.gl); this.leaves.push({ mesh: I.mesh, lod }); } });
    }
    return this.leaves;
  }
}
