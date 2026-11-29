// Web app: serves the page and one scene folder on 127.0.0.1 and answers the
// same calls the desktop app answers through Tauri commands.
//
//   node server.mjs <scene folder> [--port 5180]
//
// Needs ffmpeg on PATH for export. Node standard library only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const lib = require('./src/lib.js');
const here = path.dirname(fileURLToPath(import.meta.url));
const pageDir = path.join(here, 'src');
const bridge = fs.readFileSync(path.join(pageDir, 'bridge.js'), 'utf8');

const args = process.argv.slice(2);
const portAt = args.indexOf('--port');
const port = portAt >= 0 ? Number(args[portAt + 1]) : 5180;
const sceneArg = args.find((a, i) => !a.startsWith('--') && !(portAt >= 0 && i === portAt + 1));
if (!sceneArg) {
  console.error('usage: node server.mjs <scene folder> [--port 5180]');
  process.exit(1);
}
const sceneDir = path.resolve(sceneArg);
const SCENE_FILES = ['render.html', 'index.html'];
const entryName = SCENE_FILES.find((f) => fs.existsSync(path.join(sceneDir, f)));
if (!entryName) {
  console.error(`no ${SCENE_FILES.join(' or ')} in ${sceneDir}`);
  process.exit(1);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.otf': 'font/otf', '.webp': 'image/webp', '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
};

function inside(root, rel) {
  const full = path.resolve(root, '.' + path.sep + rel);
  return full === root || full.startsWith(root + path.sep) ? full : null;
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function serveFile(res, root, rel, injectBridge) {
  const full = inside(root, rel);
  if (!full || !fs.existsSync(full) || !fs.statSync(full).isFile()) return send(res, 404, { error: 'not found' });
  const ext = path.extname(full).toLowerCase();
  let body = fs.readFileSync(full);
  if (injectBridge && ext === '.html') body = body.toString('utf8') + `\n<script>${bridge}</script>\n`;
  send(res, 200, body, TYPES[ext] || 'application/octet-stream');
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

// One export at a time: ffmpeg reads raw rgba frames on stdin.
let job = null;

function exportPaths() {
  const out = path.join(sceneDir, 'export');
  const base = path.basename(sceneDir);
  return { dir: out, video: path.join(out, base + '.mp4'), srt: path.join(out, base + '.srt'), fcpxml: path.join(out, base + '.fcpxml') };
}

function startExport({ fps, width, height }) {
  if (job) job.child.kill('SIGKILL');
  const paths = exportPaths();
  fs.mkdirSync(paths.dir, { recursive: true });
  const child = spawn('ffmpeg', lib.ffmpegArgs({ fps, width, height, out: paths.video }), { stdio: ['pipe', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
  const done = new Promise((resolve) => {
    child.on('error', (err) => resolve({ code: -1, error: err.code === 'ENOENT' ? 'ffmpeg was not found on PATH' : err.message }));
    child.on('close', (code) => resolve({ code, error: stderr.trim() }));
  });
  child.stdin.on('error', () => {}); // surfaces through done instead
  job = { child, done, paths, frameBytes: width * height * 4 };
  return { video: paths.video, srt: paths.srt, fcpxml: paths.fcpxml };
}

function writeFrame(buf) {
  if (!job) throw new Error('no export in progress');
  if (buf.length !== job.frameBytes) throw new Error(`frame is ${buf.length} bytes, expected ${job.frameBytes}`);
  return new Promise((resolve, reject) => {
    job.child.stdin.write(buf, (err) => (err ? reject(new Error('ffmpeg stopped reading frames')) : resolve()));
  });
}

async function finishExport({ srt, fcpxml }) {
  if (!job) throw new Error('no export in progress');
  const { child, done, paths } = job;
  child.stdin.end();
  const result = await done;
  job = null;
  if (result.code !== 0) throw new Error(result.error || `ffmpeg exited with ${result.code}`);
  if (srt) fs.writeFileSync(paths.srt, srt); else fs.rmSync(paths.srt, { force: true });
  fs.writeFileSync(paths.fcpxml, fcpxml);
  return { video: paths.video, srt: srt ? paths.srt : null, fcpxml: paths.fcpxml };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = decodeURIComponent(url.pathname);
  try {
    if (req.method === 'GET' && p === '/api/project') {
      const file = path.join(sceneDir, 'comments.json');
      const comments = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
      return send(res, 200, { dir: sceneDir, entry: path.join(sceneDir, entryName), entryName, name: path.basename(sceneDir), comments });
    }
    if (req.method === 'PUT' && p === '/api/comments') {
      const file = JSON.parse((await readBody(req)).toString('utf8'));
      fs.writeFileSync(path.join(sceneDir, 'comments.json'), JSON.stringify(file, null, 2) + '\n');
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && p === '/api/export/start') return send(res, 200, startExport(JSON.parse(await readBody(req))));
    if (req.method === 'POST' && p === '/api/export/frame') { await writeFrame(await readBody(req)); return send(res, 200, { ok: true }); }
    if (req.method === 'POST' && p === '/api/export/finish') return send(res, 200, await finishExport(JSON.parse(await readBody(req))));
    if (req.method === 'POST' && p === '/api/export/cancel') {
      if (job) { job.child.kill('SIGKILL'); job = null; }
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && p.startsWith('/scene/')) return serveFile(res, sceneDir, p.slice('/scene/'.length), true);
    if (req.method === 'GET') return serveFile(res, pageDir, p === '/' ? 'index.html' : p.slice(1), false);
    send(res, 405, { error: 'method not allowed' });
  } catch (err) {
    send(res, 500, { error: err.message });
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`akbun-edithtmlvideo: http://127.0.0.1:${port}/  scene: ${path.join(sceneDir, entryName)}`);
});
