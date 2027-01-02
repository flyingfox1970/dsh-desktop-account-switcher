// 发布面板主进程：把 scripts/release-steps.cjs 的步骤串起来，边跑边把日志推给界面。
//
// 这里只做三件事：显示仓库现状、按计划跑步骤、失败时允许重试那一步。
// 所有 git / npm 动作都在这个进程里以子进程方式执行，不经过任何远程服务。

const { BrowserWindow, app, clipboard, dialog, ipcMain, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { MARKET_REPO, REGISTRY, buildPlan, marketEntry, repoInfo, runStep } = require('../../scripts/release-steps.cjs')

/** 面板自己所在的仓库，作为没选过目录时的默认仓库。 */
const HOME_REPO = path.resolve(__dirname, '..', '..')

let win = null
let plan = null
let running = null
let cancelled = false
let currentChild = null
let currentStepId = ''
/** 当前要发布的仓库目录；换仓库只改这一个变量。 */
let repoDir = HOME_REPO

/** 上次选过的仓库记在本机用户数据里，下次打开直接沿用。 */
function stateFile() {
  return path.join(app.getPath('userData'), 'release-panel.json')
}

function loadRepoDir() {
  const fromArgv = process.argv.slice(2).find((item) => !item.startsWith('-'))
  if (typeof fromArgv === 'string' && fs.existsSync(fromArgv)) return path.resolve(fromArgv)
  try {
    const saved = JSON.parse(fs.readFileSync(stateFile(), 'utf8'))
    if (typeof saved.repoDir === 'string' && fs.existsSync(saved.repoDir)) return saved.repoDir
  } catch {
    /* 首次运行没有记录 */
  }
  return HOME_REPO
}

function rememberRepoDir(dir) {
  try {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true })
    fs.writeFileSync(stateFile(), JSON.stringify({ repoDir: dir }, null, 2))
  } catch {
    /* 记不住也不影响本次发布 */
  }
}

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

app.whenReady().then(() => {
  repoDir = loadRepoDir()
  createWindow()
})
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})
app.on('window-all-closed', () => app.quit())

/** 主进程 → 界面的事件，界面没开时静默丢弃。 */
function emit(channel, payload) {
  if (win !== null && !win.isDestroyed()) win.webContents.send(channel, payload)
}

ipcMain.handle('release:info', () => ({ ...repoInfo(repoDir), registry: REGISTRY }))

/** 选仓库：换掉当前目录并记住，返回新仓库的现状。 */
ipcMain.handle('repo:pick', async () => {
  if (running !== null) return { ok: false, error: '发布过程中不能换仓库' }
  const picked = await dialog.showOpenDialog(win, {
    title: '选择要发布的插件仓库',
    properties: ['openDirectory'],
    defaultPath: repoDir
  })
  if (picked.canceled || picked.filePaths.length === 0) return { ok: false, canceled: true }
  return switchRepo(picked.filePaths[0])
})

ipcMain.handle('repo:reselect', (_event, dir) => {
  if (running !== null) return { ok: false, error: '发布过程中不能换仓库' }
  return switchRepo(String(dir || ''))
})

/** 切到新目录；不合法就保持原仓库不动，只把原因带回去。 */
function switchRepo(dir) {
  const target = path.resolve(dir)
  const info = repoInfo(target)
  if (!info.ok) return { ok: false, error: info.problem, cwd: target }
  repoDir = target
  rememberRepoDir(target)
  return { ok: true, info: { ...info, registry: REGISTRY } }
}

ipcMain.handle('release:preview', (_event, { kind, targets }) => {
  try {
    const preview = buildPlan({ cwd: repoDir, kind, targets, otp: '' })
    return { ok: true, toVersion: preview.toVersion, steps: preview.steps.map((step) => ({ id: step.id, label: step.label })) }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
})

ipcMain.handle('release:start', async (_event, { kind, otp, targets }) => {
  if (running !== null) return { ok: false, error: '已经在发布了' }
  try {
    plan = buildPlan({ cwd: repoDir, kind, otp: String(otp || '').trim(), targets })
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

/**
 * 推送到插件市场：市场是收录制，没有推送接口。
 * 这里生成 owner__repo.yml、复制到剪贴板、并在浏览器打开预填好内容的 GitHub 新建文件页，
 * 剩下的提交动作由你在网页上确认（避免在本机保存 GitHub 写权限令牌）。
 */
ipcMain.handle('release:market', async () => {
  const entry = marketEntry(repoDir)
  if (!entry.ok) return { ok: false, error: entry.reason }
  clipboard.writeText(entry.content)
  const branch = await detectDefaultBranch(entry.marketRepo)
  const url =
    `https://github.com/${entry.marketRepo}/new/${branch}` +
    `?filename=${encodeURIComponent(entry.entryName)}` +
    `&value=${encodeURIComponent(entry.content)}`
  try {
    await shell.openExternal(url)
  } catch (error) {
    return { ok: true, opened: false, entry, url, error: String((error && error.message) || error) }
  }
  return { ok: true, opened: true, entry, url }
})

/** 市场仓库的默认分支名；查不到就按 main 猜，页面会提示分支不存在。 */
async function detectDefaultBranch(repo) {
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'dsh-release-panel' }
    })
    if (!response.ok) return 'main'
    const payload = await response.json()
    return typeof payload.default_branch === 'string' && payload.default_branch !== '' ? payload.default_branch : 'main'
  } catch {
    return 'main'
  }
}

ipcMain.handle('release:cancel', () => {  if (running === null) return false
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
    cwd: repoDir,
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
