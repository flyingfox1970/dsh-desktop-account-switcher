#!/usr/bin/env node
// 一键发版：升版本号 → 提交 → 推 Gitee → 推 GitHub → 发布 npm → 校验。
//
// 用法：
//   npm run release                  升 patch（1.6.0 → 1.6.1）
//   npm run release -- minor         升 minor（1.6.1 → 1.7.0）
//   npm run release -- major         升 major（2.0.0）
//   npm run release -- --otp=123456  顺手带上 npm 动态码
//   npm run release -- --dry-run     只打印计划，不改动任何东西
//
// 2FA 动态码与 Gitee 令牌都由 git / npm 自己交互索取，脚本不接触凭据。

import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const REGISTRY = 'https://registry.npmjs.org'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const passthrough = args.filter((item) => item.startsWith('--otp'))
const kind = args.find((item) => !item.startsWith('-')) || 'patch'

const KINDS = ['patch', 'minor', 'major']

function say(message) {
  console.log(`\n› ${message}`)
}

function fail(message) {
  console.error(`\n✗ ${message}`)
  process.exit(1)
}

/** 跑命令并继承终端，让 git / npm 的交互提示（令牌、动态码）正常工作。 */
function run(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { stdio: 'inherit', shell: process.platform === 'win32' })
  if (result.status !== 0) fail(`${command} ${commandArgs.join(' ')} 失败（退出码 ${result.status}）`)
}

/** 跑命令并取输出。 */
function capture(command, commandArgs) {
  return execFileSync(command, commandArgs, { encoding: 'utf8', shell: process.platform === 'win32' }).trim()
}

function bumpVersion(version, level) {
  const matched = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)
  if (matched === null) fail(`package.json 里的版本号无法识别：${version}`)
  const major = Number(matched[1])
  const minor = Number(matched[2])
  const patch = Number(matched[3])
  if (level === 'major') return `${major + 1}.0.0`
  if (level === 'minor') return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

if (!KINDS.includes(kind)) fail(`未知的升版类型「${kind}」，可用：${KINDS.join(' / ')}`)

/* ---------- 前置检查 ---------- */

try {
  capture('git', ['rev-parse', '--is-inside-work-tree'])
} catch {
  fail('当前目录不是 git 仓库')
}

let remote = ''
try {
  remote = capture('git', ['remote', 'get-url', 'origin'])
} catch {
  fail('没有配置 origin 远端，先执行：git remote add origin <仓库地址>')
}

/** 两个远端各自的作用：Gitee 是主推送，GitHub 供插件市场收录与下载量关联。 */
const remotes = capture('git', ['remote']).split(/\s+/).filter(Boolean)
const hasGithub = remotes.includes('github')
const branch = capture('git', ['rev-parse', '--abbrev-ref', 'HEAD'])

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const currentVersion = pkg.version
const nextVersion = bumpVersion(currentVersion, kind)

const dirty = capture('git', ['status', '--porcelain']) !== ''

say(`准备发布 ${pkg.name} ${currentVersion} → ${nextVersion}（${kind}）`)
console.log(`  Gitee（origin）：${remote}`)
if (hasGithub) {
  console.log(`  GitHub（github）：${capture('git', ['remote', 'get-url', 'github'])}`)
} else {
  console.log('  GitHub：未配置该远端，本次只推 Gitee')
}
console.log(`  登记：${REGISTRY}`)
console.log(`  改动：${dirty ? '有未提交改动，将一并提交' : '工作区干净'}`)

if (dryRun) {
  say('dry-run：只打印计划，未做任何改动')
  console.log(`  1. 把 package.json 版本改为 ${nextVersion}`)
  console.log(`  2. git add -A && git commit -m "chore: release v${nextVersion}"`)
  console.log(`  3. git push origin ${branch}`)
  if (hasGithub) console.log(`  4. git push github ${branch}`)
  console.log(`  ${hasGithub ? 5 : 4}. npm publish --registry=${REGISTRY}${passthrough.length > 0 ? ' ' + passthrough.join(' ') : ''}`)
  console.log(`  ${hasGithub ? 6 : 5}. 校验 dist-tags`)
  process.exit(0)
}

/* ---------- 升版并提交 ---------- */

pkg.version = nextVersion
writeFileSync('package.json', `${JSON.stringify(pkg, null, 2)}\n`)
say(`版本号已改为 ${nextVersion}`)

run('git', ['add', '-A'])
/* 提交信息带空格，shell 模式下会被 Windows 拆成多个参数，改用文件传。 */
const messageFile = path.join('.git', 'RELEASE_MSG')
writeFileSync(messageFile, `chore: release v${nextVersion}\n`)
run('git', ['commit', '-F', messageFile])
rmSync(messageFile, { force: true })

/* ---------- 推送 ---------- */

say('推送到 Gitee（SSH 方式无需输入；HTTPS 方式需要用户名 + 私人令牌）')
const pushed = spawnSync('git', ['push', 'origin', branch], { stdio: 'inherit', shell: process.platform === 'win32' })
if (pushed.status !== 0) {
  fail(
    '推送失败。常见两种原因：\n' +
      '  · 报 403 且不弹密码框 —— Gitee 对匿名推送直接拒绝，改用：git -c credential.helper= push（然后输入令牌）\n' +
      '  · 报 Permission denied (publickey) —— 公钥还没加到 Gitee，或私钥路径不对，见 PUBLISHING.zh.md'
  )
}

if (hasGithub) {
  say('推送到 GitHub（同一个提交，两个远端保持一致）')
  const gh = spawnSync('git', ['push', 'github', branch], { stdio: 'inherit', shell: process.platform === 'win32' })
  if (gh.status !== 0) {
    fail(
      'GitHub 推送失败（Gitee 已推成功）。常见原因：\n' +
        '  · Permission denied (publickey) —— GitHub 尚未配置 SSH 公钥，见 PUBLISHING.zh.md\n' +
        '  · 网络不可达 —— 稍后补推：git push github ' + branch
    )
  }
}

/* ---------- 发布 ---------- */

say('发布到 npm（浏览器授权或动态码由 npm 自己提示）')
run('npm', ['publish', `--registry=${REGISTRY}`, ...passthrough])

/* ---------- 校验 ---------- */

say('校验 registry 上的版本')
run('npm', ['view', pkg.name, 'dist-tags', '--json', `--registry=${REGISTRY}`])

console.log(`\n✓ ${pkg.name}@${nextVersion} 已发布${hasGithub ? '（Gitee + GitHub 已同步）' : ''}`)
