// Fills the local KV with made-up videos, so the page can be worked on without an API key.
// There is no version for real data on purpose: the key exists only in Cloudflare.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CATEGORIES } from '../src/lib/categories.js';
import { fakeFetch } from '../test/fake-youtube.js';
import { collect, updateBoard } from '../worker/collect.js';
import { createYoutube } from '../worker/youtube.js';

const now = Date.now();
const youtube = createYoutube({ key: 'demo', fetch: fakeFetch(now) });

let board = null;
for (const { id, queries } of CATEGORIES) {
  board = updateBoard(board, id, await collect(youtube, { query: queries[0], searchDays: 7, now }), now);
}

const directory = mkdtempSync(join(tmpdir(), 'tubespike-'));
try {
  const file = join(directory, 'board.json');
  writeFileSync(file, JSON.stringify(board));
  execFileSync('npx', ['wrangler', 'kv', 'key', 'put', 'board', '--path', file, '--local', '--binding', 'BOARD'], {
    stdio: 'inherit',
  });
} finally {
  rmSync(directory, { recursive: true });
}
