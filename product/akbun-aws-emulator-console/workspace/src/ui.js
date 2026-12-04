// Small DOM helpers in the shape of the Cloudscape components the page uses:
// container, table, modal, flashbar, form field, key-value pairs.
(function () {
  // h('button', { class: 'btn', onclick }, 'Label', child)
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
    return el;
  }

  // Runs a click handler; an async one disables the button until it settles,
  // and any failure lands in the flashbar instead of an unhandled rejection.
  const guard = (fn) => async (e) => {
    const b = e && e.currentTarget;
    const was = b && b.disabled;
    try {
      const r = fn(e);
      if (r && typeof r.then === 'function') { if (b) b.disabled = true; await r; }
    } catch (err) {
      flash('error', err.message || String(err));
    } finally {
      if (b && b.isConnected) b.disabled = was;
    }
  };
  const button = (label, onclick, variant = 'normal', attrs = {}) => h('button', { class: `btn btn-${variant}`, type: 'button', onclick: onclick && guard(onclick), ...attrs }, label);
  const link = (label, href) => h('a', { class: 'link', href }, label);

  // Header with title, counter, description and actions on the right.
  function header(title, { counter, description, actions = [], level = 'h2' } = {}) {
    return h('div', { class: 'header' },
      h('div', { class: 'header-main' },
        h(level, { class: 'header-title' }, title, counter != null ? h('span', { class: 'counter' }, ` (${counter})`) : null),
        h('div', { class: 'header-actions' }, actions)),
      description ? h('p', { class: 'header-desc' }, description) : null);
  }

  const container = (head, ...body) => h('section', { class: 'container' }, head ? h('div', { class: 'container-header' }, head) : null, h('div', { class: 'container-body' }, body));

  // columns: [{ title, cell: (item) => node|string }]
  // Returns { el, selected() }. selection: 'multi' | 'single' | null.
  // details: { title(item), tabs: [{ label, render(item) -> node | Promise<node> }] }
  // opens the console's split panel under the table when one row is selected.
  // total: the header count when items is a filtered view (collapsed groups).
  // Selection, filter and panel tab per page and table, so a refresh (or the
  // polling of a resource in a transitional state) does not drop what the user
  // picked. Rows match by key(item), by default its id, ARN or name.
  const memory = new Map();
  function table({ title, description, columns, items, selection = null, actions = () => [], empty = 'No resources', filter = true, onSelect, details, total, key }) {
    const picked = new Set();
    const keyOf = key || ((it) => it.id ?? it.arn ?? it.name);
    const memoKey = `${location.hash}|${title}`;
    const wrap = h('div', { class: 'table-with-details' });
    const el = h('section', { class: 'container table' });
    const panel = h('section', { class: 'container split-panel', hidden: true, 'aria-label': 'Details' });
    wrap.append(el, panel);
    let filterText = '';
    let tab = 0;
    let shownItem = null;
    const saved = memory.get(memoKey);
    if (saved) {
      for (const it of items) if (keyOf(it) != null && saved.keys.has(keyOf(it))) picked.add(it);
      filterText = saved.filter;
      tab = saved.tab;
    }
    const save = () => memory.set(memoKey, { keys: new Set([...picked].map(keyOf).filter((k) => k != null)), filter: filterText, tab });

    function drawPanel() {
      const one = picked.size === 1 ? [...picked][0] : null;
      panel.hidden = !details || !one;
      if (panel.hidden || one === shownItem) return;
      shownItem = one;
      const body = h('div', { class: 'split-body' });
      const show = async (i) => {
        tab = i;
        save();
        tabs.querySelectorAll('button').forEach((b, j) => { b.classList.toggle('active', j === i); });
        body.replaceChildren(loading());
        try {
          const node = await details.tabs[i].render(one);
          if (shownItem === one && tab === i) body.replaceChildren(node);
        } catch (e) {
          if (shownItem === one) body.replaceChildren(h('div', { class: 'alert alert-error' }, e.message));
        }
      };
      const tabs = h('div', { class: 'tabs', role: 'tablist' }, details.tabs.map((t, i) => h('button', { type: 'button', role: 'tab', class: 'tab', onclick: () => show(i) }, t.label)));
      panel.replaceChildren(h('div', { class: 'container-header' }, header(details.title(one), { level: 'h2' })), tabs, body);
      show(Math.min(tab, details.tabs.length - 1));
    }

    function draw() {
      save();
      const shown = filterText ? items.filter((it) => columns.some((c) => String(c.text ? c.text(it) : c.cell(it)).toLowerCase().includes(filterText))) : items;
      const head = header(title, { counter: picked.size ? `${picked.size}/${total ?? items.length}` : (total ?? items.length), description, actions: actions([...picked]) });
      const filterBox = filter
        ? h('div', { class: 'table-tools' }, h('input', {
            class: 'input filter', type: 'search', placeholder: `Find ${title.toLowerCase()}`, value: filterText,
            oninput: (e) => { filterText = e.target.value.toLowerCase(); draw(); setTimeout(() => el.querySelector('.filter').focus(), 0); },
          }))
        : null;
      const toggle = (it, on) => {
        if (selection === 'single') picked.clear();
        on ? picked.add(it) : picked.delete(it);
        onSelect && onSelect([...picked]);
        draw();
      };
      // A click on the row selects just that row, as in the console.
      const pickRow = (it) => (e) => {
        if (!selection || e.target.closest('a, button, input, label')) return;
        picked.clear();
        picked.add(it);
        onSelect && onSelect([...picked]);
        draw();
      };
      const rows = shown.map((it) => h('tr', { class: picked.has(it) ? 'selected' : null, onclick: pickRow(it) },
        selection ? h('td', { class: 'sel' }, h('input', { type: selection === 'single' ? 'radio' : 'checkbox', checked: picked.has(it), 'aria-label': 'Select row', onchange: (e) => toggle(it, e.target.checked) })) : null,
        columns.map((c) => h('td', null, c.cell(it)))));
      const all = selection === 'multi'
        ? h('input', { type: 'checkbox', 'aria-label': 'Select all', checked: items.length > 0 && picked.size === items.length, onchange: (e) => { picked.clear(); if (e.target.checked) for (const i of items) picked.add(i); onSelect && onSelect([...picked]); draw(); } })
        : null;
      el.replaceChildren(
        h('div', { class: 'container-header' }, head, filterBox),
        h('div', { class: 'table-wrap' }, h('table', null,
          h('thead', null, h('tr', null, selection ? h('th', { class: 'sel' }, all) : null, columns.map((c) => h('th', null, c.title)))),
          h('tbody', null, rows.length ? rows : h('tr', null, h('td', { class: 'empty', colspan: columns.length + (selection ? 1 : 0) }, filterText ? 'No matches' : empty))))));
      drawPanel();
    }
    draw();
    return { el: wrap, selected: () => [...picked], redraw: draw };
  }

  // Resolves with the result of onPrimary, or null on cancel. onPrimary may
  // throw to keep the modal open with the error shown.
  // Create and edit forms open as their own page, as in the console; `dialog`
  // keeps an overlay for confirmations, previews and one-time secrets.
  function modal({ title, body, primary = 'Confirm', danger = false, onPrimary = () => true, cancel = 'Cancel', size = '', dialog = false }) {
    if (!dialog) return formPage({ title, body, primary, danger, onPrimary, cancel });
    return new Promise((resolve) => {
      const error = h('div', { class: 'alert alert-error', hidden: true });
      const close = (v) => { overlay.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') close(null); };
      const ok = button(primary, async () => {
        ok.disabled = true;
        try { close(await onPrimary()); } catch (err) { error.textContent = err.message; error.hidden = false; ok.disabled = false; }
      }, danger ? 'danger' : 'primary');
      const overlay = h('div', { class: 'modal-overlay', onclick: (e) => { if (e.target === overlay) close(null); } },
        h('div', { class: `modal ${size}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
          h('div', { class: 'modal-header' }, h('h2', null, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => close(null) }, '✕')),
          h('div', { class: 'modal-body' }, body, error),
          h('div', { class: 'modal-footer' }, cancel ? button(cancel, () => close(null), 'link') : null, primary ? ok : null)));
      document.addEventListener('keydown', onKey);
      document.body.append(overlay);
      const first = overlay.querySelector('input, textarea, select');
      (first || ok).focus();
    });
  }

  // Replaces the page with the form; Cancel puts the list back as it was, and
  // success leaves it to the caller's ctx.refresh() to redraw the route.
  function formPage({ title, body, primary, danger, onPrimary, cancel }) {
    return new Promise((resolve) => {
      const page = document.getElementById('page');
      const crumbs = document.getElementById('breadcrumbs');
      const before = [...page.childNodes];
      const beforeCrumbs = [...crumbs.childNodes];
      const y = window.scrollY;
      const error = h('div', { class: 'alert alert-error', hidden: true });
      // A link to the page under the form changes no hash, so it would do nothing; treat it as Cancel.
      const onLink = (e) => { const a = e.target.closest('a[href^="#"]'); if (a && a.getAttribute('href') === location.hash) { e.preventDefault(); close(null); } };
      document.addEventListener('click', onLink, true);
      const close = (v) => {
        document.removeEventListener('click', onLink, true);
        if (page.contains(form)) { page.replaceChildren(...before); crumbs.replaceChildren(...beforeCrumbs); window.scrollTo(0, y); }
        resolve(v);
      };
      const ok = button(primary, async () => {
        ok.disabled = true;
        try { close(await onPrimary()); } catch (err) { error.textContent = err.message; error.hidden = false; ok.disabled = false; error.scrollIntoView({ block: 'nearest' }); }
      }, danger ? 'danger' : 'primary');
      const form = h('div', { class: 'form-page' },
        h('h1', null, title),
        container(null, body, error),
        h('div', { class: 'form-actions' }, cancel ? button(cancel, () => close(null), 'link') : null, primary ? ok : null));
      const last = crumbs.querySelector('.crumb-current');
      if (last) last.replaceWith(h('a', { class: 'link', href: location.hash }, last.textContent));
      crumbs.append(h('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '›'), h('span', { class: 'crumb-current' }, title));
      page.replaceChildren(form);
      window.scrollTo(0, 0);
      (form.querySelector('input, textarea, select') || ok).focus();
    });
  }

  // Type the name to confirm, the way the console guards deletes.
  function confirmDelete(kind, names, run) {
    const typed = h('input', { class: 'input', placeholder: 'delete' });
    return modal({
      dialog: true,
      title: `Delete ${kind}`,
      danger: true,
      primary: 'Delete',
      body: h('div', null,
        h('p', null, `Delete ${names.length === 1 ? '' : names.length + ' '}${kind}: `, h('strong', null, names.join(', ')), '?'),
        field('To confirm, type "delete"', typed)),
      onPrimary: async () => {
        if (typed.value !== 'delete') throw new Error('Type "delete" to confirm.');
        await run();
        return true;
      },
    });
  }

  const field = (label, control, hint) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), hint ? h('span', { class: 'field-hint' }, hint) : null, control);
  const input = (attrs) => h('input', { class: 'input', ...attrs });
  const textarea = (attrs, value = '') => { const t = h('textarea', { class: 'input code', rows: 8, spellcheck: 'false', ...attrs }); t.value = value; return t; };
  const select = (options, value) => h('select', { class: 'input' }, options.map((o) => h('option', { value: o, selected: o === value }, o)));

  // "Actions ▾" dropdown, as the console groups resource actions.
  // items: [[label, onclick, disabled?]] or null for a divider.
  function actionsMenu(label, items) {
    const list = h('div', { class: 'menu-list actions-list', role: 'menu', hidden: true });
    const close = () => { list.hidden = true; document.removeEventListener('click', close); };
    list.append(...items.map((it) => (it
      ? h('button', { type: 'button', role: 'menuitem', disabled: !!it[2], onclick: (e) => { e.stopPropagation(); close(); guard(it[1])(); } }, it[0])
      : h('hr'))));
    const btn = button(`${label} ▾`, (e) => {
      e.stopPropagation();
      const open = list.hidden;
      document.querySelectorAll('.actions-list').forEach((l) => { l.hidden = true; });
      list.hidden = !open;
      if (open) setTimeout(() => document.addEventListener('click', close), 0);
    });
    return h('div', { class: 'menu actions-menu' }, btn, list);
  }

  // Key/value rows with Remove and "Add new tag", as the console's tag editor.
  // value() -> [{ Key, Value }]; removed() -> keys that were there and are gone.
  function tagEditor(tags = []) {
    const list = h('div', { class: 'tag-rows' });
    const row = (k = '', v = '') => {
      const r = h('div', { class: 'tag-row' }, input({ value: k, placeholder: 'Key', 'aria-label': 'Key' }), input({ value: v, placeholder: 'Value', 'aria-label': 'Value' }),
        button('Remove', () => r.remove(), 'normal'));
      list.append(r);
    };
    for (const t of tags) row(t.Key, t.Value);
    const el = h('div', { class: 'form' }, list, h('div', null, button('Add new tag', () => row())));
    const value = () => [...list.children].map((r) => { const [k, v] = r.querySelectorAll('input'); return { Key: k.value.trim(), Value: v.value }; }).filter((t) => t.Key);
    return { el, value, removed: () => tags.map((t) => t.Key).filter((k) => !value().some((t) => t.Key === k)) };
  }

  const kv = (pairs) => h('dl', { class: 'kv' }, pairs.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v == null || v === '' ? '-' : v))));

  const status = (kind, label) => h('span', { class: `status status-${kind}` }, label);

  // Flashbar at the top of the content area.
  function flash(type, message) {
    const bar = document.getElementById('flashbar');
    const item = h('div', { class: `flash flash-${type}`, role: type === 'error' ? 'alert' : 'status' },
      h('span', null, message), h('button', { class: 'icon-btn', 'aria-label': 'Dismiss', onclick: () => item.remove() }, '✕'));
    bar.append(item);
    if (type === 'success') setTimeout(() => item.remove(), 5000);
  }

  // ISO strings, or epoch numbers in seconds (DynamoDB, Lambda) or milliseconds.
  const time = (s) => {
    if (!s) return '-';
    const n = Number(s);
    return new Date(isNaN(n) ? s : n < 1e11 ? n * 1000 : n).toLocaleString();
  };
  const loading = (label = 'Loading') => h('div', { class: 'loading' }, h('span', { class: 'spinner' }), label);

  globalThis.consoleUi = { h, button, link, header, container, table, modal, confirmDelete, field, input, textarea, select, kv, tagEditor, actionsMenu, status, flash, time, loading };
})();
