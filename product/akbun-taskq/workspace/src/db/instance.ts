import { randomBytes } from 'node:crypto'
import { inTransaction, type Db } from './open.ts'
import { getMeta, setMeta } from './meta.ts'

// One taskq run per data folder. The runner and the bot hub assume they are the only worker on this database: on
// start they recover every open run and turn as stale, and a second process would take the first one's work away from
// it and run the same messages twice. The lease is a row in meta that the holder renews; a holder that stopped renewing
// (the lease expired) or whose process is gone (killed without stopping) loses it.
const KEY = 'instance_lease'
export const LEASE_TTL_SEC = 90
export const LEASE_RENEW_MS = 30_000

interface Lease { id: string; pid: number; expires: number }

export interface InstanceLease {
  id: string
  renew(): boolean
  release(): void
}

export class InstanceTaken extends Error {}

export function acquireInstance(db: Db, pid = process.pid, alive: (pid: number) => boolean = processAlive): InstanceLease {
  const id = randomBytes(8).toString('hex')
  inTransaction(db, () => {
    const held = read(db)
    const now = Date.now() / 1000
    if (held && held.expires > now && held.pid !== pid && alive(held.pid)) {
      throw new InstanceTaken(`another taskq (pid ${held.pid}) is already running on this data folder; stop it first`)
    }
    write(db, { id, pid, expires: now + LEASE_TTL_SEC })
  })
  return {
    id,
    renew: () => inTransaction(db, () => {
      if (read(db)?.id !== id) return false
      write(db, { id, pid, expires: Date.now() / 1000 + LEASE_TTL_SEC })
      return true
    }),
    release: () => inTransaction(db, () => {
      if (read(db)?.id === id) db.prepare('DELETE FROM meta WHERE key = ?').run(KEY)
    }),
  }
}

function read(db: Db): Lease | null {
  const value = getMeta(db, KEY)
  if (!value) return null
  try {
    return JSON.parse(value) as Lease
  } catch {
    return null
  }
}

function write(db: Db, lease: Lease): void {
  setMeta(db, KEY, JSON.stringify(lease))
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}
