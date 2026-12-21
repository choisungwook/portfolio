// Board geometry and preview timing. No DOM, so node can test it (board.test.js).
'use strict';

const boardLib = (() => {
  // Same sizes as .card and .frame in style.css and place() in store.rs.
  const CARD = { w: 320, h: 330, frame: 180 };
  const GRID = 20;
  const snap = (v) => Math.round(v / GRID) * GRID;

  // The line from one scene to the next: out of the right side of a frame, into
  // the left side of the next. When the next one is not to the right, the line
  // walks around the cards instead of crossing them.
  function connector(a, b) {
    const y1 = a.y + CARD.frame / 2, y2 = b.y + CARD.frame / 2;
    const x1 = a.x + CARD.w, x2 = b.x;
    if (x2 > x1) {
      const c = Math.max(30, (x2 - x1) / 2);
      return { d: `M${x1} ${y1}C${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`, mid: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 } };
    }
    const out = x1 + 40, back = x2 - 40, r = 16;
    // Between the rows when b is below or above, over the top when they are level.
    const lane = b.y > a.y + CARD.h ? b.y - 60 : a.y > b.y + CARD.h ? a.y - 60 : Math.min(a.y, b.y) - 60;
    const s1 = Math.sign(lane - y1), s2 = Math.sign(y2 - lane);
    return {
      d: `M${x1} ${y1}H${out - r}Q${out} ${y1} ${out} ${y1 + s1 * r}V${lane - s1 * r}Q${out} ${lane} ${out - r} ${lane}`
        + `H${back + r}Q${back} ${lane} ${back} ${lane + s2 * r}V${y2 - s2 * r}Q${back} ${y2} ${back + r} ${y2}H${x2}`,
      mid: { x: (out + back) / 2, y: lane },
    };
  }

  // The gap a dragged card would drop into: the closest line midpoint near the frame centre.
  function gapAt(card, gaps, reach = 110) {
    const c = { x: card.x + CARD.w / 2, y: card.y + CARD.frame / 2 };
    let best = null, d = reach;
    for (const g of gaps) {
      const e = Math.hypot(g.mid.x - c.x, g.mid.y - c.y);
      if (e < d) { d = e; best = g; }
    }
    return best;
  }

  function bounds(boxes) {
    const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
    return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
  }

  // What the preview shows t seconds into a scene, keyframes applied.
  function frameAt(scene, t) {
    const frames = (scene.keyframes || []).filter((k) => k.at <= t);
    const now = frames.at(-1);
    const image = frames.filter((k) => k.media_id).at(-1)?.media_id ?? scene.media_id ?? null;
    if (!now) return { media_id: image, zoom: 1, x: 0.5, y: 0.5, caption: '' };
    const next = scene.keyframes[frames.length];
    let p = next && now.easing !== 'hold' ? (t - now.at) / (next.at - now.at) : 0;
    if (now.easing === 'ease-in-out') p = p * p * (3 - 2 * p);
    const mix = (k) => now[k] + (next ? next[k] - now[k] : 0) * p;
    return { media_id: image, zoom: mix('zoom'), x: mix('x'), y: mix('y'), caption: now.caption };
  }

  // The scene playing at t seconds from the start, and the time inside it.
  function sceneAt(scenes, t) {
    const s = scenes.findLast((x) => x.start <= t && x.dur > 0) || scenes[0];
    return { scene: s, local: Math.max(0, Math.min(t - s.start, s.dur)) };
  }

  return { CARD, snap, connector, gapAt, bounds, frameAt, sceneAt };
})();

if (typeof module !== 'undefined') module.exports = boardLib;
