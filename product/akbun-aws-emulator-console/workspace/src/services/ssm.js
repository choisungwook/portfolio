// Systems Manager Parameter Store: parameters. awsJson1.1.
(function () {
  const { h, button, link, table, modal, confirmDelete, field, input, textarea, select, kv, container, header, flash, time } = globalThis.consoleUi;
  const api = globalThis.consoleBackend;
  const ssm = (op, payload) => api.json('ssm', `AmazonSSM.${op}`, payload, '1.1');

  async function parameters(page, ctx) {
    ctx.crumbs([['Systems Manager', '#/ssm'], ['Parameter Store']]);
    const items = [];
    let token;
    do {
      const r = await ssm('DescribeParameters', token ? { NextToken: token } : {});
      items.push(...(r.Parameters || []));
      token = r.NextToken;
    } while (token);
    const t = table({
      title: 'My parameters',
      columns: [
        { title: 'Name', cell: (p) => link(p.Name, `#/ssm/p/${encodeURIComponent(p.Name)}`), text: (p) => p.Name },
        { title: 'Type', cell: (p) => p.Type },
        { title: 'Version', cell: (p) => String(p.Version ?? '-') },
        { title: 'Last modified', cell: (p) => time(p.LastModifiedDate) },
      ],
      items,
      selection: 'multi',
      empty: 'No parameters',
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        button('Delete', () => confirmDelete('parameters', sel.map((p) => p.Name), async () => {
          for (const p of sel) await ssm('DeleteParameter', { Name: p.Name });
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
        button('Create parameter', () => edit(ctx), 'primary'),
      ],
    });
    page.replaceChildren(t.el);
  }

  // Create, or a new version of an existing one.
  function edit(ctx, current) {
    const name = input({ placeholder: '/app/db/url', value: current?.Name || '', disabled: !!current });
    const type = select(['String', 'StringList', 'SecureString'], current?.Type || 'String');
    const value = textarea({ rows: 4, 'aria-label': 'Value' }, current?.Value || '');
    return modal({
      title: current ? `Edit ${current.Name}` : 'Create parameter',
      primary: current ? 'Save changes' : 'Create parameter',
      body: h('div', { class: 'form' }, field('Name', name, 'Use / to build a hierarchy.'), field('Type', type), field('Value', value)),
      onPrimary: async () => {
        const r = await ssm('PutParameter', { Name: name.value.trim(), Type: type.value, Value: value.value, Overwrite: !!current });
        flash('success', current ? `Saved ${name.value.trim()} as version ${r.Version}.` : `Created parameter ${name.value.trim()}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function parameter(page, ctx, name) {
    ctx.crumbs([['Systems Manager', '#/ssm'], ['Parameter Store', '#/ssm'], [name]]);
    const p = (await ssm('GetParameter', { Name: name, WithDecryption: true })).Parameter;
    page.replaceChildren(container(
      header(name, { level: 'h1', actions: [button('Edit', () => edit(ctx, p), 'primary')] }),
      kv([['Type', p.Type], ['Version', String(p.Version)], ['Last modified', time(p.LastModifiedDate)], ['ARN', p.ARN], ['Value', h('code', { class: 'cell-code' }, p.Value)]])));
  }

  globalThis.consoleServices = globalThis.consoleServices || [];
  globalThis.consoleServices.push({
    id: 'ssm',
    name: 'Systems Manager',
    title: 'AWS Systems Manager',
    desc: 'Parameter Store: configuration values and secure strings',
    category: 'Management & Governance',
    nav: ['Application Tools', ['Parameter Store', '#/ssm']],
    render(route, page, ctx) {
      if (route.parts[0] === 'p' && route.parts[1]) return parameter(page, ctx, route.parts[1]);
      return parameters(page, ctx);
    },
  });
})();
