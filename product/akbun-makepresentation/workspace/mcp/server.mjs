#!/usr/bin/env node
// stdio MCP server for decks: newline-delimited JSON-RPC 2.0, node standard
// library only. File work goes through the Rust makepresentation-cli, so the
// pptx is read and written by the same code the app uses; slides are drawn
// with the app's own SVG renderer (src/editor.js).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const L = require('../src/editor.js');
const here = path.dirname(fileURLToPath(import.meta.url));

export function findCli() {
  const name = process.platform === 'win32' ? 'makepresentation-cli.exe' : 'makepresentation-cli';
  const found = [
    process.env.MAKEPRESENTATION_CLI,
    path.join(here, '..', 'src-tauri/target/release', name),
    path.join(here, '..', 'src-tauri/target/debug', name),
  ].filter(Boolean).find((p) => fs.existsSync(p));
  if (!found) throw new Error('makepresentation-cli not built. Run: npm run build:cli (in product/akbun-makepresentation/workspace)');
  return found;
}

function cli(args, input) {
  const r = spawnSync(findCli(), args, { input, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
  if (r.status !== 0) throw new Error((r.stderr || r.error?.message || 'makepresentation-cli failed').trim());
  return JSON.parse(r.stdout);
}

// The slide as SVG at a click step, and as PNG when the platform can
// rasterize SVG (macOS Quick Look). build omitted = everything shown.
export function renderSlide(file, slideNumber, build) {
  const deck = L.sanitizeDeck(cli(['read', file]));
  const slide = deck.slides[slideNumber - 1];
  if (!slide) throw new Error(`slide ${slideNumber} is out of range 1..${deck.slides.length}`);
  const { width, height } = L.slideSize(deck);
  const svg = L.renderSlideSvg(slide, { width, height, build: build ?? Infinity });
  let png = null;
  if (process.platform === 'darwin') {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'makepresentation-'));
    const svgPath = path.join(dir, 'slide.svg');
    fs.writeFileSync(svgPath, svg);
    // Quick Look draws a square thumbnail with the slide centred in it, so
    // the slide is cut back out of the middle with sips.
    const side = Math.round(Math.max(width, height));
    spawnSync('qlmanage', ['-t', '-s', String(side), '-o', dir, svgPath], { stdio: 'ignore' });
    const out = path.join(dir, 'slide.svg.png');
    if (fs.existsSync(out)) {
      spawnSync('sips', ['-c', String(Math.round(height)), String(Math.round(width)), out], { stdio: 'ignore' });
    }
    if (fs.existsSync(out)) png = fs.readFileSync(out);
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return { svg, png, clicks: L.slideClicks(slide) };
}

const file = { type: 'string', description: 'Absolute path of the .pptx' };
const TOOLS = [
  {
    name: 'deck_summary',
    description: 'Slides with their shapes (1-based shape number, kind, box, text) and entrance animations, plus how many clicks each slide takes.',
    inputSchema: { type: 'object', properties: { file }, required: ['file'] },
    run: (a) => cli(['summary', a.file]),
  },
  {
    name: 'write_deck',
    description: 'Write a deck JSON as .pptx. Shape fields follow the app model: kind (rect, ellipse, callout, line, arrow, pen, text, image, code), x, y, w, h, text, fill, stroke, fontSize, and optional animation { effect, order, duration, from }.',
    inputSchema: {
      type: 'object',
      properties: { file, deck: { type: 'object', description: '{ slideWidth?, slideHeight?, slides: [{ background?, notes?, shapes: [...] }] }' } },
      required: ['file', 'deck'],
    },
    run: (a) => cli(['write', '-', a.file], JSON.stringify(a.deck)),
  },
  {
    name: 'set_animation',
    description: 'Set or remove the entrance animation of one shape. Shapes with the same order appear on the same click. effect none removes it.',
    inputSchema: {
      type: 'object',
      properties: {
        file,
        slide: { type: 'integer', minimum: 1 },
        shape: { type: 'integer', minimum: 1, description: 'Shape number from deck_summary' },
        effect: { type: 'string', enum: ['none', 'appear', 'fade', 'fly', 'zoom'] },
        order: { type: 'integer', minimum: 1, description: 'Click number; defaults to the next click' },
        duration: { type: 'integer', minimum: 1, maximum: 60000, description: 'Milliseconds' },
        from: { type: 'string', enum: ['left', 'right', 'top', 'bottom'], description: 'For fly' },
      },
      required: ['file', 'slide', 'shape', 'effect'],
    },
    run: (a) => {
      const args = ['animate', a.file, String(a.slide), String(a.shape), a.effect];
      if (a.order) args.push('--order', String(a.order));
      if (a.duration) args.push('--duration', String(a.duration));
      if (a.from) args.push('--from', a.from);
      return cli(args);
    },
  },
  {
    name: 'render_slide',
    description: 'Draw a slide as an image with the app renderer. build is the click reached in presentation mode (0 = before any animation); omit it to show every shape.',
    inputSchema: {
      type: 'object',
      properties: { file, slide: { type: 'integer', minimum: 1 }, build: { type: 'integer', minimum: 0 } },
      required: ['file', 'slide'],
    },
    run: (a) => {
      const { svg, png, clicks } = renderSlide(a.file, a.slide, a.build);
      const note = { type: 'text', text: `slide ${a.slide}, click ${a.build ?? 'all'} of ${clicks}` };
      return {
        content: png
          ? [note, { type: 'image', data: png.toString('base64'), mimeType: 'image/png' }]
          : [note, { type: 'text', text: svg }],
      };
    },
  },
];

function send(msg) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
}

async function handle(req) {
  const { id, method, params = {} } = req;
  if (method === 'initialize') {
    return {
      protocolVersion: params.protocolVersion || '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'akbun-makepresentation', version: '1' },
    };
  }
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools: TOOLS.map(({ run, ...t }) => t) };
  if (method === 'tools/call') {
    const tool = TOOLS.find((t) => t.name === params.name);
    if (!tool) throw Object.assign(new Error(`unknown tool ${params.name}`), { code: -32602 });
    try {
      const result = await tool.run(params.arguments || {});
      if (result && Array.isArray(result.content)) return result;
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    } catch (err) {
      return { content: [{ type: 'text', text: err.message }], isError: true };
    }
  }
  if (id === undefined) return undefined;
  throw Object.assign(new Error(`method not found: ${method}`), { code: -32601 });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  readline.createInterface({ input: process.stdin }).on('line', async (line) => {
    if (!line.trim()) return;
    let req;
    try {
      req = JSON.parse(line);
    } catch {
      return send({ id: null, error: { code: -32700, message: 'parse error' } });
    }
    try {
      const result = await handle(req);
      if (req.id !== undefined && result !== undefined) send({ id: req.id, result });
    } catch (err) {
      if (req.id !== undefined) send({ id: req.id, error: { code: err.code || -32603, message: err.message } });
    }
  });
}
