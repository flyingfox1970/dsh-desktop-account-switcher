// dsh-desktop-account-switcher — interface swap worker.
//
// Runs as a detached child of the DSH harness process (started through the app
// binary with `ELECTRON_RUN_AS_NODE=1`). It waits for the app to exit, swaps the
// per-account interface data, then starts DSH again.
//
// Waiting is what makes the swap safe: the live process keeps the workspace
// registry and the session projection cache in memory and rewrites them on the
// way out, so exchanging the files underneath it would corrupt the target
// account's data. Once the process is gone the files are final.
//
// Usage: <app-binary> swap-worker.mjs <pid> <parent-pid> <json-payload>

import { appendFileSync, rmSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import path from 'node:path'
import { readJsonSync, swapInterface, writeJsonSync } from './interface.js'

/** How long the app gets to close on its own / after being forced. */
const GRACEFUL_WAIT_MS = 60_000
const FORCED_WAIT_MS = 20_000
const POLL_MS = 250

const [pidArg, parentArg, payloadArg] = process.argv.slice(2)
const payload = JSON.parse(payloadArg)
const watched = [Number(pidArg), Number(parentArg)].filter((pid) => Number.isInteger(pid) && pid > 0)

function log(message) {
  if (typeof payload.logFile !== 'string') return
  try {
    appendFileSync(payload.logFile, `${new Date().toISOString()} worker: ${message}\n`)
  } catch {
    /* 日志失败不能挡住切号 */
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error !== null && error !== undefined && error.code === 'EPERM'
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Resolves true once no watched process is left, false when the deadline passes. */
async function waitForExit(limit) {
  const deadline = Date.now() + limit
  for (;;) {
    if (!watched.some((pid) => alive(pid))) return true
    if (Date.now() >= deadline) return false
    await sleep(POLL_MS)
  }
}

/** Last resort when the app ignored the stop request: end it by image name. */
function forceQuit() {
  try {
    spawnSync('taskkill', ['/IM', path.basename(payload.exe), '/F'], { stdio: 'ignore', windowsHide: true })
  } catch (error) {
    log('taskkill failed: ' + String((error && error.message) || error))
  }
}

/**
 * Environment for the relaunched app. The worker itself runs as node
 * (`ELECTRON_RUN_AS_NODE=1`) under the harness' IPC channel; either inherited
 * variable would make the app exit immediately instead of opening a window, so
 * they are dropped here.
 */
function appEnvironment() {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.NODE_CHANNEL_FD
  delete env.NODE_CHANNEL_SERIALIZATION_MODE
  return env
}

/** Start DSH again; falls back to Explorer when the direct child exits early. */
async function launchApp() {
  const cwd = path.dirname(payload.exe)
  try {
    const child = spawn(payload.exe, [], { detached: true, stdio: 'ignore', cwd, env: appEnvironment() })
    child.unref()
    await sleep(2500)
    if (child.exitCode === null && (child.pid === undefined || alive(child.pid))) {
      log('relaunched')
      return true
    }
    log('direct relaunch exited early: ' + String(child.exitCode))
  } catch (error) {
    log('direct relaunch failed: ' + String((error && error.message) || error))
  }
  try {
    spawn('explorer.exe', [payload.exe], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
    log('relaunched through explorer')
    return true
  } catch (error) {
    log('explorer relaunch failed: ' + String((error && error.message) || error))
    return false
  }
}

async function swapNow() {
  /* 认领校验：pending 标记已被更新的切号请求覆盖（at 不同）时，本次让位给最新派发的 worker，
     避免两个 worker 并发交换同一份数据。 */
  const pending = readJsonSync(payload.pendingFile, null)
  if (pending === null || pending.at !== payload.at) {
    log('pending marker missing or superseded; a newer worker owns the swap')
    return
  }
  const pointer = readJsonSync(payload.pointerFile, { version: 1, activeId: null })
  if (pointer.activeId === payload.toId) {
    /* 界面数据已经是目标账号的：上次交换其实已完成，只差清标记。 */
    log('swap already done; clearing pending marker')
    try {
      rmSync(payload.pendingFile, { force: true })
    } catch {
      /* 清不掉也无妨，下次启动 state 会提示 */
    }
    await launchApp()
    return
  }
  let swapped = false
  try {
    swapInterface({ home: payload.home, dataDir: payload.dataDir, fromId: payload.fromId, toId: payload.toId })
    writeJsonSync(payload.pointerFile, { version: 1, activeId: payload.toId })
    swapped = true
    log(`swapped ${payload.fromId ?? '(none)'} -> ${payload.toId}`)
  } catch (error) {
    /* 交换失败保留 pending 标记：重启后 state 会提示界面仍是旧账号，再点一次切换可补做。 */
    log('swap failed: ' + String((error && error.message) || error))
  }
  if (swapped) {
    try {
      rmSync(payload.pendingFile, { force: true })
    } catch {
      /* 删不掉也无妨：下次启动 state 会提示 */
    }
  }
  await launchApp()
}

let exited = await waitForExit(GRACEFUL_WAIT_MS)
if (!exited) {
  log('app still running, forcing shutdown')
  forceQuit()
  exited = await waitForExit(FORCED_WAIT_MS)
}
if (exited) await swapNow()
else log('app did not exit, nothing swapped or relaunched')

process.exit(0)
