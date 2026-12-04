// SQS: queues, send, poll and delete messages. awsJson1.0.
(function () {
  const { h, button, link, table, modal, confirmDelete, field, input, textarea, select, kv, container, header, flash } = globalThis.consoleUi;
  const api = globalThis.consoleBackend;
  const sqs = (op, payload) => api.json('sqs', `AmazonSQS.${op}`, payload);
  const nameOf = (url) => url.split('/').pop();

  async function queues(page, ctx) {
    ctx.crumbs([['Amazon SQS', '#/sqs'], ['Queues']]);
    const urls = await api.paged((NextToken) => sqs('ListQueues', { MaxResults: 1000, ...(NextToken ? { NextToken } : {}) }), (r) => r.QueueUrls, (r) => r.NextToken);
    // A queue deleted elsewhere between the list and its attributes is skipped, not fatal.
    const items = (await Promise.all(urls.map(async (url) => {
      try { return { url, attrs: (await sqs('GetQueueAttributes', { QueueUrl: url, AttributeNames: ['All'] })).Attributes || {} }; } catch (e) { if (/NonExistent|DoesNotExist/.test(e.code)) return null; throw e; }
    }))).filter(Boolean);
    const t = table({
      title: 'Queues',
      columns: [
        { title: 'Name', cell: (q) => link(nameOf(q.url), `#/sqs/q/${encodeURIComponent(nameOf(q.url))}`), text: (q) => nameOf(q.url) },
        { title: 'Type', cell: (q) => (q.attrs.FifoQueue === 'true' ? 'FIFO' : 'Standard') },
        { title: 'Messages available', cell: (q) => q.attrs.ApproximateNumberOfMessages ?? '-' },
        { title: 'Messages in flight', cell: (q) => q.attrs.ApproximateNumberOfMessagesNotVisible ?? '-' },
        { title: 'Dead-letter queue', cell: (q) => { try { return JSON.parse(q.attrs.RedrivePolicy).deadLetterTargetArn.split(':').pop(); } catch { return '-'; } } },
        { title: 'URL', cell: (q) => q.url },
      ],
      items,
      selection: 'single',
      empty: 'No queues',
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        button('Edit', () => editQueue(sel[0], ctx), 'normal', { disabled: !sel.length }),
        button('Purge', () => confirmDelete('all messages in', [nameOf(sel[0].url)], async () => { await sqs('PurgeQueue', { QueueUrl: sel[0].url }); ctx.refresh(); }), 'normal', { disabled: !sel.length }),
        button('Delete', () => confirmDelete('queue', [nameOf(sel[0].url)], async () => { await sqs('DeleteQueue', { QueueUrl: sel[0].url }); ctx.refresh(); }), 'normal', { disabled: !sel.length }),
        button('Create queue', () => createQueue(ctx), 'primary'),
      ],
    });
    page.replaceChildren(t.el);
  }

  // [attribute, label, min, max, hint]
  const EDITABLE = [
    ['VisibilityTimeout', 'Visibility timeout (seconds)', 0, 43200],
    ['MessageRetentionPeriod', 'Message retention period (seconds)', 60, 1209600],
    ['DelaySeconds', 'Delivery delay (seconds)', 0, 900],
    ['MaximumMessageSize', 'Maximum message size (bytes)', 1024, 262144],
    ['ReceiveMessageWaitTimeSeconds', 'Receive message wait time (seconds)', 0, 20],
  ];

  async function editQueue(q, ctx) {
    const inputs = EDITABLE.map(([k, , min, max]) => input({ type: 'number', min, max, value: q.attrs[k] ?? '' }));
    // Dead-letter queue: any other queue of the same type, by ARN.
    const fifo = q.attrs.FifoQueue === 'true';
    const others = (await api.paged((NextToken) => sqs('ListQueues', { MaxResults: 1000, ...(NextToken ? { NextToken } : {}) }), (r) => r.QueueUrls, (r) => r.NextToken))
      .filter((u) => u !== q.url && u.endsWith('.fifo') === fifo);
    const arnOf = (u) => q.attrs.QueueArn.replace(/[^:]+$/, nameOf(u));
    let redrive = {};
    try { redrive = JSON.parse(q.attrs.RedrivePolicy || '{}'); } catch {}
    const dlq = select(['None', ...others.map(nameOf)], redrive.deadLetterTargetArn ? redrive.deadLetterTargetArn.split(':').pop() : 'None');
    const maxReceive = input({ type: 'number', min: 1, max: 1000, value: redrive.maxReceiveCount || 10 });
    return modal({
      title: `Edit queue: ${nameOf(q.url)}`,
      primary: 'Save',
      body: h('div', { class: 'form' }, EDITABLE.map(([, label, min, max], i) => field(label, inputs[i], `${min} to ${max}.`)),
        field('Dead-letter queue', dlq, 'Messages that fail this many receives move there.'), field('Maximum receives', maxReceive, '1 to 1000.')),
      onPrimary: async () => {
        const Attributes = Object.fromEntries(EDITABLE.map(([k], i) => [k, inputs[i].value]).filter(([k, v]) => v !== '' && v !== q.attrs[k]));
        const policy = dlq.value === 'None' ? '' : JSON.stringify({ deadLetterTargetArn: arnOf(others.find((u) => nameOf(u) === dlq.value)), maxReceiveCount: Number(maxReceive.value) });
        if (policy !== (q.attrs.RedrivePolicy ? JSON.stringify(redrive) : '')) Attributes.RedrivePolicy = policy;
        if (Object.keys(Attributes).length) await sqs('SetQueueAttributes', { QueueUrl: q.url, Attributes });
        flash('success', `Saved queue ${nameOf(q.url)}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  function createQueue(ctx) {
    const name = input({ placeholder: 'my-queue' });
    const fifo = h('input', { type: 'checkbox' });
    return modal({
      title: 'Create queue',
      primary: 'Create queue',
      body: h('div', { class: 'form' }, field('Name', name), h('label', { class: 'check' }, fifo, ' FIFO queue (the name gets a .fifo suffix)')),
      onPrimary: async () => {
        let n = name.value.trim();
        const attrs = {};
        if (fifo.checked) {
          if (!n.endsWith('.fifo')) n += '.fifo';
          attrs.FifoQueue = 'true';
          attrs.ContentBasedDeduplication = 'true';
        }
        await sqs('CreateQueue', { QueueName: n, Attributes: attrs });
        flash('success', `Created queue ${n}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function queue(page, ctx, name) {
    ctx.crumbs([['Amazon SQS', '#/sqs'], ['Queues', '#/sqs'], [name]]);
    const url = (await sqs('GetQueueUrl', { QueueName: name })).QueueUrl;
    const attrs = (await sqs('GetQueueAttributes', { QueueUrl: url, AttributeNames: ['All'] })).Attributes || {};
    const fifo = attrs.FifoQueue === 'true';

    const body = textarea({ rows: 5, 'aria-label': 'Message body' }, '{"hello": "world"}');
    const group = input({ value: 'default' });
    const send = container(
      header('Send message', { actions: [button('Send message', async () => {
        try {
          const r = await sqs('SendMessage', { QueueUrl: url, MessageBody: body.value, ...(fifo ? { MessageGroupId: group.value || 'default' } : {}) });
          flash('success', `Sent message ${r.MessageId}.`);
        } catch (e) { flash('error', e.message); }
      }, 'primary')] }),
      field('Message body', body),
      fifo ? field('Message group ID', group) : null);

    const messages = [];
    const slot = h('div');
    function draw() {
      const t = table({
        title: 'Received messages',
        description: 'Polled messages stay invisible to other consumers for 30 seconds unless deleted.',
        columns: [
          { title: 'ID', cell: (m) => m.MessageId },
          { title: 'Body', cell: (m) => h('code', { class: 'cell-code' }, m.Body) },
          { title: 'Receive count', cell: (m) => m.Attributes?.ApproximateReceiveCount ?? '-' },
        ],
        items: messages,
        selection: 'multi',
        filter: false,
        empty: 'Poll to receive messages.',
        actions: (sel) => [
          button('Delete', async () => {
            for (const m of sel) await sqs('DeleteMessage', { QueueUrl: url, ReceiptHandle: m.ReceiptHandle });
            for (const m of sel) messages.splice(messages.indexOf(m), 1);
            draw();
          }, 'normal', { disabled: !sel.length }),
          button('Poll for messages', async () => {
            const r = await sqs('ReceiveMessage', { QueueUrl: url, MaxNumberOfMessages: 10, WaitTimeSeconds: 1, VisibilityTimeout: 30, MessageSystemAttributeNames: ['All'] });
            messages.push(...(r.Messages || []));
            if (!(r.Messages || []).length) flash('info', 'No messages available.');
            draw();
          }, 'primary'),
        ],
      });
      slot.replaceChildren(t.el);
    }
    draw();

    page.replaceChildren(
      container(header(name, { level: 'h1' }), kv([
        ['Type', fifo ? 'FIFO' : 'Standard'],
        ['URL', url],
        ['ARN', attrs.QueueArn],
        ['Messages available', attrs.ApproximateNumberOfMessages],
        ['Visibility timeout', attrs.VisibilityTimeout && attrs.VisibilityTimeout + ' s'],
        ['Retention', attrs.MessageRetentionPeriod && Math.round(attrs.MessageRetentionPeriod / 86400) + ' days'],
      ])),
      send,
      slot);
  }

  globalThis.consoleServices = globalThis.consoleServices || [];
  globalThis.consoleServices.push({
    id: 'sqs',
    name: 'SQS',
    title: 'Amazon SQS',
    desc: 'Message queues',
    category: 'Application Integration',
    nav: [['Queues', '#/sqs']],
    render(route, page, ctx) {
      if (route.parts[0] === 'q' && route.parts[1]) return queue(page, ctx, route.parts[1]);
      return queues(page, ctx);
    },
  });
})();
