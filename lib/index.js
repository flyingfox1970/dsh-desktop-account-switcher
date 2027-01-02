// dsh-desktop-account-switcher — host half.
//
// Keeps several DeepSeek accounts as encrypted snapshots and switches the
// signed-in account by rewriting the grant record that
// `@deepseek-ai/dsh-deepseek-account` watches (`credentials/record-updated`),
// and by exchanging the per-account interface data (workspaces, session list,
// conversations) while the app is down.
//
// Everything stays on this machine: snapshots live in
// `~/.dsh/account-switcher/accounts.json`, encrypted with AES-256-GCM, and the
// key is kept in DSH's own credential store (file fallback for custom
// compositions without a credentials provider).

import { spawn } from 'node:child_process'
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PENDING_FILE, POINTER_FILE, readJsonSync, removeInterfaceStore, renameStore, storeSessionCount, writeJsonSync } from './interface.js'

/** Stable Cordis plugin name; must match `cordis.patch.yml`'s `id`. */
export const name = 'dsh-desktop-account-switcher'

/** The HTTP carrier and the credential store are both required. */
export const inject = ['webServer', 'credentials']

/** Route prefix this plugin owns. */
const ROUTE_PREFIX = '/__dsh-desktop-account-switcher/'

/** Grant record owned by `@deepseek-ai/dsh-deepseek-account`. */
const ACCOUNT_KEY = 'deepseek-account-platform/default'

/**
 * Record holding this plugin's own snapshot-encryption key. The name predates
 * the package rename and is kept on purpose: changing it would orphan the key
 * an earlier version already put there, and the snapshots it encrypts.
 */
const KEY_RECORD = 'dsh-account-switcher/vault-key'

const DEFAULT_DIR = path.join(os.homedir(), '.dsh', 'account-switcher')
const BODY_LIMIT = 64 * 1024
const ALG = 'aes-256-gcm'

/** Where snapshots and the fallback key live; `config.dataDir` overrides the default. */
function pathsFor(config) {
  const dir = config && typeof config.dataDir === 'string' && config.dataDir.trim() !== ''
    ? config.dataDir.trim()
    : DEFAULT_DIR
  return {
    dir,
    file: path.join(dir, 'accounts.json'),
    keyFile: path.join(dir, 'vault.key'),
    pointerFile: path.join(dir, POINTER_FILE),
    pendingFile: path.join(dir, PENDING_FILE),
    logFile: path.join(dir, 'interface.log')
  }
}

/**
 * The harness home holding the live interface data, resolved the same way the
 * harness itself does: `$DSH_HOME`, then `~/.dsh`.
 */
function harnessHome() {
  const raw = process.env.DSH_HOME
  const value = typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : path.join(os.homedir(), '.dsh')
  if (value === '~') return os.homedir()
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(os.homedir(), value.slice(2))
  return path.resolve(value)
}

/** The account whose interface is live on disk, or null before the first binding. */
function readPointer(paths) {
  const parsed = readJsonSync(paths.pointerFile, { version: 1, activeId: null })
  return {
    activeId: typeof parsed.activeId === 'string' && parsed.activeId !== '' ? parsed.activeId : null,
    pending: readJsonSync(paths.pendingFile, null) !== null
  }
}

/**
 * Who a snapshot belongs to, independent of the token: the service rotates the
 * token on every sign-in, so neither the snapshot id nor the token hash can
 * name a person. The issuer plus the nickname the service shows does.
 *
 * @returns the store key for a known nickname, or null while it is still unknown.
 */
function identityKey(account) {
  const nickname = typeof account.profileName === 'string' ? account.profileName.trim() : ''
  if (nickname === '' || typeof account.issuer !== 'string' || account.issuer === '') return null
  const digest = createHash('sha256').update(`account|${account.issuer}|${nickname}`).digest('hex')
  return 'who-' + digest.slice(0, 16)
}

/**
 * The name of this account's interface archive. Records that predate the
 * nickname — or were saved while the profile could not be read — fall back to
 * their id, which is exactly what older versions wrote, so their data stays
 * reachable without a migration.
 */
function storeKey(account) {
  const identity = identityKey(account)
  return identity !== null ? identity : account.id
}

/**
 * Move a person's archive to the key that names them now, and repoint the live
 * pointer when it referenced the old key — otherwise the very next switch would
 * hand the person an empty archive.
 */
function adoptStore(paths, fromKey, toKey) {
  if (fromKey === toKey) return
  try {
    if (!renameStore(paths.dir, fromKey, toKey)) return
  } catch {
    return
  }
  const pointer = readPointer(paths)
  if (pointer.activeId !== fromKey) return
  try {
    writeJsonSync(paths.pointerFile, { version: 1, activeId: toKey })
  } catch {
    /* 指针写不进去时下次启动会按旧键重新对齐 */
  }
}

/**
 * Bind the live interface data to the signed-in account the first time this
 * version runs, so the sessions already on disk belong to the account that is
 * signed in right now — the same account keeps showing them after a switch
 * away and back.
 */
function bindInterface(paths, accounts, activeHash) {
  const pointer = readPointer(paths)
  if (activeHash === null) return pointer
  const owner = accounts.find((account) => account.tokenHash === activeHash)
  if (owner === undefined) return pointer
  const key = storeKey(owner)
  if (pointer.activeId === null) {
    try {
      writeJsonSync(paths.pointerFile, { version: 1, activeId: key })
      return { activeId: key, pending: pointer.pending }
    } catch {
      return pointer
    }
  }
  if (pointer.activeId !== key && pointer.activeId === owner.id) {
    adoptStore(paths, pointer.activeId, key)
    return { activeId: key, pending: pointer.pending }
  }
  return pointer
}

/** Avatar colours, picked by position so a new account never looks like an old one. */
const PALETTE = ['#3f7cff', '#e2703a', '#2fa36b', '#a25bf2', '#d9a72c', '#37b6c4', '#d9548a', '#7d8cff']

/* ---------- 传输辅助 ---------- */

function sendJson(res, payload, status = 200) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Content-Length', String(body.length))
  res.setHeader('Cache-Control', 'no-store')
  res.end(body)
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = []
    let size = 0
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > BODY_LIMIT) {
        finish({ __tooLarge: true })
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (text === '') return finish({})
      try {
        const parsed = JSON.parse(text)
        finish(parsed !== null && typeof parsed === 'object' ? parsed : {})
      } catch {
        finish({ __malformed: true })
      }
    })
    req.on('error', () => finish({ __malformed: true }))
  })
}

/* ---------- 加解密 ---------- */

function seal(key, plaintext) {
  const iv = randomBytes(12)
  const cipher = createCipheriv(ALG, key, iv)
  const encrypted = Buffer.concat([cipher.update(Buffer.from(plaintext, 'utf8')), cipher.final()])
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: encrypted.toString('base64') }
}

function open(key, sealed) {
  const decipher = createDecipheriv(ALG, key, Buffer.from(sealed.iv, 'base64'))
  decipher.setAuthTag(Buffer.from(sealed.tag, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(sealed.data, 'base64')), decipher.final()]).toString('utf8')
}

async function ensureDir(paths) {
  await fs.mkdir(paths.dir, { recursive: true, mode: 0o700 })
}

/** Snapshot key: kept in DSH's credential store, with a local file fallback. */
async function vaultKey(ctx, paths) {
  const record = await ctx.credentials.readRecord(KEY_RECORD)
  if (record !== undefined) {
    const raw = record && record.payload && record.payload.key
    if (typeof raw === 'string') {
      const buf = Buffer.from(raw, 'base64')
      if (buf.length === 32) {
        await mirrorKeyFile(paths, raw)
        return buf
      }
    }
  }
  let key
  try {
    const existing = await fs.readFile(paths.keyFile, 'base64')
    const buf = Buffer.from(existing, 'base64')
    if (buf.length === 32) key = buf
  } catch {
    /* 首次运行：下面生成 */
  }
  if (key === undefined) {
    key = randomBytes(32)
    await ensureDir(paths)
    await fs.writeFile(paths.keyFile, key.toString('base64'), { mode: 0o600 })
  }
  if (record === undefined) {
    try {
      await ctx.credentials.modifyRecord(KEY_RECORD, async () => ({
        kind: 'grant',
        payload: { version: 1, key: key.toString('base64') }
      }))
    } catch {
      /* 凭据存储不可写时保留文件密钥，功能不受影响 */
    }
  }
  return key
}

/**
 * Keep the fallback file equal to the authoritative record. They diverge if a
 * version ever writes one without the other, and a later fallback to the stale
 * key would make the saved snapshots unreadable.
 */
async function mirrorKeyFile(paths, raw) {
  try {
    const current = await fs.readFile(paths.keyFile, 'utf8')
    if (current.trim() === raw) return
  } catch {
    /* 文件缺失：下面补写 */
  }
  try {
    await ensureDir(paths)
    await fs.writeFile(paths.keyFile, raw, { mode: 0o600 })
  } catch {
    /* 写不进文件时仍以记录为准 */
  }
}

/* ---------- 快照存取 ---------- */

const EMPTY_STATE = { version: 1, accounts: [] }

/** 快照文件存在但解不开：密钥不匹配或文件损坏。UI 据此给出备份重建指引。 */
function unreadableSnapshot() {
  return Object.assign(new Error('snapshot-unreadable'), { code: 'SNAPSHOT_UNREADABLE' })
}

async function loadState(ctx, paths) {
  let envelope
  try {
    const text = await fs.readFile(paths.file, 'utf8')
    envelope = JSON.parse(text)
  } catch (error) {
    if (error && error.code === 'ENOENT') return { ...EMPTY_STATE }
    /* 文件读得到但不是合法快照信封：按不可读处理，而不是静默当空库覆盖掉。 */
    throw unreadableSnapshot()
  }
  if (!envelope || typeof envelope.iv !== 'string') return { ...EMPTY_STATE }
  const key = await vaultKey(ctx, paths)
  try {
    const plain = open(key, envelope)
    const parsed = JSON.parse(plain)
    if (!parsed || !Array.isArray(parsed.accounts)) return { ...EMPTY_STATE }
    return { version: 1, accounts: parsed.accounts }
  } catch {
    /* 解不开（GCM 校验失败）或明文损坏：明确上报，别让所有动作一起 500 卡死。 */
    throw unreadableSnapshot()
  }
}

async function saveState(ctx, paths, state) {
  await ensureDir(paths)
  const key = await vaultKey(ctx, paths)
  const envelope = seal(key, JSON.stringify({ version: state.version, accounts: state.accounts }))
  const tmp = `${paths.file}.tmp`
  await fs.writeFile(tmp, JSON.stringify(envelope), { mode: 0o600 })
  await fs.rename(tmp, paths.file)
}

/* ---------- 账号凭据 ---------- */

function isGrant(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    value.version === 1 &&
    typeof value.token === 'string' &&
    value.token.length > 0 &&
    typeof value.issuer === 'string' &&
    value.issuer.length > 0
  )
}

async function currentGrant(ctx) {
  const record = await ctx.credentials.readRecord(ACCOUNT_KEY)
  if (record === undefined || record === null) return null
  if (record.kind !== 'grant' || !isGrant(record.payload)) return null
  return { version: 1, token: record.payload.token, issuer: record.payload.issuer }
}

function tokenHash(token) {
  return createHash('sha256').update(String(token)).digest('base64').slice(0, 22)
}

function sameToken(a, b) {
  const left = Buffer.from(String(a))
  const right = Buffer.from(String(b))
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

function sanitizeName(raw, fallback) {
  const name = typeof raw === 'string' ? raw.trim().slice(0, 40) : ''
  return name === '' ? fallback : name
}

/** Keep only image references the renderer may show: http(s) or inline data URLs. */
function sanitizeAvatar(raw) {
  if (typeof raw !== 'string') return ''
  const value = raw.trim().slice(0, 4096)
  return /^(https?:\/\/|data:image\/)/i.test(value) ? value : ''
}

function nextColor(state) {
  const used = new Set(state.accounts.map((account) => account.color))
  const free = PALETTE.find((color) => !used.has(color))
  return free !== undefined ? free : PALETTE[state.accounts.length % PALETTE.length]
}

function newId() {
  return 'acct_' + Date.now().toString(36) + randomBytes(3).toString('hex')
}

/** Client-facing account projection — never carries the token. */
function projectAccount(account, activeHash) {
  return {
    id: account.id,
    name: account.name,
    color: account.color,
    avatarUrl: account.avatarUrl || '',
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    tokenHash: account.tokenHash,
    active: activeHash !== null && activeHash === account.tokenHash
  }
}

async function buildState(ctx, paths) {
  const state = await loadState(ctx, paths)
  const grant = await currentGrant(ctx)
  const activeHash = grant === null ? null : tokenHash(grant.token)
  const pointer = bindInterface(paths, state.accounts, activeHash)
  /* 凭据轮换自愈：用户在界面数据归属账号的身份下重新登录（或官方刷新了 token），
     把当前凭据写回该账号的快照——否则下次切回它时会掉登录。
     切号进行中（pending 标记还在）绝不回写：此刻凭据已经是目标账号的，而界面数据还属于来源账号。 */
  if (grant !== null && pointer.activeId !== null && readJsonSync(paths.pendingFile, null) === null) {
    const owner = state.accounts.find((account) => storeKey(account) === pointer.activeId)
    if (owner !== undefined && owner.tokenHash !== activeHash) {
      owner.token = grant.token
      owner.issuer = grant.issuer
      owner.tokenHash = activeHash
      owner.updatedAt = Date.now()
      await saveState(ctx, paths, state)
    }
  }
  return {
    ok: true,
    signedIn: grant !== null,
    activeTokenHash: activeHash,
    accounts: state.accounts.map((account) => projectAccount(account, activeHash)),
    /* 当前磁盘上的界面数据属于哪个账号；pending 表示上次切号的重启没走完。 */
    interfaceOwner: pointer.activeId,
    interfacePending: pointer.pending
  }
}

/* ---------- 动作 ---------- */

/**
 * 服务端每次登录都会轮换 token，而 `tokenHash` 是从 token 算出来的，
 * 所以拿它当账号身份会让同一个人每登录一次就多出一条新记录 —— 新记录没有界面存档，
 * 切过去就是空白。这里补一层身份判断：认不出哈希就按 `issuer + 资料昵称` 认人。
 */
function sameProfile(account, issuer, profileName) {
  return account.issuer === issuer && (account.profileName ?? account.name) === profileName
}

/** 存档里一段会话都没有的账号，删掉不会丢数据。 */
async function interfaceStoreIsEmpty(dataDir, key) {
  return storeSessionCount(dataDir, key) === 0
}

/**
 * 同一个人因 token 轮换而留下的空记录，在真正命中旧记录后顺手清掉，
 * 否则菜单里会一直堆着重名行，点错一条就会写入过期 token。
 */
async function pruneEmptyDuplicates(paths, state, issuer, profileName, keep) {
  if (profileName === '') return false
  const keepKey = storeKey(keep)
  const duplicates = []
  for (const account of state.accounts) {
    if (account === keep) continue
    if (!sameProfile(account, issuer, profileName)) continue
    if (!(await interfaceStoreIsEmpty(paths.dir, storeKey(account)))) continue
    duplicates.push(account)
  }
  if (duplicates.length === 0) return false
  state.accounts = state.accounts.filter((account) => !duplicates.includes(account))
  for (const account of duplicates) {
    /* 同一份存档可能被两条记录共指，删目录会连本人数据一起删掉。 */
    if (storeKey(account) === keepKey) continue
    try {
      removeInterfaceStore(paths.dir, storeKey(account))
    } catch {
      /* 删不掉存档不该让保存失败 */
    }
  }
  return true
}

async function actionSave(ctx, paths, body) {
  const grant = await currentGrant(ctx)
  if (grant === null) {
    return { ok: false, error: 'not-signed-in' }
  }
  const state = await loadState(ctx, paths)
  const hash = tokenHash(grant.token)
  /* 身份键只认官方资料名：用户手输名字会污染 identityKey，两个不同账号可能撞进同一份界面存档。 */
  const officialName = typeof body.officialName === 'string' && body.officialName.trim() !== '' ? body.officialName : body.name
  const profileName = sanitizeName(officialName, '')
  const now = Date.now()
  let existing = state.accounts.find((account) => account.tokenHash === hash)
  if (existing === undefined && profileName !== '') {
    existing = state.accounts.find((account) => sameProfile(account, grant.issuer, profileName))
  }
  if (existing !== undefined) {
    const before = storeKey(existing)
    existing.name = sanitizeName(body.name, existing.name)
    existing.profileName = profileName !== '' ? profileName : existing.profileName
    existing.updatedAt = now
    existing.token = grant.token
    existing.issuer = grant.issuer
    existing.tokenHash = hash
    existing.avatarUrl = sanitizeAvatar(body.avatarUrl) || existing.avatarUrl || ''
    /* 认出昵称后，这条记录名下的会话要跟着换成按人命名的那份存档。 */
    const after = storeKey(existing)
    adoptStore(paths, before, after)
    await pruneEmptyDuplicates(paths, state, grant.issuer, profileName, existing)
    await saveState(ctx, paths, state)
    return { ok: true, updated: true, account: projectAccount(existing, hash) }
  }
  const account = {
    id: newId(),
    name: sanitizeName(body.name, `账号 ${state.accounts.length + 1}`),
    profileName: profileName !== '' ? profileName : undefined,
    color: nextColor(state),
    avatarUrl: sanitizeAvatar(body.avatarUrl),
    token: grant.token,
    issuer: grant.issuer,
    tokenHash: hash,
    createdAt: now,
    updatedAt: now
  }
  state.accounts.push(account)
  await saveState(ctx, paths, state)
  return { ok: true, updated: false, account: projectAccount(account, hash) }
}

async function actionSwitch(ctx, paths, body, log) {
  const state = await loadState(ctx, paths)
  const account = state.accounts.find((item) => item.id === body.id)
  if (account === undefined) return { ok: false, error: 'unknown-account' }
  const key = storeKey(account)
  const grant = await currentGrant(ctx)
  if (grant !== null && sameToken(grant.token, account.token)) {
    /* 凭据已是这个账号：检查上次切号是否留下没走完的交换（pending），能补就补。 */
    const pending = readJsonSync(paths.pendingFile, null)
    if (pending !== null && pending.toId === key) {
      const pointer = readPointer(paths)
      if (pointer.activeId === key) {
        /* 界面数据其实已经是目标账号的，只差清掉残留标记。 */
        try {
          await fs.unlink(paths.pendingFile)
        } catch {
          /* 清不掉下次还会提示，无害 */
        }
        return { ok: true, alreadyActive: true }
      }
      return {
        ok: true,
        alreadyActive: false,
        restarting: true,
        target: { id: key, name: account.name }
      }
    }
    return { ok: true, alreadyActive: true }
  }
  const pointer = bindInterface(
    paths,
    state.accounts,
    grant === null ? null : tokenHash(grant.token)
  )
  /* 先写 pending 标记再换凭据：顺序反了的话，凭据换了而标记没写成，登录态与界面数据会脱钩且无人提示。 */
  try {
    writeJsonSync(paths.pendingFile, { version: 1, fromId: pointer.activeId, toId: key, at: Date.now() })
  } catch (error) {
    log('cannot write pending marker: ' + String((error && error.message) || error))
    return { ok: false, error: 'cannot-write-pending' }
  }
  await ctx.credentials.modifyRecord(ACCOUNT_KEY, async () => ({
    kind: 'grant',
    payload: { version: 1, token: account.token, issuer: account.issuer }
  }))
  /* 凭据已经换好；界面数据要等进程退出后才能换（内存里还握着旧的工作区与会话）。 */
  if (pointer.activeId === key) return { ok: true, alreadyActive: false }
  return {
    ok: true,
    alreadyActive: false,
    restarting: true,
    target: { id: key, name: account.name }
  }
}

/**
 * Fill in facts a snapshot saved before the renderer could read them: the
 * picture, and a real display name for rows still carrying the auto name.
 * Never overwrites a name the user chose.
 */
async function actionEnrich(ctx, paths, body) {
  const state = await loadState(ctx, paths)
  const account = state.accounts.find((item) => item.id === body.id)
  if (account === undefined) return { ok: false, error: 'unknown-account' }
  let changed = false
  const avatar = sanitizeAvatar(body.avatarUrl)
  if ((account.avatarUrl || '') === '' && avatar !== '') {
    account.avatarUrl = avatar
    changed = true
  }
  const name = sanitizeName(body.name, '')
  /* 名字以官方昵称为准：只要客户端送来的名字与快照不同就更新（含手输名字的账号）。 */
  if (name !== '' && name !== account.name) {
    account.name = name
    changed = true
  }
  /* 官方昵称同时是身份键的材料：老快照里存的是手输名字的，在线时顺带对齐。 */
  if (name !== '' && account.profileName !== name) {
    account.profileName = name
    changed = true
  }
  if (!changed) return { ok: true, unchanged: true }
  account.updatedAt = Date.now()
  await saveState(ctx, paths, state)
  return { ok: true, unchanged: false }
}

async function actionRename(ctx, paths, body) {
  const state = await loadState(ctx, paths)
  const account = state.accounts.find((item) => item.id === body.id)
  if (account === undefined) return { ok: false, error: 'unknown-account' }
  account.name = sanitizeName(body.name, account.name)
  account.updatedAt = Date.now()
  await saveState(ctx, paths, state)
  return { ok: true, account: projectAccount(account, null) }
}

async function actionRemove(ctx, paths, body) {
  const state = await loadState(ctx, paths)
  const target = state.accounts.find((item) => item.id === body.id)
  if (target === undefined) return { ok: false, error: 'unknown-account' }
  state.accounts = state.accounts.filter((item) => item !== target)
  await saveState(ctx, paths, state)
  /* 账号删除即删掉它的独立会话/工作区数据；确认文案已经说明这一点。 */
  const key = storeKey(target)
  const shared = state.accounts.some((item) => storeKey(item) === key)
  if (!shared) {
    try {
      removeInterfaceStore(paths.dir, key)
    } catch {
      /* 存储删不掉不该让整个动作失败 */
    }
  }
  return { ok: true }
}

async function actionSignOut(ctx) {
  await ctx.credentials.deleteRecord(ACCOUNT_KEY)
  return { ok: true }
}

/** Every route answers with the full state so the page never renders half of it. */
async function runAction(ctx, paths, action, body, log) {
  let result
  if (action === 'state') result = { ok: true }
  else if (action === 'save') result = await actionSave(ctx, paths, body)
  else if (action === 'switch') result = await actionSwitch(ctx, paths, body, log)
  else if (action === 'rename') result = await actionRename(ctx, paths, body)
  else if (action === 'remove') result = await actionRemove(ctx, paths, body)
  else if (action === 'enrich') result = await actionEnrich(ctx, paths, body)
  else if (action === 'signOut') result = await actionSignOut(ctx)
  else return { ok: false, error: 'unknown-action' }
  if (result.ok !== true) return result
  const state = await buildState(ctx, paths)
  return { ...result, state }
}

/* ---------- 界面数据切换 ---------- */

/** The app binary to launch again once the interface data has been swapped. */
function appExecutable() {
  const candidates = [
    /* 非标准安装路径可用环境变量直接指定应用主程序。 */
    process.env.DSH_APP_EXE,
    process.execPath,
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe')
  ]
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && /\.exe$/i.test(candidate) && !/node\.exe$/i.test(candidate)) return candidate
  }
  return process.execPath
}

/**
 * Stop the app so the interface data can be swapped. The harness runs in a
 * child process of the Electron shell, where `electron` is not importable, so
 * the fallback ends the shell (`process.ppid`) — the worker waits for it to
 * disappear before touching anything on disk.
 */
async function stopApp() {
  try {
    const electron = await import('electron')
    if (electron && electron.app && typeof electron.app.quit === 'function') {
      electron.app.quit()
      return 'app-quit'
    }
  } catch {
    /* 子进程里没有 electron 模块，走结束父进程 */
  }
  try {
    process.kill(process.ppid, 'SIGTERM')
    return 'kill-parent'
  } catch {
    setTimeout(() => process.exit(0), 200)
    return 'exit-child'
  }
}

/**
 * Save the pending marker, hand the swap to a detached worker that outlives
 * this process, then stop the app; the worker brings it back up.
 */
async function scheduleInterfaceRestart(paths, log) {
  /* pending 标记已在 switch 动作里写好（先于换凭据）；这里只负责派发 worker 并关应用。 */
  const pending = readJsonSync(paths.pendingFile, null)
  if (pending === null || typeof pending.toId !== 'string') {
    log('no pending marker; skip interface restart')
    return
  }
  const home = harnessHome()
  const exe = appExecutable()
  const payload = JSON.stringify({
    home,
    dataDir: paths.dir,
    fromId: typeof pending.fromId === 'string' ? pending.fromId : null,
    toId: pending.toId,
    at: typeof pending.at === 'number' ? pending.at : 0,
    exe,
    pendingFile: paths.pendingFile,
    pointerFile: paths.pointerFile,
    logFile: paths.logFile
  })
  try {
    const worker = fileURLToPath(new URL('./swap-worker.mjs', import.meta.url))
    const child = spawn(exe, [worker, String(process.pid), String(process.ppid), payload], {
      detached: true,
      stdio: 'ignore',
      cwd: home,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
    })
    child.unref()
  } catch (error) {
    log('cannot start swap worker: ' + String((error && error.message) || error))
    return
  }
  /* 先让 HTTP 响应回到渲染进程，再关应用。 */
  await new Promise((resolve) => setTimeout(resolve, 800))
  log('stopping app: ' + await stopApp())
}

/* ---------- 插件主体 ---------- */

/**
 * Register the same-origin JSON routes the settings page talks to.
 * @param ctx - host context.
 * @param config - `{ dataDir? }`; snapshots default to `~/.dsh/account-switcher`.
 */
export function apply(ctx, config = {}) {
  const webServer = ctx.get('webServer')
  if (webServer === undefined) return
  const paths = pathsFor(config)

  function log(message) {
    try {
      ctx.logger?.warn?.('[dsh-desktop-account-switcher] ' + message)
    } catch {
      /* 日志失败不能影响路由 */
    }
    try {
      appendFileSync(paths.logFile, `${new Date().toISOString()} ${message}\n`)
    } catch {
      /* 日志目录不可写时只留宿主日志 */
    }
  }

  log(
    `runtime pid=${process.pid} ppid=${process.ppid} electron=${process.versions.electron ?? '-'} `
    + `exe=${process.execPath} home=${harnessHome()}`
  )

  function handlerFor(action) {
    return (req, res) => {
      req.on('error', () => {})
      res.on('error', () => {})
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST')
        sendJson(res, { ok: false, error: 'method-not-allowed' }, 405)
        return
      }
      /* 防本机服务被浏览器跨源 POST 打中（CSRF）：带 Origin 的请求必须同源才放行。
         file:// 页面的 Origin 是字符串 "null"，放行（能发这种请求的攻击者已在本机运行）。 */
      const origin = req.headers.origin
      if (typeof origin === 'string' && origin !== 'null') {
        let sameAuthority = false
        try {
          sameAuthority = new URL(origin).host === req.headers.host
        } catch {
          sameAuthority = false
        }
        if (!sameAuthority) {
          sendJson(res, { ok: false, error: 'origin-not-allowed' }, 403)
          return
        }
      }
      return readBody(req).then((body) => {
        if (body.__tooLarge) {
          sendJson(res, { ok: false, error: 'body-too-large' }, 413)
          return
        }
        if (body.__malformed) {
          sendJson(res, { ok: false, error: 'invalid-json' }, 400)
          return
        }
        return Promise.resolve(runAction(ctx, paths, action, body, log)).then(
          (result) => {
            sendJson(res, result)
            /* 响应先回渲染进程，再关应用让 worker 换界面数据。 */
            if (result !== null && result !== undefined && result.restarting === true) {
              void scheduleInterfaceRestart(paths, log)
            }
          },
          (error) => {
            log('action ' + action + ' failed: ' + String((error && error.message) || error))
            sendJson(
              res,
              { ok: false, error: error && error.code === 'SNAPSHOT_UNREADABLE' ? 'snapshot-unreadable' : 'internal-error' },
              500
            )
          }
        )
      })
    }
  }

  const actions = ['state', 'save', 'switch', 'rename', 'remove', 'enrich', 'signOut']
  const disposes = []
  for (const action of actions) {
    try {
      const dispose = webServer.register({
        kind: 'exact',
        path: ROUTE_PREFIX + action,
        handler: handlerFor(action)
      })
      if (typeof dispose === 'function') disposes.push(dispose)
    } catch (error) {
      log('route ' + action + ' not registered: ' + String((error && error.message) || error))
    }
  }

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => {
      for (const dispose of disposes.splice(0)) {
        try {
          dispose()
        } catch {
          /* 卸载阶段的失败不再上抛 */
        }
      }
    }, 'dsh-desktop-account-switcher: routes')
  }
}
