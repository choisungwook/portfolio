// Pure search logic: ranking and the calculator. Loaded as a <script> on the
// page and through require() in tests, so it touches no DOM and no Tauri API.

// Higher is better; 0 means no match. Order: exact, prefix, word prefix,
// initials ("vsc" for Visual Studio Code), substring, then letters in order.
function score(name, q) {
  const n = name.toLowerCase();
  if (n === q) return 100;
  if (n.startsWith(q)) return 80;
  const words = n.split(/[\s\-_.]+/).filter(Boolean);
  if (words.some((w) => w.startsWith(q))) return 60;
  if (words.map((w) => w[0]).join('').startsWith(q)) return 50;
  if (n.includes(q)) return 40;
  // One or two letters in order match almost everything, so wait for a third.
  if (q.length < 3) return 0;
  let i = 0;
  for (const c of n) if (c === q[i]) i++;
  return i === q.length ? 10 : 0;
}

// Ties go to the shorter name, which is usually the app itself rather than a
// helper with the same prefix.
function rank(items, query, limit = 8) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return items
    .map((item) => ({ item, s: score(item.name, q) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.item.name.length - b.item.name.length || a.item.name.localeCompare(b.item.name))
    .slice(0, limit)
    .map((x) => x.item);
}

// Evaluates + - * / % ^ and parentheses. A hand parser rather than eval, which
// the CSP blocks anyway. Returns null for anything that is not arithmetic, so
// typing an app name never shows a result row.
function calc(input) {
  const s = input.replace(/\s+/g, '');
  if (!/^[\d.+\-*/%^()]+$/.test(s) || !/\d/.test(s) || !/.[+\-*/%^]/.test(s)) return null;
  let i = 0;
  const expr = () => {
    let v = term();
    while (s[i] === '+' || s[i] === '-') v = s[i++] === '+' ? v + term() : v - term();
    return v;
  };
  const term = () => {
    let v = unary();
    while (s[i] === '*' || s[i] === '/' || s[i] === '%') {
      const op = s[i++];
      const r = unary();
      v = op === '*' ? v * r : op === '/' ? v / r : v % r;
    }
    return v;
  };
  // Unary minus binds looser than ^, so -2^2 is -4.
  const unary = () => (s[i] === '-' ? (i++, -unary()) : s[i] === '+' ? (i++, unary()) : power());
  const power = () => {
    const base = atom();
    return s[i] === '^' ? (i++, base ** unary()) : base;
  };
  const atom = () => {
    if (s[i] === '(') {
      i++;
      const v = expr();
      if (s[i++] !== ')') throw new Error('unclosed');
      return v;
    }
    const m = s.slice(i).match(/^(\d+\.?\d*|\.\d+)/);
    if (!m) throw new Error('number expected');
    i += m[0].length;
    return parseFloat(m[0]);
  };
  try {
    const v = expr();
    // toPrecision hides float noise such as 0.1 + 0.2.
    return i === s.length && Number.isFinite(v) ? Number(v.toPrecision(12)) : null;
  } catch {
    return null;
  }
}

const exported = { score, rank, calc };
if (typeof module !== 'undefined' && module.exports) {
  module.exports = exported;
} else {
  globalThis.launcherSearch = exported;
}
