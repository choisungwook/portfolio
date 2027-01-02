'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { clientGuide } = require('../mcp/edit-guide.cjs');

// A command the guide names and the editor lacks is a failed edit for whoever
// reads it, and one it leaves out is a feature nobody outside the app finds.
test('the editing guide names the commands the editor has', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src-tauri/crates/edit/src/command.rs'), 'utf8');
  const body = source.slice(source.indexOf('pub enum Command {'));
  const commands = [...body.slice(0, body.indexOf('\n}')).matchAll(/^    ([A-Z]\w+) \{/gm)]
    .map((match) => match[1][0].toLowerCase() + match[1].slice(1));
  // `{kind:...}` is what a layer holds, not a command.
  const named = new Set([...clientGuide.matchAll(/\b([a-z]\w+) \{(?!kind:)/g)].map((match) => match[1]));
  assert.ok(commands.length > 30);
  assert.deepStrictEqual([...named].filter((name) => !commands.includes(name)), []);
});
