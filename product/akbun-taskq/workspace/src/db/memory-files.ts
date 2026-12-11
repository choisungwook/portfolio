import { inTransaction, type Db } from './open.ts'
import { mask } from '../mask.ts'
import { nowSec } from '../time.ts'

// A bot's memory directory, stored in SQLite so it outlives any session or process. One bot's files are its own:
// every query names the agent, so bots working in parallel never read or overwrite each other's memory.
export const INDEX = 'index.md'
export const PATH_PATTERN = /^(index\.md|(notes|progress)\/[a-z0-9][a-z0-9-]{0,79}\.md)$/
export const INDEX_LIMIT = 16_000   // sent with every turn, so it stays short
export const FILE_LIMIT = 20_000
export const MAX_FILES = 200

export interface MemoryFile {
  agent: string
  path: string
  body: string
  revision: number
  updated_by: string
  updated_at: number
}

export interface MemoryRevision {
  revision: number
  body: string | null
  updated_by: string
  updated_at: number
}

export type MemoryWrite = { ok: true; revision: number } | { ok: false; error: string; current?: MemoryFile }

export function pathError(path: string): string | null {
  return PATH_PATTERN.test(path) ? null : 'path must be index.md, notes/<name>.md or progress/<name>.md (lowercase words joined by hyphens)'
}

export function listMemoryFiles(db: Db, agent: string): MemoryFile[] {
  return db.prepare(`SELECT * FROM team_memory_files WHERE agent = ?
    ORDER BY CASE WHEN path = 'index.md' THEN 0 ELSE 1 END, path`).all(agent) as unknown as MemoryFile[]
}

export function getMemoryFile(db: Db, agent: string, path: string): MemoryFile | undefined {
  return db.prepare('SELECT * FROM team_memory_files WHERE agent = ? AND path = ?').get(agent, path) as unknown as MemoryFile | undefined
}

export function memoryHistory(db: Db, agent: string, path: string, limit = 20): MemoryRevision[] {
  return db.prepare(`SELECT revision, body, updated_by, updated_at FROM team_memory_revisions
    WHERE agent = ? AND path = ? ORDER BY revision DESC LIMIT ?`).all(agent, path, limit) as unknown as MemoryRevision[]
}

// base_revision, when given, must be the revision the writer read (0 for a new file): the user can edit the same file
// from the UI while the bot works, and neither should overwrite the other's change unseen.
export function writeMemoryFile(db: Db, file: { agent: string; path: string; body: string; author: string; base_revision?: number }): MemoryWrite {
  const invalid = pathError(file.path)
  if (invalid) return { ok: false, error: invalid }
  const limit = file.path === INDEX ? INDEX_LIMIT : FILE_LIMIT
  if (file.body.length > limit) return { ok: false, error: `${file.path} must be at most ${limit} characters; keep only what still matters` }
  const body = mask(file.body)
  return inTransaction(db, (): MemoryWrite => {
    const current = getMemoryFile(db, file.agent, file.path)
    const revision = current?.revision ?? lastRevision(db, file.agent, file.path)
    if (file.base_revision !== undefined && (current?.revision ?? 0) !== file.base_revision) {
      return { ok: false, error: `${file.path} is at revision ${current?.revision ?? 0}, not ${file.base_revision}; merge with the current text and retry`, current }
    }
    if (!current) {
      const count = Number(db.prepare('SELECT count(*) AS n FROM team_memory_files WHERE agent = ?').get(file.agent)?.n ?? 0)
      if (count >= MAX_FILES) return { ok: false, error: `a memory directory holds at most ${MAX_FILES} files; delete finished progress files first` }
    }
    if (current && current.body === body) return { ok: true, revision: current.revision }
    const next = revision + 1
    const now = nowSec()
    db.prepare(`INSERT INTO team_memory_files (agent, path, body, revision, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(agent, path) DO UPDATE SET body = excluded.body, revision = excluded.revision,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .run(file.agent, file.path, body, next, file.author, now)
    db.prepare('INSERT INTO team_memory_revisions (agent, path, revision, body, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(file.agent, file.path, next, body, file.author, now)
    return { ok: true, revision: next }
  })
}

// index.md is never deleted: it is the entry point every turn loads. Empty it instead.
export function deleteMemoryFile(db: Db, agent: string, path: string, author: string): string | null {
  if (path === INDEX) return 'index.md cannot be deleted; write it empty instead'
  return inTransaction(db, () => {
    const current = getMemoryFile(db, agent, path)
    if (!current) return `no memory file ${path}`
    db.prepare('DELETE FROM team_memory_files WHERE agent = ? AND path = ?').run(agent, path)
    db.prepare('INSERT INTO team_memory_revisions (agent, path, revision, body, updated_by, updated_at) VALUES (?, ?, ?, NULL, ?, ?)')
      .run(agent, path, current.revision + 1, author, nowSec())
    return null
  })
}

export function deleteMemoryOf(db: Db, agent: string): void {
  db.prepare('DELETE FROM team_memory_files WHERE agent = ?').run(agent)
  db.prepare('DELETE FROM team_memory_revisions WHERE agent = ?').run(agent)
}

// A file deleted and written again continues its revision numbers, so its history stays in one line.
function lastRevision(db: Db, agent: string, path: string): number {
  return Number(db.prepare('SELECT max(revision) AS r FROM team_memory_revisions WHERE agent = ? AND path = ?').get(agent, path)?.r ?? 0)
}
