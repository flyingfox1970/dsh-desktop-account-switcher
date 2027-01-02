# 发布指南：GitHub + Gitee 源码 + npm 包

这个项目用三个地方，分工不同：

| 位置 | 作用 | 远端名 |
| --- | --- | --- |
| GitHub | 源码主仓；插件市场收录**只认 GitHub 地址**；npm 的 `repository` 指回这里，下载量才能关联到卡片 | `github` |
| Gitee | 国内镜像与源码备份；可放发行版 `.tgz` 附件供手工安装 | `origin` |
| npm | 真正的分发渠道，**DSH 插件市场按 npm 包检索** | — |

所以「发布插件作品」= 推 Gitee + 推 GitHub + `npm publish`。只推仓库不上 npm，市场里搜不到；只上 npm 不推 GitHub，卡片关联不到仓库。

两个远端保存同一个提交，`git remote -v` 应能看到：

```
github  git@github.com:flyingfox1970/dsh-desktop-account-switcher.git
origin  git@gitee.com:flyingfox1970/dsh-desktop-account-switcher.git
```

## 零、速查（发一版只要这几步）

双击桌面「DSH 发布器」→ 选 patch/minor/major → 填动态码 → 开始发布。等价命令行：

```powershell
cd "C:\Users\flyin\Documents\Trae-CN\temp_20270101_01\dsh-account-switcher"

npm run release                      # 升版 + 目录源 + 提交 + 推 Gitee + 推 GitHub + npm publish + 校验
# 若 2FA 没被脚本带过去，补一次：
npm publish --registry=https://registry.npmjs.org --otp=你的6位动态码

# 校验
git rev-parse origin/master github/master
npm view dsh-desktop-account-switcher dist-tags --json --registry=https://registry.npmjs.org
```

面板或脚本哪一步失败，按第三节的对照表补做那一步即可，不要重复升版。面板还能直接「重试这一步」。

---

## 一、一次性准备

### Gitee

1. **公开仓库需要账号安全评级达标**：在 设置 → 双因素认证 里开启 TOTP，或绑定可靠的第三方账号（QQ / 微信 / 钉钉等）。不开会看到「账号安全评级较低，发布公开内容前请完成 2FA 设置」。
2. **HTTPS 推送必须用私人令牌，不能用登录密码**：
   头像 → 设置 → 私人访问令牌 → 生成新令牌 → 权限勾 `projects` → 提交 → **立刻复制**（只显示一次）。
   密码框里粘的就是这串令牌。

3. **推荐改用 SSH，彻底免掉令牌**：

   ```powershell
   ssh-keygen -t ed25519 -C "flyingfox1970@126.com" -f $HOME\.ssh\gitee_ed25519 -N '""'
   ```

   把 `$HOME\.ssh\gitee_ed25519.pub` 的内容整行贴到 <https://gitee.com/profile/ssh-keys>，然后改远端：

   ```powershell
   git remote set-url origin git@gitee.com:flyingfox1970/dsh-desktop-account-switcher.git
   git config core.sshCommand "ssh -i C:/Users/flyin/.ssh/gitee_ed25519 -o IdentitiesOnly=yes"
   ```

   验证：`ssh -i $HOME\.ssh\gitee_ed25519 -T git@gitee.com`，看到 `Hi flyingfox1970! You've successfully authenticated` 即成功，之后 `git push` 不再问密码。

### GitHub

1. 仓库已建：<https://github.com/flyingfox1970/dsh-desktop-account-switcher>。
2. 配 SSH（免用户名口令）并注册远端（只需一次）：

   ```powershell
   ssh-keygen -t ed25519 -C "flyingfox1970@126.com" -f $HOME\.ssh\github_ed25519 -N '""'
   Get-Content $HOME\.ssh\github_ed25519.pub     # 整行贴到 https://github.com/settings/keys
   ssh -i $HOME\.ssh\github_ed25519 -T git@github.com   # 看到 "Hi flyingfox1970!" 即成功

   git remote add github git@github.com:flyingfox1970/dsh-desktop-account-switcher.git
   git config core.sshCommand "ssh -i C:/Users/flyin/.ssh/github_ed25519 -o IdentitiesOnly=yes"
   ```

   > `core.sshCommand` 只能有一个值，同时配了 Gitee 和 GitHub 两把私钥时，用 `~/.ssh/config` 按 Host 分流更稳：
   > ```
   > Host github.com
   >   IdentityFile ~/.ssh/github_ed25519
   > Host gitee.com
   >   IdentityFile ~/.ssh/gitee_ed25519
   > ```

3. 推一次建立跟踪关系：`git push -u github master`。

### npm

1. 在 <https://www.npmjs.com/signup> 注册并完成邮箱验证。
2. 建议把 2FA 设为 **Authorization and writes**（授权与写入）：<https://www.npmjs.com/settings/~/tfa>。
   设为「仅授权」时，发布这一步可能直接被拒。
3. 发布时每次都要输入一次动态码，这是 npm 的强制要求，不能跳过，也不允许用「绕过 2FA 的令牌」代替。

---

## 二、首次发布

在项目目录执行（PowerShell）：

```powershell
cd "C:\Users\flyin\Documents\Trae-CN\temp_20270101_01\dsh-account-switcher"

# 1. 确认要提交的内容
git status

# 2. 提交
git add -A
git commit -m "feat: 首次发布"

# 3. 关联远端（只需一次；已存在则跳过）
git remote add origin git@gitee.com:flyingfox1970/dsh-desktop-account-switcher.git
git remote add github git@github.com:flyingfox1970/dsh-desktop-account-switcher.git

# 4. 推送（SSH 方式直接过；HTTPS 方式：用户名 + 私人令牌）
git push -u origin master
git push -u github master

# 5. 登录 npm（用户名 → 密码 → 邮箱 → 动态码）
npm login --auth-type=legacy --registry=https://registry.npmjs.org

# 6. 发布（动态码先准备好，30 秒一变）
npm publish --registry=https://registry.npmjs.org --otp=你的6位动态码
```

`--registry` 不能省：本机默认 registry 是 `registry.npmmirror.com`，那是只读镜像，`npm publish` 会失败。

---

## 三、日常发版

两种方式跑的是同一套步骤（实现在 `scripts/release-steps.cjs`），随便用哪种。

### 方式 A：双击桌面「DSH 发布器」

桌面快捷方式指向 `tools/release-panel/launch.cmd`，打开是一个小面板：

1. 顶栏显示当前仓库的包名与版本，右侧「选择仓库…」可以换成任意插件仓库（上次选过的目录会记住，下次打开直接沿用）；
2. 选升版幅度（patch / minor / major），面板会实时显示「1.6.3 → 1.6.4」；
3. 顶部四个目标徽章（Gitee / GitHub / npm / 目录源）是开关：点一下熄灭就跳过该步，步骤列表会实时增减；全关时「开始发布」禁用并提示「至少选一个目标」。徽章会按仓库实际情况自动置灰：没有 `origin` / `github` 远端、没有 `catalog/market.json` 的都点不动；
4. 在验证器里抄 6 位动态码填进去（留空也能跑，但 npm 多半会失败）；
5. 点「开始发布」，状态逐个亮起，日志实时滚动；
6. 任意一步失败会停在那里，点「重试这一步」只重跑失败的那一步，不会重复升版；
7. 「推送到插件市场」是独立按钮：生成收录条目、复制到剪贴板、打开预填好的 GitHub 提交页（见第八节）。

面板复用本机已有的 Electron（优先仓库内 `node_modules/electron`，否则用 `C:\Users\flyin\Apps\TaskbarHub\node_modules\electron`）。两处都没有时执行 `npm i -D electron`。所有动作都在本机子进程里执行，除 git / npm 本身不联网。

### 用同一个面板发布其他 DSH 插件

发布器已经与具体仓库解耦，任何满足下面条件的目录都能发：

| 条件 | 是否必须 | 说明 |
| --- | --- | --- |
| 有 `package.json` | 必须 | 版本号、包名从这里读；scoped 包（`@scope/x`）发布时自动加 `--access public` |
| 是 git 仓库 | 必须 | 提交与推送靠它；分支名自动取当前分支 |
| `origin` 远端 | 可选 | 没有就置灰该徽章，其余步骤照跑 |
| `github` 远端 | 可选 | 同上；没有就只推 origin |
| `catalog/market.json` | 可选 | 没有就跳过目录源步骤 |
| 远端不要叫 origin/github | 目前不支持 | 需要在本文件里改远端名，或先 `git remote rename` |

三种打开方式：双击快捷方式（沿用上次目录）、`launch.cmd D:\path\to\repo`、面板里点「选择仓库…」。命令行用户可以直接 `cd` 到目标仓库后跑 `node <本仓库>/scripts/release.mjs`（该脚本仍以自身所在仓库为发布对象，换仓库请用面板）。

### 方式 B：命令行

在项目目录执行一条命令：

```powershell
cd "C:\Users\flyin\Documents\Trae-CN\temp_20270101_01\dsh-account-switcher"
npm run release
```

它依次做：升版本号（默认 patch）→ 更新目录源 `catalog/market.json` → `git add -A` + 提交 → 推 `origin`（Gitee）→ 推 `github`（GitHub，未配置则跳过）→ `npm publish`（官方 registry）→ 校验两个远端 sha 与 npm 版本。中途的令牌、动态码由 git / npm 自己弹提示。

需要换升版幅度或带上动态码：

```powershell
npm run release -- minor          # 1.6.3 → 1.7.0
npm run release -- major          # 2.0.0
npm run release -- --otp=123456   # 顺手带动态码
npm run release -- --dry-run      # 只看计划，不动任何东西
```

**同一个版本号不能重复发布**，这是 npm 的硬规则；脚本已经替你升版，不用手动改。

脚本失败时怎么收尾：

| 卡在哪 | 现状 | 怎么办 |
| --- | --- | --- |
| 推 Gitee 失败 | 版本号与提交已在本地，GitHub 未推 | 补推 `git push origin master`，再单独 `npm publish --registry=https://registry.npmjs.org` |
| 推 GitHub 失败 | Gitee 已推成功，npm 未发布 | 补推 `git push github master`，之后照常 `npm publish ...` |
| `npm publish` 失败 | 两个远端都已推上去，版本未发布 | 直接重跑 `npm publish ...`；同一版本号仍可发布，不必再升版 |
| 需要改代码重发 | 该版本号可能已被占用 | 改完再跑一次 `npm run release`（自动升到下一个版本） |

不想用脚本时，等价的原始命令：

```powershell
cd "C:\Users\flyin\Documents\Trae-CN\temp_20270101_01\dsh-account-switcher"

npm version patch                                   # 1.6.3 → 1.6.4（minor/major 按需）
git add -A
git commit -m "chore: release v1.6.4"
git push origin master                              # Gitee
git push github master                              # GitHub

npm publish --registry=https://registry.npmjs.org --otp=你的6位动态码
npm view dsh-desktop-account-switcher dist-tags --json --registry=https://registry.npmjs.org
```

**同一个版本号不能重复发布**，这是 npm 的硬规则。每次发布前必须先升版本号。

---

## 四、发布后校验

```powershell
# 两个远端应是同一个提交
git fetch --all --quiet; git rev-parse origin/master github/master

# 版本号与 latest 标签
npm view dsh-desktop-account-switcher dist-tags --json --registry=https://registry.npmjs.org

# 实际安装一遍（在临时目录，别污染项目）
mkdir C:\Temp\das-check; cd C:\Temp\das-check
npm init -y
npm install dsh-desktop-account-switcher --registry=https://registry.npmjs.org
npm ls dsh-desktop-account-switcher --depth=0
```

装到的版本应等于你刚发布的版本，`node_modules\dsh-desktop-account-switcher\lib` 下应有 4 个文件。

DSH 插件市场有索引缓存，刚发布后搜不到属正常，等一段时间再搜 `account switcher` 或 `多账号`。

---

## 五、报错对照表

| 报错 | 原因 | 处理 |
| --- | --- | --- |
| `Two-factor authentication (2FA) is enabled ... use a personal access token` + `403` | Gitee 推送的密码填的是登录密码 | 密码处填私人令牌 |
| `git push` **静默**返回 403、**根本不弹密码框** | Gitee 对匿名推送直接回 403（不是 401），Git 收不到「需要认证」信号，永远不提示 | 强制绕过凭据助手：`git -c credential.helper= push`；或改用 SSH |
| `Permission denied (publickey)` | 公钥没加到 Gitee，或私钥路径不对 | 上传 `~/.ssh/gitee_ed25519.pub`，并用 `git config core.sshCommand "ssh -i <私钥绝对路径> -o IdentitiesOnly=yes"` 指定私钥 |
| `git push github` 报 `Permission denied (publickey)` | GitHub 还没配 SSH 公钥，或 `core.sshCommand` 只指了 Gitee 那把私钥 | 上传 `github_ed25519.pub`；两把私钥共存时改用 `~/.ssh/config` 按 Host 分流 |
| `fatal: 'github' does not appear to be a git repository` | 没添加 GitHub 远端 | `git remote add github git@github.com:flyingfox1970/dsh-desktop-account-switcher.git` |
| `ssh: connect to host github.com port 22: Connection timed out` | 网络到 GitHub 不可达（国内常见） | 稍后重试；或改用 443：`Host github.com` 下加 `Port 443` 并配 `ssh.github.com` |
| `error: remote origin already exists` | 远端已添加过 | 忽略；要改地址用 `git remote set-url origin <url>` |
| `ENOENT ... package.json` | 跑命令的目录不对（常见于停在 `C:\WINDOWS\system32`） | `cd` 到项目目录再执行 |
| `403 Forbidden - PUT ... Two-factor authentication or granular access token ... required` | 发布没带动态码 | 命令加 `--otp=当前6位码` |
| `You cannot publish over the previously published versions` | 版本号没升 | `npm version patch` 后重发 |
| `npm view` 显示出 `0.0.0-stage` | npm 给新包自动生成的引导占位版本 + 本地缓存延迟 | 等一两分钟或 `--prefer-online`；以 `dist-tags.latest` 为准 |
| `404 Not Found - PUT ...` / `403 ... not authorized to publish` | 包名被占用或不属于你 | 换 `name` |
| 动态码一直提示错误 | 手机时间未同步 | 手机开启「自动设置时间」 |

---

## 六、可选的 Gitee 发行版

给不想用 npm 的人手工安装：

```powershell
npm pack    # 生成 dsh-desktop-account-switcher-<版本>.tgz
```

Gitee 仓库页 → 「发行版」→ 新建发行版 → 版本号 `v<版本>` → 上传那个 `.tgz` 作为附件 → 发布。

---

## 七、发布前自检清单

- [ ] 版本号已升（未升会被 npm 拒绝）
- [ ] `npm pack --dry-run` 打出的文件数正确（当前 9 个），没有把 `node_modules`、临时文件打进去
- [ ] 本机用 `link:` 安装后实际点过一遍：账号菜单、切号、重启后界面数据都对
- [ ] 没有新增任何对外网络请求（本插件的隐私承诺：只与本机同源路由通信）
- [ ] `README.md` / `README.zh.md` 与当前功能一致（npm 页面上的 README 来自已发布的 tarball，改动后需重新发布才更新）

---

## 八、收录进 DSH 插件市场

市场是**收录制**，没有「推送」接口：往 <https://github.com/awesome-dsh-plugin/awesome-dsh-plugin> 提 PR，在仓库根目录加一个 `owner__repo.yml`，CI 通过合并后市场才会显示。

### 硬门槛

- **`url` 必须是 `https://github.com/owner/repo`**：Gitee 仓库不符合格式，所以源码在 Gitee 的插件目前无法被收录
- 仓库的 `package.json` 必须声明 `dsh.bundle`（只有 `dsh.client` 会被拒；本项目已满足）
- 一个 PR 最多 3 条条目
- `description.en` / `description.zh` 必须存在、单行；含 `: `（冒号加空格）时要加引号
- 文件名必须由 `url` 推出：`owner__repo.yml`，monorepo 子包用 `owner__repo--packages-x.yml`

### 本项目的草稿

[`catalog/flyingfox1970__dsh-desktop-account-switcher.yml`](./catalog/flyingfox1970__dsh-desktop-account-switcher.yml) 已按格式写好。

发布面板上有个「推送到插件市场」按钮，做的就是把这条路走顺：

1. 从 `package.json` 的 `repository` 推出 GitHub 地址，重新生成 `owner__repo.yml`，并同步仓库里的草稿（地址或名称变了会自动改，文件名跟着 url 走）；
2. 条目内容写进剪贴板；
3. 浏览器打开 <https://github.com/awesome-dsh-plugin/awesome-dsh-plugin> 的「新建文件」页，文件名与内容都已预填，你确认后提交即可。

按钮不碰 GitHub 写权限，所以本机不需要保存任何令牌；要自动化到「一键开 PR」的话，得额外的 GitHub 令牌，目前没做。

手工流程同样可行：

1. 确认仓库地址与 `url` 一致（用户名/仓库名不同就改这两处，并同步改文件名）
2. Fork `awesome-dsh-plugin`，把该文件放到仓库根目录
3. 提 PR，等 CI 校验
4. 合并后市场下次拉目录即可搜到

### 一个容易漏的关联

列出条目后，想让 npm 下载量关联到卡片上，已发布包的 `package.json` **`repository` 必须指回被收录的那个仓库**。本项目已指向 GitHub（`git+https://github.com/flyingfox1970/dsh-desktop-account-switcher.git`），`homepage` 同址；改动这两个字段后要重新发版才生效（不影响安装，只影响下载量展示）。

### 不等收录也能装

```powershell
dsh plugin --profile desktop add dsh-desktop-account-switcher@1.6.0
```

`dsh plugin add` 不会安装 24 小时内发布的版本（pnpm 会落到更旧的版本），所以刚发布时要写死版本号。

### 自建目录源（绕过 GitHub 限制）

DSH 插件市场支持用户手动添加目录（最多 8 个），入口在市场的「添加目录」。本项目已备好目录文件 [`catalog/market.json`](./catalog/market.json)，公网地址：

```
https://gitee.com/flyingfox1970/dsh-desktop-account-switcher/raw/master/catalog/market.json
```

别人在市场里填这个地址后，就能看到本插件并一键安装。结构说明（对应 `dshmarket` 的简易格式，不带 `format` 字段）：

| 字段 | 要求 |
| --- | --- |
| `plugins[].name` | 必填，包名 |
| `plugins[].url` | 必填，`https?://` 开头的地址 |
| `plugins[].category` | 必填，字符串或数组，非空 |
| `plugins[].npm` | 可选，npm 包名（写了市场才能按下载量排序） |
| `plugins[].install` | 可选，安装用的 spec，默认取 `npm` 或 `name` |
| `plugins[].description` | 可选，字符串或 `{ zh, en }` |
| `plugins[].screenshots` | 可选，只接受 `https://` 开头的图片，最多 6 张 |
| 顶层 `categories` | 可选，`{ id: 名称 }`，给分类显示友好名 |

本项目已用 `dshmarket` 自身的加载器（`probeCatalog`）验证过：`status: ok`、`count: 1`、`skipped: 0`。改完这个文件记得推送到 `master`，`raw` 地址才会生效。
