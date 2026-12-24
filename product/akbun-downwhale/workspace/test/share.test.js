// What chat apps show for a pasted link: they read index.html as it is sent and fetch the picture from it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = new URL('../src/', import.meta.url);
const SITE = 'https://downwhale.akbun.com/';
const head = readFileSync(new URL('index.html', src), 'utf8').split('</head>')[0];
const tags = Object.fromEntries([...head.matchAll(/<meta (?:property|name)="((?:og|twitter):[^"]+)" content="([^"]*)">/g)].map(([, key, value]) => [key, value]));

/** Width and height as they stand in the JPEG itself. */
function size(bytes) {
  for (let i = 2; i < bytes.length; i += 2 + bytes.readUInt16BE(i + 2)) if (bytes[i + 1] >= 0xc0 && bytes[i + 1] <= 0xc3) return [bytes.readUInt16BE(i + 7), bytes.readUInt16BE(i + 5)];
  return null;
}

test('a pasted link has a title, a text and a picture', () => {
  for (const key of ['og:type', 'og:site_name', 'og:title', 'og:description', 'og:image', 'og:image:alt', 'og:url', 'twitter:card']) assert.ok(tags[key], key);
  assert.equal(tags['og:url'], SITE);
  assert.ok(tags['og:title'].length <= 40 && tags['og:description'].length <= 110, 'chat apps cut it off');
});

test('the picture is there, under a whole address, and as large as it says', () => {
  assert.ok(tags['og:image'].startsWith(SITE));
  const bytes = readFileSync(new URL(tags['og:image'].slice(SITE.length), src));
  assert.deepEqual(size(bytes), [Number(tags['og:image:width']), Number(tags['og:image:height'])]);
  assert.ok(bytes.length < 300_000, `${bytes.length} bytes`);
});
