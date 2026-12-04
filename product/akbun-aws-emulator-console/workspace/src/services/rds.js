// RDS: DB instances, Aurora clusters, snapshots, subnet groups, parameter groups.
// awsQuery, but list members carry their own names (DBInstance, Tag,
// SubnetIdentifier), so list params are written by hand instead of flatten().
(function () {
  const { h, button, table, modal, confirmDelete, field, input, select, kv, flash, time, status, tagEditor, actionsMenu } = globalThis.consoleUi;
  const { kids, own, subTable } = globalThis.consoleEc2;
  const api = globalThis.consoleBackend;
  const rds = (action, params) => api.query('rds', '2014-10-31', action, params);
  // Every Describe* pages with Marker, a direct child of the <...Result>.
  const list = (action, params, setTag, itemTag) => api.paged(
    (Marker) => rds(action, { ...params, ...(Marker ? { Marker } : {}) }),
    (doc) => kids(doc, setTag, itemTag),
    (doc) => own(doc.documentElement.firstElementChild || doc.documentElement, 'Marker'));
  const at = (node, ...path) => path.reduce((n, t) => n && [...n.children].find((e) => e.localName === t), node)?.textContent || '';
  const listParams = (name, member, values) => Object.fromEntries(values.map((v, i) => [`${name}.${member}.${i + 1}`, v]));
  const tagParams = (tags) => Object.fromEntries(tags.flatMap((t, i) => [[`Tags.Tag.${i + 1}.Key`, t.Key], [`Tags.Tag.${i + 1}.Value`, t.Value]]));
  const state = (s) => status(s === 'available' ? 'success' : ['stopped', 'failed', 'deleting', 'incompatible-parameters', 'storage-full'].includes(s) ? 'error' : 'pending', s || '-');
  const yes = (v) => (v === 'true' ? 'Yes' : 'No');
  const INSTANCE_ENGINES = ['postgres', 'mysql', 'mariadb'];
  const CLUSTER_ENGINES = ['aurora-postgresql', 'aurora-mysql'];
  const CLASSES = ['db.t3.micro', 'db.t3.small', 'db.t3.medium', 'db.t4g.micro', 'db.m5.large', 'db.r5.large'];
  const ID_HELP = 'Lowercase letters, digits and hyphens; starts with a letter.';

  const tagsTab = { label: 'Tags', render: (x) => subTable('Tags', [{ title: 'Key', cell: (t) => own(t, 'Key') }, { title: 'Value', cell: (t) => own(t, 'Value') }], kids(x.node, 'TagList', 'Tag'), 'No tags') };
  function manageTags(x, ctx) {
    const before = kids(x.node, 'TagList', 'Tag').map((t) => ({ Key: own(t, 'Key'), Value: own(t, 'Value') }));
    const editor = tagEditor(before);
    return modal({
      title: `Manage tags: ${x.id}`, primary: 'Save changes', body: editor.el,
      onPrimary: async () => {
        const gone = editor.removed();
        if (gone.length) await rds('RemoveTagsFromResource', { ResourceName: x.arn, ...listParams('TagKeys', 'member', gone) });
        if (editor.value().length) await rds('AddTagsToResource', { ResourceName: x.arn, ...tagParams(editor.value()) });
        flash('success', `Saved tags for ${x.id}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  // Delete with the console's final snapshot choice.
  function deleteWithSnapshot(kind, x, action, idParam, ctx) {
    const skip = h('input', { type: 'checkbox' });
    const snap = input({ value: `${x.id}-final-snapshot` });
    const typed = input({ placeholder: 'delete me' });
    return modal({
      title: `Delete ${kind}: ${x.id}`, primary: 'Delete', danger: true,
      body: h('div', { class: 'form' },
        h('label', { class: 'check' }, skip, ' Skip the final snapshot'),
        field('Final snapshot name', snap, 'Ignored when the final snapshot is skipped.'),
        field('To confirm, type "delete me"', typed)),
      onPrimary: async () => {
        if (typed.value !== 'delete me') throw new Error('Type "delete me" to confirm.');
        await rds(action, { [idParam]: x.id, ...(skip.checked ? { SkipFinalSnapshot: true } : { FinalDBSnapshotIdentifier: snap.value.trim() }) });
        flash('success', `Deleting ${kind} ${x.id}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  // Master credentials: a password, or a secret RDS manages in Secrets Manager.
  function credentials() {
    const user = input({ value: 'postgres' });
    const managed = h('input', { type: 'checkbox' });
    const password = input({ type: 'password', autocomplete: 'new-password' });
    managed.addEventListener('change', () => { password.disabled = managed.checked; });
    return {
      els: [field('Master username', user), h('label', { class: 'check' }, managed, ' Manage master credentials in AWS Secrets Manager'), field('Master password', password, 'At least 8 characters.')],
      user,
      params: () => ({ MasterUsername: user.value.trim(), ...(managed.checked ? { ManageMasterUserPassword: true } : { MasterUserPassword: password.value }) }),
    };
  }

  const subnetGroupNames = async () => ['', ...(await list('DescribeDBSubnetGroups', {}, 'DBSubnetGroups', 'DBSubnetGroup')).map((g) => own(g, 'DBSubnetGroupName'))];

  // ---- DB instances ----
  async function instances(page, ctx) {
    ctx.crumbs([['Amazon RDS', '#/rds'], ['Databases']]);
    const items = (await list('DescribeDBInstances', {}, 'DBInstances', 'DBInstance')).map((d) => ({
      id: own(d, 'DBInstanceIdentifier'), arn: own(d, 'DBInstanceArn'), status: own(d, 'DBInstanceStatus'), engine: own(d, 'Engine'), cls: own(d, 'DBInstanceClass'),
      endpoint: at(d, 'Endpoint', 'Address'), port: at(d, 'Endpoint', 'Port'), cluster: own(d, 'DBClusterIdentifier'), node: d,
    }));
    page.replaceChildren(table({
      title: 'Databases', items, selection: 'multi', empty: 'No databases',
      columns: [
        { title: 'DB identifier', cell: (d) => d.id },
        { title: 'Status', cell: (d) => state(d.status) },
        { title: 'Engine', cell: (d) => d.engine },
        { title: 'Size', cell: (d) => d.cls },
        { title: 'Endpoint', cell: (d) => (d.endpoint ? `${d.endpoint}:${d.port}` : '-') },
        { title: 'Cluster', cell: (d) => d.cluster || '-' },
      ],
      details: {
        title: (d) => `Database: ${d.id}`,
        tabs: [
          { label: 'Connectivity & security', render: (d) => kv([['Endpoint', d.endpoint], ['Port', d.port], ['Availability Zone', own(d.node, 'AvailabilityZone')], ['VPC', at(d.node, 'DBSubnetGroup', 'VpcId')], ['Subnet group', at(d.node, 'DBSubnetGroup', 'DBSubnetGroupName')], ['VPC security groups', kids(d.node, 'VpcSecurityGroups', 'VpcSecurityGroupMembership').map((g) => own(g, 'VpcSecurityGroupId')).join(', ')], ['Publicly accessible', yes(own(d.node, 'PubliclyAccessible'))]]) },
          { label: 'Configuration', render: (d) => kv([['ARN', d.arn], ['Engine version', own(d.node, 'EngineVersion')], ['Instance class', d.cls], ['Storage', own(d.node, 'AllocatedStorage') ? `${own(d.node, 'AllocatedStorage')} GiB ${own(d.node, 'StorageType')}` : ''], ['Multi-AZ', yes(own(d.node, 'MultiAZ'))], ['Master username', own(d.node, 'MasterUsername')], ['Master credentials secret', at(d.node, 'MasterUserSecret', 'SecretArn')], ['DB name', own(d.node, 'DBName')], ['Parameter group', kids(d.node, 'DBParameterGroups', 'DBParameterGroup').map((g) => own(g, 'DBParameterGroupName')).join(', ')], ['Backup retention', `${own(d.node, 'BackupRetentionPeriod') || 0} days`], ['Deletion protection', yes(own(d.node, 'DeletionProtection'))], ['Created', time(own(d.node, 'InstanceCreateTime'))]]) },
          tagsTab,
        ],
      },
      actions: (sel) => {
        const one = sel.length === 1 ? sel[0] : null;
        const run = (action, verb) => async () => { for (const d of sel) await rds(action, { DBInstanceIdentifier: d.id }); flash('success', `${verb} ${sel.map((d) => d.id).join(', ')}.`); ctx.refresh(); };
        return [
          button('Refresh', () => ctx.refresh()),
          actionsMenu('Actions', [
            ['Start', run('StartDBInstance', 'Starting'), !sel.length],
            ['Stop temporarily', run('StopDBInstance', 'Stopping'), !sel.length],
            ['Reboot', run('RebootDBInstance', 'Rebooting'), !sel.length],
            null,
            ['Take snapshot', () => takeSnapshot(one, 'CreateDBSnapshot', 'DBInstanceIdentifier', ctx), !one],
            ['Manage tags', () => manageTags(one, ctx), !one],
          ]),
          button('Modify', () => modifyInstance(one, ctx), 'normal', { disabled: !one }),
          button('Delete', () => deleteWithSnapshot('database', one, 'DeleteDBInstance', 'DBInstanceIdentifier', ctx), 'normal', { disabled: !one }),
          button('Create database', () => createInstance(ctx), 'primary'),
        ];
      },
    }).el);
  }

  async function createInstance(ctx, cluster) {
    const id = input({ placeholder: cluster ? `${cluster.id}-instance-1` : 'database-1' });
    const engine = select(cluster ? [cluster.engine] : INSTANCE_ENGINES, cluster ? cluster.engine : 'postgres');
    const version = input({ placeholder: 'Default' });
    const cls = select(CLASSES, cluster ? 'db.r5.large' : 'db.t3.micro');
    const storage = input({ type: 'number', value: '20', min: '20' });
    const dbName = input({ placeholder: 'Optional' });
    const group = select(await subnetGroupNames(), '');
    const cred = credentials();
    engine.addEventListener('change', () => { cred.user.value = engine.value === 'postgres' ? 'postgres' : 'admin'; });
    return modal({
      title: cluster ? `Add instance to ${cluster.id}` : 'Create database', primary: cluster ? 'Add instance' : 'Create database', size: 'wide',
      body: h('div', { class: 'form' },
        field('DB instance identifier', id, ID_HELP),
        field('Engine', engine),
        cluster ? null : field('Engine version', version, 'Leave empty for the default.'),
        field('DB instance class', cls),
        cluster ? null : field('Allocated storage (GiB)', storage),
        cluster ? null : field('Initial database name', dbName),
        cluster ? null : field('DB subnet group', group, 'Empty uses the default VPC.'),
        ...(cluster ? [] : cred.els)),
      onPrimary: async () => {
        const name = id.value.trim();
        await rds('CreateDBInstance', cluster
          ? { DBInstanceIdentifier: name, Engine: cluster.engine, DBInstanceClass: cls.value, DBClusterIdentifier: cluster.id }
          : { DBInstanceIdentifier: name, Engine: engine.value, EngineVersion: version.value.trim() || undefined, DBInstanceClass: cls.value, AllocatedStorage: Number(storage.value), DBName: dbName.value.trim() || undefined, DBSubnetGroupName: group.value || undefined, ...cred.params() });
        flash('success', `Creating database ${name}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  function modifyInstance(d, ctx) {
    const cls = select([...new Set([d.cls, ...CLASSES])], d.cls);
    const storage = input({ type: 'number', value: own(d.node, 'AllocatedStorage') || '20', min: '20' });
    const backup = input({ type: 'number', value: own(d.node, 'BackupRetentionPeriod') || '1', min: '0', max: '35' });
    const protect = h('input', { type: 'checkbox', checked: own(d.node, 'DeletionProtection') === 'true' });
    const password = input({ type: 'password', autocomplete: 'new-password', placeholder: 'Unchanged' });
    const now = h('input', { type: 'checkbox', checked: true });
    const inCluster = !!d.cluster;
    return modal({
      title: `Modify DB instance: ${d.id}`, primary: 'Modify DB instance',
      body: h('div', { class: 'form' },
        field('DB instance class', cls),
        inCluster ? null : field('Allocated storage (GiB)', storage, 'Storage can only grow.'),
        inCluster ? null : field('Backup retention period (days)', backup),
        inCluster ? null : field('New master password', password, 'Leave empty to keep the current one.'),
        h('label', { class: 'check' }, protect, ' Enable deletion protection'),
        h('label', { class: 'check' }, now, ' Apply immediately')),
      onPrimary: async () => {
        const p = { DBInstanceIdentifier: d.id, ApplyImmediately: now.checked, DeletionProtection: protect.checked };
        if (cls.value !== d.cls) p.DBInstanceClass = cls.value;
        if (!inCluster) {
          if (storage.value !== own(d.node, 'AllocatedStorage')) p.AllocatedStorage = Number(storage.value);
          if (backup.value !== own(d.node, 'BackupRetentionPeriod')) p.BackupRetentionPeriod = Number(backup.value);
          if (password.value) p.MasterUserPassword = password.value;
        }
        await rds('ModifyDBInstance', p);
        flash('success', `Modifying ${d.id}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  function takeSnapshot(x, action, idParam, ctx) {
    const name = input({ value: `${x.id}-snapshot-1` });
    const param = action === 'CreateDBSnapshot' ? 'DBSnapshotIdentifier' : 'DBClusterSnapshotIdentifier';
    return modal({
      title: `Take snapshot: ${x.id}`, primary: 'Take snapshot',
      body: field('Snapshot name', name, ID_HELP),
      onPrimary: async () => {
        await rds(action, { [idParam]: x.id, [param]: name.value.trim() });
        flash('success', `Creating snapshot ${name.value.trim()}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  // ---- Aurora clusters ----
  async function clusters(page, ctx) {
    ctx.crumbs([['Amazon RDS', '#/rds'], ['Clusters']]);
    const items = (await list('DescribeDBClusters', {}, 'DBClusters', 'DBCluster')).map((c) => ({
      id: own(c, 'DBClusterIdentifier'), arn: own(c, 'DBClusterArn'), status: own(c, 'Status'), engine: own(c, 'Engine'), endpoint: own(c, 'Endpoint'), reader: own(c, 'ReaderEndpoint'), port: own(c, 'Port'),
      members: kids(c, 'DBClusterMembers', 'DBClusterMember').map((m) => ({ id: own(m, 'DBInstanceIdentifier'), writer: own(m, 'IsClusterWriter') === 'true' })), node: c,
    }));
    page.replaceChildren(table({
      title: 'Clusters', items, selection: 'multi', empty: 'No clusters',
      columns: [
        { title: 'Cluster identifier', cell: (c) => c.id },
        { title: 'Status', cell: (c) => state(c.status) },
        { title: 'Engine', cell: (c) => c.engine },
        { title: 'Instances', cell: (c) => String(c.members.length) },
        { title: 'Writer endpoint', cell: (c) => c.endpoint || '-' },
      ],
      details: {
        title: (c) => `Cluster: ${c.id}`,
        tabs: [
          { label: 'Connectivity & security', render: (c) => kv([['Writer endpoint', c.endpoint], ['Reader endpoint', c.reader], ['Port', c.port], ['Subnet group', own(c.node, 'DBSubnetGroup')], ['VPC security groups', kids(c.node, 'VpcSecurityGroups', 'VpcSecurityGroupMembership').map((g) => own(g, 'VpcSecurityGroupId')).join(', ')]]) },
          { label: 'Instances', render: (c) => subTable('Instances', [{ title: 'DB identifier', cell: (m) => m.id }, { title: 'Role', cell: (m) => (m.writer ? 'Writer' : 'Reader') }], c.members, 'No instances. Add one to connect.') },
          { label: 'Configuration', render: (c) => kv([['ARN', c.arn], ['Engine version', own(c.node, 'EngineVersion')], ['Master username', own(c.node, 'MasterUsername')], ['Master credentials secret', at(c.node, 'MasterUserSecret', 'SecretArn')], ['Database name', own(c.node, 'DatabaseName')], ['Backup retention', `${own(c.node, 'BackupRetentionPeriod') || 0} days`], ['Deletion protection', yes(own(c.node, 'DeletionProtection'))], ['Created', time(own(c.node, 'ClusterCreateTime'))]]) },
          tagsTab,
        ],
      },
      actions: (sel) => {
        const one = sel.length === 1 ? sel[0] : null;
        const run = (action, verb) => async () => { for (const c of sel) await rds(action, { DBClusterIdentifier: c.id }); flash('success', `${verb} ${sel.map((c) => c.id).join(', ')}.`); ctx.refresh(); };
        return [
          button('Refresh', () => ctx.refresh()),
          actionsMenu('Actions', [
            ['Add instance', () => createInstance(ctx, one), !one],
            ['Start', run('StartDBCluster', 'Starting'), !sel.length],
            ['Stop temporarily', run('StopDBCluster', 'Stopping'), !sel.length],
            null,
            ['Take snapshot', () => takeSnapshot(one, 'CreateDBClusterSnapshot', 'DBClusterIdentifier', ctx), !one],
            ['Manage tags', () => manageTags(one, ctx), !one],
          ]),
          button('Modify', () => modifyCluster(one, ctx), 'normal', { disabled: !one }),
          button('Delete', () => deleteWithSnapshot('cluster', one, 'DeleteDBCluster', 'DBClusterIdentifier', ctx), 'normal', { disabled: !one || one.members.length > 0, title: one && one.members.length ? 'Delete its instances first.' : null }),
          button('Create cluster', () => createCluster(ctx), 'primary'),
        ];
      },
    }).el);
  }

  async function createCluster(ctx) {
    const id = input({ placeholder: 'cluster-1' });
    const engine = select(CLUSTER_ENGINES, 'aurora-postgresql');
    const dbName = input({ placeholder: 'Optional' });
    const group = select(await subnetGroupNames(), '');
    const cred = credentials();
    engine.addEventListener('change', () => { cred.user.value = engine.value === 'aurora-postgresql' ? 'postgres' : 'admin'; });
    return modal({
      title: 'Create cluster', primary: 'Create cluster', size: 'wide',
      body: h('div', { class: 'form' }, field('DB cluster identifier', id, ID_HELP), field('Engine', engine), field('Initial database name', dbName), field('DB subnet group', group, 'Empty uses the default VPC.'), ...cred.els,
        h('p', { class: 'muted' }, 'A cluster serves connections once it has an instance. Use Actions > Add instance after it is created.')),
      onPrimary: async () => {
        await rds('CreateDBCluster', { DBClusterIdentifier: id.value.trim(), Engine: engine.value, DatabaseName: dbName.value.trim() || undefined, DBSubnetGroupName: group.value || undefined, ...cred.params() });
        flash('success', `Creating cluster ${id.value.trim()}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  function modifyCluster(c, ctx) {
    const backup = input({ type: 'number', value: own(c.node, 'BackupRetentionPeriod') || '1', min: '1', max: '35' });
    const protect = h('input', { type: 'checkbox', checked: own(c.node, 'DeletionProtection') === 'true' });
    const password = input({ type: 'password', autocomplete: 'new-password', placeholder: 'Unchanged' });
    return modal({
      title: `Modify DB cluster: ${c.id}`, primary: 'Modify cluster',
      body: h('div', { class: 'form' }, field('Backup retention period (days)', backup), field('New master password', password, 'Leave empty to keep the current one.'), h('label', { class: 'check' }, protect, ' Enable deletion protection')),
      onPrimary: async () => {
        await rds('ModifyDBCluster', { DBClusterIdentifier: c.id, ApplyImmediately: true, BackupRetentionPeriod: Number(backup.value), DeletionProtection: protect.checked, MasterUserPassword: password.value || undefined });
        flash('success', `Modifying ${c.id}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  // ---- Snapshots (instance and cluster in one table, as the console's tabs) ----
  async function snapshots(page, ctx) {
    ctx.crumbs([['Amazon RDS', '#/rds'], ['Snapshots']]);
    const [db, cl] = await Promise.all([list('DescribeDBSnapshots', {}, 'DBSnapshots', 'DBSnapshot'), list('DescribeDBClusterSnapshots', {}, 'DBClusterSnapshots', 'DBClusterSnapshot')]);
    const items = [
      ...db.map((s) => ({ id: own(s, 'DBSnapshotIdentifier'), arn: own(s, 'DBSnapshotArn'), kind: 'Instance', source: own(s, 'DBInstanceIdentifier'), status: own(s, 'Status'), engine: own(s, 'Engine'), type: own(s, 'SnapshotType'), created: own(s, 'SnapshotCreateTime'), node: s })),
      ...cl.map((s) => ({ id: own(s, 'DBClusterSnapshotIdentifier'), arn: own(s, 'DBClusterSnapshotArn'), kind: 'Cluster', source: own(s, 'DBClusterIdentifier'), status: own(s, 'Status'), engine: own(s, 'Engine'), type: own(s, 'SnapshotType'), created: own(s, 'SnapshotCreateTime'), node: s })),
    ];
    page.replaceChildren(table({
      title: 'Snapshots', items, selection: 'multi', empty: 'No snapshots',
      columns: [
        { title: 'Snapshot name', cell: (s) => s.id },
        { title: 'Type', cell: (s) => s.kind },
        { title: 'DB instance or cluster', cell: (s) => s.source },
        { title: 'Status', cell: (s) => state(s.status) },
        { title: 'Engine', cell: (s) => s.engine },
        { title: 'Snapshot type', cell: (s) => s.type },
        { title: 'Created', cell: (s) => time(s.created) },
      ],
      details: { title: (s) => `Snapshot: ${s.id}`, tabs: [{ label: 'Details', render: (s) => kv([['ARN', s.arn], ['Source', s.source], ['Engine version', own(s.node, 'EngineVersion')], ['Storage', own(s.node, 'AllocatedStorage') ? `${own(s.node, 'AllocatedStorage')} GiB` : ''], ['Encrypted', yes(own(s.node, 'StorageEncrypted') || own(s.node, 'Encrypted'))]]) }, tagsTab] },
      actions: (sel) => {
        const one = sel.length === 1 ? sel[0] : null;
        return [
          button('Refresh', () => ctx.refresh()),
          actionsMenu('Actions', [['Restore snapshot', () => restore(one, ctx), !one], ['Manage tags', () => manageTags(one, ctx), !one]]),
          button('Delete', () => confirmDelete('snapshots', sel.map((s) => s.id), async () => {
            for (const s of sel) await (s.kind === 'Instance' ? rds('DeleteDBSnapshot', { DBSnapshotIdentifier: s.id }) : rds('DeleteDBClusterSnapshot', { DBClusterSnapshotIdentifier: s.id }));
            ctx.refresh();
          }), 'normal', { disabled: !sel.length || sel.some((s) => s.type === 'automated'), title: sel.some((s) => s.type === 'automated') ? 'Automated snapshots go away with their retention period.' : null }),
        ];
      },
    }).el);
  }

  function restore(s, ctx) {
    const id = input({ placeholder: `${s.source}-restored` });
    const cls = select(CLASSES, 'db.t3.micro');
    return modal({
      title: `Restore snapshot: ${s.id}`, primary: 'Restore',
      body: h('div', { class: 'form' }, field(s.kind === 'Instance' ? 'New DB instance identifier' : 'New DB cluster identifier', id, ID_HELP), s.kind === 'Instance' ? field('DB instance class', cls) : h('p', { class: 'muted' }, 'The restored cluster has no instances. Add one from Clusters.')),
      onPrimary: async () => {
        const name = id.value.trim();
        if (s.kind === 'Instance') await rds('RestoreDBInstanceFromDBSnapshot', { DBInstanceIdentifier: name, DBSnapshotIdentifier: s.id, DBInstanceClass: cls.value });
        else await rds('RestoreDBClusterFromSnapshot', { DBClusterIdentifier: name, SnapshotIdentifier: s.id, Engine: s.engine });
        flash('success', `Restoring ${name} from ${s.id}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  // ---- Subnet groups ----
  async function subnetGroups(page, ctx) {
    ctx.crumbs([['Amazon RDS', '#/rds'], ['Subnet groups']]);
    const items = (await list('DescribeDBSubnetGroups', {}, 'DBSubnetGroups', 'DBSubnetGroup')).map((g) => ({
      id: own(g, 'DBSubnetGroupName'), arn: own(g, 'DBSubnetGroupArn'), desc: own(g, 'DBSubnetGroupDescription'), vpc: own(g, 'VpcId'), status: own(g, 'SubnetGroupStatus'),
      subnets: kids(g, 'Subnets', 'Subnet').map((s) => ({ id: own(s, 'SubnetIdentifier'), az: at(s, 'SubnetAvailabilityZone', 'Name') })), node: g,
    }));
    page.replaceChildren(table({
      title: 'Subnet groups', items, selection: 'multi', empty: 'No subnet groups',
      columns: [{ title: 'Name', cell: (g) => g.id }, { title: 'Description', cell: (g) => g.desc }, { title: 'Status', cell: (g) => status(g.status === 'Complete' ? 'success' : 'pending', g.status || '-') }, { title: 'VPC', cell: (g) => g.vpc }, { title: 'Subnets', cell: (g) => String(g.subnets.length) }],
      details: { title: (g) => `Subnet group: ${g.id}`, tabs: [{ label: 'Subnets', render: (g) => subTable('Subnets', [{ title: 'Subnet ID', cell: (s) => s.id }, { title: 'Availability Zone', cell: (s) => s.az }], g.subnets, 'No subnets') }, { label: 'Details', render: (g) => kv([['ARN', g.arn], ['VPC', g.vpc], ['Description', g.desc]]) }] },
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        button('Delete', () => confirmDelete('subnet groups', sel.map((g) => g.id), async () => { for (const g of sel) await rds('DeleteDBSubnetGroup', { DBSubnetGroupName: g.id }); ctx.refresh(); }), 'normal', { disabled: !sel.length }),
        button('Create DB subnet group', () => createSubnetGroup(ctx), 'primary'),
      ],
    }).el);
  }

  async function createSubnetGroup(ctx) {
    const { ec2All } = globalThis.consoleEc2;
    const subnets = (await ec2All('DescribeSubnets', {}, 'subnetSet')).map((s) => ({ id: own(s, 'subnetId'), vpc: own(s, 'vpcId'), az: own(s, 'availabilityZone'), cidr: own(s, 'cidrBlock') }));
    const vpcs = [...new Set(subnets.map((s) => s.vpc))];
    const name = input({ placeholder: 'my-db-subnet-group' });
    const desc = input({ placeholder: 'Subnets for my database' });
    const vpc = select(vpcs, vpcs[0]);
    const boxes = h('div', { class: 'form' });
    const draw = () => boxes.replaceChildren(...subnets.filter((s) => s.vpc === vpc.value).map((s) => h('label', { class: 'check' }, h('input', { type: 'checkbox', value: s.id }), ` ${s.id} (${s.az}, ${s.cidr})`)));
    vpc.addEventListener('change', draw);
    draw();
    return modal({
      title: 'Create DB subnet group', primary: 'Create',
      body: h('div', { class: 'form' }, field('Name', name), field('Description', desc), field('VPC', vpc), field('Subnets', boxes, 'Pick subnets in at least two Availability Zones.')),
      onPrimary: async () => {
        const picked = [...boxes.querySelectorAll('input:checked')].map((b) => b.value);
        if (!picked.length) throw new Error('Pick at least one subnet.');
        await rds('CreateDBSubnetGroup', { DBSubnetGroupName: name.value.trim(), DBSubnetGroupDescription: desc.value.trim() || name.value.trim(), ...listParams('SubnetIds', 'SubnetIdentifier', picked) });
        flash('success', `Created subnet group ${name.value.trim()}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  // ---- Parameter groups ----
  async function parameterGroups(page, ctx) {
    ctx.crumbs([['Amazon RDS', '#/rds'], ['Parameter groups']]);
    const items = (await list('DescribeDBParameterGroups', {}, 'DBParameterGroups', 'DBParameterGroup')).map((g) => ({ id: own(g, 'DBParameterGroupName'), arn: own(g, 'DBParameterGroupArn'), family: own(g, 'DBParameterGroupFamily'), desc: own(g, 'Description'), node: g }));
    const isDefault = (g) => g.id.startsWith('default.');
    page.replaceChildren(table({
      title: 'Parameter groups', items, selection: 'multi', empty: 'No parameter groups',
      columns: [{ title: 'Name', cell: (g) => g.id }, { title: 'Family', cell: (g) => g.family }, { title: 'Type', cell: (g) => (isDefault(g) ? 'Default' : 'Custom') }, { title: 'Description', cell: (g) => g.desc }],
      details: { title: (g) => `Parameter group: ${g.id}`, tabs: [{ label: 'Parameters', render: async (g) => {
        const params = (await list('DescribeDBParameters', { DBParameterGroupName: g.id }, 'Parameters', 'Parameter')).map((p) => ({ name: own(p, 'ParameterName'), value: own(p, 'ParameterValue'), apply: own(p, 'ApplyType'), source: own(p, 'Source'), modifiable: own(p, 'IsModifiable') === 'true', desc: own(p, 'Description') }));
        return table({ title: 'Parameters', items: params, empty: 'No parameters', columns: [{ title: 'Name', cell: (p) => p.name }, { title: 'Value', cell: (p) => p.value || '-' }, { title: 'Apply type', cell: (p) => p.apply }, { title: 'Source', cell: (p) => p.source }, { title: 'Modifiable', cell: (p) => (p.modifiable ? 'Yes' : 'No') }] }).el;
      } }, { label: 'Details', render: (g) => kv([['ARN', g.arn], ['Family', g.family], ['Description', g.desc]]) }] },
      actions: (sel) => {
        const one = sel.length === 1 ? sel[0] : null;
        return [
          button('Refresh', () => ctx.refresh()),
          button('Edit parameter', () => editParameter(one, ctx), 'normal', { disabled: !one || isDefault(one), title: one && isDefault(one) ? 'Default parameter groups cannot be changed.' : null }),
          button('Delete', () => confirmDelete('parameter groups', sel.map((g) => g.id), async () => { for (const g of sel) await rds('DeleteDBParameterGroup', { DBParameterGroupName: g.id }); ctx.refresh(); }), 'normal', { disabled: !sel.length || sel.some(isDefault) }),
          button('Create parameter group', () => createParameterGroup(ctx), 'primary'),
        ];
      },
    }).el);
  }

  async function createParameterGroup(ctx) {
    const families = [...new Set((await list('DescribeDBEngineVersions', {}, 'DBEngineVersions', 'DBEngineVersion')).map((v) => own(v, 'DBParameterGroupFamily')).filter(Boolean))].sort();
    const family = select(families, families.find((f) => f.startsWith('postgres')) || families[0]);
    const name = input({ placeholder: 'my-parameter-group' });
    const desc = input({ placeholder: 'Custom settings' });
    return modal({
      title: 'Create parameter group', primary: 'Create',
      body: h('div', { class: 'form' }, field('Parameter group family', family), field('Group name', name), field('Description', desc)),
      onPrimary: async () => {
        await rds('CreateDBParameterGroup', { DBParameterGroupName: name.value.trim(), DBParameterGroupFamily: family.value, Description: desc.value.trim() || name.value.trim() });
        flash('success', `Created parameter group ${name.value.trim()}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function editParameter(g, ctx) {
    const params = (await list('DescribeDBParameters', { DBParameterGroupName: g.id }, 'Parameters', 'Parameter')).filter((p) => own(p, 'IsModifiable') === 'true');
    if (!params.length) throw new Error(`${g.id} has no modifiable parameters.`);
    const names = params.map((p) => own(p, 'ParameterName'));
    const name = select(names, names[0]);
    const value = input();
    const hint = h('p', { class: 'muted' });
    const show = () => { const p = params[names.indexOf(name.value)]; value.value = own(p, 'ParameterValue'); hint.textContent = `${own(p, 'Description') || ''} Allowed: ${own(p, 'AllowedValues') || 'any'}. Apply type: ${own(p, 'ApplyType')}.`; };
    name.addEventListener('change', show);
    show();
    return modal({
      title: `Edit parameter: ${g.id}`, primary: 'Save changes',
      body: h('div', { class: 'form' }, field('Parameter', name), field('Value', value), hint),
      onPrimary: async () => {
        const p = params[names.indexOf(name.value)];
        await rds('ModifyDBParameterGroup', { DBParameterGroupName: g.id, 'Parameters.Parameter.1.ParameterName': name.value, 'Parameters.Parameter.1.ParameterValue': value.value, 'Parameters.Parameter.1.ApplyMethod': own(p, 'ApplyType') === 'static' ? 'pending-reboot' : 'immediate' });
        flash('success', `Saved ${name.value} in ${g.id}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  globalThis.consoleServices = globalThis.consoleServices || [];
  globalThis.consoleServices.push({
    id: 'rds',
    name: 'RDS',
    title: 'Amazon RDS',
    desc: 'Managed relational databases',
    category: 'Database',
    nav: [['Databases', '#/rds'], ['Clusters', '#/rds/clusters'], ['Snapshots', '#/rds/snapshots'], ['Subnet groups', '#/rds/subnet-groups'], ['Parameter groups', '#/rds/parameter-groups']],
    render(route, page, ctx) {
      const pages = { clusters, snapshots, 'subnet-groups': subnetGroups, 'parameter-groups': parameterGroups };
      return (pages[route.parts[0]] || instances)(page, ctx);
    },
  });
})();
