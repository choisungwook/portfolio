// SNS: topics, subscriptions, publish. awsQuery.
(function () {
  const { h, button, link, table, modal, confirmDelete, field, input, textarea, select, kv, container, header, flash } = globalThis.consoleUi;
  const api = globalThis.consoleBackend;
  const { text, all } = api.xml;
  const sns = (action, params) => api.query('sns', '2010-03-31', action, params);
  const nameOf = (arn) => arn.split(':').pop();
  // SNS lists come 100 per page with NextToken.
  const list = (action, params, tag) => api.paged((NextToken) => sns(action, { ...params, NextToken }), (doc) => all(doc, tag), (doc) => text(doc, 'NextToken'));

  async function topics(page, ctx) {
    ctx.crumbs([['Amazon SNS', '#/sns'], ['Topics']]);
    const items = (await list('ListTopics', {}, 'TopicArn')).map((e) => ({ arn: e.textContent }));
    const t = table({
      title: 'Topics',
      columns: [
        { title: 'Name', cell: (x) => link(nameOf(x.arn), `#/sns/t/${encodeURIComponent(x.arn)}`), text: (x) => nameOf(x.arn) },
        { title: 'Type', cell: (x) => (x.arn.endsWith('.fifo') ? 'FIFO' : 'Standard') },
        { title: 'ARN', cell: (x) => x.arn },
      ],
      items,
      selection: 'multi',
      empty: 'No topics',
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        button('Delete', () => confirmDelete('topics', sel.map((x) => nameOf(x.arn)), async () => {
          for (const x of sel) await sns('DeleteTopic', { TopicArn: x.arn });
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
        button('Create topic', () => createTopic(ctx), 'primary'),
      ],
    });
    page.replaceChildren(t.el);
  }

  function createTopic(ctx) {
    const name = input({ placeholder: 'my-topic' });
    const fifo = h('input', { type: 'checkbox' });
    return modal({
      title: 'Create topic',
      primary: 'Create topic',
      body: h('div', { class: 'form' }, field('Name', name), h('label', { class: 'check' }, fifo, ' FIFO topic (the name gets a .fifo suffix)')),
      onPrimary: async () => {
        let n = name.value.trim();
        const params = { Name: n };
        if (fifo.checked) {
          if (!n.endsWith('.fifo')) params.Name = n += '.fifo';
          // awsQuery maps are entry.N.key/value, not the member lists flatten() writes.
          Object.assign(params, { 'Attributes.entry.1.key': 'FifoTopic', 'Attributes.entry.1.value': 'true' });
        }
        await sns('CreateTopic', params);
        flash('success', `Created topic ${n}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function topic(page, ctx, arn) {
    const name = nameOf(arn);
    ctx.crumbs([['Amazon SNS', '#/sns'], ['Topics', '#/sns'], [name]]);
    const attrs = Object.fromEntries(all(await sns('GetTopicAttributes', { TopicArn: arn }), 'entry').map((e) => [text(e, 'key'), text(e, 'value')]));
    const subs = (await list('ListSubscriptionsByTopic', { TopicArn: arn }, 'member')).map((m) => ({ arn: text(m, 'SubscriptionArn'), protocol: text(m, 'Protocol'), endpoint: text(m, 'Endpoint') }));

    const message = textarea({ rows: 4, 'aria-label': 'Message' }, 'Hello from the console');
    const subject = input({ placeholder: 'Optional' });
    const group = input({ value: 'default' });
    const fifo = arn.endsWith('.fifo');
    const publish = container(
      header('Publish message', { actions: [button('Publish message', async () => {
        try {
          const r = await sns('Publish', { TopicArn: arn, Message: message.value, Subject: subject.value || undefined, ...(fifo ? { MessageGroupId: group.value || 'default', MessageDeduplicationId: String(Date.now()) } : {}) });
          flash('success', `Published message ${text(r, 'MessageId')}.`);
        } catch (e) { flash('error', e.message); }
      }, 'primary')] }),
      field('Subject', subject),
      field('Message body', message),
      fifo ? field('Message group ID', group) : null);

    const t = table({
      title: 'Subscriptions',
      columns: [
        { title: 'Protocol', cell: (s) => s.protocol },
        { title: 'Endpoint', cell: (s) => s.endpoint },
        { title: 'ARN', cell: (s) => s.arn },
      ],
      items: subs,
      selection: 'single',
      filter: false,
      empty: 'No subscriptions',
      actions: (sel) => [
        button('Delete', () => confirmDelete('subscription', [sel[0].endpoint], async () => { await sns('Unsubscribe', { SubscriptionArn: sel[0].arn }); ctx.refresh(); }), 'normal', { disabled: !sel.length }),
        button('Create subscription', () => subscribe(ctx, arn), 'primary'),
      ],
    });

    page.replaceChildren(
      container(header(name, { level: 'h1', actions: [button('Edit', () => editTopic(arn, attrs, ctx))] }), kv([['ARN', arn], ['Type', fifo ? 'FIFO' : 'Standard'], ['Subscriptions', attrs.SubscriptionsConfirmed], ['Display name', attrs.DisplayName]])),
      publish,
      t.el);
  }

  function subscribe(ctx, arn) {
    const protocol = select(['sqs', 'lambda', 'http', 'https', 'email'], 'sqs');
    const endpoint = input({ placeholder: `arn:aws:sqs:${arn.split(':')[3]}:000000000000:my-queue` });
    return modal({
      title: 'Create subscription',
      primary: 'Create subscription',
      body: h('div', { class: 'form' }, field('Protocol', protocol), field('Endpoint', endpoint, 'A queue or function ARN, or a URL or address.')),
      onPrimary: async () => {
        await sns('Subscribe', { TopicArn: arn, Protocol: protocol.value, Endpoint: endpoint.value.trim(), ReturnSubscriptionArn: true });
        ctx.refresh();
        return true;
      },
    });
  }

  function editTopic(arn, attrs, ctx) {
    const display = input({ value: attrs.DisplayName || '', maxlength: 100 });
    return modal({
      title: `Edit topic: ${nameOf(arn)}`,
      primary: 'Save changes',
      body: field('Display name', display, 'Used as the sender name for SMS and email subscriptions.'),
      onPrimary: async () => {
        await sns('SetTopicAttributes', { TopicArn: arn, AttributeName: 'DisplayName', AttributeValue: display.value });
        flash('success', `Saved topic ${nameOf(arn)}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function editSubscription(s, ctx) {
    const attrs = Object.fromEntries(all(await sns('GetSubscriptionAttributes', { SubscriptionArn: s.arn }), 'entry').map((e) => [text(e, 'key'), text(e, 'value')]));
    const policy = textarea({ rows: 8, 'aria-label': 'Filter policy' }, attrs.FilterPolicy ? JSON.stringify(JSON.parse(attrs.FilterPolicy), null, 2) : '');
    const raw = h('input', { type: 'checkbox', checked: attrs.RawMessageDelivery === 'true' });
    const rawOk = ['sqs', 'http', 'https', 'firehose'].includes(s.protocol);
    return modal({
      title: `Edit subscription: ${s.endpoint}`,
      primary: 'Save changes',
      body: h('div', { class: 'form' },
        rawOk ? h('label', { class: 'check' }, raw, ' Enable raw message delivery') : null,
        field('Subscription filter policy', policy, 'JSON. Leave empty to deliver every message.')),
      onPrimary: async () => {
        const text0 = policy.value.trim();
        if (text0) JSON.parse(text0);
        if (text0 !== (attrs.FilterPolicy ? JSON.stringify(JSON.parse(attrs.FilterPolicy), null, 2) : '')) await sns('SetSubscriptionAttributes', { SubscriptionArn: s.arn, AttributeName: 'FilterPolicy', AttributeValue: text0 });
        if (rawOk && String(raw.checked) !== (attrs.RawMessageDelivery || 'false')) await sns('SetSubscriptionAttributes', { SubscriptionArn: s.arn, AttributeName: 'RawMessageDelivery', AttributeValue: String(raw.checked) });
        flash('success', 'Saved subscription.');
        ctx.refresh();
        return true;
      },
    });
  }

  async function subscriptions(page, ctx) {
    ctx.crumbs([['Amazon SNS', '#/sns'], ['Subscriptions']]);
    const items = (await list('ListSubscriptions', {}, 'member')).map((m) => ({ arn: text(m, 'SubscriptionArn'), topic: text(m, 'TopicArn'), protocol: text(m, 'Protocol'), endpoint: text(m, 'Endpoint') }));
    const t = table({
      title: 'Subscriptions',
      columns: [
        { title: 'Topic', cell: (s) => link(nameOf(s.topic), `#/sns/t/${encodeURIComponent(s.topic)}`), text: (s) => nameOf(s.topic) },
        { title: 'Protocol', cell: (s) => s.protocol },
        { title: 'Endpoint', cell: (s) => s.endpoint },
        { title: 'ARN', cell: (s) => s.arn },
      ],
      items,
      selection: 'multi',
      empty: 'No subscriptions',
      details: {
        title: (x) => `Subscription: ${x.arn.split(':').pop()}`,
        tabs: [
          { label: 'Details', render: async (x) => {
            const attrs = Object.fromEntries(all(await sns('GetSubscriptionAttributes', { SubscriptionArn: x.arn }), 'entry').map((e) => [text(e, 'key'), text(e, 'value')]));
            return kv([['ARN', x.arn], ['Topic', x.topic], ['Protocol', x.protocol], ['Endpoint', x.endpoint], ['Status', attrs.PendingConfirmation === 'true' ? 'Pending confirmation' : 'Confirmed'], ['Raw message delivery', attrs.RawMessageDelivery || 'false']]);
          } },
          { label: 'Subscription filter policy', render: async (x) => {
            const attrs = Object.fromEntries(all(await sns('GetSubscriptionAttributes', { SubscriptionArn: x.arn }), 'entry').map((e) => [text(e, 'key'), text(e, 'value')]));
            return attrs.FilterPolicy ? h('pre', { class: 'code-block' }, JSON.stringify(JSON.parse(attrs.FilterPolicy), null, 2)) : h('p', { class: 'muted' }, 'No filter policy. Every message published to the topic is delivered.');
          } },
        ],
      },
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        button('Edit', () => editSubscription(sel[0], ctx), 'normal', { disabled: sel.length !== 1 }),
        button('Delete', () => confirmDelete('subscriptions', sel.map((s) => s.endpoint), async () => {
          for (const s of sel) await sns('Unsubscribe', { SubscriptionArn: s.arn });
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
      ],
    });
    page.replaceChildren(t.el);
  }

  globalThis.consoleServices = globalThis.consoleServices || [];
  globalThis.consoleServices.push({
    id: 'sns',
    name: 'SNS',
    title: 'Amazon SNS',
    desc: 'Pub/sub topics',
    category: 'Application Integration',
    nav: [['Topics', '#/sns'], ['Subscriptions', '#/sns/subscriptions']],
    render(route, page, ctx) {
      if (route.parts[0] === 't' && route.parts[1]) return topic(page, ctx, route.parts[1]);
      if (route.parts[0] === 'subscriptions') return subscriptions(page, ctx);
      return topics(page, ctx);
    },
  });
})();
