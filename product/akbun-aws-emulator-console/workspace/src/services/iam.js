// IAM: users with access keys, roles. awsQuery with XML responses.
// Access keys created here can sign in to the console (#/signin).
(function () {
  const { h, button, link, table, modal, confirmDelete, field, input, textarea, kv, actionsMenu, container, header, flash, time } = globalThis.consoleUi;
  const api = globalThis.consoleBackend;
  const { text, all } = api.xml;
  const iam = (action, params) => api.query('iam', '2010-05-08', action, params);
  // Direct children only: a member can hold its own nested member lists (Tags).
  const members = (doc, listTag) => [...(all(doc, listTag)[0]?.children || [])].filter((e) => e.localName === 'member');

  // Every page of a Marker-paginated list.
  const list = (action, params, listTag) => api.paged(
    (Marker) => iam(action, { ...params, ...(Marker ? { Marker } : {}) }),
    (doc) => members(doc, listTag),
    (doc) => text(doc, 'IsTruncated') === 'true' && text(doc, 'Marker'));

  // IAM refuses to delete an entity that still has attachments (DeleteConflict).
  // The console removes them first; so does this.
  async function cleanup(kind, name) {
    const key = { [`${kind}Name`]: name };
    for (const m of await list(`ListAttached${kind}Policies`, key, 'AttachedPolicies')) await iam(`Detach${kind}Policy`, { ...key, PolicyArn: text(m, 'PolicyArn') });
    for (const n of await list(`List${kind}Policies`, key, 'PolicyNames')) await iam(`Delete${kind}Policy`, { ...key, PolicyName: n.textContent });
    if (kind === 'User') {
      for (const g of await list('ListGroupsForUser', key, 'Groups')) await iam('RemoveUserFromGroup', { UserName: name, GroupName: text(g, 'GroupName') });
      for (const k of await list('ListAccessKeys', key, 'AccessKeyMetadata')) await iam('DeleteAccessKey', { UserName: name, AccessKeyId: text(k, 'AccessKeyId') });
    }
    if (kind === 'Group') for (const u of await list('GetGroup', key, 'Users')) await iam('RemoveUserFromGroup', { GroupName: name, UserName: text(u, 'UserName') });
    if (kind === 'Role') for (const ip of await list('ListInstanceProfilesForRole', key, 'InstanceProfiles')) await iam('RemoveRoleFromInstanceProfile', { RoleName: name, InstanceProfileName: text(ip, 'InstanceProfileName') });
  }

  // Inline policies of a user, group or role: list, view, add or edit, delete.
  async function inline(kind, name, ctx) {
    const key = { [`${kind}Name`]: name };
    const names = (await list(`List${kind}Policies`, key, 'PolicyNames')).map((n) => ({ name: n.textContent }));
    const edit = async (existing) => {
      const policyName = input({ value: existing || '', disabled: !!existing, placeholder: 'inline-policy' });
      const current = existing ? json(text(await iam(`Get${kind}Policy`, { ...key, PolicyName: existing }), 'PolicyDocument')) : JSON.stringify({ Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: ['s3:ListBucket'], Resource: '*' }] }, null, 2);
      const doc = textarea({ rows: 12, 'aria-label': 'Policy document' }, current);
      return modal({
        title: existing ? `Edit inline policy: ${existing}` : `Create inline policy: ${name}`, size: 'wide', primary: 'Save',
        body: h('div', { class: 'form' }, field('Policy name', policyName), field('Policy document', doc)),
        onPrimary: async () => {
          try { JSON.parse(doc.value); } catch (e) { throw new Error(`Policy is not valid JSON: ${e.message}`); }
          if (!policyName.value.trim()) throw new Error('Enter a policy name.');
          await iam(`Put${kind}Policy`, { ...key, PolicyName: policyName.value.trim(), PolicyDocument: doc.value });
          flash('success', `Saved inline policy ${policyName.value.trim()}.`);
          ctx.refresh();
          return true;
        },
      });
    };
    return table({
      title: 'Inline policies',
      columns: [{ title: 'Policy name', cell: (x) => x.name }],
      items: names, selection: 'single', filter: false, empty: 'No inline policies',
      actions: (sel) => [
        button('Delete', () => confirmDelete('inline policy', [sel[0].name], async () => { await iam(`Delete${kind}Policy`, { ...key, PolicyName: sel[0].name }); ctx.refresh(); }), 'normal', { disabled: !sel.length }),
        button('Edit', () => edit(sel[0].name), 'normal', { disabled: !sel.length }),
        button('Create inline policy', () => edit(), 'primary'),
      ],
    }).el;
  }

  // Split-panel tabs shared by roles, groups and policies.
  const json = (s) => { try { return JSON.stringify(JSON.parse(decodeURIComponent(s)), null, 2); } catch { return s; } };
  const code = (s) => h('pre', { class: 'code-block' }, json(s));
  const attached = async (action, params) => table({
    title: 'Permissions policies',
    columns: [{ title: 'Policy name', cell: (x) => x.name }, { title: 'ARN', cell: (x) => x.arn }],
    items: (await list(action, params, 'AttachedPolicies')).map((m) => ({ name: text(m, 'PolicyName'), arn: text(m, 'PolicyArn') })),
    filter: false,
    empty: 'No attached policies',
  }).el;

  async function users(page, ctx) {
    ctx.crumbs([['IAM', '#/iam'], ['Users']]);
    const items = (await list('ListUsers', {}, 'Users')).map((u) => ({ name: text(u, 'UserName'), arn: text(u, 'Arn'), created: text(u, 'CreateDate') }));
    const t = table({
      title: 'Users',
      description: 'An access key of a user here can sign in to this console.',
      columns: [
        { title: 'User name', cell: (u) => link(u.name, `#/iam/users/${encodeURIComponent(u.name)}`), text: (u) => u.name },
        { title: 'ARN', cell: (u) => u.arn },
        { title: 'Created', cell: (u) => time(u.created) },
      ],
      items,
      selection: 'multi',
      empty: 'No users',
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        button('Delete', () => confirmDelete('users', sel.map((u) => u.name), async () => {
          for (const u of sel) { await cleanup('User', u.name); await iam('DeleteUser', { UserName: u.name }); }
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
        button('Create user', () => createUser(ctx), 'primary'),
      ],
    });
    page.replaceChildren(t.el);
  }

  function createUser(ctx) {
    const name = input({ placeholder: 'developer' });
    return modal({
      title: 'Create user',
      primary: 'Create user',
      body: field('User name', name),
      onPrimary: async () => {
        await iam('CreateUser', { UserName: name.value.trim() });
        flash('success', `Created user ${name.value.trim()}. Open it to create an access key.`);
        ctx.refresh();
        return true;
      },
    });
  }

  // Checkbox list of every option; saving runs add/remove for the difference.
  function pickMany({ title, legend, options, checked, empty, add, remove, ctx }) {
    const boxes = options.map((o) => h('input', { type: 'checkbox', value: o.value, checked: checked.includes(o.value) }));
    return modal({
      title,
      primary: 'Save changes',
      body: options.length ? h('fieldset', { class: 'radios' }, h('legend', null, legend), options.map((o, i) => h('label', { class: 'check' }, boxes[i], ` ${o.label}`))) : h('p', { class: 'muted' }, empty),
      onPrimary: async () => {
        for (const b of boxes) {
          if (b.checked && !checked.includes(b.value)) await add(b.value);
          if (!b.checked && checked.includes(b.value)) await remove(b.value);
        }
        flash('success', 'Saved changes.');
        ctx.refresh();
        return true;
      },
    });
  }

  // kind: User, Group or Role, as in Attach<kind>Policy and <kind>Name.
  async function managePolicies(kind, name, ctx) {
    const options = (await list('ListPolicies', { Scope: 'Local' }, 'Policies')).map((x) => ({ value: text(x, 'Arn'), label: text(x, 'PolicyName') }));
    const checked = (await list(`ListAttached${kind}Policies`, { [`${kind}Name`]: name }, 'AttachedPolicies')).map((m) => text(m, 'PolicyArn'));
    return pickMany({
      title: `Manage permissions policies: ${name}`, legend: 'Customer managed policies', options, checked, ctx,
      empty: 'Create a policy first.',
      add: (arn) => iam(`Attach${kind}Policy`, { [`${kind}Name`]: name, PolicyArn: arn }),
      remove: (arn) => iam(`Detach${kind}Policy`, { [`${kind}Name`]: name, PolicyArn: arn }),
    });
  }

  async function manageGroupUsers(group, ctx) {
    const options = (await list('ListUsers', {}, 'Users')).map((u) => ({ value: text(u, 'UserName'), label: text(u, 'UserName') }));
    const checked = (await list('GetGroup', { GroupName: group }, 'Users')).map((u) => text(u, 'UserName'));
    return pickMany({
      title: `Add or remove users: ${group}`, legend: 'Users', options, checked, ctx,
      empty: 'Create a user first.',
      add: (u) => iam('AddUserToGroup', { GroupName: group, UserName: u }),
      remove: (u) => iam('RemoveUserFromGroup', { GroupName: group, UserName: u }),
    });
  }

  async function editRole(name, ctx) {
    const d = await iam('GetRole', { RoleName: name });
    const desc = input({ value: text(d, 'Description') });
    const hours = input({ type: 'number', min: 1, max: 12, value: (Number(text(d, 'MaxSessionDuration')) || 3600) / 3600 });
    return modal({
      title: `Edit role: ${name}`,
      primary: 'Save changes',
      body: h('div', { class: 'form' }, field('Description', desc), field('Maximum session duration (hours)', hours, '1 to 12.')),
      onPrimary: async () => {
        await iam('UpdateRole', { RoleName: name, Description: desc.value, MaxSessionDuration: Number(hours.value) * 3600 });
        flash('success', `Saved role ${name}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function editTrust(name, ctx) {
    const doc = textarea({ rows: 14, 'aria-label': 'Trust policy' }, json(text(await iam('GetRole', { RoleName: name }), 'AssumeRolePolicyDocument')));
    return modal({
      title: `Edit trust policy: ${name}`,
      size: 'wide',
      primary: 'Update policy',
      body: doc,
      onPrimary: async () => {
        try { JSON.parse(doc.value); } catch (e) { throw new Error(`Trust policy is not valid JSON: ${e.message}`); }
        await iam('UpdateAssumeRolePolicy', { RoleName: name, PolicyDocument: doc.value });
        flash('success', `Updated trust policy of ${name}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  // Editing a managed policy saves a new default version. IAM keeps at most
  // five, so the oldest non-default one goes first, as the console does.
  async function editPolicy(x, ctx) {
    const version = text(await iam('GetPolicy', { PolicyArn: x.arn }), 'DefaultVersionId') || 'v1';
    const doc = textarea({ rows: 14, 'aria-label': 'Policy document' }, json(text(await iam('GetPolicyVersion', { PolicyArn: x.arn, VersionId: version }), 'Document')));
    return modal({
      title: `Edit policy: ${x.name}`,
      size: 'wide',
      primary: 'Save changes',
      body: h('div', { class: 'form' }, doc, h('p', { class: 'muted' }, 'Saving creates a new default version.')),
      onPrimary: async () => {
        try { JSON.parse(doc.value); } catch (e) { throw new Error(`Policy is not valid JSON: ${e.message}`); }
        const versions = (await list('ListPolicyVersions', { PolicyArn: x.arn }, 'Versions')).map((v) => ({ id: text(v, 'VersionId'), def: text(v, 'IsDefaultVersion') === 'true', created: text(v, 'CreateDate') }));
        if (versions.length >= 5) {
          const oldest = versions.filter((v) => !v.def).sort((a, b) => a.created.localeCompare(b.created))[0];
          if (oldest) await iam('DeletePolicyVersion', { PolicyArn: x.arn, VersionId: oldest.id });
        }
        await iam('CreatePolicyVersion', { PolicyArn: x.arn, PolicyDocument: doc.value, SetAsDefault: true });
        flash('success', `Saved a new version of ${x.name}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function user(page, ctx, name) {
    ctx.crumbs([['IAM', '#/iam'], ['Users', '#/iam'], [name]]);
    const u = all(await iam('GetUser', { UserName: name }), 'User')[0];
    const keys = (await list('ListAccessKeys', { UserName: name }, 'AccessKeyMetadata')).map((k) => ({ id: text(k, 'AccessKeyId'), status: text(k, 'Status'), created: text(k, 'CreateDate') }));
    const t = table({
      title: 'Access keys',
      columns: [
        { title: 'Access key ID', cell: (k) => k.id },
        { title: 'Status', cell: (k) => k.status },
        { title: 'Created', cell: (k) => time(k.created) },
      ],
      items: keys,
      selection: 'single',
      filter: false,
      empty: 'No access keys',
      actions: (sel) => [
        button('Delete', () => confirmDelete('access key', [sel[0].id], async () => { await iam('DeleteAccessKey', { UserName: name, AccessKeyId: sel[0].id }); ctx.refresh(); }), 'normal', { disabled: !sel.length }),
        button('Create access key', () => createKey(name, ctx), 'primary'),
      ],
    });
    const perms = await attached('ListAttachedUserPolicies', { UserName: name });
    page.replaceChildren(
      container(header(name, { level: 'h1' }), kv([['ARN', text(u, 'Arn')], ['User ID', text(u, 'UserId')], ['Created', time(text(u, 'CreateDate'))]])),
      container(header('Permissions', { actions: [button('Manage policies', () => managePolicies('User', name, ctx))] }), perms),
      await inline('User', name, ctx),
      t.el);
  }

  // The secret is shown once, as in AWS. Signing in with it switches the
  // console to this user without the key being stored anywhere but the session.
  async function createKey(userName, ctx) {
    const doc = await iam('CreateAccessKey', { UserName: userName });
    const id = text(doc, 'AccessKeyId');
    const secret = text(doc, 'SecretAccessKey');
    ctx.refresh();
    await modal({ dialog: true,
      title: 'Access key created',
      primary: 'Sign in as this user',
      cancel: 'Done',
      body: h('div', null,
        h('div', { class: 'alert alert-info' }, 'This is the only time the secret access key is shown. It exists only in this emulator run.'),
        kv([['Access key ID', h('code', null, id)], ['Secret access key', h('code', null, secret)]])),
      onPrimary: () => {
        api.setSession({ mode: 'iam', accessKeyId: id, secretAccessKey: secret, userName });
        location.hash = '#/';
        return true;
      },
    });
  }

  async function roles(page, ctx) {
    ctx.crumbs([['IAM', '#/iam'], ['Roles']]);
    const items = (await list('ListRoles', {}, 'Roles')).map((r) => ({ name: text(r, 'RoleName'), arn: text(r, 'Arn'), created: text(r, 'CreateDate') }));
    const t = table({
      title: 'Roles',
      columns: [
        { title: 'Role name', cell: (r) => r.name },
        { title: 'ARN', cell: (r) => r.arn },
        { title: 'Created', cell: (r) => time(r.created) },
      ],
      items,
      selection: 'multi',
      empty: 'No roles',
      details: {
        title: (r) => `Role: ${r.name}`,
        tabs: [
          { label: 'Summary', render: async (r) => { const d = await iam('GetRole', { RoleName: r.name }); return kv([['Role name', r.name], ['ARN', r.arn], ['Created', time(r.created)], ['Description', text(d, 'Description')], ['Maximum session duration', text(d, 'MaxSessionDuration') && `${text(d, 'MaxSessionDuration') / 3600} hour(s)`], ['Path', text(d, 'Path')]]); } },
          { label: 'Permissions', render: async (r) => h('div', null, await attached('ListAttachedRolePolicies', { RoleName: r.name }), await inline('Role', r.name, ctx)) },
          { label: 'Trust relationships', render: async (r) => code(text(await iam('GetRole', { RoleName: r.name }), 'AssumeRolePolicyDocument')) },
        ],
      },
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        actionsMenu('Actions', [
          ['Edit', () => editRole(sel[0].name, ctx), sel.length !== 1],
          ['Edit trust policy', () => editTrust(sel[0].name, ctx), sel.length !== 1],
          ['Manage permissions policies', () => managePolicies('Role', sel[0].name, ctx), sel.length !== 1],
        ]),
        button('Delete', () => confirmDelete('roles', sel.map((r) => r.name), async () => {
          for (const r of sel) { await cleanup('Role', r.name); await iam('DeleteRole', { RoleName: r.name }); }
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
        button('Create role', () => createRole(ctx), 'primary'),
      ],
    });
    page.replaceChildren(t.el);
  }

  function createRole(ctx) {
    const name = input({ value: 'lambda-role' });
    const trust = textarea({ rows: 12, 'aria-label': 'Trust policy' }, JSON.stringify({
      Version: '2012-10-17',
      Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }],
    }, null, 2));
    return modal({
      title: 'Create role',
      size: 'wide',
      primary: 'Create role',
      body: h('div', { class: 'form' }, field('Role name', name), field('Trust policy', trust)),
      onPrimary: async () => {
        try { JSON.parse(trust.value); } catch (e) { throw new Error(`Trust policy is not valid JSON: ${e.message}`); }
        await iam('CreateRole', { RoleName: name.value.trim(), AssumeRolePolicyDocument: trust.value });
        flash('success', `Created role ${name.value.trim()}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  async function groups(page, ctx) {
    ctx.crumbs([['IAM', '#/iam'], ['User groups']]);
    const items = (await list('ListGroups', {}, 'Groups')).map((g) => ({ name: text(g, 'GroupName'), arn: text(g, 'Arn'), created: text(g, 'CreateDate') }));
    const t = table({
      title: 'User groups',
      columns: [
        { title: 'Group name', cell: (g) => g.name },
        { title: 'ARN', cell: (g) => g.arn },
        { title: 'Created', cell: (g) => time(g.created) },
      ],
      items,
      selection: 'multi',
      empty: 'No user groups',
      details: {
        title: (g) => `User group: ${g.name}`,
        tabs: [
          { label: 'Summary', render: (g) => kv([['User group name', g.name], ['ARN', g.arn], ['Created', time(g.created)]]) },
          { label: 'Users', render: async (g) => table({
            title: 'Users in this group',
            columns: [{ title: 'User name', cell: (u) => link(u.name, `#/iam/users/${encodeURIComponent(u.name)}`) }, { title: 'Created', cell: (u) => time(u.created) }],
            items: (await list('GetGroup', { GroupName: g.name }, 'Users')).map((u) => ({ name: text(u, 'UserName'), created: text(u, 'CreateDate') })),
            filter: false,
            empty: 'No users',
          }).el },
          { label: 'Permissions', render: async (g) => h('div', null, await attached('ListAttachedGroupPolicies', { GroupName: g.name }), await inline('Group', g.name, ctx)) },
        ],
      },
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        actionsMenu('Actions', [
          ['Add or remove users', () => manageGroupUsers(sel[0].name, ctx), sel.length !== 1],
          ['Manage permissions policies', () => managePolicies('Group', sel[0].name, ctx), sel.length !== 1],
        ]),
        button('Delete', () => confirmDelete('user groups', sel.map((g) => g.name), async () => {
          for (const g of sel) { await cleanup('Group', g.name); await iam('DeleteGroup', { GroupName: g.name }); }
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
        button('Create group', () => {
          const name = input({ placeholder: 'developers' });
          return modal({
            title: 'Create user group',
            primary: 'Create group',
            body: h('div', { class: 'form' }, field('User group name', name)),
            onPrimary: async () => { await iam('CreateGroup', { GroupName: name.value.trim() }); ctx.refresh(); return true; },
          });
        }, 'primary'),
      ],
    });
    page.replaceChildren(t.el);
  }

  // Customer managed policies; AWS managed ones are not part of an emulator run.
  async function policies(page, ctx) {
    ctx.crumbs([['IAM', '#/iam'], ['Policies']]);
    const items = (await list('ListPolicies', { Scope: 'Local' }, 'Policies')).map((x) => ({ name: text(x, 'PolicyName'), arn: text(x, 'Arn'), attached: text(x, 'AttachmentCount'), created: text(x, 'CreateDate') }));
    const t = table({
      title: 'Policies',
      description: 'Customer managed policies created in this emulator run.',
      columns: [
        { title: 'Policy name', cell: (x) => x.name },
        { title: 'Attached entities', cell: (x) => x.attached || '0' },
        { title: 'ARN', cell: (x) => x.arn },
        { title: 'Created', cell: (x) => time(x.created) },
      ],
      items,
      selection: 'multi',
      empty: 'No customer managed policies',
      details: {
        title: (x) => `Policy: ${x.name}`,
        tabs: [
          { label: 'Policy details', render: async (x) => { const d = await iam('GetPolicy', { PolicyArn: x.arn }); return kv([['Policy name', x.name], ['ARN', x.arn], ['Default version', text(d, 'DefaultVersionId')], ['Attached entities', text(d, 'AttachmentCount') || '0'], ['Created', time(x.created)], ['Description', text(d, 'Description')]]); } },
          { label: 'Permissions', render: async (x) => {
            const version = text(await iam('GetPolicy', { PolicyArn: x.arn }), 'DefaultVersionId') || 'v1';
            return code(text(await iam('GetPolicyVersion', { PolicyArn: x.arn, VersionId: version }), 'Document'));
          } },
        ],
      },
      actions: (sel) => [
        button('Refresh', () => ctx.refresh()),
        button('Edit', () => editPolicy(sel[0], ctx), 'normal', { disabled: sel.length !== 1 }),
        button('Delete', () => confirmDelete('policies', sel.map((x) => x.name), async () => {
          for (const x of sel) {
            // A managed policy goes only once it is detached and has no other versions.
            for (const e of await list('ListEntitiesForPolicy', { PolicyArn: x.arn }, 'PolicyUsers')) await iam('DetachUserPolicy', { PolicyArn: x.arn, UserName: text(e, 'UserName') });
            for (const e of await list('ListEntitiesForPolicy', { PolicyArn: x.arn }, 'PolicyGroups')) await iam('DetachGroupPolicy', { PolicyArn: x.arn, GroupName: text(e, 'GroupName') });
            for (const e of await list('ListEntitiesForPolicy', { PolicyArn: x.arn }, 'PolicyRoles')) await iam('DetachRolePolicy', { PolicyArn: x.arn, RoleName: text(e, 'RoleName') });
            for (const v of await list('ListPolicyVersions', { PolicyArn: x.arn }, 'Versions')) if (text(v, 'IsDefaultVersion') !== 'true') await iam('DeletePolicyVersion', { PolicyArn: x.arn, VersionId: text(v, 'VersionId') });
            await iam('DeletePolicy', { PolicyArn: x.arn });
          }
          ctx.refresh();
        }), 'normal', { disabled: !sel.length }),
        button('Create policy', () => createPolicy(ctx), 'primary'),
      ],
    });
    page.replaceChildren(t.el);
  }

  function createPolicy(ctx) {
    const name = input({ placeholder: 'read-my-bucket' });
    const doc = textarea({ rows: 12, 'aria-label': 'Policy document' }, JSON.stringify({
      Version: '2012-10-17',
      Statement: [{ Effect: 'Allow', Action: ['s3:GetObject'], Resource: 'arn:aws:s3:::my-bucket/*' }],
    }, null, 2));
    return modal({
      title: 'Create policy',
      size: 'wide',
      primary: 'Create policy',
      body: h('div', { class: 'form' }, field('Policy name', name), field('Policy document', doc)),
      onPrimary: async () => {
        try { JSON.parse(doc.value); } catch (e) { throw new Error(`Policy is not valid JSON: ${e.message}`); }
        await iam('CreatePolicy', { PolicyName: name.value.trim(), PolicyDocument: doc.value });
        flash('success', `Created policy ${name.value.trim()}.`);
        ctx.refresh();
        return true;
      },
    });
  }

  globalThis.consoleServices = globalThis.consoleServices || [];
  globalThis.consoleServices.push({
    id: 'iam',
    name: 'IAM',
    title: 'IAM',
    desc: 'Users, groups, roles and policies',
    category: 'Security, Identity, & Compliance',
    nav: ['Access management', ['User groups', '#/iam/groups'], ['Users', '#/iam'], ['Roles', '#/iam/roles'], ['Policies', '#/iam/policies']],
    render(route, page, ctx) {
      if (route.parts[0] === 'roles') return roles(page, ctx);
      if (route.parts[0] === 'groups') return groups(page, ctx);
      if (route.parts[0] === 'policies') return policies(page, ctx);
      if (route.parts[0] === 'users' && route.parts[1]) return user(page, ctx, route.parts[1]);
      return users(page, ctx);
    },
  });
})();
