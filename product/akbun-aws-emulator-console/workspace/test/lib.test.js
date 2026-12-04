const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../src/lib.js');

const creds = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY' };
const now = new Date('2015-08-30T12:36:00Z');

test('sign matches the get-vanilla vector of the SigV4 test suite', async () => {
  const r = await lib.sign({ method: 'GET', host: 'example.amazonaws.com', path: '/', service: 'service', region: 'us-east-1', creds, now });
  assert.equal(
    r.headers.authorization,
    'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31',
  );
});

test('sign matches the get-vanilla-query-order-key-case vector', async () => {
  const r = await lib.sign({ method: 'GET', host: 'example.amazonaws.com', path: '/', query: { Param2: 'value2', Param1: 'value1' }, service: 'service', region: 'us-east-1', creds, now });
  assert.equal(r.path, '/?Param1=value1&Param2=value2');
  assert.match(r.headers.authorization, /Signature=b97d918cfa904a5beff61c982a1b6f458b799221646efd99d3219ec94cdf2500$/);
});

test('s3 signs the payload hash and a session token', async () => {
  const r = await lib.sign({ method: 'PUT', host: 'h', path: '/b/k', body: 'x', service: 's3', region: 'us-east-1', creds: { ...creds, sessionToken: 't' }, now });
  assert.equal(r.headers['x-amz-content-sha256'], await lib.sha256('x'));
  assert.equal(r.headers['x-amz-security-token'], 't');
  assert.match(r.headers.authorization, /SignedHeaders=host;x-amz-content-sha256;x-amz-date;x-amz-security-token,/);
});

test('encodePath keeps slashes and encodes the rest the RFC 3986 way', () => {
  assert.equal(lib.encodePath('/b/a b/(1)!.txt'), '/b/a%20b/%281%29%21.txt');
});

test('queryRequest flattens lists the awsQuery way', () => {
  const r = lib.queryRequest('iam', '2010-05-08', 'TagUser', { UserName: 'u', Tags: [{ Key: 'k', Value: 'v' }] });
  assert.equal(r.body, 'Action=TagUser&Tags.member.1.Key=k&Tags.member.1.Value=v&UserName=u&Version=2010-05-08');
});

test('marshal and unmarshal round trip a nested item', () => {
  const item = { pk: 'a', n: 3, ok: true, none: null, list: [1, 'x'], map: { deep: 'y' } };
  const av = lib.marshalItem(item);
  assert.deepEqual(av.n, { N: '3' });
  assert.deepEqual(av.map, { M: { deep: { S: 'y' } } });
  assert.deepEqual(lib.unmarshalItem(av), item);
  assert.deepEqual(lib.unmarshal({ NS: ['1', '2'] }), [1, 2]);
});

test('parseRoute splits service, parts and params', () => {
  assert.deepEqual(lib.parseRoute('#/s3/b/my%20bucket?prefix=a%2F'), { service: 's3', parts: ['b', 'my bucket'], params: { prefix: 'a/' } });
  assert.deepEqual(lib.parseRoute(''), { service: '', parts: [], params: {} });
});

test('base64 round trips more than one chunk', () => {
  const data = new Uint8Array(100000).map((_, i) => i % 256);
  assert.deepEqual(lib.fromBase64(lib.toBase64(data)), data);
});

test('parseIni reads the emulator credentials and config files', () => {
  const ini = lib.parseIni('[default]\naws_access_key_id = AK\naws_secret_access_key=SK\n\n[profile default]\nregion = us-east-1\n');
  assert.equal(ini.default.aws_access_key_id, 'AK');
  assert.equal(ini.default.region, 'us-east-1');
});

test('formatBytes', () => {
  assert.equal(lib.formatBytes(0), '0 B');
  assert.equal(lib.formatBytes(1536), '1.5 KB');
});

test('validHost takes IP literals and localhost, refuses hostnames', () => {
  for (const ok of ['127.0.0.1', '192.168.0.10', '::1', 'localhost']) assert.ok(lib.validHost(ok), ok);
  for (const bad of ['evil.example', '256.1.1.1', '127.0.0.1:9297', 'http://127.0.0.1', '']) assert.ok(!lib.validHost(bad), bad);
  assert.equal(lib.hostPort('::1', 9297), '[::1]:9297');
  assert.equal(lib.hostPort('127.0.0.1', 9297), '127.0.0.1:9297');
});

test('jsonRequest sets the awsJson version', () => {
  assert.equal(lib.jsonRequest('sqs', 'AmazonSQS.ListQueues').headers['content-type'], 'application/x-amz-json-1.0');
  assert.equal(lib.jsonRequest('ssm', 'AmazonSSM.GetParameter', {}, '1.1').headers['content-type'], 'application/x-amz-json-1.1');
});
