import type { Config } from '../config.ts'
import type { Db } from '../db/open.ts'
import { getMeta } from '../db/meta.ts'
import { USER, listAgents, nextDelivery } from '../db/team.ts'
import { clip } from '../worker/text.ts'
import { nowSec } from '../time.ts'
import { SESSION_MAX_TOKENS, isTeamPaused, teamPauseReason, type HubStatus } from './hub.ts'

// One picture of the bot machinery for the flow view: the inbox by status, the hub, and every bot's turn. It reads only
// what already exists (team_messages, team_turns, team_turn_steps, meta) plus the hub's in-memory turns, so it costs a
// handful of indexed queries and can be sent whenever something changes.
export type MessageStatus = 'scheduled' | 'pending' | 'in_turn' | 'done' | 'set_aside'

const RECENT = 40
const HANDOFFS = 20

export interface FlowSnapshot {
  now: number
  hub: {
    in_process: boolean
    lease: { pid: number; expires: number } | null
    paused: boolean
    pause_reason: string | null
    slots: { used: number; max: number }
    turn_timeout_min: number
    model_turn_limit: number
    handover_tokens: number
    next_delivery_at: number | null
  }
  inbox: {
    counts: Record<MessageStatus, number>
    recent: { id: number; at: number; sender: string; recipient: string; body: string; status: MessageStatus; turn_id: number | null; deliver_at: number; attempts: number }[]
  }
  bots: {
    name: string; role: string; sdk: string; enabled: boolean; pending: number
    context_tokens: number | null; context_window: number | null
    turn: { id: number; started_at: number; joins: number; messages: number; stopping: boolean; tool_calls: number; last_step: { tool: string; detail: string; at: number } | null } | null
    last_turn: { outcome: string | null; ended_at: number | null; error: string | null } | null
  }[]
  handoffs: { id: number; at: number; sender: string; recipient: string; status: MessageStatus }[]
}

const STATUS_SQL = `CASE
  WHEN m.failed_at IS NOT NULL THEN 'set_aside'
  WHEN m.read_at IS NULL AND m.deliver_at > :now THEN 'scheduled'
  WHEN m.read_at IS NULL THEN 'pending'
  WHEN m.turn_id IS NOT NULL AND t.ended_at IS NULL THEN 'in_turn'
  ELSE 'done' END`

export function flowSnapshot(db: Db, config: Config, hub?: HubStatus): FlowSnapshot {
  const now = nowSec()
  const live = new Map((hub?.turns ?? []).map((turn) => [turn.name, turn]))
  const bots = listAgents(db)
  const names = new Set(bots.map((b) => b.name))
  const counts: Record<MessageStatus, number> = { scheduled: 0, pending: 0, in_turn: 0, done: 0, set_aside: 0 }
  // Done counts only the last day; the table keeps every message ever sent.
  const counted = db.prepare(`SELECT ${STATUS_SQL} AS status, count(*) AS n FROM team_messages m LEFT JOIN team_turns t ON t.id = m.turn_id
    WHERE m.recipient <> :user AND (m.read_at IS NULL OR m.failed_at IS NOT NULL OR (m.turn_id IS NOT NULL AND t.ended_at IS NULL) OR m.created_at > :day)
    GROUP BY status`).all({ now, user: USER, day: now - 86_400 })
  for (const row of counted) counts[row.status as MessageStatus] = Number(row.n)
  const recent = db.prepare(`SELECT m.id, m.created_at AS at, m.sender, m.recipient, m.body, m.turn_id, m.deliver_at, m.attempts, ${STATUS_SQL} AS status
    FROM team_messages m LEFT JOIN team_turns t ON t.id = m.turn_id WHERE m.recipient <> :user ORDER BY m.id DESC LIMIT :limit`)
    .all({ now, user: USER, limit: RECENT })
    .map((row) => ({ ...row, body: clip(String(row.body).replaceAll('\n', ' '), 160) })) as FlowSnapshot['inbox']['recent']
  const handoffs = db.prepare(`SELECT m.id, m.created_at AS at, m.sender, m.recipient, ${STATUS_SQL} AS status
    FROM team_messages m LEFT JOIN team_turns t ON t.id = m.turn_id WHERE m.recipient <> :user ORDER BY m.id DESC LIMIT :limit`)
    .all({ now, user: USER, limit: HANDOFFS * 3 })
    .filter((row) => names.has(String(row.sender)) && names.has(String(row.recipient)))
    .slice(0, HANDOFFS) as FlowSnapshot['handoffs']
  const pending = new Map(db.prepare(`SELECT recipient, count(*) AS n FROM team_messages
    WHERE read_at IS NULL AND failed_at IS NULL AND deliver_at <= ? GROUP BY recipient`).all(now).map((r) => [String(r.recipient), Number(r.n)]))
  const lastStep = db.prepare('SELECT tool, detail, at FROM team_turn_steps WHERE turn_id = ? ORDER BY id DESC LIMIT 1')
  const stepCount = db.prepare('SELECT count(*) AS n FROM team_turn_steps WHERE turn_id = ?')
  const openTurn = db.prepare('SELECT id, started_at FROM team_turns WHERE agent = ? AND ended_at IS NULL ORDER BY id DESC LIMIT 1')
  const context = new Map(db.prepare('SELECT name, context_tokens, context_window FROM team_agents').all()
    .map((r) => [String(r.name), { tokens: r.context_tokens === null ? null : Number(r.context_tokens), window: r.context_window === null ? null : Number(r.context_window) }]))
  const lastTurn = db.prepare('SELECT outcome, ended_at, error FROM team_turns WHERE agent = ? AND ended_at IS NOT NULL ORDER BY id DESC LIMIT 1')
  return {
    now,
    hub: {
      in_process: hub !== undefined,
      lease: leaseOf(getMeta(db, 'instance_lease')),
      paused: isTeamPaused(db),
      pause_reason: teamPauseReason(db),
      slots: { used: live.size, max: config.bots.maxConcurrentTurns },
      turn_timeout_min: config.bots.turnTimeoutMin,
      model_turn_limit: config.bots.turnMaxTurns,
      handover_tokens: SESSION_MAX_TOKENS,
      next_delivery_at: nextDelivery(db, now) ?? null,
    },
    inbox: { counts, recent },
    bots: bots.map((bot) => {
      const open = openTurn.get(bot.name) as { id: number; started_at: number } | undefined
      const mine = live.get(bot.name)
      const step = open ? lastStep.get(open.id) as { tool: string; detail: string; at: number } | undefined : undefined
      const ended = lastTurn.get(bot.name) as { outcome: string | null; ended_at: number | null; error: string | null } | undefined
      return {
        name: bot.name, role: bot.role, sdk: bot.sdk, enabled: bot.enabled, pending: pending.get(bot.name) ?? 0,
        context_tokens: context.get(bot.name)?.tokens ?? null, context_window: context.get(bot.name)?.window ?? null,
        turn: open ? {
          id: open.id, started_at: mine ? Math.floor(mine.started_ms / 1000) : open.started_at, joins: mine?.joins ?? 0, messages: mine?.messages ?? 0,
          stopping: mine?.stopping ?? false, tool_calls: Number(stepCount.get(open.id)?.n ?? 0),
          last_step: step ? { tool: step.tool, detail: clip(step.detail.replaceAll('\n', ' '), 160), at: step.at } : null,
        } : null,
        last_turn: ended ? { ...ended, error: ended.error ? clip(ended.error, 200) : null } : null,
      }
    }),
    handoffs,
  }
}

function leaseOf(value: string | null): FlowSnapshot['hub']['lease'] {
  if (!value) return null
  try {
    const { pid, expires } = JSON.parse(value) as { pid: number; expires: number }
    return { pid, expires }
  } catch {
    return null
  }
}
