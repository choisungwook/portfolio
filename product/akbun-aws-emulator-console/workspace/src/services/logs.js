// CloudWatch Logs: log groups, streams and events. awsJson1.1.
(function () {
  const { h, button, link, table, modal, confirmDelete, field, input, select, kv, container, header, flash, time } = globalThis.consoleUi;
  const api = globalThis.consoleBackend;
  const logs = (op, payload) => api.json('logs', `Logs_20140328.${op}`, payload, '1.1');
  const groupHref = (g) => `#/logs/g/${encodeURIComponent(g)}`;

  async function groups(page, ctx) {
    ctx.crumbs([['CloudWatch', '#/logs'], ['Log groups']]);
    const items = [];
    let token;
    do {
      const r = await logs('DescribeLogGroups', token ? { nextToken: token } : {});
      items.push(...(r.logGroups || []));
      token = r.nextToken;
    } while (token);
    const t = table({
      title: 'Log groups',
      description: 'Lambda functions write to /aws/lambda/<function name>.',
      columns: [
        { title: 'Log group', cell: (g) => link(g.logGroupName, groupHref(g.logGroupName)), text: (g) => g.logGroupName },
        { title: 'Retention', cell: (g) => (g.retentionInDays ? `${g.retentionInDays} days` : 'Never expire') },
        { title: 'Created', cell: (g) => time(g.creationTime) },
      ],
      items,
      selection: 'multi',
      empty: 'No log groups',
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        globalThis.consoleUi.actionsMenu('Actions', [['Edit retention setting', () => editRetention(sel[0], ctx), sel.length !== 1]]),
        button('Delete', () => confirmDelete('log groups', sel.map((g) => g.logGroupName), async () => {
          for (const g of sel) await logs('DeleteLogGroup', { logGroupName: g.logGroupName });
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
        button('Create log group', () => create(ctx), 'primary'),
      ],
    });
    page.replaceChildren(t.el);
  }

  const RETENTION = ['Never expire', 1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288, 3653].map(String);

  function editRetention(g, ctx) {
    const days = select(RETENTION, g.retentionInDays ? String(g.retentionInDays) : 'Never expire');
    return modal({
      title: `Edit retention setting: ${g.logGroupName}`,
      primary: 'Save',
      body: field('Expire events after (days)', days),
      onPrimary: async () => {
        if (days.value === 'Never expire') await logs('DeleteRetentionPolicy', { logGroupName: g.logGroupName });
        else await logs('PutRetentionPolicy', { logGroupName: g.logGroupName, retentionInDays: Number(days.value) });
        flash('success', `Saved retention of ${g.logGroupName}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  function create(ctx) {
    const name = input({ placeholder: '/my/app' });
    const retention = select(['Never expire', '1', '3', '7', '14', '30', '90', '365'], 'Never expire');
    return modal({
      title: 'Create log group',
      primary: 'Create',
      body: h('div', { class: 'form' }, field('Log group name', name), field('Retention (days)', retention)),
      onPrimary: async () => {
        const n = name.value.trim();
        await logs('CreateLogGroup', { logGroupName: n });
        if (retention.value !== 'Never expire') await logs('PutRetentionPolicy', { logGroupName: n, retentionInDays: Number(retention.value) });
        flash('success', `Created log group ${n}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function group(page, ctx, name) {
    ctx.crumbs([['CloudWatch', '#/logs'], ['Log groups', '#/logs'], [name]]);
    const streams = await globalThis.consoleBackend.paged((nextToken) => logs('DescribeLogStreams', { logGroupName: name, orderBy: 'LastEventTime', descending: true, ...(nextToken ? { nextToken } : {}) }), (r) => r.logStreams, (r) => r.nextToken);
    const t = table({
      title: 'Log streams',
      columns: [
        { title: 'Log stream', cell: (s) => link(s.logStreamName, `${groupHref(name)}/${encodeURIComponent(s.logStreamName)}`), text: (s) => s.logStreamName },
        { title: 'Last event', cell: (s) => time(s.lastEventTimestamp) },
        { title: 'Created', cell: (s) => time(s.creationTime) },
      ],
      items: streams,
      empty: 'No log streams',
      actions: () => [button('Refresh', () => ctx.refresh())],
    });
    page.replaceChildren(container(header(name, { level: 'h1' }), kv([['Streams', String(streams.length)]])), t.el);
  }

  async function stream(page, ctx, groupName, name) {
    ctx.crumbs([['CloudWatch', '#/logs'], ['Log groups', '#/logs'], [groupName, groupHref(groupName)], [name]]);
    const events = (await logs('GetLogEvents', { logGroupName: groupName, logStreamName: name, startFromHead: true, limit: 1000 })).events || [];
    const t = table({
      title: 'Log events',
      columns: [
        { title: 'Timestamp', cell: (e) => time(e.timestamp) },
        { title: 'Message', cell: (e) => h('code', { class: 'cell-code' }, e.message), text: (e) => e.message },
      ],
      items: events,
      empty: 'No events',
      actions: () => [button('Refresh', () => ctx.refresh())],
    });
    page.replaceChildren(t.el);
  }

  globalThis.consoleServices = globalThis.consoleServices || [];
  globalThis.consoleServices.push({
    id: 'logs',
    name: 'CloudWatch',
    title: 'Amazon CloudWatch',
    desc: 'Logs: log groups, streams and events',
    category: 'Management & Governance',
    nav: ['Logs', ['Log groups', '#/logs']],
    render(route, page, ctx) {
      const [kind, g, s] = route.parts;
      if (kind === 'g' && g && s) return stream(page, ctx, g, s);
      if (kind === 'g' && g) return group(page, ctx, g);
      return groups(page, ctx);
    },
  });
})();
