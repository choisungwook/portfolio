// What chat apps show for a pasted link: they read the page as it is sent and fetch the picture from it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import config from '../astro.config.mjs';

const page = readFileSync(new URL('../src/layouts/Page.astro', import.meta.url), 'utf8');

test('a pasted link has a title, a text and a picture under a whole address', () => {
  for (const key of ['og:type', 'og:site_name', 'og:title', 'og:description', 'og:image', 'og:image:alt', 'og:url', 'twitter:card']) assert.match(page, new RegExp(`(property|name)="${key}" content=("[^"]+"|\\{[^}]+\\})`), key);
  // Whole addresses, of the page that is shown and not always of the first one.
  for (const key of ['og:url', 'og:image']) assert.match(page, new RegExp(`"${key}" content=\\{new URL\\([^)]+, Astro\\.site\\)\\}`), key);
  assert.match(page, /"og:url" content=\{new URL\(Astro\.url\.pathname,/);
  assert.equal(config.site, JSON.parse(readFileSync(new URL('../wrangler.json', import.meta.url), 'utf8')).routes.map((r) => `https://${r.pattern}`)[0]);
});

test('the picture is there and as large as the page says', () => {
  const [, path] = page.match(/new URL\('(\/[^']+)', Astro\.site\)/);
  const png = readFileSync(new URL(`../public${path}`, import.meta.url));
  const said = ['width', 'height'].map((side) => Number(page.match(`og:image:${side}" content="(\\d+)"`)[1]));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], said);
  assert.ok(png.length < 300_000);
});
