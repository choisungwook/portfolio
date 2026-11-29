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
    } else if (body !== undefined) {
      init.body = JSON.stringify(body);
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
    async pickFolder() {
      return T.dialog.open({ directory: true, multiple: false });
    },
    async open(dir) {
      const p = await T.core.invoke('open_project', { dir });
      // scene:// serves only the open folder, so the URL carries the file name
      // alone and relative paths in the scene resolve inside that folder.
      // convertFileSrc gives the per-platform origin: scene://localhost/ on
      // macOS, http://scene.localhost/ on Windows.
      const origin = T.core.convertFileSrc('x', 'scene').slice(0, -1);
      return { ...p, sceneUrl: origin + encodeURIComponent(p.entryName) + '?v=' + Date.now() };
    },
    saveComments: (dir, file) => T.core.invoke('save_comments', { file }),
    startExport: (dir, opts) => T.core.invoke('export_start', opts),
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
    async open() {
      const p = await http('GET', '/api/project');
      return { ...p, sceneUrl: '/scene/' + encodeURIComponent(p.entryName) + '?v=' + Date.now() };
    },
    saveComments: (dir, file) => http('PUT', '/api/comments', file),
    startExport: (dir, opts) => http('POST', '/api/export/start', opts),
    sendFrame: (buf) => http('POST', '/api/export/frame', buf),
    finishExport: (files) => http('POST', '/api/export/finish', files),
    cancelExport: () => http('POST', '/api/export/cancel'),
    reveal: async () => {},
  };

  globalThis.editHtmlVideoBackend = desktop || web;
})();
