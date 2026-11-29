(function registerEditorShapes(root, factory) {
  const api = typeof module !== 'undefined' && module.exports
    ? factory(require('./constants.js'))
    : factory(root.makepresentationEditorConstants);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.makepresentationEditorShapes = api;
})(globalThis, function createEditorShapes(C) {
  'use strict';

  const {
    ARROW_ENDS,
    CODE_FORMATS,
    CODE_LANGUAGES,
    DEFAULT_BACKGROUND,
    DEFAULT_IMAGE_STYLE,
    DEFAULT_STYLE,
    MAX_CLIPBOARD_SHAPES,
    MAX_GEOMETRY,
    SHAPE_KINDS,
    TEXTUAL,
  } = C;

function createShape(kind, x, y, style) {
  const s = Object.assign(
    {},
    DEFAULT_STYLE,
    kind === 'image' ? DEFAULT_IMAGE_STYLE : null,
    style
  );
  // Text inside a box wants to sit in the middle of it. A text box is its own
  // box, so it keeps the top-left start every other editor gives it.
  const align = TEXTUAL.has(kind) ? 'center' : s.textAlign;
  const verticalAlign = TEXTUAL.has(kind) ? 'center' : s.verticalAlign;
  return {
    kind,
    x,
    y,
    w: 0,
    h: 0,
    cornerRadius: 0,
    points: kind === 'pen' ? [[x, y]] : [],
    stroke: s.stroke,
    strokeWidth: s.strokeWidth,
    dash: s.dash,
    fill: s.fill,
    text: '',
    fontSize: s.fontSize,
    textColor: s.textColor,
    fontFamily: s.fontFamily,
    src: '',
    bold: s.bold,
    italic: s.italic,
    underline: s.underline,
    textAlign: align,
    verticalAlign,
    cropLeft: 0,
    cropTop: 0,
    cropRight: 0,
    cropBottom: 0,
    rotation: 0,
    locked: false,
    groupId: '',
    arrowStart: kind === 'arrow' && ARROW_ENDS.includes(s.arrowStart) ? s.arrowStart : 'none',
    arrowEnd: kind === 'arrow' ? (ARROW_ENDS.includes(s.arrowEnd) ? s.arrowEnd : 'triangle') : 'none',
    codeFormat: 'editor-dark',
    codeLanguage: 'python',
    codeHighlights: [],
    codeCallouts: [],
    showLineNumbers: true,
    // One plain-text note per shape, shown as a badge in the editor only.
    comment: '',
  };
}

function isFiniteInRange(value, min, max) {
  return Number.isFinite(value) && value >= min && value <= max;
}

function safeColor(value, fallback) {
  const color = String(value || '');
  return /^(none|#[0-9a-f]{3}|#[0-9a-f]{4}|#[0-9a-f]{6}|#[0-9a-f]{8})$/i.test(color)
    ? color
    : fallback;
}

// The SVG builders put these strings into attributes unescaped, so a deck that
// comes from outside the page (an opened file) is cleaned here instead of
// relying on the CSP alone. A bad value falls back to the field's default.
const ENUM_FIELDS = {
  dash: ['solid', 'dash', 'dot'],
  textAlign: ['left', 'center', 'right'],
  verticalAlign: ['top', 'center', 'bottom'],
  arrowStart: ARROW_ENDS,
  arrowEnd: ARROW_ENDS,
};

// Entrance animation: { effect, order, duration, from }. Shapes with the same
// order appear on the same click in presentation mode; pptx keeps it as
// p:timing. Anything malformed becomes no animation.
const ANIMATION_EFFECTS = ['appear', 'fade', 'fly', 'zoom'];
const ANIMATION_SIDES = ['left', 'right', 'top', 'bottom'];

function normalizeAnimation(value) {
  if (!value || typeof value !== 'object' || !ANIMATION_EFFECTS.includes(value.effect)) return null;
  const order = Math.round(Number(value.order));
  const duration = Math.round(Number(value.duration ?? 500));
  return {
    effect: value.effect,
    order: Number.isFinite(order) && order >= 1 && order <= 999 ? order : 1,
    duration: Number.isFinite(duration) && duration >= 1 && duration <= 60_000 ? duration : 500,
    from: ANIMATION_SIDES.includes(value.from) ? value.from : 'left',
  };
}

// How many clicks the slide's animations take: the highest order.
function slideClicks(slide) {
  return slide.shapes.reduce((max, shape) => Math.max(max, shape.animation ? shape.animation.order : 0), 0);
}

function sanitizeShape(shape) {
  const animation = normalizeAnimation(shape.animation);
  if (animation) shape.animation = animation;
  else delete shape.animation;
  shape.stroke = safeColor(shape.stroke, ['image', 'text'].includes(shape.kind) ? 'none' : DEFAULT_STYLE.stroke);
  shape.fill = safeColor(shape.fill, DEFAULT_STYLE.fill);
  shape.textColor = safeColor(shape.textColor, DEFAULT_STYLE.textColor);
  for (const [name, allowed] of Object.entries(ENUM_FIELDS)) {
    if (!allowed.includes(shape[name])) shape[name] = name.startsWith('arrow') ? 'none' : DEFAULT_STYLE[name];
  }
  return shape;
}

function sanitizeDeck(deck) {
  for (const slide of deck.slides) {
    slide.background = safeColor(slide.background, DEFAULT_BACKGROUND);
    slide.shapes.forEach(sanitizeShape);
  }
  return deck;
}

function normalizeLineNumbers(value) {
  const numbers = Array.isArray(value)
    ? value
    : String(value || '').split(',').flatMap((part) => {
      const match = part.trim().match(/^(\d+)\s*-\s*(\d+)$/);
      if (!match) return [Number(part.trim())];
      const start = Number(match[1]);
      const end = Number(match[2]);
      if (end < start || end - start > 1_000) return [];
      return Array.from({ length: end - start + 1 }, (_, index) => start + index);
    });
  return [...new Set(numbers.map(Number).filter(
    (number) => Number.isInteger(number) && number > 0 && number <= 100_000
  ))].sort((left, right) => left - right);
}

function normalizeClipboardShape(value) {
  if (!value || typeof value !== 'object' || !SHAPE_KINDS.has(value.kind)) return null;
  if (![value.x, value.y, value.w, value.h].every(
    (number) => isFiniteInRange(number, -MAX_GEOMETRY, MAX_GEOMETRY)
  )) return null;

  if (value.kind === 'pen') {
    if (!Array.isArray(value.points) || value.points.length < 2 || value.points.length > 100_000) {
      return null;
    }
    const validPoints = value.points.every(
      (point) => Array.isArray(point) && point.length === 2 && point.every(
        (number) => isFiniteInRange(number, -MAX_GEOMETRY, MAX_GEOMETRY)
      )
    );
    if (!validPoints) return null;
  }

  const shape = createShape(value.kind, value.x, value.y, {});
  shape.w = value.w;
  shape.h = value.h;
  if (isFiniteInRange(value.cornerRadius, 0, MAX_GEOMETRY)) {
    shape.cornerRadius = value.cornerRadius;
  }
  if (value.kind === 'pen') shape.points = value.points.map((point) => [...point]);
  shape.stroke = safeColor(value.stroke, shape.stroke);
  shape.fill = safeColor(value.fill, shape.fill);
  shape.textColor = safeColor(value.textColor, shape.textColor);
  if (isFiniteInRange(value.strokeWidth, 0, 1_000)) shape.strokeWidth = value.strokeWidth;
  if (['solid', 'dash', 'dot'].includes(value.dash)) shape.dash = value.dash;
  if (typeof value.text === 'string' && value.text.length <= 1_000_000) shape.text = value.text;
  if (isFiniteInRange(value.fontSize, 1, 1_000)) shape.fontSize = value.fontSize;
  if (typeof value.fontFamily === 'string' && value.fontFamily.length <= 200) {
    shape.fontFamily = value.fontFamily;
  }
  if (typeof value.src === 'string' && value.src.length <= 100_000_000 &&
      /^data:image\/[a-z0-9.+-]+;base64,/i.test(value.src)) {
    shape.src = value.src;
  }
  for (const name of ['bold', 'italic', 'underline', 'locked']) {
    if (typeof value[name] === 'boolean') shape[name] = value[name];
  }
  if (typeof value.groupId === 'string' && value.groupId.length <= 100) {
    shape.groupId = value.groupId;
  }
  // A pen saved before it had two named ends carried one boolean instead.
  if (value.penArrow === true) shape.arrowEnd = 'triangle';
  for (const name of ['arrowStart', 'arrowEnd']) {
    if (ARROW_ENDS.includes(value[name])) shape[name] = value[name];
  }
  if (['left', 'center', 'right'].includes(value.textAlign)) {
    shape.textAlign = value.textAlign;
  }
  if (['top', 'center', 'bottom'].includes(value.verticalAlign)) {
    shape.verticalAlign = value.verticalAlign;
  }
  for (const name of ['cropLeft', 'cropTop', 'cropRight', 'cropBottom']) {
    if (isFiniteInRange(value[name], 0, 1)) shape[name] = value[name];
  }
  if (isFiniteInRange(value.rotation, -360_000, 360_000)) shape.rotation = value.rotation;
  if (CODE_FORMATS[value.codeFormat]) shape.codeFormat = value.codeFormat;
  if (CODE_LANGUAGES.includes(value.codeLanguage)) shape.codeLanguage = value.codeLanguage;
  shape.codeHighlights = normalizeLineNumbers(value.codeHighlights);
  shape.codeCallouts = normalizeLineNumbers(value.codeCallouts);
  if (typeof value.showLineNumbers === 'boolean') shape.showLineNumbers = value.showLineNumbers;
  if (typeof value.comment === 'string' && value.comment.length <= 100_000) shape.comment = value.comment;
  const animation = normalizeAnimation(value.animation);
  if (animation) shape.animation = animation;
  return shape;
}

function parseClipboardShapes(value) {
  try {
    const shapes = JSON.parse(value);
    if (!Array.isArray(shapes) || shapes.length === 0 || shapes.length > MAX_CLIPBOARD_SHAPES) {
      return [];
    }
    return shapes.map(normalizeClipboardShape).filter(Boolean);
  } catch (_) {
    return [];
  }
}

// Update a shape while the pointer drags from (x0,y0) to (x,y) during
// creation. Boxy shapes normalize so w and h stay positive; lines keep their
// direction; the pen appends points.
//
// `constrain` is the Shift key: boxy shapes become a square or circle, lines
// snap to the nearest 45 degrees. The pen ignores it.
let groupSequence = 0;

function nextGroupId() {
  groupSequence += 1;
  return `group-${Date.now()}-${groupSequence}`;
}

function cloneShapes(shapes) {
  const groupIds = new Map();
  return shapes.map((shape) => {
    const copy = structuredClone(shape);
    if (copy.groupId) {
      if (!groupIds.has(copy.groupId)) groupIds.set(copy.groupId, nextGroupId());
      copy.groupId = groupIds.get(copy.groupId);
    }
    return copy;
  });
}

// Shapes draw in array order, so the last one is the front one. One step swaps
// the selection with its nearest unselected neighbour; a selected neighbour
// would only trade places inside the selection and nothing would move.
const ORDER_MODES = new Set(['front', 'forward', 'backward', 'back']);

function sameOrder(before, after) {
  return before.every((shape, index) => shape === after[index]);
}

function reorderShapes(shapes, indices, mode) {
  const selected = [...new Set(indices)]
    .filter((index) => Number.isInteger(index) && index >= 0 && index < shapes.length)
    .sort((left, right) => left - right);
  if (selected.length === 0 || !ORDER_MODES.has(mode)) return { shapes, indices: selected };

  // A selection already at the edge it is sent to must hand the same array
  // back, because that is how the caller tells a no-op from a change worth
  // an undo step.
  const unchanged = { shapes, indices: selected };

  if (mode === 'front' || mode === 'back') {
    const taken = new Set(selected);
    const picked = selected.map((index) => shapes[index]);
    const rest = shapes.filter((_, index) => !taken.has(index));
    const base = mode === 'front' ? rest.length : 0;
    const next = mode === 'front' ? [...rest, ...picked] : [...picked, ...rest];
    if (sameOrder(shapes, next)) return unchanged;
    return { shapes: next, indices: picked.map((_, offset) => base + offset) };
  }

  const next = [...shapes];
  const step = mode === 'forward' ? 1 : -1;
  // The one nearest the edge it travels to moves first, so the rest find its
  // old slot free instead of reading it as blocked.
  const order = step === 1 ? [...selected].reverse() : selected;
  const occupied = new Set(selected);
  const moved = [];
  for (const index of order) {
    const target = index + step;
    if (target < 0 || target >= next.length || occupied.has(target)) {
      moved.push(index);
      continue;
    }
    [next[index], next[target]] = [next[target], next[index]];
    occupied.delete(index);
    occupied.add(target);
    moved.push(target);
  }
  if (sameOrder(shapes, next)) return unchanged;
  return { shapes: next, indices: moved.sort((left, right) => left - right) };
}

function setCrop(shape, side, fraction) {
  const value = Math.max(0, Math.min(0.95, fraction));
  const opposite = side === 'left' ? 'cropRight' : side === 'right' ? 'cropLeft' :
    side === 'top' ? 'cropBottom' : 'cropTop';
  const property = `crop${side[0].toUpperCase()}${side.slice(1)}`;
  shape[property] = Math.round(Math.min(value, 0.95 - (shape[opposite] || 0)) * 1_000_000) / 1_000_000;
}

// Which resize handles a shape offers, with their positions.

  return {
    ANIMATION_EFFECTS,
    ANIMATION_SIDES,
    normalizeAnimation,
    slideClicks,
    createShape,
    sanitizeShape,
    sanitizeDeck,
    normalizeLineNumbers,
    parseClipboardShapes,
    cloneShapes,
    reorderShapes,
    setCrop,
    nextGroupId,
  };
});
