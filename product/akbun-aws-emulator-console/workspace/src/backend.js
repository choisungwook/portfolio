// One API over two transports: Tauri commands in the desktop app, the HTTP
// API of server.mjs in the browser. Both only forward bytes to the emulator
// and trust its CA; signing happens here so the two stay identical.
(function () {
  const T = globalThis.__TAURI__;
  const lib = globalThis.consoleLib;

  async function post(path, payload) {
    const res = await fetch(path, {
      method: 'POST',
      // The custom header forces a CORS preflight, so another site cannot
      // drive this API from a form in the user's browser.
      headers: { 'content-type': 'application/json', 'x-akbun-console': '1' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `${res.status} ${res.statusText}`);
    return data;
  }

  const transport = T
    ? {
        kind: 'desktop',
        identity: (port) => T.core.invoke('emulator_identity', { port }),
        send: (req) => T.core.invoke('emulator_send', { req }),
      }
    : {
        kind: 'web',
        identity: (port) => post('/api/identity', { port }),
        send: (req) => post('/api/send', req),
      };

  // Settings: where the emulator listens. localStorage, so it survives
  // restarts; it holds no secret.
  const SETTINGS_KEY = 'awsConsoleSettings';
  const DEFAULTS = { host: '127.0.0.1', port: 9297 };
  function settings() {
    try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
  }
  // Another emulator means other keys, so changing it signs out.
  function setSettings(s) {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch {}
    setSession(null);
  }

  // Region: chosen in the top bar, as in the AWS console. The emulator keeps
  // regional services (SQS, DynamoDB, Lambda, ...) apart per region, so the
  // console must sign for the region the resources live in. localStorage, so
  // the choice survives restarts; null means the emulator's default region.
  const REGION_KEY = 'awsConsoleRegion';
  function region() {
    try { return localStorage.getItem(REGION_KEY); } catch { return null; }
  }
  // Same keys in every region, so switching does not sign out.
  function setRegion(r) {
    try { r ? localStorage.setItem(REGION_KEY, r) : localStorage.removeItem(REGION_KEY); } catch {}
    identity = null;
  }

  // Session: { mode: 'emulator' | 'iam', accessKeyId?, secretAccessKey?, sessionToken? }, or null when
  // signed out. sessionStorage, so a closed window signs out. Emulator-mode
  // keys are not stored at all; they change on every emulator start.
  const SESSION_KEY = 'awsConsoleSession';
  let identity = null;

  function session() {
    try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)); } catch { return null; }
  }
  function setSession(s) {
    identity = null;
    if (s) sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(SESSION_KEY);
  }

  // { accessKeyId, secretAccessKey, sessionToken?, region, defaultRegion, host, port, auth: 'on' | 'off' }
  async function credentials() {
    if (identity) return identity;
    const s = session();
    if (!s) throw Object.assign(new Error('Not signed in.'), { code: 'NotSignedIn' });
    const { host, port } = settings();
    const base = await transport.identity(port);
    identity = s.mode === 'iam'
      ? { ...base, accessKeyId: s.accessKeyId, secretAccessKey: s.secretAccessKey, sessionToken: s.sessionToken }
      : base;
    Object.assign(identity, { host, port, defaultRegion: base.region, region: region() || base.region });
    return identity;
  }

  // Raw call. req: { service, method, path (raw, unencoded), query, headers, body }
  async function raw(req) {
    const c = await credentials();
    const host = lib.hostPort(c.host, c.port);
    const body = req.body == null ? new Uint8Array() : typeof req.body === 'string' ? new TextEncoder().encode(req.body) : new Uint8Array(req.body);
    const signed = await lib.sign({
      method: req.method || 'GET',
      host,
      path: lib.encodePath(req.path || '/'),
      query: req.query,
      headers: req.headers,
      body,
      service: req.service,
      region: c.region,
      creds: c,
    });
    const res = await transport.send({ host: c.host, port: c.port, method: req.method || 'GET', path: signed.path, headers: signed.headers, body: lib.toBase64(body) });
    const out = { status: res.status, headers: res.headers, bytes: lib.fromBase64(res.body) };
    out.text = new TextDecoder().decode(out.bytes);
    if (out.status >= 300) {
      const err = awsError(out);
      // The emulator makes new root keys on every start. Re-read them once
      // instead of failing every call after a restart.
      if (AUTH_CODES.includes(err.code) && !req.retried) {
        if (session()?.mode !== 'iam') { identity = null; return raw({ ...req, retried: true }); }
        err.message += ' The access key may have been deleted or the emulator restarted; sign in again.';
      }
      throw err;
    }
    return out;
  }
  const AUTH_CODES = ['InvalidClientTokenId', 'UnrecognizedClientException', 'InvalidAccessKeyId', 'SignatureDoesNotMatch', 'InvalidSignatureException', 'AuthFailure'];

  function awsError(res) {
    let code = '';
    let message = res.text;
    try {
      const j = JSON.parse(res.text);
      code = (j.__type || j.code || '').split('#').pop();
      message = j.message || j.Message || message;
    } catch {
      const doc = parseXml(res.text);
      if (doc) { code = text(doc, 'Code'); message = text(doc, 'Message') || message; }
    }
    // The emulator answers 501 NotImplemented for operations it has no model for yet.
    if (res.status === 501) message = `${(message || '').replace(/([^.])$/, '$1.')} This emulator release does not implement the operation yet; a newer release may.`.trim();
    const err = new Error(`${code ? code + ': ' : ''}${message || 'HTTP ' + res.status}`);
    err.code = code;
    err.status = res.status;
    return err;
  }

  function parseXml(s) {
    if (!s || s.trim()[0] !== '<') return null;
    const doc = new DOMParser().parseFromString(s, 'application/xml');
    return doc.querySelector('parsererror') ? null : doc;
  }
  // First descendant with this local name, as text.
  const text = (node, tag) => {
    const el = node && node.getElementsByTagName(tag)[0];
    return el ? el.textContent : '';
  };
  const all = (node, tag) => (node ? [...node.getElementsByTagName(tag)] : []);

  // Protocol helpers on top of raw().
  const query = async (service, version, action, params) => parseXml((await raw(lib.queryRequest(service, version, action, params))).text);
  const json = async (service, target, payload, version) => {
    const r = await raw(lib.jsonRequest(service, target, payload, version));
    try { return r.text ? JSON.parse(r.text) : {}; } catch { throw new Error(`${target}: the emulator answered with something other than JSON.`); }
  };
  const rest = async (req) => {
    const r = await raw(req);
    return { ...r, json: () => (r.text ? JSON.parse(r.text) : {}), xml: () => parseXml(r.text) };
  };

  // Collects every page: call(token) -> response, items(r) -> array, next(r) -> token or falsy.
  async function paged(call, items, next) {
    const out = [];
    let token;
    do {
      const r = await call(token);
      out.push(...(items(r) || []));
      token = next(r);
    } while (token);
    return out;
  }

  // Needs no keys, so it works before sign-in.
  const health = async () => {
    const { host, port } = settings();
    const res = await transport.send({ host, port, method: 'GET', path: '/__admin/health', headers: {}, body: '' });
    return res.status === 200;
  };

  globalThis.consoleBackend = { kind: transport.kind, settings, setSettings, region, setRegion, session, setSession, credentials, raw, query, json, rest, health, paged, xml: { parse: parseXml, text, all } };
})();
