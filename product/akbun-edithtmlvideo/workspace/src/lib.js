// Pure logic shared by the page, server.mjs and the node tests.
(function () {
  const STILL_SECONDS = 5;
  // Entry files of a scene folder, first match wins. An edit folder from
  // akbun-edit-deck-motion holds render.html (one still per step) and
  // video.html (the timed scene), so video.html comes first.
  const SCENE_FILES = ['video.html', 'render.html', 'index.html'];

  function frameCount(duration, fps) {
    return Math.max(1, Math.round(duration * fps));
  }

  function pad(n, width) {
    return String(n).padStart(width, '0');
  }

  // 3723.5 -> "01:02:03,500"
  function srtTime(sec) {
    const ms = Math.max(0, Math.round(sec * 1000));
    return `${pad(Math.floor(ms / 3600000), 2)}:${pad(Math.floor(ms / 60000) % 60, 2)}:${pad(Math.floor(ms / 1000) % 60, 2)},${pad(ms % 1000, 3)}`;
  }

  function toSrt(captions) {
    return captions
      .filter((c) => c && c.text && c.end > c.start)
      .sort((a, b) => a.start - b.start)
      .map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`)
      .join('\n');
  }

  function escapeXml(s) {
    return String(s).replace(/[<>&'"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[ch]);
  }

  // "/a b/v.mp4" -> "file:///a%20b/v.mp4", "C:\\x\\v.mp4" -> "file:///C:/x/v.mp4"
  function fileUrl(path) {
    let p = path.replace(/\\/g, '/');
    if (!p.startsWith('/')) p = '/' + p;
    return 'file://' + p.split('/').map((seg) => (/^[A-Za-z]:$/.test(seg) ? seg : encodeURIComponent(seg))).join('/');
  }

  // FCPXML 1.9 with the rendered mp4 as one clip on a sequence of the same
  // length. DaVinci Resolve imports it with File > Import > Timeline. Captions
  // go in the separate .srt, which Resolve imports onto a subtitle track.
  function toFcpxml({ name, fps, frames, width, height, mediaPath }) {
    const fd = `1/${fps}s`;
    const dur = `${frames}/${fps}s`;
    const n = escapeXml(name);
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.9">
  <resources>
    <format id="r1" frameDuration="${fd}" width="${width}" height="${height}"/>
    <asset id="r2" name="${n}" start="0s" duration="${dur}" hasVideo="1" videoSources="1" format="r1">
      <media-rep kind="original-media" src="${escapeXml(fileUrl(mediaPath))}"/>
    </asset>
  </resources>
  <library>
    <event name="akbun-edithtmlvideo">
      <project name="${n}">
        <sequence format="r1" duration="${dur}" tcStart="0s" tcFormat="NDF">
          <spine>
            <asset-clip ref="r2" name="${n}" offset="0s" start="0s" duration="${dur}" format="r1"/>
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`;
  }

  // The rgba pipe the frames go through. server.mjs uses this; the Rust side
  // keeps the same list in crates/core.
  function ffmpegArgs({ fps, width, height, out }) {
    return [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', String(fps), '-i', '-',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart', out,
    ];
  }

  // Two drag corners in preview pixels -> a rect in scene pixels.
  function normalizeRect(a, b, scale, width, height) {
    const clamp = (v, max) => Math.min(Math.max(v, 0), max);
    const x1 = clamp(Math.min(a.x, b.x) / scale, width);
    const y1 = clamp(Math.min(a.y, b.y) / scale, height);
    const x2 = clamp(Math.max(a.x, b.x) / scale, width);
    const y2 = clamp(Math.max(a.y, b.y) / scale, height);
    return { x: Math.round(x1), y: Math.round(y1), w: Math.round(x2 - x1), h: Math.round(y2 - y1) };
  }

  function addComment(list, { t, rect, body, now = new Date() }) {
    const id = `c${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const next = list.concat({ id, t: Math.round(t * 1000) / 1000, rect, body: body.trim(), createdAt: now.toISOString() });
    return next.sort((a, b) => a.t - b.t);
  }

  function removeComment(list, id) {
    return list.filter((c) => c.id !== id);
  }

  // comments.json shape: { version, comments: [...] }. Accept a bare array too.
  function readComments(value) {
    if (Array.isArray(value)) return value;
    if (value && Array.isArray(value.comments)) return value.comments;
    return [];
  }

  // size is the scene canvas, so rect coordinates can be read without it.
  function commentsFile(comments, size) {
    return { version: 1, size, comments };
  }

  function clock(sec) {
    const s = Math.max(0, sec);
    return `${Math.floor(s / 60)}:${pad(Math.floor(s % 60), 2)}.${Math.floor((s % 1) * 10)}`;
  }

  const exported = {
    STILL_SECONDS, SCENE_FILES, frameCount, srtTime, toSrt, fileUrl, toFcpxml, ffmpegArgs,
    normalizeRect, addComment, removeComment, readComments, commentsFile, clock,
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    globalThis.editHtmlVideoLib = exported;
  }
})();
