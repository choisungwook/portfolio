const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../src/lib.js');

const SHOT = `<!doctype html>
<html><head><meta charset="utf-8"></head><body>
<script src="figure.js"></script>
<script>
// it's a comment with "quotes" in it
const { C, seg, block, code } = FIG;
const CUE = [0, 3.5, 8, 15];
const LEN = 20;
const SAY = [
  "first line",
  "it's \\"second\\""
];

FIG.shot(LEN, t => {
  block(260, 470, 'Client', { state: 'on' });
  code(200, 380, t > 3 ? 'GET /a' : 'GET /b');
  code(200, 420, 'GET /a');
  ['x y'].forEach(s => code(1, 2, s.replace(/ /g, '\\u00a0')));
});
</script>
</body></html>
`;

test('shot names and order: shots.json first, the rest by number', () => {
  assert.ok(lib.SHOT_RE.test('s01.html') && lib.SHOT_RE.test('s03b.html') && !lib.SHOT_RE.test('figure.js') && !lib.SHOT_RE.test('index.html'));
  assert.ok(lib.WRITABLE_RE.test('comments.json') && !lib.WRITABLE_RE.test('../s01.html') && !lib.WRITABLE_RE.test('figure.js'));
  assert.deepEqual(lib.shotOrder(['s10.html', 's2.html', 's01.html'], null), ['s01.html', 's2.html', 's10.html']);
  assert.deepEqual(lib.shotOrder(['s01.html', 's02.html', 's03.html'], { order: ['s03.html', 'gone.html', 's01.html'] }), ['s03.html', 's01.html', 's02.html']);
});

test('parseShot reads CUE, LEN and SAY', () => {
  assert.deepEqual(lib.parseShot(SHOT), { cue: [0, 3.5, 8, 15], len: 20, say: ['first line', 'it\'s "second"'] });
  assert.deepEqual(lib.parseShot('<script>FIG.shot(5, t => {})</script>'), { cue: null, len: null, say: null });
});

test('setCue, setLen and setSay rewrite only their line and round-trip', () => {
  let s = lib.setCue(SHOT, [0, 4.25, 8.123, 15]);
  s = lib.setLen(s, 22.5);
  s = lib.setSay(s, ['one', 'two "2"']);
  assert.deepEqual(lib.parseShot(s), { cue: [0, 4.25, 8.12, 15], len: 22.5, say: ['one', 'two "2"'] });
  assert.equal(s.replace(/const (CUE|LEN|SAY)[^;]*;/g, ''), SHOT.replace(/const (CUE|LEN|SAY)[^;]*;/g, ''));
  const noSay = SHOT.replace(/const SAY = \[[\s\S]*?\];\n/, '');
  assert.deepEqual(lib.parseShot(lib.setSay(noSay, ['a'])).say, ['a']);
  assert.throws(() => lib.setSay('const LEN = 5;\nconst SAY = ["a", // c\n];', ['x']));
  assert.throws(() => lib.setCue('<script></script>', [0]), /no `const CUE/);
});

test('literals skip comments and know their line', () => {
  const vals = lib.literals(SHOT).map((l) => l.value);
  assert.ok(!vals.includes('quotes') && !vals.includes('s a comment with '));
  assert.ok(vals.includes('Client') && vals.includes('first line'));
  assert.equal(lib.literals(SHOT).find((l) => l.value === 'Client').line, 15);
});

test('replaceLiteral edits the one string that drew the text', () => {
  const s = lib.replaceLiteral(SHOT, 'Client', "Cli'ent");
  assert.match(s, /block\(260, 470, 'Cli\\'ent'/);
  // the same text twice: the drawing line decides, otherwise it refuses
  assert.throws(() => lib.replaceLiteral(SHOT, 'GET /a', 'x'), /2 times/);
  const byLine = lib.replaceLiteral(SHOT, 'GET /a', 'GET /c', 17);
  assert.match(byLine, /code\(200, 420, 'GET \/c'\)/);
  assert.match(byLine, /t > 3 \? 'GET \/a'/);
  // a no-break space on screen matches a plain space in the source
  assert.match(lib.replaceLiteral(SHOT, 'x\u00a0y', 'x z'), /\['x z'\]/);
  assert.throws(() => lib.replaceLiteral(SHOT, 'not there', 'x'), /not written as a plain string/);
});

test('timeline lays shots end to end and locate maps back', () => {
  const tl = lib.timeline([{ name: 'a', len: 10 }, { name: 'b', len: 5 }, { name: 'c', len: null }]);
  assert.deepEqual(tl.items.map((s) => s.start), [0, 10, 15]);
  assert.equal(tl.total, 25);
  assert.deepEqual(lib.locate(tl, 12), { index: 1, t: 2 });
  assert.deepEqual(lib.locate(tl, 99), { index: 2, t: 10 });
  assert.deepEqual(lib.locate(lib.timeline([]), 3), { index: -1, t: 0 });
});

test('captions run from each CUE to the next and shift by the shot start', () => {
  const tl = lib.timeline([
    { name: 'a', len: 10, cue: [0, 4], say: ['one', 'two'] },
    { name: 'b', len: 6, cue: [1], say: ['three'] },
    { name: 'c', len: 3, cue: [0], say: null },
  ]);
  assert.deepEqual(lib.captions(tl), [
    { start: 0, end: 4, text: 'one' }, { start: 4, end: 10, text: 'two' }, { start: 11, end: 16, text: 'three' },
  ]);
  assert.equal(lib.toSrt(lib.captions(tl)).split('\n\n').length, 3);
});

test('moveCue keeps order and bounds; clampLen keeps the last line', () => {
  assert.deepEqual(lib.moveCue([0, 3, 8], 1, 9, 20), [0, 7.9, 8]);
  assert.deepEqual(lib.moveCue([0, 3, 8], 1, -5, 20), [0, 0.1, 8]);
  assert.deepEqual(lib.moveCue([0, 3, 8], 2, 30, 20), [0, 3, 19.9]);
  assert.equal(lib.clampLen(5, [0, 8]), 8.5);
  assert.equal(lib.clampLen(12.34, [0, 8]), 12.3);
});

test('duplicateName and move', () => {
  assert.equal(lib.duplicateName('s03.html', ['s03.html']), 's03b.html');
  assert.equal(lib.duplicateName('s03b.html', ['s03.html', 's03b.html']), 's03c.html');
  assert.equal(lib.duplicateName('s12-intro.html', ['s12-intro.html']), 's12-introb.html');
  assert.deepEqual(lib.move(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(lib.move(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
});

test('exportName uses the episode folder for fig/', () => {
  assert.equal(lib.exportName('/m/2026-12-05-aws/fig'), '2026-12-05-aws');
  assert.equal(lib.exportName('C:\\m\\ep\\fig\\'), 'ep');
  assert.equal(lib.exportName('/m/shots'), 'shots');
});

test('frameCount rounds and never returns zero', () => {
  assert.equal(lib.frameCount(10, 30), 300);
  assert.equal(lib.frameCount(0, 30), 1);
});

test('toSrt numbers cues in time order and drops empty ones', () => {
  const srt = lib.toSrt([
    { start: 3, end: 6.5, text: 'second' }, { start: 0, end: 3, text: 'first' },
    { start: 7, end: 7, text: 'zero length' }, { start: 8, end: 9, text: '' },
  ]);
  assert.equal(srt, '1\n00:00:00,000 --> 00:00:03,000\nfirst\n\n2\n00:00:03,000 --> 00:00:06,500\nsecond\n');
  assert.equal(lib.srtTime(3723.5), '01:02:03,500');
});

test('toFcpxml uses exact frame durations and a file URL', () => {
  const xml = lib.toFcpxml({ name: 'a&b', fps: 30, frames: 300, width: 1920, height: 1080, mediaPath: '/x y/a.mp4' });
  assert.match(xml, /frameDuration="1\/30s"/);
  assert.match(xml, /duration="300\/30s"/);
  assert.match(xml, /src="file:\/\/\/x%20y\/a.mp4"/);
  assert.match(xml, /name="a&amp;b"/);
  assert.equal(lib.fileUrl('C:\\v\\a.mp4'), 'file:///C:/v/a.mp4');
});

test('ffmpegArgs pipes rgba in and writes yuv420p h264', () => {
  const a = lib.ffmpegArgs({ fps: 30, width: 1920, height: 1080, out: 'o.mp4' }).join(' ');
  assert.match(a, /-f rawvideo -pix_fmt rgba -s 1920x1080 -r 30 -i -/);
  assert.match(a, /-c:v libx264 .* -pix_fmt yuv420p .*o\.mp4$/);
});

test('normalizeRect maps a drag in any direction to scene pixels, clamped', () => {
  assert.deepEqual(lib.normalizeRect({ x: 100, y: 60 }, { x: 50, y: 10 }, 0.5, 1920, 1080), { x: 100, y: 20, w: 100, h: 100 });
  assert.deepEqual(lib.normalizeRect({ x: -10, y: 0 }, { x: 2000, y: 600 }, 1, 1920, 1080), { x: 0, y: 0, w: 1920, h: 600 });
});

test('comments carry their shot, sort by shot then time, and are removable', () => {
  let list = lib.addComment([], { shot: 's03.html', t: 1, rect: null, body: ' later ', now: new Date(2) });
  list = lib.addComment(list, { shot: 's01.html', t: 5.23456, rect: { x: 1, y: 2, w: 3, h: 4 }, body: 'first', now: new Date(1) });
  assert.deepEqual(list.map((c) => [c.shot, c.t, c.body]), [['s01.html', 5.235, 'first'], ['s03.html', 1, 'later']]);
  assert.equal(lib.removeComment(list, list[0].id).length, 1);
  assert.deepEqual(lib.readComments(lib.commentsFile(list)), list);
  assert.deepEqual(lib.readComments(null), []);
});
