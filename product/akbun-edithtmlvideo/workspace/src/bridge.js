// Injected at the end of the scene page by whichever backend serves it
// (server.mjs or the Tauri scene:// protocol). The scene runs in its own
// origin, so the app never touches its DOM; it only exchanges messages.
//
// Scene contract (all optional): window.akbunScene = { duration, captions,
// ready, seek(t) }. Without it the scene is a still frame that is ready when
// document.title becomes 'ready' or the page and its fonts have loaded.
(function () {
  if (window.__akbunBridge) return;
  window.__akbunBridge = true;
  var host = window.parent;
  var off = null;

  function canvas() {
    return document.querySelector('canvas#c') || document.querySelector('canvas');
  }

  function waitReady() {
    var scene = window.akbunScene;
    if (scene && scene.ready && typeof scene.ready.then === 'function') return scene.ready;
    // Page load, then pending font loads, then two frames so a redraw queued
    // behind document.fonts.ready has painted.
    var loaded = new Promise(function (resolve) {
      if (document.readyState === 'complete') resolve();
      else window.addEventListener('load', resolve);
    });
    return loaded
      .then(function () { return document.fonts.ready; })
      .then(function () {
        return new Promise(function (resolve) {
          requestAnimationFrame(function () { requestAnimationFrame(resolve); });
        });
      });
  }

  function capture() {
    var c = canvas();
    if (!c) return null;
    if (!off || off.width !== c.width || off.height !== c.height) {
      off = document.createElement('canvas');
      off.width = c.width;
      off.height = c.height;
    }
    var g = off.getContext('2d', { willReadFrequently: true });
    g.clearRect(0, 0, off.width, off.height);
    g.drawImage(c, 0, 0);
    return g.getImageData(0, 0, off.width, off.height).data.buffer;
  }

  window.addEventListener('message', function (event) {
    var msg = event.data || {};
    if (event.source !== host || msg.type !== 'seek') return;
    var scene = window.akbunScene;
    Promise.resolve(scene && scene.seek ? scene.seek(msg.t) : null).then(function () {
      var data = msg.capture ? capture() : null;
      host.postMessage({ type: 'frame', id: msg.id, data: data }, '*', data ? [data] : []);
    }, function (err) {
      host.postMessage({ type: 'frame', id: msg.id, error: String(err) }, '*');
    });
  });

  waitReady().catch(function () {}).then(function () {
    var scene = window.akbunScene || {};
    var c = canvas();
    host.postMessage({
      type: 'ready',
      duration: typeof scene.duration === 'number' ? scene.duration : null,
      captions: Array.isArray(scene.captions) ? scene.captions : [],
      width: c ? c.width : 0,
      height: c ? c.height : 0,
      animated: typeof scene.seek === 'function',
    }, '*');
  });
})();
