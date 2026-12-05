// Shell: top navigation, side navigation, breadcrumbs, hash routing, the
// home page and the sign-in page. Service pages live in services/*.js.
(function () {
  const { h, button, link, container, header, field, input, kv, status, flash, loading, modal } = globalThis.consoleUi;
  const api = globalThis.consoleBackend;
  const lib = globalThis.consoleLib;
  const services = globalThis.consoleServices;
  const T = globalThis.__TAURI__;
  const $ = (id) => document.getElementById(id);

  // STS GetCallerIdentity: who the current keys belong to. Cached per
  // session, so signing in elsewhere (IAM > Sign in as this user) refreshes it.
  let callerCache = null;
  async function caller() {
    const key = JSON.stringify([api.session(), api.settings()]);
    if (callerCache && callerCache.key === key) return callerCache;
    const doc = await api.query('sts', '2011-06-15', 'GetCallerIdentity');
    callerCache = { key, arn: api.xml.text(doc, 'Arn'), account: api.xml.text(doc, 'Account'), userId: api.xml.text(doc, 'UserId') };
    return callerCache;
  }

  function crumbs(list) {
    $('breadcrumbs').replaceChildren(...list.flatMap(([label, href], i) => [
      i ? h('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '›') : null,
      href && i < list.length - 1 ? link(label, href) : h('span', { class: 'crumb-current' }, label),
    ]).filter(Boolean));
  }

  // The AWS console's service menu: its category names as AWS spells them,
  // categories in alphabetical order, services alphabetical within each.
  const CATEGORIES = [
    'Analytics', 'Application Integration', 'Blockchain', 'Business Applications', 'Cloud Financial Management', 'Compute', 'Containers',
    'Customer Enablement', 'Database', 'Developer Tools', 'End User Computing', 'Front-end Web & Mobile', 'Game Development', 'Internet of Things',
    'Machine Learning', 'Management & Governance', 'Media Services', 'Migration & Transfer', 'Networking & Content Delivery', 'Quantum Technologies',
    'Robotics', 'Satellite', 'Security, Identity, & Compliance', 'Storage',
  ];
  const byName = (a, b) => a.name.localeCompare(b.name);
  const grouped = () => CATEGORIES.map((c) => [c, services.filter((s) => s.category === c).sort(byName)]).filter(([, list]) => list.length);

  // Services opened lately, newest first; localStorage, no secret in it.
  const RECENT_KEY = 'awsConsoleRecent';
  const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; } };
  function visit(id) {
    try { localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recent().filter((x) => x !== id)].slice(0, 5))); } catch {}
  }
  const recentServices = () => recent().map((id) => services.find((s) => s.id === id)).filter(Boolean);

  // Only a service has a side menu, as in the console; Home and sign-in have none.
  // nav entries: [label, href], or a string that starts a section.
  function sideNav(service) {
    const nav = $('side-nav');
    nav.hidden = !service;
    if (!service) return nav.replaceChildren();
    const here = (location.hash || '#/').split('?')[0];
    // The deepest nav href that prefixes the route marks the active item.
    const hrefs = service.nav.filter(Array.isArray).map(([, href]) => href);
    const active = hrefs.filter((href) => here === href || here.startsWith(href + '/')).sort((a, b) => b.length - a.length)[0];
    nav.replaceChildren(
      h('h2', { class: 'side-title' }, link(service.title, `#/${service.id}`)),
      h('ul', null, service.nav.map((e) => (Array.isArray(e)
        ? h('li', null, h('a', { class: `link${e[1] === active ? ' active' : ''}`, href: e[1] }, e[0]))
        : h('li', { class: 'side-section' }, e)))));
  }

  // Last resort for a rejection no handler caught: show it rather than lose it.
  window.addEventListener('unhandledrejection', (e) => { e.preventDefault(); flash('error', e.reason?.message || String(e.reason)); });

  // poll(busy): while a list shows a resource in a transitional state (creating,
  // modifying, deleting...), re-read it every few seconds until it settles, as the
  // console does. Quiet: no loading placeholder, and it waits while a modal is open.
  let pollTimer;
  const POLL_MS = 3000;
  function poll(busy) {
    clearTimeout(pollTimer);
    if (!busy) return;
    const hash = location.hash;
    pollTimer = setTimeout(function again() {
      if (location.hash !== hash) return;
      if (document.querySelector('.modal-overlay, .form-page')) { pollTimer = setTimeout(again, POLL_MS); return; }
      route(false, true);
    }, POLL_MS);
  }
  const ctx = { crumbs, caller, poll, refresh: () => route(false), go: (href) => { location.hash = href; } };

  const endpoint = () => { const c = api.settings(); return `https://${lib.hostPort(c.host, c.port)}`; };

  async function home(page) {
    crumbs([['Console Home']]);
    sideNav(null);
    const s = api.session();
    const { port } = api.settings();
    const health = h('span', null, loading('Checking'));
    const who = h('span', null, '-');
    const keys = h('span', null, s.mode === 'iam' ? `IAM user access key ${s.accessKeyId}` : `Emulator keys from ~/.aws/emulator/${port}/`);
    page.replaceChildren(
      header('Console Home', { level: 'h1', description: 'An unofficial local console for AWS Emulator. Requests go to the emulator you set in Settings, never to AWS.' }),
      h('div', { class: 'grid' },
        h('div', { class: 'stack' },
          recentServices().length ? container(header('Recently visited'), h('div', { class: 'tiles' }, recentServices().map(tile))) : null,
          container(header('All services', { counter: services.length }), h('div', { class: 'categories' }, grouped().map(([c, list]) =>
            h('section', { class: 'category' }, h('h3', null, c), h('ul', null, list.map((sv) => h('li', null, link(sv.title, `#/${sv.id}`), h('span', { class: 'muted' }, ` ${sv.desc}`))))))))),
        container(header('Emulator'), kv([
          ['Endpoint', endpoint()],
          ['Health', health],
          ['Signed in as', who],
          ['Credentials', keys],
        ]))));
    try {
      const ok = await api.health();
      health.replaceChildren(status(ok ? 'success' : 'error', ok ? 'Running' : 'Unhealthy'));
      if ((await api.credentials()).auth === 'off') keys.replaceChildren(status('warning', 'Authentication off'), ' The emulator runs with -a off and serves every request unchecked.');
      const c = await caller();
      who.replaceChildren(c.arn);
    } catch (e) {
      health.replaceChildren(status('error', 'Not reachable'));
      page.append(notRunning(e));
    }
  }

  const tile = (sv) => h('a', { class: 'tile', href: `#/${sv.id}` }, h('span', { class: 'tile-text' }, h('strong', null, sv.title), h('span', null, sv.desc)));

  // A page that could not load: what failed, why it may have, and a way on.
  function failed(err, service) {
    const gone = /NotFound|NoSuch|DoesNotExist|NonExistent/.test(err.code || err.message);
    const missing = err.status === 501;
    const denied = /AccessDenied|UnauthorizedOperation|NotAuthorized/.test(err.code || err.message);
    return container(header(gone ? 'Resource not found' : missing ? 'Not available in this emulator release' : denied ? 'Access denied' : 'Could not load this page'),
      h('div', { class: 'alert alert-error' }, err.message),
      gone ? h('p', null, 'It may have been deleted outside the console, for example with the AWS CLI.') : null,
      denied ? h('p', null, 'The identity the console signs as has no permission for this call. Sign in as Root user, or attach a policy to the IAM user.') : null,
      h('div', { class: 'header-actions' },
        service ? h('a', { class: 'btn', href: `#/${service.id}` }, `Back to ${service.title}`) : null,
        button('Retry', () => route(), 'primary')));
  }

  function notRunning(err) {
    return container(header('Start the emulator'),
      h('div', { class: 'alert alert-error' }, err.message),
      h('p', null, 'Start AWS Emulator, check the host and port in Settings, then reload. On macOS and Windows the emulator runs in Docker; see the README of this console for the commands.'),
      h('div', { class: 'header-actions' }, button('Settings', openSettings), button('Reload', () => route(), 'primary')));
  }

  // Settings behind the gear: where the emulator listens. Saving signs out,
  // because another emulator has other keys.
  function openSettings() {
    const c = api.settings();
    const host = input({ value: c.host, 'aria-label': 'Host' });
    const port = input({ type: 'number', min: 1, max: 65535, value: c.port, 'aria-label': 'Port' });
    return modal({ dialog: true,
      title: 'Settings',
      primary: 'Save',
      body: h('div', { class: 'form' },
        field('Emulator host', host, 'An IP address or localhost. The emulator listens on 127.0.0.1 by default.'),
        field('Emulator port', port, `9297 by default. Keys and the CA are read from ~/.aws/emulator/<port>/ on this machine.`)),
      onPrimary: () => {
        const next = { host: host.value.trim(), port: Number(port.value) };
        if (!lib.validHost(next.host)) throw new Error('Host must be an IP address or localhost.');
        if (!Number.isInteger(next.port) || next.port < 1 || next.port > 65535) throw new Error('Port must be 1-65535.');
        api.setSettings(next);
        // The sign-in page shows the new endpoint.
        if (location.hash === '#/signin') route();
        else location.hash = '#/signin';
        return true;
      },
    });
  }

  // Sign-in comes first, as in the AWS console. Root user signs with the keys
  // the emulator wrote at start; IAM user signs with a key created in this run.
  function signin(page) {
    crumbs([['Sign in']]);
    sideNav(null);
    const last = api.session() || { mode: 'emulator' };
    const mode = (v) => h('input', { type: 'radio', name: 'mode', value: v, checked: last.mode === v, onchange: () => { keys.hidden = v !== 'iam'; } });
    const keyId = input({ placeholder: 'AKIA…', value: last.mode === 'iam' ? last.accessKeyId : '', autocomplete: 'off' });
    const secret = input({ type: 'password', autocomplete: 'off' });
    const keys = h('div', { class: 'form', hidden: last.mode !== 'iam' },
      field('Access key ID', keyId),
      field('Secret access key', secret, 'Create one under IAM > Users > Create access key.'));
    const error = h('div', { class: 'alert alert-error', hidden: true });

    async function submit(e) {
      e.preventDefault();
      const m = page.querySelector('input[name=mode]:checked').value;
      const next = { mode: m };
      if (m === 'iam') Object.assign(next, { accessKeyId: keyId.value.trim(), secretAccessKey: secret.value.trim() });
      api.setSession(next);
      try {
        await caller();
        location.hash = '#/';
      } catch (err) {
        api.setSession(null);
        error.textContent = err.message;
        error.hidden = false;
      }
    }

    page.replaceChildren(h('div', { class: 'signin' },
      h('form', { class: 'container signin-card', onsubmit: submit },
        h('h1', null, 'Sign in'),
        h('p', { class: 'header-desc' }, 'Emulator ', h('strong', null, endpoint()), ' · ', h('a', { class: 'link', href: '#', onclick: (ev) => { ev.preventDefault(); openSettings(); } }, 'Change')),
        h('fieldset', { class: 'radios' },
          h('legend', null, 'Sign in as'),
          h('label', { class: 'radio' }, mode('emulator'), h('span', null, h('strong', null, 'Root user'), h('span', { class: 'field-hint' }, 'The keys the emulator generated at start. Full access. Also works when the emulator runs with -a off.'))),
          h('label', { class: 'radio' }, mode('iam'), h('span', null, h('strong', null, 'IAM user'), h('span', { class: 'field-hint' }, 'An access key created in this emulator run.')))),
        keys,
        error,
        h('p', { class: 'field-hint' }, 'Keys stay on this machine, in this window\'s session.'),
        h('div', { class: 'signin-actions' }, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Sign in')))));
  }

  // Navigation clears the flashbar; a refresh after an action keeps its message.
  async function route(clearFlash = true, quiet = false) {
    clearTimeout(pollTimer);
    const r = lib.parseRoute(location.hash);
    const page = $('page');
    if (clearFlash) $('flashbar').replaceChildren();
    $('search-results').hidden = true;
    if (r.service !== 'signin' && !api.session()) {
      location.replace('#/signin');
      return;
    }
    updateNav();
    if (r.service === 'signin') return signin(page);
    const service = services.find((s) => s.id === r.service);
    sideNav(service);
    if (service) visit(service.id);
    if (!quiet) page.replaceChildren(loading());
    try {
      if (service) await service.render(r, page, ctx);
      else await home(page);
    } catch (e) {
      page.replaceChildren(/unreachable|No emulator/.test(e.message) ? notRunning(e) : failed(e, service));
    }
    updateNav();
  }

  async function updateNav() {
    const s = api.session();
    const c = api.settings();
    $('endpoint').querySelector('.label').textContent = lib.hostPort(c.host, c.port);
    $('sign-out').hidden = !s;
    if (!s) {
      $('endpoint').classList.remove('ok');
      $('identity-button').textContent = 'Not signed in ▾';
      $('identity-detail').replaceChildren(h('div', { class: 'muted' }, 'Sign in to use the console'));
      return;
    }
    try {
      const cred = await api.credentials();
      $('region').textContent = `${cred.region} ▾`;
      const who = await caller();
      $('endpoint').classList.add('ok');
      const name = who.arn.split(/[:/]/).pop();
      $('identity-button').textContent = `${name} @ ${who.account} ▾`;
      $('identity-detail').replaceChildren(...[h('div', null, h('strong', null, name)), h('div', null, `Account ${who.account}`), h('div', { class: 'muted' }, s.mode === 'iam' ? 'IAM user' : 'Root user'), cred.auth === 'off' ? h('div', { class: 'muted' }, 'Authentication off (-a off)') : null].filter(Boolean));
    } catch {
      $('endpoint').classList.remove('ok');
      $('identity-button').textContent = 'Not connected ▾';
      $('identity-detail').replaceChildren(h('div', { class: 'muted' }, 'Emulator not reachable'));
    }
  }

  // Service search in the top bar, like the console's.
  const search = $('service-search');
  // Empty box: recently visited, then every service by category in columns.
  // Typing: a flat list of matches with descriptions.
  function showResults() {
    const q = search.value.trim().toLowerCase();
    const box = $('search-results');
    const close = () => { search.value = ''; box.hidden = true; };
    const hit = (s, desc) => h('a', { class: 'search-hit', href: `#/${s.id}`, onclick: close }, h('span', null, h('strong', null, s.title), desc ? h('span', { class: 'muted' }, s.desc) : null));
    box.classList.toggle('grouped', !q);
    if (q) {
      const hits = services.filter((s) => `${s.title} ${s.name} ${s.desc} ${s.category}`.toLowerCase().includes(q));
      box.replaceChildren(...(hits.length ? hits.map((s) => hit(s, true)) : [h('div', { class: 'search-empty muted' }, 'No matching services')]));
    } else {
      const rec = recentServices();
      box.replaceChildren(
        rec.length ? h('div', { class: 'search-recent' }, h('div', { class: 'search-group-title' }, 'Recently visited'), ...rec.map((s) => hit(s))) : null,
        h('div', { class: 'search-groups' }, grouped().map(([c, list]) => h('div', { class: 'search-group' }, h('div', { class: 'search-group-title' }, c), ...list.map((s) => hit(s))))));
    }
    box.hidden = false;
  }
  search.addEventListener('input', showResults);
  search.addEventListener('focus', showResults);
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const first = $('search-results').querySelector('a'); if (first) { first.click(); location.hash = first.getAttribute('href'); } }
    if (e.key === 'Escape') { search.blur(); $('search-results').hidden = true; }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); search.focus(); }
  });

  // Identity menu.
  const menu = $('identity-menu');
  $('identity-button').addEventListener('click', (e) => { e.stopPropagation(); regionMenu.hidden = true; menu.hidden = !menu.hidden; });
  document.addEventListener('click', (e) => {
    if (!menu.contains(e.target)) menu.hidden = true;
    if (!e.target.closest('.search')) $('search-results').hidden = true;
  });
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) menu.hidden = true; });
  $('sign-out').addEventListener('click', () => {
    api.setSession(null);
    menu.hidden = true;
    location.hash = '#/signin';
  });

  // Region menu. AWS commercial regions, named as the AWS console names them.
  // The emulator answers any of them; resources stay in the region they were made in.
  const REGIONS = [
    ['us-east-1', 'US East (N. Virginia)'], ['us-east-2', 'US East (Ohio)'], ['us-west-1', 'US West (N. California)'], ['us-west-2', 'US West (Oregon)'],
    ['ap-south-1', 'Asia Pacific (Mumbai)'], ['ap-northeast-3', 'Asia Pacific (Osaka)'], ['ap-northeast-2', 'Asia Pacific (Seoul)'], ['ap-southeast-1', 'Asia Pacific (Singapore)'],
    ['ap-southeast-2', 'Asia Pacific (Sydney)'], ['ap-northeast-1', 'Asia Pacific (Tokyo)'], ['ca-central-1', 'Canada (Central)'],
    ['eu-central-1', 'Europe (Frankfurt)'], ['eu-west-1', 'Europe (Ireland)'], ['eu-west-2', 'Europe (London)'], ['eu-west-3', 'Europe (Paris)'], ['eu-north-1', 'Europe (Stockholm)'],
    ['sa-east-1', 'South America (São Paulo)'],
  ];
  const regionMenu = $('region-menu');
  async function openRegionMenu() {
    const c = await api.credentials().catch(() => null);
    if (!c) return;
    regionMenu.replaceChildren(...REGIONS.map(([code, name]) => h('button', {
      type: 'button', role: 'menuitemradio', 'aria-checked': String(code === c.region),
      onclick: () => { regionMenu.hidden = true; api.setRegion(code === c.defaultRegion ? null : code); route(); },
    }, h('span', null, name), h('span', { class: 'muted' }, code === c.defaultRegion ? `${code} (emulator default)` : code))));
    regionMenu.hidden = false;
  }
  $('region').addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = true; regionMenu.hidden ? openRegionMenu() : (regionMenu.hidden = true); });
  document.addEventListener('click', (e) => { if (!regionMenu.contains(e.target)) regionMenu.hidden = true; });

  $('settings-button').addEventListener('click', () => openSettings());

  if (T) {
    $('check-updates').hidden = false;
    $('check-updates').addEventListener('click', async () => {
      menu.hidden = true;
      try {
        const update = await T.updater.check();
        if (!update) return flash('info', 'You are on the latest version.');
        const ok = await modal({ dialog: true, title: 'Update available', primary: 'Install and restart', body: h('p', null, `Version ${update.version} is available.`) });
        if (!ok) return;
        flash('info', 'Downloading update…');
        await update.downloadAndInstall();
        await T.process.relaunch();
      } catch (err) {
        flash('error', 'Update failed: ' + (err.message || err));
      }
    });
  }

  window.addEventListener('hashchange', () => { route(); });
  route();
})();
