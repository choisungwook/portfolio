// figure.js - akbun 설명 그림의 공용 문법.
// 샷 HTML은 이 파일의 부품만 쓴다. 색, 글자 크기, 선 굵기, 빛을 샷에서 따로 정하지 않는다.
// 샷은 FIG.shot(LEN, t => { ... })로 그리기 함수를 등록한다. 그림은 시각 t만으로 결정된다. 같은 t면 같은 그림이다.
//   ?f=N        한 프레임 모드: t = N/30에서 한 번 그리고 멈춘다 (render.sh, check.sh)
//   (없음)      실시간 모드: requestAnimationFrame마다 다시 그리고, LEN에 닿으면 마지막 프레임에 멈춘다
//   ?paused     실시간 모드지만 t=0에서 기다린다. FIG.play(t), FIG.pause(), FIG.seek(t)로 움직인다 (akbun-edithtmlvideo)
const FIG = (() => {
  const W = 1920, H = 1080, FPS = 30, NS = 'http://www.w3.org/2000/svg';
  const q = new URLSearchParams(location.search);
  const frameMode = q.has('f');
  let t = +(q.get('f') || 0) / FPS;

  // 색 (akbun-presentation 다크 토큰). 금색 채움은 한 장면의 주인공 하나, 빨강은 문제·공격에만.
  const C = {
    BG: '#252525', BODY: '#EBEBEB', SUB: '#9A9A9A', DIM: '#8A8A8A',
    GOLD: '#FFC000', RED: '#FF0000', GRAY: '#6B6B6B',
    INK: '#0B0B0B', IDLE: '#1C1C1C', INNER: '#141414', EDGE: '#3C3C3C',
  };
  // 글자 크기 (px). 이 다섯 단계만 쓴다.
  const S = { host: 34, port: 34, label: 28, sub: 24, note: 22, boundary: 26, warn: 30 };

  document.body.style.cssText = `margin:0;background:${C.BG};overflow:hidden`;
  document.body.innerHTML = `
<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="${NS}" style="display:block;font-family:Pretendard,sans-serif">
<defs>
  <filter id="rim" x="-20%" y="-20%" width="140%" height="140%">
    <feMorphology in="SourceAlpha" operator="dilate" radius="2" result="d"/>
    <feGaussianBlur in="d" stdDeviation="8" result="b"/>
    <feFlood flood-color="#FFFFFF" flood-opacity="0.45"/>
    <feComposite in2="b" operator="in" result="g"/>
    <feMerge><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>
  <filter id="glow" x="-100%" y="-100%" width="300%" height="300%">
    <feGaussianBlur in="SourceGraphic" stdDeviation="10" result="b"/>
    <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>
  <marker id="ah-white" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#FFFFFF"/></marker>
  <marker id="ah-gold" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${C.GOLD}"/></marker>
  <marker id="ah-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${C.RED}"/></marker>
</defs>
<g id="cam"></g>
</svg>`;
  const cam = document.getElementById('cam');
  let cur = cam;  // 지금 그리는 층. layer()로 바꾼다

  // 시간
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const ease = x => { x = clamp(x); return x < .5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2; };
  const seg = (a, b) => ease((t - a) / (b - a));          // a~b초 사이 0→1
  const lerp = (a, b, k) => a + (b - a) * k;
  const pulse = (at, w = 0.35) => Math.max(0, 1 - Math.abs(t - at) / w);  // at초에 잠깐 1

  // SVG
  const el = (tag, a, p = cur) => { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); p.appendChild(e); return e; };
  const txt = (x, y, s, a = {}, p = cur) => {
    const e = el('text', { x, y, 'text-anchor': 'middle', 'font-size': S.label, 'font-weight': 500, fill: C.BODY, ...a }, p); e.textContent = s;
    if (api.trace) e.setAttribute('data-line', callerLine());
    return e;
  };
  // 이 글자를 부른 샷 HTML의 줄 번호. 편집기가 같은 글자가 여러 번 나올 때 어느 것인지 가린다
  const callerLine = () => {
    for (const f of new Error().stack.split('\n').slice(1)) {
      const m = f.match(/(?:\(|@|at )(.+?):(\d+):\d+\)?$/);
      if (m && !/figure\.js/.test(m[1]) && m[1].split('?')[0].endsWith(location.pathname)) return m[2];
    }
    return '';
  };
  const group = (a = {}) => el('g', a);
  // 층: 이후 부품을 한 묶음으로 그린다. 묶음째 흐리게(opacity) 하거나 옮길(transform) 때 쓴다. layer()로 끝낸다.
  const layer = (a) => { cur = a ? el('g', a, cam) : cam; return cur; };

  // 카메라: 화면 가운데에 (cx, cy)가 오고 sc배로 보인다. 한 샷에 움직임 2~3번.
  const camera = (sc, cx, cy) => cam.setAttribute('transform', `translate(${W / 2} ${H / 2}) scale(${sc}) translate(${-cx} ${-cy})`);

  // 경계: 점선 영역과 왼쪽 위 회색 이름 (예: localhost · 내 PC, VPC, Node)
  const boundary = (x, y, w, h, label) => {
    el('rect', { x, y, width: w, height: h, rx: 18, fill: 'none', stroke: C.GRAY, 'stroke-width': 2, 'stroke-dasharray': '12 10' });
    if (label) txt(x + 30, y - 14, label, { 'text-anchor': 'start', fill: C.GRAY, 'font-size': S.boundary });
  };

  // 블록: 프로세스, 서비스, 컴포넌트 하나. state = idle | on | bad
  const block = (cx, cy, name, { w = 300, h = 84, state = 'idle' } = {}) => {
    const lit = state !== 'idle';
    const g = group(lit ? { filter: 'url(#rim)' } : {});
    el('rect', { x: cx - w / 2, y: cy - h / 2, width: w, height: h, rx: 14, fill: lit ? C.INK : C.IDLE,
      stroke: state === 'bad' ? C.RED : lit ? 'none' : C.EDGE, 'stroke-width': 2 }, g);
    txt(cx, cy + 10, name, { fill: lit ? C.BODY : C.DIM, 'font-weight': lit ? 700 : 500 });
    return { x: cx, y: cy, l: cx - w / 2, r: cx + w / 2, t: cy - h / 2, b: cy + h / 2 };
  };

  // 호스트: 안에 부품을 담는 큰 블록 (예: Chrome). 이름 옆 작은 회색 글씨로 설정값을 붙인다.
  const host = (x, y, w, h, name, detail, { dk = 1 } = {}) => {  // dk: 설정값 글씨 세기 0~1
    const g = group({ filter: 'url(#rim)' });
    el('rect', { x, y, width: w, height: h, rx: 22, fill: C.INK }, g);
    const n = txt(x + 40, y + 52, name, { 'text-anchor': 'start', 'font-size': S.host, 'font-weight': 700 });
    if (detail && dk > 0) txt(x + 40 + n.getComputedTextLength() + 20, y + 51, detail, { 'text-anchor': 'start', 'font-size': S.note, fill: C.SUB, opacity: dk });
    return { l: x, r: x + w, t: y, b: y + h };
  };

  // 호스트 안의 부품. hl = null | 'gold' | 'red' (테두리 강조, 0~1 세기)
  const part = (x, y, w, h, name, sub, { hl = null, k = 1 } = {}) => {
    el('rect', { x, y, width: w, height: h, rx: 12, fill: C.INNER,
      stroke: hl && k > 0 ? (hl === 'red' ? C.RED : C.GOLD) : C.EDGE, 'stroke-width': 2 + (hl === 'gold' ? 2 * k : 0) });
    txt(x + w / 2, y + (sub ? 68 : 48), name, { 'font-weight': 700 });
    if (sub) txt(x + w / 2, y + 106, sub, { fill: C.SUB, 'font-size': S.sub });
    return { x: x + w / 2, l: x, r: x + w, t: y, b: y + h, cy: y + h / 2 };
  };

  // 생명선: 시퀀스 다이어그램의 참여자. 위에 블록, 아래로 점선
  const lifeline = (x, y0, y1, name, { state = 'idle', w = 260 } = {}) => {
    el('line', { x1: x, y1: y0 + 42, x2: x, y2: y1, stroke: C.GRAY, 'stroke-width': 2, 'stroke-dasharray': '8 10' });
    return block(x, y0, name, { w, state });
  };

  // 접점: 포트, 소켓, API 엔드포인트. 금색으로 빛나는 점 + 이름 + 아래 프로토콜
  // off=true면 닫힌 접점(회색 고리, 빛 없음). side = right(기본, 벽 안쪽) | left
  const port = (x, y, name, proto, { off = false, side = 'right' } = {}) => {
    if (off) el('circle', { cx: x, cy: y, r: 22, fill: C.BG, stroke: C.GRAY, 'stroke-width': 3 });
    else el('circle', { cx: x, cy: y, r: 26, fill: C.GOLD, filter: 'url(#glow)' });
    // 접점은 보통 상자 벽 위에 있다. 이름이 벽을 넘거나 몰려드는 선에 걸리지 않게 벽 안쪽(오른쪽)에 붙인다
    const dx = side === 'right' ? 36 : -36, anchor = side === 'right' ? 'start' : 'end';
    if (name) txt(x + dx, y - 34, name, { 'text-anchor': anchor, fill: off ? C.GRAY : C.GOLD, 'font-size': S.port, 'font-weight': 700 });
    if (proto) txt(x + dx, y + 56, proto, { 'text-anchor': anchor, fill: C.SUB, 'font-size': S.sub });
    return { x, y };
  };

  // 연결선: (x1,y1)→(x2,y2) 수평 S자 곡선. color = white | gold | red, k = 밝기 0~1
  const COLOR = { white: '#FFFFFF', gold: C.GOLD, red: C.RED };
  const wire = (x1, y1, x2, y2, { color = 'white', k = 0, w, dash = false, v = false, arrow = null } = {}) => {
    const dx = x2 - x1, dy = y2 - y1;
    const P = v ? [[x1, y1], [x1, y1 + .45 * dy], [x2, y1 + .62 * dy], [x2, y2]] : [[x1, y1], [x1 + .45 * dx, y1], [x1 + .62 * dx, y2], [x2, y2]];
    const op = color === 'white' ? 0.08 + 0.37 * k : 0.15 + 0.75 * k;
    el('path', { d: `M ${x1} ${y1} C ${P[1]} ${P[2]} ${P[3]}`, stroke: COLOR[color], 'stroke-width': w || (color === 'white' ? 3 : 4),
      fill: 'none', opacity: op, 'stroke-linecap': 'round', ...(dash ? { 'stroke-dasharray': '4 14' } : {}),
      ...(arrow === 'end' || arrow === 'both' ? { 'marker-end': `url(#ah-${color})` } : {}),
      ...(arrow === 'start' || arrow === 'both' ? { 'marker-start': `url(#ah-${color})` } : {}) });
    const at = u => { u = clamp(u); const m = 1 - u; return [0, 1].map(i => m ** 3 * P[0][i] + 3 * m * m * u * P[1][i] + 3 * m * u * u * P[2][i] + u ** 3 * P[3][i]); };
    return { P, at, len: Math.hypot(dx, dy) };
  };

  // 메시지 알갱이: 여러 연결선을 이어 a~b초에 지나간다. back=true면 거꾸로.
  const packet = (wires, a, b, color = 'gold', { r = 12, back = false, label } = {}) => {
    if (t <= a || t >= b) return;
    let u = (t - a) / (b - a); if (back) u = 1 - u;
    const total = wires.reduce((s, w) => s + w.len, 0);
    let d = u * total;
    for (const w of wires) { if (d <= w.len) { const [x, y] = w.at(d / w.len); dot(x, y, color, r); if (label && u > 0.08 && u < 0.7) code(x, y - r - 14, label, { fill: COLOR[color] || color, 'data-moving': 1 }); return; } d -= w.len; }
  };
  const dot = (x, y, color = 'gold', r = 12) => el('circle', { cx: x, cy: y, r, fill: COLOR[color] || color, filter: 'url(#glow)' });

  // 데이터 토큰: 쿠키, 키, 레코드 같은 "가진 것". 금색 원
  const token = (x, y, r = 22) => dot(x, y, 'gold', r);

  // 경고·핵심 한 줄. at초에 0.5초 동안 나타난다.
  const note = (x, y, s, at, { color = C.RED, size = S.warn } = {}) => {
    const k = seg(at, at + 0.5); if (k <= 0) return;
    txt(x, y, s, { fill: color, 'font-size': size, 'font-weight': 700, opacity: k });
  };

  // 코드 한 조각(옵션, JSON 키, 경로). 고정폭 작은 글씨
  const code = (x, y, s, a = {}) => txt(x, y, s, { 'font-family': 'Menlo, monospace', 'font-size': S.note, fill: C.SUB, ...a });

  // 배너: 금색 띠 위 검은 글자. 화면에 계속 떠 있는 상태 표시(예: 디버깅 중). 한 장면에 하나
  const banner = (x, y, w, s, k = 1) => {
    if (k <= 0) return;
    const g = group({ opacity: k });
    el('rect', { x, y, width: w, height: 40, rx: 6, fill: C.GOLD, filter: 'url(#glow)' }, g);
    txt(x + w / 2, y + 28, s, { fill: C.INK, 'font-size': S.sub, 'font-weight': 700 }, g);
  };

  // 겹침 검사 (?check=1): 글자끼리 겹침, 글자가 도형 테두리·선·점에 걸침을 찾는다.
  // 글자가 상자 안에 통째로 들어 있는 것은 정상이다. 움직이는 알갱이 이름표(data-moving)는 지나가며 테두리를 넘는 게 정상이라 글자끼리만 본다.
  const overlaps = () => {
    const vis = e => { let o = 1; for (let n = e; n && n.getAttribute; n = n.parentNode) { const a = n.getAttribute('opacity'); if (a !== null) o *= +a; } return o > 0.05; };
    const box = e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top + 4, r: r.right, b: r.bottom - 4 }; };
    const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
    const inside = (a, b) => a.l >= b.l && a.r <= b.r && a.t >= b.t && a.b <= b.b;
    const onScreen = a => a.r > 0 && a.l < W && a.b > 0 && a.t < H;
    const svg = document.querySelector('svg');
    const texts = [...svg.querySelectorAll('text')].filter(e => vis(e) && e.textContent.trim()).map(e => ({ e, s: e.textContent.trim(), b: box(e) })).filter(x => onScreen(x.b));
    const out = [];
    texts.forEach((a, i) => { texts.slice(i + 1).forEach(b => { if (hit(a.b, b.b)) out.push(`글자↔글자 "${a.s}" ↔ "${b.s}"`); }); });
    for (const sh of svg.querySelectorAll('rect, circle, path, line')) {
      if (!vis(sh) || sh.closest('defs')) continue;
      const r = sh.getBoundingClientRect(), sb = { l: r.left, t: r.top, r: r.right, b: r.bottom };
      const kind = sh.tagName === 'rect' ? '상자' : sh.tagName === 'circle' ? '점' : '선';
      for (const x of texts) {
        if (x.e.getAttribute('data-moving') || !hit(x.b, sb)) continue;
        if (kind === '상자') { if (!inside(x.b, sb)) out.push(`글자↔상자 "${x.s}" 가 상자 테두리에 걸침`); continue; }
        if (kind === '점') { out.push(`글자↔점 "${x.s}"`); continue; }
        const m = sh.getScreenCTM(), L = sh.getTotalLength();
        for (let d = 0; d <= L; d += 4) {
          const p = sh.getPointAtLength(d).matrixTransform(m);
          if (p.x > x.b.l && p.x < x.b.r && p.y > x.b.t && p.y < x.b.b) { out.push(`글자↔선 "${x.s}" 위로 선이 지나감`); break; }
        }
      }
    }
    return [...new Set(out)];
  };

  // 단계 번호: 화살표 옆에 붙는 ① ② ③. 금색 테두리 둥근 칸 안의 숫자
  const step = (x, y, n, k = 1) => {
    if (k <= 0) return;
    const g = group({ opacity: k });
    el('rect', { x: x - 20, y: y - 20, width: 40, height: 40, rx: 20, fill: C.BG, stroke: C.GOLD, 'stroke-width': 2.5 }, g);
    txt(x, y + 8, String(n), { fill: C.GOLD, 'font-size': S.sub, 'font-weight': 700 }, g);
  };

  // 범례: 선 색·모양의 뜻. [[색, 글, dash?], ...]
  const legend = (x, y, rows) => rows.forEach(([color, s, dash], i) => {
    el('line', { x1: x, y1: y + i * 36, x2: x + 50, y2: y + i * 36, stroke: COLOR[color], 'stroke-width': 4, ...(dash ? { 'stroke-dasharray': '4 10' } : {}) });
    txt(x + 66, y + i * 36 + 8, s, { 'text-anchor': 'start', fill: C.SUB, 'font-size': S.note });
  });

  // 구분선: 시퀀스에서 상태가 바뀌는 지점 (예: 연결 수립)
  const divider = (x1, x2, y, s) => {
    el('line', { x1, y1: y, x2, y2: y, stroke: C.GRAY, 'stroke-width': 2, 'stroke-dasharray': '10 8' });
    if (s) txt(x2 + 16, y + 8, s, { 'text-anchor': 'start', fill: C.SUB, 'font-size': S.note });
  };

  const done = () => {
    if (q.has('check')) { const pre = document.createElement('pre'); pre.id = 'fig-check'; pre.textContent = overlaps().join('\n'); document.body.appendChild(pre); }
    document.title = 'ready';
  };

  // 시각 tt의 그림을 처음부터 다시 그린다
  let draw = null;
  const frame = tt => {
    t = clamp(tt, 0, api.len);
    cam.replaceChildren(); cam.removeAttribute('transform'); cur = cam;
    draw(t);
  };
  let from = 0, start = 0, playing = false;
  const now = () => playing ? Math.min(api.len, from + (performance.now() - start) / 1000) : t;
  const loop = () => {
    if (!playing) return;
    const tt = now();
    frame(tt);
    if (tt >= api.len) playing = false; else requestAnimationFrame(loop);
  };
  const play = (at = 0) => { from = clamp(at, 0, api.len); start = performance.now(); if (!playing) { playing = true; requestAnimationFrame(loop); } };
  const pause = () => { const tt = now(); playing = false; frame(tt); return tt; };
  const seek = tt => { playing = false; frame(tt); return t; };
  const shot = (len, fn) => {
    api.len = len; draw = fn;
    if (frameMode) { frame(t); done(); return; }
    frame(0); done();
    if (!q.has('paused')) play(0);
  };

  const api = { W, H, FPS, t, C, S, len: 0, trace: false, shot, play, pause, seek, now, redraw: () => frame(t), clamp, ease, seg, lerp, pulse, el, txt, group, layer, camera, boundary, block, lifeline, host, part, port, wire, packet, dot, token, note, code, banner, step, legend, divider, done };
  return api;
})();
