// One interface over two backends: the Tauri commands in the desktop app and
// the HTTP API of server.mjs in the browser. Everything else in the page is
// the same code in both.
(function () {
  const T = globalThis.__TAURI__;

  async function http(method, path, body) {
    const init = { method };
    if (body instanceof ArrayBuffer) {
      init.body = body;
      init.headers = { 'content-type': 'application/octet-stream' };
    } else if (method !== 'GET') {
      init.body = JSON.stringify(body ?? {});
      init.headers = { 'content-type': 'application/json' };
    }
    const res = await fetch(path, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `${res.status} ${res.statusText}`);
    return data;
  }

  const desktop = T && {
    kind: 'desktop',
    launchArgs: () => T.core.invoke('launch_args'),
    saveSnapshot: (png) => T.core.invoke('save_snapshot', new Uint8Array(png)),
    finishLaunch: (ok, message) => T.core.invoke('finish_launch', { ok, message }),
    pickFolder: () => T.dialog.open({ directory: true, multiple: false }),
    open: (dir) => T.core.invoke('open_project', { dir }),
    // scene:// serves only the open folder, so the URL carries the file name
    // alone and the shot's figure.js resolves inside that folder.
    // convertFileSrc gives the per-platform origin: scene://localhost/ on
    // macOS, http://scene.localhost/ on Windows.
    shotUrl: (name) => T.core.convertFileSrc('x', 'scene').slice(0, -1) + encodeURIComponent(name),
    writeFile: (name, text) => T.core.invoke('write_file', { name, text }),
    trash: (name) => T.core.invoke('trash_file', { name }),
    startExport: (opts) => T.core.invoke('export_start', opts),
    // Sent as the raw IPC body, which needs connect-src ipc: in the CSP;
    // without it invoke falls back to a JSON message and the command rejects it.
    sendFrame: (buf) => T.core.invoke('export_frame', new Uint8Array(buf)),
    finishExport: (files) => T.core.invoke('export_finish', files),
    cancelExport: () => T.core.invoke('export_cancel'),
    reveal: (path) => T.core.invoke('reveal', { path }),
  };

  const web = {
    kind: 'web',
    pickFolder: async () => null,
    open: () => http('GET', '/api/project'),
    shotUrl: (name) => '/shot/' + encodeURIComponent(name),
    writeFile: (name, text) => http('PUT', '/api/file', { name, text }),
    trash: (name) => http('POST', '/api/trash', { name }),
    startExport: (opts) => http('POST', '/api/export/start', opts),
    sendFrame: (buf) => http('POST', '/api/export/frame', buf),
    finishExport: (files) => http('POST', '/api/export/finish', files),
    cancelExport: () => http('POST', '/api/export/cancel'),
    reveal: async () => {},
  };

  globalThis.editHtmlVideoBackend = desktop || web;
})();
