# dsh-desktop-account-switcher · DSH 多账号切换

给 DeepSeek Harness 桌面端加上「多账号」：把当前登录保存成账号快照，之后一键切换，不用反复走浏览器授权。

- 账号快照保存在本机 `~/.dsh/account-switcher/accounts.json`，AES-256-GCM 加密，密钥放在 DSH 自己的凭据存储里，不写第二份明文
- 切换靠改写 `deepseek-account-platform/default` 这条 grant 记录完成，账号服务监听 `credentials/record-updated`，**登录态立即切换**
- **每个账号有自己的界面**：工作区、会话列表与对话内容（`storages/workspace.json`、`storages/session_projcache/`、`sessions/`）按账号分开存放，切号时整份换过去。DSH 把这些记录常驻内存且没有热重载，所以切号会关闭应用、再带着目标账号的数据重新打开
- 侧边栏账号菜单：点左下角头像弹出的官方账号菜单里直接多一段「账号」列表，账号带头像与显示名，当前账号打勾
- 头像和显示名是保存时从官方账号页已经加载好的资料里抄下来的（当前账号还会随时取用最新头像），插件不会为此发任何请求
- v1.3 之前存下的「账号 N」旧快照，会在该账号处于登录态、你再次打开账号菜单时自动补上显示名与头像（不覆盖你手动改过的名字）
- 客户端只拿得到名称 / 头像地址 / 是否当前，**拿不到 token**
- 中英双语，跟随 DSH 语言设置

## 安装

### 从插件市场

在 DSH 的插件市场里搜索 `account switcher` 或 `多账号`，安装后重启会话即可。

### 本地开发安装（link）

```jsonc
// ~/.dsh/profiles/desktop/package.json
{
  "dependencies": {
    "dsh-desktop-account-switcher": "link:D:/path/to/dsh-desktop-account-switcher"
  },
  "dsh": {
    "profile": {
      "bundles": [
        // …原有 bundle 保持不变
        "dsh-desktop-account-switcher"
      ]
    }
  }
}
```

然后在 profile 目录执行 `pnpm install`，重启 DSH。插件会在 `settings.section` 注册「账号切换」页，并在侧边栏底部（`sidebar.footer.action`）加一个账号入口。

## 使用

### 账号菜单（推荐）

点侧边栏左下角的账号头像，官方菜单顶部多出一段「账号」：

| 行 | 作用 |
| --- | --- |
| 账号列表 | 头像 + 显示名，当前账号带 ✓，点其它账号即切换：应用会重启并载入该账号的工作区与会话 |
| 保存当前登录 | 当前登录还没存成账号时出现，名字默认取账号显示名；**新登录一般会自动保存**（打开菜单或设置页时），这行只是兜底 |
| 更多账号… | 在当前菜单里展开管理视图：重命名 / 删除，`‹` 返回 |
| 设置 / 意见反馈 / 退出登录 | 官方原有三项，保持不动 |

要重命名、删除，走 设置 → **账号切换**（官方菜单里的「设置」就能进）。

当前登录账号在菜单里的显示名**跟随官方资料昵称**（与侧边栏底部登录区一致，以官方为准）；其余账号显示保存时的名字。手动改过的名字会在该账号处于登录态时被官方昵称刷新覆盖。

### 设置页

1. 在 DSH 里正常登录一个账号（官方账号页 / 侧边栏登录）
2. 打开 设置 → **账号切换**，填个名字，点「保存为账号」
3. 要加第二个账号：点「退出登录」→ 用另一个账号登录 → 回到本页再保存一次
4. 之后点任意账号的「切换」，应用重启后就是该账号自己的界面

这个版本第一次运行时，会把当时磁盘上已有的会话认给「当前登录的账号」，所以历史不会丢；其它账号从空白工作区开始。

## 数据与隐私

| 内容 | 位置 |
| --- | --- |
| 账号快照（含 token） | `~/.dsh/account-switcher/accounts.json`（AES-256-GCM 密文） |
| 显示名 / 头像地址 | 同上一并加密；头像只存地址（官方 CDN 链接），不存图片本身 |
| 快照加密密钥 | DSH 凭据记录 `dsh-account-switcher/vault-key`（沿用改名前的记录名，历史密钥不受影响）；无凭据服务时退回同目录 `vault.key`（0600） |
| 各账号的界面数据 | `~/.dsh/account-switcher/interface/<账号id>/`：另一个账号在用时，该账号自己的 `workspace.json`、`session_projcache/`、`sessions/` |
| 当前界面数据属于谁 | `~/.dsh/account-switcher/interface.json`（只记账号 id） |
| 当前登录态 | 官方记录 `deepseek-account-platform/default`，作者是 `@deepseek-ai/dsh-deepseek-account` |

界面数据是明文，格式与 DSH 自己存的完全一致——插件只决定「把哪一份挂到 `~/.dsh` 下」。设置、已装插件、模型配置、附件与定时任务仍然所有账号共用。

插件不含任何对外网络请求：所有路由都是同源 `/__dsh-desktop-account-switcher/*`，只被本机渲染进程调用。

删掉 `~/.dsh/account-switcher/` 目录即可彻底清除快照（建议先在页面里退出登录）。

## 配置

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `dataDir` | `~/.dsh/account-switcher` | 快照目录，可在 `cordis.patch.yml` 的 `config` 里覆盖 |

```yaml
- insert:
    - id: dsh-desktop-account-switcher
      name: 'dsh-desktop-account-switcher'
      config:
        dataDir: 'D:/dsh-accounts'
```

## 已知限制

- **账号菜单是运行时注入的**：官方 `settings.launcher` 是单占位槽位、菜单项写死在官方包内，插件没有受支持的扩展点，所以「账号」段是打开菜单时挂进官方弹层的。官方改版若改了触发器/弹层标记，注入会自动放弃，侧边栏底部会退回一条独立的「切换账号」行，功能不断。
- **切号会重启应用**（几秒）：DSH 把工作区与会话列表常驻在内存里，也没有热重载，界面数据只能在进程退出后交换。插件会派生一个独立小进程：等应用退出（若一分钟内没退出，就按同名的应用进程强制结束）→ 交换三份数据 → 重新打开 DSH。强制结束可能丢掉未保存的输入；切号前请先停掉手头操作，期间不要再开第二个 DSH 窗口。
- **同一时刻只有一个账号在登录态**：切换会替换凭据，不是多开会话。
- 正在跑的 Agent 任务会被重启打断；有长任务时建议等它结束再切。
- 服务端主动使 token 失效时（例如在别处改密码），该快照切过去会回到未登录，重新登录后点「保存为账号」覆盖即可。
- 设备标识记录 `deepseek-account-platform/device` 是全局共享的，故意不随账号切换。
- 删除账号会连同它独立的界面数据一起删掉，该账号的会话不会保留。
- 删除的如果是**当前登录的那个账号**，它的界面数据此刻正挂在 `~/.dsh` 下（live），删快照不会动它；下次切号时会连同 live 一起归档进无人认领的 `who-…/` 目录——不会丢，但也不再属于任何账号。
- 界面存档按「签发方 + 官方资料昵称」认人：同一签发方下昵称相同的两个账号会被当成同一个人、共用一份界面存档。想区分它们，换用不同网站的账号，或在其中一个里改官方昵称。
- 非标准安装路径：环境变量 `DSH_APP_EXE` 可直接指定应用主程序（`.exe`），切号后由它重新拉起。
- 快照损坏自愈：页面提示 `snapshot-unreadable`（快照解不开，密钥不匹配或文件损坏）时，先备份 `~/.dsh/account-switcher/accounts.json`，删除该文件后重启 DSH 即可重新开始；已存的界面数据不受影响。
- **目前只在 Windows 桌面端验证过**：结束应用（结束 Electron 主进程）与重新拉起都按 Windows 行为实现，`taskkill` 兜底也是 Windows 专用；macOS / Linux 上同一套路径大概率可用但未实测。

## 升级说明（1.6.4+）

- 身份认领改为只认**官方资料昵称**：此前在保存对话框里手输名字的账号，升级后重新点一次「保存为账号」即可对齐（覆盖同一份快照，token 与界面数据不变）。
- 若升级前有两个账号因手输名字被认成同一个人（共用了一份界面存档），旧存档仍在 `~/.dsh/account-switcher/interface/who-…/` 下；对齐保存后可手动把目录改名迁移到新身份对应的 `who-…`。

## 实现结构

```
package.json          # dsh.bundle.patch / dsh.client 契约
cordis.patch.yml      # bundle patch，id 与 lib/index.js 的 name 一致
lib/index.js          # Host：凭据快照、加解密、7 条同源路由、发起界面切换与重启
lib/interface.js      # 界面数据的三份条目在 live 与 accounts/<id>/ 之间搬运
lib/swap-worker.mjs   # 独立进程：等应用退出 → 交换 → 重新拉起 DSH
lib/client.js         # Client：settings.section 页面 + sidebar.footer.action 账号菜单（React，无构建）
scripts/release.mjs   # 一键发版：升版 → 提交 → 推送 → npm publish → 校验
```

Host 路由（全部 POST + JSON）：

| 路由 | 作用 |
| --- | --- |
| `/__dsh-desktop-account-switcher/state` | 读取登录态、账号列表、当前界面数据属于哪个账号 |
| `.../save` | 把当前 grant 存成快照（同名 token 覆盖） |
| `.../switch` | 把快照写回 grant 记录；界面数据不是该账号时触发重启换数据 |
| `.../rename` / `.../remove` | 重命名 / 删除快照（删除同时清掉该账号的界面数据） |
| `.../enrich` | 补齐旧快照的显示名与头像 |
| `.../signOut` | 删除当前 grant（退出登录） |

排查用的过程日志写在 `~/.dsh/account-switcher/interface.log`（只在切号与缺少依赖时追加）。

## 发布与安装

已在 npm 发布：[`dsh-desktop-account-switcher`](https://www.npmjs.com/package/dsh-desktop-account-switcher)；源码托管在 [GitHub](https://github.com/flyingfox1970/dsh-desktop-account-switcher)，并在 [Gitee](https://gitee.com/flyingfox1970/dsh-desktop-account-switcher) 同步镜像（原 `dsh-account-switcher` 已被他人占用，故加 `desktop` 前缀）。

```bash
npm install dsh-desktop-account-switcher
```

发布新版本（升版 → 提交 → 推 Gitee → 发 npm → 校验，一条命令）：

```bash
npm run release            # 默认升 patch；可加 minor / major
npm run release -- --dry-run   # 只看计划，不动任何东西
```

不想用脚本时，等价的三条原始命令：

```bash
npm version patch                                     # 同一版本号不能重复发布
git push
npm publish --registry=https://registry.npmjs.org --otp=动态码   # 镜像源只能读；账号强制 2FA
```

完整流程（Gitee 2FA 与私人令牌、npm 2FA、报错对照表、发布前自检清单）见 [PUBLISHING.zh.md](./PUBLISHING.zh.md)。

## License

MIT
