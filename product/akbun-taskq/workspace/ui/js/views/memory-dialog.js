// A bot's memory directory: index.md (sent with every turn), notes/ and progress/. The user reads and edits the same
// files the bot keeps with its memory tools; each save names the revision it started from, so an edit the bot made
// meanwhile is not overwritten unseen. Opened from the bot's right-click menu.
import { api, mutate, notify } from '../core/api.js'
import { area, clear, el } from '../core/dom.js'
import { applyLanguage, currentLanguage, t } from '../core/i18n.js'

let dialog
let text
let bot = null
let path = 'index.md'
let revision = 0

function init() {
  if (dialog) return
  dialog = area('memory-dialog')
  text = area('memory-text')
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close())
  text.addEventListener('input', count)
  area('memory-form').addEventListener('submit', async (event) => {
    event.preventDefault()
    await save()
  })
  area('memory-new').addEventListener('click', () => {
    const input = area('memory-new-path')
    const next = input.value.trim()
    if (!next) return
    input.value = ''
    select(next).catch((error) => { area('memory-error').textContent = error.message })
  })
  area('memory-delete').addEventListener('click', async () => {
    if (await mutate(() => api.del(`/bots/${bot}/memory/file`, { path }), `${path} ${t('memory.deleted', 'deleted')}`)) {
      await load('index.md')
    }
  })
  area('memory-folder').addEventListener('click', () => mutate(() => api.post('/open-folder', { target: 'memory', bot })))
}

function count() {
  const limit = path === 'index.md' ? 16000 : 20000
  area('memory-count').textContent = `${text.value.length.toLocaleString()} / ${limit.toLocaleString()}`
}

async function save() {
  try {
    const saved = await api.put(`/bots/${bot}/memory/file`, { path, body: text.value, base_revision: revision })
    revision = saved.revision
    notify(`${bot}: ${path} ✓`)
    await load(path)
  } catch (error) {
    area('memory-error').textContent = error.message
  }
}

function when(sec) {
  return new Date(sec * 1000).toLocaleString()
}

async function select(next) {
  area('memory-error').textContent = ''
  const file = await api.get(`/bots/${bot}/memory/file?path=${encodeURIComponent(next)}`)
  path = file.path
  revision = file.revision
  text.value = file.body ?? ''
  text.maxLength = path === 'index.md' ? 16000 : 20000
  area('memory-path').textContent = file.revision ? `${path} · r${file.revision}` : `${path} · ${t('memory.unsaved', 'new, not saved yet')}`
  area('memory-delete').hidden = path === 'index.md' || !file.revision
  for (const button of area('memory-files').querySelectorAll('button')) button.setAttribute('aria-current', String(button.dataset.path === path))
  const history = clear(area('memory-history'))
  for (const entry of file.history) {
    const restore = el('button', { type: 'button', text: t('memory.restore', 'Load') })
    restore.disabled = entry.body === null
    restore.addEventListener('click', () => {
      text.value = entry.body ?? ''
      count()
    })
    history.append(el('li', {}, `r${entry.revision} · ${entry.updated_by} · ${when(entry.updated_at)}${entry.body === null ? ` · ${t('memory.deleted', 'deleted')}` : ''} `, restore))
  }
  count()
}

async function load(selected) {
  const memory = await api.get(`/bots/${bot}/memory`)
  const list = clear(area('memory-files'))
  const files = memory.files.some((f) => f.path === 'index.md') ? memory.files : [{ path: 'index.md', revision: 0 }, ...memory.files]
  for (const file of files) {
    const button = el('button', { type: 'button', text: file.path })
    button.dataset.path = file.path
    button.title = file.revision ? `r${file.revision} · ${file.updated_by} · ${when(file.updated_at)}` : ''
    button.addEventListener('click', () => void select(file.path))
    list.append(el('li', {}, button))
  }
  await select(files.some((f) => f.path === selected) ? selected : 'index.md')
}

export async function openMemory(name) {
  init()
  bot = name
  area('memory-error').textContent = ''
  area('memory-title').textContent = `${name} · ${t('memory.title', 'Memory')}`
  applyLanguage(currentLanguage(), dialog)
  try {
    await load('index.md')
    dialog.showModal()
    text.focus()
  } catch (error) {
    notify(error.message, true)
  }
}
