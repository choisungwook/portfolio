import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/api/server.ts'
import { endTurn, postMessage, startTurn } from '../src/db/team.ts'
import { flowSnapshot } from '../src/team/flow.ts'
import { nowSec } from '../src/time.ts'
import { seedTestBots, setup, TOKEN, type TestEnv } from './helpers.ts'

describe('bot flow', () => {
  let env: TestEnv
  test.beforeEach(async () => {
    env = setup()
    await seedTestBots(env.db)
  })
  test.afterEach(() => env.cleanup())

  const app = () => createApp({ db: env.db, config: env.config }, TOKEN)
  const headers = () => ({ host: `127.0.0.1:${env.config.port}`, 'x-taskq-token': TOKEN })
  const status = (id: number) => flowSnapshot(env.db, env.config).inbox.recent.find((m) => m.id === id)?.status

  test('[critical] every message lands in exactly one status as it moves through a turn', () => {
    const later = postMessage(env.db, { sender: 'user', recipient: 'coder', body: 'later', deliver_at: nowSec() + 3600 })
    const now = postMessage(env.db, { sender: 'reviewer', recipient: 'coder', body: 'review done' })
    assert.equal(status(later), 'scheduled')
    assert.equal(status(now), 'pending')
    const started = startTurn(env.db, 'coder', 10)!
    assert.equal(status(now), 'in_turn')
    const snap = flowSnapshot(env.db, env.config)
    assert.equal(snap.bots.find((b) => b.name === 'coder')?.turn?.id, started.turn.id)
    assert.equal(snap.inbox.counts.in_turn, 1)
    assert.equal(snap.inbox.counts.scheduled, 1)
    env.db.prepare('UPDATE team_turns SET writes = 1 WHERE id = ?').run(started.turn.id)
    endTurn(env.db, started.turn.id, { outcome: 'failed', error: 'boom' }, 3)
    assert.equal(status(now), 'set_aside')
    assert.equal(flowSnapshot(env.db, env.config).bots.find((b) => b.name === 'coder')?.last_turn?.outcome, 'failed')
  })

  test('only bot-to-bot messages count as handoffs, and messages to the user stay out of the inbox', () => {
    postMessage(env.db, { sender: 'user', recipient: 'coder', body: 'from user' })
    postMessage(env.db, { sender: 'coder', recipient: 'user', body: 'to user' })
    postMessage(env.db, { sender: 'coder', recipient: 'reviewer', body: 'please review' })
    const quiet = postMessage(env.db, { sender: 'user', recipient: 'coder', body: 'note', quiet: true })
    assert.equal(status(quiet), 'done', 'a message read without a turn is never in a turn')
    const snap = flowSnapshot(env.db, env.config)
    assert.deepEqual(snap.handoffs.map((h) => `${h.sender}>${h.recipient}`), ['coder>reviewer'])
    assert.equal(snap.inbox.recent.some((m) => m.recipient === 'user'), false)
    assert.equal(snap.hub.in_process, false)
  })

  test('/bots/flow is the snapshot, not a bot named flow', async () => {
    const res = await app().request('/api/bots/flow', { headers: headers() })
    assert.equal(res.status, 200)
    const body = await res.json() as { bots: { name: string }[]; hub: { slots: { max: number } } }
    assert.ok(body.bots.some((b) => b.name === 'coder'))
    assert.equal(body.hub.slots.max, env.config.bots.maxConcurrentTurns)
  })

  test('retry puts a set-aside message back in the inbox and refuses any other message', async () => {
    const id = postMessage(env.db, { sender: 'user', recipient: 'coder', body: 'do it' })
    const started = startTurn(env.db, 'coder', 10)!
    env.db.prepare('UPDATE team_turns SET writes = 1 WHERE id = ?').run(started.turn.id)
    endTurn(env.db, started.turn.id, { outcome: 'failed' }, 3)
    const retry = () => app().request(`/api/bots/messages/${id}/retry`, { method: 'POST', headers: { ...headers(), 'content-type': 'application/json' }, body: '{}' })
    assert.equal((await retry()).status, 200)
    assert.equal(status(id), 'pending')
    assert.equal((await retry()).status, 409)
    const off = postMessage(env.db, { sender: 'user', recipient: 'reviewer', body: 'x' })
    env.db.prepare('UPDATE team_messages SET failed_at = 1 WHERE id = ?').run(off)
    env.db.prepare('UPDATE team_agents SET enabled = 0 WHERE name = ?').run('reviewer')
    assert.equal((await app().request(`/api/bots/messages/${off}/retry`, { method: 'POST', headers: { ...headers(), 'content-type': 'application/json' }, body: '{}' })).status, 409)
  })

  test('the stream accepts the token in the query and sends a first snapshot', async () => {
    const res = await app().request(`/api/bots/flow/stream?token=${TOKEN}`, { headers: { host: `127.0.0.1:${env.config.port}` } })
    assert.equal(res.status, 200)
    const reader = res.body!.getReader()
    const { value } = await reader.read()
    assert.match(new TextDecoder().decode(value), /event: flow/)
    await reader.cancel()
  })
})
