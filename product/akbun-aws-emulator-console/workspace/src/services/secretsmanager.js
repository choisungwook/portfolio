// Secrets Manager: secrets, value, delete. awsJson1.1.
(function () {
  const { h, button, link, table, modal, confirmDelete, field, input, textarea, kv, container, header, flash, time } = globalThis.consoleUi;
  const api = globalThis.consoleBackend;
  const sm = (op, payload) => api.json('secretsmanager', `secretsmanager.${op}`, payload, '1.1');

  async function secrets(page, ctx) {
    ctx.crumbs([['Secrets Manager', '#/secretsmanager'], ['Secrets']]);
    const items = [];
    let token;
    do {
      const r = await sm('ListSecrets', token ? { NextToken: token } : {});
      items.push(...(r.SecretList || []));
      token = r.NextToken;
    } while (token);
    const t = table({
      title: 'Secrets',
      columns: [
        { title: 'Name', cell: (s) => link(s.Name, `#/secretsmanager/s/${encodeURIComponent(s.Name)}`), text: (s) => s.Name },
        { title: 'Description', cell: (s) => s.Description || '-' },
        { title: 'Last changed', cell: (s) => time(s.LastChangedDate) },
      ],
      items,
      selection: 'multi',
      empty: 'No secrets',
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        button('Delete', () => confirmDelete('secrets', sel.map((s) => s.Name), async () => {
          // The emulator forgets everything on stop, so a recovery window buys nothing.
          for (const s of sel) await sm('DeleteSecret', { SecretId: s.Name, ForceDeleteWithoutRecovery: true });
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
        button('Store a new secret', () => create(ctx), 'primary'),
      ],
    });
    page.replaceChildren(t.el);
  }

  function create(ctx) {
    const name = input({ placeholder: 'prod/app/db' });
    const desc = input({ placeholder: 'Optional' });
    const value = textarea({ rows: 5, 'aria-label': 'Secret value' }, '{"username": "app", "password": "change-me"}');
    return modal({
      title: 'Store a new secret',
      primary: 'Store',
      body: h('div', { class: 'form' }, field('Secret name', name), field('Description', desc), field('Secret value', value, 'Plain text or JSON key/value pairs.')),
      onPrimary: async () => {
        await sm('CreateSecret', { Name: name.value.trim(), Description: desc.value || undefined, SecretString: value.value });
        flash('success', `Stored secret ${name.value.trim()}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  function editDescription(name, current, ctx) {
    const desc = input({ value: current || '' });
    return modal({
      title: `Edit description: ${name}`,
      primary: 'Save',
      body: field('Description', desc),
      onPrimary: async () => {
        await sm('UpdateSecret', { SecretId: name, Description: desc.value });
        flash('success', `Saved description of ${name}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function secret(page, ctx, name) {
    ctx.crumbs([['Secrets Manager', '#/secretsmanager'], ['Secrets', '#/secretsmanager'], [name]]);
    const d = await sm('DescribeSecret', { SecretId: name });
    const slot = h('div', null, h('p', { class: 'muted' }, 'The value is hidden until you retrieve it.'));
    const value = container(
      header('Secret value', { actions: [
        button('Retrieve secret value', async () => {
          const v = await sm('GetSecretValue', { SecretId: name });
          const ta = textarea({ rows: 6, 'aria-label': 'Secret value' }, v.SecretString ?? '(binary secret)');
          slot.replaceChildren(ta, h('div', { class: 'header-actions' }, button('Save', async () => {
            try { await sm('PutSecretValue', { SecretId: name, SecretString: ta.value }); flash('success', 'Saved a new version of the secret.'); } catch (e) { flash('error', e.message); }
          }, 'primary')));
        }),
      ] }),
      slot);
    page.replaceChildren(
      container(header(name, { level: 'h1', actions: [button('Edit description', () => editDescription(name, d.Description, ctx))] }), kv([['ARN', d.ARN], ['Description', d.Description], ['Created', time(d.CreatedDate)], ['Last changed', time(d.LastChangedDate)]])),
      value);
  }

  globalThis.consoleServices = globalThis.consoleServices || [];
  globalThis.consoleServices.push({
    id: 'secretsmanager',
    name: 'Secrets Manager',
    title: 'AWS Secrets Manager',
    desc: 'Store and retrieve secrets',
    category: 'Security, Identity, & Compliance',
    nav: [['Secrets', '#/secretsmanager']],
    render(route, page, ctx) {
      if (route.parts[0] === 's' && route.parts[1]) return secret(page, ctx, route.parts[1]);
      return secrets(page, ctx);
    },
  });
})();
