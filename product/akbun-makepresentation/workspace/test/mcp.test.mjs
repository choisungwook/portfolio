// Drives the stdio MCP server as a client would. The deck tools need the Rust
// makepresentation-cli; the pull request job builds it before running tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findCli } from '../mcp/server.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let haveCli = true;
try { findCli(); } catch { haveCli = false; }

function client() {
  const child = spawn(process.execPath, [path.join(root, 'mcp/server.mjs')], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    const msg = JSON.parse(line);
    waiting.get(msg.id)?.(msg);
  });
  let id = 0;
  const call = (method, params) => new Promise((resolve) => {
    waiting.set(++id, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const tool = async (name, args) => {
    const r = await call('tools/call', { name, arguments: args });
    assert.ok(!r.result.isError, r.result.content?.[0]?.text);
    return r.result.content;
  };
  return { call, tool, close: () => child.kill() };
}

test('MCP server lists its tools', async () => {
  const c = client();
  try {
    await c.call('initialize', { protocolVersion: '2025-06-18' });
    const { result } = await c.call('tools/list', {});
    assert.deepEqual(result.tools.map((t) => t.name).sort(), ['deck_summary', 'render_slide', 'set_animation', 'write_deck']);
  } finally {
    c.close();
  }
});

test('write a deck, animate it, read the animation back', { skip: !haveCli && 'makepresentation-cli not built' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'makepresentation-'));
  const file = path.join(dir, 'a.pptx');
  const c = client();
  try {
    await c.tool('write_deck', {
      file,
      deck: { slides: [{ shapes: [
        { kind: 'text', x: 100, y: 80, w: 800, h: 80, text: 'Title' },
        { kind: 'rect', x: 100, y: 300, w: 400, h: 200, animation: { effect: 'fade', order: 1, duration: 400 } },
        { kind: 'ellipse', x: 600, y: 300, w: 200, h: 200 },
      ] }] },
    });
    await c.tool('set_animation', { file, slide: 1, shape: 3, effect: 'fly', from: 'bottom' });
    const summary = JSON.parse((await c.tool('deck_summary', { file }))[0].text);
    const slide = summary.slides[0];
    assert.equal(slide.clicks, 2);
    assert.deepEqual(slide.shapes[1].animation, { effect: 'fade', order: 1, duration: 400, from: 'left' });
    assert.deepEqual(slide.shapes[2].animation, { effect: 'fly', order: 2, duration: 500, from: 'bottom' });
    assert.equal(slide.shapes[0].animation, undefined);

    const rendered = await c.tool('render_slide', { file, slide: 1, build: 0 });
    assert.match(rendered[0].text, /click 0 of 2/);

    const bad = await c.call('tools/call', { name: 'set_animation', arguments: { file, slide: 1, shape: 9, effect: 'fade' } });
    assert.equal(bad.result.isError, true);
  } finally {
    c.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
