// The weekly emulator check: parsing release bullets and the CLI reference.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseBullets, touches, cliOptions, consoleServices, report } from '../scripts/emulator-changes.mjs';

test('parseBullets reads kind and slug from release notes', () => {
  const b = parseBullets('- fix: ec2-ecs-elbv2-a-task\n* feat(cli): add --region\nnot a bullet');
  assert.deepEqual(b.map((x) => [x.kind, x.text]), [['fix', 'ec2-ecs-elbv2-a-task'], ['feat', 'add --region']]);
});

test('touches matches whole slug tokens and release spellings', () => {
  const [b] = parseBullets('- fix: ec2-ecs-elbv2-a-fargate-task');
  assert.deepEqual(touches(b, ['ec2', 'elasticloadbalancing', 'ecs2', 's3']), ['ec2', 'elasticloadbalancing']);
});

test('cliOptions reads only the options table', () => {
  const html = '<p>Long options accept <code class="code">--option=value</code></p><h2 id="cli-reference-options">Options</h2><table><tr><td><code class="code">-p</code>, <code class="code">--port</code></td></tr><tr><td><code class="code">--idle-timeout</code></td></tr></table><code>curl --cacert x</code>';
  assert.deepEqual(cliOptions(html), ['--idle-timeout', '--port']);
});

test('consoleServices follows the service pages', () => {
  const found = consoleServices();
  for (const s of ['ec2', 's3', 'dynamodb', 'sqs', 'sns', 'lambda', 'logs', 'ssm', 'secretsmanager', 'iam', 'rds', 'sts']) assert.ok(found.includes(s), s);
});

test('report flags console services, features and CLI option changes since the baseline', () => {
  const baseline = { release: 'v1.0.10', cliOptions: ['--port', '--auth'] };
  const releases = [
    { tag_name: 'v1.0.9', body: '- fix: s3-old' },
    { tag_name: 'v1.0.12', body: '- fix: s3-put-object-etag\n- fix: omics-thing\n- feat: bedrock-new-api' },
  ];
  const r = report({ baseline, releases, services: ['s3'], options: ['--port', '--bind'] });
  assert.equal(r.relevant, true);
  assert.equal(r.latest, 'v1.0.12');
  assert.match(r.md, /\[s3\] fix: s3-put-object-etag/);
  assert.doesNotMatch(r.md, /s3-old|omics/);
  assert.match(r.md, /feat|bedrock-new-api/);
  assert.match(r.md, /added: `--bind`/);
  assert.match(r.md, /removed: `--auth`/);
  assert.equal(report({ baseline, releases: [], services: ['s3'], options: ['--port', '--auth'] }).relevant, false);
});

test('the baseline file is well formed', () => {
  const b = JSON.parse(fs.readFileSync(new URL('../emulator-baseline.json', import.meta.url)));
  assert.match(b.release, /^v\d+\.\d+\.\d+$/);
  assert.ok(b.cliOptions.includes('--port'));
});
