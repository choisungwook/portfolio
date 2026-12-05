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

test('MCP server lists tools, reads shots and edits comments.json', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edithtmlvideo-'));
  const shot = (cue, len) => `<script src="figure.js"></script><script>\nconst CUE = [${cue}];\nconst LEN = ${len};\nFIG.shot(LEN, t => {});\n</script>`;
  fs.writeFileSync(path.join(dir, 's01.html'), shot('0, 2', 5));
  fs.writeFileSync(path.join(dir, 's02.html'), shot('0', 3));
  fs.writeFileSync(path.join(dir, 'shots.json'), JSON.stringify({ order: ['s02.html', 's01.html'] }));
  const c = client();
  try {
    const init = await c.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } });
    assert.equal(init.result.serverInfo.name, 'akbun-edithtmlvideo');
    const { result } = await c.call('tools/list', {});
    assert.deepEqual(result.tools.map((t) => t.name).sort(),
      ['add_comment', 'delete_comment', 'export_video', 'list_comments', 'render_frame', 'shots_info']);

    const info = JSON.parse((await c.call('tools/call', { name: 'shots_info', arguments: { dir } })).result.content[0].text);
    assert.deepEqual(info.shots.map((s) => [s.name, s.len, s.cue]), [['s02.html', 3, [0]], ['s01.html', 5, [0, 2]]]);
    assert.equal(info.total, 8);

    const added = await c.call('tools/call', { name: 'add_comment', arguments: { dir, shot: 's01.html', t: 1.5, body: 'bigger', rect: { x: 1, y: 2, w: 3, h: 4 } } });
    const comment = JSON.parse(added.result.content[0].text);
    assert.equal(comment.body, 'bigger');
    assert.equal(comment.shot, 's01.html');
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'comments.json'), 'utf8')).comments.length, 1);

    const bad = await c.call('tools/call', { name: 'add_comment', arguments: { dir, shot: 's01.html', t: -1, body: 'x' } });
    assert.equal(bad.result.isError, true);
    const noShot = await c.call('tools/call', { name: 'add_comment', arguments: { dir, shot: 's09.html', t: 1, body: 'x' } });
    assert.match(noShot.result.content[0].text, /shot must be one of/);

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
