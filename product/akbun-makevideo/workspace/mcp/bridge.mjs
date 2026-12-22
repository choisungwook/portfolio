import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { readdir } from 'node:fs/promises';

const directory = path.join(os.homedir(), '.akbun-makevideo');
export const defaultSession = process.env.AKBUN_MAKEVIDEO_SESSION ?? 'default';
export function endpointFor(session) {
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(session)) throw new Error('Invalid session name');
  if (session === 'default') return process.env.AKBUN_MAKEVIDEO_SOCKET || path.join(directory, 'control.sock');
  return path.join(directory, 'control-' + session + '.sock');
}
export const socketPath = endpointFor(defaultSession);

export function forSession(call, session = defaultSession) {
  const endpoint = endpointFor(session);
  return call === request ? (method, args) => request(method, args, endpoint) : call;
}

export async function instances() {
  const entries = await readdir(directory, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const sessions = new Set(['default']);
  for (const entry of entries) {
    const match = /^control-([a-zA-Z0-9_-]{1,32})\.sock$/.exec(entry.name);
    if (entry.isSocket() && match) sessions.add(match[1]);
  }
  const results = await Promise.allSettled([...sessions].map(async session => {
    const result = await request('get_status', {}, endpointFor(session), 2500);
    return { ...result, session };
  }));
  return results.filter(r => r.status === 'fulfilled').map(r => r.value);
}

export function request(method, args = {}, endpoint = socketPath, timeout = 120_000) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(endpoint);
    let data = '';
    const finish = (error, result) => {
      socket.destroy();
      error ? reject(error) : resolve(result);
    };
    socket.setEncoding('utf8');
    socket.setTimeout(timeout, () => finish(new Error('Editor request timed out. Read get_project/render_status before retrying; the operation may have completed.')));
    socket.on('connect', () => socket.write(JSON.stringify({ method, args }) + '\n'));
    socket.on('error', (error) => finish(Object.assign(new Error(`Cannot reach akbun-makevideo. Open the MCP-enabled app first. ${error.message}`), { code: 'UNREACHABLE' })));
    socket.on('data', (chunk) => {
      data += chunk;
      if (data.length > 32 * 1024 * 1024) return finish(new Error('Editor response too large'));
      if (!data.includes('\n')) return;
      try {
        const response = JSON.parse(data.slice(0, data.indexOf('\n')));
        finish(response.error ? new Error(response.error) : null, response.result);
      } catch (error) { finish(error); }
    });
    socket.on('end', () => { if (!data.includes('\n')) finish(new Error('Editor disconnected before returning a result. Read state before retrying.')); });
  });
}
