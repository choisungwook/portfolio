// Web app: serves the page and one shot folder on 127.0.0.1 and answers the
// same calls the desktop app answers through Tauri commands.
//
//   node server.mjs <shot folder> [--port 5180]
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

const args = process.argv.slice(2);
const portAt = args.indexOf('--port');
const port = portAt >= 0 ? Number(args[portAt + 1]) : 5180;
const dirArg = args.find((a, i) => !a.startsWith('--') && !(portAt >= 0 && i === portAt + 1));
if (!dirArg) {
  console.error('usage: node server.mjs <shot folder> [--port 5180]');
  process.exit(1);
}
const shotDir = path.resolve(dirArg);
if (!fs.existsSync(shotDir) || !fs.readdirSync(shotDir).some((f) => lib.SHOT_RE.test(f))) {
  console.error(`no sNN.html shots in ${shotDir}`);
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
  if (injectBridge && ext === '.html') body = body.toString('utf8') + `\n<script>${fs.readFileSync(path.join(pageDir, 'bridge.js'), 'utf8')}</script>\n`;
  send(res, 200, body, TYPES[ext] || 'application/octet-stream');
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

const readJson = (name) => {
  const file = path.join(shotDir, name);
  try { return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null; } catch { return null; }
};

function project() {
  const files = fs.readdirSync(shotDir).filter((f) => lib.SHOT_RE.test(f))
    .map((name) => ({ name, text: fs.readFileSync(path.join(shotDir, name), 'utf8') }));
  return { dir: shotDir, name: lib.exportName(shotDir), files, order: readJson('shots.json'), comments: readJson('comments.json') };
}

function writable(name) {
  if (typeof name !== 'string' || !lib.WRITABLE_RE.test(name)) throw new Error(`may not write ${name}`);
  return path.join(shotDir, name);
}

// One export at a time: ffmpeg reads raw rgba frames on stdin.
let job = null;

function exportPaths() {
  const out = path.join(shotDir, 'export');
  const base = lib.exportName(shotDir);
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
    // A JSON content type makes a cross-site write need a CORS preflight, which this server never grants.
    if (req.method !== 'GET' && p.startsWith('/api/') && p !== '/api/export/frame' && !String(req.headers['content-type']).startsWith('application/json')) {
      return send(res, 415, { error: 'application/json required' });
    }
    if (req.method === 'GET' && p === '/api/project') return send(res, 200, project());
    if (req.method === 'PUT' && p === '/api/file') {
      const { name, text } = JSON.parse((await readBody(req)).toString('utf8'));
      fs.writeFileSync(writable(name), text);
      return send(res, 200, { ok: true });
    }
    // Deleting a shot moves it to .trash/ in the folder, never unlinks it.
    if (req.method === 'POST' && p === '/api/trash') {
      const { name } = JSON.parse((await readBody(req)).toString('utf8'));
      const from = writable(name);
      fs.mkdirSync(path.join(shotDir, '.trash'), { recursive: true });
      fs.renameSync(from, path.join(shotDir, '.trash', `${Date.now()}-${name}`));
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && p === '/api/export/start') return send(res, 200, startExport(JSON.parse(await readBody(req))));
    if (req.method === 'POST' && p === '/api/export/frame') { await writeFrame(await readBody(req)); return send(res, 200, { ok: true }); }
    if (req.method === 'POST' && p === '/api/export/finish') return send(res, 200, await finishExport(JSON.parse(await readBody(req))));
    if (req.method === 'POST' && p === '/api/export/cancel') {
      if (job) { job.child.kill('SIGKILL'); job = null; }
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && p.startsWith('/shot/')) return serveFile(res, shotDir, p.slice('/shot/'.length), true);
    if (req.method === 'GET') return serveFile(res, pageDir, p === '/' ? 'index.html' : p.slice(1), false);
    send(res, 405, { error: 'method not allowed' });
  } catch (err) {
    send(res, 500, { error: err.message });
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`akbun-edithtmlvideo: http://127.0.0.1:${port}/  shots: ${shotDir}`);
});
