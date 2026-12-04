// DynamoDB: tables, scan with paging, put, edit and delete items. awsJson1.0.
(function () {
  const { h, button, link, table, modal, confirmDelete, field, input, textarea, select, kv, actionsMenu, container, header, flash, time, status } = globalThis.consoleUi;
  const api = globalThis.consoleBackend;
  const lib = globalThis.consoleLib;
  const ddb = (op, payload) => api.json('dynamodb', `DynamoDB_20120810.${op}`, payload);

  const keyOf = (desc, item) => Object.fromEntries(desc.KeySchema.map((k) => [k.AttributeName, lib.marshal(item[k.AttributeName])]));
  const statusKind = (s) => (s === 'ACTIVE' ? 'success' : ['CREATING', 'UPDATING', 'DELETING', 'ARCHIVING'].includes(s) ? 'progress' : 'error');

  async function tables(page, ctx) {
    ctx.crumbs([['DynamoDB', '#/dynamodb'], ['Tables']]);
    const names = [];
    let start;
    do {
      const r = await ddb('ListTables', start ? { ExclusiveStartTableName: start } : {});
      names.push(...r.TableNames);
      start = r.LastEvaluatedTableName;
    } while (start);
    // A table deleted elsewhere between the list and its description is skipped.
    const items = (await Promise.all(names.map(async (n) => {
      try { return (await ddb('DescribeTable', { TableName: n })).Table; } catch (e) { if (e.code === 'ResourceNotFoundException') return null; throw e; }
    }))).filter(Boolean);
    const pk = (t) => t.KeySchema.find((k) => k.KeyType === 'HASH')?.AttributeName;
    const sk = (t) => t.KeySchema.find((k) => k.KeyType === 'RANGE')?.AttributeName || '-';
    const t = table({
      title: 'Tables',
      columns: [
        { title: 'Name', cell: (t) => link(t.TableName, `#/dynamodb/t/${encodeURIComponent(t.TableName)}`), text: (t) => t.TableName },
        { title: 'Status', cell: (t) => status(statusKind(t.TableStatus), t.TableStatus) },
        { title: 'Partition key', cell: pk },
        { title: 'Sort key', cell: sk },
        { title: 'Items', cell: (t) => String(t.ItemCount ?? '-') },
        { title: 'Created', cell: (t) => time(t.CreationDateTime) },
      ],
      items,
      selection: 'multi',
      empty: 'No tables',
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        actionsMenu('Actions', [['Edit capacity', () => editCapacity(sel[0], ctx), sel.length !== 1]]),
        button('Delete', () => confirmDelete('tables', sel.map((t) => t.TableName), async () => {
          for (const t of sel) await ddb('DeleteTable', { TableName: t.TableName });
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
        button('Create table', () => createTable(ctx), 'primary'),
      ],
    });
    page.replaceChildren(t.el);
    ctx.poll(items.some((t) => ['CREATING', 'UPDATING', 'DELETING', 'ARCHIVING'].includes(t.TableStatus)));
  }

  function editCapacity(t, ctx) {
    const onDemand = (t.BillingModeSummary?.BillingMode || 'PROVISIONED') === 'PAY_PER_REQUEST';
    const mode = select(['On-demand', 'Provisioned'], onDemand ? 'On-demand' : 'Provisioned');
    const rcu = input({ type: 'number', min: 1, value: t.ProvisionedThroughput?.ReadCapacityUnits || 5 });
    const wcu = input({ type: 'number', min: 1, value: t.ProvisionedThroughput?.WriteCapacityUnits || 5 });
    const units = h('div', { class: 'form' }, field('Read capacity units', rcu), field('Write capacity units', wcu));
    const sync = () => { units.hidden = mode.value !== 'Provisioned'; };
    mode.addEventListener('change', sync);
    sync();
    return modal({
      title: `Edit read/write capacity: ${t.TableName}`,
      primary: 'Save changes',
      body: h('div', { class: 'form' }, field('Capacity mode', mode), units),
      onPrimary: async () => {
        await ddb('UpdateTable', mode.value === 'On-demand'
          ? { TableName: t.TableName, BillingMode: 'PAY_PER_REQUEST' }
          : { TableName: t.TableName, BillingMode: 'PROVISIONED', ProvisionedThroughput: { ReadCapacityUnits: Number(rcu.value), WriteCapacityUnits: Number(wcu.value) } });
        flash('success', `Updated capacity of ${t.TableName}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  function createTable(ctx) {
    const name = input({ placeholder: 'my-table' });
    const pk = input({ placeholder: 'pk', value: 'pk' });
    const pkType = select(['S', 'N', 'B'], 'S');
    const sk = input({ placeholder: 'Optional' });
    const skType = select(['S', 'N', 'B'], 'S');
    return modal({
      title: 'Create table',
      primary: 'Create table',
      body: h('div', { class: 'form' },
        field('Table name', name),
        h('div', { class: 'row' }, field('Partition key', pk), field('Type', pkType)),
        h('div', { class: 'row' }, field('Sort key', sk, 'Leave empty for a partition key only.'), field('Type', skType)),
        h('p', { class: 'field-hint' }, 'Capacity mode: on-demand.')),
      onPrimary: async () => {
        const attrs = [{ AttributeName: pk.value.trim(), AttributeType: pkType.value }];
        const keys = [{ AttributeName: pk.value.trim(), KeyType: 'HASH' }];
        if (sk.value.trim()) {
          attrs.push({ AttributeName: sk.value.trim(), AttributeType: skType.value });
          keys.push({ AttributeName: sk.value.trim(), KeyType: 'RANGE' });
        }
        await ddb('CreateTable', { TableName: name.value.trim(), AttributeDefinitions: attrs, KeySchema: keys, BillingMode: 'PAY_PER_REQUEST' });
        flash('success', `Created table ${name.value.trim()}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  // Scan pages are kept in the URL-less ctx so Next and Previous walk them.
  async function items(page, ctx, name) {
    ctx.crumbs([['DynamoDB', '#/dynamodb'], ['Tables', '#/dynamodb'], [name]]);
    const desc = (await ddb('DescribeTable', { TableName: name })).Table;
    const keys = desc.KeySchema.map((k) => k.AttributeName);
    const starts = [undefined];
    let index = 0;

    const details = container(header(name, { level: 'h1' }), kv([
      ['Partition key', keys[0]],
      ['Sort key', keys[1]],
      ['Status', status(statusKind(desc.TableStatus), desc.TableStatus)],
      ['Item count', String(desc.ItemCount ?? '-')],
      ['ARN', desc.TableArn],
      ['Created', time(desc.CreationDateTime)],
    ]));
    const slot = h('div');
    page.replaceChildren(details, slot);
    ctx.poll(['CREATING', 'UPDATING', 'DELETING', 'ARCHIVING'].includes(desc.TableStatus));

    async function load() {
      const r = await ddb('Scan', { TableName: name, Limit: 50, ...(starts[index] ? { ExclusiveStartKey: starts[index] } : {}) });
      starts[index + 1] = r.LastEvaluatedKey;
      const rows = (r.Items || []).map(lib.unmarshalItem);
      const cols = [...new Set([...keys, ...rows.flatMap(Object.keys)])];
      const show = (v) => (v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
      const t = table({
        title: 'Items returned',
        description: `Scan, 50 per page. Page ${index + 1}.`,
        columns: cols.map((c, i) => ({
          title: c,
          cell: (it) => (i === 0 ? h('a', { class: 'link', href: '#', onclick: (e) => { e.preventDefault(); editItem(it); } }, show(it[c])) : show(it[c])),
          text: (it) => show(it[c]),
        })),
        items: rows,
        selection: 'multi',
        empty: 'No items',
        actions: (sel) => [
          button('Previous', () => { index--; load(); }, 'normal', { disabled: index === 0 }),
          button('Next', () => { index++; load(); }, 'normal', { disabled: !starts[index + 1] }),
          button('Delete', () => confirmDelete('items', sel.map((it) => keys.map((k) => show(it[k])).join(' / ')), async () => {
            for (const it of sel) await ddb('DeleteItem', { TableName: name, Key: keyOf(desc, it) });
            load();
          }), 'normal', { disabled: !sel.length }),
          button('Create item', () => editItem(Object.fromEntries(keys.map((k) => [k, '']))), 'primary'),
        ],
      });
      slot.replaceChildren(t.el);
    }

    // Plain JSON in, DynamoDB JSON on the wire.
    function editItem(item) {
      const json = textarea({ rows: 14, 'aria-label': 'Item JSON' }, JSON.stringify(item, null, 2));
      return modal({
        title: 'Item',
        size: 'wide',
        primary: 'Save',
        body: field('Attributes (JSON)', json, `Plain JSON. Numbers become N, strings S, objects M, arrays L. Key: ${keys.join(', ')}.`),
        onPrimary: async () => {
          let parsed;
          try { parsed = JSON.parse(json.value); } catch (e) { throw new Error(`Invalid JSON: ${e.message}`); }
          await ddb('PutItem', { TableName: name, Item: lib.marshalItem(parsed) });
          flash('success', 'Item saved.');
          load();
          return true;
        },
      });
    }

    await load();
  }

  globalThis.consoleServices = globalThis.consoleServices || [];
  globalThis.consoleServices.push({
    id: 'dynamodb',
    name: 'DynamoDB',
    title: 'Amazon DynamoDB',
    desc: 'NoSQL key-value tables',
    category: 'Database',
    nav: [['Tables', '#/dynamodb']],
    render(route, page, ctx) {
      if (route.parts[0] === 't' && route.parts[1]) return items(page, ctx, route.parts[1]);
      return tables(page, ctx);
    },
  });
})();
