// 发布流程的唯一实现。
//
// CLI（scripts/release.mjs）和发布面板（tools/release-panel）都从这里取步骤，
// 保证「点按钮」和「敲命令」执行的是同一串命令，不会两边跑偏。
//
// 全部动作只碰本机：git 推两个远端，npm 发到官方 registry，目录源改本地文件。

const { spawn, spawnSync } = require('node:child_process')
const { existsSync, readFileSync, writeFileSync } = require('node:fs')
const path = require('node:path')

/** npm 官方 registry；本机默认配置是只读镜像，发布必须显式指定。 */
const REGISTRY = 'https://registry.npmjs.org'

/** 升版幅度。 */
const KINDS = ['patch', 'minor', 'major']

function readText(file) {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

/** 同步执行一条命令，返回 stdout（失败返回 null）。用于读状态这类瞬时操作。 */
function exec(cwd, cmd, args) {
  const line = [cmd, ...args].map(quoteToken).join(' ')
  const result = spawnSync(line, { cwd, encoding: 'utf8', windowsHide: true, shell: true })
  if (result.status !== 0) return null
  return (result.stdout || '').trim()
}

/** 仓库现状：包名、版本、远端名、分支、是否有未提交改动；不合法时给出原因。 */
function repoInfo(cwd) {
  const base = { cwd, name: '', version: '0.0.0', remotes: [], branch: 'master', dirty: false }
  const pkgText = readText(path.join(cwd, 'package.json'))
  if (pkgText === null) return { ...base, ok: false, problem: '这个目录没有 package.json，不像是 npm 包目录' }
  let pkg
  try {
    pkg = JSON.parse(pkgText)
  } catch {
    return { ...base, ok: false, problem: 'package.json 不是合法 JSON' }
  }
  const branch = exec(cwd, 'git', ['rev-parse', '--abbrev-ref', 'HEAD'])
  if (branch === null) return { ...base, ok: false, problem: '这个目录不是 git 仓库（或 git 不可用）' }
  const remotes = (exec(cwd, 'git', ['remote']) || '').split(/\r?\n/).filter(Boolean)
  return {
    ok: true,
    problem: '',
    cwd,
    name: typeof pkg.name === 'string' ? pkg.name : '',
    version: typeof pkg.version === 'string' ? pkg.version : '0.0.0',
    remotes,
    branch,
    dirty: (exec(cwd, 'git', ['status', '--porcelain']) || '') !== '',
    hasCatalog: existsSync(path.join(cwd, 'catalog', 'market.json'))
  }
}

/** 1.6.3 + patch → 1.6.4 */
function bumpVersion(version, kind) {
  const matched = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version))
  if (matched === null) return null
  const major = Number(matched[1])
  const minor = Number(matched[2])
  const patch = Number(matched[3])
  if (kind === 'major') return `${major + 1}.0.0`
  if (kind === 'minor') return `${major}.${minor + 1}.0`
  if (kind === 'patch') return `${major}.${minor}.${patch + 1}`
  return null
}

/**
 * 给 shell 拼命令时用的引号规则。
 *
 * Windows 上 `npm` 是 .cmd，必须过一层 shell；而 shell 会把参数直接拼串，
 * 带空格的提交信息（`chore: release v1.0.1`）会被拆成两个参数。所以这里
 * 自己拼好整行再交给 shell，而不是让 Node 逐个传参。
 */
function quoteToken(token) {
  const text = String(token)
  if (text === '') return '""'
  return /[\s"&|<>^()]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** 起一条命令，逐行回调输出；返回 child 供取消，finished 在结束时给出退出码。 */
function startCommand({ cwd, cmd, args, onLine }) {
  const line = [cmd, ...args].map(quoteToken).join(' ')
  const child = spawn(line, { cwd, shell: true, windowsHide: true })
  let settled = false
  const read = (chunk) => {
    for (const text of chunk.toString().split(/\r?\n/)) {
      if (text.trim() !== '' && typeof onLine === 'function') onLine(text)
    }
  }
  child.stdout.on('data', read)
  child.stderr.on('data', read)
  const finished = new Promise((resolve) => {
    const settle = (code) => {
      if (settled) return
      settled = true
      resolve(code)
    }
    child.on('error', (error) => {
      read(String((error && error.message) || error))
      settle(-1)
    })
    child.on('close', (code) => settle(code === null ? -1 : code))
  })
  return { child, finished }
}

/** 把 package.json 里的版本号换成新值，保持原有缩进与键序。 */
function writeVersion(cwd, version) {
  const file = path.join(cwd, 'package.json')
  const text = readText(file)
  if (text === null) throw new Error('找不到 package.json')
  const next = text.replace(/("version"\s*:\s*")([^"]*)(")/, (_all, head, _old, tail) => head + version + tail)
  if (next === text && !text.includes(`"${version}"`)) throw new Error('package.json 里没有 version 字段')
  writeFileSync(file, next)
}

/** 目录源自述的更新日期对齐到本次发布，便于源端看出新鲜度。 */
function touchCatalog(cwd) {
  const file = path.join(cwd, 'catalog', 'market.json')
  const text = readText(file)
  if (text === null) return false
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const next = text.replace(/("updated"\s*:\s*")([^"]*)(")/, (_all, head, _old, tail) => head + today + tail)
  if (next === text) return false
  writeFileSync(file, next)
  return true
}

/** 官方市场仓库；收录靠往这里提 PR，没有推送接口。 */
const MARKET_REPO = 'awesome-dsh-plugin/awesome-dsh-plugin'

/** 从 package.json 的 repository 取出 GitHub 地址；不是 GitHub 就返回 null。 */
function githubUrl(cwd) {
  const pkg = JSON.parse(readText(path.join(cwd, 'package.json')) || '{}')
  const raw = typeof pkg.repository === 'string' ? pkg.repository : (pkg.repository && pkg.repository.url) || ''
  const matched = /github\.com[/:]([^/]+)\/([^/.#]+)/i.exec(String(raw))
  if (matched === null) return null
  const owner = matched[1]
  const repo = matched[2].replace(/\.git$/, '')
  return { owner, repo, url: `https://github.com/${owner}/${repo}` }
}

/** YAML 单行标量：压成一行，含「: 」或特殊开头时加引号。 */
function yamlScalar(text) {
  const value = String(text).replace(/\s+/g, ' ').trim()
  return /: |^[-?&*!|>%@`"']/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value
}

/**
 * 生成官方市场条目（`owner__repo.yml`），同时把仓库里的草稿同步成最新。
 *
 * 市场只认 GitHub 地址、文件名必须由 url 推出、描述必须单行，这几条都在这里兜住。
 * 返回内容由调用方决定怎么送出去（面板复制到剪贴板并打开预填页）。
 */
function marketEntry(cwd) {
  const github = githubUrl(cwd)
  if (github === null) return { ok: false, reason: 'package.json 的 repository 不是 GitHub 地址，市场只收录 GitHub 仓库' }
  const slug = `${github.owner}__${github.repo}`
  const file = `catalog/${slug}.yml`
  const target = path.join(cwd, file)
  const existing = readText(target) || ''
  const field = (key) => {
    const matched = new RegExp(`^\\s{2}${key}:\\s*(.*)$`, 'm').exec(existing)
    return matched === null ? '' : matched[1].replace(/^["']|["']$/g, '').trim()
  }
  const categoryLine = /^category:\s*(.+)$/m.exec(existing)
  const category = categoryLine === null ? 'ui' : categoryLine[1].trim()
  const en = field('en') || 'Multi-account switcher for the DeepSeek desktop app.'
  const zh = field('zh') || 'DeepSeek 桌面端多账号切换插件。'
  const content = [
    `url: ${github.url}`,
    `name: ${github.owner}/${github.repo}`,
    `category: ${category}`,
    'description:',
    `  en: ${yamlScalar(en)}`,
    `  zh: ${yamlScalar(zh)}`,
    ''
  ].join('\n')
  const changed = content !== existing
  if (changed) writeFileSync(target, content)
  return { ok: true, file, slug, entryName: `${slug}.yml`, content, changed, marketRepo: MARKET_REPO }
}

/** 发布后核对：两个远端是否同一提交；`checkNpm` 为真时再看 npm 上的最新版本。 */
async function verifyAll(cwd, { name, branch, version, onLine, checkNpm = true }) {
  const say = (line) => {
    if (typeof onLine === 'function') onLine(line)
  }
  const fetch = startCommand({ cwd, cmd: 'git', args: ['fetch', '--all', '--quiet'] })
  await fetch.finished

  const remotes = (exec(cwd, 'git', ['remote']) || '').split(/\r?\n/).filter(Boolean)
  const shas = new Map()
  for (const remote of remotes) {
    const sha = exec(cwd, 'git', ['rev-parse', `${remote}/${branch}`])
    if (sha !== null) shas.set(remote, sha.slice(0, 7))
  }
  say(`远端提交：${[...shas].map(([remote, sha]) => `${remote}=${sha}`).join('  ')}`)
  if (new Set(shas.values()).size > 1) say('注意：两个远端不在同一个提交上，需要补推')
  if (!checkNpm) return shas

  const latest = exec(cwd, 'npm', ['view', name, 'version', `--registry=${REGISTRY}`])
  if (latest === null) say(`${name} 版本查询失败，可稍后手动复核`)
  else say(`npm 当前版本：${latest}${latest === version ? ' ✓' : `（期望 ${version}）`}`)
  return shas
}

/** 远端指向哪个平台，只用于把步骤名说清楚；认不出就返回空串。 */
function remoteHost(cwd, remote) {
  const url = exec(cwd, 'git', ['remote', 'get-url', remote])
  if (url === null) return ''
  if (/gitee\.com/i.test(url)) return 'Gitee'
  if (/github\.com/i.test(url)) return 'GitHub'
  return ''
}

/**
 * 组出这次发布的完整步骤。
 *
 * @param options - `cwd` 仓库根、`kind` 升版幅度、`otp` 六位动态码（可空）、
 *   `targets` 目标开关（`origin` Gitee、`github` GitHub、`publish` npm、`catalog` 目录源），
 *   关掉的目标不会出现在计划里。
 */
function buildPlan({ cwd, kind, otp, targets }) {
  const info = repoInfo(cwd)
  if (!info.ok) throw new Error(info.problem)
  const toVersion = bumpVersion(info.version, kind)
  if (toVersion === null) throw new Error(`读不出当前版本号：${info.version}`)
  const hasGithub = info.remotes.includes('github')
  const wanted = { origin: true, github: true, publish: true, catalog: true, ...(targets || {}) }
  const hasCatalog = existsSync(path.join(cwd, 'catalog', 'market.json'))
  const steps = [{ id: 'version', label: `版本 ${info.version} → ${toVersion}`, action: 'bump', value: toVersion }]
  if (wanted.catalog && hasCatalog) steps.push({ id: 'catalog', label: '更新目录源 catalog/market.json', action: 'catalog' })
  steps.push({
    id: 'commit',
    label: `提交 release v${toVersion}`,
    commands: [
      { cmd: 'git', args: ['add', '-A'] },
      { cmd: 'git', args: ['commit', '-m', `chore: release v${toVersion}`] }
    ]
  })
  if (wanted.origin) {
    const host = remoteHost(cwd, 'origin')
    steps.push({
      id: 'origin',
      label: `推送 ${host === '' ? 'origin' : host}（origin/${info.branch}）`,
      commands: [{ cmd: 'git', args: ['push', 'origin', info.branch] }]
    })
  }
  if (wanted.github && hasGithub) {
    const host = remoteHost(cwd, 'github')
    steps.push({
      id: 'github',
      label: `推送 ${host === '' ? 'github' : host}（github/${info.branch}）`,
      commands: [{ cmd: 'git', args: ['push', 'github', info.branch] }]
    })
  }
  if (wanted.publish) {
    const access = String(info.name).startsWith('@') ? ['--access', 'public'] : []
    steps.push({
      id: 'publish',
      label: `发布 npm ${toVersion}`,
      commands: [{ cmd: 'npm', args: ['publish', `--registry=${REGISTRY}`, ...access, ...(otp ? [`--otp=${otp}`] : [])] }]
    })
  }
  steps.push({ id: 'verify', label: '校验远端与 npm 版本', action: 'verify', value: toVersion, name: info.name, checkNpm: wanted.publish })
  return { info, toVersion, steps, hasGithub, targets: wanted }
}

/**
 * 跑一个步骤。
 *
 * @param step - `buildPlan` 产出的步骤对象。
 * @param context - `cwd`、`onLine(text)`、`onState(state)`、`track(child)`、`cancelled()`。
 * @returns 退出码，0 为成功；被取消时返回 -2。
 */
async function runStep(step, context) {
  const { cwd, onLine, onState, track, cancelled } = context
  const notify = (state) => {
    if (typeof onState === 'function') onState(state)
  }
  const stopped = () => typeof cancelled === 'function' && cancelled()
  notify('running')

  if (step.action === 'bump') {
    writeVersion(cwd, step.value)
    notify('done')
    return 0
  }

  if (step.action === 'catalog') {
    const changed = touchCatalog(cwd)
    if (typeof onLine === 'function' && !changed) onLine('目录源日期已是今天，跳过改写')
    notify('done')
    return 0
  }

  if (step.action === 'verify') {
    await verifyAll(cwd, { name: step.name, branch: context.branch, version: step.value, onLine, checkNpm: step.checkNpm !== false })
    if (stopped()) {
      notify('skipped')
      return -2
    }
    notify('done')
    return 0
  }

  for (const command of step.commands) {
    if (stopped()) {
      notify('skipped')
      return -2
    }
    const { child, finished } = startCommand({ cwd, cmd: command.cmd, args: command.args, onLine })
    if (typeof track === 'function') track(child)
    const code = await finished
    if (code !== 0) {
      notify('failed')
      return code
    }
  }
  notify('done')
  return 0
}

/** 顺序跑完整个计划，遇到失败即停。 */
async function runPlan(plan, context) {
  let index = 0
  for (const step of plan.steps) {
    const code = await runStep(step, context)
    if (code !== 0) return { ok: false, failed: step, index, code }
    index += 1
  }
  return { ok: true, failed: null, index, code: 0 }
}

module.exports = {
  REGISTRY,
  KINDS,
  MARKET_REPO,
  repoInfo,
  bumpVersion,
  buildPlan,
  runStep,
  runPlan,
  startCommand,
  verifyAll,
  marketEntry
}
