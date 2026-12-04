// The release workflow puts release-notes/<version>.md at the top of the
// GitHub release, so a version bump without its notes fails here first.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const version = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).version;
const dir = new URL('../release-notes/', import.meta.url);

test(`release-notes/${version}.md exists and names the emulator release`, () => {
  const notes = fs.readFileSync(new URL(`${version}.md`, dir), 'utf8');
  assert.match(notes, /^## /m);
  assert.match(notes, /AWS Emulator v\d+\.\d+\.\d+/);
});

test('every notes file is listed in release-notes/README.md', () => {
  const index = fs.readFileSync(new URL('README.md', dir), 'utf8');
  for (const f of fs.readdirSync(dir).filter((f) => /^\d+\.\d+\.\d+\.md$/.test(f))) assert.ok(index.includes(`(${f})`), f);
});
