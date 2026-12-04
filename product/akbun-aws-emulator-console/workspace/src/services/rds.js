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
  // Settled states; anything else (creating, modifying, deleting, starting, stopping,
  // rebooting, backing-up...) is a transition the list polls until it ends.
  const SETTLED = new Set(['available', 'stopped', 'failed', 'storage-full', 'incompatible-parameters', 'incompatible-restore', 'incompatible-network', 'incompatible-option-group', 'inaccessible-encryption-credentials', 'inaccessible-encryption-credentials-recoverable']);
  const busy = (s) => !!s && !SETTLED.has(s);
  const state = (s) => status(s === 'available' ? 'success' : busy(s) ? 'progress' : 'error', s || '-');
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
    return modal({ dialog: true,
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

  // Parameter groups whose family belongs to the engine (postgres16 -> postgres); the emulator refuses a wrong major version.
  const paramGroupNames = async (engine) => ['', ...(await list('DescribeDBParameterGroups', {}, 'DBParameterGroups', 'DBParameterGroup')).filter((g) => own(g, 'DBParameterGroupFamily').replace(/[\d.]+$/, '') === engine).map((g) => own(g, 'DBParameterGroupName'))];
  const subnetGroupNames = async () => ['', ...(await list('DescribeDBSubnetGroups', {}, 'DBSubnetGroups', 'DBSubnetGroup')).map((g) => own(g, 'DBSubnetGroupName'))];

  // ---- Databases: instances grouped under their cluster (expand or collapse), then
  // standalone instances, as the console's Databases list shows them ----
  const instanceTabs = [
    { label: 'Connectivity & security', render: (d) => kv([['Endpoint', d.endpoint], ['Port', d.port], ['Availability Zone', own(d.node, 'AvailabilityZone')], ['VPC', at(d.node, 'DBSubnetGroup', 'VpcId')], ['Subnet group', at(d.node, 'DBSubnetGroup', 'DBSubnetGroupName')], ['VPC security groups', kids(d.node, 'VpcSecurityGroups', 'VpcSecurityGroupMembership').map((g) => own(g, 'VpcSecurityGroupId')).join(', ')], ['Publicly accessible', yes(own(d.node, 'PubliclyAccessible'))]]) },
    { label: 'Configuration', render: (d) => kv([['ARN', d.arn], ['Cluster', d.cluster], ['Engine version', own(d.node, 'EngineVersion')], ['Instance class', d.cls], ['Storage', !d.cluster && own(d.node, 'AllocatedStorage') ? `${own(d.node, 'AllocatedStorage')} GiB ${own(d.node, 'StorageType')}` : ''], ['Multi-AZ', yes(own(d.node, 'MultiAZ'))], ['Master username', own(d.node, 'MasterUsername')], ['Master credentials secret', at(d.node, 'MasterUserSecret', 'SecretArn')], ['DB name', own(d.node, 'DBName')], ['Parameter group', kids(d.node, 'DBParameterGroups', 'DBParameterGroup').map((g) => `${own(g, 'DBParameterGroupName')} (${own(g, 'ParameterApplyStatus')})`).join(', ')], ['Backup retention', `${own(d.node, 'BackupRetentionPeriod') || 0} days`], ['Deletion protection', yes(own(d.node, 'DeletionProtection'))], ['Created', time(own(d.node, 'InstanceCreateTime'))]]) },
    tagsTab,
  ];
  const clusterTabs = [
    { label: 'Connectivity & security', render: (c) => kv([['Writer endpoint', c.endpoint], ['Reader endpoint', c.reader], ['Port', c.port], ['Subnet group', own(c.node, 'DBSubnetGroup')], ['VPC security groups', kids(c.node, 'VpcSecurityGroups', 'VpcSecurityGroupMembership').map((g) => own(g, 'VpcSecurityGroupId')).join(', ')]]) },
    { label: 'Configuration', render: (c) => kv([['ARN', c.arn], ['Engine version', own(c.node, 'EngineVersion')], ['Master username', own(c.node, 'MasterUsername')], ['Master credentials secret', at(c.node, 'MasterUserSecret', 'SecretArn')], ['Database name', own(c.node, 'DatabaseName')], ['Backup retention', `${own(c.node, 'BackupRetentionPeriod') || 0} days`], ['Deletion protection', yes(own(c.node, 'DeletionProtection'))], ['Created', time(own(c.node, 'ClusterCreateTime'))]]) },
    tagsTab,
  ];

  const collapsed = new Set();
  async function databases(page, ctx) {
    ctx.crumbs([['Amazon RDS', '#/rds'], ['Databases']]);
    const [dbs, cls] = await Promise.all([list('DescribeDBInstances', {}, 'DBInstances', 'DBInstance'), list('DescribeDBClusters', {}, 'DBClusters', 'DBCluster')]);
    const instances = dbs.map((d) => ({
      kind: 'instance', id: own(d, 'DBInstanceIdentifier'), arn: own(d, 'DBInstanceArn'), status: own(d, 'DBInstanceStatus'), engine: own(d, 'Engine'), cls: own(d, 'DBInstanceClass'),
      endpoint: at(d, 'Endpoint', 'Address'), port: at(d, 'Endpoint', 'Port'), cluster: own(d, 'DBClusterIdentifier'), node: d,
    }));
    const clusters = cls.map((c) => ({
      kind: 'cluster', id: own(c, 'DBClusterIdentifier'), arn: own(c, 'DBClusterArn'), status: own(c, 'Status'), engine: own(c, 'Engine'), endpoint: own(c, 'Endpoint'), reader: own(c, 'ReaderEndpoint'), port: own(c, 'Port'),
      writers: new Set(kids(c, 'DBClusterMembers', 'DBClusterMember').filter((m) => own(m, 'IsClusterWriter') === 'true').map((m) => own(m, 'DBInstanceIdentifier'))), node: c,
    }));
    const items = [];
    for (const c of clusters) {
      const members = instances.filter((d) => d.cluster === c.id).map((d) => ({ ...d, role: c.writers.has(d.id) ? 'Writer instance' : 'Reader instance', child: true }));
      items.push({ ...c, role: 'Regional cluster', members }, ...members);
    }
    // A member whose cluster did not list (deleted from the CLI meanwhile) still shows.
    items.push(...instances.filter((d) => !d.cluster || !clusters.some((c) => c.id === d.cluster)).map((d) => ({ ...d, role: 'Instance' })));

    // Cluster groups expand and collapse in place; the choice survives a refresh.
    const shown = () => items.filter((x) => !(x.child && collapsed.has(x.cluster)));
    const toggle = (c) => h('button', {
      type: 'button', class: 'tree-toggle', 'aria-expanded': String(!collapsed.has(c.id)), 'aria-label': `${collapsed.has(c.id) ? 'Expand' : 'Collapse'} ${c.id}`,
      onclick: (e) => { e.stopPropagation(); if (!collapsed.delete(c.id)) collapsed.add(c.id); draw(); },
    }, collapsed.has(c.id) ? '▸' : '▾');
    const draw = () => page.replaceChildren(table({
      title: 'Databases', items: shown(), total: items.length, selection: 'multi', empty: 'No databases',
      columns: [
        { title: 'DB identifier', cell: (x) => (x.child ? h('span', { class: 'tree-child' }, x.id) : x.kind === 'cluster' ? h('span', { class: 'tree-group' }, toggle(x), h('strong', null, x.id)) : h('strong', { class: 'tree-leaf' }, x.id)), text: (x) => x.id },
        { title: 'Status', cell: (x) => state(x.status) },
        { title: 'Role', cell: (x) => x.role },
        { title: 'Engine', cell: (x) => x.engine },
        { title: 'Size', cell: (x) => (x.kind === 'cluster' ? `${x.members.length} instance${x.members.length === 1 ? '' : 's'}` : x.cls) },
        { title: 'Endpoint', cell: (x) => (x.kind === 'cluster' ? x.endpoint || '-' : x.endpoint ? `${x.endpoint}:${x.port}` : '-') },
      ],
      details: {
        title: (x) => `${x.kind === 'cluster' ? 'Cluster' : 'Database'}: ${x.id}`,
        tabs: [
          ...[0, 1].map((i) => ({ label: instanceTabs[i].label, render: (x) => (x.kind === 'cluster' ? clusterTabs[i] : instanceTabs[i]).render(x) })),
          { label: 'Instances', render: (x) => (x.kind === 'cluster'
            ? subTable('Instances', [{ title: 'DB identifier', cell: (m) => m.id }, { title: 'Role', cell: (m) => m.role }, { title: 'Status', cell: (m) => state(m.status) }, { title: 'Size', cell: (m) => m.cls }], x.members, 'No instances. Use Actions > Add reader to connect.')
            : h('p', { class: 'muted' }, x.cluster ? `Member of cluster ${x.cluster}.` : 'A standalone instance.')) },
          tagsTab,
        ],
      },
      actions: (sel) => {
        const one = sel.length === 1 ? sel[0] : null;
        const isCluster = one?.kind === 'cluster';
        const kinds = new Set(sel.map((x) => x.kind));
        const mixed = kinds.size > 1;
        // Aurora instances start and stop with their cluster.
        const run = (instAction, clusterAction, verb) => async () => {
          for (const x of sel) await (x.kind === 'cluster' ? rds(clusterAction, { DBClusterIdentifier: x.id }) : rds(instAction, { DBInstanceIdentifier: x.id }));
          flash('success', `${verb} ${sel.map((x) => x.id).join(', ')}.`);
          ctx.refresh();
        };
        const memberSelected = sel.some((x) => x.kind === 'instance' && x.cluster);
        return [
          button('Refresh', () => ctx.refresh()),
          actionsMenu('Actions', [
            ['Add reader', () => createInstance(ctx, one), !isCluster],
            ['Start', run('StartDBInstance', 'StartDBCluster', 'Starting'), !sel.length || memberSelected],
            ['Stop temporarily', run('StopDBInstance', 'StopDBCluster', 'Stopping'), !sel.length || memberSelected],
            ['Reboot', run('RebootDBInstance', null, 'Rebooting'), !sel.length || kinds.has('cluster')],
            null,
            ['Take snapshot', () => (isCluster ? takeSnapshot(one, 'CreateDBClusterSnapshot', 'DBClusterIdentifier', ctx) : takeSnapshot(one, 'CreateDBSnapshot', 'DBInstanceIdentifier', ctx)), !one || (!isCluster && !!one.cluster)],
            ['Manage tags', () => manageTags(one, ctx), !one],
          ]),
          button('Modify', () => (isCluster ? modifyCluster(one, ctx) : modifyInstance(one, ctx)), 'normal', { disabled: !one || mixed }),
          button('Delete', () => (isCluster ? deleteWithSnapshot('cluster', one, 'DeleteDBCluster', 'DBClusterIdentifier', ctx)
            : one.cluster ? confirmDelete('database', [one.id], async () => { await rds('DeleteDBInstance', { DBInstanceIdentifier: one.id }); ctx.refresh(); })
              : deleteWithSnapshot('database', one, 'DeleteDBInstance', 'DBInstanceIdentifier', ctx)),
          'normal', { disabled: !one || (isCluster && one.members.length > 0), title: isCluster && one.members.length ? 'Delete the instances in this cluster first.' : null }),
          button('Create database', () => createInstance(ctx), 'primary'),
        ];
      },
    }).el);
    draw();
    ctx.poll(items.some((x) => busy(x.status)));
  }

  // Create database: an Aurora engine creates the cluster and its writer
  // instance, as the console does. With a cluster given, adds a reader.
  async function createInstance(ctx, cluster) {
    const id = input(cluster ? { value: `${cluster.id}-instance-${cluster.members.length + 1}` } : { placeholder: 'database-1' });
    const engine = select(cluster ? [cluster.engine] : [...INSTANCE_ENGINES, ...CLUSTER_ENGINES], cluster ? cluster.engine : 'postgres');
    const version = input({ placeholder: 'Default' });
    const cls = select(CLASSES, cluster ? 'db.r5.large' : 'db.t3.micro');
    const storage = input({ type: 'number', value: '20', min: '20' });
    const dbName = input({ placeholder: 'Optional' });
    const group = select(await subnetGroupNames(), '');
    const params = select(await paramGroupNames('postgres'), '');
    const paramsField = field('DB parameter group', params, 'Empty uses the engine default.');
    const cred = credentials();
    const storageField = field('Allocated storage (GiB)', storage, 'Aurora storage grows on its own.');
    const aurora = () => CLUSTER_ENGINES.includes(engine.value);
    engine.addEventListener('change', () => {
      cred.user.value = engine.value.includes('postgres') ? 'postgres' : 'admin';
      storageField.hidden = aurora();
      cls.value = aurora() ? 'db.r5.large' : 'db.t3.micro';
      paramGroupNames(engine.value).then((names) => params.replaceChildren(...names.map((n) => h('option', { value: n }, n))));
    });
    return modal({
      title: cluster ? `Add reader to ${cluster.id}` : 'Create database', primary: cluster ? 'Add reader' : 'Create database', size: 'wide',
      body: h('div', { class: 'form' },
        field(cluster ? 'DB instance identifier' : 'DB identifier', id, `${ID_HELP} An Aurora engine names the cluster; its writer instance gets -instance-1.`),
        field('Engine', engine),
        cluster ? null : field('Engine version', version, 'Leave empty for the default.'),
        field('DB instance class', cls),
        cluster ? null : storageField,
        cluster ? null : field('Initial database name', dbName),
        cluster ? null : field('DB subnet group', group, 'Empty uses the default VPC.'),
        cluster ? null : paramsField,
        ...(cluster ? [] : cred.els)),
      onPrimary: async () => {
        const name = id.value.trim();
        if (!/^[a-zA-Z][a-zA-Z0-9-]*$/.test(name)) throw new Error(`Enter a DB identifier. ${ID_HELP}`);
        if (cluster) {
          await rds('CreateDBInstance', { DBInstanceIdentifier: name, Engine: cluster.engine, DBInstanceClass: cls.value, DBClusterIdentifier: cluster.id });
          flash('success', `Adding reader ${name} to ${cluster.id}.`);
        } else if (aurora()) {
          await rds('CreateDBCluster', { DBClusterIdentifier: name, Engine: engine.value, EngineVersion: version.value.trim() || undefined, DatabaseName: dbName.value.trim() || undefined, DBSubnetGroupName: group.value || undefined, ...cred.params() });
          await rds('CreateDBInstance', { DBInstanceIdentifier: `${name}-instance-1`, Engine: engine.value, DBInstanceClass: cls.value, DBClusterIdentifier: name, DBParameterGroupName: params.value || undefined });
          flash('success', `Creating cluster ${name} with writer ${name}-instance-1.`);
        } else {
          await rds('CreateDBInstance', { DBInstanceIdentifier: name, Engine: engine.value, EngineVersion: version.value.trim() || undefined, DBInstanceClass: cls.value, AllocatedStorage: Number(storage.value), DBName: dbName.value.trim() || undefined, DBSubnetGroupName: group.value || undefined, DBParameterGroupName: params.value || undefined, ...cred.params() });
          flash('success', `Creating database ${name}.`);
        }
        ctx.refresh();
        return true;
      },
    });
  }

  async function modifyInstance(d, ctx) {
    const pg = kids(d.node, 'DBParameterGroups', 'DBParameterGroup')[0];
    const current = pg ? own(pg, 'DBParameterGroupName') : '';
    const params = select([...new Set([current, ...(await paramGroupNames(own(d.node, 'Engine'))).filter(Boolean)])], current);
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
        field('DB parameter group', params, 'A new group applies after a reboot.'),
        inCluster ? null : field('Allocated storage (GiB)', storage, 'Storage can only grow.'),
        inCluster ? null : field('Backup retention period (days)', backup),
        inCluster ? null : field('New master password', password, 'Leave empty to keep the current one.'),
        h('label', { class: 'check' }, protect, ' Enable deletion protection'),
        h('label', { class: 'check' }, now, ' Apply immediately')),
      onPrimary: async () => {
        const p = { DBInstanceIdentifier: d.id, ApplyImmediately: now.checked, DeletionProtection: protect.checked };
        if (cls.value !== d.cls) p.DBInstanceClass = cls.value;
        if (params.value !== current) p.DBParameterGroupName = params.value;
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
    ctx.poll(items.some((x) => !['available', 'failed'].includes(x.status)));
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
      body: h('div', { class: 'form' }, field(s.kind === 'Instance' ? 'New DB instance identifier' : 'New DB cluster identifier', id, ID_HELP), s.kind === 'Instance' ? field('DB instance class', cls) : h('p', { class: 'muted' }, 'The restored cluster has no instances. Select it in Databases and use Actions > Add reader.')),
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
        const note = isDefault(g) ? h('div', { class: 'alert alert-info' }, 'Default parameter groups cannot be changed, as in AWS. Create a parameter group in the same family, edit it, then choose it under Modify on the database.') : null;
        return h('div', null, note, table({ title: 'Parameters', items: params, empty: 'No parameters', columns: [{ title: 'Name', cell: (p) => p.name }, { title: 'Value', cell: (p) => p.value || '-' }, { title: 'Apply type', cell: (p) => p.apply }, { title: 'Source', cell: (p) => p.source }, { title: 'Modifiable', cell: (p) => (p.modifiable ? 'Yes' : 'No') }] }).el);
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
    nav: [['Databases', '#/rds'], ['Snapshots', '#/rds/snapshots'], ['Subnet groups', '#/rds/subnet-groups'], ['Parameter groups', '#/rds/parameter-groups']],
    render(route, page, ctx) {
      const pages = { snapshots, 'subnet-groups': subnetGroups, 'parameter-groups': parameterGroups };
      return (pages[route.parts[0]] || databases)(page, ctx);
    },
  });
})();
