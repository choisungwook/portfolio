// Static server for src/. No dependency; a module page cannot run from file://.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url)).slice(0, -1);
const root = join(here, 'src');
const port = Number(process.env.PORT ?? 4319);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
};

createServer(async (req, res) => {
  try {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    // The character sheet is a tool for development. Only src/ is uploaded.
    const base = path.startsWith(`${sep}testkit${sep}`) ? here : root;
    const file = join(base, path.endsWith(sep) ? join(path, 'index.html') : path);
    if (!file.startsWith(base + sep)) throw new Error('outside root');
    const body = await readFile(file);
    res.writeHead(200, {
      'content-type': types[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
