// The Bot flow view: the inbox, the hub and every bot's turn on one screen, live.
// The server pushes a snapshot over SSE (/api/bots/flow/stream) whenever it changes; without EventSource or while the
// stream is down the view polls GET /bots/flow. Elapsed times tick locally between snapshots.
// Controls: pause and resume all bots, stop a bot's turn, retry a set-aside message.
import { api, mutate, notify } from '../core/api.js'
import { area, el, fill, svg } from '../core/dom.js'
import { on } from '../core/bus.js'
import { show } from '../core/nav.js'
import { t } from '../core/i18n.js'
import { getToken } from '../core/token.js'

const POLL_MS = 5000
const STATUS = ['pending', 'in_turn', 'scheduled', 'set_aside', 'done']
const MAP_SIZE = 280

let root
let snapshot = null
let skew = 0
let stream = null
let poll = null
let tick = null

export function initFlowView() {
  root = area('flow-view')
  on('tab', (name) => (name === 'flow' ? start() : stop()))
  on('auth-lost', stop)
}

function start() {
  stop()
  load()
  tick = setInterval(updateClocks, 1000)
  const token = getToken()
  if (token === null || !('EventSource' in window)) {
    startPoll()
    return
  }
  stream = new EventSource(`/api/bots/flow/stream?token=${encodeURIComponent(token)}`)
  stream.addEventListener('flow', (event) => paint(JSON.parse(event.data)))
  stream.onopen = stopPoll
  stream.onerror = startPoll
}

function stop() {
  stopPoll()
  clearInterval(tick)
  tick = null
  if (stream !== null) stream.close()
  stream = null
}

function startPoll() {
  if (poll === null) poll = setInterval(load, POLL_MS)
}

function stopPoll() {
  if (poll !== null) clearInterval(poll)
  poll = null
}

async function load() {
  try {
    paint(await api.get('/bots/flow'))
  } catch (error) {
    notify(error.message, true)
  }
}

function paint(next) {
  snapshot = next
  skew = Math.floor(Date.now() / 1000) - next.now
  fill(root, header(next), el('div', { class: 'flow-lanes' }, inboxLane(next), hubLane(next), botsLane(next)), handoffMap(next))
  updateClocks()
}

const nowSec = () => Math.floor(Date.now() / 1000) - skew

function elapsed(sec) {
  const s = Math.max(0, sec)
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}

function updateClocks() {
  for (const node of root.querySelectorAll('[data-since]')) node.textContent = elapsed(nowSec() - Number(node.dataset.since))
  for (const node of root.querySelectorAll('[data-until]')) node.textContent = elapsed(Number(node.dataset.until) - nowSec())
}

function header(s) {
  const hub = s.hub
  const toggle = hub.paused
    ? el('button', { type: 'button', class: 'primary', 'data-action': 'resume', onclick: () => act('/bots/resume') }, t('bots.resume', 'Resume all bots'))
    : el('button', { type: 'button', 'data-action': 'pause', onclick: () => act('/bots/pause') }, t('bots.pause', 'Pause all bots'))
  return el('header', { class: 'flow-head' },
    el('h2', { text: t('nav.flow', 'Bot flow') }),
    el('span', { class: `flow-live ${stream && stream.readyState === 1 ? 'on' : ''}`, text: t('flow.live', 'live') }),
    hub.paused ? el('span', { class: 'badge flow-paused', text: `${t('bots.paused', 'Paused')}${hub.pause_reason ? ` · ${hub.pause_reason}` : ''}` }) : null,
    el('span', { class: 'flow-spacer' }),
    toggle)
}

function lane(name, title, ...children) {
  return el('section', { class: `flow-lane flow-${name}`, 'data-lane': name }, el('h3', { text: title }), ...children)
}

function inboxLane(s) {
  const counts = el('div', { class: 'flow-counts' }, STATUS.map((status) =>
    el('span', { class: `flow-count st-${status}`, 'data-count': status },
      el('b', { text: s.inbox.counts[status] }), ' ', t(`flow.status.${status}`, status))))
  const list = s.inbox.recent.length === 0
    ? el('p', { class: 'muted', text: t('flow.inbox_empty', 'No messages between bots yet.') })
    : el('ol', { class: 'flow-messages' }, s.inbox.recent.map(message))
  return lane('inbox', t('flow.inbox', 'Message inbox'), counts, list)
}

function message(m) {
  const retry = m.status === 'set_aside'
    ? el('button', { type: 'button', class: 'link', 'data-action': 'retry', onclick: () => act(`/bots/messages/${m.id}/retry`) }, t('flow.retry', 'Retry'))
    : null
  return el('li', { class: `flow-message st-${m.status}`, 'data-message': m.id },
    el('div', { class: 'flow-route' },
      el('span', { class: 'flow-dot', 'aria-hidden': 'true' }),
      el('span', { text: `${m.sender} → ${m.recipient}` }),
      el('span', { class: 'flow-tag', text: t(`flow.status.${m.status}`, m.status) }),
      m.status === 'scheduled' ? el('span', { class: 'muted', 'data-until': m.deliver_at }) : null,
      m.attempts > 0 ? el('span', { class: 'muted', text: `${t('flow.attempts', 'attempts')} ${m.attempts}` }) : null,
      retry),
    el('div', { class: 'flow-body', text: m.body }))
}

function hubLane(s) {
  const hub = s.hub
  const owner = hub.in_process
    ? t('flow.hub_here', 'Running in this server')
    : hub.lease ? `${t('flow.hub_other', 'Running in another process')} (pid ${hub.lease.pid})` : t('flow.hub_none', 'No worker is running')
  const row = (label, value) => el('div', { class: 'flow-kv' }, el('span', { class: 'muted', text: label }), el('span', {}, value))
  const slots = el('div', { class: 'flow-slots', 'aria-label': `${hub.slots.used}/${hub.slots.max}` },
    Array.from({ length: hub.slots.max }, (_, i) => el('span', { class: i < hub.slots.used ? 'used' : '' })))
  return lane('hub', t('flow.hub', 'Hub (worker)'),
    el('p', { class: 'flow-owner', text: owner }),
    row(t('flow.slots', 'Turn slots'), [slots, ` ${hub.slots.used}/${hub.slots.max}`]),
    row(t('flow.timeout', 'Turn time limit'), `${hub.turn_timeout_min}m`),
    row(t('flow.model_turns', 'Model turns per bot turn'), String(hub.model_turn_limit)),
    row(t('flow.handover', 'Session handover at'), `${Math.round(hub.handover_tokens / 1000)}k tokens`),
    row(t('flow.next_delivery', 'Next scheduled message'),
      hub.next_delivery_at ? el('span', { 'data-until': hub.next_delivery_at }) : t('wf.none', 'none')))
}

function botsLane(s) {
  const cards = s.bots.map((bot) => {
    const turn = bot.turn
    const state = !bot.enabled ? 'off' : turn ? (turn.stopping ? 'stopping' : 'running') : bot.pending > 0 ? 'waiting' : 'idle'
    const open = el('button', { type: 'button', class: 'link flow-name', onclick: () => show('bot', bot.name) }, bot.name)
    const lines = [el('div', { class: 'flow-bot-head' }, el('span', { class: 'flow-dot', 'aria-hidden': 'true' }), open,
      el('span', { class: 'flow-tag', text: t(`flow.bot.${state}`, state) }))]
    if (turn) {
      lines.push(el('div', { class: 'flow-kv' },
        el('span', {}, `#${turn.id} · `, el('span', { 'data-since': turn.started_at })),
        el('span', { class: 'muted', text: `${turn.messages} ${t('flow.msgs', 'msgs')} · ${turn.joins} ${t('flow.joins', 'joined')} · ${turn.tool_calls} ${t('flow.tools', 'tool calls')}` })))
      if (turn.last_step) lines.push(el('div', { class: 'flow-step' }, el('code', { text: turn.last_step.tool }), ' ', turn.last_step.detail))
      if (!turn.stopping) {
        lines.push(el('button', { type: 'button', 'data-action': 'cancel', onclick: () => act(`/bots/${encodeURIComponent(bot.name)}/cancel`) }, t('chat.stop', 'Stop')))
      }
    } else if (bot.last_turn) {
      const outcome = bot.last_turn.outcome ?? '?'
      lines.push(el('div', { class: 'flow-kv muted' },
        el('span', { text: `${t('flow.last', 'last turn')}: ${t(`flow.outcome.${outcome}`, outcome)}` }),
        bot.last_turn.ended_at ? el('span', {}, el('span', { 'data-since': bot.last_turn.ended_at }), ` ${t('flow.ago', 'ago')}`) : null))
      if (bot.last_turn.error) lines.push(el('div', { class: 'flow-error', text: bot.last_turn.error }))
    }
    if (bot.pending > 0) lines.push(el('div', { class: 'muted', text: `${t('flow.pending_for', 'waiting messages')}: ${bot.pending}` }))
    if (bot.context_tokens !== null && bot.context_window) {
      const pct = Math.min(100, Math.round((bot.context_tokens / bot.context_window) * 100))
      lines.push(el('div', { class: 'flow-context', title: `${bot.context_tokens}/${bot.context_window}` },
        el('span', { style: { width: `${pct}%` } })))
    }
    return el('article', { class: `flow-bot st-${state}`, 'data-bot-card': bot.name }, lines)
  })
  return lane('bots', t('flow.bots', 'Bot turns'), el('div', { class: 'flow-bots' }, cards))
}

// Bots on a circle, the last bot-to-bot messages as arrows. An arrow whose message is still open is drawn solid.
function handoffMap(s) {
  const box = el('section', { class: 'flow-lane flow-map', 'data-lane': 'handoffs' }, el('h3', { text: t('flow.handoffs', 'Bot → bot messages') }))
  if (s.handoffs.length === 0) {
    box.append(el('p', { class: 'muted', text: t('flow.no_handoffs', 'No bot has sent another bot a message yet.') }))
    return box
  }
  const names = s.bots.map((b) => b.name)
  const c = MAP_SIZE / 2
  const r = c - 40
  const at = new Map(names.map((name, i) => {
    const a = (2 * Math.PI * i) / names.length - Math.PI / 2
    return [name, { x: c + r * Math.cos(a), y: c + r * Math.sin(a) }]
  }))
  const map = svg('svg', { viewBox: `0 0 ${MAP_SIZE} ${MAP_SIZE}`, width: MAP_SIZE, height: MAP_SIZE, role: 'img', 'aria-label': t('flow.handoffs', 'Bot → bot messages') })
  const defs = svg('defs')
  const marker = svg('marker', { id: 'flow-arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' })
  marker.append(svg('path', { d: 'M0 0L10 5L0 10z', class: 'flow-arrowhead' }))
  defs.append(marker)
  map.append(defs)
  const seen = new Map()
  for (const h of s.handoffs) {
    const key = `${h.sender}>${h.recipient}`
    const prev = seen.get(key)
    if (prev) prev.n += 1
    else seen.set(key, { ...h, n: 1 })
  }
  for (const h of seen.values()) {
    const a = at.get(h.sender)
    const b = at.get(h.recipient)
    if (!a || !b) continue
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = Math.hypot(dx, dy) || 1
    const pad = 18
    const open = h.status === 'pending' || h.status === 'in_turn' || h.status === 'scheduled'
    const line = svg('line', {
      x1: a.x + (dx / len) * pad, y1: a.y + (dy / len) * pad, x2: b.x - (dx / len) * pad, y2: b.y - (dy / len) * pad,
      class: `flow-edge st-${h.status}${open ? ' open' : ''}`, 'marker-end': 'url(#flow-arrow)', 'data-edge': `${h.sender}>${h.recipient}`,
    })
    const title = svg('title')
    title.textContent = `${h.sender} → ${h.recipient} ×${h.n} (${t(`flow.status.${h.status}`, h.status)})`
    line.append(title)
    map.append(line)
  }
  const busy = new Set(s.bots.filter((b) => b.turn).map((b) => b.name))
  for (const [name, p] of at) {
    map.append(svg('circle', { cx: p.x, cy: p.y, r: 14, class: `flow-node${busy.has(name) ? ' busy' : ''}` }))
    const label = svg('text', { x: p.x, y: p.y < c ? p.y - 20 : p.y + 30, 'text-anchor': 'middle', class: 'flow-label' })
    label.textContent = name
    map.append(label)
  }
  box.append(map)
  return box
}

async function act(path) {
  if (await mutate(() => api.post(path))) load()
}

export const _forTest = { elapsed, get snapshot() { return snapshot } }
