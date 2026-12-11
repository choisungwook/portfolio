import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Config } from '../config.ts'
import type { Db } from '../db/open.ts'
import {
  INDEX, INDEX_LIMIT, deleteMemoryFile, getMemoryFile, listMemoryFiles, writeMemoryFile, type MemoryFile, type MemoryWrite,
} from '../db/memory-files.ts'
import { clip } from '../worker/text.ts'
import { USER } from '../db/team.ts'

// A bot's memory is a directory of its own files (src/db/memory-files.ts): index.md is sent at the start of every turn,
// notes/ and progress/ are listed and read when the work needs them. The Agent SDK has no per-session memory store a
// host can read and edit, so taskq keeps it, the bot edits it with the memory tools, and the user sees and edits the
// same files from the bot's menu. The wiki is for facts the whole team shares; memory is one bot's own.
export const MEMORY_LIMIT = INDEX_LIMIT
const RECENT_TO_USER = 5

export function getMemory(db: Db, bot: string): string {
  return getMemoryFile(db, bot, INDEX)?.body ?? ''
}

export function setMemory(db: Db, bot: string, text: string, author = bot, config?: Config): string | null {
  if (!db.prepare('SELECT 1 FROM team_agents WHERE name = ?').get(bot)) return `no bot named ${bot}`
  const result = writeMemoryFile(db, { agent: bot, path: INDEX, body: text, author })
  if (!result.ok) return result.error
  if (config) mirrorMemory(config, bot, getMemoryFile(db, bot, INDEX))
  return null
}

export function writeMemory(db: Db, config: Config, file: Parameters<typeof writeMemoryFile>[1]): MemoryWrite {
  const result = writeMemoryFile(db, file)
  if (result.ok) mirrorMemory(config, file.agent, getMemoryFile(db, file.agent, file.path))
  return result
}

export function removeMemory(db: Db, config: Config, bot: string, path: string, author: string): string | null {
  const error = deleteMemoryFile(db, bot, path, author)
  if (!error) rmSync(join(memoryDir(config, bot), path), { force: true })
  return error
}

// TASKQ_HOME/team/<bot>/memory/ is a read-only mirror the user can open in a file manager or an editor. The database is
// the source of truth: edits to the files are not read back and the next change overwrites them.
export function memoryDir(config: Config, bot: string): string {
  return join(config.home, 'team', bot, 'memory')
}

function mirrorMemory(config: Config, bot: string, file: MemoryFile | undefined): void {
  if (!file) return
  const target = join(memoryDir(config, bot), file.path)
  try {
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(`${target}.tmp`, file.body)
    renameSync(`${target}.tmp`, target)
  } catch (error) {
    console.error(`taskq: could not mirror ${bot}'s memory file ${file.path}: ${String(error)}`)
  }
}

// Rewrites the whole mirror from the database, so files deleted or edited by hand match it again.
export function mirrorAllMemory(db: Db, config: Config, bot: string): void {
  rmSync(memoryDir(config, bot), { recursive: true, force: true })
  mkdirSync(memoryDir(config, bot), { recursive: true })
  for (const file of listMemoryFiles(db, bot)) mirrorMemory(config, bot, file)
}

export interface MemoryView {
  index: string
  files: { path: string; revision: number; updated_at: number; first_line: string }[]
  told_user: { at: number; body: string }[]
}

// What a turn starts with: index.md in full, the other files by name, and the last messages this bot sent the user,
// so it does not tell the user the same thing twice.
export function memoryView(db: Db, bot: string): MemoryView {
  const all = listMemoryFiles(db, bot)
  const told = db.prepare(`SELECT created_at, body FROM team_messages WHERE sender = ? AND recipient = ?
    ORDER BY id DESC LIMIT ?`).all(bot, USER, RECENT_TO_USER) as { created_at: number; body: string }[]
  return {
    index: all.find((f) => f.path === INDEX)?.body ?? '',
    files: all.filter((f) => f.path !== INDEX).map((f) => ({
      path: f.path, revision: f.revision, updated_at: f.updated_at, first_line: clip(f.body.trim().split('\n')[0] ?? '', 120),
    })),
    told_user: told.reverse().map((m) => ({ at: m.created_at, body: clip(m.body.replaceAll('\n', ' '), 300) })),
  }
}
