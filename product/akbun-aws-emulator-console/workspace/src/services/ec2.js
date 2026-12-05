// EC2: instances, AMIs, volumes, security groups, key pairs, and the load
// balancers and target groups the console lists under EC2. ec2 query protocol
// (lists are <item> elements, list params are Name.N); ELB is awsQuery.
(function () {
  const { h, button, link, table, modal, confirmDelete, field, input, select, kv, container, header, flash, time, status, textarea, tagEditor, actionsMenu } = globalThis.consoleUi;
  const api = globalThis.consoleBackend;
  const { text } = api.xml;
  const ec2 = (action, params) => api.query('ec2', '2016-11-15', action, params);
  const elb = (action, params) => api.query('elasticloadbalancing', '2015-12-01', action, params);
  // Every page: ELBv2 pages with Marker/NextMarker, EC2 with NextToken.
  const elbAll = (action, params, listTag) => api.paged((Marker) => elb(action, { ...params, ...(Marker ? { Marker } : {}) }), (doc) => kids(doc, listTag, 'member'), (doc) => text(doc, 'NextMarker'));
  const ec2All = (action, params, setTag) => api.paged((NextToken) => ec2(action, { ...params, ...(NextToken ? { NextToken } : {}) }), (doc) => kids(doc, setTag), (doc) => [...doc.documentElement.children].find((e) => e.localName === 'nextToken')?.textContent);
  // Direct <item>/<member> children of the first element named tag under node.
  const kids = (node, tag, child = 'item') => {
    const set = [...(node?.getElementsByTagName(tag) || [])][0];
    return set ? [...set.children].filter((e) => e.localName === child) : [];
  };
  const own = (node, tag) => [...node.children].find((e) => e.localName === tag)?.textContent || '';
  const tagName = (node) => kids(node, 'tagSet').find((t) => own(t, 'key') === 'Name')?.getElementsByTagName('value')[0]?.textContent || '';
  const listParams = (name, values) => Object.fromEntries(values.map((v, i) => [`${name}.${i + 1}`, v]));
  const stateKind = (s) => ({ running: 'success', stopped: 'error', terminated: 'error' }[s] || 'progress');

  // Split-panel tabs, as the EC2 console shows for a selected resource.
  const pairs = (node, list) => kv(list.map(([label, tag, fmt]) => [label, (fmt || ((v) => v))(own(node, tag))]));
  const tagsTab = { label: 'Tags', render: (x) => {
    const tags = kids(x.node, 'tagSet').map((t) => ({ key: own(t, 'key'), value: own(t, 'value') }));
    return table({ title: 'Tags', columns: [{ title: 'Key', cell: (t) => t.key }, { title: 'Value', cell: (t) => t.value }], items: tags, filter: false, empty: 'No tags' }).el;
  } };
  const subTable = (title, columns, items, empty) => table({ title, columns, items, filter: false, empty }).el;
  const ruleRows = (node, tag) => kids(node, tag).map((p) => ({
    protocol: own(p, 'ipProtocol') === '-1' ? 'All' : own(p, 'ipProtocol'),
    ports: own(p, 'fromPort') ? (own(p, 'fromPort') === own(p, 'toPort') ? own(p, 'fromPort') : `${own(p, 'fromPort')}-${own(p, 'toPort')}`) : 'All',
    source: kids(p, 'ipRanges').map((r) => own(r, 'cidrIp')).concat(kids(p, 'groups').map((g) => own(g, 'groupId'))).join(', ') || '-',
  }));
  const ruleColumns = (dir) => [{ title: 'Protocol', cell: (r) => r.protocol }, { title: 'Port range', cell: (r) => r.ports }, { title: dir, cell: (r) => r.source }];
  const sgDetails = {
    title: (g) => `${g.id} - ${g.name}`,
    tabs: [
      { label: 'Details', render: (g) => pairs(g.node, [['Security group name', 'groupName'], ['Security group ID', 'groupId'], ['Description', 'groupDescription'], ['VPC ID', 'vpcId'], ['Owner', 'ownerId']]) },
      { label: 'Inbound rules', render: (g) => subTable('Inbound rules', ruleColumns('Source'), ruleRows(g.node, 'ipPermissions'), 'No inbound rules') },
      { label: 'Outbound rules', render: (g) => subTable('Outbound rules', ruleColumns('Destination'), ruleRows(g.node, 'ipPermissionsEgress'), 'No outbound rules') },
      tagsTab,
    ],
  };

  // Manage tags for any EC2 resource: CreateTags for what stays, DeleteTags
  // for keys removed in the editor.
  function manageTags(id, node, ctx) {
    const editor = tagEditor(kids(node, 'tagSet').map((t) => ({ Key: own(t, 'key'), Value: own(t, 'value') })));
    return modal({
      title: `Manage tags: ${id}`,
      primary: 'Save',
      body: editor.el,
      onPrimary: async () => {
        const gone = editor.removed();
        if (gone.length) await ec2('DeleteTags', { 'ResourceId.1': id, ...Object.fromEntries(gone.map((k, i) => [`Tag.${i + 1}.Key`, k])) });
        const tags = editor.value();
        if (tags.length) await ec2('CreateTags', { 'ResourceId.1': id, ...Object.fromEntries(tags.flatMap((t, i) => [[`Tag.${i + 1}.Key`, t.Key], [`Tag.${i + 1}.Value`, t.Value]])) });
        flash('success', `Saved tags for ${id}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  function changeType(i, ctx) {
    const type = select(['t3.nano', 't3.micro', 't3.small', 't3.medium', 't3.large', 'm5.large', 'm5.xlarge', 'c5.large', 'r5.large'], i.type);
    return modal({
      title: 'Change instance type',
      primary: 'Apply',
      body: h('div', { class: 'form' }, kv([['Instance ID', i.id], ['Current instance type', i.type]]), field('New instance type', type, 'The instance must be stopped.')),
      onPrimary: async () => {
        await ec2('ModifyInstanceAttribute', { InstanceId: i.id, 'InstanceType.Value': type.value });
        flash('success', `Changed ${i.id} to ${type.value}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function changeGroups(i, ctx) {
    const all = (await ec2All('DescribeSecurityGroups', {}, 'securityGroupInfo')).map((g) => ({ id: own(g, 'groupId'), name: own(g, 'groupName') }));
    const current = kids(i.node, 'groupSet').map((g) => own(g, 'groupId'));
    const boxes = all.map((g) => h('input', { type: 'checkbox', value: g.id, checked: current.includes(g.id) }));
    return modal({
      title: 'Change security groups',
      primary: 'Save',
      body: h('fieldset', { class: 'radios' }, h('legend', null, `Security groups for ${i.id}`), all.map((g, n) => h('label', { class: 'check' }, boxes[n], ` ${g.id} (${g.name})`))),
      onPrimary: async () => {
        const ids = boxes.filter((b) => b.checked).map((b) => b.value);
        if (!ids.length) throw new Error('Choose at least one security group.');
        await ec2('ModifyInstanceAttribute', { InstanceId: i.id, ...listParams('GroupId', ids) });
        flash('success', `Saved security groups of ${i.id}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function instances(page, ctx) {
    ctx.crumbs([['EC2', '#/ec2'], ['Instances']]);
    const items = (await ec2All('DescribeInstances', {}, 'reservationSet')).flatMap((r) => kids(r, 'instancesSet')).map((i) => ({
      id: own(i, 'instanceId'), name: tagName(i), state: text(i.getElementsByTagName('instanceState')[0], 'name'),
      type: own(i, 'instanceType'), ami: own(i, 'imageId'), ip: own(i, 'privateIpAddress'), launched: own(i, 'launchTime'), key: own(i, 'keyName'), node: i,
    }));
    const act = (action, verb, sel) => async () => {
      await ec2(action, listParams('InstanceId', sel.map((i) => i.id)));
      flash('success', `${verb} ${sel.map((i) => i.id).join(', ')}.`);
      ctx.refresh();
    };
    const t = table({
      title: 'Instances',
      columns: [
        { title: 'Name', cell: (i) => i.name || '-' },
        { title: 'Instance ID', cell: (i) => i.id },
        { title: 'State', cell: (i) => status(stateKind(i.state), i.state) },
        { title: 'Type', cell: (i) => i.type },
        { title: 'AMI', cell: (i) => i.ami },
        { title: 'Private IP', cell: (i) => i.ip || '-' },
        { title: 'Key pair', cell: (i) => i.key || '-' },
        { title: 'Launched', cell: (i) => time(i.launched) },
      ],
      items,
      selection: 'multi',
      empty: 'No instances',
      details: {
        title: (i) => `Instance: ${i.id}${i.name ? ` (${i.name})` : ''}`,
        tabs: [
          { label: 'Details', render: (i) => kv([
            ['Instance ID', i.id], ['Instance state', status(stateKind(i.state), i.state)], ['Instance type', i.type], ['AMI ID', i.ami],
            ['Private IPv4 address', i.ip], ['Public IPv4 address', own(i.node, 'ipAddress')], ['Key pair', i.key],
            ['Availability Zone', text(i.node.getElementsByTagName('placement')[0], 'availabilityZone')], ['Launch time', time(i.launched)],
            ['Platform', own(i.node, 'platformDetails') || 'Linux/UNIX'], ['Architecture', own(i.node, 'architecture')],
          ]) },
          { label: 'Security', render: (i) => subTable('Security groups', [{ title: 'Security group ID', cell: (g) => link(g.id, `#/ec2/security-groups/${g.id}`) }, { title: 'Name', cell: (g) => g.name }],
            kids(i.node, 'groupSet').map((g) => ({ id: own(g, 'groupId'), name: own(g, 'groupName') })), 'No security groups') },
          { label: 'Networking', render: (i) => pairs(i.node, [['VPC ID', 'vpcId'], ['Subnet ID', 'subnetId'], ['Private IPv4 address', 'privateIpAddress'], ['Private DNS name', 'privateDnsName'], ['Public IPv4 address', 'ipAddress'], ['Public DNS', 'dnsName']]) },
          { label: 'Storage', render: (i) => h('div', { class: 'stack' },
            kv([['Root device name', own(i.node, 'rootDeviceName')], ['Root device type', own(i.node, 'rootDeviceType')]]),
            subTable('Block devices', [{ title: 'Volume ID', cell: (d) => d.volume }, { title: 'Device name', cell: (d) => d.device }, { title: 'Status', cell: (d) => d.status }],
              kids(i.node, 'blockDeviceMapping').map((d) => ({ device: own(d, 'deviceName'), volume: text(d, 'volumeId'), status: text(d, 'status') })), 'No block devices')) },
          tagsTab,
        ],
      },
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        button('Start', act('StartInstances', 'Starting', sel), 'normal', { disabled: !sel.length }),
        button('Stop', act('StopInstances', 'Stopping', sel), 'normal', { disabled: !sel.length }),
        button('Terminate', () => confirmDelete('instances (terminate)', sel.map((i) => i.id), act('TerminateInstances', 'Terminating', sel)), 'normal', { disabled: !sel.length }),
        actionsMenu('Actions', [
          ['Change instance type', () => changeType(sel[0], ctx), sel.length !== 1 || sel[0].state !== 'stopped'],
          ['Change security groups', () => changeGroups(sel[0], ctx), sel.length !== 1],
          ['Manage tags', () => manageTags(sel[0].id, sel[0].node, ctx), sel.length !== 1],
        ]),
        button('Launch instances', () => launch(ctx), 'primary'),
      ],
    });
    page.replaceChildren(t.el);
    ctx.poll(items.some((i) => ['pending', 'stopping', 'shutting-down'].includes(i.state)));
  }

  async function launch(ctx) {
    const [images, keys, groups] = await Promise.all([ec2('DescribeImages', { 'Owner.1': 'self' }), ec2('DescribeKeyPairs'), ec2('DescribeSecurityGroups')]);
    const name = input({ placeholder: 'web-1' });
    const ami = input({ value: own(kids(images, 'imagesSet')[0] || document.createElement('x'), 'imageId') || 'ami-0123456789abcdef0', 'aria-label': 'AMI ID' });
    const type = select(['t3.micro', 't3.small', 't3.medium', 'm5.large', 'c5.large'], 't3.micro');
    const key = select(['(none)', ...kids(keys, 'keySet').map((k) => own(k, 'keyName'))], '(none)');
    const sg = select(['(default)', ...kids(groups, 'securityGroupInfo').map((g) => own(g, 'groupId'))], '(default)');
    const count = input({ type: 'number', min: 1, max: 10, value: 1 });
    return modal({
      title: 'Launch instances',
      primary: 'Launch instance',
      body: h('div', { class: 'form' }, field('Name', name), field('AMI ID', ami, 'Any ID works in the emulator; AMIs you create appear under Images.'), field('Instance type', type), field('Key pair', key), field('Security group', sg), field('Number of instances', count)),
      onPrimary: async () => {
        const p = { ImageId: ami.value.trim(), InstanceType: type.value, MinCount: count.value, MaxCount: count.value };
        if (key.value !== '(none)') p.KeyName = key.value;
        if (sg.value !== '(default)') p['SecurityGroupId.1'] = sg.value;
        if (name.value.trim()) Object.assign(p, { 'TagSpecification.1.ResourceType': 'instance', 'TagSpecification.1.Tag.1.Key': 'Name', 'TagSpecification.1.Tag.1.Value': name.value.trim() });
        await ec2('RunInstances', p);
        flash('success', 'Launched instances.');
        ctx.refresh();
        return true;
      },
    });
  }

  async function amis(page, ctx) {
    ctx.crumbs([['EC2', '#/ec2'], ['AMIs']]);
    const items = (await ec2All('DescribeImages', { 'Owner.1': 'self' }, 'imagesSet')).map((i) => ({ id: own(i, 'imageId'), name: own(i, 'name'), state: own(i, 'imageState'), created: own(i, 'creationDate'), node: i }));
    const t = table({
      title: 'Amazon Machine Images (AMIs)',
      description: 'Images owned by this account, made with Create image.',
      columns: [
        { title: 'Name', cell: (i) => i.name || '-' },
        { title: 'AMI ID', cell: (i) => i.id },
        { title: 'Status', cell: (i) => status(i.state === 'available' ? 'success' : 'pending', i.state || '-') },
        { title: 'Created', cell: (i) => time(i.created) },
      ],
      items,
      selection: 'multi',
      empty: 'No AMIs',
      details: {
        title: (i) => `Image: ${i.id}`,
        tabs: [
          { label: 'Details', render: (i) => pairs(i.node, [['AMI ID', 'imageId'], ['AMI name', 'name'], ['Status', 'imageState'], ['Owner account ID', 'imageOwnerId'], ['Creation date', 'creationDate', time], ['Architecture', 'architecture'], ['Platform details', 'platformDetails'], ['Root device type', 'rootDeviceType'], ['Virtualization type', 'virtualizationType'], ['Description', 'description']]) },
          { label: 'Storage', render: (i) => subTable('Block devices', [{ title: 'Device name', cell: (d) => d.device }, { title: 'Snapshot', cell: (d) => d.snapshot || '-' }, { title: 'Size', cell: (d) => (d.size ? `${d.size} GiB` : '-') }, { title: 'Type', cell: (d) => d.type || '-' }],
            kids(i.node, 'blockDeviceMapping').map((d) => ({ device: own(d, 'deviceName'), snapshot: text(d, 'snapshotId'), size: text(d, 'volumeSize'), type: text(d, 'volumeType') })), 'No block devices') },
          tagsTab,
        ],
      },
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        actionsMenu('Actions', [
          ['Edit AMI description', () => {
            const desc = input({ value: own(sel[0].node, 'description') });
            return modal({ title: `Edit description: ${sel[0].id}`, primary: 'Save', body: field('Description', desc), onPrimary: async () => { await ec2('ModifyImageAttribute', { ImageId: sel[0].id, 'Description.Value': desc.value }); ctx.refresh(); return true; } });
          }, sel.length !== 1],
          ['Manage tags', () => manageTags(sel[0].id, sel[0].node, ctx), sel.length !== 1],
        ]),
        button('Deregister', () => confirmDelete('AMIs (deregister)', sel.map((i) => i.id), async () => {
          for (const i of sel) await ec2('DeregisterImage', { ImageId: i.id });
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
        button('Create image', () => {
          const instance = input({ placeholder: 'i-0123456789abcdef0' });
          const name = input({ placeholder: 'web-golden' });
          return modal({
            title: 'Create image',
            primary: 'Create image',
            body: h('div', { class: 'form' }, field('Instance ID', instance), field('Image name', name)),
            onPrimary: async () => { await ec2('CreateImage', { InstanceId: instance.value.trim(), Name: name.value.trim() }); ctx.refresh(); return true; },
          });
        }, 'primary'),
      ],
    });
    page.replaceChildren(t.el);
  }

  async function volumes(page, ctx) {
    ctx.crumbs([['EC2', '#/ec2'], ['Volumes']]);
    const items = (await ec2All('DescribeVolumes', {}, 'volumeSet')).map((v) => ({ id: own(v, 'volumeId'), size: own(v, 'size'), type: own(v, 'volumeType'), state: own(v, 'status'), az: own(v, 'availabilityZone'), created: own(v, 'createTime'), node: v }));
    const t = table({
      title: 'Volumes',
      columns: [
        { title: 'Volume ID', cell: (v) => v.id },
        { title: 'Type', cell: (v) => v.type },
        { title: 'Size', cell: (v) => `${v.size} GiB` },
        { title: 'State', cell: (v) => status(v.state === 'in-use' || v.state === 'available' ? 'success' : v.state === 'error' ? 'error' : 'progress', v.state) },
        { title: 'Availability Zone', cell: (v) => v.az },
        { title: 'Created', cell: (v) => time(v.created) },
      ],
      items,
      selection: 'multi',
      empty: 'No volumes',
      details: {
        title: (v) => `Volume: ${v.id}`,
        tabs: [
          { label: 'Details', render: (v) => pairs(v.node, [['Volume ID', 'volumeId'], ['Size', 'size', (x) => `${x} GiB`], ['Type', 'volumeType'], ['Volume state', 'status'], ['IOPS', 'iops'], ['Throughput', 'throughput'], ['Encryption', 'encrypted', (x) => (x === 'true' ? 'Encrypted' : 'Not encrypted')], ['Snapshot', 'snapshotId'], ['Availability Zone', 'availabilityZone'], ['Created', 'createTime', time]]) },
          { label: 'Attachments', render: (v) => subTable('Attachments', [{ title: 'Instance ID', cell: (a) => a.instance }, { title: 'Device name', cell: (a) => a.device }, { title: 'State', cell: (a) => a.state }],
            kids(v.node, 'attachmentSet').map((a) => ({ instance: own(a, 'instanceId'), device: own(a, 'device'), state: own(a, 'status') })), 'Not attached') },
          tagsTab,
        ],
      },
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        actionsMenu('Actions', [
          ['Modify volume', () => {
            const v = sel[0];
            const type = select(['gp3', 'gp2', 'io1', 'io2', 'st1', 'sc1'], v.type);
            const size = input({ type: 'number', min: v.size, value: v.size });
            const iops = input({ type: 'number', value: own(v.node, 'iops') || 3000 });
            return modal({
              title: `Modify volume: ${v.id}`,
              primary: 'Modify',
              body: h('div', { class: 'form' }, field('Volume type', type), field('Size (GiB)', size, 'A volume can grow but not shrink.'), field('IOPS', iops, 'For gp3, io1 and io2.')),
              onPrimary: async () => {
                if (Number(size.value) < Number(v.size)) throw new Error('A volume cannot shrink.');
                await ec2('ModifyVolume', { VolumeId: v.id, VolumeType: type.value, Size: size.value, ...(/^(gp3|io)/.test(type.value) ? { Iops: iops.value } : {}) });
                flash('success', `Modifying ${v.id}.`);
                ctx.refresh();
                return true;
              },
            });
          }, sel.length !== 1],
          ['Manage tags', () => manageTags(sel[0].id, sel[0].node, ctx), sel.length !== 1],
        ]),
        button('Delete', () => confirmDelete('volumes', sel.map((v) => v.id), async () => {
          for (const v of sel) await ec2('DeleteVolume', { VolumeId: v.id });
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
        button('Create volume', async () => {
          const zones = (await ec2All('DescribeAvailabilityZones', {}, 'availabilityZoneInfo')).map((z) => own(z, 'zoneName'));
          const fallback = `${(await api.credentials()).region}a`;
          const az = select(zones.length ? zones : [fallback], zones[0] || fallback);
          const type = select(['gp3', 'gp2', 'io2', 'st1', 'sc1'], 'gp3');
          const size = input({ type: 'number', min: 1, value: 8 });
          return modal({
            title: 'Create volume',
            primary: 'Create volume',
            body: h('div', { class: 'form' }, field('Volume type', type), field('Size (GiB)', size), field('Availability Zone', az)),
            onPrimary: async () => { await ec2('CreateVolume', { VolumeType: type.value, Size: size.value, AvailabilityZone: az.value }); ctx.refresh(); return true; },
          });
        }, 'primary'),
      ],
    });
    page.replaceChildren(t.el);
    ctx.poll(items.some((v) => ['creating', 'deleting'].includes(v.state)));
  }

  async function securityGroups(page, ctx) {
    ctx.crumbs([['EC2', '#/ec2'], ['Security Groups']]);
    const items = (await ec2All('DescribeSecurityGroups', {}, 'securityGroupInfo')).map((g) => ({ id: own(g, 'groupId'), name: own(g, 'groupName'), desc: own(g, 'groupDescription'), vpc: own(g, 'vpcId'), node: g }));
    const t = table({
      title: 'Security Groups',
      columns: [
        { title: 'Security group ID', cell: (g) => link(g.id, `#/ec2/security-groups/${g.id}`), text: (g) => g.id },
        { title: 'Name', cell: (g) => g.name },
        { title: 'VPC ID', cell: (g) => g.vpc || '-' },
        { title: 'Description', cell: (g) => g.desc },
      ],
      items,
      selection: 'multi',
      empty: 'No security groups',
      details: sgDetails,
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        actionsMenu('Actions', [
          ['Edit inbound rules', () => ctx.go(`#/ec2/security-groups/${sel[0].id}`), sel.length !== 1],
          ['Manage tags', () => manageTags(sel[0].id, sel[0].node, ctx), sel.length !== 1],
        ]),
        button('Delete', () => confirmDelete('security groups', sel.map((g) => g.id), async () => {
          for (const g of sel) await ec2('DeleteSecurityGroup', { GroupId: g.id });
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
        button('Create security group', () => {
          const name = input({ placeholder: 'web-sg' });
          const desc = input({ value: 'Created in akbun Sandbox Console' });
          return modal({
            title: 'Create security group',
            primary: 'Create security group',
            body: h('div', { class: 'form' }, field('Security group name', name), field('Description', desc)),
            onPrimary: async () => { await ec2('CreateSecurityGroup', { GroupName: name.value.trim(), GroupDescription: desc.value }); ctx.refresh(); return true; },
          });
        }, 'primary'),
      ],
    });
    page.replaceChildren(t.el);
  }

  async function securityGroup(page, ctx, id) {
    ctx.crumbs([['EC2', '#/ec2'], ['Security Groups', '#/ec2/security-groups'], [id]]);
    const g = (await ec2All('DescribeSecurityGroups', { 'GroupId.1': id }, 'securityGroupInfo'))[0];
    if (!g) throw new Error(`Security group ${id} not found.`);
    // One rule per CIDR, so a row maps to one Authorize/Revoke call.
    const rules = (tag) => kids(g, tag).flatMap((p) => kids(p, 'ipRanges').map((r) => ({ protocol: own(p, 'ipProtocol'), from: own(p, 'fromPort'), to: own(p, 'toPort'), cidr: own(r, 'cidrIp') })));
    const perm = (r) => ({ 'IpPermissions.1.IpProtocol': r.protocol, ...(r.protocol === '-1' ? {} : { 'IpPermissions.1.FromPort': r.from, 'IpPermissions.1.ToPort': r.to }), 'IpPermissions.1.IpRanges.1.CidrIp': r.cidr });
    const ruleTable = (title, tag, dir, call) => table({
      title,
      columns: [
        { title: 'Protocol', cell: (r) => (r.protocol === '-1' ? 'All' : r.protocol) },
        { title: 'Port range', cell: (r) => (r.protocol === '-1' ? 'All' : r.from === r.to ? r.from : `${r.from}-${r.to}`) },
        { title: dir, cell: (r) => r.cidr },
      ],
      items: rules(tag),
      selection: 'single',
      filter: false,
      empty: `No ${title.toLowerCase()}`,
      actions: (sel) => [
        button('Delete rule', async () => { await ec2(`Revoke${call}`, { GroupId: id, ...perm(sel[0]) }); flash('success', `Deleted the rule from ${id}.`); ctx.refresh(); }, 'normal', { disabled: !sel.length }),
        button(`Add ${title.toLowerCase().replace(/s$/, '')}`, () => {
          const protocol = select(['tcp', 'udp', 'icmp', 'All traffic'], 'tcp');
          const port = input({ value: '443', 'aria-label': 'Port range' });
          const cidr = input({ value: '0.0.0.0/0' });
          return modal({
            title: `Add ${title.toLowerCase().replace(/s$/, '')}`,
            primary: 'Save rule',
            body: h('div', { class: 'form' }, field('Type', protocol), field('Port range', port, 'One port (443) or a range (8000-8080). Ignored for All traffic.'), field(dir === 'Source' ? 'Source CIDR' : 'Destination CIDR', cidr)),
            onPrimary: async () => {
              const [from, to = from] = port.value.split('-').map((x) => x.trim());
              const proto = protocol.value === 'All traffic' ? '-1' : protocol.value;
              await ec2(`Authorize${call}`, { GroupId: id, ...perm({ protocol: proto, from, to, cidr: cidr.value.trim() }) });
              flash('success', `Added ${title.toLowerCase().replace(/s$/, '')} to ${id}.`);
              ctx.refresh();
              return true;
            },
          });
        }, 'primary'),
      ],
    }).el;
    page.replaceChildren(
      container(header(own(g, 'groupName'), { level: 'h1', actions: [button('Manage tags', () => manageTags(id, g, ctx))] }), kv([['Security group ID', id], ['VPC ID', own(g, 'vpcId')], ['Description', own(g, 'groupDescription')], ['Inbound rules', String(rules('ipPermissions').length)], ['Outbound rules', String(rules('ipPermissionsEgress').length)]])),
      ruleTable('Inbound rules', 'ipPermissions', 'Source', 'SecurityGroupIngress'),
      ruleTable('Outbound rules', 'ipPermissionsEgress', 'Destination', 'SecurityGroupEgress'));
  }

  async function keyPairs(page, ctx) {
    ctx.crumbs([['EC2', '#/ec2'], ['Key Pairs']]);
    const items = (await ec2All('DescribeKeyPairs', {}, 'keySet')).map((k) => ({ name: own(k, 'keyName'), id: own(k, 'keyPairId'), fingerprint: own(k, 'keyFingerprint'), type: own(k, 'keyType'), node: k }));
    const t = table({
      title: 'Key pairs',
      columns: [
        { title: 'Name', cell: (k) => k.name },
        { title: 'Type', cell: (k) => k.type || 'rsa' },
        { title: 'Fingerprint', cell: (k) => h('code', { class: 'cell-code' }, k.fingerprint) },
        { title: 'ID', cell: (k) => k.id },
      ],
      items,
      selection: 'multi',
      empty: 'No key pairs',
      details: {
        title: (k) => `Key pair: ${k.name}`,
        tabs: [
          { label: 'Details', render: (k) => pairs(k.node, [['Name', 'keyName'], ['ID', 'keyPairId'], ['Type', 'keyType'], ['Fingerprint', 'keyFingerprint'], ['Created', 'createTime', time]]) },
          tagsTab,
        ],
      },
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        actionsMenu('Actions', [['Manage tags', () => manageTags(sel[0].id, sel[0].node, ctx), sel.length !== 1]]),
        button('Delete', () => confirmDelete('key pairs', sel.map((k) => k.name), async () => {
          for (const k of sel) await ec2('DeleteKeyPair', { KeyName: k.name });
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
        button('Create key pair', () => {
          const name = input({ placeholder: 'my-key' });
          return modal({
            title: 'Create key pair',
            primary: 'Create key pair',
            body: h('div', { class: 'form' }, field('Name', name)),
            onPrimary: async () => {
              const r = await ec2('CreateKeyPair', { KeyName: name.value.trim() });
              ctx.refresh();
              // Shown once, as in the console.
              modal({ dialog: true, title: 'Private key', primary: 'Done', cancel: null, body: h('div', { class: 'form' }, h('p', null, 'Save it now; it is not shown again.'), textarea({ rows: 10, readonly: true }, text(r, 'keyMaterial'))) });
              return true;
            },
          });
        }, 'primary'),
      ],
    });
    page.replaceChildren(t.el);
  }

  async function editLbAttributes(b, ctx) {
    const attrs = Object.fromEntries(kids(await elb('DescribeLoadBalancerAttributes', { LoadBalancerArn: b.arn }), 'Attributes', 'member').map((a) => [own(a, 'Key'), own(a, 'Value')]));
    const idle = input({ type: 'number', min: 1, max: 4000, value: attrs['idle_timeout.timeout_seconds'] || 60 });
    const protect = h('input', { type: 'checkbox', checked: attrs['deletion_protection.enabled'] === 'true' });
    const http2 = h('input', { type: 'checkbox', checked: attrs['routing.http2.enabled'] !== 'false' });
    const appOnly = b.type !== 'network';
    return modal({
      title: `Edit load balancer attributes: ${b.name}`,
      primary: 'Save changes',
      body: h('div', { class: 'form' },
        appOnly ? field('Connection idle timeout (seconds)', idle) : null,
        appOnly ? h('label', { class: 'check' }, http2, ' HTTP/2') : null,
        h('label', { class: 'check' }, protect, ' Deletion protection')),
      onPrimary: async () => {
        const list = [['deletion_protection.enabled', String(protect.checked)], ...(appOnly ? [['idle_timeout.timeout_seconds', idle.value], ['routing.http2.enabled', String(http2.checked)]] : [])];
        await elb('ModifyLoadBalancerAttributes', { LoadBalancerArn: b.arn, ...Object.fromEntries(list.flatMap(([k, v], i) => [[`Attributes.member.${i + 1}.Key`, k], [`Attributes.member.${i + 1}.Value`, v]])) });
        flash('success', `Saved attributes of ${b.name}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function addListener(b, ctx) {
    const groups = (await elbAll('DescribeTargetGroups', {}, 'TargetGroups')).map((g) => ({ name: own(g, 'TargetGroupName'), arn: own(g, 'TargetGroupArn') }));
    const protocol = select(b.type === 'network' ? ['TCP', 'UDP', 'TLS'] : ['HTTP', 'HTTPS'], b.type === 'network' ? 'TCP' : 'HTTP');
    const port = input({ type: 'number', min: 1, max: 65535, value: 80 });
    const target = select(groups.map((g) => g.name), groups[0]?.name);
    return modal({
      title: `Add listener: ${b.name}`,
      primary: 'Add',
      body: h('div', { class: 'form' }, field('Protocol', protocol), field('Port', port), groups.length ? field('Forward to target group', target) : h('p', { class: 'muted' }, 'Create a target group first.')),
      onPrimary: async () => {
        const tg = groups.find((g) => g.name === target.value);
        if (!tg) throw new Error('Choose a target group.');
        await elb('CreateListener', { LoadBalancerArn: b.arn, Protocol: protocol.value, Port: port.value, 'DefaultActions.member.1.Type': 'forward', 'DefaultActions.member.1.TargetGroupArn': tg.arn });
        flash('success', `Added listener ${protocol.value} : ${port.value}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function loadBalancers(page, ctx) {
    ctx.crumbs([['EC2', '#/ec2'], ['Load Balancers']]);
    const items = (await elbAll('DescribeLoadBalancers', {}, 'LoadBalancers')).map((b) => ({ name: own(b, 'LoadBalancerName'), arn: own(b, 'LoadBalancerArn'), dns: own(b, 'DNSName'), type: own(b, 'Type'), scheme: own(b, 'Scheme'), state: text(b, 'Code'), created: own(b, 'CreatedTime'), node: b }));
    const t = table({
      title: 'Load balancers',
      columns: [
        { title: 'Name', cell: (b) => b.name },
        { title: 'Type', cell: (b) => b.type },
        { title: 'Scheme', cell: (b) => b.scheme },
        { title: 'State', cell: (b) => status(b.state === 'active' ? 'success' : b.state === 'provisioning' ? 'progress' : 'error', b.state || '-') },
        { title: 'DNS name', cell: (b) => b.dns },
        { title: 'Created', cell: (b) => time(b.created) },
      ],
      items,
      selection: 'multi',
      empty: 'No load balancers',
      details: {
        title: (b) => `Load balancer: ${b.name}`,
        tabs: [
          { label: 'Details', render: (b) => kv([['Load balancer type', b.type], ['Status', status(b.state === 'active' ? 'success' : 'pending', b.state || '-')], ['Scheme', b.scheme], ['IP address type', own(b.node, 'IpAddressType')], ['VPC', own(b.node, 'VpcId')], ['DNS name', b.dns], ['ARN', b.arn], ['Date created', time(b.created)]]) },
          { label: 'Listeners and rules', render: async (b) => table({
            title: 'Listeners',
            columns: [{ title: 'Protocol : Port', cell: (l) => `${l.protocol} : ${l.port}` }, { title: 'Default action', cell: (l) => l.action }, { title: 'ARN', cell: (l) => l.arn }],
            items: kids(await elb('DescribeListeners', { LoadBalancerArn: b.arn }), 'Listeners', 'member').map((l) => ({ protocol: own(l, 'Protocol'), port: own(l, 'Port'), arn: own(l, 'ListenerArn'), action: [...l.getElementsByTagName('DefaultActions')].flatMap((d) => [...d.getElementsByTagName('Type')].map((t) => t.textContent + (d.getElementsByTagName('TargetGroupArn')[0] ? ` to ${d.getElementsByTagName('TargetGroupArn')[0].textContent.split('/')[1]}` : ''))).join(', ') })),
            selection: 'single',
            filter: false,
            empty: 'No listeners',
            actions: (sel) => [
              button('Delete', () => confirmDelete('listener', [`${sel[0].protocol} : ${sel[0].port}`], async () => { await elb('DeleteListener', { ListenerArn: sel[0].arn }); ctx.refresh(); }), 'normal', { disabled: !sel.length }),
              button('Add listener', () => addListener(b, ctx), 'primary'),
            ],
          }).el },
          { label: 'Network mapping', render: (b) => subTable('Mappings', [{ title: 'Availability Zone', cell: (z) => z.zone }, { title: 'Subnet', cell: (z) => z.subnet }],
            kids(b.node, 'AvailabilityZones', 'member').map((z) => ({ zone: own(z, 'ZoneName'), subnet: own(z, 'SubnetId') })), 'No mappings') },
          { label: 'Security', render: (b) => subTable('Security groups', [{ title: 'Security group ID', cell: (g) => link(g, `#/ec2/security-groups/${g}`) }],
            kids(b.node, 'SecurityGroups', 'member').map((m) => m.textContent), 'No security groups') },
        ],
      },
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        actionsMenu('Actions', [
          ['Edit load balancer attributes', () => editLbAttributes(sel[0], ctx), sel.length !== 1],
          ['Add listener', () => addListener(sel[0], ctx), sel.length !== 1],
        ]),
        button('Delete', () => confirmDelete('load balancers', sel.map((b) => b.name), async () => {
          for (const b of sel) await elb('DeleteLoadBalancer', { LoadBalancerArn: b.arn });
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
        button('Create load balancer', async () => {
          const subnets = (await ec2All('DescribeSubnets', {}, 'subnetSet')).map((s) => ({ id: own(s, 'subnetId'), az: own(s, 'availabilityZone') }));
          const name = input({ placeholder: 'web-alb' });
          const type = select(['application', 'network'], 'application');
          const scheme = select(['internet-facing', 'internal'], 'internet-facing');
          const boxes = subnets.map((s) => h('input', { type: 'checkbox', value: s.id, checked: true }));
          return modal({
            title: 'Create load balancer',
            primary: 'Create load balancer',
            body: h('div', { class: 'form' }, field('Name', name), field('Type', type), field('Scheme', scheme),
              h('fieldset', { class: 'radios' }, h('legend', null, 'Subnets (two or more Availability Zones)'),
                subnets.length ? subnets.map((s, i) => h('label', { class: 'check' }, boxes[i], ` ${s.id} (${s.az})`)) : h('p', { class: 'muted' }, 'No subnets in this emulator run.'))),
            onPrimary: async () => {
              await elb('CreateLoadBalancer', { Name: name.value.trim(), Type: type.value, Scheme: scheme.value, ...Object.fromEntries(boxes.filter((b) => b.checked).map((b, i) => [`Subnets.member.${i + 1}`, b.value])) });
              ctx.refresh();
              return true;
            },
          });
        }, 'primary'),
      ],
    });
    page.replaceChildren(t.el);
    ctx.poll(items.some((b) => b.state === 'provisioning'));
  }

  function editHealthCheck(g, ctx) {
    const v = (tag, d) => own(g.node, tag) || d;
    const protocol = select(['HTTP', 'HTTPS', 'TCP'], v('HealthCheckProtocol', 'HTTP'));
    const path = input({ value: v('HealthCheckPath', '/') });
    const healthy = input({ type: 'number', min: 2, max: 10, value: v('HealthyThresholdCount', 5) });
    const unhealthy = input({ type: 'number', min: 2, max: 10, value: v('UnhealthyThresholdCount', 2) });
    const timeout = input({ type: 'number', min: 2, max: 120, value: v('HealthCheckTimeoutSeconds', 5) });
    const interval = input({ type: 'number', min: 5, max: 300, value: v('HealthCheckIntervalSeconds', 30) });
    const codes = input({ value: text(g.node, 'HttpCode') || '200' });
    return modal({
      title: `Edit health check settings: ${g.name}`,
      primary: 'Save changes',
      body: h('div', { class: 'form' }, field('Health check protocol', protocol), field('Health check path', path), field('Healthy threshold', healthy), field('Unhealthy threshold', unhealthy), field('Timeout (seconds)', timeout), field('Interval (seconds)', interval), field('Success codes', codes, 'For example 200 or 200-299.')),
      onPrimary: async () => {
        await elb('ModifyTargetGroup', {
          TargetGroupArn: g.arn, HealthCheckProtocol: protocol.value, HealthyThresholdCount: healthy.value, UnhealthyThresholdCount: unhealthy.value,
          HealthCheckTimeoutSeconds: timeout.value, HealthCheckIntervalSeconds: interval.value,
          ...(protocol.value === 'TCP' ? {} : { HealthCheckPath: path.value, 'Matcher.HttpCode': codes.value }),
        });
        flash('success', `Saved health check settings of ${g.name}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function registerTargets(g, ctx) {
    const running = g.type === 'instance'
      ? (await ec2All('DescribeInstances', {}, 'reservationSet')).flatMap((r) => kids(r, 'instancesSet')).filter((i) => text(i.getElementsByTagName('instanceState')[0], 'name') === 'running').map((i) => ({ id: own(i, 'instanceId'), name: tagName(i) }))
      : [];
    const boxes = running.map((i) => h('input', { type: 'checkbox', value: i.id }));
    const ids = input({ placeholder: g.type === 'ip' ? '10.0.0.10, 10.0.0.11' : 'i-0123..., i-0456...' });
    const port = input({ type: 'number', value: own(g.node, 'Port') || 80 });
    return modal({
      title: `Register targets: ${g.name}`,
      primary: 'Register pending targets',
      body: h('div', { class: 'form' },
        running.length ? h('fieldset', { class: 'radios' }, h('legend', null, 'Running instances'), running.map((i, n) => h('label', { class: 'check' }, boxes[n], ` ${i.id}${i.name ? ` (${i.name})` : ''}`))) : null,
        field(g.type === 'ip' ? 'IP addresses' : 'Other target IDs', ids, 'Comma separated.'),
        g.type === 'lambda' ? null : field('Port', port)),
      onPrimary: async () => {
        const list = [...boxes.filter((b) => b.checked).map((b) => b.value), ...ids.value.split(',').map((x) => x.trim()).filter(Boolean)];
        if (!list.length) throw new Error('Choose at least one target.');
        await elb('RegisterTargets', { TargetGroupArn: g.arn, ...Object.fromEntries(list.flatMap((id, i) => [[`Targets.member.${i + 1}.Id`, id], ...(g.type === 'lambda' ? [] : [[`Targets.member.${i + 1}.Port`, port.value]])])) });
        flash('success', `Registered ${list.length} target(s) to ${g.name}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function targetGroups(page, ctx) {
    ctx.crumbs([['EC2', '#/ec2'], ['Target Groups']]);
    const items = (await elbAll('DescribeTargetGroups', {}, 'TargetGroups')).map((g) => ({ name: own(g, 'TargetGroupName'), arn: own(g, 'TargetGroupArn'), protocol: own(g, 'Protocol'), port: own(g, 'Port'), type: own(g, 'TargetType'), vpc: own(g, 'VpcId'), node: g }));
    const t = table({
      title: 'Target groups',
      columns: [
        { title: 'Name', cell: (g) => g.name },
        { title: 'Protocol : Port', cell: (g) => `${g.protocol} : ${g.port}` },
        { title: 'Target type', cell: (g) => g.type },
        { title: 'VPC ID', cell: (g) => g.vpc || '-' },
      ],
      items,
      selection: 'multi',
      empty: 'No target groups',
      details: {
        title: (g) => `Target group: ${g.name}`,
        tabs: [
          { label: 'Details', render: (g) => kv([['Target type', g.type], ['Protocol : Port', g.protocol ? `${g.protocol} : ${g.port}` : '-'], ['Protocol version', own(g.node, 'ProtocolVersion')], ['VPC', g.vpc], ['IP address type', own(g.node, 'IpAddressType')], ['Load balancers', kids(g.node, 'LoadBalancerArns', 'member').map((m) => m.textContent.split('/')[2]).join(', ') || 'None associated'], ['ARN', g.arn]]) },
          { label: 'Targets', render: async (g) => table({
            title: 'Registered targets',
            columns: [{ title: 'Target', cell: (t) => t.id }, { title: 'Port', cell: (t) => t.port }, { title: 'Health status', cell: (t) => status(t.state === 'healthy' ? 'success' : t.state === 'unhealthy' ? 'error' : 'pending', t.state || '-') }, { title: 'Health status details', cell: (t) => t.reason || '-' }],
            items: kids(await elb('DescribeTargetHealth', { TargetGroupArn: g.arn }), 'TargetHealthDescriptions', 'member').map((d) => ({ id: text(d, 'Id'), port: text(d, 'Port'), state: text(d, 'State'), reason: text(d, 'Description') })),
            selection: 'multi',
            filter: false,
            empty: 'No registered targets',
            actions: (sel) => [
              button('Deregister', async () => {
                await elb('DeregisterTargets', { TargetGroupArn: g.arn, ...Object.fromEntries(sel.flatMap((t, i) => [[`Targets.member.${i + 1}.Id`, t.id], ...(t.port ? [[`Targets.member.${i + 1}.Port`, t.port]] : [])])) });
                ctx.refresh();
              }, 'normal', { disabled: !sel.length }),
              button('Register targets', () => registerTargets(g, ctx), 'primary'),
            ],
          }).el },
          { label: 'Health checks', render: (g) => pairs(g.node, [['Protocol', 'HealthCheckProtocol'], ['Path', 'HealthCheckPath'], ['Port', 'HealthCheckPort'], ['Healthy threshold', 'HealthyThresholdCount'], ['Unhealthy threshold', 'UnhealthyThresholdCount'], ['Timeout', 'HealthCheckTimeoutSeconds', (x) => x && `${x} seconds`], ['Interval', 'HealthCheckIntervalSeconds', (x) => x && `${x} seconds`]]) },
        ],
      },
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        actionsMenu('Actions', [
          ['Edit health check settings', () => editHealthCheck(sel[0], ctx), sel.length !== 1 || sel[0].type === 'lambda'],
          ['Register targets', () => registerTargets(sel[0], ctx), sel.length !== 1],
        ]),
        button('Delete', () => confirmDelete('target groups', sel.map((g) => g.name), async () => {
          for (const g of sel) await elb('DeleteTargetGroup', { TargetGroupArn: g.arn });
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
        button('Create target group', async () => {
          const vpcs = (await ec2All('DescribeVpcs', {}, 'vpcSet')).map((v) => own(v, 'vpcId'));
          const name = input({ placeholder: 'web-targets' });
          const protocol = select(['HTTP', 'HTTPS', 'TCP'], 'HTTP');
          const port = input({ type: 'number', value: 80 });
          const type = select(['instance', 'ip', 'lambda'], 'instance');
          const vpc = select(vpcs.length ? vpcs : ['(none)'], vpcs[0]);
          return modal({
            title: 'Create target group',
            primary: 'Create target group',
            body: h('div', { class: 'form' }, field('Name', name), field('Target type', type), field('Protocol', protocol), field('Port', port), field('VPC', vpc)),
            onPrimary: async () => {
              const p = { Name: name.value.trim(), TargetType: type.value };
              if (type.value !== 'lambda') Object.assign(p, { Protocol: protocol.value, Port: port.value, VpcId: vpc.value });
              await elb('CreateTargetGroup', p);
              ctx.refresh();
              return true;
            },
          });
        }, 'primary'),
      ],
    });
    page.replaceChildren(t.el);
  }

  // Each page below lists what the CLI can create and offers the same create,
  // tag and delete actions.
  async function snapshots(page, ctx) {
    ctx.crumbs([['EC2', '#/ec2'], ['Snapshots']]);
    const items = (await ec2All('DescribeSnapshots', { 'Owner.1': 'self' }, 'snapshotSet')).map((x) => ({ id: own(x, 'snapshotId'), volume: own(x, 'volumeId'), size: own(x, 'volumeSize'), state: own(x, 'status'), started: own(x, 'startTime'), desc: own(x, 'description'), name: tagName(x), node: x }));
    ctx.poll(items.some((x) => x.state === 'pending'));
    page.replaceChildren(table({
      title: 'Snapshots',
      columns: [
        { title: 'Name', cell: (x) => x.name || '-' },
        { title: 'Snapshot ID', cell: (x) => x.id },
        { title: 'Volume', cell: (x) => x.volume || '-' },
        { title: 'Size', cell: (x) => `${x.size} GiB` },
        { title: 'Status', cell: (x) => status(x.state === 'completed' ? 'success' : x.state === 'error' ? 'error' : 'progress', x.state) },
        { title: 'Started', cell: (x) => time(x.started) },
      ],
      items,
      selection: 'multi',
      empty: 'No snapshots',
      details: { title: (x) => `Snapshot: ${x.id}`, tabs: [{ label: 'Details', render: (x) => pairs(x.node, [['Snapshot ID', 'snapshotId'], ['Volume', 'volumeId'], ['Size (GiB)', 'volumeSize'], ['Status', 'status'], ['Progress', 'progress'], ['Description', 'description'], ['Encrypted', 'encrypted'], ['Started', 'startTime', time]]) }, tagsTab] },
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        actionsMenu('Actions', [
          ['Create volume from snapshot', () => volumeFromSnapshot(sel[0], ctx), sel.length !== 1],
          ['Manage tags', () => manageTags(sel[0].id, sel[0].node, ctx), sel.length !== 1],
        ]),
        button('Delete', () => confirmDelete('snapshots', sel.map((x) => x.id), async () => { for (const x of sel) await ec2('DeleteSnapshot', { SnapshotId: x.id }); ctx.refresh(); }), 'normal', { disabled: !sel.length }),
        button('Create snapshot', async () => {
          const vols = (await ec2All('DescribeVolumes', {}, 'volumeSet')).map((v) => own(v, 'volumeId'));
          const vol = select(vols, vols[0]);
          const desc = input({ placeholder: 'Optional' });
          return modal({
            title: 'Create snapshot', primary: 'Create snapshot',
            body: vols.length ? h('div', { class: 'form' }, field('Volume', vol), field('Description', desc)) : h('p', { class: 'muted' }, 'Create a volume first.'),
            onPrimary: async () => {
              if (!vols.length) throw new Error('There is no volume to snapshot.');
              const r = await ec2('CreateSnapshot', { VolumeId: vol.value, ...(desc.value ? { Description: desc.value } : {}) });
              flash('success', `Started snapshot ${text(r, 'snapshotId')}.`);
              ctx.refresh();
              return true;
            },
          });
        }, 'primary'),
      ],
    }).el);
  }

  async function volumeFromSnapshot(x, ctx) {
    const zones = (await ec2All('DescribeAvailabilityZones', {}, 'availabilityZoneInfo')).map((z) => own(z, 'zoneName'));
    const az = select(zones, zones[0]);
    const size = input({ type: 'number', min: x.size, value: x.size });
    return modal({
      title: `Create volume from ${x.id}`, primary: 'Create volume',
      body: h('div', { class: 'form' }, field('Availability Zone', az), field('Size (GiB)', size, `At least ${x.size}.`)),
      onPrimary: async () => {
        const r = await ec2('CreateVolume', { SnapshotId: x.id, AvailabilityZone: az.value, Size: size.value });
        flash('success', `Created volume ${text(r, 'volumeId')}.`);
        return true;
      },
    });
  }

  async function elasticIps(page, ctx) {
    ctx.crumbs([['EC2', '#/ec2'], ['Elastic IPs']]);
    const items = (await ec2All('DescribeAddresses', {}, 'addressesSet')).map((a) => ({ ip: own(a, 'publicIp'), id: own(a, 'allocationId'), instance: own(a, 'instanceId'), assoc: own(a, 'associationId'), private: own(a, 'privateIpAddress'), name: tagName(a), node: a }));
    page.replaceChildren(table({
      title: 'Elastic IP addresses',
      columns: [
        { title: 'Name', cell: (a) => a.name || '-' },
        { title: 'Allocated IPv4 address', cell: (a) => a.ip },
        { title: 'Allocation ID', cell: (a) => a.id },
        { title: 'Associated instance', cell: (a) => a.instance || '-' },
        { title: 'Private IP', cell: (a) => a.private || '-' },
      ],
      items,
      selection: 'single',
      empty: 'No Elastic IP addresses',
      details: { title: (a) => `Elastic IP: ${a.ip}`, tabs: [{ label: 'Summary', render: (a) => pairs(a.node, [['Public IP', 'publicIp'], ['Allocation ID', 'allocationId'], ['Domain', 'domain'], ['Instance', 'instanceId'], ['Association ID', 'associationId'], ['Private IP', 'privateIpAddress'], ['Network border group', 'networkBorderGroup']]) }, tagsTab] },
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        actionsMenu('Actions', [
          ['Associate Elastic IP address', () => associateIp(sel[0], ctx), !sel.length || !!sel[0].assoc],
          ['Disassociate Elastic IP address', async () => { await ec2('DisassociateAddress', { AssociationId: sel[0].assoc }); flash('success', `Disassociated ${sel[0].ip}.`); ctx.refresh(); }, !sel.length || !sel[0].assoc],
          ['Manage tags', () => manageTags(sel[0].id, sel[0].node, ctx), !sel.length],
          null,
          ['Release Elastic IP address', () => confirmDelete('Elastic IP address', [sel[0].ip], async () => { await ec2('ReleaseAddress', { AllocationId: sel[0].id }); ctx.refresh(); }), !sel.length || !!sel[0].assoc],
        ]),
        button('Allocate Elastic IP address', async () => { const r = await ec2('AllocateAddress', { Domain: 'vpc' }); flash('success', `Allocated ${text(r, 'publicIp')}.`); ctx.refresh(); }, 'primary'),
      ],
    }).el);
  }

  async function associateIp(a, ctx) {
    const insts = (await ec2All('DescribeInstances', {}, 'reservationSet')).flatMap((r) => kids(r, 'instancesSet')).filter((i) => !['terminated', 'shutting-down'].includes(text(i.getElementsByTagName('instanceState')[0], 'name'))).map((i) => own(i, 'instanceId'));
    const inst = select(insts, insts[0]);
    return modal({
      title: `Associate ${a.ip}`, primary: 'Associate',
      body: insts.length ? field('Instance', inst) : h('p', { class: 'muted' }, 'There is no instance to associate with.'),
      onPrimary: async () => {
        if (!insts.length) throw new Error('Launch an instance first.');
        await ec2('AssociateAddress', { AllocationId: a.id, InstanceId: inst.value });
        flash('success', `Associated ${a.ip} with ${inst.value}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function launchTemplates(page, ctx) {
    ctx.crumbs([['EC2', '#/ec2'], ['Launch Templates']]);
    const items = (await ec2All('DescribeLaunchTemplates', {}, 'launchTemplates')).map((t) => ({ id: own(t, 'launchTemplateId'), name: own(t, 'launchTemplateName'), def: own(t, 'defaultVersionNumber'), latest: own(t, 'latestVersionNumber'), created: own(t, 'createTime'), node: t }));
    page.replaceChildren(table({
      title: 'Launch templates',
      columns: [
        { title: 'Launch template ID', cell: (t) => t.id },
        { title: 'Name', cell: (t) => t.name },
        { title: 'Default version', cell: (t) => t.def },
        { title: 'Latest version', cell: (t) => t.latest },
        { title: 'Created', cell: (t) => time(t.created) },
      ],
      items,
      selection: 'multi',
      empty: 'No launch templates',
      details: {
        title: (t) => `Launch template: ${t.name}`,
        tabs: [
          { label: 'Details', render: (t) => pairs(t.node, [['ID', 'launchTemplateId'], ['Name', 'launchTemplateName'], ['Default version', 'defaultVersionNumber'], ['Latest version', 'latestVersionNumber'], ['Created by', 'createdBy'], ['Created', 'createTime', time]]) },
          { label: 'Versions', render: async (t) => {
            const vs = await ec2All('DescribeLaunchTemplateVersions', { LaunchTemplateId: t.id }, 'launchTemplateVersionSet');
            return subTable('Versions', [{ title: 'Version', cell: (v) => v.n }, { title: 'AMI', cell: (v) => v.ami || '-' }, { title: 'Instance type', cell: (v) => v.type || '-' }, { title: 'Key pair', cell: (v) => v.key || '-' }, { title: 'Default', cell: (v) => v.def }],
              vs.map((v) => { const data = [...v.children].find((e) => e.localName === 'launchTemplateData'); return { n: own(v, 'versionNumber'), def: own(v, 'defaultVersion'), ami: data && own(data, 'imageId'), type: data && own(data, 'instanceType'), key: data && own(data, 'keyName') }; }), 'No versions');
          } },
          tagsTab,
        ],
      },
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        button('Delete', () => confirmDelete('launch templates', sel.map((t) => t.name), async () => { for (const t of sel) await ec2('DeleteLaunchTemplate', { LaunchTemplateId: t.id }); ctx.refresh(); }), 'normal', { disabled: !sel.length }),
        button('Create launch template', () => {
          const name = input({ placeholder: 'web-template' });
          const ami = input({ placeholder: 'ami-...' });
          const type = select(['t3.micro', 't3.small', 't3.medium', 'm5.large'], 't3.micro');
          return modal({
            title: 'Create launch template', primary: 'Create launch template',
            body: h('div', { class: 'form' }, field('Launch template name', name), field('AMI ID', ami, 'Optional.'), field('Instance type', type)),
            onPrimary: async () => {
              await ec2('CreateLaunchTemplate', { LaunchTemplateName: name.value.trim(), 'LaunchTemplateData.InstanceType': type.value, ...(ami.value.trim() ? { 'LaunchTemplateData.ImageId': ami.value.trim() } : {}) });
              flash('success', `Created launch template ${name.value.trim()}.`);
              ctx.refresh();
              return true;
            },
          });
        }, 'primary'),
      ],
    }).el);
  }

  // Shared with vpc.js, which lists networking in the same EC2 query API.
  globalThis.consoleEc2 = { ec2, ec2All, kids, own, pairs, tagsTab, tagName, manageTags, subTable };

  globalThis.consoleServices = globalThis.consoleServices || [];
  globalThis.consoleServices.push({
    id: 'ec2',
    name: 'EC2',
    title: 'Amazon EC2',
    desc: 'Virtual servers, images, volumes and load balancers',
    category: 'Compute',
    nav: [
      'Instances', ['Instances', '#/ec2'], ['Launch Templates', '#/ec2/launch-templates'],
      'Images', ['AMIs', '#/ec2/amis'],
      'Elastic Block Store', ['Volumes', '#/ec2/volumes'], ['Snapshots', '#/ec2/snapshots'],
      'Network & Security', ['Security Groups', '#/ec2/security-groups'], ['Elastic IPs', '#/ec2/elastic-ips'], ['Key Pairs', '#/ec2/key-pairs'],
      'Load Balancing', ['Load Balancers', '#/ec2/load-balancers'], ['Target Groups', '#/ec2/target-groups'],
    ],
    render(route, page, ctx) {
      const [p, id] = route.parts;
      if (p === 'security-groups' && id) return securityGroup(page, ctx, id);
      const pages = { amis, volumes, snapshots, 'elastic-ips': elasticIps, 'launch-templates': launchTemplates, 'security-groups': securityGroups, 'key-pairs': keyPairs, 'load-balancers': loadBalancers, 'target-groups': targetGroups };
      return (pages[p] || instances)(page, ctx);
    },
  });
})();
