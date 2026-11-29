#!/usr/bin/env node
// stdio MCP server: newline-delimited JSON-RPC 2.0, node standard library only.
// The tools are the same operations as the CLI (cli/ops.mjs).
import fs from 'node:fs';
import readline from 'node:readline';
import * as ops from '../cli/ops.mjs';

const dir = { type: 'string', description: 'Scene folder holding video.html, render.html or index.html (absolute path)' };
const TOOLS = [
  {
    name: 'scene_info',
    description: 'Entry file, comment count and exported files of a scene folder.',
    inputSchema: { type: 'object', properties: { dir }, required: ['dir'] },
    run: (a) => ops.info(a.dir),
  },
  {
    name: 'list_comments',
    description: 'Review comments from comments.json. Each has t (seconds), rect in scene pixels (null = whole frame) and body. Read these, change the scene, then delete the comments you addressed.',
    inputSchema: { type: 'object', properties: { dir }, required: ['dir'] },
    run: (a) => ops.listComments(a.dir),
  },
  {
    name: 'add_comment',
    description: 'Add a review comment at time t, optionally on an area.',
    inputSchema: {
      type: 'object',
      properties: {
        dir, t: { type: 'number', description: 'Seconds' }, body: { type: 'string' },
        rect: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } } },
      },
      required: ['dir', 't', 'body'],
    },
    run: (a) => ops.addComment(a.dir, a),
  },
  {
    name: 'delete_comment',
    description: 'Delete a comment by id, for example once it has been addressed.',
    inputSchema: { type: 'object', properties: { dir, id: { type: 'string' } }, required: ['dir', 'id'] },
    run: (a) => ops.deleteComment(a.dir, a.id),
  },
  {
    name: 'render_frame',
    description: 'Render the scene at t seconds and return it as a PNG image, to check a change visually.',
    inputSchema: { type: 'object', properties: { dir, t: { type: 'number' } }, required: ['dir', 't'] },
    run: async (a) => {
      const png = await ops.renderFrame(a.dir, { t: a.t });
      const data = fs.readFileSync(png).toString('base64');
      fs.rmSync(png, { force: true });
      return { content: [{ type: 'image', data, mimeType: 'image/png' }] };
    },
  },
  {
    name: 'export_video',
    description: 'Render the whole scene to export/<name>.mp4, .srt and .fcpxml (DaVinci Resolve timeline) in the scene folder.',
    inputSchema: { type: 'object', properties: { dir, fps: { type: 'number', enum: [24, 25, 30, 60] } }, required: ['dir'] },
    run: (a) => ops.exportVideo(a.dir, { fps: a.fps || 30 }),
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
      serverInfo: { name: 'akbun-edithtmlvideo', version: '0.1.0' },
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
  if (id === undefined) return undefined; // notifications need no answer
  throw Object.assign(new Error(`method not found: ${method}`), { code: -32601 });
}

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
