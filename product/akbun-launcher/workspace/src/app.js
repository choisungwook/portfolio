// The launcher page: one input, one result list, keyboard only. Apps, provider
// items, snippets and commands are searched in the page; files are
// searched in Rust over an in-memory index, and their rows join the list when
// the answer arrives.

const search = globalThis.launcherSearch;
const tauri = window.__TAURI__;
// Outside the app (a static server for checking the layout) there is no IPC,
// so sample data stands in and every action is a no-op.
const samples = {
  apps_list: ['Calculator', 'Calendar', 'Safari', 'Terminal'].map((name) => ({ name, path: `/Applications/${name}.app` })),
  files_search: [{ name: 'calendar-notes.md', path: '/Users/me/Documents/calendar-notes.md', is_dir: false }],
  snippets_list: [{ name: 'Email signature', text: 'Best regards,\nakbun' }],
  items_list: [{ kind: 'Project', name: 'portfolio', sub: '/Users/me/git/portfolio', open: 'vscode://file/Users/me/git/portfolio' }],
  clipboard_list: ['https://example.com/a/very/long/link', 'second copied line\nwith two lines'],
};
const invoke = tauri ? tauri.core.invoke : async (cmd) => samples[cmd] ?? null;

const BAR_HEIGHT = 64;
const ROW_HEIGHT = 44;
const LIST_PADDING = 13; // 6px padding top and bottom plus the 1px border
const VISIBLE_ROWS = 9; // the list scrolls past this

const PLACEHOLDER = {
  main: 'Search apps, projects, files, snippets, or type math',
  clipboard: 'Search clipboard history',
};

const query = document.getElementById('query');
const list = document.getElementById('results');

let mode = 'main';
let apps = [];
let snippets = [];
let items = [];
let clips = [];
let autostart = false;
let fileHits = [];
let rows = [];
let selected = 0;

const copy = (text) => invoke('copy_text', { text });
const firstLine = (text) => text.trim().split('\n')[0].slice(0, 120);
const snap = (name, action) => ({ kind: 'Window', name, run: () => invoke('window_snap', { action }) });

const commands = () => [
  {
    kind: 'Command',
    name: 'Clipboard History',
    sub: 'Last 50 copied texts, kept in memory only',
    run: async () => {
      clips = await invoke('clipboard_list');
      setMode('clipboard');
      return 'stay';
    },
  },
  { kind: 'Command', name: 'Clear Clipboard History', run: () => invoke('clipboard_clear') },
  { kind: 'Command', name: 'Open Snippets File', sub: 'Add snippets as name and text', run: () => invoke('snippets_open') },
  { kind: 'Command', name: 'Open Providers File', sub: 'Add commands that list searchable items', run: () => invoke('providers_open') },
  snap('Left Half', 'left-half'),
  snap('Right Half', 'right-half'),
  snap('Top Half', 'top-half'),
  snap('Bottom Half', 'bottom-half'),
  snap('Maximize Window', 'maximize'),
  snap('Center Window', 'center'),
  { kind: 'Command', name: 'Check for Updates…', run: () => invoke('update_check') },
  {
    kind: 'Command',
    name: 'Launch at Login',
    sub: autostart ? 'On. Choose to turn off' : 'Off. Choose to turn on',
    run: async () => {
      autostart = await invoke('autostart_toggle');
    },
  },
  { kind: 'Command', name: 'Open Settings File', sub: 'Shortcut. Applies on restart', run: () => invoke('settings_open') },
  { kind: 'Command', name: 'Quit akbun-launcher', run: () => invoke('quit') },
];

function mainRows(q) {
  const out = [];
  const value = search.calc(q);
  if (value !== null) {
    out.push({ kind: 'Math', name: `= ${value}`, sub: 'Enter copies the result', run: () => copy(String(value)) });
  }
  for (const app of search.rank(apps, q, 6)) {
    out.push({ kind: 'App', name: app.name, sub: app.path, run: () => invoke('app_open', { path: app.path }) });
  }
  for (const item of search.rank(items, q, 6)) {
    out.push({ kind: item.kind, name: item.name, sub: item.sub, run: () => invoke('item_open', { open: item.open }) });
  }
  // Hits from the previous keystroke stay while they still match, so the
  // list does not flicker while Rust answers.
  const lower = q.toLowerCase();
  for (const hit of fileHits.filter((h) => h.name.toLowerCase().includes(lower))) {
    out.push({
      kind: hit.is_dir ? 'Folder' : 'File',
      name: hit.name,
      sub: hit.path,
      run: () => invoke('file_open', { path: hit.path }),
      reveal: () => invoke('file_reveal', { path: hit.path }),
    });
  }
  for (const s of search.rank(snippets, q, 3)) {
    out.push({ kind: 'Snippet', name: s.name, sub: firstLine(s.text), run: () => copy(s.text) });
  }
  out.push(...search.rank(commands(), q, 4));
  out.push({ kind: 'Web', name: `Search the web for “${q}”`, run: () => invoke('web_search', { query: q }) });
  return out;
}

function clipboardRows(q) {
  const lower = q.toLowerCase();
  return clips
    .filter((text) => text.toLowerCase().includes(lower))
    .map((text) => ({ kind: 'Clip', name: firstLine(text), sub: `${text.length} characters`, run: () => copy(text) }));
}

function buildRows(text) {
  const q = text.trim();
  if (mode === 'clipboard') return clipboardRows(q);
  return q ? mainRows(q) : [];
}

function render() {
  list.replaceChildren(
    ...rows.map((row, index) => {
      const li = document.createElement('li');
      li.role = 'option';
      li.setAttribute('aria-selected', String(index === selected));
      const text = document.createElement('span');
      text.className = 'text';
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = row.name;
      text.append(name);
      if (row.sub) {
        const sub = document.createElement('span');
        sub.className = 'sub';
        sub.textContent = row.sub;
        text.append(sub);
      }
      const kind = document.createElement('span');
      kind.className = 'kind';
      kind.textContent = row.kind;
      li.append(text, kind);
      li.addEventListener('mousemove', () => select(index));
      li.addEventListener('click', () => activate(index, false));
      return li;
    }),
  );
  const shown = Math.min(rows.length, VISIBLE_ROWS);
  invoke('launcher_resize', { height: BAR_HEIGHT + (shown ? shown * ROW_HEIGHT + LIST_PADDING : 0) });
}

function select(index) {
  if (index === selected) return;
  selected = index;
  for (const [i, li] of [...list.children].entries()) li.setAttribute('aria-selected', String(i === selected));
  list.children[selected]?.scrollIntoView({ block: 'nearest' });
}

// Cmd or Ctrl with Enter shows a file in its folder instead of opening it.
async function activate(index, reveal) {
  const row = rows[index];
  if (!row) return;
  let stay;
  try {
    stay = await (reveal && row.reveal ? row.reveal() : row.run());
  } catch (error) {
    console.error(error);
  }
  if (stay !== 'stay') invoke('launcher_hide');
}

function update() {
  if (query.value.trim().length < 2) fileHits = [];
  rows = buildRows(query.value);
  selected = 0;
  render();
  searchFiles(query.value.trim());
}

async function searchFiles(q) {
  if (mode !== 'main' || q.length < 2) return;
  const hits = await invoke('files_search', { query: q });
  if (mode !== 'main' || query.value.trim() !== q) return;
  // File rows land above snippets and commands, so keep the row the user
  // picked selected rather than whatever now sits at its index.
  const picked = rows[selected];
  fileHits = hits;
  rows = buildRows(q);
  const same = rows.findIndex((r) => r.kind === picked?.kind && r.name === picked?.name);
  selected = same >= 0 ? same : 0;
  render();
}

function setMode(next) {
  mode = next;
  query.placeholder = PLACEHOLDER[mode];
  query.value = '';
  update();
  query.focus();
}

async function refresh() {
  setMode('main');
  // Providers run scripts and can take up to a few seconds, so their items
  // join the list on their own instead of holding back the apps.
  invoke('items_list').then((list) => {
    items = list ?? [];
    if (mode === 'main' && query.value.trim()) update();
  });
  [apps, autostart, snippets] = await Promise.all([invoke('apps_list'), invoke('autostart_get'), invoke('snippets_list')]);
}

query.addEventListener('input', update);
query.addEventListener('keydown', (event) => {
  if (event.isComposing) return; // Korean and other IME input confirms with Enter
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    if (rows.length) select((selected + step + rows.length) % rows.length);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    activate(selected, event.metaKey || event.ctrlKey);
  } else if (event.key === 'Escape') {
    // Escape clears the query, then leaves a mode, then hides.
    if (query.value) {
      query.value = '';
      update();
    } else if (mode !== 'main') {
      setMode('main');
    } else {
      invoke('launcher_hide');
    }
  }
});

tauri?.event.listen('launcher://shown', refresh);
refresh();
