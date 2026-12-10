// Model-based test: random command sequences run against the real SQLite functions and a small in-memory model.
// After every command the two must agree, and no lock_key may have two active tasks. fast-check prints the seed and
// the shrunk command list on failure; rerun with { seed, path } from that report to replay it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { claimTask, getTask, moveStatus, releaseTask } from '../src/db/tasks.ts'
import { retryTask } from '../src/db/operator.ts'
import type { Db } from '../src/db/open.ts'
import type { TaskStatus } from '../src/types.ts'
import { addTask, setup } from './helpers.ts'

const ACTIVE: TaskStatus[] = ['running', 'needs_approval', 'needs_auth']
const LOCKS = [null, 'repo-a', 'repo-b']
const RUNNERS = ['runner-a', 'runner-b']
// What a run ends as. needs_auth keeps the lock: the task still holds its session.
const RELEASE_TO: TaskStatus[] = ['ready', 'done', 'failed', 'review', 'needs_auth']

interface ModelTask { status: TaskStatus; lock: string | null; claimedBy: string | null }
interface Model { tasks: ModelTask[] }
interface Real { db: Db; ids: string[] }

function lockHeld(model: Model, index: number): boolean {
  const lock = model.tasks[index].lock
  return lock !== null && model.tasks.some((other, i) => i !== index && other.lock === lock && ACTIVE.includes(other.status))
}

function assertAgrees(model: Model, real: Real): void {
  model.tasks.forEach((expected, index) => {
    const actual = getTask(real.db, real.ids[index])!
    assert.equal(actual.status, expected.status, `status of task ${index}`)
    assert.equal(actual.claimed_by, expected.claimedBy, `claim of task ${index}`)
  })
  for (const lock of LOCKS) {
    if (lock === null) continue
    const active = model.tasks.filter((task) => task.lock === lock && ACTIVE.includes(task.status)).length
    assert.ok(active <= 1, `lock_key ${lock} has ${active} active tasks`)
  }
}

type Command = fc.Command<Model, Real>

class Add implements Command {
  readonly lock: string | null
  constructor(lock: string | null) { this.lock = lock }
  check = () => true
  run(model: Model, real: Real): void {
    real.ids.push(addTask(real.db, { lock_key: this.lock }).id)
    model.tasks.push({ status: 'ready', lock: this.lock, claimedBy: null })
    assertAgrees(model, real)
  }
  toString = () => `add(${this.lock})`
}

class Claim implements Command {
  readonly pick: number
  readonly runner: string
  constructor(pick: number, runner: string) { this.pick = pick; this.runner = runner }
  check = (model: Readonly<Model>) => model.tasks.length > 0
  run(model: Model, real: Real): void {
    const index = this.pick % model.tasks.length
    const task = model.tasks[index]
    const expected = task.status === 'ready' && !lockHeld(model, index)
    assert.equal(claimTask(real.db, real.ids[index], this.runner), expected, 'claim result')
    if (expected) Object.assign(task, { status: 'running', claimedBy: this.runner })
    assertAgrees(model, real)
  }
  toString = () => `claim(${this.pick}, ${this.runner})`
}

class Release implements Command {
  readonly pick: number
  readonly runner: string
  readonly to: TaskStatus
  constructor(pick: number, runner: string, to: TaskStatus) { this.pick = pick; this.runner = runner; this.to = to }
  check = (model: Readonly<Model>) => model.tasks.length > 0
  run(model: Model, real: Real): void {
    const index = this.pick % model.tasks.length
    const task = model.tasks[index]
    const expected = task.claimedBy === this.runner
    assert.equal(releaseTask(real.db, real.ids[index], this.to, this.runner), expected, 'release result')
    if (expected) Object.assign(task, { status: this.to, claimedBy: null })
    assertAgrees(model, real)
  }
  toString = () => `release(${this.pick}, ${this.runner}, ${this.to})`
}

class Retry implements Command {
  readonly pick: number
  constructor(pick: number) { this.pick = pick }
  check = (model: Readonly<Model>) => model.tasks.length > 0
  run(model: Model, real: Real): void {
    const index = this.pick % model.tasks.length
    const task = model.tasks[index]
    const expected = task.status === 'failed' || task.status === 'cancelled'
    assert.equal(retryTask(real.db, real.ids[index], { draft: false }), expected, 'retry result')
    if (expected) task.status = 'ready'
    assertAgrees(model, real)
  }
  toString = () => `retry(${this.pick})`
}

class ResumeAfterLogin implements Command {
  readonly pick: number
  constructor(pick: number) { this.pick = pick }
  check = (model: Readonly<Model>) => model.tasks.length > 0
  run(model: Model, real: Real): void {
    const index = this.pick % model.tasks.length
    const task = model.tasks[index]
    const expected = task.status === 'needs_auth'
    assert.equal(moveStatus(real.db, real.ids[index], 'needs_auth', 'ready'), expected, 'resume result')
    if (expected) task.status = 'ready'
    assertAgrees(model, real)
  }
  toString = () => `resume(${this.pick})`
}

test('[critical] claim, release, retry and resume agree with the model and never overlap a lock_key', () => {
  const pick = fc.nat({ max: 7 })
  const runner = fc.constantFrom(...RUNNERS)
  const commands = fc.commands([
    fc.constantFrom(...LOCKS).map((lock) => new Add(lock)),
    fc.tuple(pick, runner).map(([p, r]) => new Claim(p, r)),
    fc.tuple(pick, runner, fc.constantFrom(...RELEASE_TO)).map(([p, r, to]) => new Release(p, r, to)),
    pick.map((p) => new Retry(p)),
    pick.map((p) => new ResumeAfterLogin(p)),
  ], { maxCommands: 40 })
  fc.assert(fc.property(commands, (cmds) => {
    const env = setup()
    try {
      fc.modelRun(() => ({ model: { tasks: [] }, real: { db: env.db, ids: [] } }), cmds)
    } finally {
      env.cleanup()
    }
  }), { numRuns: 60 })
})
