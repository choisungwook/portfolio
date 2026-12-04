// server.mjs end to end: page API -> HTTPS with the emulator's CA -> mock emulator.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { startMock } from './mock-emulator.mjs';

const lib = createRequire(import.meta.url)('../src/lib.js');
const mock = await startMock();
process.env.EMULATOR_HOME = mock.home;
const { createServer } = await import('../server.mjs');

const server = createServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
test.after(() => { server.close(); mock.close(); });

function call(pathname, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, method: 'POST', path: pathname, headers: { 'content-type': 'application/json', 'x-akbun-console': '1', ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(data) }));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

async function aws(id, req, port = mock.port) {
  const body = new TextEncoder().encode(req.body || '');
  const signed = await lib.sign({ ...req, host: `127.0.0.1:${port}`, path: lib.encodePath(req.path), body, region: id.region, creds: id });
  const r = await call('/api/send', { port, method: req.method, path: signed.path, headers: signed.headers, body: lib.toBase64(body) });
  return { ...r.json, text: Buffer.from(r.json.body, 'base64').toString() };
}

test('identity reads the emulator credentials and region', async () => {
  const r = await call('/api/identity', { port: mock.port });
  assert.equal(r.status, 200);
  assert.match(r.json.accessKeyId, /^AKIA/);
  assert.equal(r.json.region, 'us-east-1');
});

test('identity explains a stopped emulator', async () => {
  const r = await call('/api/identity', { port: 1 });
  assert.equal(r.status, 502);
  assert.match(r.json.error, /Start the emulator/);
});

test('a signed S3 round trip goes through the CA-verified proxy', async () => {
  const id = (await call('/api/identity', { port: mock.port })).json;
  assert.equal((await aws(id, { service: 's3', method: 'PUT', path: '/demo-bucket' })).status, 200);
  const list = await aws(id, { service: 's3', method: 'GET', path: '/' });
  assert.match(list.text, /<Name>demo-bucket<\/Name>/);
});

test('RDS query lists use named members and refuse a create without credentials', async () => {
  const id = (await call('/api/identity', { port: mock.port })).json;
  const rds = (params) => aws(id, { service: 'rds', method: 'POST', path: '/', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ Version: '2014-10-31', ...params }).toString() });
  const bad = await rds({ Action: 'CreateDBInstance', DBInstanceIdentifier: 'db-1', Engine: 'postgres', DBInstanceClass: 'db.t3.micro' });
  assert.equal(bad.status, 400);
  assert.match(bad.text, /MasterUserPassword/);
  assert.equal((await rds({ Action: 'CreateDBInstance', DBInstanceIdentifier: 'db-1', Engine: 'postgres', DBInstanceClass: 'db.t3.micro', MasterUsername: 'postgres', ManageMasterUserPassword: 'true' })).status, 200);
  const list = await rds({ Action: 'DescribeDBInstances' });
  assert.match(list.text, /<DBInstances><DBInstance><DBInstanceIdentifier>db-1<\/DBInstanceIdentifier>/);
  assert.match(list.text, /<SecretArn>/);
  const sg = await rds({ Action: 'CreateDBSubnetGroup', DBSubnetGroupName: 'one-az', DBSubnetGroupDescription: 'x', 'SubnetIds.SubnetIdentifier.1': 'subnet-a0001' });
  assert.match(sg.text, /DBSubnetGroupDoesNotCoverEnoughAZs/);
});

test('refuses foreign hosts, missing header and path traversal', async () => {
  assert.equal((await call('/api/identity', { port: mock.port }, { host: 'evil.example:80' })).status, 403);
  assert.equal((await call('/api/identity', { port: mock.port }, { 'x-akbun-console': '' })).status, 403);
  const res = await fetch(`http://127.0.0.1:${PORT}/..%2f..%2fserver.mjs`);
  assert.notEqual(res.status, 200);
});

test('a malformed percent-encoded path gets 400 and the server keeps serving', async () => {
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/%E0`)).status, 400);
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/`)).status, 200);
});

test('send rejects a path that is not absolute', async () => {
  const r = await call('/api/send', { port: mock.port, method: 'GET', path: 'http://example.com/', headers: {}, body: '' });
  assert.equal(r.status, 502);
});

test('send refuses a hostname as the emulator host', async () => {
  const r = await call('/api/send', { host: 'evil.example', port: mock.port, method: 'GET', path: '/', headers: {}, body: '' });
  assert.equal(r.status, 502);
  assert.match(r.json.error, /Invalid host/);
});

test('RDS changes pass through busy statuses that settle after the delay, as in the emulator', async () => {
  const slow = await startMock({ home: mock.home, delay: 40 });
  try {
    const id = (await call('/api/identity', { port: slow.port })).json;
    const rds = (params) => aws(id, { service: 'rds', method: 'POST', path: '/', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ Version: '2014-10-31', ...params }).toString() }, slow.port);
    const status = async () => (await rds({ Action: 'DescribeDBInstances' })).text.match(/<DBInstanceStatus>(\w[\w-]*)</)?.[1] ?? 'gone';
    const settle = () => new Promise((r) => setTimeout(r, 60));
    await rds({ Action: 'CreateDBInstance', DBInstanceIdentifier: 'db-1', Engine: 'postgres', DBInstanceClass: 'db.t3.micro', MasterUsername: 'postgres', ManageMasterUserPassword: 'true' });
    assert.equal(await status(), 'creating');
    await settle();
    assert.equal(await status(), 'available');
    await rds({ Action: 'ModifyDBInstance', DBInstanceIdentifier: 'db-1', DBInstanceClass: 'db.t3.small' });
    assert.equal(await status(), 'modifying');
    await settle();
    await rds({ Action: 'DeleteDBInstance', DBInstanceIdentifier: 'db-1', SkipFinalSnapshot: 'true' });
    assert.equal(await status(), 'deleting');
    await settle();
    assert.equal(await status(), 'gone');
  } finally { await slow.close(); }
});

test('aws-emulator -a off: no credentials file, placeholder keys still go through', async () => {
  const off = await startMock({ home: mock.home, auth: 'off' });
  try {
    const id = (await call('/api/identity', { port: off.port })).json;
    assert.equal(id.auth, 'off');
    assert.equal(id.accessKeyId, 'EMULATORAUTHOFF00000');
    const r = await aws(id, { service: 's3', method: 'GET', path: '/' }, off.port);
    assert.equal(r.status, 200);
  } finally { await off.close(); }
});

test('json 1.1 services answer through the proxy', async () => {
  const id = (await call('/api/identity', { port: mock.port })).json;
  const ssm = (op, payload) => aws(id, lib.jsonRequest('ssm', `AmazonSSM.${op}`, payload, '1.1'));
  assert.equal((await ssm('PutParameter', { Name: '/app/url', Value: 'x', Type: 'String' })).status, 200);
  assert.equal(JSON.parse((await ssm('GetParameter', { Name: '/app/url' })).text).Parameter.Value, 'x');
});
