// What the CLI and the MCP server can do. Comments are plain file edits on
// comments.json; rendering runs the desktop app headless, because a shot
// needs a real browser engine and the app already carries one.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const lib = require('../src/lib.js');
const here = path.dirname(fileURLToPath(import.meta.url));

function shotDir(dir) {
  const full = path.resolve(dir);
  const names = fs.existsSync(full) ? fs.readdirSync(full).filter((f) => lib.SHOT_RE.test(f)) : [];
  if (!names.length) throw new Error(`no sNN.html shots in ${full}`);
  let order = null;
  try { order = JSON.parse(fs.readFileSync(path.join(full, 'shots.json'), 'utf8')); } catch {}
  return { dir: full, shots: lib.shotOrder(names, order) };
}

function readFile(dir) {
  const file = path.join(dir, 'comments.json');
  if (!fs.existsSync(file)) return lib.commentsFile([]);
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(value) ? lib.commentsFile(value) : value;
}

function writeFile(dir, file) {
  fs.writeFileSync(path.join(dir, 'comments.json'), JSON.stringify(file, null, 2) + '\n');
}

// The installed app, a dev build next to this file, or AKBUN_EDITHTMLVIDEO_BIN.
export function findApp() {
  const name = process.platform === 'win32' ? 'akbun-edithtmlvideo.exe' : 'akbun-edithtmlvideo';
  const candidates = [
    process.env.AKBUN_EDITHTMLVIDEO_BIN,
    process.platform === 'darwin' && '/Applications/akbun-edithtmlvideo.app/Contents/MacOS/akbun-edithtmlvideo',
    process.platform === 'darwin' && path.join(os.homedir(), 'Applications/akbun-edithtmlvideo.app/Contents/MacOS/akbun-edithtmlvideo'),
    process.platform === 'win32' && process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'akbun-edithtmlvideo', name),
    path.join(here, '..', 'src-tauri/target/release/bundle/macos/akbun-edithtmlvideo.app/Contents/MacOS/akbun-edithtmlvideo'),
    path.join(here, '..', 'src-tauri/target/release', name),
  ].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error('akbun-edithtmlvideo app not found. Install it, or set AKBUN_EDITHTMLVIDEO_BIN to its executable.');
  return found;
}

// The app writes its result line to stdout and to AKBUN_EDITHTMLVIDEO_RESULT;
// the file is what works on Windows, where the release build has no console.
function runApp(args, timeoutMs = 10 * 60 * 1000) {
  const resultFile = path.join(os.tmpdir(), `akbun-edithtmlvideo-result-${process.pid}-${Date.now()}.txt`);
  const readResult = () => {
    try {
      const text = fs.readFileSync(resultFile, 'utf8').trim();
      fs.rmSync(resultFile, { force: true });
      return text;
    } catch {
      return '';
    }
  };
  return new Promise((resolve, reject) => {
    const child = spawn(findApp(), args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, AKBUN_EDITHTMLVIDEO_RESULT: resultFile },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    const timer = setTimeout(() => { child.kill(); reject(new Error('timed out')); }, timeoutMs);
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const result = readResult();
      if (code === 0) resolve(result || out.trim().split('\n').pop());
      else reject(new Error(result || err.trim().split('\n').pop() || `app exited with ${code}`));
    });
  });
}

// Shots in play order with their length and narration cues, as the app sees them.
export function info(dir) {
  const s = shotDir(dir);
  const exportDir = path.join(s.dir, 'export');
  const outputs = fs.existsSync(exportDir) ? fs.readdirSync(exportDir).map((f) => path.join(exportDir, f)) : [];
  const shots = s.shots.map((name) => {
    const { len, cue, say } = lib.parseShot(fs.readFileSync(path.join(s.dir, name), 'utf8'));
    return { name, len, cue, say };
  });
  return { dir: s.dir, shots, total: lib.timeline(shots).total, comments: readFile(s.dir).comments.length, outputs };
}

export function listComments(dir) {
  return readFile(shotDir(dir).dir);
}

export function addComment(dir, { shot, t, rect = null, body }) {
  const { dir: d, shots } = shotDir(dir);
  if (!shots.includes(shot)) throw new Error(`shot must be one of ${shots.join(', ')}`);
  if (typeof t !== 'number' || !(t >= 0)) throw new Error('t must be seconds >= 0');
  if (!body || !String(body).trim()) throw new Error('body is required');
  if (rect && !['x', 'y', 'w', 'h'].every((k) => Number.isFinite(rect[k]))) throw new Error('rect needs numeric x, y, w, h');
  const file = readFile(d);
  const comments = lib.addComment(file.comments, { shot, t, rect, body: String(body) });
  writeFile(d, { ...file, comments });
  return comments.find((c) => !file.comments.some((o) => o.id === c.id));
}

export function deleteComment(dir, id) {
  const { dir: d } = shotDir(dir);
  const file = readFile(d);
  const comments = lib.removeComment(file.comments, id);
  if (comments.length === file.comments.length) throw new Error(`no comment ${id}`);
  writeFile(d, { ...file, comments });
  return { deleted: id, remaining: comments.length };
}

export async function exportVideo(dir, { fps = 30 } = {}) {
  if (![24, 25, 30, 60].includes(fps)) throw new Error('fps must be 24, 25, 30 or 60');
  const { dir: d } = shotDir(dir);
  await runApp(['--export', '--fps', String(fps), d]);
  return info(d).outputs;
}

export async function renderFrame(dir, { shot, t, out }) {
  const { dir: d, shots } = shotDir(dir);
  const name = shot || shots[0];
  if (!shots.includes(name)) throw new Error(`shot must be one of ${shots.join(', ')}`);
  const target = path.resolve(out || path.join(os.tmpdir(), `akbun-edithtmlvideo-${process.pid}-${Date.now()}.png`));
  await runApp(['--shot', name, '--frame', String(t), '--out', target, d], 2 * 60 * 1000);
  return target;
}
