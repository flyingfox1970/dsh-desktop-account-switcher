// dsh-desktop-account-switcher — per-account interface data.
//
// DSH keeps one data root for the whole installation: the workspace registry
// (`storages/workspace.json`), the session projection cache
// (`storages/session_projcache/`) and every transcript (`sessions/`). Nothing
// in that root is scoped by account, so switching credentials alone leaves the
// navigation and the conversations untouched.
//
// This module moves exactly those three entries between the live data root and
// a per-account store (`<dataDir>/interface/<accountId>/`), so each account
// opens its own workspaces and sessions. Everything else — settings, plugins,
// model configuration, attachments, schedules — stays shared, and credentials
// keep switching instantly through the grant record.
//
// The swap only runs while the app is down (see `swap-worker.mjs`): the running
// process holds these records in memory and would rewrite them on exit.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** Plain-text pointer naming the account whose interface is currently live. */
export const POINTER_FILE = 'interface.json'

/** Written before the app quits, cleared once the swap has run. */
export const PENDING_FILE = 'interface-pending.json'

/**
 * The three interface-owned entries.
 * `live` is relative to the harness home, `stored` relative to an account store.
 */
const ENTRIES = [
  { live: ['storages', 'workspace.json'], stored: 'workspace.json' },
  { live: ['storages', 'session_projcache'], stored: 'session_projcache' },
  { live: ['sessions'], stored: 'sessions' }
]

/** Directory holding one store per account. */
export function interfaceRoot(dataDir) {
  return path.join(dataDir, 'interface')
}

/**
 * One store directory. The name is the account's *store key*: the identity the
 * person keeps across sign-ins when it is known, or the record id otherwise.
 */
export function storeDir(dataDir, key) {
  return path.join(interfaceRoot(dataDir), String(key))
}

/** How many conversations a store holds; 0 for a missing or empty one. */
export function storeSessionCount(dataDir, key) {
  const countIn = (dir, depth) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return 0
    }
    let total = 0
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      if (entry.name.startsWith('session-')) total += 1
      else if (depth > 0) total += countIn(path.join(dir, entry.name), depth - 1)
    }
    return total
  }
  /* 会话目录一层是工作区编码目录，个别组合直接落在 sessions/ 下，两种都认。 */
  return countIn(path.join(storeDir(dataDir, key), 'sessions'), 1)
}

/**
 * Move a store to the key that identifies its person now. Refused when the
 * destination already holds conversations, so two archives never overwrite
 * each other — the caller keeps the old directory for inspection instead.
 *
 * @returns true when the directory actually moved.
 */
export function renameStore(dataDir, fromKey, toKey) {
  if (fromKey === toKey) return false
  const from = storeDir(dataDir, fromKey)
  if (!existsSync(from)) return false
  const to = storeDir(dataDir, toKey)
  if (storeSessionCount(dataDir, toKey) > 0) return false
  rmSync(to, { recursive: true, force: true })
  mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 })
  try {
    renameSync(from, to)
  } catch {
    cpSync(from, to, { recursive: true })
    rmSync(from, { recursive: true, force: true })
  }
  return true
}

/** Read a JSON file, returning `fallback` for a missing or unreadable one. */
export function readJsonSync(file, fallback) {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    return parsed !== null && typeof parsed === 'object' ? parsed : fallback
  } catch {
    return fallback
  }
}

/** Write a JSON file atomically enough for a pointer this small. */
export function writeJsonSync(file, value) {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 })
  renameSync(tmp, file)
}

/** Move a file or directory, falling back to copy-and-delete across volumes. */
function moveAside(from, to) {
  if (!existsSync(from)) return
  mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 })
  try {
    renameSync(from, to)
  } catch {
    cpSync(from, to, { recursive: true })
    rmSync(from, { recursive: true, force: true })
  }
}

/**
 * Swap the live interface data to another account.
 *
 * The live entries are first archived under `fromId` (or under an
 * `unassigned-<timestamp>` store when the installation has no owning account
 * yet, so existing sessions are never dropped), then the target account's
 * entries — if any — are moved into place. A target with no store simply starts
 * from an empty data root, which DSH fills with a fresh default workspace.
 *
 * @param options - live harness `home`, this plugin's `dataDir`, and the
 *   accounts to move away from (`fromId`, may be null) and to (`toId`).
 */
export function swapInterface({ home, dataDir, fromId, toId }) {
  const root = interfaceRoot(dataDir)
  const archive = fromId !== null && fromId !== undefined && fromId !== ''
    ? path.join(root, fromId)
    : path.join(root, `unassigned-${Date.now()}`)
  /* 归档只搬走确实存在的那几项：万一磁盘上已经没有会话（上次异常退出），
     宁可保留该账号原有存档，也不要用空的覆盖掉它。 */
  const hasLive = ENTRIES.some((entry) => existsSync(path.join(home, ...entry.live)))
  if (hasLive) {
    mkdirSync(archive, { recursive: true, mode: 0o700 })
    for (const entry of ENTRIES) {
      const live = path.join(home, ...entry.live)
      if (!existsSync(live)) continue
      const stored = path.join(archive, entry.stored)
      rmSync(stored, { recursive: true, force: true })
      moveAside(live, stored)
    }
  }

  const restored = path.join(root, toId)
  for (const entry of ENTRIES) {
    const live = path.join(home, ...entry.live)
    rmSync(live, { recursive: true, force: true })
    moveAside(path.join(restored, entry.stored), live)
  }
}

/** Drop one store (used when the account is deleted). */
export function removeInterfaceStore(dataDir, key) {
  rmSync(storeDir(dataDir, key), { recursive: true, force: true })
}
