import type { Hono } from 'hono'
import { getAgent } from '../db/team.ts'
import { getMemoryFile, listMemoryFiles, memoryHistory, pathError } from '../db/memory-files.ts'
import { getMemory, MEMORY_LIMIT, memoryDir, removeMemory, setMemory, writeMemory } from '../team/memory.ts'
import { HttpError, readJson, type ApiDeps } from './http.ts'

// A bot's memory directory for the user: the same files the bot keeps with its memory tools. A change the user makes is
// recorded with the author "user", so the history shows who changed what.
export function registerMemoryRoutes(api: Hono, { db, config }: ApiDeps): void {
  const bot = (name: string): string => {
    if (!getAgent(db, name)) throw new HttpError(404, 'no such bot')
    return name
  }
  const path = (value: unknown): string => {
    const text = typeof value === 'string' ? value : ''
    const error = pathError(text)
    if (error) throw new HttpError(400, error)
    return text
  }

  api.get('/bots/:name/memory', (c) => {
    const name = bot(c.req.param('name'))
    const files = listMemoryFiles(db, name).map(({ path: p, revision, updated_by, updated_at, body }) => ({ path: p, revision, updated_by, updated_at, characters: body.length }))
    return c.json({ memory: getMemory(db, name), limit: MEMORY_LIMIT, files, folder: memoryDir(config, name) })
  })

  api.put('/bots/:name/memory', async (c) => {
    const name = bot(c.req.param('name'))
    const body = await readJson(c) as { memory?: unknown } | null
    if (typeof body?.memory !== 'string') throw new HttpError(400, 'memory must be a string')
    const error = setMemory(db, name, body.memory, 'user', config)
    if (error) throw new HttpError(400, error)
    return c.json({ memory: getMemory(db, name) })
  })

  api.get('/bots/:name/memory/file', (c) => {
    const name = bot(c.req.param('name'))
    const file = path(c.req.query('path'))
    const current = getMemoryFile(db, name, file)
    return c.json({ path: file, body: current?.body ?? null, revision: current?.revision ?? 0, history: memoryHistory(db, name, file) })
  })

  api.put('/bots/:name/memory/file', async (c) => {
    const name = bot(c.req.param('name'))
    const body = await readJson(c) as { path?: unknown; body?: unknown; base_revision?: unknown } | null
    if (typeof body?.body !== 'string') throw new HttpError(400, 'body must be a string')
    if (body.base_revision !== undefined && !Number.isInteger(body.base_revision)) throw new HttpError(400, 'base_revision must be an integer')
    const result = writeMemory(db, config, { agent: name, path: path(body.path), body: body.body, author: 'user', base_revision: body.base_revision as number | undefined })
    if (!result.ok) throw new HttpError(result.current ? 409 : 400, result.error)
    return c.json({ revision: result.revision })
  })

  api.delete('/bots/:name/memory/file', async (c) => {
    const name = bot(c.req.param('name'))
    const body = await readJson(c) as { path?: unknown } | null
    const error = removeMemory(db, config, name, path(body?.path), 'user')
    if (error) throw new HttpError(error.startsWith('no memory file') ? 404 : 400, error)
    return c.json({ deleted: body?.path })
  })
}
