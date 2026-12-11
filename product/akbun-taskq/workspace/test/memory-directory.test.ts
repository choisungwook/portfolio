import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { MIGRATIONS } from '../src/db/open.ts'
import { getMemoryFile, listMemoryFiles, memoryHistory, writeMemoryFile, deleteMemoryFile } from '../src/db/memory-files.ts'
import { USER, listAgents, getAgent, listTurns, postMessage } from '../src/db/team.ts'
import { memoryDir, memoryView, mirrorAllMemory, writeMemory } from '../src/team/memory.ts'
import { systemFor } from '../src/team/prompt.ts'
import { teamTools } from '../src/team/tools.ts'
import { hybridSearch } from '../src/team/search.ts'
import { createTeamHub, type TeamHub } from '../src/team/hub.ts'
import type { TeamBackend } from '../src/team/types.ts'
import { acquireInstance, InstanceTaken } from '../src/db/instance.ts'
import { seedTestBots, setup, waitFor, type TestEnv } from './helpers.ts'

describe('memory directory', () => {
  let env: TestEnv
  test.beforeEach(async () => {
    env = setup()
    await seedTestBots(env.db)
  })
  test.afterEach(() => env.cleanup())

  const write = (agent: string, path: string, body: string, base_revision?: number) =>
    writeMemoryFile(env.db, { agent, path, body, author: agent, base_revision })

  test('[critical] one bot never reads or overwrites another bot\'s files', () => {
    assert.deepEqual(write('coder', 'notes/repo.md', 'coder notes'), { ok: true, revision: 1 })
    assert.deepEqual(write('reviewer', 'notes/repo.md', 'reviewer notes'), { ok: true, revision: 1 })
    assert.equal(getMemoryFile(env.db, 'coder', 'notes/repo.md')?.body, 'coder notes')
    assert.equal(getMemoryFile(env.db, 'reviewer', 'notes/repo.md')?.body, 'reviewer notes')
    const coderTools = teamTools({ db: env.db, config: env.config, agent: 'coder', search: hybridSearch(env.db) })
    const list = coderTools.find((t) => t.name === 'memory_list')!.handler({}) as { files: { path: string }[] }
    assert.deepEqual(list.files.map((f) => f.path), ['notes/repo.md'])
  })

  test('[critical] a write from an older revision is refused with the current text', () => {
    write('coder', 'progress/export.md', 'step 1 done')
    const stale = write('coder', 'progress/export.md', 'overwrite', 0)
    assert.equal(stale.ok, false)
    assert.equal(stale.ok === false && stale.current?.body, 'step 1 done')
    assert.deepEqual(write('coder', 'progress/export.md', 'step 2 done', 1), { ok: true, revision: 2 })
  })

  test('paths stay inside the layout and index.md is never deleted', () => {
    for (const path of ['../x.md', 'notes/a/b.md', 'notes/Big.md', 'other/x.md', 'index.txt']) assert.equal(write('coder', path, 'x').ok, false, path)
    assert.match(deleteMemoryFile(env.db, 'coder', 'index.md', 'user') ?? '', /cannot be deleted/)
  })

  test('a deleted file keeps its history and continues its revision numbers', () => {
    write('coder', 'notes/a.md', 'one')
    assert.equal(deleteMemoryFile(env.db, 'coder', 'notes/a.md', 'user'), null)
    assert.equal(getMemoryFile(env.db, 'coder', 'notes/a.md'), undefined)
    assert.deepEqual(write('coder', 'notes/a.md', 'two'), { ok: true, revision: 3 })
    assert.deepEqual(memoryHistory(env.db, 'coder', 'notes/a.md').map((r) => [r.revision, r.body, r.updated_by]), [[3, 'two', 'coder'], [2, null, 'user'], [1, 'one', 'coder']])
  })

  test('a turn starts with index.md, the other files by name and what the bot last told the user', () => {
    write('coder', 'index.md', 'prefers pnpm; see notes/repo.md')
    write('coder', 'notes/repo.md', 'monorepo with turbo\nmore lines')
    postMessage(env.db, { sender: 'coder', recipient: USER, body: 'PR #9 is ready' })
    const view = memoryView(env.db, 'coder')
    assert.deepEqual(view.files.map((f) => [f.path, f.first_line]), [['notes/repo.md', 'monorepo with turbo']])
    const system = systemFor(getAgent(env.db, 'coder')!, listAgents(env.db), env.config, env.home, env.home, env.home, view)
    assert.match(system, /index\.md:\nprefers pnpm; see notes\/repo\.md/)
    assert.match(system, /- notes\/repo\.md \(revision 1, .*\): monorepo with turbo/)
    assert.match(system, /What you last told the user.*\n- .*PR #9 is ready/)
  })

  test('the memory tools write index.md by default and mirror files for the user to open', () => {
    const tools = teamTools({ db: env.db, config: env.config, agent: 'coder', search: hybridSearch(env.db) })
    const call = (name: string, args: Record<string, unknown>) => tools.find((t) => t.name === name)!.handler(args) as Record<string, unknown>
    call('memory_write', { text: 'first', mode: 'replace' })
    call('memory_write', { path: 'progress/t-1.md', text: 'done: tests', mode: 'append' })
    assert.equal(call('memory_read', { path: 'index.md' }).body, 'first')
    assert.equal(readFileSync(join(memoryDir(env.config, 'coder'), 'progress', 't-1.md'), 'utf8'), 'done: tests')
    call('memory_delete', { path: 'progress/t-1.md' })
    assert.equal(existsSync(join(memoryDir(env.config, 'coder'), 'progress', 't-1.md')), false)
  })

  test('the mirror is rebuilt from the database, so a hand edit does not stick', async () => {
    writeMemory(env.db, env.config, { agent: 'coder', path: 'notes/a.md', body: 'from db', author: 'coder' })
    const { writeFileSync } = await import('node:fs')
    writeFileSync(join(memoryDir(env.config, 'coder'), 'notes', 'a.md'), 'edited by hand')
    mirrorAllMemory(env.db, env.config, 'coder')
    assert.equal(readFileSync(join(memoryDir(env.config, 'coder'), 'notes', 'a.md'), 'utf8'), 'from db')
  })

  test('deleting a bot deletes its memory', async () => {
    write('coder', 'notes/a.md', 'x')
    const { deleteAgent } = await import('../src/db/team.ts')
    deleteAgent(env.db, 'coder')
    assert.deepEqual(listMemoryFiles(env.db, 'coder'), [])
  })
})

test('migration 014 moves the old memory text into index.md', () => {
  const db = new DatabaseSync(':memory:')
  const schema = (name: string) => readFileSync(join(import.meta.dirname, '..', 'src', 'db', 'schema', name), 'utf8')
  for (const name of MIGRATIONS.slice(0, MIGRATIONS.indexOf('014_memory_files.sql'))) db.exec(schema(name))
  db.prepare(`INSERT INTO team_agents (name, role, description, instructions, memory, created_at) VALUES ('coder', 'coder', '', '', 'old notes', 1)`).run()
  db.exec(schema('014_memory_files.sql'))
  assert.deepEqual({ ...db.prepare("SELECT path, body, revision FROM team_memory_files WHERE agent = 'coder'").get() }, { path: 'index.md', body: 'old notes', revision: 1 })
  assert.equal(db.prepare("SELECT memory FROM team_agents WHERE name = 'coder'").get()?.memory, '')
  db.close()
})

describe('one worker per data folder', () => {
  let env: TestEnv
  test.beforeEach(() => {
    env = setup()
  })
  test.afterEach(() => env.cleanup())

  test('[critical] a second taskq on the same data folder is refused while the first is alive', () => {
    const first = acquireInstance(env.db, 1001, () => true)
    assert.throws(() => acquireInstance(env.db, 1002, () => true), InstanceTaken)
    first.release()
    acquireInstance(env.db, 1002, () => true).release()
  })

  test('a lease whose process is gone is taken over, and the old holder sees it lost', () => {
    const first = acquireInstance(env.db, 1001, () => true)
    const second = acquireInstance(env.db, 1002, (pid) => pid !== 1001)
    assert.equal(first.renew(), false)
    assert.equal(second.renew(), true)
  })
})

describe('turn watchdog', () => {
  let env: TestEnv
  let hub: TeamHub | undefined
  test.beforeEach(async () => {
    env = setup()
    await seedTestBots(env.db)
  })
  test.afterEach(async () => {
    await hub?.stop()
    hub = undefined
    env.cleanup()
  })

  test('[critical] a turn that never returns is stopped and counts as failed', async () => {
    env.config.bots.turnTimeoutMin = 0.003
    const backend: TeamBackend = {
      runTurn: (_config, request) => new Promise((resolve) => {
        request.signal.addEventListener('abort', () => resolve({ outcome: 'failed', error: 'aborted' }), { once: true })
      }),
    }
    postMessage(env.db, { sender: USER, recipient: 'coder', body: 'hello' })
    hub = createTeamHub({ db: env.db, config: env.config, backend, retryAfterSec: 3600 })
    await hub.start()
    await waitFor(() => listTurns(env.db, 5).some((t) => t.agent === 'coder' && t.ended_at !== null))
    const turn = listTurns(env.db, 5).find((t) => t.agent === 'coder')!
    assert.equal(turn.outcome, 'failed')
    assert.match(turn.error ?? '', /longer than 0.003 minutes/)
  })
})
