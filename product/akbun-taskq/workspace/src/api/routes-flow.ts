import type { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { retrySetAside } from '../db/team.ts'
import { flowSnapshot } from '../team/flow.ts'
import { teamChanged } from '../wake.ts'
import { HttpError, idParam, type ApiDeps } from './http.ts'

const MAX_STREAMS = 4
const SETTLE_MS = 300       // changes that come in a burst (a turn starting marks many messages) are sent as one snapshot
const ACTIVE_MS = 2000      // while a turn runs, its tool calls are re-read this often: recording a step wakes nobody

// The flow view: the inbox, the hub and every bot's turn, as one snapshot, and the same snapshot pushed when it changes.
// Registered before the /bots/:name routes, so "flow" is not read as a bot name.
export function registerFlowRoutes(api: Hono, { db, config, bots }: ApiDeps): void {
  const snapshot = () => flowSnapshot(db, config, bots?.status?.())
  let open = 0

  api.get('/bots/flow', (c) => c.json(snapshot()))

  api.get('/bots/flow/stream', (c) => {
    if (open >= MAX_STREAMS) throw new HttpError(429, `at most ${MAX_STREAMS} flow streams`)
    open += 1
    let released = false
    const release = () => {
      if (!released) open -= 1
      released = true
    }
    return streamSSE(c, async (stream) => {
      const aborted = new AbortController()
      stream.onAbort(() => {
        aborted.abort()
        release()
      })
      let last = ''
      try {
        while (!aborted.signal.aborted) {
          const seen = teamChanged.version()
          const current = snapshot()
          // The clock alone does not make a new snapshot; the page counts elapsed time itself.
          const key = JSON.stringify({ ...current, now: 0 })
          if (key !== last) {
            last = key
            await stream.writeSSE({ event: 'flow', data: JSON.stringify(current) })
          }
          const busy = current.bots.some((bot) => bot.turn !== null)
          await teamChanged.wait(busy ? ACTIVE_MS : config.pollSec * 1000, aborted.signal, seen)
          if (teamChanged.version() !== seen) await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
        }
      } finally {
        release()
      }
    })
  })

  api.post('/bots/messages/:id/retry', (c) => {
    const id = idParam(c.req.param('id'))
    if (!retrySetAside(db, id)) throw new HttpError(409, 'that message is not set aside, or its bot is off or deleted')
    teamChanged.notify()
    return c.json({ id, status: 'pending' })
  })
}
