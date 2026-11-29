const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../src/lib.js');

test('video.html is the first entry looked for', () => {
  assert.deepEqual(lib.SCENE_FILES, ['video.html', 'render.html', 'index.html']);
});

test('frameCount rounds and never returns zero', () => {
  assert.equal(lib.frameCount(10, 30), 300);
  assert.equal(lib.frameCount(1.01, 30), 30);
  assert.equal(lib.frameCount(0, 30), 1);
});

test('toSrt numbers cues in time order and drops empty ones', () => {
  const srt = lib.toSrt([
    { start: 3, end: 6.5, text: 'second' },
    { start: 0, end: 3, text: 'first' },
    { start: 7, end: 7, text: 'zero length' },
    { start: 8, end: 9, text: '' },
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
  assert.equal(lib.fileUrl('/talk#1/a?.mp4'), 'file:///talk%231/a%3F.mp4');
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

test('comments are kept sorted by time and removable by id', () => {
  let list = lib.addComment([], { t: 5, rect: null, body: ' later ', now: new Date(2) });
  list = lib.addComment(list, { t: 1.23456, rect: { x: 1, y: 2, w: 3, h: 4 }, body: 'first', now: new Date(1) });
  assert.deepEqual(list.map((c) => [c.t, c.body]), [[1.235, 'first'], [5, 'later']]);
  assert.equal(lib.removeComment(list, list[0].id).length, 1);
  assert.deepEqual(lib.readComments(lib.commentsFile(list, { width: 1920, height: 1080 })), list);
  assert.deepEqual(lib.readComments(null), []);
});
