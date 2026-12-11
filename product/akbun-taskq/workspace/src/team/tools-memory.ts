import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { z } from 'zod'
import type { AimemoryConfig } from '../config.ts'
import { getMeta, setMeta } from '../db/meta.ts'
import { FILE_LIMIT, INDEX, INDEX_LIMIT, getMemoryFile, listMemoryFiles } from '../db/memory-files.ts'
import { removeMemory, writeMemory } from './memory.ts'
import { ToolError, type ScopedTools, type TeamTool } from './tools.ts'

const execFileAsync = promisify(execFile)

async function runAimem(cfg: AimemoryConfig, cliArgs: string[]): Promise<unknown> {
  const env = cfg.home ? { ...process.env, AIMEMORY_HOME: cfg.home } : process.env
  const { stdout } = await execFileAsync(cfg.command, [...(cfg.args ?? []), ...cliArgs], {
    env,
    encoding: 'utf8',
    timeout: 15_000,
    maxBuffer: 2 * 1024 * 1024,
  })
  return JSON.parse(stdout) as unknown
}

export function memoryTools(scope: ScopedTools): TeamTool[] {
  const { db, config, agent, wrote } = scope
  const tools: TeamTool[] = [
    {
      name: 'memory_list',
      description: 'List the files of your memory directory: index.md (sent with every turn), notes/ and progress/, with revisions.',
      input: {},
      readOnly: true,
      handler: () => ({ files: listMemoryFiles(db, agent).map(({ path, revision, updated_by, updated_at, body }) => ({ path, revision, updated_by, updated_at, characters: body.length })) }),
    },
    {
      name: 'memory_read',
      description: 'Read one file of your memory directory. Note its revision: memory_write takes it as base_revision.',
      input: { path: z.string().max(100) },
      readOnly: true,
      handler(args) {
        const file = getMemoryFile(db, agent, String(args.path))
        if (!file) throw new ToolError('no such memory file; base_revision 0 creates it')
        return { path: file.path, body: file.body, revision: file.revision, updated_by: file.updated_by }
      },
    },
    {
      name: 'memory_write',
      description: `Write a file of your own memory directory. path is index.md (the default; sent with every turn, at most ${INDEX_LIMIT} characters, so keep it to what you always need and pointers to the other files), notes/<name>.md (what you learned: the user's preferences and corrections, how a repository works, mistakes to avoid) or progress/<name>.md (one per piece of work that spans turns: done, remaining, next step; delete it when the work is finished). Keep only what you cannot look up again; for a task, wiki page or file, store a pointer. Write as you learn, not only at the end: a turn can be interrupted and a conversation reset. Pass the base_revision you read when you replace a file, so an edit the user made meanwhile is not lost. Facts the whole team needs go in the wiki instead.`,
      input: {
        path: z.string().max(100).optional(),
        text: z.string().max(FILE_LIMIT),
        mode: z.enum(['replace', 'append']),
        base_revision: z.number().int().min(0).optional(),
      },
      readOnly: false,
      handler(args) {
        const path = String(args.path ?? INDEX)
        const current = getMemoryFile(db, agent, path)
        const body = args.mode === 'append' ? `${current?.body ?? ''}\n${String(args.text)}`.trim() : String(args.text)
        const base = args.base_revision as number | undefined
        const result = writeMemory(db, config, { agent, path, body, author: agent, base_revision: args.mode === 'append' ? undefined : base })
        if (!result.ok) throw new ToolError(JSON.stringify({ error: result.error, current: result.current ? { body: result.current.body, revision: result.current.revision } : null }))
        wrote()
        return { path, revision: result.revision, characters: body.length }
      },
    },
    {
      name: 'memory_delete',
      description: 'Delete a file of your memory directory, such as a progress file of finished work. index.md cannot be deleted.',
      input: { path: z.string().max(100) },
      readOnly: false,
      handler(args) {
        const error = removeMemory(db, config, agent, String(args.path), agent)
        if (error) throw new ToolError(error)
        wrote()
        return { deleted: String(args.path) }
      },
    },
    {
      // 7,500 characters: the note is delivered inside one message, which holds 8,000.
      // send_message cannot carry the note: a message to yourself needs a 10 minute delay (the loop guard).
      name: 'write_handover',
      description: 'Only when taskq told you this conversation is ending: save the note your next conversation starts from (work in progress and its next step, what the user is waiting on, decisions and why, files and task ids). Calling it again replaces the note.',
      input: { text: z.string().min(1).max(7500) },
      readOnly: false,
      handler(args) {
        if (getMeta(db, `team_handover:${agent}`) === null) throw new ToolError('taskq did not ask for a handover; use memory_write or the wiki for notes')
        setMeta(db, `team_handover_note:${agent}`, String(args.text))
        return { saved: true }
      },
    },
  ]

  const aimem = config.bots.aimemory
  if (aimem.enabled) {
    tools.push(
      {
        name: 'aimemory_search',
        description: 'Search long-term cross-session memory via `aimem search --json`. Returns `{ degraded, hits }`.',
        input: {
          query: z.string().min(1),
          project: z.string().optional(),
          limit: z.number().int().min(1).max(50).optional(),
        },
        readOnly: true,
        async handler(args) {
          // Place all flags before `--` so queries starting with `-` (e.g. `--noEmit`) are parsed as positionals.
          const cliArgs = ['search', '--json']
          if (args.project) cliArgs.push('--project', String(args.project))
          if (args.limit !== undefined) cliArgs.push('--limit', String(args.limit))
          cliArgs.push('--', String(args.query))
          try {
            const parsed = await runAimem(aimem, cliArgs)
            return (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
              ? parsed as Record<string, unknown>
              : { degraded: true, hits: [] }
          } catch (error) {
            return { degraded: true, hits: [], error: error instanceof Error ? error.message : String(error) }
          }
        },
      },
      {
        name: 'aimemory_add',
        description: 'Store a durable cross-session memory note via `aimem add --json`.',
        input: {
          text: z.string().min(1),
          project: z.string().optional(),
        },
        readOnly: false,
        async handler(args) {
          const cliArgs = ['add', '--agent', agent, '--json']
          if (args.project) cliArgs.push('--project', String(args.project))
          cliArgs.push('--', String(args.text))
          try {
            const parsed = await runAimem(aimem, cliArgs)
            wrote()
            return (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
              ? parsed as Record<string, unknown>
              : { id: null }
          } catch (error) {
            throw new ToolError(`aimemory_add failed: ${error instanceof Error ? error.message : String(error)}`)
          }
        },
      },
    )
  }

  return tools
}
