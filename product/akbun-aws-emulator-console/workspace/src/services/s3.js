// S3: buckets, objects with folders, upload, preview, delete. REST-XML, path style.
(function () {
  const { h, button, link, table, modal, confirmDelete, field, input, select, kv, tagEditor, actionsMenu, flash, time } = globalThis.consoleUi;
  const api = globalThis.consoleBackend;
  const lib = globalThis.consoleLib;
  const { text, all } = api.xml;
  const s3 = (method, path, extra = {}) => api.rest({ service: 's3', method, path, ...extra });

  async function buckets(page, ctx) {
    ctx.crumbs([['Amazon S3', '#/s3'], ['Buckets']]);
    const doc = (await s3('GET', '/')).xml();
    const items = all(doc, 'Bucket').map((b) => ({ name: text(b, 'Name'), created: text(b, 'CreationDate') }));
    const t = table({
      title: 'General purpose buckets',
      description: 'Buckets are containers for objects stored in the emulator.',
      columns: [
        { title: 'Name', cell: (b) => link(b.name, `#/s3/b/${encodeURIComponent(b.name)}`), text: (b) => b.name },
        { title: 'Creation date', cell: (b) => time(b.created) },
      ],
      items,
      selection: 'single',
      empty: 'No buckets',
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        actionsMenu('Actions', [
          ['Edit bucket versioning', () => editVersioning(sel[0].name), !sel.length],
          ['Edit tags', () => editTags(sel[0].name), !sel.length],
        ]),
        button('Empty', () => emptyBucket(sel[0].name, ctx), 'normal', { disabled: !sel.length }),
        button('Delete', () => confirmDelete('bucket', [sel[0].name], () => s3('DELETE', `/${sel[0].name}`)).then((ok) => ok && ctx.refresh()), 'normal', { disabled: !sel.length }),
        button('Create bucket', () => createBucket(ctx), 'primary'),
      ],
    });
    page.replaceChildren(t.el);
  }

  const esc = (s) => String(s).replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const NS = 'xmlns="http://s3.amazonaws.com/doc/2006-03-01/"';
  // PutBucketTagging needs an integrity header; WebCrypto has no MD5, so SHA-256.
  async function checksum(body) {
    const hex = await lib.sha256(new TextEncoder().encode(body));
    return lib.toBase64(Uint8Array.from(hex.match(/../g), (x) => parseInt(x, 16)));
  }

  async function editVersioning(bucket) {
    const current = text((await s3('GET', `/${bucket}`, { query: { versioning: '' } })).xml(), 'Status') || 'Disabled';
    const choice = select(current === 'Disabled' ? ['Disabled', 'Enabled'] : ['Enabled', 'Suspended'], current);
    return modal({
      title: `Edit bucket versioning: ${bucket}`,
      primary: 'Save changes',
      body: field('Bucket versioning', choice, 'Once enabled, versioning can only be suspended, not disabled.'),
      onPrimary: async () => {
        if (choice.value === current) return true;
        if (choice.value === 'Disabled') return true;
        await s3('PUT', `/${bucket}`, { query: { versioning: '' }, body: `<VersioningConfiguration ${NS}><Status>${choice.value}</Status></VersioningConfiguration>` });
        flash('success', `Bucket versioning is ${choice.value.toLowerCase()} on ${bucket}.`);
        return true;
      },
    });
  }

  async function editTags(bucket) {
    let tags = [];
    try {
      tags = all((await s3('GET', `/${bucket}`, { query: { tagging: '' } })).xml(), 'Tag').map((t) => ({ Key: text(t, 'Key'), Value: text(t, 'Value') }));
    } catch (e) { if (!/NoSuchTagSet/.test(e.message)) throw e; }
    const editor = tagEditor(tags);
    return modal({
      title: `Edit tags: ${bucket}`,
      primary: 'Save changes',
      body: editor.el,
      onPrimary: async () => {
        const list = editor.value();
        if (!list.length) await s3('DELETE', `/${bucket}`, { query: { tagging: '' } });
        else {
          const body = `<Tagging ${NS}><TagSet>${list.map((t) => `<Tag><Key>${esc(t.Key)}</Key><Value>${esc(t.Value)}</Value></Tag>`).join('')}</TagSet></Tagging>`;
          await s3('PUT', `/${bucket}`, { query: { tagging: '' }, body, headers: { 'x-amz-checksum-sha256': await checksum(body) } });
        }
        flash('success', `Saved tags of ${bucket}.`);
        return true;
      },
    });
  }

  function createBucket(ctx) {
    const name = input({ placeholder: 'my-bucket' });
    return modal({
      title: 'Create bucket',
      primary: 'Create bucket',
      body: field('Bucket name', name, '3-63 characters: lowercase letters, numbers, dots and hyphens.'),
      onPrimary: async () => {
        const c = await api.credentials();
        // us-east-1 takes no location constraint; every other region needs one.
        const body = c.region === 'us-east-1' ? '' : `<CreateBucketConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><LocationConstraint>${c.region}</LocationConstraint></CreateBucketConfiguration>`;
        await s3('PUT', `/${name.value.trim()}`, { body });
        flash('success', `Created bucket ${name.value.trim()}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function listAll(bucket, prefix = '') {
    const keys = [];
    let token;
    do {
      const doc = (await s3('GET', `/${bucket}`, { query: { 'list-type': 2, prefix, ...(token ? { 'continuation-token': token } : {}) } })).xml();
      keys.push(...all(doc, 'Contents').map((c) => text(c, 'Key')));
      token = text(doc, 'IsTruncated') === 'true' ? text(doc, 'NextContinuationToken') : null;
    } while (token);
    return keys;
  }

  function emptyBucket(bucket, ctx) {
    return confirmDelete(`all objects in ${bucket}`, [bucket], async () => {
      for (const key of await listAll(bucket)) await s3('DELETE', `/${bucket}/${key}`);
      flash('success', `Emptied ${bucket}.`);
      ctx.refresh();
    });
  }

  async function objects(page, ctx, bucket, prefix) {
    const crumbs = [['Amazon S3', '#/s3'], ['Buckets', '#/s3'], [bucket, `#/s3/b/${encodeURIComponent(bucket)}`]];
    let acc = '';
    for (const part of prefix.split('/').filter(Boolean)) {
      acc += part + '/';
      crumbs.push([part + '/', `#/s3/b/${encodeURIComponent(bucket)}?prefix=${encodeURIComponent(acc)}`]);
    }
    ctx.crumbs(crumbs);

    const doc = (await s3('GET', `/${bucket}`, { query: { 'list-type': 2, delimiter: '/', prefix } })).xml();
    const folders = all(doc, 'CommonPrefixes').map((p) => ({ folder: true, key: text(p, 'Prefix') }));
    const files = all(doc, 'Contents').map((c) => ({ key: text(c, 'Key'), size: Number(text(c, 'Size')), modified: text(c, 'LastModified') })).filter((o) => o.key !== prefix);
    const name = (o) => o.key.slice(prefix.length);
    const go = (p) => `#/s3/b/${encodeURIComponent(bucket)}?prefix=${encodeURIComponent(p)}`;

    const t = table({
      title: 'Objects',
      description: `s3://${bucket}/${prefix}`,
      columns: [
        { title: 'Name', cell: (o) => (o.folder ? link(name(o), go(o.key)) : h('a', { class: 'link', href: '#', onclick: (e) => { e.preventDefault(); preview(bucket, o); } }, name(o))), text: name },
        { title: 'Type', cell: (o) => (o.folder ? 'Folder' : (name(o).split('.').pop() || '-')) },
        { title: 'Last modified', cell: (o) => (o.folder ? '-' : time(o.modified)) },
        { title: 'Size', cell: (o) => (o.folder ? '-' : lib.formatBytes(o.size)) },
      ],
      items: [...folders, ...files],
      selection: 'multi',
      empty: 'No objects. Upload files or create a folder.',
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        button('Delete', () => deleteObjects(bucket, sel, ctx), 'normal', { disabled: !sel.length }),
        button('Create folder', () => createFolder(bucket, prefix, ctx)),
        button('Upload', () => upload(bucket, prefix, ctx), 'primary'),
      ],
    });
    page.replaceChildren(t.el);
  }

  function deleteObjects(bucket, sel, ctx) {
    return confirmDelete('objects', sel.map((o) => o.key), async () => {
      for (const o of sel) {
        const keys = o.folder ? await listAll(bucket, o.key) : [o.key];
        for (const key of keys) await s3('DELETE', `/${bucket}/${key}`);
      }
      flash('success', `Deleted ${sel.length} item(s).`);
      ctx.refresh();
    });
  }

  function createFolder(bucket, prefix, ctx) {
    const name = input({ placeholder: 'folder-name' });
    return modal({
      title: 'Create folder',
      primary: 'Create folder',
      body: field('Folder name', name, `Creates an empty object named ${prefix}<name>/`),
      onPrimary: async () => {
        const n = name.value.trim().replace(/\/+$/, '');
        if (!n) throw new Error('Enter a folder name.');
        await s3('PUT', `/${bucket}/${prefix}${n}/`);
        ctx.refresh();
        return true;
      },
    });
  }

  function upload(bucket, prefix, ctx) {
    const files = input({ type: 'file', multiple: true });
    return modal({
      title: 'Upload',
      primary: 'Upload',
      body: field('Files', files, `Uploads to s3://${bucket}/${prefix}`),
      onPrimary: async () => {
        if (!files.files.length) throw new Error('Choose at least one file.');
        for (const f of files.files) {
          await s3('PUT', `/${bucket}/${prefix}${f.name}`, { body: await f.arrayBuffer(), headers: { 'content-type': f.type || 'application/octet-stream' } });
        }
        flash('success', `Uploaded ${files.files.length} file(s).`);
        ctx.refresh();
        return true;
      },
    });
  }

  // Text opens in place; anything else, images included, shows its metadata.
  // The page renders no images at all (knowledge/decisions).
  async function preview(bucket, o) {
    const r = await s3('GET', `/${bucket}/${o.key}`);
    const type = r.headers['content-type'] || '';
    let body;
    if (/^text\/|json|xml|javascript|yaml/.test(type) || (!type.startsWith('image/') && r.bytes.length < 64 * 1024)) body = h('pre', { class: 'preview-text' }, r.text.slice(0, 256 * 1024));
    else body = h('p', null, 'Only text content is previewed.');
    modal({ dialog: true,
      title: o.key,
      size: 'wide',
      primary: null,
      cancel: 'Close',
      body: h('div', null, kv([['Size', lib.formatBytes(o.size)], ['Content type', type], ['ETag', r.headers.etag], ['Last modified', time(o.modified)]]), body),
    });
  }

  globalThis.consoleServices = globalThis.consoleServices || [];
  globalThis.consoleServices.push({
    id: 's3',
    name: 'S3',
    title: 'Amazon S3',
    desc: 'Object storage',
    category: 'Storage',
    nav: [['General purpose buckets', '#/s3']],
    render(route, page, ctx) {
      if (route.parts[0] === 'b' && route.parts[1]) return objects(page, ctx, route.parts[1], route.params.prefix || '');
      return buckets(page, ctx);
    },
  });
})();
