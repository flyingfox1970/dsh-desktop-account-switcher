// 发布面板界面：选升版幅度 → 点开始 → 看每一步状态与日志；失败可只重试那一步。

const api = window.releaser

const els = {
  pkg: document.getElementById('pkg'),
  repo: document.getElementById('repo'),
  targets: document.getElementById('targets'),
  kind: document.getElementById('kind'),
  bump: document.getElementById('bump'),
  otp: document.getElementById('otp'),
  go: document.getElementById('go'),
  cancel: document.getElementById('cancel'),
  retry: document.getElementById('retry'),
  market: document.getElementById('market'),
  marketHint: document.getElementById('marketHint'),
  steps: document.getElementById('steps'),
  log: document.getElementById('log'),
  cwd: document.getElementById('cwd'),
  status: document.getElementById('status')
}

const TARGETS = [
  { id: 'origin', label: 'Gitee' },
  { id: 'github', label: 'GitHub' },
  { id: 'publish', label: 'npm' },
  { id: 'catalog', label: '目录源' }
]

let kind = 'patch'
let running = false
let failedStepId = ''
let info = null

/** 日志只留最近 400 行，避免长时间发布把内存吃掉。 */
function append(line) {
  const atBottom = els.log.scrollHeight - els.log.scrollTop - els.log.clientHeight < 24
  const text = document.createTextNode(line + '\n')
  els.log.appendChild(text)
  while (els.log.childNodes.length > 400) els.log.removeChild(els.log.firstChild)
  if (atBottom) els.log.scrollTop = els.log.scrollHeight
}

function setStatus(text, tone = '') {
  els.status.textContent = text
  els.status.className = tone
}

function renderTargets(remotes) {
  els.targets.innerHTML = ''
  for (const target of TARGETS) {
    const usable = target.id === 'github' ? remotes.includes('github') : true
    const chip = document.createElement('div')
    chip.className = 'target'
    chip.innerHTML = `<span class="dot ${usable ? 'on' : 'off'}"></span>${target.label}${usable ? '' : '（未配置）'}`
    els.targets.appendChild(chip)
  }
}

function renderSteps(steps) {
  els.steps.innerHTML = ''
  for (const step of steps) {
    const item = document.createElement('li')
    item.className = 'step'
    item.dataset.id = step.id
    item.dataset.state = 'pending'
    item.innerHTML = `<span class="mark"></span><span class="text"></span>`
    item.querySelector('.text').textContent = step.label
    els.steps.appendChild(item)
  }
}

function setStepState(id, state) {
  const item = els.steps.querySelector(`li[data-id="${id}"]`)
  if (item === null) return
  item.dataset.state = state
  const marks = { done: '✓', failed: '✕', skipped: '–' }
  item.querySelector('.mark').textContent = marks[state] || ''
}

async function refreshPreview() {
  const preview = await api.preview(kind)
  if (!preview.ok) {
    els.bump.innerHTML = `<b>无法读取版本</b> ${preview.error}`
    els.go.disabled = true
    return false
  }
  els.bump.innerHTML = `<b>${info.version}</b> → <b>${preview.toVersion}</b>`
  if (!running) renderSteps(preview.steps)
  return true
}

function setBusy(busy) {
  running = busy
  els.go.disabled = busy
  els.cancel.hidden = !busy
  els.retry.hidden = true
  els.kind.querySelectorAll('button').forEach((button) => {
    button.disabled = busy
  })
}

els.kind.addEventListener('click', async (event) => {
  const button = event.target.closest('button')
  if (button === null || running) return
  kind = button.dataset.kind
  els.kind.querySelectorAll('button').forEach((item) => item.classList.toggle('active', item === button))
  await refreshPreview()
})

els.otp.addEventListener('input', () => {
  els.otp.value = els.otp.value.replace(/\D/g, '').slice(0, 6)
})

els.go.addEventListener('click', async () => {
  if (running) return
  setBusy(true)
  failedStepId = ''
  els.log.textContent = ''
  setStatus('发布中…')
  const result = await api.start({ kind, otp: els.otp.value })
  setBusy(false)
  if (result.ok) {
    setStatus('发布完成', 'ok')
    append('\n✓ 全部步骤完成')
  } else {
    failedStepId = result.stepId || ''
    setStatus(result.error, 'bad')
    append(`\n✕ ${result.error}`)
    if (failedStepId !== '') els.retry.hidden = false
  }
  await api.info().then((next) => {
    info = next
    els.pkg.textContent = `${next.name} v${next.version}`
    els.repo.textContent = `${next.branch} 分支 · ${next.remotes.map((r) => r).join(' + ')} · ${next.dirty ? '有未提交改动' : '工作区干净'}`
  })
  await refreshPreview()
})

els.cancel.addEventListener('click', async () => {
  await api.cancel()
  setStatus('正在取消…')
})

els.retry.addEventListener('click', async () => {
  if (running || failedStepId === '') return
  setBusy(true)
  setStatus('重试中…')
  const result = await api.retry({ id: failedStepId, otp: els.otp.value })
  setBusy(false)
  if (result.ok) {
    setStatus('发布完成', 'ok')
    append('\n✓ 重试后全部完成')
    failedStepId = ''
  } else {
    setStatus(result.error, 'bad')
    failedStepId = result.stepId || failedStepId
    els.retry.hidden = false
  }
  await refreshPreview()
})

els.market.addEventListener('click', async () => {
  if (running) return
  const result = await api.market()
  if (!result.ok) {
    els.marketHint.textContent = result.error
    setStatus('市场条目生成失败', 'bad')
    return
  }
  const entry = result.entry
  els.marketHint.textContent = result.opened
    ? `已复制 ${entry.entryName}，浏览器已打开提交页（${entry.changed ? '草稿已同步' : '草稿无变化'}）`
    : `已复制 ${entry.entryName}，但打不开浏览器，手动粘贴到 ${entry.marketRepo}`
  append(`市场条目：${entry.file}（${entry.content.split('\n').length} 行）`)
  append(`条目地址：${result.url}`)
  setStatus('已准备市场条目', 'ok')
})

api.onPlan((plan) => {
  renderSteps(plan.steps)
  append(`发布 ${plan.fromVersion} → ${plan.toVersion}（${plan.branch} 分支，远端 ${plan.remotes.join(' + ')}）`)
})

api.onStep((payload) => {
  if (payload.state !== undefined) setStepState(payload.id, payload.state)
})

api.onStepState((payload) => setStepState(payload.id, payload.state))

api.onLine((line) => append(line))

;(async () => {
  info = await api.info()
  els.pkg.textContent = `${info.name} v${info.version}`
  els.repo.textContent = `${info.branch} 分支 · ${info.remotes.join(' + ')} · ${info.dirty ? '有未提交改动' : '工作区干净'}`
  els.cwd.textContent = info.cwd || ''
  renderTargets(info.remotes)
  await refreshPreview()
  setStatus('就绪')
})()
