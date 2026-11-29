// Drives the stdio MCP server the way a client does. Rendering tools need the
// desktop app, so only the file tools run here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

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
  return { call, close: () => child.kill() };
}

test('MCP server lists tools and edits comments.json', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edithtmlvideo-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<canvas width="16" height="9"></canvas>');
  const c = client();
  try {
    const init = await c.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } });
    assert.equal(init.result.serverInfo.name, 'akbun-edithtmlvideo');
    const { result } = await c.call('tools/list', {});
    assert.deepEqual(result.tools.map((t) => t.name).sort(),
      ['add_comment', 'delete_comment', 'export_video', 'list_comments', 'render_frame', 'scene_info']);

    const added = await c.call('tools/call', { name: 'add_comment', arguments: { dir, t: 1.5, body: 'bigger', rect: { x: 1, y: 2, w: 3, h: 4 } } });
    const comment = JSON.parse(added.result.content[0].text);
    assert.equal(comment.body, 'bigger');
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'comments.json'), 'utf8')).comments.length, 1);

    const bad = await c.call('tools/call', { name: 'add_comment', arguments: { dir, t: -1, body: 'x' } });
    assert.equal(bad.result.isError, true);

    await c.call('tools/call', { name: 'delete_comment', arguments: { dir, id: comment.id } });
    const listed = await c.call('tools/call', { name: 'list_comments', arguments: { dir } });
    assert.deepEqual(JSON.parse(listed.result.content[0].text).comments, []);

    const unknown = await c.call('nope', {});
    assert.equal(unknown.error.code, -32601);
  } finally {
    c.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
