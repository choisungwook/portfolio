#!/usr/bin/env node
// The web app: serves src/ on 127.0.0.1 and forwards signed requests to the
// emulator on the same machine. Mirrors src-tauri/src/commands.rs.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const lib = require('./src/lib.js');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'src');
const PORT = Number(process.env.PORT || 4597);
const MAX_BODY = 64 * 1024 * 1024;

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

// The emulator writes its CA and per-run keys here on start, and deletes
// them on a clean stop. EMULATOR_HOME overrides it for tests.
export const emulatorDir = (port) => path.join(process.env.EMULATOR_HOME || path.join(os.homedir(), '.aws', 'emulator'), String(port));

export function validPort(port) {
  const n = Number(port);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error(`Invalid port: ${port}`);
  return n;
}

// `aws-emulator -a off` writes no credentials file and serves any request, so
// a CA without credentials means auth is off and placeholder keys will do.
export const AUTH_OFF_KEYS = { accessKeyId: 'EMULATORAUTHOFF00000', secretAccessKey: 'auth-off' };

export function identity(port) {
  const dir = emulatorDir(validPort(port));
  let region = 'us-east-1';
  try { region = lib.parseIni(fs.readFileSync(path.join(dir, 'config'), 'utf8')).default?.region || region; } catch {}
  const base = { region, endpoint: `https://127.0.0.1:${port}` };
  let credsText;
  try {
    credsText = fs.readFileSync(path.join(dir, 'emulator_credentials'), 'utf8');
  } catch {
    if (fs.existsSync(path.join(dir, 'ca.pem'))) return { ...AUTH_OFF_KEYS, ...base, auth: 'off' };
    // Messages reach the screen, so they name the path relative to home, never the home itself.
    throw new Error(`No emulator on port ${port}: ~/.aws/emulator/${port}/ca.pem does not exist. Start the emulator first.`);
  }
  const creds = lib.parseIni(credsText).default || {};
  return { accessKeyId: creds.aws_access_key_id, secretAccessKey: creds.aws_secret_access_key, ...base, auth: 'on' };
}

// Forwards one already-signed request to the emulator the user set: an IP
// literal or localhost, never a hostname, verified against the emulator's CA.
export function send({ host = '127.0.0.1', port, method, path: p, headers, body }) {
  port = validPort(port);
  if (!lib.validHost(host)) throw new Error(`Invalid host: ${host}`);
  if (typeof p !== 'string' || p[0] !== '/') throw new Error('path must start with /');
  const caFile = path.join(emulatorDir(port), 'ca.pem');
  // Read per request: the emulator makes a new CA on every start.
  // Without it the request would fall back to the system trust store; refuse, as the desktop app does.
  if (!fs.existsSync(caFile)) throw new Error(`No emulator on port ${port}: ~/.aws/emulator/${port}/ca.pem does not exist. Start the emulator first.`);
  const ca = fs.readFileSync(caFile);
  const payload = Buffer.from(body || '', 'base64');
  return new Promise((resolve, reject) => {
    const req = https.request(
      { host, port, method, path: p, headers: { ...headers, 'content-length': payload.length }, ca },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('base64') }));
      },
    );
    req.on('error', (err) => reject(new Error(`Emulator on ${lib.hostPort(host, port)} unreachable: ${err.message}`)));
    req.end(payload);
  });
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('Request too large')); req.destroy(); }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}')); } catch (e) { reject(e); }
    });
  });
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const reply = (status, data) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    // A DNS-rebound name would carry its own Host; refuse anything but ours.
    const port = req.socket.localPort;
    if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) return reply(403, { error: 'Forbidden host' });
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.pathname.startsWith('/api/')) {
      if (req.method !== 'POST' || req.headers['x-akbun-console'] !== '1') return reply(403, { error: 'Forbidden' });
      try {
        const body = await readJson(req);
        if (url.pathname === '/api/identity') return reply(200, identity(body.port));
        if (url.pathname === '/api/send') return reply(200, await send(body));
        return reply(404, { error: 'Not found' });
      } catch (err) {
        return reply(502, { error: err.message });
      }
    }

    let file;
    try {
      file = path.join(ROOT, path.normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
    } catch {
      return reply(400, { error: 'Bad path' }); // malformed percent-encoding, e.g. /%E0
    }
    if (!file.startsWith(ROOT + path.sep)) return reply(403, { error: 'Forbidden' });
    fs.readFile(file, (err, data) => {
      if (err) return reply(404, { error: 'Not found' });
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(data);
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createServer().listen(PORT, '127.0.0.1', () => console.log(`akbun-aws-emulator-console: http://127.0.0.1:${PORT}`));
}
