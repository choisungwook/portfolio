// Where windows sit on a wall. The shader draws them and the street detail adds
// sills and lintels to them, so both read this one table.
// Per style: floor height, bay width, window half width, sill, head, recess, ground floor height.
import T from '../design/tokens.json' with { type: 'json' };
export const FACADE = Object.values(T.walls).map((w) => [w.floor, w.bay, w.halfWindow, w.sill, w.head, w.recess, w.groundFloor]);
export const SHOP_HEIGHT = 4.4;
const TOP = 1.05; // cornice or parapet with no windows

/** Rows and bays of one wall: { base, rows, fh, bays, bw, half, sill, head, recess }. */
export function layout(style, shop, y0, y1, len) {
  const [fh, bw, half, sill, head, recess, ground] = FACADE[style];
  const base = y0 > 0.5 ? 0.2 : shop ? SHOP_HEIGHT : ground, room = y1 - y0 - base - TOP;
  const rows = Math.max(0, Math.round(room / fh)), bays = Math.max(1, Math.round(len / bw));
  return { base: y0 + base, rows, fh: rows ? room / rows : fh, bays, bw: len / bays, half: Math.min(half, (len / bays) * 0.42), sill, head, recess };
}

export const FACADE_GLSL = `
const float FA[63] = float[63](${FACADE.flat().map((n) => n.toFixed(3)).join(',')});
const float SHOP_H = ${SHOP_HEIGHT.toFixed(2)}, TOP_H = ${TOP.toFixed(2)};
`;
