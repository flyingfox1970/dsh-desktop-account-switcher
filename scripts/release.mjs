#!/usr/bin/env node
// 一键发版（命令行版）：升版本号 → 更新目录源 → 提交 → 推 Gitee → 推 GitHub → 发布 npm → 校验。
//
// 用法：
//   npm run release                  升 patch（1.6.0 → 1.6.1）
//   npm run release -- minor         升 minor（1.6.1 → 1.7.0）
//   npm run release -- major         升 major（2.0.0）
//   npm run release -- --otp=123456  顺手带上 npm 动态码
//   npm run release -- --dry-run     只打印计划，不改动任何东西
//
// 步骤本身在 scripts/release-steps.cjs，与桌面发布面板共用同一份实现。
// 令牌、动态码由 git / npm 自己交互索取，脚本不接触凭据。

import { execSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { KINDS, REGISTRY, buildPlan, runPlan } = require('./release-steps.cjs')

const cwd = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const otpArg = argv.find((item) => item.startsWith('--otp='))
const otp = otpArg === undefined ? '' : otpArg.slice('--otp='.length).trim()
const kind = argv.find((item) => KINDS.includes(item)) || 'patch'

function fail(message) {
  console.error(`\n✗ ${message}`)
  process.exit(1)
}

let plan
try {
  plan = buildPlan({ cwd, kind, otp })
} catch (error) {
  fail(String((error && error.message) || error))
}

const { info, toVersion, steps } = plan
console.log(`准备发布 ${info.name} ${info.version} → ${toVersion}（${kind}）`)
for (const remote of info.remotes) {
  console.log(`  远端 ${remote}：${execSync(`git remote get-url ${remote}`, { cwd }).toString().trim()}`)
}
console.log(`  登记：${REGISTRY}`)
console.log(`  改动：${info.dirty ? '有未提交改动，将一并提交' : '工作区干净'}`)

if (dryRun) {
  console.log('\ndry-run：只打印计划，未做任何改动')
  steps.forEach((step, index) => {
    console.log(`  ${index + 1}. ${step.label}`)
  })
  process.exit(0)
}

console.log('')
const result = await runPlan(plan, {
  cwd,
  branch: info.branch,
  onLine: (line) => console.log(`  ${line}`),
  onState: () => {}
})

if (!result.ok) {
  const hints = {
    version: '版本号没写进去，检查 package.json 的 version 字段格式',
    catalog: '目录源改写失败，检查 catalog/market.json 是否存在 updated 字段',
    commit: '提交失败，多为工作区没有可提交内容或存在未解决的合并冲突',
    origin: '推 Gitee 失败：报 403 用 git -c credential.helper= push；报 publickey 则先配好 SSH',
    github: '推 GitHub 失败：Gitee 已成功，配好 SSH 后补推 git push github <分支>',
    publish: 'npm 发布失败：动态码过期就换一个重试；版本号已存在则需再升一版',
    verify: '校验步骤出错，不影响发布结果，可手动跑 git rev-parse + npm view 复核'
  }
  fail(`${result.failed.label} 失败\n  ${hints[result.failed.id] || '见上方输出'}\n  修复后重跑不会重复升版：npm run release 会取当前版本再升一级`)
}

console.log(`\n✓ ${info.name}@${toVersion} 已发布${plan.hasGithub ? '（Gitee + GitHub 已同步）' : '（仅 Gitee，未配置 github 远端）'}`)
