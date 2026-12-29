# 1.3.1 发版记录（超长网易云歌单导入 + 队列封面懒加载）

2026-12-29。本地提交 → tag → GitHub Release → 市场更新 PR #254 登记更新。

## 一、本地提交（tag `v1.3.1-simple` → `5e07aae`）

| commit | 内容 |
|---|---|
| `6ad2d5e` / `5394519` | docs：订正旧交接里的资料路径与横条过期状态（工作树既有文档修订，随本轮收口） |
| `9541cf9` | feat(playlist)：超长网易云歌单导入（官方 v6 + `trackIds` 批量补齐 + Meting 取最长）、`playlist.json` 原子写、队列封面 IntersectionObserver 懒加载、`tools/pack-release.mjs` 排除 `.hana/` 并修正产物日志；构建号 1003131828 |
| `5e07aae` | chore(release): 1.3.0 → 1.3.1 |

构建号 **1003131828**（`ui/_build.json` + 两个 html 三处一致，孪生文件只差 `data-shell`）。

本轮改动由两个子代理并行实现，主代理复核并验证：后端 142/142、重排专项 42/42、真实网络与 910 首夹具实测通过；用户在本机安装版（同源码，reload 后）实际使用确认验收通过。

## 二、发布物

- tag `v1.3.1-simple` → commit `5e07aae`
- Release：https://github.com/wqh0201-stack/hanako-simple-player/releases/tag/v1.3.1-simple
  （非草稿、非预发布）
- 附件：`app-hanako-simple-player-1.3.1.zip`（777,314 字节，35 个运行时文件）+ `.entry.json`
- 官方静态校验：errors=0 warnings=1（`DYNAMIC_DEPENDENCIES_NOT_PROVEN`，属预期）
- **SHA-256**：`2610213ab31a39632970a5dc9afc9133c449c91a3f5bf45345a1300b13a240b5`
  —— 本地重算 / entry.json 的 `archive.sha256` / 从 Release 下载回来重算，**三方一致**

## 三、市场 PR

- 仓库 `liliMozi/hana-marketplace`，PR **#254**
  （https://github.com/liliMozi/hana-marketplace/pull/254）
- 分支：`wqh0201-stack:update-simple-player-1.3.1`，基于 upstream main `51aafc8`
- 改动：只动 `approvals.json` 中本 App 一条的 `tag` + `sha256`；条目总数 145 不变，
  `registry.json`、`readme` 快照未动
  - `tag`: `v1.3.0-simple` → `v1.3.1-simple`
  - `sha256`: → `2610213ab31a39632970a5dc9afc9133c449c91a3f5bf45345a1300b13a240b5`
  - commit：`12596d9 chore: 小花音乐播放器（hanako-simple-player）登记更新到 v1.3.1`
- PR 状态：OPEN / MERGEABLE / UNSTABLE（UNSTABLE = 还没有 check 报告）。

## 四、验证

- `node tools/verify-backend.mjs`：**142/142**
- `node tools/verify-reorder.mjs`：**42/42**
- 真实网络：本人歌单 12881021 → 923 首；公开 12706467656 → 1060 首；公开 17029905 → 1007 首；无 cookie 本人歌单 → 910 首（Meting）
- 910 首 headless 夹具：初始内联封面 7/910、滚到中部 18、底部 25；行高一致；居中定位误差约 0.5px
- `tools/verify-ui.mjs --interaction-only`：26/27（唯一失败为 Chrome `Permissions policy violation: unload` 环境噪音）；未跑全量 UI 套件
- 市场校验：GitHub `validate-pr` **SUCCESS**（48s，候选登记/审批条目与 Release 资产可信校验）；本地 `scripts/extension-market-sync.mjs --check` 因 Node 下载 Release 附件超时挂起未跑完，已人工回算 zip 的 sha256、核对 `entry.json` 的 `archive.sha256` / `version` / `kind/id/publisher` 与登记一致；PR 正文如实标注。
- PR 状态：MERGEABLE / CLEAN，`validate-pr: SUCCESS`，`generate` / `publish` 在 PR 上 SKIPPED 属正常。
- Release 附件下载回算 sha256 三方一致

## 五、如实记的未完成项

- 未跑全量 `verify-ui.mjs`；`--queue-management-only` 因基线 HTML 无 `#getCoverBtn` 失败，与本次无关。
- 1.3.1 Release 附件完成静态校验与三方 hash 核对，未再从市场安装流程重装一次；真机验收基于本地安装版（build 1003131828）。
