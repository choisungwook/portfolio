// Pure logic shared by the page and node tests: SigV4 signing, request
// builders for the four AWS wire protocols, DynamoDB JSON, routing and
// formatting. No DOM and no network here.
(function () {
  const enc = new TextEncoder();
  const subtle = globalThis.crypto.subtle;

  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const bytes = (data) => (typeof data === 'string' ? enc.encode(data) : data instanceof ArrayBuffer ? new Uint8Array(data) : data || new Uint8Array());

  async function sha256(data) {
    return hex(await subtle.digest('SHA-256', bytes(data)));
  }

  async function hmac(key, msg) {
    const k = await subtle.importKey('raw', bytes(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return subtle.sign('HMAC', k, enc.encode(msg));
  }

  // RFC 3986: encodeURIComponent leaves !'()* alone, SigV4 does not.
  const uri = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

  // Encodes each segment of a raw path, keeping the slashes.
  const encodePath = (p) => p.split('/').map(uri).join('/');

  const queryString = (query) =>
    Object.keys(query || {})
      .map((k) => [uri(k), uri(String(query[k]))])
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1))
      .map(([k, v]) => `${k}=${v}`)
      .join('&');

  const amzDate = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

  // Signs a request with AWS Signature Version 4.
  // path must already be encoded (encodePath). S3 signs it as is; every other
  // service signs it encoded a second time, as the spec requires.
  async function sign({ method, host, path, query, headers, body, service, region, creds, now }) {
    const date = amzDate(now || new Date());
    const day = date.slice(0, 8);
    const payloadHash = await sha256(body);
    const h = { ...lowerKeys(headers), host, 'x-amz-date': date };
    if (service === 's3') h['x-amz-content-sha256'] = payloadHash;
    if (creds.sessionToken) h['x-amz-security-token'] = creds.sessionToken;

    const names = Object.keys(h).sort();
    const signedHeaders = names.join(';');
    const canonicalHeaders = names.map((n) => `${n}:${String(h[n]).trim().replace(/\s+/g, ' ')}\n`).join('');
    const canonicalUri = service === 's3' ? path : path.split('/').map(uri).join('/');
    const qs = queryString(query);
    const canonical = [method, canonicalUri, qs, canonicalHeaders, signedHeaders, payloadHash].join('\n');

    const scope = `${day}/${region}/${service}/aws4_request`;
    const toSign = ['AWS4-HMAC-SHA256', date, scope, await sha256(canonical)].join('\n');
    let key = await hmac('AWS4' + creds.secretAccessKey, day);
    for (const part of [region, service, 'aws4_request']) key = await hmac(key, part);
    const signature = hex(await hmac(key, toSign));

    h.authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    return { path: qs ? `${path}?${qs}` : path, headers: h };
  }

  function lowerKeys(o) {
    const out = {};
    for (const k of Object.keys(o || {})) out[k.toLowerCase()] = o[k];
    return out;
  }

  // awsQuery (IAM, STS): form-encoded Action and flattened params, XML back.
  function queryRequest(service, version, action, params) {
    const form = { Action: action, Version: version, ...flatten(params || {}) };
    return {
      service,
      method: 'POST',
      path: '/',
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' },
      body: queryString(form),
    };
  }

  // { Tags: [{ Key: 'a' }] } -> { 'Tags.member.1.Key': 'a' }
  function flatten(obj, prefix = '', out = {}) {
    for (const [k, v] of Object.entries(obj)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v === undefined || v === null) continue;
      if (Array.isArray(v)) v.forEach((item, i) => { if (typeof item === 'object') flatten(item, `${key}.member.${i + 1}`, out); else out[`${key}.member.${i + 1}`] = item; });
      else if (typeof v === 'object') flatten(v, key, out);
      else out[key] = v;
    }
    return out;
  }

  // awsJson (DynamoDB and SQS 1.0; Secrets Manager, SSM, Logs 1.1): one POST
  // with the operation in X-Amz-Target.
  function jsonRequest(service, target, payload, version = '1.0') {
    return {
      service,
      method: 'POST',
      path: '/',
      headers: { 'content-type': `application/x-amz-json-${version}`, 'x-amz-target': target },
      body: JSON.stringify(payload || {}),
    };
  }

  // DynamoDB JSON <-> plain values. Numbers come back as numbers, sets as arrays.
  function marshal(v) {
    if (v === null || v === undefined) return { NULL: true };
    if (typeof v === 'string') return { S: v };
    if (typeof v === 'number') return { N: String(v) };
    if (typeof v === 'boolean') return { BOOL: v };
    if (Array.isArray(v)) return { L: v.map(marshal) };
    if (typeof v === 'object') return { M: marshalItem(v) };
    throw new Error(`Unsupported value: ${v}`);
  }
  const marshalItem = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, marshal(v)]));

  function unmarshal(av) {
    const [type, v] = Object.entries(av)[0];
    switch (type) {
      case 'S': case 'B': return v;
      case 'N': return Number(v);
      case 'BOOL': return v;
      case 'NULL': return null;
      case 'L': return v.map(unmarshal);
      case 'M': return unmarshalItem(v);
      case 'SS': case 'BS': return v;
      case 'NS': return v.map(Number);
      default: throw new Error(`Unknown attribute type ${type}`);
    }
  }
  const unmarshalItem = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, unmarshal(v)]));

  // '#/s3/b/my-bucket?prefix=a%2F' -> { service: 's3', parts: ['b', 'my-bucket'], params: { prefix: 'a/' } }
  function parseRoute(hash) {
    const [p, q] = (hash || '').replace(/^#\/?/, '').split('?');
    const [service = '', ...parts] = p.split('/').filter(Boolean).map(decodeURIComponent);
    return { service, parts, params: Object.fromEntries(new URLSearchParams(q || '')) };
  }

  function formatBytes(n) {
    if (n == null || isNaN(n)) return '-';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    let v = Number(n);
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return `${i ? v.toFixed(1) : v} ${units[i]}`;
  }

  // Large buffers through String.fromCharCode in chunks, so the stack holds.
  function toBase64(data) {
    const b = bytes(data);
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  const fromBase64 = (s) => Uint8Array.from(atob(s || ''), (c) => c.charCodeAt(0));

  // INI as the AWS CLI writes it; mirrors crates/core so both backends agree.
  function parseIni(text) {
    const out = {};
    let section = null;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line[0] === '#' || line[0] === ';') continue;
      const m = line.match(/^\[(.+)\]$/);
      if (m) { section = m[1].trim().replace(/^profile\s+/, ''); out[section] = out[section] || {}; continue; }
      const eq = line.indexOf('=');
      if (section && eq > 0) out[section][line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
    }
    return out;
  }

  // Host header and URL authority; IPv6 literals need brackets.
  const hostPort = (host, port) => `${host.includes(':') ? `[${host}]` : host}:${port}`;

  // The emulator host the console accepts: an IP literal or localhost. A
  // hostname would let a typo or a pasted URL send keys to another machine.
  function validHost(host) {
    if (host === 'localhost') return true;
    if (/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(host)) return host.split('.').every((n) => Number(n) <= 255);
    return /^[0-9a-f:]+$/i.test(host) && host.includes(':');
  }

  const exported = {
    sha256, sign, uri, encodePath, queryString, amzDate, queryRequest, flatten, jsonRequest,
    marshal, marshalItem, unmarshal, unmarshalItem, parseRoute, formatBytes, toBase64, fromBase64, parseIni, hostPort, validHost,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  else globalThis.consoleLib = exported;
})();
