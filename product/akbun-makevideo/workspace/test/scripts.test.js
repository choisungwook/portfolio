'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

test('page source files stay below the module boundary limit', () => {
  const sourceDir = path.join(__dirname, '..', 'src');
  const oversized = fs.readdirSync(sourceDir)
    .filter((name) => name.endsWith('.js') || name.endsWith('.css'))
    .map((name) => ({
      name,
      lines: fs.readFileSync(path.join(sourceDir, name), 'utf8').split('\n').length - 1,
    }))
    .filter((file) => file.lines > 1000);

  assert.deepStrictEqual(oversized, []);
});

// Each file is a classic script reached through its one global. A file left out
// of the page, loaded too late, or declaring a name another one has is a
// TypeError on the first frame and a dead page.
test('the page loads every script, in an order that works, without clashing names', () => {
  const sourceDir = path.join(__dirname, '..', 'src');
  const page = fs.readFileSync(path.join(sourceDir, 'index.html'), 'utf8');
  const loaded = [...page.matchAll(/<script src="([^"]+)"><\/script>/g)].map((match) => match[1]);
  const sources = fs.readdirSync(sourceDir).filter((name) => name.endsWith('.js'));
  assert.deepStrictEqual([...loaded].sort(), sources.sort());

  // renderer.js starts the page, so it comes last and is the one that needs it.
  assert.strictEqual(loaded.pop(), 'renderer.js');
  const context = vm.createContext({});
  context.window = context;
  // api.js stops on purpose when there is no app behind the page.
  for (const name of loaded.filter((each) => each !== 'api.js')) {
    const file = path.join(sourceDir, name);
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  }
  const renderer = fs.readFileSync(path.join(sourceDir, 'renderer.js'), 'utf8');
  const wanted = new Set([...renderer.matchAll(/\b(\w+Lib)\b/g)].map((match) => match[1]));
  assert.ok(wanted.size > 0);
  assert.deepStrictEqual([...wanted].filter((name) => !context[name]), []);
});
