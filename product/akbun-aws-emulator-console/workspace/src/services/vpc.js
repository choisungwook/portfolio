// VPC: VPCs, subnets, route tables, internet gateways, NAT gateways. EC2 query API,
// helpers from ec2.js.
(function () {
  const { h, button, table, modal, confirmDelete, field, input, select, status, flash, actionsMenu } = globalThis.consoleUi;
  const { ec2, ec2All, kids, own, pairs, tagsTab, tagName, manageTags, subTable } = globalThis.consoleEc2;
  const { text } = globalThis.consoleBackend.xml;
  const TRANSIT = ['pending', 'deleting', 'attaching', 'detaching'];
  const state = (s) => status(['available', 'attached', 'active'].includes(s) ? 'success' : TRANSIT.includes(s) ? 'progress' : ['failed', 'deleted'].includes(s) ? 'error' : 'pending', s || '-');
  const nameTag = (name) => (name ? { 'TagSpecification.1.Tag.1.Key': 'Name', 'TagSpecification.1.Tag.1.Value': name } : {});
  const ids = async (action, setTag, idTag) => (await ec2All(action, {}, setTag)).map((x) => own(x, idTag));

  // One list page: columns, create modal, the delete call, optional extra actions.
  function listPage({ page, ctx, crumb, title, items, columns, details, del, create, extra = () => [] }) {
    ctx.crumbs([['VPC', '#/vpc'], [crumb]]);
    ctx.poll(items.some((x) => TRANSIT.includes(x.state)));
    page.replaceChildren(table({
      title, columns, items, selection: 'multi', empty: `No ${title.toLowerCase()}`,
      details: { title: (x) => `${crumb}: ${x.id}`, tabs: [...details, tagsTab] },
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        actionsMenu('Actions', [...extra(sel), ['Manage tags', () => manageTags(sel[0].id, sel[0].node, ctx), sel.length !== 1]]),
        button('Delete', () => confirmDelete(title.toLowerCase(), sel.map((x) => x.id), async () => { for (const x of sel) await del(x); ctx.refresh(); }), 'normal', { disabled: !sel.length }),
        button(`Create ${crumb.replace(/^[A-Z][a-z]/, (s) => s.toLowerCase())}`, create, 'primary'),
      ],
    }).el);
  }

  async function vpcs(page, ctx) {
    const items = (await ec2All('DescribeVpcs', {}, 'vpcSet')).map((v) => ({ id: own(v, 'vpcId'), name: tagName(v), cidr: own(v, 'cidrBlock'), state: own(v, 'state'), isDefault: own(v, 'isDefault'), node: v }));
    listPage({
      page, ctx, crumb: 'VPC', title: 'Your VPCs', items,
      columns: [{ title: 'Name', cell: (v) => v.name || '-' }, { title: 'VPC ID', cell: (v) => v.id }, { title: 'State', cell: (v) => state(v.state) }, { title: 'IPv4 CIDR', cell: (v) => v.cidr }, { title: 'Default VPC', cell: (v) => (v.isDefault === 'true' ? 'Yes' : 'No') }],
      details: [{ label: 'Details', render: (v) => pairs(v.node, [['VPC ID', 'vpcId'], ['State', 'state'], ['IPv4 CIDR', 'cidrBlock'], ['DHCP option set', 'dhcpOptionsId'], ['Tenancy', 'instanceTenancy'], ['Default VPC', 'isDefault'], ['Owner', 'ownerId']]) }],
      del: (v) => ec2('DeleteVpc', { VpcId: v.id }),
      create: () => {
        const name = input({ placeholder: 'my-vpc' });
        const cidr = input({ value: '10.1.0.0/16' });
        return modal({
          title: 'Create VPC', primary: 'Create VPC',
          body: h('div', { class: 'form' }, field('Name tag', name, 'Optional.'), field('IPv4 CIDR', cidr, 'A /16 to /28 block.')),
          onPrimary: async () => {
            const r = await ec2('CreateVpc', { CidrBlock: cidr.value.trim(), ...(name.value.trim() ? { 'TagSpecification.1.ResourceType': 'vpc', ...nameTag(name.value.trim()) } : {}) });
            flash('success', `Created VPC ${text(r, 'vpcId')}.`);
            ctx.refresh();
            return true;
          },
        });
      },
    });
  }

  async function subnets(page, ctx) {
    const items = (await ec2All('DescribeSubnets', {}, 'subnetSet')).map((s) => ({ id: own(s, 'subnetId'), name: tagName(s), vpc: own(s, 'vpcId'), cidr: own(s, 'cidrBlock'), az: own(s, 'availabilityZone'), state: own(s, 'state'), free: own(s, 'availableIpAddressCount'), node: s }));
    listPage({
      page, ctx, crumb: 'Subnet', title: 'Subnets', items,
      columns: [{ title: 'Name', cell: (s) => s.name || '-' }, { title: 'Subnet ID', cell: (s) => s.id }, { title: 'State', cell: (s) => state(s.state) }, { title: 'VPC', cell: (s) => s.vpc }, { title: 'IPv4 CIDR', cell: (s) => s.cidr }, { title: 'Availability Zone', cell: (s) => s.az }, { title: 'Available IPv4 addresses', cell: (s) => s.free || '-' }],
      details: [{ label: 'Details', render: (s) => pairs(s.node, [['Subnet ID', 'subnetId'], ['VPC', 'vpcId'], ['IPv4 CIDR', 'cidrBlock'], ['Availability Zone', 'availabilityZone'], ['Available IPv4 addresses', 'availableIpAddressCount'], ['Auto-assign public IPv4', 'mapPublicIpOnLaunch'], ['Default subnet', 'defaultForAz']]) }],
      del: (s) => ec2('DeleteSubnet', { SubnetId: s.id }),
      create: async () => {
        const vpcIds = await ids('DescribeVpcs', 'vpcSet', 'vpcId');
        const zones = await ids('DescribeAvailabilityZones', 'availabilityZoneInfo', 'zoneName');
        const vpc = select(vpcIds, vpcIds[0]);
        const az = select(zones, zones[0]);
        const cidr = input({ value: '10.1.1.0/24' });
        const name = input({ placeholder: 'my-subnet' });
        return modal({
          title: 'Create subnet', primary: 'Create subnet',
          body: h('div', { class: 'form' }, field('VPC ID', vpc), field('Subnet name', name, 'Optional.'), field('Availability Zone', az), field('IPv4 subnet CIDR block', cidr, 'Inside the VPC CIDR.')),
          onPrimary: async () => {
            const r = await ec2('CreateSubnet', { VpcId: vpc.value, AvailabilityZone: az.value, CidrBlock: cidr.value.trim(), ...(name.value.trim() ? { 'TagSpecification.1.ResourceType': 'subnet', ...nameTag(name.value.trim()) } : {}) });
            flash('success', `Created subnet ${text(r, 'subnetId')}.`);
            ctx.refresh();
            return true;
          },
        });
      },
    });
  }

  async function routeTables(page, ctx) {
    const items = (await ec2All('DescribeRouteTables', {}, 'routeTableSet')).map((t) => ({ id: own(t, 'routeTableId'), name: tagName(t), vpc: own(t, 'vpcId'), main: kids(t, 'associationSet').some((a) => own(a, 'main') === 'true'), node: t }));
    const routes = (t) => kids(t.node, 'routeSet').map((r) => ({ dest: own(r, 'destinationCidrBlock'), target: own(r, 'gatewayId') || own(r, 'natGatewayId') || own(r, 'instanceId') || own(r, 'networkInterfaceId') || '-', state: own(r, 'state') }));
    listPage({
      page, ctx, crumb: 'Route table', title: 'Route tables', items,
      columns: [{ title: 'Name', cell: (t) => t.name || '-' }, { title: 'Route table ID', cell: (t) => t.id }, { title: 'VPC', cell: (t) => t.vpc }, { title: 'Main', cell: (t) => (t.main ? 'Yes' : 'No') }],
      details: [
        { label: 'Routes', render: (t) => subTable('Routes', [{ title: 'Destination', cell: (r) => r.dest }, { title: 'Target', cell: (r) => r.target }, { title: 'Status', cell: (r) => state(r.state) }], routes(t), 'No routes') },
        { label: 'Subnet associations', render: (t) => subTable('Subnet associations', [{ title: 'Subnet', cell: (a) => own(a, 'subnetId') || (own(a, 'main') === 'true' ? 'Main (implicit)' : '-') }, { title: 'Association ID', cell: (a) => own(a, 'routeTableAssociationId') }], kids(t.node, 'associationSet'), 'No associations') },
      ],
      extra: (sel) => [
        ['Add route', () => addRoute(sel[0], ctx), sel.length !== 1],
        ['Associate subnet', () => associateSubnet(sel[0], ctx), sel.length !== 1],
      ],
      del: (t) => ec2('DeleteRouteTable', { RouteTableId: t.id }),
      create: async () => {
        const vpcIds = await ids('DescribeVpcs', 'vpcSet', 'vpcId');
        const vpc = select(vpcIds, vpcIds[0]);
        return modal({
          title: 'Create route table', primary: 'Create route table',
          body: field('VPC', vpc),
          onPrimary: async () => {
            const r = await ec2('CreateRouteTable', { VpcId: vpc.value });
            flash('success', `Created route table ${text(r, 'routeTableId')}.`);
            ctx.refresh();
            return true;
          },
        });
      },
    });
  }

  async function addRoute(t, ctx) {
    const gws = [...(await ids('DescribeInternetGateways', 'internetGatewaySet', 'internetGatewayId')), ...(await ids('DescribeNatGateways', 'natGatewaySet', 'natGatewayId'))];
    const dest = input({ value: '0.0.0.0/0' });
    const target = select(gws, gws[0]);
    return modal({
      title: `Add route: ${t.id}`, primary: 'Save changes',
      body: gws.length ? h('div', { class: 'form' }, field('Destination', dest), field('Target', target, 'An internet gateway or a NAT gateway.')) : h('p', { class: 'muted' }, 'Create an internet gateway or a NAT gateway first.'),
      onPrimary: async () => {
        if (!gws.length) throw new Error('There is no gateway to route to.');
        await ec2('CreateRoute', { RouteTableId: t.id, DestinationCidrBlock: dest.value.trim(), [target.value.startsWith('nat-') ? 'NatGatewayId' : 'GatewayId']: target.value });
        flash('success', `Added route ${dest.value.trim()} to ${t.id}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function associateSubnet(t, ctx) {
    const subs = (await ec2All('DescribeSubnets', {}, 'subnetSet')).filter((s) => own(s, 'vpcId') === t.vpc).map((s) => own(s, 'subnetId'));
    const sub = select(subs, subs[0]);
    return modal({
      title: `Associate subnet: ${t.id}`, primary: 'Save associations',
      body: subs.length ? field('Subnet', sub) : h('p', { class: 'muted' }, `No subnet in ${t.vpc}.`),
      onPrimary: async () => {
        if (!subs.length) throw new Error('Create a subnet in this VPC first.');
        await ec2('AssociateRouteTable', { RouteTableId: t.id, SubnetId: sub.value });
        flash('success', `Associated ${sub.value} with ${t.id}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function internetGateways(page, ctx) {
    const items = (await ec2All('DescribeInternetGateways', {}, 'internetGatewaySet')).map((g) => {
      const att = kids(g, 'attachmentSet')[0];
      return { id: own(g, 'internetGatewayId'), name: tagName(g), vpc: att ? own(att, 'vpcId') : '', state: att ? own(att, 'state') : 'detached', node: g };
    });
    listPage({
      page, ctx, crumb: 'Internet gateway', title: 'Internet gateways', items,
      columns: [{ title: 'Name', cell: (g) => g.name || '-' }, { title: 'Internet gateway ID', cell: (g) => g.id }, { title: 'State', cell: (g) => state(g.state) }, { title: 'VPC', cell: (g) => g.vpc || '-' }],
      details: [{ label: 'Details', render: (g) => pairs(g.node, [['Internet gateway ID', 'internetGatewayId'], ['Owner', 'ownerId']]) }],
      extra: (sel) => [
        ['Attach to VPC', async () => {
          const vpcIds = await ids('DescribeVpcs', 'vpcSet', 'vpcId');
          const vpc = select(vpcIds, vpcIds[0]);
          return modal({ title: `Attach ${sel[0].id} to a VPC`, primary: 'Attach internet gateway', body: field('VPC', vpc), onPrimary: async () => { await ec2('AttachInternetGateway', { InternetGatewayId: sel[0].id, VpcId: vpc.value }); ctx.refresh(); return true; } });
        }, sel.length !== 1 || !!sel[0].vpc],
        ['Detach from VPC', async () => { await ec2('DetachInternetGateway', { InternetGatewayId: sel[0].id, VpcId: sel[0].vpc }); ctx.refresh(); }, sel.length !== 1 || !sel[0].vpc],
      ],
      // AWS refuses to delete an attached gateway; detach it first, as the console asks.
      del: async (g) => { if (g.vpc) await ec2('DetachInternetGateway', { InternetGatewayId: g.id, VpcId: g.vpc }); await ec2('DeleteInternetGateway', { InternetGatewayId: g.id }); },
      create: async () => { const r = await ec2('CreateInternetGateway'); flash('success', `Created internet gateway ${text(r, 'internetGatewayId')}.`); ctx.refresh(); },
    });
  }

  async function natGateways(page, ctx) {
    const items = (await ec2All('DescribeNatGateways', {}, 'natGatewaySet')).map((n) => ({ id: own(n, 'natGatewayId'), name: tagName(n), subnet: own(n, 'subnetId'), vpc: own(n, 'vpcId'), state: own(n, 'state'), node: n }));
    listPage({
      page, ctx, crumb: 'NAT gateway', title: 'NAT gateways', items,
      columns: [{ title: 'Name', cell: (n) => n.name || '-' }, { title: 'NAT gateway ID', cell: (n) => n.id }, { title: 'State', cell: (n) => state(n.state) }, { title: 'Subnet', cell: (n) => n.subnet }, { title: 'VPC', cell: (n) => n.vpc }],
      details: [{ label: 'Details', render: (n) => pairs(n.node, [['NAT gateway ID', 'natGatewayId'], ['State', 'state'], ['Connectivity', 'connectivityType'], ['Subnet', 'subnetId'], ['VPC', 'vpcId'], ['Created', 'createTime']]) }],
      del: (n) => ec2('DeleteNatGateway', { NatGatewayId: n.id }),
      create: async () => {
        const subs = await ids('DescribeSubnets', 'subnetSet', 'subnetId');
        const eips = (await ec2All('DescribeAddresses', {}, 'addressesSet')).filter((a) => !own(a, 'associationId')).map((a) => own(a, 'allocationId'));
        const sub = select(subs, subs[0]);
        const eip = select(['Allocate a new Elastic IP', ...eips], 'Allocate a new Elastic IP');
        return modal({
          title: 'Create NAT gateway', primary: 'Create NAT gateway',
          body: h('div', { class: 'form' }, field('Subnet', sub), field('Elastic IP allocation ID', eip)),
          onPrimary: async () => {
            const alloc = eip.value.startsWith('eipalloc-') ? eip.value : text(await ec2('AllocateAddress', { Domain: 'vpc' }), 'allocationId');
            const r = await ec2('CreateNatGateway', { SubnetId: sub.value, AllocationId: alloc });
            flash('success', `Created NAT gateway ${text(r, 'natGatewayId')}.`);
            ctx.refresh();
            return true;
          },
        });
      },
    });
  }

  globalThis.consoleServices = globalThis.consoleServices || [];
  globalThis.consoleServices.push({
    id: 'vpc',
    name: 'VPC',
    title: 'Amazon VPC',
    desc: 'Isolated networks, subnets, route tables and gateways',
    category: 'Networking & Content Delivery',
    nav: ['Virtual private cloud', ['Your VPCs', '#/vpc'], ['Subnets', '#/vpc/subnets'], ['Route tables', '#/vpc/route-tables'], ['Internet gateways', '#/vpc/internet-gateways'], ['NAT gateways', '#/vpc/nat-gateways']],
    render(route, page, ctx) {
      const pages = { subnets, 'route-tables': routeTables, 'internet-gateways': internetGateways, 'nat-gateways': natGateways };
      return (pages[route.parts[0]] || vpcs)(page, ctx);
    },
  });
})();
