# 超长歌单导入修复 · 交接（build 1003131828）

日期：2026-12-29 ｜ 状态：已同步安装目录并 reload（本机）｜ 未发版、未提交

## 问题

网易云超长歌单（910 首及以上，如罐头的「喜欢的音乐」12881021）导入时被公共 Meting
节点截断（`met.liiiu.cn` 封顶 200 首，其他节点回 910）。目标：网易云优先走官方接口拿
全量曲目；非网易云 / 官方失败时降级 Meting 并取最长结果；对外形状保持
`{ ok, tracks, host, meta? }`。

## 关键发现（踩坑）

1. **旧接口 `https://music.163.com/api/playlist/detail` 不可靠**：对非本人公开歌单
   只回前 20 首，且 `trackCount` 也谎报 20（实测公开歌单 12706467656 真实 1060 首，
   旧接口回 `tracks=20 / trackCount=20`）。若按它判断，20 首会被当成完整歌单直接返回。
2. **v6 接口 `https://music.163.com/api/v6/playlist/detail?id=…&n=1000`**：
   - 本人「喜欢的音乐」带 cookie 实测回 923 条（`trackCount=910`，比旧接口的 910 条
     多 13 条 `trackIds` 里的歌），响应约 2.34 MB、约 0.8–1.1 s；
   - 公开歌单带 cookie 也只回 `tracks=20`，但 `trackCount` / `trackIds` 是真实总数
     （1060）；未登录时 `tracks` 更少（本人 6 条 / 公开 6~10 条）；
   - 因此截断判定必须用 **v6 的真实 `trackCount` / `trackIds`**，不能信 `tracks.length`。
3. **官方补齐全长**：v6 只给前 20 首时，用 `trackIds`（真实顺序清单）分批调
   `https://music.163.com/api/v3/song/detail?c=<encodeURIComponent(JSON.stringify([{id},…]))>`。
   实测单批 300 条 URL 约 8.9 KB 被拒 code 400，单批 100 条（URL 约 3 KB）正常；
   响应 `songs[].{id,name,ar,al,dt}` 与 `normalizeNeteaseSong` 对齐。
4. **`playlist.json` 写盘**：原 `writeFileSync` 直接覆盖，超长歌单后文件变大，写一半
   崩溃会损坏整份歌单；改为同目录临时文件 + `renameSync` 原子替换。**不加 `.bak`**：
   `tools/verify-backend.mjs` 的 `create-list-backup-before-write` 断言
   `playlist.json.bak-*` 恰为 1 个（由 `lib/library.js` create-list 路径产生）。
5. **超长队列 UI**：`renderQueue` 一次拼 900+ 行 `innerHTML`，`applyCovers` 再给每行
   `.q-cover` 赋 `backgroundImage`，会让浏览器立刻请求/解码近千张封面。改为
   IntersectionObserver 懒加载（`root` 为 `queueList` 滚动容器，`rootMargin: 200px 0px`）。
   **试过并否决 `content-visibility:auto`**：实测 `scrollHeight` 从 55520 变 56403、
   行高 61/62 混杂，`centerCurrentInQueue` 定位误差从 0.5px 增至 23.5px，会污染拖拽
   排序的全量几何测量与滚动定位。

## 改动文件

- `lib/meting.js`
  - `fetchJsonList`：并行问所有 NODES，收集成功结果按数组长度取最长（等长取靠前节点）；
    失败原因仍全收集、全挂才抛。
  - 新增 `NETEASE_PLAYLIST_API`（v6）、`NETEASE_SONG_DETAIL_API`（v3）、
    `fetchNeteaseSongBatch`、`backfillNeteaseTracks`（单批 100、并发 4、总预算复用
    `timeoutMs`，任一批失败/空结果整体返回 null，按 `trackIds` 去重后顺序重排）。
  - `fetchNeteasePlaylist`：走 v6 `n=1000`，兼容 `playlist`/`result`；截断判定 =
    `trackCount` 5% 阈值 或 `trackIds` 明显长于 `tracks`；截断且 `trackIds` 更长时补齐，
    成功后按 `trackCount` 重判 `truncated`；补齐失败保留旧截断结果交路由降级 Meting。
- `lib/register-routes.js`
  - `/widget/api/music/playlist`：netease 且纯数字 id 先官方；官方未截断直接用；
    失败或截断时与 Meting 并行结果取更长者，`meta` 优先用官方；两边都挂才报错；
    仍返回 `truncated: true` 仅当最终结果仍明显短于真实 `trackCount`。
  - `savePlaylistToDisk`：临时文件 `${playlistPath}.tmp-${pid}-${Date.now()}-${rand}`
    → `renameSync`；失败清理临时文件并返回 false。
- `ui/app.js`
  - 新增 `queueCoverObserver` / `queueCoverVisible` / `applyRowCover` /
    `resetQueueCoverObserver` / `ensureQueueCoverObserver`；
    `applyCovers()` 有 IntersectionObserver 时只更新可见行并 observe 新行（无则保持原全量兜底）；
    `renderQueue()` 在 `innerHTML` 前 reset 断开旧观察器。
- `ui/_build.json`、`ui/index.html`、`ui/standalone.html`：`bump-build` 仅同步构建号
  1003131827 → 1003131828；孪生 HTML 去掉 `data-shell` 后一致。
- `tools/verify-backend.mjs`：mock 增 `/api/v3/song/detail`（带失败开关）与可调
  `metingListTracks`；新增官方全量、截断补齐顺序、补齐失败降级、取较长 Meting、
  原子写内容/无临时文件残留等断言；总计 142 条。

## 验证结果

- `node tools/verify-backend.mjs`：**142 / 142** 通过。
- `node tools/verify-reorder.mjs`：**42 / 42** 通过（主仓库）。
- `node /tmp/verify-public-full.mjs`（真实 cookie + 真实网络，临时 dataDir）：
  | 场景 | tracks | host | 首曲 | song/detail 次数 |
  |---|---|---|---|---|
  | 带 cookie 本人 12881021 | 923 | music.163.com | 翼をください… / 林原めぐみ | 0 |
  | 带 cookie 公开 12706467656 | 1060 | music.163.com | 爱我还是他 / 陶喆 | 11 |
  | 带 cookie 公开 17029905 | 1007 | music.163.com | 陌上桑——温雨川老师作品 | 11 |
  | 无 cookie 本人 12881021 | 910 | music.163.com | 同首曲 | 10 |
  公开两条不再请求 Meting；本人带 cookie 不多发 `song/detail`。
- `node /tmp/hap-queue910.mjs`（headless Chrome，465×930，910 首临时夹具）：
  初始 `inlineCovers=7/910`、封面请求 9 次；滚到中部 `inlineCovers=18`、底部 25，
  末行封面已加载；行高一致 61px；居中定位误差约 0.5px；键盘排序与拖拽吸附正常；
  切 5 首短歌单再切回 = 5/5 加载、切回后 `inlineCovers=10`；唯一控制台输出为
  Chrome `Permissions policy violation: unload` 环境噪音。
- `node tools/verify-ui.mjs --interaction-only`：26/27（唯一失败同上环境噪音）；
  `--queue-management-only` 因 worktree 基线 `#getCoverBtn` 不存在失败（`git show HEAD`
  为 0，与本次无关）。
- 安装目录：`/Users/can/.hanako-cn/apps/hanako-simple-player/{lib,ui}` 已同步并
  `extension_manager reload app:hanako-simple-player` 成功。

## 未验 / 风险 / 后续

- 未在真实宿主卡片里用 923/1060 首歌单做一次导入后的真机手感验收（仅 headless 910
  首夹具 + reload 成功）；用户实际导入后以反馈为准。
- 本人 >1000 首歌单未用真实数据验证（v6 的 `trackIds` 是否完整返回取决于网易云、
  `n=1000` 截断后依赖 `trackIds` 长度补齐）。
- `backfillNeteaseTracks` 任一批失败即整体放弃并回退 Meting 降级路径；高抖动网络下
  公开长歌单仍可能落到 910 或节点上限，且多花几秒。
- 全量 `verify-ui.mjs` 未跑（不是发版前）；`truncated: true` 仍只在最终结果确实
  明显短于真实 `trackCount` 时出现。
- 未 commit、未发版、未写 CHANGELOG 版本条目（见下）。
