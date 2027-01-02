// 发布面板主进程：把 scripts/release-steps.cjs 的步骤串起来，边跑边把日志推给界面。
//
// 这里只做三件事：显示仓库现状、按计划跑步骤、失败时允许重试那一步。
// 所有 git / npm 动作都在这个进程里以子进程方式执行，不经过任何远程服务。

const { BrowserWindow, app, ipcMain } = require('electron')
const path = require('node:path')
const { REGISTRY, buildPlan, repoInfo, runStep } = require('../../scripts/release-steps.cjs')

const CWD = path.resolve(__dirname, '..', '..')

let win = null
let plan = null
let running = null
let cancelled = false
let currentChild = null
let currentStepId = ''

function createWindow() {
  win = new BrowserWindow({
    width: 760,
    height: 660,
    minWidth: 660,
    minHeight: 540,
    title: 'DSH 插件发布器',
    backgroundColor: '#10131a',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  win.loadFile(path.join(__dirname, 'index.html'))
}

app.whenReady().then(createWindow)
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})
app.on('window-all-closed', () => app.quit())

/** 主进程 → 界面的事件，界面没开时静默丢弃。 */
function emit(channel, payload) {
  if (win !== null && !win.isDestroyed()) win.webContents.send(channel, payload)
}

ipcMain.handle('release:info', () => ({ ...repoInfo(CWD), registry: REGISTRY }))

ipcMain.handle('release:preview', (_event, kind) => {
  try {
    const preview = buildPlan({ cwd: CWD, kind, otp: '' })
    return { ok: true, toVersion: preview.toVersion, steps: preview.steps.map((step) => ({ id: step.id, label: step.label })) }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
})

ipcMain.handle('release:start', async (_event, { kind, otp }) => {
  if (running !== null) return { ok: false, error: '已经在发布了' }
  try {
    plan = buildPlan({ cwd: CWD, kind, otp: String(otp || '').trim() })
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
  cancelled = false
  emit('release:plan', {
    fromVersion: plan.info.version,
    toVersion: plan.toVersion,
    branch: plan.info.branch,
    remotes: plan.info.remotes,
    steps: plan.steps.map((step) => ({ id: step.id, label: step.label }))
  })
  running = execute(plan.steps)
  const result = await running
  running = null
  return result
})

/** 只重跑失败的那一步：动态码过期是最常见的失败，重跑即可，不需要重新升版。 */
ipcMain.handle('release:retry', async (_event, { id, otp }) => {
  if (running !== null || plan === null) return { ok: false, error: '没有可重试的步骤' }
  const index = plan.steps.findIndex((step) => step.id === id)
  if (index < 0) return { ok: false, error: '找不到该步骤' }
  if (id === 'publish' && typeof otp === 'string' && otp.trim() !== '') {
    plan.steps[index] = { ...plan.steps[index], commands: [{ cmd: 'npm', args: ['publish', `--registry=${REGISTRY}`, `--otp=${otp.trim()}`] }] }
  }
  cancelled = false
  emit('release:step', { id, state: 'running' })
  running = (async () => {
    const code = await runStep(plan.steps[index], context())
    if (code !== 0) return { ok: false, error: '重试仍失败', stepId: id }
    const rest = plan.steps.slice(index + 1)
    return execute(rest)
  })()
  const result = await running
  running = null
  return result
})

ipcMain.handle('release:cancel', () => {
  if (running === null) return false
  cancelled = true
  if (currentChild !== null) {
    try {
      currentChild.kill()
    } catch {
      /* 进程可能已经结束 */
    }
  }
  return true
})

function context() {
  return {
    cwd: CWD,
    branch: plan.info.branch,
    onLine: (line) => emit('release:line', line),
    onState: (state) => emit('release:step-state', { id: currentStepId, state }),
    track: (child) => {
      currentChild = child
    },
    cancelled: () => cancelled
  }
}

/** 顺序执行步骤，任何一步失败就停在那里。 */
async function execute(steps) {
  for (const step of steps) {
    if (cancelled) return { ok: false, error: '已取消', stepId: step.id }
    currentStepId = step.id
    emit('release:step', { id: step.id, state: 'running' })
    let code
    try {
      code = await runStep(step, context())
    } catch (error) {
      emit('release:line', String((error && error.message) || error))
      code = -1
    }
    currentChild = null
    if (cancelled) {
      emit('release:step', { id: step.id, state: 'skipped' })
      return { ok: false, error: '已取消', stepId: step.id }
    }
    if (code !== 0) return { ok: false, error: `${step.label} 失败`, stepId: step.id }
  }
  return { ok: true, error: '', stepId: '' }
}
