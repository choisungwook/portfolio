// Injected at the end of every shot page by whichever backend serves it
// (server.mjs or the Tauri scene:// protocol). The shot runs in its own
// origin, so the app never touches its DOM; it only exchanges messages.
//
// The shot draws through figure.js: FIG.shot(LEN, t => ...) with ?paused in
// the URL waits at t=0, and FIG.play / pause / seek move it.
(function () {
  if (window.__akbunBridge) return;
  window.__akbunBridge = true;
  var host = window.parent;
  var W = 1920, H = 1080;
  var canvas = null;

  function fig() {
    // `const FIG` is a global binding, not a window property
    return typeof FIG !== 'undefined' && typeof FIG.seek === 'function' ? FIG : null; // eslint-disable-line no-undef
  }

  function reply(msg, transfer) {
    host.postMessage(msg, '*', transfer || []);
  }

  // The SVG as rgba pixels: serialized, decoded as an image, drawn over the
  // page background (the SVG itself is transparent).
  function capture() {
    var svg = document.querySelector('svg');
    if (!svg) return Promise.reject(new Error('The shot drew no <svg>.'));
    var xml = new XMLSerializer().serializeToString(svg);
    var url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml' }));
    var img = new Image();
    return new Promise(function (resolve, reject) {
      img.onload = resolve;
      img.onerror = function () { reject(new Error('The shot SVG could not be drawn.')); };
      img.src = url;
    }).then(function () {
      if (!canvas) { canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; }
      var g = canvas.getContext('2d', { willReadFrequently: true });
      g.fillStyle = getComputedStyle(document.body).backgroundColor;
      g.fillRect(0, 0, W, H);
      g.drawImage(img, 0, 0, W, H);
      URL.revokeObjectURL(url);
      return g.getImageData(0, 0, W, H).data.buffer;
    });
  }

  // The text drawn at (x, y) in scene pixels, and the shot line that drew it.
  function pick(x, y) {
    var F = fig();
    F.trace = true;
    F.redraw();
    F.trace = false;
    var hit = document.elementsFromPoint(x, y).find(function (e) { return e.tagName === 'text'; });
    if (!hit) {
      // a near miss on thin text still counts
      hit = Array.prototype.find.call(document.querySelectorAll('svg text'), function (e) {
        var r = e.getBoundingClientRect();
        return x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8;
      });
    }
    if (!hit) return null;
    var r = hit.getBoundingClientRect();
    return { text: hit.textContent, line: Number(hit.getAttribute('data-line')) || null, rect: { x: r.left, y: r.top, w: r.width, h: r.height } };
  }

  window.addEventListener('message', function (event) {
    var msg = event.data || {};
    var F = fig();
    if (event.source !== host || !F) return;
    if (msg.type === 'play') F.play(msg.t || 0);
    if (msg.type === 'pause') F.pause();
    if (msg.type === 'seek') {
      F.seek(msg.t);
      if (!msg.capture) return reply({ type: 'frame', id: msg.id, data: null });
      capture().then(
        function (data) { reply({ type: 'frame', id: msg.id, data: data }, [data]); },
        function (err) { reply({ type: 'frame', id: msg.id, error: String(err.message || err) }); });
    }
    if (msg.type === 'pick') {
      F.seek(msg.t);
      reply({ type: 'picked', id: msg.id, hit: pick(msg.x, msg.y) });
    }
  });

  // Page load, then pending font loads, then two frames. host() measures its
  // title, so the frame is drawn again once the font is in.
  new Promise(function (resolve) {
    if (document.readyState === 'complete') resolve();
    else window.addEventListener('load', resolve);
  })
    .then(function () { return document.fonts.ready; })
    .then(function () { return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); }); })
    .then(function () {
      var F = fig();
      if (F && F.len) F.redraw();
      reply({ type: 'ready', len: F ? F.len : null, error: F && F.len ? null : 'This page does not call FIG.shot(LEN, t => ...).' });
    });
})();
