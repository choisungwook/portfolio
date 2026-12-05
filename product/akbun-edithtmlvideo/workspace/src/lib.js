// Pure logic shared by the page, server.mjs, the CLI and the node tests.
// A shot is an akbun-explainer-figure HTML file (sNN.html) whose top holds
// `const CUE = [...]`, `const LEN = n` and optionally `const SAY = [...]`, and
// which draws through FIG.shot(LEN, t => ...). The HTML file is the truth:
// every edit here is a rewrite of its text.
(function () {
  // s01.html, s03b.html, s12-intro.html
  const SHOT_RE = /^s\d[\w-]*\.html$/i;
  // Files the app may write in a shot folder. Keep in step with crates/core.
  const WRITABLE_RE = /^(s\d[\w-]*\.html|shots\.json|comments\.json)$/i;
  const DEFAULT_LEN = 10;

  const byName = (a, b) => a.localeCompare(b, 'en', { numeric: true });

  // shots.json { order: [...] } wins; shots it does not name follow in name order.
  function shotOrder(names, order) {
    const have = new Set(names);
    const listed = (order && Array.isArray(order.order) ? order.order : []).filter((n) => have.has(n));
    const seen = new Set(listed);
    return listed.concat(names.filter((n) => !seen.has(n)).sort(byName));
  }

  // ---- reading and rewriting a shot's text ---------------------------------
  const CUE_RE = /const\s+CUE\s*=\s*\[([^\]]*)\]/;
  const LEN_RE = /const\s+LEN\s*=\s*(\d+(?:\.\d+)?)/;
  const STR = String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'`;
  const SAY_RE = new RegExp(String.raw`const\s+SAY\s*=\s*\[((?:\s*(?:${STR})\s*,?)*)\s*\];?`);

  function unescape(body) {
    return body.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g, (m, e) => {
      if (e[0] === 'u') return String.fromCodePoint(parseInt(e.replace(/[u{}]/g, ''), 16));
      if (e[0] === 'x' && e.length === 3) return String.fromCharCode(parseInt(e.slice(1), 16));
      return { n: '\n', t: '\t', r: '\r', 0: '\0' }[e] ?? e;
    });
  }

  function parseShot(text) {
    const c = text.match(CUE_RE);
    const l = text.match(LEN_RE);
    const s = text.match(SAY_RE);
    const cue = c ? c[1].split(',').map((v) => v.trim()).filter(Boolean).map(Number) : null;
    const say = s ? [...s[1].matchAll(new RegExp(STR, 'g'))].map((m) => unescape(m[0].slice(1, -1))) : null;
    return {
      cue: cue && cue.every(Number.isFinite) ? cue : null,
      len: l ? Number(l[1]) : null,
      say,
    };
  }

  const num = (v) => String(Math.round(v * 100) / 100);

  function setCue(text, cue) {
    if (!CUE_RE.test(text)) throw new Error('This shot has no `const CUE = [...]` line.');
    return text.replace(CUE_RE, `const CUE = [${cue.map(num).join(', ')}]`);
  }

  function setLen(text, len) {
    if (LEN_RE.test(text)) return text.replace(LEN_RE, `const LEN = ${num(len)}`);
    throw new Error('This shot has no `const LEN = n` line.');
  }

  function setSay(text, say) {
    const block = `const SAY = [\n${say.map((s) => '  ' + JSON.stringify(s)).join(',\n')}\n];`;
    if (SAY_RE.test(text)) return text.replace(SAY_RE, block);
    if (/const\s+SAY\s*=/.test(text)) throw new Error('`const SAY` holds more than plain strings; edit it in the shot file.');
    const at = text.match(LEN_RE) || text.match(CUE_RE);
    if (!at) throw new Error('This shot has no CUE or LEN line to put SAY after.');
    const end = text.indexOf('\n', at.index);
    return text.slice(0, end + 1) + block + '\n' + text.slice(end + 1);
  }

  // String literals in the inline <script> blocks, with their line numbers.
  // A small scanner rather than a regex so that quotes inside comments and
  // other strings do not pair up wrongly.
  function literals(text) {
    const out = [];
    const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(text))) {
      const base = m.index + m[0].indexOf('>') + 1;
      const src = m[1];
      let i = 0;
      while (i < src.length) {
        const ch = src[i];
        if (ch === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); if (i < 0) break; continue; }
        if (ch === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2); if (i < 0) break; i += 2; continue; }
        if (ch === '"' || ch === "'" || ch === '`') {
          let j = i + 1;
          while (j < src.length && src[j] !== ch && !(ch !== '`' && src[j] === '\n')) j += src[j] === '\\' ? 2 : 1;
          const raw = src.slice(i + 1, j);
          if (ch !== '`' || !raw.includes('${')) {
            const start = base + i;
            out.push({ start, end: base + j + 1, quote: ch, value: unescape(raw), line: text.slice(0, start).split('\n').length });
          }
          i = j + 1;
          continue;
        }
        i++;
      }
    }
    return out;
  }

  const same = (a, b) => a.replace(/\u00a0/g, ' ') === b.replace(/\u00a0/g, ' ');

  // Replaces the literal that draws `from`. `line` is the shot line that drew
  // it (figure.js records it when tracing): a literal on that line wins,
  // otherwise the literal has to be the only one with that text.
  function replaceLiteral(text, from, to, line) {
    const all = literals(text).filter((l) => same(l.value, from));
    if (!all.length) throw new Error(`"${from}" is not written as a plain string in this shot; edit it in the code.`);
    const onLine = all.filter((l) => l.line === Number(line));
    const pick = onLine.length === 1 ? onLine[0] : all.length === 1 ? all[0] : null;
    if (!pick) throw new Error(`"${from}" is written ${all.length} times in this shot; edit it in the code.`);
    const q = pick.quote;
    const body = to.replace(/\\/g, '\\\\').replace(new RegExp(q, 'g'), '\\' + q).replace(/\n/g, '\\n');
    return text.slice(0, pick.start) + q + body + q + text.slice(pick.end);
  }

  // ---- the sequence ----------------------------------------------------------
  // shots: [{ name, len, cue, say }] in play order -> start of each on one clock.
  function timeline(shots) {
    let at = 0;
    const items = shots.map((s) => {
      const item = { ...s, len: s.len || DEFAULT_LEN, start: at };
      at += item.len;
      return item;
    });
    return { items, total: at };
  }

  // Global seconds -> { index, t } within that shot. The end is the last shot's last frame.
  function locate(tl, T) {
    if (!tl.items.length) return { index: -1, t: 0 };
    const x = Math.max(0, Math.min(T, tl.total));
    let i = tl.items.findIndex((s) => x < s.start + s.len);
    if (i < 0) i = tl.items.length - 1;
    return { index: i, t: x - tl.items[i].start };
  }

  // One caption per narration line: from its CUE to the next one, or to the end of the shot.
  function captions(tl) {
    const out = [];
    for (const s of tl.items) {
      if (!s.cue || !s.say) continue;
      s.cue.forEach((c, i) => {
        const text = s.say[i];
        const end = Math.min(i + 1 < s.cue.length ? s.cue[i + 1] : s.len, s.len);
        if (text && end > c) out.push({ start: s.start + c, end: s.start + end, text });
      });
    }
    return out;
  }

  // Dragging cue i of a shot: keep the order, at least 0.1 s apart, inside the shot.
  function moveCue(cue, i, to, len) {
    const lo = i > 0 ? cue[i - 1] + 0.1 : 0;
    const hi = i + 1 < cue.length ? cue[i + 1] - 0.1 : len - 0.1;
    const next = cue.slice();
    next[i] = Math.round(Math.min(Math.max(to, lo), hi) * 10) / 10;
    return next;
  }

  // The shot length never cuts off the last narration line's start.
  function clampLen(len, cue) {
    const min = cue && cue.length ? cue[cue.length - 1] + 0.5 : 0.5;
    return Math.round(Math.max(len, min) * 10) / 10;
  }

  // s03.html -> s03b.html, then s03c.html, ...
  function duplicateName(name, existing) {
    const stem = name.replace(/\.html$/i, '').replace(/^(s\d+)[b-z]$/i, '$1');
    for (let c = 98; c <= 122; c++) {
      const n = `${stem}${String.fromCharCode(c)}.html`;
      if (!existing.includes(n)) return n;
    }
    throw new Error(`no free name after ${name}`);
  }

  function move(list, from, to) {
    const next = list.slice();
    const [x] = next.splice(from, 1);
    next.splice(Math.max(0, Math.min(to, next.length)), 0, x);
    return next;
  }

  // ---- export ------------------------------------------------------------------
  function frameCount(duration, fps) {
    return Math.max(1, Math.round(duration * fps));
  }

  // fig/ is the usual shot folder, so its episode folder names the video.
  function exportName(dir) {
    const parts = dir.replace(/[\\/]+$/, '').split(/[\\/]/);
    const base = parts.pop() || 'video';
    return base.toLowerCase() === 'fig' && parts.length && parts[parts.length - 1] ? parts[parts.length - 1] : base;
  }

  function pad(n, width) {
    return String(n).padStart(width, '0');
  }

  // 3723.5 -> "01:02:03,500"
  function srtTime(sec) {
    const ms = Math.max(0, Math.round(sec * 1000));
    return `${pad(Math.floor(ms / 3600000), 2)}:${pad(Math.floor(ms / 60000) % 60, 2)}:${pad(Math.floor(ms / 1000) % 60, 2)},${pad(ms % 1000, 3)}`;
  }

  function toSrt(caps) {
    return caps
      .filter((c) => c && c.text && c.end > c.start)
      .sort((a, b) => a.start - b.start)
      .map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`)
      .join('\n');
  }

  function escapeXml(s) {
    return String(s).replace(/[<>&'"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[ch]);
  }

  // "/a b/v.mp4" -> "file:///a%20b/v.mp4", "C:\\x\\v.mp4" -> "file:///C:/x/v.mp4"
  function fileUrl(path) {
    let p = path.replace(/\\/g, '/');
    if (!p.startsWith('/')) p = '/' + p;
    return 'file://' + p.split('/').map((seg) => (/^[A-Za-z]:$/.test(seg) ? seg : encodeURIComponent(seg))).join('/');
  }

  // FCPXML 1.9 with the rendered mp4 as one clip on a sequence of the same
  // length. DaVinci Resolve imports it with File > Import > Timeline. Captions
  // go in the separate .srt, which Resolve imports onto a subtitle track.
  function toFcpxml({ name, fps, frames, width, height, mediaPath }) {
    const fd = `1/${fps}s`;
    const dur = `${frames}/${fps}s`;
    const n = escapeXml(name);
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.9">
  <resources>
    <format id="r1" frameDuration="${fd}" width="${width}" height="${height}"/>
    <asset id="r2" name="${n}" start="0s" duration="${dur}" hasVideo="1" videoSources="1" format="r1">
      <media-rep kind="original-media" src="${escapeXml(fileUrl(mediaPath))}"/>
    </asset>
  </resources>
  <library>
    <event name="akbun-edithtmlvideo">
      <project name="${n}">
        <sequence format="r1" duration="${dur}" tcStart="0s" tcFormat="NDF">
          <spine>
            <asset-clip ref="r2" name="${n}" offset="0s" start="0s" duration="${dur}" format="r1"/>
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`;
  }

  // The rgba pipe the frames go through. server.mjs uses this; the Rust side
  // keeps the same list in crates/core.
  function ffmpegArgs({ fps, width, height, out }) {
    return [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', String(fps), '-i', '-',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart', out,
    ];
  }

  // ---- comments ------------------------------------------------------------------
  // Two drag corners in preview pixels -> a rect in scene pixels.
  function normalizeRect(a, b, scale, width, height) {
    const clamp = (v, max) => Math.min(Math.max(v, 0), max);
    const x1 = clamp(Math.min(a.x, b.x) / scale, width);
    const y1 = clamp(Math.min(a.y, b.y) / scale, height);
    const x2 = clamp(Math.max(a.x, b.x) / scale, width);
    const y2 = clamp(Math.max(a.y, b.y) / scale, height);
    return { x: Math.round(x1), y: Math.round(y1), w: Math.round(x2 - x1), h: Math.round(y2 - y1) };
  }

  // A comment belongs to a shot file and a time inside it.
  function addComment(list, { shot, t, rect, body, now = new Date() }) {
    const id = `c${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const next = list.concat({ id, shot, t: Math.round(t * 1000) / 1000, rect, body: body.trim(), createdAt: now.toISOString() });
    return next.sort((a, b) => byName(a.shot || '', b.shot || '') || a.t - b.t);
  }

  function removeComment(list, id) {
    return list.filter((c) => c.id !== id);
  }

  // comments.json shape: { version, comments: [...] }. Accept a bare array too.
  function readComments(value) {
    if (Array.isArray(value)) return value;
    if (value && Array.isArray(value.comments)) return value.comments;
    return [];
  }

  function commentsFile(comments) {
    return { version: 2, size: { width: 1920, height: 1080 }, comments };
  }

  function clock(sec) {
    const s = Math.max(0, sec);
    return `${Math.floor(s / 60)}:${pad(Math.floor(s % 60), 2)}.${Math.floor((s % 1) * 10)}`;
  }

  const exported = {
    SHOT_RE, WRITABLE_RE, DEFAULT_LEN, shotOrder, parseShot, setCue, setLen, setSay, literals, replaceLiteral,
    timeline, locate, captions, moveCue, clampLen, duplicateName, move, frameCount, exportName, srtTime, toSrt,
    fileUrl, toFcpxml, ffmpegArgs, normalizeRect, addComment, removeComment, readComments, commentsFile, clock,
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    globalThis.editHtmlVideoLib = exported;
  }
})();
