#!/usr/bin/env node
// A stand-in for AWS Emulator, for tests and for working on the page without
// Docker. Not a fidelity target: it answers only the operations the console
// calls, keeps state in memory and checks the access key, not the signature.
// Like the real one it serves HTTPS with its own CA and writes ca.pem,
// emulator_credentials and config under <EMULATOR_HOME>/<port>/.
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const xml = (tag, inner) => `<?xml version="1.0" encoding="UTF-8"?><${tag}>${inner}</${tag}>`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const now = () => new Date().toISOString();
// AWS access key ID shape: AKIA plus 16 upper-case hex characters.
const accessKeyId = () => 'AKIA' + crypto.randomBytes(8).toString('hex').toUpperCase();
const ACCOUNT = '000000000000';

export function startMock({ port = 0, home = fs.mkdtempSync(path.join(os.tmpdir(), 'emu-')), auth = 'on', delay = 0 } = {}) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'emu-cert-'));
  const f = (n) => path.join(work, n);
  // A CA and a leaf signed by it, as the real emulator does. rustls (the
  // desktop app) refuses a self-signed CA used directly as the server cert.
  const ssl = (...args) => execFileSync('openssl', args, { stdio: 'ignore' });
  ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', f('ca.key'), '-out', f('ca.pem'), '-days', '1', '-subj', '/CN=mock emulator CA');
  ssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', f('key.pem'), '-out', f('leaf.csr'), '-subj', '/CN=127.0.0.1');
  fs.writeFileSync(f('ext.cnf'), 'subjectAltName=IP:127.0.0.1\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n');
  ssl('x509', '-req', '-in', f('leaf.csr'), '-CA', f('ca.pem'), '-CAkey', f('ca.key'), '-CAcreateserial', '-out', f('cert.pem'), '-days', '1', '-extfile', f('ext.cnf'));
  const key = f('key.pem');
  const cert = f('cert.pem');

  // Made per run, like the emulator's own keys; no key-shaped literal in the repo.
  const root = { id: accessKeyId(), secret: crypto.randomBytes(20).toString('hex') };
  const state = { buckets: new Map(), tables: new Map(), queues: new Map(), users: new Map(), roles: new Map(), keys: new Map([[root.id, 'emulator']]),
    topics: new Map(), secrets: new Map(), params: new Map(), logGroups: new Map(), groups: new Map(), policies: new Map(),
    rdsInstances: new Map(), rdsClusters: new Map(), rdsSnapshots: new Map(), rdsClusterSnapshots: new Map(), rdsSubnetGroups: new Map(), rdsTags: new Map(),
    rdsParamGroups: new Map([['default.postgres16', { family: 'postgres16', desc: 'Default parameter group for postgres16', params: { max_connections: '100' } }]]),
    instances: new Map(), images: new Map(), volumes: new Map(), keyPairs: new Map(), lbs: new Map(), tgs: new Map(), tags: new Map(), listeners: new Map(), functions: new Map(), snapshots: new Map(), addresses: new Map(), templates: new Map(), esms: new Map(), igws: new Map(), nats: new Map(), routeTables: new Map(),
    vpcs: new Map([['vpc-default0001', { cidr: '172.31.0.0/16', isDefault: true }]]), subnets: new Map([['subnet-a0001', { vpc: 'vpc-default0001', az: 'us-east-1a', cidr: '172.31.0.0/20' }], ['subnet-b0001', { vpc: 'vpc-default0001', az: 'us-east-1b', cidr: '172.31.16.0/20' }]]),
    sgs: new Map([['sg-default0001', { name: 'default', desc: 'default VPC security group', rules: [], egress: [{ protocol: '-1', cidr: '0.0.0.0/0' }] }]]) };

  const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const url = new URL(req.url, 'https://127.0.0.1');
      const send = (status, data, type = 'application/xml', headers = {}) => { res.writeHead(status, { 'content-type': type, ...headers }); res.end(data); };
      if (url.pathname === '/__admin/health') return send(200, 'ok', 'text/plain');
      const authz = req.headers.authorization || '';
      const m = authz.match(/Credential=([^/]+)\/\d{8}\/([^/]+)\/([^/]+)\//);
      if (auth === 'on' && (!m || !state.keys.has(m[1]))) return send(403, xml('ErrorResponse', '<Error><Code>InvalidClientTokenId</Code><Message>The security token included in the request is invalid.</Message></Error>'));
      const caller = state.keys.get(m && m[1]) || 'emulator';
      const service = m ? m[3] : '';
      const target = (req.headers['x-amz-target'] || '').split('.')[1];
      const json11 = (data) => send(200, JSON.stringify(data), 'application/x-amz-json-1.1');
      try {
        if (service === 's3') return s3(req.method, url, body, req.headers, send);
        if (service === 'dynamodb') return send(200, JSON.stringify(dynamo(req.headers['x-amz-target'].split('.')[1], JSON.parse(body || '{}'))), 'application/x-amz-json-1.0');
        if (service === 'sqs') return send(200, JSON.stringify(sqs(req.headers['x-amz-target'].split('.')[1], JSON.parse(body || '{}'))), 'application/x-amz-json-1.0');
        if (service === 'lambda') { const [status, data] = lambda(req.method, url.pathname, body, url.searchParams); return send(status, JSON.stringify(data), 'application/json'); }
        if (service === 'secretsmanager') return json11(secrets(target, JSON.parse(body || '{}')));
        if (service === 'ssm') return json11(ssm(target, JSON.parse(body || '{}')));
        if (service === 'logs') return json11(logs(target, JSON.parse(body || '{}')));
        if (service === 'kms') return send(501, JSON.stringify({ __type: 'NotImplemented', message: `${target} is not implemented` }), 'application/x-amz-json-1.1');
        const form = Object.fromEntries(new URLSearchParams(body.toString()));
        if (service === 'ec2') return send(200, xml(`${form.Action}Response`, ec2(form)));
        if (service === 'elasticloadbalancing') return send(200, xml(`${form.Action}Response`, `<${form.Action}Result>${elbv2(form)}</${form.Action}Result>`));
        if (service === 'rds') return send(200, xml(`${form.Action}Response`, `<${form.Action}Result>${rds(form)}</${form.Action}Result>`));
        if (service === 'sns') return send(200, xml(`${form.Action}Response`, `<${form.Action}Result>${sns(form)}</${form.Action}Result>`));
        if (service === 'sts') return send(200, xml('GetCallerIdentityResponse', `<GetCallerIdentityResult><Arn>arn:aws:iam::${ACCOUNT}:user/${caller}</Arn><UserId>${m[1]}</UserId><Account>${ACCOUNT}</Account></GetCallerIdentityResult>`));
        if (service === 'iam') return send(200, xml(`${form.Action}Response`, `<${form.Action}Result>${iam(form)}</${form.Action}Result>`));
        send(400, xml('ErrorResponse', `<Error><Code>UnknownService</Code><Message>${service}</Message></Error>`));
      } catch (e) {
        if (e.json) return send(e.status || 400, JSON.stringify({ __type: e.code, message: e.message }), 'application/x-amz-json-1.0');
        send(e.status || 400, xml('Error', `<Code>${e.code || 'Error'}</Code><Message>${esc(e.message)}</Message>`));
      }
    });
  });

  const fail = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });

  function s3(method, url, body, headers, send) {
    const [bucket, ...rest] = decodeURIComponent(url.pathname).slice(1).split('/');
    const key = rest.join('/');
    if (!bucket) return send(200, xml('ListAllMyBucketsResult', `<Buckets>${[...state.buckets].map(([n, b]) => `<Bucket><Name>${n}</Name><CreationDate>${b.created}</CreationDate></Bucket>`).join('')}</Buckets>`));
    const b = state.buckets.get(bucket);
    if (!key && b && url.searchParams.has('versioning')) {
      if (method === 'PUT') { b.versioning = /<Status>(\w+)<\/Status>/.exec(body)?.[1]; return send(200, ''); }
      return send(200, xml('VersioningConfiguration', b.versioning ? `<Status>${b.versioning}</Status>` : ''));
    }
    if (!key && b && url.searchParams.has('tagging')) {
      if (method === 'PUT') { b.tags = [...body.toString().matchAll(/<Key>(.*?)<\/Key><Value>(.*?)<\/Value>/g)].map((m) => [m[1], m[2]]); return send(204, ''); }
      if (method === 'DELETE') { b.tags = null; return send(204, ''); }
      if (!b.tags) throw fail('NoSuchTagSet', 'The TagSet does not exist', { status: 404 });
      return send(200, xml('Tagging', `<TagSet>${b.tags.map(([k, v]) => `<Tag><Key>${k}</Key><Value>${v}</Value></Tag>`).join('')}</TagSet>`));
    }
    if (method === 'PUT' && !key) { state.buckets.set(bucket, { created: now(), objects: new Map() }); return send(200, ''); }
    if (!b) throw fail('NoSuchBucket', 'The specified bucket does not exist', { status: 404 });
    if (method === 'DELETE' && !key) { if (b.objects.size) throw fail('BucketNotEmpty', 'The bucket you tried to delete is not empty', { status: 409 }); state.buckets.delete(bucket); return send(204, ''); }
    if (method === 'GET' && !key) {
      const prefix = url.searchParams.get('prefix') || '';
      const delim = url.searchParams.get('delimiter');
      const prefixes = new Set();
      let contents = '';
      for (const [k, o] of [...b.objects].sort()) {
        if (!k.startsWith(prefix)) continue;
        const i = delim ? k.indexOf(delim, prefix.length) : -1;
        if (i >= 0) prefixes.add(k.slice(0, i + 1));
        else contents += `<Contents><Key>${esc(k)}</Key><Size>${o.body.length}</Size><LastModified>${o.modified}</LastModified></Contents>`;
      }
      return send(200, xml('ListBucketResult', `<Name>${bucket}</Name><IsTruncated>false</IsTruncated>${contents}${[...prefixes].map((p) => `<CommonPrefixes><Prefix>${esc(p)}</Prefix></CommonPrefixes>`).join('')}`));
    }
    if (method === 'PUT') { b.objects.set(key, { body, type: headers['content-type'] || 'application/octet-stream', modified: now() }); return send(200, '', 'text/plain', { etag: '"1"' }); }
    if (method === 'DELETE') { b.objects.delete(key); return send(204, ''); }
    const o = b.objects.get(key);
    if (!o) throw fail('NoSuchKey', 'The specified key does not exist.', { status: 404 });
    send(200, o.body, o.type, { etag: '"1"' });
  }

  function dynamo(op, p) {
    const t = state.tables.get(p.TableName);
    const need = () => { if (!t) throw fail('ResourceNotFoundException', `Table ${p.TableName} not found`, { json: true }); return t; };
    const keyStr = (tbl, item) => tbl.KeySchema.map((k) => JSON.stringify(item[k.AttributeName])).join('|');
    switch (op) {
      case 'ListTables': return { TableNames: [...state.tables.keys()] };
      case 'CreateTable': state.tables.set(p.TableName, { ...p, TableStatus: 'ACTIVE', CreationDateTime: Date.now() / 1000, TableArn: `arn:aws:dynamodb:us-east-1:${ACCOUNT}:table/${p.TableName}`, items: new Map() }); return {};
      case 'DescribeTable': { const { items, ...rest } = need(); return { Table: { ...rest, ItemCount: items.size } }; }
      case 'DeleteTable': need(); state.tables.delete(p.TableName); return {};
      case 'UpdateTable': need().BillingModeSummary = { BillingMode: p.BillingMode }; t.ProvisionedThroughput = p.ProvisionedThroughput || { ReadCapacityUnits: 0, WriteCapacityUnits: 0 }; return { TableDescription: { TableName: p.TableName } };
      case 'Scan': return { Items: [...need().items.values()], Count: t.items.size };
      case 'PutItem': need().items.set(keyStr(t, p.Item), p.Item); return {};
      case 'DeleteItem': need().items.delete(keyStr(t, p.Key)); return {};
      default: throw fail('UnknownOperationException', op, { json: true });
    }
  }

  function sqs(op, p) {
    const name = p.QueueName || (p.QueueUrl || '').split('/').pop();
    const q = state.queues.get(name);
    const need = () => { if (!q) throw fail('AWS.SimpleQueueService.NonExistentQueue', 'The specified queue does not exist.', { json: true }); return q; };
    const url = (n) => `https://127.0.0.1/${ACCOUNT}/${n}`;
    switch (op) {
      case 'ListQueues': return { QueueUrls: [...state.queues.keys()].map(url) };
      case 'CreateQueue': state.queues.set(name, { attrs: p.Attributes || {}, messages: [] }); return { QueueUrl: url(name) };
      case 'GetQueueUrl': need(); return { QueueUrl: url(name) };
      case 'DeleteQueue': state.queues.delete(name); return {};
      case 'PurgeQueue': need().messages = []; return {};
      case 'GetQueueAttributes': need(); return { Attributes: { VisibilityTimeout: '30', MessageRetentionPeriod: '345600', DelaySeconds: '0', MaximumMessageSize: '262144', ReceiveMessageWaitTimeSeconds: '0', ...q.attrs, QueueArn: `arn:aws:sqs:us-east-1:${ACCOUNT}:${name}`, ApproximateNumberOfMessages: String(q.messages.length), ApproximateNumberOfMessagesNotVisible: '0' } };
      case 'SetQueueAttributes': Object.assign(need().attrs, p.Attributes); return {};
      case 'SendMessage': { const id = crypto.randomUUID(); need().messages.push({ MessageId: id, Body: p.MessageBody, ReceiptHandle: id, Attributes: { ApproximateReceiveCount: '1' } }); return { MessageId: id }; }
      case 'ReceiveMessage': return { Messages: need().messages.slice(0, p.MaxNumberOfMessages || 1) };
      case 'DeleteMessage': need().messages = q.messages.filter((m) => m.ReceiptHandle !== p.ReceiptHandle); return {};
      default: throw fail('UnknownOperation', op, { json: true });
    }
  }

  // RDS: awsQuery with named list members. Like the emulator, a change sets a
  // busy status that settles on the first call after `delay` ms (0: at once).
  function rds(f) {
    for (const map of [state.rdsInstances, state.rdsClusters]) {
      for (const [id, x] of map) if (x.due && Date.now() >= x.due) { if (x.then === null) map.delete(id); else { x.status = x.then; x.due = 0; } }
    }
    const FAMILY = { postgres: 'postgres16', mysql: 'mysql8.0', mariadb: 'mariadb10.11', 'aurora-postgresql': 'aurora-postgresql16', 'aurora-mysql': 'aurora-mysql8.0' };
    const paramGroup = (engine) => { const n = f.DBParameterGroupName; if (!n) return undefined; const g = need(state.rdsParamGroups, n, 'DBParameterGroupNotFound', 'DBParameterGroup'); if (g.family !== FAMILY[engine]) throw fail('InvalidParameterCombination', `The parameter group ${n} with DBParameterGroupFamily ${g.family} cannot be used for this instance. Please use a Parameter Group with DBParameterGroupFamily ${FAMILY[engine]}`); return n; };
    const go = (x, busy, then) => { if (delay) Object.assign(x, { status: busy, due: Date.now() + delay, then }); else x.status = then; return x; };
    const drop = (map, id, x) => { if (delay) go(x, 'deleting', null); else map.delete(id); };
    const arn = (kind, id) => `arn:aws:rds:us-east-1:${ACCOUNT}:${kind}:${id}`;
    const list = (prefix) => Object.keys(f).filter((k) => k.startsWith(prefix)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((k) => f[k]);
    const tags = (a) => `<TagList>${[...(state.rdsTags.get(a) || [])].map(([k, v]) => `<Tag><Key>${esc(k)}</Key><Value>${esc(v)}</Value></Tag>`).join('')}</TagList>`;
    const need = (map, id, code, what) => { const x = map.get(id); if (!x) throw fail(code, `${what} ${id} not found.`, { status: 404 }); return x; };
    const fresh = (map, id, code, what) => { if (map.has(id)) throw fail(code, `${what} already exists`); };
    const secret = (id) => `<MasterUserSecret><SecretArn>arn:aws:secretsmanager:us-east-1:${ACCOUNT}:secret:rds!${id}</SecretArn><SecretStatus>active</SecretStatus></MasterUserSecret>`;
    const port = (engine) => (/postgres/.test(engine) ? 5432 : 3306);
    const sg = (name) => { const g = state.rdsSubnetGroups.get(name); return g ? `<DBSubnetGroup><DBSubnetGroupName>${name}</DBSubnetGroupName><VpcId>${g.vpc}</VpcId><SubnetGroupStatus>Complete</SubnetGroupStatus></DBSubnetGroup>` : ''; };
    const inst = (id, x) => `<DBInstance><DBInstanceIdentifier>${id}</DBInstanceIdentifier><DBInstanceArn>${arn('db', id)}</DBInstanceArn><DBInstanceClass>${x.cls}</DBInstanceClass><Engine>${x.engine}</Engine><EngineVersion>${x.version}</EngineVersion><DBInstanceStatus>${x.status}</DBInstanceStatus><MasterUsername>${esc(x.user || '')}</MasterUsername>${x.dbName ? `<DBName>${esc(x.dbName)}</DBName>` : ''}<Endpoint><Address>${id}.c0000000000.us-east-1.rds.amazonaws.com</Address><Port>${port(x.engine)}</Port></Endpoint><AllocatedStorage>${x.storage}</AllocatedStorage><StorageType>gp2</StorageType><InstanceCreateTime>${x.created}</InstanceCreateTime><BackupRetentionPeriod>${x.backup}</BackupRetentionPeriod><AvailabilityZone>us-east-1a</AvailabilityZone>${sg(x.subnetGroup)}<MultiAZ>false</MultiAZ><PubliclyAccessible>false</PubliclyAccessible><DeletionProtection>${!!x.protect}</DeletionProtection>${x.cluster ? `<DBClusterIdentifier>${x.cluster}</DBClusterIdentifier>` : ''}${x.managed ? secret(id) : ''}<DBParameterGroups><DBParameterGroup><DBParameterGroupName>${x.pg || `default.${FAMILY[x.engine]}`}</DBParameterGroupName><ParameterApplyStatus>${x.pgStatus || 'in-sync'}</ParameterApplyStatus></DBParameterGroup></DBParameterGroups><VpcSecurityGroups><VpcSecurityGroupMembership><VpcSecurityGroupId>sg-default0001</VpcSecurityGroupId><Status>active</Status></VpcSecurityGroupMembership></VpcSecurityGroups>${tags(arn('db', id))}</DBInstance>`;
    const members = (cid) => [...state.rdsInstances].filter(([, x]) => x.cluster === cid).map(([i], n) => `<DBClusterMember><DBInstanceIdentifier>${i}</DBInstanceIdentifier><IsClusterWriter>${n === 0}</IsClusterWriter></DBClusterMember>`).join('');
    const cluster = (id, x) => `<DBCluster><DBClusterIdentifier>${id}</DBClusterIdentifier><DBClusterArn>${arn('cluster', id)}</DBClusterArn><Status>${x.status}</Status><Engine>${x.engine}</Engine><EngineVersion>${x.version}</EngineVersion><Endpoint>${id}.cluster-c0000000000.us-east-1.rds.amazonaws.com</Endpoint><ReaderEndpoint>${id}.cluster-ro-c0000000000.us-east-1.rds.amazonaws.com</ReaderEndpoint><Port>${port(x.engine)}</Port><MasterUsername>${esc(x.user || '')}</MasterUsername>${x.dbName ? `<DatabaseName>${esc(x.dbName)}</DatabaseName>` : ''}<BackupRetentionPeriod>${x.backup}</BackupRetentionPeriod><DeletionProtection>${!!x.protect}</DeletionProtection><ClusterCreateTime>${x.created}</ClusterCreateTime>${x.subnetGroup ? `<DBSubnetGroup>${x.subnetGroup}</DBSubnetGroup>` : ''}${x.managed ? secret(id) : ''}<DBClusterMembers>${members(id)}</DBClusterMembers>${tags(arn('cluster', id))}</DBCluster>`;
    const snap = (id, x) => `<DBSnapshot><DBSnapshotIdentifier>${id}</DBSnapshotIdentifier><DBSnapshotArn>${arn('snapshot', id)}</DBSnapshotArn><DBInstanceIdentifier>${x.source}</DBInstanceIdentifier><Engine>${x.engine}</Engine><EngineVersion>${x.version}</EngineVersion><Status>available</Status><SnapshotType>manual</SnapshotType><AllocatedStorage>${x.storage}</AllocatedStorage><SnapshotCreateTime>${x.created}</SnapshotCreateTime>${tags(arn('snapshot', id))}</DBSnapshot>`;
    const csnap = (id, x) => `<DBClusterSnapshot><DBClusterSnapshotIdentifier>${id}</DBClusterSnapshotIdentifier><DBClusterSnapshotArn>${arn('cluster-snapshot', id)}</DBClusterSnapshotArn><DBClusterIdentifier>${x.source}</DBClusterIdentifier><Engine>${x.engine}</Engine><EngineVersion>${x.version}</EngineVersion><Status>available</Status><SnapshotType>manual</SnapshotType><SnapshotCreateTime>${x.created}</SnapshotCreateTime>${tags(arn('cluster-snapshot', id))}</DBClusterSnapshot>`;
    const pick = (map, key, render) => [...map].filter(([i]) => !f[key] || i === f[key]).map(([i, x]) => render(i, x)).join('');
    const finalSnapshot = (map, id, x) => { if (f.SkipFinalSnapshot !== 'true') { if (!f.FinalDBSnapshotIdentifier) throw fail('InvalidParameterCombination', 'FinalDBSnapshotIdentifier is required unless SkipFinalSnapshot is specified.'); map.set(f.FinalDBSnapshotIdentifier, { source: id, engine: x.engine, version: x.version, storage: x.storage, created: now() }); } };
    const version = (engine) => ({ postgres: '16.4', mysql: '8.0.39', mariadb: '10.11.9', 'aurora-postgresql': '16.4', 'aurora-mysql': '8.0.mysql_aurora.3.08.0' }[engine] || '1.0');
    switch (f.Action) {
      case 'DescribeDBInstances': if (f.DBInstanceIdentifier) need(state.rdsInstances, f.DBInstanceIdentifier, 'DBInstanceNotFound', 'DBInstance'); return `<DBInstances>${pick(state.rdsInstances, 'DBInstanceIdentifier', inst)}</DBInstances>`;
      case 'CreateDBInstance': {
        const id = f.DBInstanceIdentifier;
        if (!id) throw fail('MissingParameter', 'The request must contain the parameter DBInstanceIdentifier.');
        fresh(state.rdsInstances, id, 'DBInstanceAlreadyExists', 'DB instance');
        if (f.DBClusterIdentifier) need(state.rdsClusters, f.DBClusterIdentifier, 'DBClusterNotFoundFault', 'DBCluster');
        else if (!f.MasterUsername || (!f.MasterUserPassword && f.ManageMasterUserPassword !== 'true')) throw fail('InvalidParameterValue', 'The parameter MasterUserPassword must be provided and must not be blank.');
        if (f.DBSubnetGroupName) need(state.rdsSubnetGroups, f.DBSubnetGroupName, 'DBSubnetGroupNotFoundFault', 'DBSubnetGroup');
        const x = { engine: f.Engine, version: f.EngineVersion || version(f.Engine), cls: f.DBInstanceClass, user: f.MasterUsername, dbName: f.DBName, storage: f.AllocatedStorage || (f.DBClusterIdentifier ? 1 : 20), backup: 1, created: now(), subnetGroup: f.DBSubnetGroupName, cluster: f.DBClusterIdentifier, managed: f.ManageMasterUserPassword === 'true', pg: paramGroup(f.Engine) };
        state.rdsInstances.set(id, go(x, 'creating', 'available'));
        return inst(id, x);
      }
      case 'ModifyDBInstance': {
        const x = need(state.rdsInstances, f.DBInstanceIdentifier, 'DBInstanceNotFound', 'DBInstance');
        if (f.AllocatedStorage && Number(f.AllocatedStorage) < Number(x.storage)) throw fail('InvalidParameterCombination', 'Invalid storage size for engine: allocated storage can only increase.');
        Object.assign(x, { cls: f.DBInstanceClass || x.cls, storage: f.AllocatedStorage || x.storage, backup: f.BackupRetentionPeriod ?? x.backup, protect: f.DeletionProtection ? f.DeletionProtection === 'true' : x.protect });
        if (f.DBParameterGroupName && f.DBParameterGroupName !== x.pg) Object.assign(x, { pg: paramGroup(x.engine), pgStatus: 'pending-reboot' });
        go(x, 'modifying', 'available');
        return inst(f.DBInstanceIdentifier, x);
      }
      case 'StartDBInstance': case 'StopDBInstance': case 'RebootDBInstance': {
        const x = need(state.rdsInstances, f.DBInstanceIdentifier, 'DBInstanceNotFound', 'DBInstance');
        if (f.Action === 'StopDBInstance' && x.cluster) throw fail('InvalidDBInstanceState', 'This DB instance is part of a cluster. Stop the cluster instead.');
        if (f.Action === 'StartDBInstance' && x.status !== 'stopped') throw fail('InvalidDBInstanceState', `Instance ${f.DBInstanceIdentifier} is not stopped, cannot be started.`);
        if (f.Action === 'RebootDBInstance') x.pgStatus = 'in-sync';
        go(x, { StopDBInstance: 'stopping', StartDBInstance: 'starting', RebootDBInstance: 'rebooting' }[f.Action], f.Action === 'StopDBInstance' ? 'stopped' : 'available');
        return inst(f.DBInstanceIdentifier, x);
      }
      case 'DeleteDBInstance': {
        const x = need(state.rdsInstances, f.DBInstanceIdentifier, 'DBInstanceNotFound', 'DBInstance');
        if (x.protect) throw fail('InvalidParameterCombination', 'Cannot delete protected DB Instance, please disable deletion protection and try again.');
        if (!x.cluster) finalSnapshot(state.rdsSnapshots, f.DBInstanceIdentifier, x);
        drop(state.rdsInstances, f.DBInstanceIdentifier, x);
        return inst(f.DBInstanceIdentifier, { ...x, status: 'deleting' });
      }
      case 'DescribeDBClusters': if (f.DBClusterIdentifier) need(state.rdsClusters, f.DBClusterIdentifier, 'DBClusterNotFoundFault', 'DBCluster'); return `<DBClusters>${pick(state.rdsClusters, 'DBClusterIdentifier', cluster)}</DBClusters>`;
      case 'CreateDBCluster': {
        fresh(state.rdsClusters, f.DBClusterIdentifier, 'DBClusterAlreadyExistsFault', 'DB cluster');
        const x = { engine: f.Engine, version: f.EngineVersion || version(f.Engine), user: f.MasterUsername, dbName: f.DatabaseName, backup: 1, created: now(), subnetGroup: f.DBSubnetGroupName, managed: f.ManageMasterUserPassword === 'true' };
        state.rdsClusters.set(f.DBClusterIdentifier, go(x, 'creating', 'available'));
        return cluster(f.DBClusterIdentifier, x);
      }
      case 'ModifyDBCluster': { const x = need(state.rdsClusters, f.DBClusterIdentifier, 'DBClusterNotFoundFault', 'DBCluster'); Object.assign(x, { backup: f.BackupRetentionPeriod ?? x.backup, protect: f.DeletionProtection ? f.DeletionProtection === 'true' : x.protect }); go(x, 'modifying', 'available'); return cluster(f.DBClusterIdentifier, x); }
      case 'StartDBCluster': case 'StopDBCluster': { const x = need(state.rdsClusters, f.DBClusterIdentifier, 'DBClusterNotFoundFault', 'DBCluster'); const stop = f.Action === 'StopDBCluster'; for (const i of [x, ...[...state.rdsInstances.values()].filter((i) => i.cluster === f.DBClusterIdentifier)]) go(i, stop ? 'stopping' : 'starting', stop ? 'stopped' : 'available'); return cluster(f.DBClusterIdentifier, x); }
      case 'DeleteDBCluster': {
        const x = need(state.rdsClusters, f.DBClusterIdentifier, 'DBClusterNotFoundFault', 'DBCluster');
        if (x.protect) throw fail('InvalidParameterCombination', 'Cannot delete protected Cluster, please disable deletion protection and try again.');
        if ([...state.rdsInstances.values()].some((i) => i.cluster === f.DBClusterIdentifier && i.status !== 'deleting')) throw fail('InvalidDBClusterStateFault', 'Cluster cannot be deleted, it still contains DB instances in non-deleting state.');
        finalSnapshot(state.rdsClusterSnapshots, f.DBClusterIdentifier, x);
        drop(state.rdsClusters, f.DBClusterIdentifier, x);
        return cluster(f.DBClusterIdentifier, { ...x, status: 'deleting' });
      }
      case 'DescribeDBSnapshots': return `<DBSnapshots>${pick(state.rdsSnapshots, 'DBSnapshotIdentifier', snap)}</DBSnapshots>`;
      case 'CreateDBSnapshot': { const x = need(state.rdsInstances, f.DBInstanceIdentifier, 'DBInstanceNotFound', 'DBInstance'); fresh(state.rdsSnapshots, f.DBSnapshotIdentifier, 'DBSnapshotAlreadyExists', 'Cannot create the snapshot because a snapshot with the identifier'); const s = { source: f.DBInstanceIdentifier, engine: x.engine, version: x.version, storage: x.storage, created: now() }; state.rdsSnapshots.set(f.DBSnapshotIdentifier, s); return snap(f.DBSnapshotIdentifier, s); }
      case 'DeleteDBSnapshot': { const s = need(state.rdsSnapshots, f.DBSnapshotIdentifier, 'DBSnapshotNotFound', 'DBSnapshot'); state.rdsSnapshots.delete(f.DBSnapshotIdentifier); return snap(f.DBSnapshotIdentifier, s); }
      case 'RestoreDBInstanceFromDBSnapshot': {
        const s = need(state.rdsSnapshots, f.DBSnapshotIdentifier, 'DBSnapshotNotFound', 'DBSnapshot');
        fresh(state.rdsInstances, f.DBInstanceIdentifier, 'DBInstanceAlreadyExists', 'DB instance');
        const x = { engine: s.engine, version: s.version, cls: f.DBInstanceClass || 'db.t3.micro', storage: s.storage, backup: 1, created: now() };
        state.rdsInstances.set(f.DBInstanceIdentifier, go(x, 'creating', 'available'));
        return inst(f.DBInstanceIdentifier, x);
      }
      case 'DescribeDBClusterSnapshots': return `<DBClusterSnapshots>${pick(state.rdsClusterSnapshots, 'DBClusterSnapshotIdentifier', csnap)}</DBClusterSnapshots>`;
      case 'CreateDBClusterSnapshot': { const x = need(state.rdsClusters, f.DBClusterIdentifier, 'DBClusterNotFoundFault', 'DBCluster'); fresh(state.rdsClusterSnapshots, f.DBClusterSnapshotIdentifier, 'DBClusterSnapshotAlreadyExistsFault', 'Cluster snapshot'); const s = { source: f.DBClusterIdentifier, engine: x.engine, version: x.version, created: now() }; state.rdsClusterSnapshots.set(f.DBClusterSnapshotIdentifier, s); return csnap(f.DBClusterSnapshotIdentifier, s); }
      case 'DeleteDBClusterSnapshot': { const s = need(state.rdsClusterSnapshots, f.DBClusterSnapshotIdentifier, 'DBClusterSnapshotNotFoundFault', 'DBClusterSnapshot'); state.rdsClusterSnapshots.delete(f.DBClusterSnapshotIdentifier); return csnap(f.DBClusterSnapshotIdentifier, s); }
      case 'RestoreDBClusterFromSnapshot': {
        const s = need(state.rdsClusterSnapshots, f.SnapshotIdentifier, 'DBClusterSnapshotNotFoundFault', 'DBClusterSnapshot');
        fresh(state.rdsClusters, f.DBClusterIdentifier, 'DBClusterAlreadyExistsFault', 'DB cluster');
        const x = { engine: s.engine, version: s.version, backup: 1, created: now() };
        state.rdsClusters.set(f.DBClusterIdentifier, go(x, 'creating', 'available'));
        return cluster(f.DBClusterIdentifier, x);
      }
      case 'DescribeDBSubnetGroups': return `<DBSubnetGroups>${pick(state.rdsSubnetGroups, 'DBSubnetGroupName', (n, g) => `<DBSubnetGroup><DBSubnetGroupName>${n}</DBSubnetGroupName><DBSubnetGroupArn>${arn('subgrp', n)}</DBSubnetGroupArn><DBSubnetGroupDescription>${esc(g.desc)}</DBSubnetGroupDescription><VpcId>${g.vpc}</VpcId><SubnetGroupStatus>Complete</SubnetGroupStatus><Subnets>${g.subnets.map((s) => `<Subnet><SubnetIdentifier>${s}</SubnetIdentifier><SubnetAvailabilityZone><Name>${state.subnets.get(s)?.az || ''}</Name></SubnetAvailabilityZone><SubnetStatus>Active</SubnetStatus></Subnet>`).join('')}</Subnets></DBSubnetGroup>`)}</DBSubnetGroups>`;
      case 'CreateDBSubnetGroup': {
        fresh(state.rdsSubnetGroups, f.DBSubnetGroupName, 'DBSubnetGroupAlreadyExists', 'DB subnet group');
        const subnets = list('SubnetIds.SubnetIdentifier.');
        for (const s of subnets) if (!state.subnets.has(s)) throw fail('InvalidSubnet', `The subnet ${s} does not exist.`);
        if (new Set(subnets.map((s) => state.subnets.get(s).az)).size < 2) throw fail('DBSubnetGroupDoesNotCoverEnoughAZs', 'The DB subnet group doesn\'t meet Availability Zone (AZ) coverage requirement. Current AZ coverage: 1. Add subnets to cover at least 2 AZs.');
        state.rdsSubnetGroups.set(f.DBSubnetGroupName, { desc: f.DBSubnetGroupDescription, vpc: state.subnets.get(subnets[0]).vpc, subnets });
        return '';
      }
      case 'DeleteDBSubnetGroup': {
        need(state.rdsSubnetGroups, f.DBSubnetGroupName, 'DBSubnetGroupNotFoundFault', 'DBSubnetGroup');
        if ([...state.rdsInstances.values(), ...state.rdsClusters.values()].some((x) => x.subnetGroup === f.DBSubnetGroupName)) throw fail('InvalidDBSubnetGroupStateFault', `Cannot delete the subnet group '${f.DBSubnetGroupName}' because at least one database instance is still using it.`);
        state.rdsSubnetGroups.delete(f.DBSubnetGroupName);
        return '';
      }
      case 'DescribeDBParameterGroups': return `<DBParameterGroups>${pick(state.rdsParamGroups, 'DBParameterGroupName', (n, g) => `<DBParameterGroup><DBParameterGroupName>${n}</DBParameterGroupName><DBParameterGroupArn>${arn('pg', n)}</DBParameterGroupArn><DBParameterGroupFamily>${g.family}</DBParameterGroupFamily><Description>${esc(g.desc)}</Description></DBParameterGroup>`)}</DBParameterGroups>`;
      case 'CreateDBParameterGroup': fresh(state.rdsParamGroups, f.DBParameterGroupName, 'DBParameterGroupAlreadyExists', 'Parameter group'); state.rdsParamGroups.set(f.DBParameterGroupName, { family: f.DBParameterGroupFamily, desc: f.Description, params: { max_connections: '100' } }); return '';
      case 'DeleteDBParameterGroup': if (f.DBParameterGroupName.startsWith('default.')) throw fail('InvalidDBParameterGroupState', 'Default DBParameterGroup cannot be deleted'); need(state.rdsParamGroups, f.DBParameterGroupName, 'DBParameterGroupNotFound', 'DBParameterGroup'); state.rdsParamGroups.delete(f.DBParameterGroupName); return '';
      case 'DescribeDBParameters': { const g = need(state.rdsParamGroups, f.DBParameterGroupName, 'DBParameterGroupNotFound', 'DBParameterGroup'); return `<Parameters>${Object.entries(g.params).map(([k, v]) => `<Parameter><ParameterName>${k}</ParameterName><ParameterValue>${esc(v)}</ParameterValue><Description>Sets the maximum number of concurrent connections.</Description><Source>${g.changed?.has(k) ? 'user' : 'engine-default'}</Source><ApplyType>static</ApplyType><DataType>integer</DataType><AllowedValues>6-8388607</AllowedValues><IsModifiable>true</IsModifiable></Parameter>`).join('')}</Parameters>`; }
      case 'ModifyDBParameterGroup': {
        if (f.DBParameterGroupName.startsWith('default.')) throw fail('InvalidParameterValue', 'Default parameter groups cannot be modified.');
        const g = need(state.rdsParamGroups, f.DBParameterGroupName, 'DBParameterGroupNotFound', 'DBParameterGroup');
        const name = f['Parameters.Parameter.1.ParameterName'];
        if (!(name in g.params)) throw fail('InvalidParameterValue', `Could not find parameter with name: ${name}`);
        g.params[name] = f['Parameters.Parameter.1.ParameterValue'];
        g.changed = g.changed || new Set();
        g.changed.add(name);
        return `<DBParameterGroupName>${f.DBParameterGroupName}</DBParameterGroupName>`;
      }
      case 'DescribeDBEngineVersions': return `<DBEngineVersions>${['postgres16', 'mysql8.0', 'mariadb10.11', 'aurora-postgresql16', 'aurora-mysql8.0'].map((fam) => `<DBEngineVersion><DBParameterGroupFamily>${fam}</DBParameterGroupFamily></DBEngineVersion>`).join('')}</DBEngineVersions>`;
      case 'AddTagsToResource': { const t = state.rdsTags.get(f.ResourceName) || new Map(); for (let i = 1; f[`Tags.Tag.${i}.Key`]; i++) t.set(f[`Tags.Tag.${i}.Key`], f[`Tags.Tag.${i}.Value`] || ''); state.rdsTags.set(f.ResourceName, t); return ''; }
      case 'RemoveTagsFromResource': { const t = state.rdsTags.get(f.ResourceName); for (const k of list('TagKeys.member.')) t?.delete(k); return ''; }
      default: throw fail('InvalidAction', f.Action);
    }
  }

  function iam(f) {
    const role = () => { const r = state.roles.get(f.RoleName); if (!r) throw fail('NoSuchEntity', 'The role cannot be found.', { status: 404 }); return r; };
    const group = () => { const g = state.groups.get(f.GroupName); if (!g) throw fail('NoSuchEntity', 'The group cannot be found.', { status: 404 }); return g; };
    const policy = () => { const x = state.policies.get(f.PolicyArn); if (!x) throw fail('NoSuchEntity', 'Policy not found.', { status: 404 }); return x; };
    const owner = () => { const o = f.UserName ? state.users.get(f.UserName) : f.GroupName ? group() : role(); if (!o) throw fail('NoSuchEntity', 'The user cannot be found.', { status: 404 }); return o; };
    const inlineOf = () => (owner().inline ||= {});
    // Attached policy ARNs of the user, group or role the request names.
    const attachments = () => {
      const owner = f.UserName ? state.users.get(f.UserName) : f.GroupName ? group() : role();
      if (!owner) throw fail('NoSuchEntity', 'The user cannot be found.', { status: 404 });
      owner.policies = owner.policies || new Set();
      return owner.policies;
    };
    const user = (n, u) => `<UserName>${n}</UserName><UserId>AIDA${n.toUpperCase()}</UserId><Arn>arn:aws:iam::${ACCOUNT}:user/${n}</Arn><CreateDate>${u.created}</CreateDate>`;
    switch (f.Action) {
      case 'ListUsers': return `<Users>${[...state.users].map(([n, u]) => `<member>${user(n, u)}</member>`).join('')}</Users><IsTruncated>false</IsTruncated>`;
      case 'CreateUser': state.users.set(f.UserName, { created: now(), keys: [] }); return `<User>${user(f.UserName, state.users.get(f.UserName))}</User>`;
      case 'GetUser': { const u = state.users.get(f.UserName); if (!u) throw fail('NoSuchEntity', 'The user cannot be found.', { status: 404 }); return `<User>${user(f.UserName, u)}</User>`; }
      case 'DeleteUser': { const u = state.users.get(f.UserName); if (u?.keys.length || u?.policies?.size || Object.keys(u?.inline || {}).length || [...state.groups.values()].some((g) => g.users.has(f.UserName))) throw fail('DeleteConflict', 'Cannot delete entity, must remove dependent entities first.', { status: 409 }); state.users.delete(f.UserName); return ''; }
      case 'ListAccessKeys': return `<AccessKeyMetadata>${(state.users.get(f.UserName)?.keys || []).map((k) => `<member><AccessKeyId>${k.id}</AccessKeyId><Status>Active</Status><CreateDate>${k.created}</CreateDate></member>`).join('')}</AccessKeyMetadata>`;
      case 'CreateAccessKey': {
        const k = { id: accessKeyId(), secret: crypto.randomBytes(20).toString('hex'), created: now() };
        state.users.get(f.UserName).keys.push(k);
        state.keys.set(k.id, f.UserName);
        return `<AccessKey><UserName>${f.UserName}</UserName><AccessKeyId>${k.id}</AccessKeyId><Status>Active</Status><SecretAccessKey>${k.secret}</SecretAccessKey></AccessKey>`;
      }
      case 'DeleteAccessKey': { const u = state.users.get(f.UserName); u.keys = u.keys.filter((k) => k.id !== f.AccessKeyId); state.keys.delete(f.AccessKeyId); return ''; }
      case 'ListGroups': return `<Groups>${[...state.groups].map(([n, g]) => `<member><GroupName>${n}</GroupName><Arn>arn:aws:iam::${ACCOUNT}:group/${n}</Arn><CreateDate>${g.created}</CreateDate></member>`).join('')}</Groups>`;
      case 'CreateGroup': state.groups.set(f.GroupName, { created: now(), users: new Set(), policies: new Set() }); return '';
      case 'DeleteGroup': { const g = group(); if (g.users.size || g.policies.size || Object.keys(g.inline || {}).length) throw fail('DeleteConflict', 'Cannot delete entity, must remove users from group first.', { status: 409 }); state.groups.delete(f.GroupName); return ''; }
      case 'ListPolicies': return `<Policies>${[...state.policies].map(([a, x]) => `<member><PolicyName>${x.name}</PolicyName><Arn>${a}</Arn><AttachmentCount>0</AttachmentCount><CreateDate>${x.created}</CreateDate></member>`).join('')}</Policies>`;
      case 'CreatePolicy': state.policies.set(`arn:aws:iam::${ACCOUNT}:policy/${f.PolicyName}`, { name: f.PolicyName, created: now(), def: 'v1', next: 1, versions: [{ id: 'v1', doc: f.PolicyDocument, created: now() }] }); return '';
      case 'DeletePolicy': state.policies.delete(f.PolicyArn); return '';
      case 'ListRoles': return `<Roles>${[...state.roles].map(([n, r]) => `<member><RoleName>${n}</RoleName><Arn>arn:aws:iam::${ACCOUNT}:role/${n}</Arn><CreateDate>${r.created}</CreateDate></member>`).join('')}</Roles>`;
      case 'CreateRole': state.roles.set(f.RoleName, { created: now(), trust: f.AssumeRolePolicyDocument }); return '';
      case 'GetRole': { const r = state.roles.get(f.RoleName); if (!r) throw fail('NoSuchEntity', 'The role cannot be found.', { status: 404 }); return `<Role><RoleName>${f.RoleName}</RoleName><Arn>arn:aws:iam::${ACCOUNT}:role/${f.RoleName}</Arn><Path>/</Path>${r.desc ? `<Description>${esc(r.desc)}</Description>` : ''}<MaxSessionDuration>${r.maxSession || 3600}</MaxSessionDuration><AssumeRolePolicyDocument>${encodeURIComponent(r.trust || '{}')}</AssumeRolePolicyDocument><CreateDate>${r.created}</CreateDate></Role>`; }
      case 'UpdateRole': Object.assign(role(), { desc: f.Description, maxSession: f.MaxSessionDuration }); return '';
      case 'UpdateAssumeRolePolicy': role().trust = f.PolicyDocument; return '';
      case 'ListAttachedUserPolicies': case 'ListAttachedGroupPolicies': case 'ListAttachedRolePolicies': return `<AttachedPolicies>${[...attachments(f)].map((a) => `<member><PolicyName>${state.policies.get(a)?.name}</PolicyName><PolicyArn>${a}</PolicyArn></member>`).join('')}</AttachedPolicies>`;
      case 'AttachUserPolicy': case 'AttachGroupPolicy': case 'AttachRolePolicy': attachments(f).add(f.PolicyArn); return '';
      case 'DetachUserPolicy': case 'DetachGroupPolicy': case 'DetachRolePolicy': attachments(f).delete(f.PolicyArn); return '';
      case 'ListUserPolicies': case 'ListGroupPolicies': case 'ListRolePolicies': return `<PolicyNames>${Object.keys(inlineOf()).map((n) => `<member>${n}</member>`).join('')}</PolicyNames><IsTruncated>false</IsTruncated>`;
      case 'PutUserPolicy': case 'PutGroupPolicy': case 'PutRolePolicy': inlineOf()[f.PolicyName] = f.PolicyDocument; return '';
      case 'DeleteUserPolicy': case 'DeleteGroupPolicy': case 'DeleteRolePolicy': delete inlineOf()[f.PolicyName]; return '';
      case 'GetUserPolicy': case 'GetGroupPolicy': case 'GetRolePolicy': { const d = inlineOf()[f.PolicyName]; if (d == null) throw fail('NoSuchEntity', `The policy ${f.PolicyName} cannot be found.`, { status: 404 }); return `<PolicyName>${f.PolicyName}</PolicyName><PolicyDocument>${encodeURIComponent(d)}</PolicyDocument>`; }
      case 'ListGroupsForUser': return `<Groups>${[...state.groups].filter(([, g]) => g.users.has(f.UserName)).map(([n]) => `<member><GroupName>${n}</GroupName></member>`).join('')}</Groups>`;
      case 'ListInstanceProfilesForRole': return '<InstanceProfiles></InstanceProfiles>';
      case 'ListEntitiesForPolicy': {
        const has = (o) => o.policies?.has(f.PolicyArn);
        return `<PolicyUsers>${[...state.users].filter(([, u]) => has(u)).map(([n]) => `<member><UserName>${n}</UserName></member>`).join('')}</PolicyUsers><PolicyGroups>${[...state.groups].filter(([, g]) => has(g)).map(([n]) => `<member><GroupName>${n}</GroupName></member>`).join('')}</PolicyGroups><PolicyRoles>${[...state.roles].filter(([, r]) => has(r)).map(([n]) => `<member><RoleName>${n}</RoleName></member>`).join('')}</PolicyRoles>`;
      }
      case 'AddUserToGroup': group().users.add(f.UserName); return '';
      case 'RemoveUserFromGroup': group().users.delete(f.UserName); return '';
      case 'GetGroup': return `<Group><GroupName>${f.GroupName}</GroupName></Group><Users>${[...group().users].map((n) => `<member>${user(n, state.users.get(n) || { created: now() })}</member>`).join('')}</Users>`;
      case 'GetPolicy': { const x = policy(); return `<Policy><PolicyName>${x.name}</PolicyName><Arn>${f.PolicyArn}</Arn><DefaultVersionId>${x.def}</DefaultVersionId><AttachmentCount>0</AttachmentCount></Policy>`; }
      case 'GetPolicyVersion': { const x = policy(); const v = x.versions.find((v) => v.id === f.VersionId); if (!v) throw fail('NoSuchEntity', 'Policy version not found.', { status: 404 }); return `<PolicyVersion><Document>${encodeURIComponent(v.doc)}</Document><VersionId>${v.id}</VersionId><IsDefaultVersion>${v.id === x.def}</IsDefaultVersion></PolicyVersion>`; }
      case 'ListPolicyVersions': { const x = policy(); return `<Versions>${x.versions.map((v) => `<member><VersionId>${v.id}</VersionId><IsDefaultVersion>${v.id === x.def}</IsDefaultVersion><CreateDate>${v.created}</CreateDate></member>`).join('')}</Versions>`; }
      case 'CreatePolicyVersion': {
        const x = policy();
        if (x.versions.length >= 5) throw fail('LimitExceeded', 'A managed policy can have up to 5 versions.', { status: 409 });
        const v = { id: `v${++x.next}`, doc: f.PolicyDocument, created: now() };
        x.versions.push(v);
        if (f.SetAsDefault === 'true') x.def = v.id;
        return `<PolicyVersion><VersionId>${v.id}</VersionId><IsDefaultVersion>${v.id === x.def}</IsDefaultVersion></PolicyVersion>`;
      }
      case 'DeletePolicyVersion': { const x = policy(); if (x.def === f.VersionId) throw fail('DeleteConflict', 'Cannot delete the default version.', { status: 409 }); x.versions = x.versions.filter((v) => v.id !== f.VersionId); return ''; }
      case 'DeleteRole': { const r = role(); if (r.policies?.size || Object.keys(r.inline || {}).length) throw fail('DeleteConflict', 'Cannot delete entity, must detach all policies first.', { status: 409 }); state.roles.delete(f.RoleName); return ''; }
      default: throw fail('InvalidAction', f.Action);
    }
  }

  function sns(f) {
    const arn = (n) => `arn:aws:sns:us-east-1:${ACCOUNT}:${n}`;
    const entries = (o) => `<Attributes>${Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `<entry><key>${k}</key><value>${esc(v)}</value></entry>`).join('')}</Attributes>`;
    const sub = () => { const x = [...state.topics.values()].flatMap((t) => t.subs).find((x) => x.arn === f.SubscriptionArn); if (!x) throw fail('NotFound', 'Subscription does not exist', { status: 404 }); return x; };
    const topic = (a) => { const t = state.topics.get(a); if (!t) throw fail('NotFound', 'Topic does not exist', { status: 404 }); return t; };
    switch (f.Action) {
      case 'ListSubscriptions': return `<Subscriptions>${[...state.topics].flatMap(([a, t]) => t.subs.map((x) => `<member><SubscriptionArn>${x.arn}</SubscriptionArn><Protocol>${x.protocol}</Protocol><Endpoint>${esc(x.endpoint)}</Endpoint><TopicArn>${a}</TopicArn></member>`)).join('')}</Subscriptions>`;
      case 'ListTopics': return `<Topics>${[...state.topics.keys()].map((a) => `<member><TopicArn>${a}</TopicArn></member>`).join('')}</Topics>`;
      case 'CreateTopic': state.topics.set(arn(f.Name), { subs: [], published: 0 }); return `<TopicArn>${arn(f.Name)}</TopicArn>`;
      case 'DeleteTopic': state.topics.delete(f.TopicArn); return '';
      case 'GetTopicAttributes': { const t = topic(f.TopicArn); return entries({ TopicArn: f.TopicArn, SubscriptionsConfirmed: t.subs.length, ...t.attrs }); }
      case 'SetTopicAttributes': { const t = topic(f.TopicArn); t.attrs = t.attrs || {}; t.attrs[f.AttributeName] = f.AttributeValue; return ''; }
      case 'SetSubscriptionAttributes': sub().attrs[f.AttributeName] = f.AttributeValue; return '';
      case 'ListSubscriptionsByTopic': return `<Subscriptions>${topic(f.TopicArn).subs.map((x) => `<member><SubscriptionArn>${x.arn}</SubscriptionArn><Protocol>${x.protocol}</Protocol><Endpoint>${esc(x.endpoint)}</Endpoint><TopicArn>${f.TopicArn}</TopicArn></member>`).join('')}</Subscriptions>`;
      case 'Subscribe': { const x = { arn: `${f.TopicArn}:${crypto.randomUUID()}`, protocol: f.Protocol, endpoint: f.Endpoint, attrs: {} }; topic(f.TopicArn).subs.push(x); return `<SubscriptionArn>${x.arn}</SubscriptionArn>`; }
      case 'GetSubscriptionAttributes': return entries({ SubscriptionArn: f.SubscriptionArn, PendingConfirmation: 'false', ...sub().attrs });
      case 'Unsubscribe': for (const t of state.topics.values()) t.subs = t.subs.filter((x) => x.arn !== f.SubscriptionArn); return '';
      case 'Publish': topic(f.TopicArn).published++; return `<MessageId>${crypto.randomUUID()}</MessageId>`;
      default: throw fail('InvalidAction', f.Action);
    }
  }

  // ec2 query protocol: Name.N list params, <item> lists, no Result wrapper.
  function ec2(f) {
    const list = (name) => Object.keys(f).filter((k) => k.startsWith(name + '.')).map((k) => f[k]);
    const id = (prefix) => `${prefix}-${crypto.randomBytes(8).toString('hex').slice(0, 17)}`;
    const items = (tag, arr) => `<${tag}>${arr.map((x) => `<item>${x}</item>`).join('')}</${tag}>`;
    const nameFromSpec = (rid) => { if (f['TagSpecification.1.Tag.1.Key']) state.tags.set(rid, new Map([[f['TagSpecification.1.Tag.1.Key'], f['TagSpecification.1.Tag.1.Value'] || '']])); };
    const tagSet = (rid) => items('tagSet', [...(state.tags.get(rid) || [])].map(([k, v]) => `<key>${esc(k)}</key><value>${esc(v)}</value>`));
    const perms = (rules) => rules.map((r) => `<ipProtocol>${r.protocol}</ipProtocol>${r.protocol === '-1' ? '' : `<fromPort>${r.from}</fromPort><toPort>${r.to}</toPort>`}${items('ipRanges', [`<cidrIp>${r.cidr}</cidrIp>`])}`);
    const rule = () => ({ protocol: f['IpPermissions.1.IpProtocol'], from: f['IpPermissions.1.FromPort'], to: f['IpPermissions.1.ToPort'], cidr: f['IpPermissions.1.IpRanges.1.CidrIp'] });
    const same = (a, b) => a.protocol === b.protocol && a.cidr === b.cidr && (a.protocol === '-1' || a.from === b.from);
    const inst = (i, x) => `<instanceId>${i}</instanceId><imageId>${x.ami}</imageId><instanceState><code>16</code><name>${x.state}</name></instanceState><instanceType>${x.type}</instanceType><privateIpAddress>10.0.0.${x.n}</privateIpAddress><launchTime>${x.launched}</launchTime>${x.key ? `<keyName>${x.key}</keyName>` : ''}<placement><availabilityZone>us-east-1a</availabilityZone></placement><vpcId>vpc-default0001</vpcId><subnetId>subnet-a0001</subnetId><privateDnsName>ip-10-0-0-${x.n}.ec2.internal</privateDnsName><architecture>x86_64</architecture><rootDeviceName>/dev/xvda</rootDeviceName><rootDeviceType>ebs</rootDeviceType>${items('groupSet', (x.sgs || [x.sg || 'sg-default0001']).map((g) => `<groupId>${g}</groupId><groupName>${esc(state.sgs.get(g)?.name || 'default')}</groupName>`))}${items('blockDeviceMapping', [`<deviceName>/dev/xvda</deviceName><ebs><volumeId>vol-root${x.n}</volumeId><status>attached</status></ebs>`])}${tagSet(i)}`;
    const setState = (st) => { for (const i of list('InstanceId')) { const x = state.instances.get(i); if (x) x.state = st; } return items('instancesSet', list('InstanceId').map((i) => `<instanceId>${i}</instanceId>`)); };
    switch (f.Action) {
      case 'DescribeInstances': return items('reservationSet', [...state.instances].filter(([, x]) => x.state !== 'gone').map(([i, x]) => `<reservationId>r-1</reservationId>${items('instancesSet', [inst(i, x)])}`));
      case 'RunInstances': {
        const out = [];
        for (let n = 0; n < Number(f.MinCount || 1); n++) {
          const i = id('i');
          const x = { ami: f.ImageId, type: f.InstanceType || 't3.micro', state: 'running', key: f.KeyName, sg: f['SecurityGroupId.1'], name: f['TagSpecification.1.Tag.1.Value'], launched: now(), n: state.instances.size + 4 };
          state.instances.set(i, x);
          if (x.name) state.tags.set(i, new Map([['Name', x.name]]));
          out.push(inst(i, x));
        }
        return `<reservationId>r-1</reservationId>${items('instancesSet', out)}`;
      }
      case 'CreateTags': for (const r of list('ResourceId')) { const m = state.tags.get(r) || new Map(); for (let n = 1; f[`Tag.${n}.Key`]; n++) m.set(f[`Tag.${n}.Key`], f[`Tag.${n}.Value`] || ''); state.tags.set(r, m); } return '<return>true</return>';
      case 'DeleteTags': for (const r of list('ResourceId')) for (let n = 1; f[`Tag.${n}.Key`]; n++) state.tags.get(r)?.delete(f[`Tag.${n}.Key`]); return '<return>true</return>';
      case 'ModifyInstanceAttribute': {
        const x = state.instances.get(f.InstanceId);
        if (f['InstanceType.Value']) { if (x.state !== 'stopped') throw fail('IncorrectInstanceState', 'The instance must be stopped to change its type.'); x.type = f['InstanceType.Value']; }
        if (list('GroupId').length) x.sgs = list('GroupId');
        return '<return>true</return>';
      }
      case 'ModifyImageAttribute': state.images.get(f.ImageId).desc = f['Description.Value']; return '<return>true</return>';
      case 'ModifyVolume': {
        const v = state.volumes.get(f.VolumeId);
        if (f.Size && Number(f.Size) < Number(v.size)) throw fail('InvalidParameterValue', 'New size cannot be smaller than the existing size.');
        Object.assign(v, { size: f.Size || v.size, type: f.VolumeType || v.type, iops: f.Iops || v.iops });
        return '<volumeModification><modificationState>completed</modificationState></volumeModification>';
      }
      case 'StartInstances': return setState('running');
      case 'StopInstances': return setState('stopped');
      case 'TerminateInstances': return setState('terminated');
      case 'DescribeImages': return items('imagesSet', [...state.images].map(([i, x]) => `<imageId>${i}</imageId><name>${esc(x.name)}</name><imageState>available</imageState><creationDate>${x.created}</creationDate>${x.desc ? `<description>${esc(x.desc)}</description>` : ''}${tagSet(i)}`));
      case 'CreateImage': { const i = id('ami'); state.images.set(i, { name: f.Name, created: now() }); return `<imageId>${i}</imageId>`; }
      case 'DeregisterImage': state.images.delete(f.ImageId); return '<return>true</return>';
      case 'DescribeVolumes': return items('volumeSet', [...state.volumes].map(([i, x]) => `<volumeId>${i}</volumeId><size>${x.size}</size><volumeType>${x.type}</volumeType><status>available</status><availabilityZone>${x.az}</availabilityZone><createTime>${x.created}</createTime>${x.iops ? `<iops>${x.iops}</iops>` : ''}${tagSet(i)}`));
      case 'CreateVolume': { const i = id('vol'); state.volumes.set(i, { size: f.Size || state.snapshots.get(f.SnapshotId)?.size || 8, type: f.VolumeType || 'gp3', az: f.AvailabilityZone, created: now() }); return `<volumeId>${i}</volumeId>`; }
      case 'DeleteVolume': state.volumes.delete(f.VolumeId); return '<return>true</return>';
      case 'DescribeAvailabilityZones': return items('availabilityZoneInfo', ['us-east-1a', 'us-east-1b'].map((z) => `<zoneName>${z}</zoneName><zoneState>available</zoneState>`));
      case 'DescribeVpcs': return items('vpcSet', [...state.vpcs].map(([i, v]) => `<vpcId>${i}</vpcId><state>available</state><cidrBlock>${v.cidr}</cidrBlock><isDefault>${!!v.isDefault}</isDefault>${tagSet(i)}`));
      case 'CreateVpc': { const i = id('vpc'); state.vpcs.set(i, { cidr: f.CidrBlock }); nameFromSpec(i); const rt = id('rtb'); state.routeTables.set(rt, { vpc: i, routes: [{ dest: f.CidrBlock, target: 'local' }], assoc: [{ id: id('rtbassoc'), main: true }] }); return `<vpc><vpcId>${i}</vpcId><cidrBlock>${f.CidrBlock}</cidrBlock><state>available</state></vpc>`; }
      case 'DeleteVpc': {
        if ([...state.subnets.values()].some((x) => x.vpc === f.VpcId)) throw fail('DependencyViolation', `The vpc '${f.VpcId}' has dependencies and cannot be deleted.`);
        state.vpcs.delete(f.VpcId); for (const [k, t] of state.routeTables) if (t.vpc === f.VpcId) state.routeTables.delete(k); return '<return>true</return>';
      }
      case 'DescribeSubnets': return items('subnetSet', [...state.subnets].map(([i, x]) => `<subnetId>${i}</subnetId><state>available</state><availabilityZone>${x.az}</availabilityZone><vpcId>${x.vpc}</vpcId><cidrBlock>${x.cidr}</cidrBlock><availableIpAddressCount>251</availableIpAddressCount>${tagSet(i)}`));
      case 'CreateSubnet': {
        if (!state.vpcs.has(f.VpcId)) throw fail('InvalidVpcID.NotFound', `The vpc ID '${f.VpcId}' does not exist`);
        if ([...state.subnets.values()].some((x) => x.vpc === f.VpcId && x.cidr === f.CidrBlock)) throw fail('InvalidSubnet.Conflict', `The CIDR '${f.CidrBlock}' conflicts with another subnet`);
        const i = id('subnet'); state.subnets.set(i, { vpc: f.VpcId, az: f.AvailabilityZone || 'us-east-1a', cidr: f.CidrBlock }); nameFromSpec(i); return `<subnet><subnetId>${i}</subnetId></subnet>`;
      }
      case 'DeleteSubnet': state.subnets.delete(f.SubnetId); return '<return>true</return>';
      case 'DescribeRouteTables': return items('routeTableSet', [...state.routeTables].map(([i, t]) => `<routeTableId>${i}</routeTableId><vpcId>${t.vpc}</vpcId>${items('routeSet', t.routes.map((r) => `<destinationCidrBlock>${r.dest}</destinationCidrBlock><${r.target.startsWith('nat-') ? 'natGatewayId' : 'gatewayId'}>${r.target}</${r.target.startsWith('nat-') ? 'natGatewayId' : 'gatewayId'}><state>active</state>`))}${items('associationSet', t.assoc.map((a) => `<routeTableAssociationId>${a.id}</routeTableAssociationId><main>${!!a.main}</main>${a.subnet ? `<subnetId>${a.subnet}</subnetId>` : ''}`))}${tagSet(i)}`));
      case 'CreateRouteTable': { const i = id('rtb'); state.routeTables.set(i, { vpc: f.VpcId, routes: [{ dest: state.vpcs.get(f.VpcId)?.cidr, target: 'local' }], assoc: [] }); return `<routeTable><routeTableId>${i}</routeTableId></routeTable>`; }
      case 'DeleteRouteTable': { const t = state.routeTables.get(f.RouteTableId); if (t?.assoc.length) throw fail('DependencyViolation', `The routeTable '${f.RouteTableId}' has dependencies and cannot be deleted.`); state.routeTables.delete(f.RouteTableId); return '<return>true</return>'; }
      case 'CreateRoute': state.routeTables.get(f.RouteTableId).routes.push({ dest: f.DestinationCidrBlock, target: f.GatewayId || f.NatGatewayId }); return '<return>true</return>';
      case 'AssociateRouteTable': { const a = { id: id('rtbassoc'), subnet: f.SubnetId }; state.routeTables.get(f.RouteTableId).assoc.push(a); return `<associationId>${a.id}</associationId>`; }
      case 'DescribeInternetGateways': return items('internetGatewaySet', [...state.igws].map(([i, g]) => `<internetGatewayId>${i}</internetGatewayId>${items('attachmentSet', g.vpc ? [`<vpcId>${g.vpc}</vpcId><state>available</state>`] : [])}${tagSet(i)}`));
      case 'CreateInternetGateway': { const i = id('igw'); state.igws.set(i, {}); return `<internetGateway><internetGatewayId>${i}</internetGatewayId></internetGateway>`; }
      case 'AttachInternetGateway': state.igws.get(f.InternetGatewayId).vpc = f.VpcId; return '<return>true</return>';
      case 'DetachInternetGateway': state.igws.get(f.InternetGatewayId).vpc = null; return '<return>true</return>';
      case 'DeleteInternetGateway': { if (state.igws.get(f.InternetGatewayId)?.vpc) throw fail('DependencyViolation', `The internetGateway '${f.InternetGatewayId}' has dependencies and cannot be deleted.`); state.igws.delete(f.InternetGatewayId); return '<return>true</return>'; }
      case 'DescribeNatGateways': return items('natGatewaySet', [...state.nats].map(([i, n]) => `<natGatewayId>${i}</natGatewayId><subnetId>${n.subnet}</subnetId><vpcId>${state.subnets.get(n.subnet)?.vpc}</vpcId><state>${n.state}</state><connectivityType>public</connectivityType><createTime>${n.created}</createTime>${tagSet(i)}`));
      case 'CreateNatGateway': { const i = id('nat'); state.nats.set(i, { subnet: f.SubnetId, alloc: f.AllocationId, state: 'available', created: now() }); return `<natGateway><natGatewayId>${i}</natGatewayId></natGateway>`; }
      case 'DeleteNatGateway': state.nats.get(f.NatGatewayId).state = 'deleted'; return `<natGatewayId>${f.NatGatewayId}</natGatewayId>`;
      case 'DescribeSnapshots': return items('snapshotSet', [...state.snapshots].map(([i, x]) => `<snapshotId>${i}</snapshotId><volumeId>${x.volume}</volumeId><volumeSize>${x.size}</volumeSize><status>completed</status><progress>100%</progress><startTime>${x.started}</startTime>${x.desc ? `<description>${esc(x.desc)}</description>` : ''}${tagSet(i)}`));
      case 'CreateSnapshot': { const v = state.volumes.get(f.VolumeId); if (!v) throw fail('InvalidVolume.NotFound', `The volume '${f.VolumeId}' does not exist.`); const i = id('snap'); state.snapshots.set(i, { volume: f.VolumeId, size: v.size, desc: f.Description, started: now() }); return `<snapshotId>${i}</snapshotId>`; }
      case 'DeleteSnapshot': state.snapshots.delete(f.SnapshotId); return '<return>true</return>';
      case 'DescribeAddresses': return items('addressesSet', [...state.addresses].map(([i, a]) => `<publicIp>${a.ip}</publicIp><allocationId>${i}</allocationId><domain>vpc</domain>${a.instance ? `<instanceId>${a.instance}</instanceId><associationId>${a.assoc}</associationId>` : ''}${tagSet(i)}`));
      case 'AllocateAddress': { const i = id('eipalloc'); const a = { ip: `198.51.100.${state.addresses.size + 10}` }; state.addresses.set(i, a); return `<publicIp>${a.ip}</publicIp><allocationId>${i}</allocationId><domain>vpc</domain>`; }
      case 'AssociateAddress': { const a = state.addresses.get(f.AllocationId); Object.assign(a, { instance: f.InstanceId, assoc: id('eipassoc') }); return `<associationId>${a.assoc}</associationId>`; }
      case 'DisassociateAddress': for (const a of state.addresses.values()) if (a.assoc === f.AssociationId) Object.assign(a, { instance: null, assoc: null }); return '<return>true</return>';
      case 'ReleaseAddress': { if (state.addresses.get(f.AllocationId)?.assoc) throw fail('InvalidIPAddress.InUse', 'Address is in use'); state.addresses.delete(f.AllocationId); return '<return>true</return>'; }
      case 'DescribeLaunchTemplates': return items('launchTemplates', [...state.templates].map(([i, t]) => `<launchTemplateId>${i}</launchTemplateId><launchTemplateName>${esc(t.name)}</launchTemplateName><defaultVersionNumber>1</defaultVersionNumber><latestVersionNumber>1</latestVersionNumber><createTime>${t.created}</createTime>${tagSet(i)}`));
      case 'CreateLaunchTemplate': {
        if ([...state.templates.values()].some((t) => t.name === f.LaunchTemplateName)) throw fail('InvalidLaunchTemplateName.AlreadyExistsException', `Launch template name already in use.`);
        const i = id('lt'); state.templates.set(i, { name: f.LaunchTemplateName, type: f['LaunchTemplateData.InstanceType'], ami: f['LaunchTemplateData.ImageId'], created: now() }); return `<launchTemplate><launchTemplateId>${i}</launchTemplateId></launchTemplate>`;
      }
      case 'DescribeLaunchTemplateVersions': { const t = state.templates.get(f.LaunchTemplateId); return items('launchTemplateVersionSet', t ? [`<versionNumber>1</versionNumber><defaultVersion>true</defaultVersion><launchTemplateData>${t.ami ? `<imageId>${t.ami}</imageId>` : ''}${t.type ? `<instanceType>${t.type}</instanceType>` : ''}</launchTemplateData>`] : []); }
      case 'DeleteLaunchTemplate': state.templates.delete(f.LaunchTemplateId); return '<launchTemplate></launchTemplate>';
      case 'DescribeSecurityGroups': {
        const want = list('GroupId');
        return items('securityGroupInfo', [...state.sgs].filter(([i]) => !want.length || want.includes(i)).map(([i, g]) => `<groupId>${i}</groupId><groupName>${esc(g.name)}</groupName><groupDescription>${esc(g.desc)}</groupDescription><vpcId>vpc-default0001</vpcId>${items('ipPermissions', perms(g.rules))}${items('ipPermissionsEgress', perms(g.egress || []))}${tagSet(i)}`));
      }
      case 'CreateSecurityGroup': { const i = id('sg'); state.sgs.set(i, { name: f.GroupName, desc: f.GroupDescription, rules: [], egress: [{ protocol: '-1', cidr: '0.0.0.0/0' }] }); return `<groupId>${i}</groupId>`; }
      case 'DeleteSecurityGroup': state.sgs.delete(f.GroupId); return '<return>true</return>';
      case 'AuthorizeSecurityGroupIngress': state.sgs.get(f.GroupId).rules.push(rule()); return '<return>true</return>';
      case 'AuthorizeSecurityGroupEgress': state.sgs.get(f.GroupId).egress.push(rule()); return '<return>true</return>';
      case 'RevokeSecurityGroupIngress': { const g = state.sgs.get(f.GroupId); g.rules = g.rules.filter((r) => !same(r, rule())); return '<return>true</return>'; }
      case 'RevokeSecurityGroupEgress': { const g = state.sgs.get(f.GroupId); g.egress = g.egress.filter((r) => !same(r, rule())); return '<return>true</return>'; }
      case 'DescribeKeyPairs': return items('keySet', [...state.keyPairs].map(([n, k]) => `<keyPairId>${k.id}</keyPairId><keyName>${n}</keyName><keyFingerprint>${k.fp}</keyFingerprint><keyType>rsa</keyType>${tagSet(k.id)}`));
      case 'CreateKeyPair': { const k = { id: id('key'), fp: crypto.randomBytes(20).toString('hex').match(/../g).join(':') }; state.keyPairs.set(f.KeyName, k); return `<keyName>${f.KeyName}</keyName><keyFingerprint>${k.fp}</keyFingerprint><keyMaterial>${crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }).trim()}</keyMaterial>`; }
      case 'DeleteKeyPair': state.keyPairs.delete(f.KeyName); return '<return>true</return>';
      default: throw fail('InvalidAction', f.Action);
    }
  }

  function elbv2(f) {
    const members = (arr) => arr.map((x) => `<member>${x}</member>`).join('');
    switch (f.Action) {
      case 'DescribeLoadBalancers': return `<LoadBalancers>${members([...state.lbs].map(([a, b]) => `<LoadBalancerName>${b.name}</LoadBalancerName><LoadBalancerArn>${a}</LoadBalancerArn><DNSName>${b.name}-1.us-east-1.elb.amazonaws.com</DNSName><Type>${b.type}</Type><Scheme>${b.scheme}</Scheme><State><Code>active</Code></State><CreatedTime>${b.created}</CreatedTime><VpcId>vpc-default0001</VpcId><IpAddressType>ipv4</IpAddressType><AvailabilityZones>${members(b.subnets.map((sn, i) => `<ZoneName>us-east-1${'ab'[i] || 'a'}</ZoneName><SubnetId>${sn}</SubnetId>`))}</AvailabilityZones>`))}</LoadBalancers>`;
      case 'DescribeListeners': return `<Listeners>${members([...state.listeners].filter(([, l]) => l.lb === f.LoadBalancerArn).map(([a, l]) => `<ListenerArn>${a}</ListenerArn><LoadBalancerArn>${l.lb}</LoadBalancerArn><Protocol>${l.protocol}</Protocol><Port>${l.port}</Port><DefaultActions>${members([`<Type>forward</Type><TargetGroupArn>${l.tg}</TargetGroupArn>`])}</DefaultActions>`))}</Listeners>`;
      case 'CreateListener': { const a = `${f.LoadBalancerArn.replace(':loadbalancer/', ':listener/')}/${crypto.randomBytes(4).toString('hex')}`; state.listeners.set(a, { lb: f.LoadBalancerArn, protocol: f.Protocol, port: f.Port, tg: f['DefaultActions.member.1.TargetGroupArn'] }); return `<Listeners>${members([`<ListenerArn>${a}</ListenerArn>`])}</Listeners>`; }
      case 'DeleteListener': state.listeners.delete(f.ListenerArn); return '';
      case 'DescribeLoadBalancerAttributes': return `<Attributes>${members(Object.entries({ 'deletion_protection.enabled': 'false', 'idle_timeout.timeout_seconds': '60', 'routing.http2.enabled': 'true', ...state.lbs.get(f.LoadBalancerArn).attrs }).map(([k, v]) => `<Key>${k}</Key><Value>${v}</Value>`))}</Attributes>`;
      case 'ModifyLoadBalancerAttributes': { const b = state.lbs.get(f.LoadBalancerArn); b.attrs = { ...b.attrs }; for (let n = 1; f[`Attributes.member.${n}.Key`]; n++) b.attrs[f[`Attributes.member.${n}.Key`]] = f[`Attributes.member.${n}.Value`]; return ''; }
      case 'DescribeTargetHealth': return `<TargetHealthDescriptions>${members((state.tgs.get(f.TargetGroupArn)?.targets || []).map((t) => `<Target><Id>${t.id}</Id>${t.port ? `<Port>${t.port}</Port>` : ''}</Target><TargetHealth><State>unused</State><Description>Target group is not configured to receive traffic from the load balancer</Description></TargetHealth>`))}</TargetHealthDescriptions>`;
      case 'RegisterTargets': { const g = state.tgs.get(f.TargetGroupArn); g.targets ||= []; for (let n = 1; f[`Targets.member.${n}.Id`]; n++) g.targets.push({ id: f[`Targets.member.${n}.Id`], port: f[`Targets.member.${n}.Port`] }); return ''; }
      case 'DeregisterTargets': { const g = state.tgs.get(f.TargetGroupArn); const gone = Object.keys(f).filter((k) => /^Targets\.member\.\d+\.Id$/.test(k)).map((k) => f[k]); g.targets = (g.targets || []).filter((t) => !gone.includes(t.id)); return ''; }
      case 'ModifyTargetGroup': { const g = state.tgs.get(f.TargetGroupArn); g.hc = { ...g.hc, ...Object.fromEntries(Object.entries(f).filter(([k]) => /^HealthCheck|Threshold|Matcher/.test(k))) }; return ''; }
      case 'CreateLoadBalancer': state.lbs.set(`arn:aws:elasticloadbalancing:us-east-1:${ACCOUNT}:loadbalancer/app/${f.Name}/1`, { name: f.Name, type: f.Type || 'application', scheme: f.Scheme || 'internet-facing', created: now(), subnets: Object.keys(f).filter((k) => k.startsWith('Subnets.member.')).map((k) => f[k]) }); return '';
      case 'DeleteLoadBalancer': state.lbs.delete(f.LoadBalancerArn); for (const [a, l] of state.listeners) if (l.lb === f.LoadBalancerArn) state.listeners.delete(a); return '';
      case 'DescribeTargetGroups': return `<TargetGroups>${members([...state.tgs].map(([a, g]) => `<TargetGroupName>${g.name}</TargetGroupName><TargetGroupArn>${a}</TargetGroupArn><Protocol>${g.protocol || ''}</Protocol><Port>${g.port || ''}</Port><TargetType>${g.type}</TargetType><VpcId>${g.vpc || ''}</VpcId>${((hc) => `<HealthCheckProtocol>${hc.HealthCheckProtocol || g.protocol || 'HTTP'}</HealthCheckProtocol><HealthCheckPath>${hc.HealthCheckPath || '/'}</HealthCheckPath><HealthCheckPort>traffic-port</HealthCheckPort><HealthyThresholdCount>${hc.HealthyThresholdCount || 5}</HealthyThresholdCount><UnhealthyThresholdCount>${hc.UnhealthyThresholdCount || 2}</UnhealthyThresholdCount><HealthCheckTimeoutSeconds>${hc.HealthCheckTimeoutSeconds || 5}</HealthCheckTimeoutSeconds><HealthCheckIntervalSeconds>${hc.HealthCheckIntervalSeconds || 30}</HealthCheckIntervalSeconds><Matcher><HttpCode>${hc['Matcher.HttpCode'] || '200'}</HttpCode></Matcher>`)(g.hc || {})}<LoadBalancerArns></LoadBalancerArns>`))}</TargetGroups>`;
      case 'CreateTargetGroup': state.tgs.set(`arn:aws:elasticloadbalancing:us-east-1:${ACCOUNT}:targetgroup/${f.Name}/1`, { name: f.Name, protocol: f.Protocol, port: f.Port, type: f.TargetType || 'instance', vpc: f.VpcId }); return '';
      case 'DeleteTargetGroup': state.tgs.delete(f.TargetGroupArn); return '';
      default: throw fail('InvalidAction', f.Action);
    }
  }

  // REST-JSON under /2015-03-31/functions. Returns [status, body]; no invoke.
  function lambda(method, pathname, body, params) {
    const p = body.length ? JSON.parse(body) : {};
    if (pathname.startsWith('/2015-03-31/event-source-mappings')) {
      const uuid = pathname.split('/')[3];
      if (method === 'POST') { const m = { UUID: crypto.randomUUID(), EventSourceArn: p.EventSourceArn, FunctionArn: `arn:aws:lambda:us-east-1:${ACCOUNT}:function:${p.FunctionName}`, BatchSize: p.BatchSize || 10, State: p.Enabled === false ? 'Disabled' : 'Enabled', fn: p.FunctionName }; state.esms.set(m.UUID, m); return [202, m]; }
      if (!uuid) return [200, { EventSourceMappings: [...state.esms.values()].filter((m) => !params.get('FunctionName') || m.fn === params.get('FunctionName')) }];
      const m = state.esms.get(uuid);
      if (!m) return [404, { __type: 'ResourceNotFoundException', message: 'The resource you requested does not exist.' }];
      if (method === 'PUT') { if ('Enabled' in p) m.State = p.Enabled ? 'Enabled' : 'Disabled'; return [202, m]; }
      if (method === 'DELETE') { state.esms.delete(uuid); return [202, { ...m, State: 'Deleting' }]; }
      return [200, m];
    }
    const [name, sub, subId] = decodeURIComponent(pathname).replace(/^\/2015-03-31\/functions\/?/, '').split('/');
    const conf = (n, x) => ({ FunctionName: n, FunctionArn: `arn:aws:lambda:us-east-1:${ACCOUNT}:function:${n}`, State: 'Active', LastModified: x.modified, CodeSize: x.size, ...x.conf });
    if (!name) {
      if (method === 'POST') {
        const { FunctionName, Code, ...rest } = p;
        state.functions.set(FunctionName, { conf: { MemorySize: 128, Timeout: 3, ...rest }, size: Buffer.from(Code?.ZipFile || '', 'base64').length, modified: now() });
        return [201, conf(FunctionName, state.functions.get(FunctionName))];
      }
      return [200, { Functions: [...state.functions].map(([n, x]) => conf(n, x)) }];
    }
    const x = state.functions.get(name);
    if (!x) return [404, { __type: 'ResourceNotFoundException', message: `Function not found: ${name}` }];
    if (method === 'DELETE') { state.functions.delete(name); return [204, {}]; }
    if (method === 'PUT' && sub === 'configuration') { Object.assign(x.conf, p); x.modified = now(); return [200, conf(name, x)]; }
    if (method === 'PUT' && sub === 'code') { x.size = Buffer.from(p.ZipFile || '', 'base64').length; x.modified = now(); return [200, conf(name, x)]; }
    if (method === 'GET' && !sub) return [200, { Configuration: conf(name, x), Code: { RepositoryType: 'S3' } }];
    x.versions ||= []; x.aliases ||= new Map();
    if (sub === 'versions') {
      if (method === 'POST') { const v = { ...conf(name, x), Version: String(x.versions.length + 1), Description: p.Description || '' }; x.versions.push(v); return [201, v]; }
      return [200, { Versions: [{ ...conf(name, x), Version: '$LATEST' }, ...x.versions] }];
    }
    if (sub === 'aliases') {
      if (method === 'POST') {
        if (x.aliases.has(p.Name)) return [409, { __type: 'ResourceConflictException', message: `Alias already exists: ${p.Name}` }];
        x.aliases.set(p.Name, { Name: p.Name, FunctionVersion: p.FunctionVersion, Description: p.Description || '' }); return [201, x.aliases.get(p.Name)];
      }
      if (!subId) return [200, { Aliases: [...x.aliases.values()] }];
      if (method === 'PUT') { Object.assign(x.aliases.get(subId), p); return [200, x.aliases.get(subId)]; }
      if (method === 'DELETE') { x.aliases.delete(subId); return [204, {}]; }
    }
    return [501, { __type: 'NotImplemented', message: 'The mock does not run functions.' }];
  }

  function secrets(op, p) {
    const s = state.secrets.get(p.SecretId);
    const need = () => { if (!s) throw fail('ResourceNotFoundException', "Secrets Manager can't find the specified secret.", { json: true }); return s; };
    const arn = (n) => `arn:aws:secretsmanager:us-east-1:${ACCOUNT}:secret:${n}-abc123`;
    switch (op) {
      case 'ListSecrets': return { SecretList: [...state.secrets].map(([n, x]) => ({ Name: n, ARN: arn(n), Description: x.Description, CreatedDate: x.created, LastChangedDate: x.changed })) };
      case 'CreateSecret': state.secrets.set(p.Name, { SecretString: p.SecretString, Description: p.Description, created: Date.now() / 1000, changed: Date.now() / 1000 }); return { Name: p.Name, ARN: arn(p.Name) };
      case 'DescribeSecret': need(); return { Name: p.SecretId, ARN: arn(p.SecretId), Description: s.Description, CreatedDate: s.created, LastChangedDate: s.changed };
      case 'GetSecretValue': need(); return { Name: p.SecretId, ARN: arn(p.SecretId), SecretString: s.SecretString, VersionId: 'v1' };
      case 'UpdateSecret': need().Description = p.Description; s.changed = Date.now() / 1000; return { Name: p.SecretId, ARN: arn(p.SecretId) };
      case 'PutSecretValue': need().SecretString = p.SecretString; s.changed = Date.now() / 1000; return { Name: p.SecretId };
      case 'DeleteSecret': need(); state.secrets.delete(p.SecretId); return { Name: p.SecretId, DeletionDate: Date.now() / 1000 };
      default: throw fail('UnknownOperationException', op, { json: true });
    }
  }

  function ssm(op, p) {
    const need = (n) => { const x = state.params.get(n); if (!x) throw fail('ParameterNotFound', `Parameter ${n} not found.`, { json: true }); return x; };
    switch (op) {
      case 'DescribeParameters': return { Parameters: [...state.params].map(([n, x]) => ({ Name: n, Type: x.Type, Version: x.Version, LastModifiedDate: x.modified, Description: x.Description })) };
      case 'PutParameter': {
        const old = state.params.get(p.Name);
        if (old && !p.Overwrite) throw fail('ParameterAlreadyExists', 'The parameter already exists.', { json: true });
        state.params.set(p.Name, { Value: p.Value, Type: p.Type || 'String', Description: p.Description, Version: (old?.Version || 0) + 1, modified: Date.now() / 1000 });
        return { Version: state.params.get(p.Name).Version };
      }
      case 'GetParameter': { const x = need(p.Name); return { Parameter: { Name: p.Name, Type: x.Type, Value: x.Value, Version: x.Version, LastModifiedDate: x.modified, ARN: `arn:aws:ssm:us-east-1:${ACCOUNT}:parameter${p.Name[0] === '/' ? '' : '/'}${p.Name}` } }; }
      case 'DeleteParameter': need(p.Name); state.params.delete(p.Name); return {};
      default: throw fail('UnknownOperationException', op, { json: true });
    }
  }

  function logs(op, p) {
    const need = () => { const g = state.logGroups.get(p.logGroupName); if (!g) throw fail('ResourceNotFoundException', 'The specified log group does not exist.', { json: true }); return g; };
    switch (op) {
      case 'DescribeLogGroups': return { logGroups: [...state.logGroups].filter(([n]) => n.startsWith(p.logGroupNamePrefix || '')).map(([n, g]) => ({ logGroupName: n, creationTime: g.created, retentionInDays: g.retention, storedBytes: 0, arn: `arn:aws:logs:us-east-1:${ACCOUNT}:log-group:${n}:*` })) };
      case 'CreateLogGroup': state.logGroups.set(p.logGroupName, { created: Date.now(), streams: new Map() }); return {};
      case 'DeleteLogGroup': need(); state.logGroups.delete(p.logGroupName); return {};
      case 'PutRetentionPolicy': need().retention = p.retentionInDays; return {};
      case 'DeleteRetentionPolicy': delete need().retention; return {};
      case 'DescribeLogStreams': return { logStreams: [...need().streams].map(([n, x]) => ({ logStreamName: n, creationTime: x.created, lastEventTimestamp: x.events.at(-1)?.timestamp })) };
      case 'CreateLogStream': need().streams.set(p.logStreamName, { created: Date.now(), events: [] }); return {};
      case 'PutLogEvents': need().streams.get(p.logStreamName).events.push(...p.logEvents.map((e) => ({ ...e, ingestionTime: Date.now() }))); return {};
      case 'GetLogEvents': return { events: need().streams.get(p.logStreamName)?.events || [] };
      default: throw fail('UnknownOperationException', op, { json: true });
    }
  }

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const p = server.address().port;
      const dir = path.join(home, String(p));
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(f('ca.pem'), path.join(dir, 'ca.pem'));
      if (auth === 'on') fs.writeFileSync(path.join(dir, 'emulator_credentials'), `[default]\naws_access_key_id = ${root.id}\naws_secret_access_key = ${root.secret}\n`);
      fs.writeFileSync(path.join(dir, 'config'), '[default]\nregion = us-east-1\n');
      resolve({ port: p, home, state, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const home = process.env.EMULATOR_HOME || path.join(os.tmpdir(), 'akbun-mock-emulator');
  startMock({ port: Number(process.env.MOCK_PORT || 9297), home, auth: process.env.MOCK_AUTH || 'on', delay: Number(process.env.MOCK_DELAY_MS ?? 5000) }).then(({ port }) => {
    console.log(`mock emulator: https://127.0.0.1:${port}`);
    console.log(`run the console against it: EMULATOR_HOME=${home} npm run web`);
  });
}
