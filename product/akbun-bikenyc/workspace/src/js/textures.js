// Pictures made in code: noise, leaves, shop signs, billboards, street names, the bike's display.
import { texture } from './gl.js';
import { rng, TAU } from './math.js';

/** Tileable noise. r and a: soft clouds at two scales, g: distance to cell edges, b: grain. */
export function noiseTexture(gl) {
  const n = 512, out = new Uint8Array(n * n * 4), r = rng(9);
  const layer = (cells) => Float32Array.from({ length: cells * cells }, r);
  const field = (octaves) => {
    const sum = new Float32Array(n * n); let norm = 0;
    for (const [cells, amp] of octaves) {
      const g = layer(cells); norm += amp;
      for (let y = 0; y < n; y++) {
        const fy = (y / n) * cells, y0 = fy | 0, ty = fy - y0, sy = ty * ty * (3 - 2 * ty), y1 = (y0 + 1) % cells;
        for (let x = 0; x < n; x++) {
          const fx = (x / n) * cells, x0 = fx | 0, tx = fx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % cells;
          const a = g[y0 * cells + x0] * (1 - sx) + g[y0 * cells + x1] * sx, b = g[y1 * cells + x0] * (1 - sx) + g[y1 * cells + x1] * sx;
          sum[y * n + x] += (a * (1 - sy) + b * sy) * amp;
        }
      }
    }
    for (let i = 0; i < sum.length; i++) sum[i] = Math.max(0, Math.min(1, (sum[i] / norm - 0.5) * 1.75 + 0.5));
    return sum;
  };
  const a = field([[5, 1], [10, 0.5], [21, 0.28], [43, 0.16], [87, 0.09]]), b = field([[16, 1], [33, 0.7], [67, 0.5], [131, 0.35], [256, 0.2]]);
  const cells = 9, px = Float32Array.from({ length: cells * cells * 2 }, r);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, wx = (a[i] - 0.5) * 0.9, wy = (b[i] - 0.5) * 0.5, fx = (x / n) * cells + wx, fy = (y / n) * cells + wy, cx = Math.floor(fx), cy = Math.floor(fy);
    let d1 = 9, d2 = 9;
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const q = (((cy + j) % cells + cells) % cells) * cells + ((cx + k) % cells + cells) % cells;
      const d = Math.hypot(cx + k + px[q * 2] - fx, cy + j + px[q * 2 + 1] - fy);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    out[i * 4] = a[i] * 255; out[i * 4 + 1] = Math.min(1, (d2 - d1) * 2) * 255; out[i * 4 + 2] = r() * 255; out[i * 4 + 3] = b[i] * 255;
  }
  return texture(gl, n, n, { data: out, mip: true, wrap: gl.REPEAT, aniso: 8 });
}

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const upload = (gl, c, opts = {}) => {
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  const t = texture(gl, c.width, c.height, { data: c, mip: true, aniso: 8, ...opts });
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  return t;
};

function leafPath(g, s) {
  // Pointed lobes mirrored about the stem, like a plane tree or maple.
  const half = [[0.5, 0.42], [0.95, 0.86], [1.25, 0.5], [1.62, 1], [1.98, 0.52], [2.45, 1.08], [2.8, 0.62]];
  g.beginPath(); g.moveTo(0, s * 0.62);
  for (const [a, r] of half) g.lineTo(Math.sin(a) * s * r * 0.9, Math.cos(a) * s * r);
  g.lineTo(0, -s * 1.15);
  for (const [a, r] of [...half].reverse()) g.lineTo(-Math.sin(a) * s * r * 0.9, Math.cos(a) * s * r);
  g.closePath();
}
export function leafTexture(gl) {
  const n = 512, c = canvas(n, n), g = c.getContext('2d'), r = rng(31);
  g.strokeStyle = '#6b5a4a'; g.lineWidth = 5; g.lineCap = 'round';
  g.beginPath(); g.moveTo(n * 0.5, n * 0.98); g.quadraticCurveTo(n * 0.44, n * 0.6, n * 0.54, n * 0.16);
  g.moveTo(n * 0.48, n * 0.66); g.lineTo(n * 0.2, n * 0.42); g.moveTo(n * 0.49, n * 0.52); g.lineTo(n * 0.8, n * 0.34); g.stroke();
  for (let i = 0; i < 92; i++) {
    const a = r() * TAU, d = Math.sqrt(r()) * n * 0.41, s = r.range(17, 32), v = r.range(150, 255) | 0;
    g.save(); g.translate(n / 2 + Math.cos(a) * d, n * 0.47 + Math.sin(a) * d * 0.95); g.rotate(r() * TAU); g.scale(1, r.range(0.55, 1));
    g.fillStyle = `rgb(${v},${v - r.int(22)},${v - r.int(40)})`;
    leafPath(g, s); g.fill();
    g.strokeStyle = `rgba(70,40,10,.35)`; g.lineWidth = 1.6; g.beginPath(); g.moveTo(0, s * 0.6); g.lineTo(0, -s * 0.7); g.moveTo(0, 0); g.lineTo(s * 0.5, -s * 0.3); g.moveTo(0, 0); g.lineTo(-s * 0.5, -s * 0.3); g.stroke();
    g.restore();
  }
  return upload(gl, c);
}

// ---------------------------------------------------------------- lettering

const SHOPS = [
  ['Lucky Star Deli', '#f5d13b', '#1b3a24'], ['Corner Bagels', '#fff3dc', '#8c2f1b'], ['Hudson Hardware', '#e9e4d6', '#20344a'], ['Nonna Pia', '#1d3b2a', '#f3e6c8'],
  ['Slice & Co. Pizza', '#c8281e', '#fff7e6'], ['Moonlight Laundry', '#dfeaf2', '#20507a'], ['Paper Crane Books', '#23262b', '#ead9b0'], ['Blue Awning Cafe', '#27507d', '#ffffff'],
  ['Village Shoe Repair', '#3a2a20', '#f0c96a'], ['Gold Fish Dumplings', '#a81f1a', '#ffd86b'], ['Second Act Vintage', '#e7b8a8', '#4b1f28'], ['Tall Order Tailors', '#1c1c1e', '#d9d9d9'],
  ['Night Owl Pharmacy', '#0f6b45', '#ffffff'], ['Uptown Records', '#111111', '#ff7a2e'], ['Sunny Side Eggs', '#ffe169', '#7a3b0a'], ['Quarter Note Piano', '#f1ede2', '#111111'],
  ['Bread Alone Bakery', '#efe0c2', '#6b3c16'], ['Fire Escape Flowers', '#2f5a3b', '#ffe0ea'], ['Little Dipper Bar', '#15203b', '#ffd98a'], ['Mister Pickle', '#5a7d2a', '#fffbe0'],
  ['Orchard Fabrics', '#7a2f58', '#ffe9f4'], ['Seven Lamps', '#26211d', '#ffcf70'], ['Harbor Fish', '#dbe9ec', '#1c4a5a'], ['Ten Minute Keys', '#f2b01e', '#1d1d1d'],
  ['Good Morning Grocery', '#17713d', '#fff6d8'], ['Brass Kettle Tea', '#3f4b3a', '#e7cf8d'], ['Rosebud Nails', '#f6d5dd', '#a02a55'], ['Stoop Coffee', '#1f1f1f', '#ffffff'],
  ['Atlas Luggage', '#5b2c1d', '#f5e3c5'], ['Big Dog Hot Dogs', '#d9371f', '#ffe45c'], ['Empire Umbrellas', '#2a2f4a', '#e9e9f2'], ['Noodle Street', '#ffefd0', '#b8261b'],
];
export function signTexture(gl) {
  const c = canvas(1024, 1024), g = c.getContext('2d'), fonts = ['700 38px Georgia, serif', '800 38px "Helvetica Neue", Arial, sans-serif', 'italic 700 40px Georgia, serif', '900 36px "Arial Black", Arial, sans-serif'];
  g.textAlign = 'center'; g.textBaseline = 'middle';
  SHOPS.forEach(([name, back, ink], i) => {
    const x = (i % 2) * 512, y = (i >> 1) * 64;
    g.fillStyle = back; g.fillRect(x, y, 512, 64); g.fillStyle = ink; g.font = fonts[i % 4]; g.fillText(name, x + 256, y + 34, 470);
    g.globalAlpha = 0.35; g.fillRect(x + 6, y + 5, 500, 2); g.fillRect(x + 6, y + 57, 500, 2); g.globalAlpha = 1;
  });
  return upload(gl, c);
}
export const SHOP_SIGNS = SHOPS.length;
export const signUV = (i) => { const u = (i % 2) / 2, v = 1 - ((i >> 1) + 1) / 16; return [u + 0.002, v + 0.002, u + 0.498, v + 0.0605]; };

export function adTexture(gl) {
  const c = canvas(2048, 1024), g = c.getContext('2d'), r = rng(5);
  const cell = (i, draw) => { g.save(); g.beginPath(); g.rect((i % 4) * 512, (i >> 2) * 512, 512, 512); g.clip(); g.translate((i % 4) * 512, (i >> 2) * 512); draw(); g.restore(); };
  const fill = (...stops) => { const k = g.createLinearGradient(0, 0, 0, 512); stops.forEach((s, i) => { k.addColorStop(i / (stops.length - 1), s); }); g.fillStyle = k; g.fillRect(0, 0, 512, 512); };
  const text = (s, y, size, color, font = '900') => { g.fillStyle = color; g.font = `${font} ${size}px "Helvetica Neue", Arial, sans-serif`; g.textAlign = 'center'; g.fillText(s, 256, y, 480); };
  cell(0, () => { fill('#ff4fa0', '#ff86c0'); for (let i = 0; i < 70; i++) { g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.arc((i % 10) * 56 + (i / 10 & 1) * 28, (i / 10 | 0) * 76, 11, 0, TAU); g.fill(); } text('SPRINKLE', 170, 92, '#fff'); text('a donut for every block', 220, 34, '#fff', '600'); g.lineWidth = 62; g.strokeStyle = '#b5692a'; g.beginPath(); g.arc(256, 368, 78, 0, TAU); g.stroke(); g.lineWidth = 46; g.strokeStyle = '#ffd1e6'; g.beginPath(); g.arc(256, 362, 78, 0, TAU); g.stroke(); for (let i = 0; i < 60; i++) { const a = r() * TAU, d = r.range(58, 98); g.fillStyle = r.pick(['#ff3b3b', '#3bc3ff', '#ffe03b', '#4bd66b']); g.fillRect(256 + Math.cos(a) * d, 362 + Math.sin(a) * d, 9, 4); } });
  cell(1, () => { fill('#0b1f6b', '#2f6bff', '#8fd0ff'); text('FLY', 190, 170, '#fff'); text('SOMEWHERE WARM', 250, 48, '#ffe27a'); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(60, 420); g.lineTo(430, 330); g.lineTo(450, 345); g.lineTo(300, 400); g.lineTo(340, 470); g.lineTo(310, 470); g.lineTo(230, 415); g.lineTo(90, 440); g.fill(); });
  cell(2, () => { fill('#050505', '#2a0a0a'); g.fillStyle = '#ff2a1c'; g.beginPath(); g.arc(256, 210, 130, 0, TAU); g.fill(); text('MIDNIGHT', 225, 88, '#fff'); text('ON 45TH', 300, 60, '#ffd34d'); text('THE MUSICAL', 420, 44, '#fff', '700'); });
  cell(3, () => { fill('#ffd400', '#ffb000'); text('TAXI!', 230, 170, '#111'); for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#111' : '#fff'; g.fillRect(i * 32, 300, 32, 32); g.fillStyle = i % 2 ? '#fff' : '#111'; g.fillRect(i * 32, 332, 32, 32); } text('or ride a bike', 440, 52, '#111', '700'); });
  cell(4, () => { fill('#063', '#0a8f5a'); text('fizz', 240, 200, '#eafff2', 'italic 900'); text('cold since forever', 310, 42, '#c8ffdf', '600'); for (let i = 0; i < 50; i++) { g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 3; g.beginPath(); g.arc(r() * 512, 330 + r() * 180, r.range(4, 18), 0, TAU); g.stroke(); } });
  cell(5, () => { fill('#ff7a18', '#ff2d78', '#5b2bff'); for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(255,255,255,${0.08 + i * 0.03})`; g.fillRect(0, i * 62, 512, 26); } text('LOUD', 260, 180, '#fff'); text('new album out now', 340, 42, '#fff', '700'); });
  cell(6, () => { fill('#f3f0e8', '#e6ddc9'); text('WATCH', 150, 96, '#1d1d1d', '300'); g.lineWidth = 16; g.strokeStyle = '#b48a3c'; g.beginPath(); g.arc(256, 320, 118, 0, TAU); g.stroke(); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 9; g.strokeStyle = '#1d1d1d'; g.beginPath(); g.moveTo(256, 320); g.lineTo(256, 236); g.moveTo(256, 320); g.lineTo(314, 352); g.stroke(); });
  cell(7, () => { fill('#87c9ff', '#e6f6ff'); g.fillStyle = '#fff'; for (const [x, y, s] of [[120, 130, 60], [190, 110, 76], [260, 135, 60], [360, 250, 50], [420, 240, 62]]) { g.beginPath(); g.arc(x, y, s, 0, TAU); g.fill(); } text('LOOK UP', 400, 110, '#0b57a8'); text('it is nice out', 455, 40, '#0b57a8', '600'); });
  return upload(gl, c);
}
export const adUV = (i) => { const u = (i % 4) / 4, v = 1 - ((i >> 2) + 1) / 2; return [u + 0.001, v + 0.002, u + 0.249, v + 0.498]; };

const PLATES = 204; // four across, 51 down
/** Street name plates, drawn the first time a street is seen. */
export class NamePlates {
  constructor(gl) {
    this.gl = gl; this.c = canvas(1024, 2048); this.g = this.c.getContext('2d'); this.map = new Map(); this.dirty = false;
    this.g.fillStyle = '#0c5a37'; this.g.fillRect(0, 0, 1024, 2048);
    this.tex = upload(gl, this.c);
  }
  uv(name) {
    let i = this.map.get(name);
    if (i === undefined) {
      i = this.map.size;
      if (i >= PLATES) { const [old, slot] = this.map.entries().next().value; this.map.delete(old); i = slot; } // the city has more names: take the plate unused for longest
      const x = (i % 4) * 256, y = Math.floor(i / 4) * 40, g = this.g;
      g.fillStyle = '#0c5a37'; g.fillRect(x, y, 256, 40); g.strokeStyle = '#e9f2ec'; g.lineWidth = 2; g.strokeRect(x + 3, y + 3, 250, 34);
      g.fillStyle = '#fff'; g.font = '700 25px "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, x + 128, y + 21, 238);
      this.dirty = true;
    } else this.map.delete(name);
    this.map.set(name, i); // the map runs from the longest unused to the latest
    const u = (i % 4) / 4, v = 1 - ((Math.floor(i / 4) + 1) * 40) / 2048;
    return [u + 0.001, v + 0.0005, u + 0.249, v + 0.019];
  }
  flush() {
    if (!this.dirty) return;
    this.dirty = false;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.c);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
}

/** The little display between the grips. */
export class Gauge {
  constructor(gl) { this.gl = gl; this.c = canvas(256, 160); this.g = this.c.getContext('2d'); this.last = null; this.draw(0, 1); this.tex = upload(gl, this.c); }
  draw(mph, effort) {
    const g = this.g;
    const k = g.createLinearGradient(0, 0, 256, 160); k.addColorStop(0, '#16202c'); k.addColorStop(1, '#0a0e14');
    g.fillStyle = k; g.fillRect(0, 0, 256, 160);
    g.fillStyle = '#fff'; g.font = '700 108px "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'alphabetic'; g.fillText(String(mph), 152, 112);
    g.font = '700 30px "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'left'; g.fillText('mph', 166, 112);
    g.strokeStyle = '#fff'; g.lineWidth = 4; g.strokeRect(176, 22, 50, 24); g.fillRect(228, 29, 5, 10); g.fillRect(181, 27, 34, 14);
    for (let i = 0; i < 14; i++) { g.fillStyle = i < effort * 14 ? '#cfe8ff' : '#3b4652'; g.fillRect(24 + i * 15, 134, 11, 8); }
  }
  set(mph, effort) {
    const key = `${mph}/${Math.round(effort * 14)}`;
    if (key === this.last) return;
    this.last = key; this.draw(mph, effort);
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.c);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.generateMipmap(gl.TEXTURE_2D);
  }
}
