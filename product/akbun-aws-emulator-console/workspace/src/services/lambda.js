// Lambda: functions, create from a zip, test invoke with log tail. REST-JSON.
(function () {
  const { h, button, link, table, modal, confirmDelete, field, input, textarea, select, kv, tagEditor, container, header, flash, time } = globalThis.consoleUi;
  const api = globalThis.consoleBackend;
  const lib = globalThis.consoleLib;
  const BASE = '/2015-03-31/functions';
  const lambda = (method, path, extra = {}) => api.rest({ service: 'lambda', method, path: BASE + path, ...extra });
  const RUNTIMES = ['python3.13', 'python3.12', 'nodejs22.x', 'nodejs20.x', 'java21', 'provided.al2023'];

  async function functions(page, ctx) {
    ctx.crumbs([['Lambda', '#/lambda'], ['Functions']]);
    const items = [];
    let marker;
    do {
      const r = (await lambda('GET', '/', { query: marker ? { Marker: marker } : {} })).json();
      items.push(...(r.Functions || []));
      marker = r.NextMarker;
    } while (marker);
    const t = table({
      title: 'Functions',
      columns: [
        { title: 'Function name', cell: (f) => link(f.FunctionName, `#/lambda/f/${encodeURIComponent(f.FunctionName)}`), text: (f) => f.FunctionName },
        { title: 'Runtime', cell: (f) => f.Runtime || f.PackageType || '-' },
        { title: 'Handler', cell: (f) => f.Handler || '-' },
        { title: 'Memory', cell: (f) => (f.MemorySize ? f.MemorySize + ' MB' : '-') },
        { title: 'Last modified', cell: (f) => time(f.LastModified) },
      ],
      items,
      selection: 'multi',
      empty: 'No functions',
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        button('Delete', () => confirmDelete('functions', sel.map((f) => f.FunctionName), async () => {
          for (const f of sel) await lambda('DELETE', `/${f.FunctionName}`);
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
        button('Create function', () => createFunction(ctx), 'primary'),
      ],
    });
    page.replaceChildren(t.el);
  }

  async function createFunction(ctx) {
    const { account } = await ctx.caller();
    const name = input({ placeholder: 'my-function' });
    const runtime = select(RUNTIMES, 'python3.13');
    const handler = input({ value: 'lambda_function.lambda_handler' });
    const role = input({ value: `arn:aws:iam::${account || '000000000000'}:role/lambda-role` });
    const zip = input({ type: 'file', accept: '.zip' });
    return modal({
      title: 'Create function',
      primary: 'Create function',
      body: h('div', { class: 'form' },
        field('Function name', name),
        field('Runtime', runtime),
        field('Handler', handler),
        field('Execution role ARN', role, 'Create the role in IAM first if the emulator checks it.'),
        field('Code (.zip)', zip)),
      onPrimary: async () => {
        if (!zip.files[0]) throw new Error('Choose a .zip file.');
        const payload = {
          FunctionName: name.value.trim(), Runtime: runtime.value, Handler: handler.value.trim(), Role: role.value.trim(),
          Code: { ZipFile: lib.toBase64(await zip.files[0].arrayBuffer()) },
        };
        await lambda('POST', '', { body: JSON.stringify(payload), headers: { 'content-type': 'application/json' } });
        flash('success', `Created function ${payload.FunctionName}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  const esm = (method, path = '', extra = {}) => api.rest({ service: 'lambda', method, path: `/2015-03-31/event-source-mappings/${path}`, ...extra });
  const jsonBody = (payload) => ({ body: JSON.stringify(payload), headers: { 'content-type': 'application/json' } });

  // Triggers: event source mappings (SQS, DynamoDB and Kinesis streams).
  async function triggers(name, ctx) {
    const list = await api.paged((Marker) => esm('GET', '', { query: { FunctionName: name, ...(Marker ? { Marker } : {}) } }).then((r) => r.json()), (r) => r.EventSourceMappings, (r) => r.NextMarker);
    return table({
      title: 'Triggers',
      description: 'Event source mappings that invoke this function.',
      columns: [{ title: 'Source', cell: (m) => m.EventSourceArn }, { title: 'State', cell: (m) => m.State }, { title: 'Batch size', cell: (m) => String(m.BatchSize ?? '-') }, { title: 'UUID', cell: (m) => m.UUID }],
      items: list,
      selection: 'single',
      filter: false,
      empty: 'No triggers',
      actions: (sel) => [
        button(sel[0]?.State === 'Disabled' ? 'Enable' : 'Disable', async () => { await esm('PUT', sel[0].UUID, jsonBody({ Enabled: sel[0].State === 'Disabled' })); ctx.refresh(); }, 'normal', { disabled: !sel.length }),
        button('Delete', () => confirmDelete('trigger', [sel[0].EventSourceArn], async () => { await esm('DELETE', sel[0].UUID); ctx.refresh(); }), 'normal', { disabled: !sel.length }),
        button('Add trigger', async () => {
          const queues = await api.paged((NextToken) => api.json('sqs', 'AmazonSQS.ListQueues', { MaxResults: 1000, ...(NextToken ? { NextToken } : {}) }), (r) => r.QueueUrls, (r) => r.NextToken);
          const { account, region } = await api.credentials().then((c) => ({ account: c.account || '000000000000', region: c.region }));
          const arns = queues.map((u) => `arn:aws:sqs:${region}:${u.split('/').at(-2) || account}:${u.split('/').pop()}`);
          const source = input({ value: arns[0] || '', list: 'esm-sources', placeholder: 'arn:aws:sqs:... or a stream ARN' });
          const batch = input({ type: 'number', min: 1, max: 10000, value: 10 });
          return modal({
            title: `Add trigger: ${name}`, primary: 'Add',
            body: h('div', { class: 'form' }, h('datalist', { id: 'esm-sources' }, arns.map((a) => h('option', { value: a }))), field('Event source ARN', source, 'An SQS queue, or a DynamoDB or Kinesis stream.'), field('Batch size', batch)),
            onPrimary: async () => {
              const arn = source.value.trim();
              if (!arn.startsWith('arn:')) throw new Error('Enter the ARN of the event source.');
              await esm('POST', '', jsonBody({ FunctionName: name, EventSourceArn: arn, BatchSize: Number(batch.value), ...(arn.includes(':sqs:') ? {} : { StartingPosition: 'LATEST' }) }));
              flash('success', 'Added trigger.');
              ctx.refresh();
              return true;
            },
          });
        }, 'primary'),
      ],
    }).el;
  }

  async function versionsAndAliases(name, ctx) {
    const versions = await api.paged((Marker) => lambda('GET', `/${name}/versions`, { query: Marker ? { Marker } : {} }).then((r) => r.json()), (r) => r.Versions, (r) => r.NextMarker);
    const aliases = await api.paged((Marker) => lambda('GET', `/${name}/aliases`, { query: Marker ? { Marker } : {} }).then((r) => r.json()), (r) => r.Aliases, (r) => r.NextMarker);
    const vt = table({
      title: 'Versions',
      columns: [{ title: 'Version', cell: (v) => v.Version }, { title: 'Description', cell: (v) => v.Description || '-' }, { title: 'Last modified', cell: (v) => time(v.LastModified) }],
      items: versions, filter: false, empty: 'No versions',
      actions: () => [button('Publish new version', () => {
        const desc = input({ placeholder: 'Optional' });
        return modal({ dialog: true, title: `Publish new version: ${name}`, primary: 'Publish', body: field('Version description', desc), onPrimary: async () => { const r = (await lambda('POST', `/${name}/versions`, jsonBody({ Description: desc.value }))).json(); flash('success', `Published version ${r.Version}.`); ctx.refresh(); return true; } });
      }, 'primary')],
    });
    const at = table({
      title: 'Aliases',
      columns: [{ title: 'Name', cell: (a) => a.Name }, { title: 'Version', cell: (a) => a.FunctionVersion }, { title: 'Description', cell: (a) => a.Description || '-' }],
      items: aliases, selection: 'single', filter: false, empty: 'No aliases',
      actions: (sel) => [
        button('Delete', () => confirmDelete('alias', [sel[0].Name], async () => { await lambda('DELETE', `/${name}/aliases/${sel[0].Name}`); ctx.refresh(); }), 'normal', { disabled: !sel.length }),
        button(sel.length ? 'Edit' : 'Create alias', () => {
          const a = sel[0];
          const alias = input({ value: a?.Name || '', placeholder: 'live', disabled: !!a });
          const ver = select(versions.map((v) => v.Version), a?.FunctionVersion || versions.at(-1)?.Version);
          const desc = input({ value: a?.Description || '' });
          return modal({
            title: a ? `Edit alias: ${a.Name}` : 'Create alias', primary: 'Save',
            body: h('div', { class: 'form' }, field('Name', alias), field('Version', ver), field('Description', desc)),
            onPrimary: async () => {
              if (a) await lambda('PUT', `/${name}/aliases/${a.Name}`, jsonBody({ FunctionVersion: ver.value, Description: desc.value }));
              else await lambda('POST', `/${name}/aliases`, jsonBody({ Name: alias.value.trim(), FunctionVersion: ver.value, Description: desc.value }));
              flash('success', `Saved alias ${alias.value.trim()}.`);
              ctx.refresh();
              return true;
            },
          });
        }, 'primary'),
      ],
    });
    return [vt.el, at.el];
  }

  const putJson = (path, payload) => lambda('PUT', path, { body: JSON.stringify(payload), headers: { 'content-type': 'application/json' } });

  function editGeneral(name, c, ctx) {
    const desc = input({ value: c.Description || '' });
    const memory = input({ type: 'number', min: 128, max: 10240, value: c.MemorySize || 128 });
    const timeout = input({ type: 'number', min: 1, max: 900, value: c.Timeout || 3 });
    const runtime = select([...new Set([c.Runtime, ...RUNTIMES].filter(Boolean))], c.Runtime);
    const handler = input({ value: c.Handler || '' });
    return modal({
      title: `Edit basic settings: ${name}`,
      primary: 'Save',
      body: h('div', { class: 'form' }, field('Description', desc), field('Runtime', runtime), field('Handler', handler), field('Memory (MB)', memory, '128 to 10240.'), field('Timeout (seconds)', timeout, '1 to 900.')),
      onPrimary: async () => {
        await putJson(`/${name}/configuration`, { Description: desc.value, Runtime: runtime.value, Handler: handler.value.trim(), MemorySize: Number(memory.value), Timeout: Number(timeout.value) });
        flash('success', `Saved settings of ${name}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  // Same key/value rows as tags, labelled for variables.
  function editEnvironment(name, vars, ctx) {
    const editor = tagEditor(Object.entries(vars || {}).map(([Key, Value]) => ({ Key, Value })));
    return modal({
      title: `Edit environment variables: ${name}`,
      primary: 'Save',
      body: editor.el,
      onPrimary: async () => {
        await putJson(`/${name}/configuration`, { Environment: { Variables: Object.fromEntries(editor.value().map((t) => [t.Key, t.Value])) } });
        flash('success', `Saved environment variables of ${name}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  function uploadCode(name, ctx) {
    const zip = input({ type: 'file', accept: '.zip' });
    return modal({
      title: `Upload code: ${name}`,
      primary: 'Save',
      body: field('Code (.zip)', zip),
      onPrimary: async () => {
        if (!zip.files[0]) throw new Error('Choose a .zip file.');
        await putJson(`/${name}/code`, { ZipFile: lib.toBase64(await zip.files[0].arrayBuffer()) });
        flash('success', `Uploaded new code to ${name}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function detail(page, ctx, name) {
    ctx.crumbs([['Lambda', '#/lambda'], ['Functions', '#/lambda'], [name]]);
    const f = (await lambda('GET', `/${name}`)).json();
    const c = f.Configuration || {};
    const event = textarea({ rows: 8, 'aria-label': 'Test event' }, '{\n  "key1": "value1"\n}');
    const result = h('div');

    async function invoke() {
      try { JSON.parse(event.value); } catch (e) { return flash('error', `Event is not valid JSON: ${e.message}`); }
      result.replaceChildren(globalThis.consoleUi.loading('Invoking'));
      try {
        const r = await lambda('POST', `/${name}/invocations`, { body: event.value, headers: { 'x-amz-log-type': 'Tail', 'content-type': 'application/json' } });
        const failed = r.headers['x-amz-function-error'];
        const log = r.headers['x-amz-log-result'] ? new TextDecoder().decode(lib.fromBase64(r.headers['x-amz-log-result'])) : '';
        result.replaceChildren(
          h('div', { class: `alert ${failed ? 'alert-error' : 'alert-success'}` }, failed ? `Execution failed: ${failed}` : `Executed (status ${r.status})`),
          field('Response', h('pre', { class: 'preview-text' }, r.text)),
          log ? field('Log output (last 4 KB)', h('pre', { class: 'preview-text' }, log)) : null);
      } catch (e) {
        result.replaceChildren(h('div', { class: 'alert alert-error' }, e.message));
      }
    }

    page.replaceChildren(
      container(header(name, { level: 'h1', actions: [
        h('a', { class: 'btn', href: `#/logs/g/${encodeURIComponent('/aws/lambda/' + name)}` }, 'View CloudWatch logs'),
        button('Upload code', () => uploadCode(name, ctx)),
        button('Edit', () => editGeneral(name, c, ctx)),
      ] }), kv([
        ['Description', c.Description],
        ['Runtime', c.Runtime],
        ['Handler', c.Handler],
        ['Role', c.Role],
        ['Memory', c.MemorySize && c.MemorySize + ' MB'],
        ['Timeout', c.Timeout && c.Timeout + ' s'],
        ['Code size', lib.formatBytes(c.CodeSize)],
        ['State', c.State],
        ['ARN', c.FunctionArn],
        ['Last modified', time(c.LastModified)],
      ])),
      container(header('Test', { description: 'Invoke the function synchronously with an event.', actions: [button('Test', invoke, 'primary')] }), field('Event JSON', event), result),
      // A section the emulator cannot serve shows its error; the rest of the page stays.
      await triggers(name, ctx).catch((e) => h('div', { class: 'alert alert-error' }, `Triggers: ${e.message}`)),
      ...(await versionsAndAliases(name, ctx).catch((e) => [h('div', { class: 'alert alert-error' }, `Versions and aliases: ${e.message}`)])),
      container(header('Environment variables', { actions: [button('Edit', () => editEnvironment(name, c.Environment?.Variables, ctx))] }),
        Object.keys(c.Environment?.Variables || {}).length ? kv(Object.entries(c.Environment.Variables)) : h('p', { class: 'muted' }, 'No environment variables.')));
  }

  globalThis.consoleServices = globalThis.consoleServices || [];
  globalThis.consoleServices.push({
    id: 'lambda',
    name: 'Lambda',
    title: 'AWS Lambda',
    desc: 'Run code without servers',
    category: 'Compute',
    nav: [['Functions', '#/lambda']],
    render(route, page, ctx) {
      if (route.parts[0] === 'f' && route.parts[1]) return detail(page, ctx, route.parts[1]);
      return functions(page, ctx);
    },
  });
})();
