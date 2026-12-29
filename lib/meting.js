/**
 * lib/meting.js — Meting 公共节点的搜索 / 歌词 / 歌单取用。
 *
 * v1 的做法：裸 fetch 打 4 个节点，谁通用谁。v2 没有裸 fetch，
 * 只能走 ctx.network.fetch —— 每个主机必须在 manifest 的 network.allowedHosts
 * 里逐个列出，没有运行时增补的口子。
 *
 * 节点返回格式不统一（实测 2026-09-10）：
 *   met.liiiu.cn        → 30 条，title/author/url/pic/lrc 齐全
 *   api.qijieya.cn      → 30 条，但 title 为空（字段名不同）
 *   另外两个            → 只回 1 条
 * 所以这里只做最小归一化 + 逐个节点降级，不猜各家的字段别名。
 *
 * 三种响应形态要分清，别拿同一种解析去套：
 *   search / playlist → JSON 数组
 *   lrc               → text/plain 的 LRC 原文（不是 JSON！）
 *   url               → 302 跳转，不读 body
 *
 * 播放不走这里：节点 type=url 会 302 到 CDN 直链（实测无防盗链），
 * 前端 <audio> 直接吃那个地址即可，不吃 CORS、不占响应体上限。
 */

const NODES = [
  "https://met.liiiu.cn/meting/api",
  "https://api.qijieya.cn/meting/",
  "https://metingapi.nanorocky.top/",
  "https://api.amarea.cn/meting/",
];

// kuwo / baidu 已删（公共节点实测搜索均 0 条，见知识库《音乐音源探活与层级》）。
const ALLOWED_SERVERS = ["netease", "tencent", "kugou"];

/** 跳板端点默认用的节点。实测最稳的一个；要换就改这里。 */
export const PREFERRED_NODE = NODES[0];

/**
 * 从 Meting 地址里抠出歌曲 id。
 * 地址形如 <node>?server=netease&type=url&id=1431292823
 * 注意有些节点不返回独立的 id 字段，只能从 url 里拿。
 */
export function extractTrackId(url) {
  const m = /[?&]id=([^&]+)/.exec(String(url || ""));
  return m ? decodeURIComponent(m[1]) : "";
}

/** 归一化：只认这几个键，缺了就空串。 */
function normalizeTrack(x) {
  /* 字段别名（实测 2026-10-11）：部分节点回的是 name/artist 而不是 title/author，
   * QQ / 酷狗在这类节点上就只有它可用 —— 不接别名归一化的话搜出来是空白行。 */
  return {
    id: String(x?.id ?? ""),
    title: String(x?.title ?? x?.name ?? ""),
    author: String(x?.author ?? x?.artist ?? ""),
    url: String(x?.url ?? ""),
    pic: String(x?.pic ?? ""),
    lrc: String(x?.lrc ?? ""),
    dur: Number(x?.dur) || 0,
  };
}

function hostOf(node) {
  try {
    return new URL(node).hostname;
  } catch {
    return node;
  }
}

function assertQuery({ keyword, id, server }) {
  if (keyword !== undefined && (!keyword || !String(keyword).trim())) {
    throw Object.assign(new Error("keyword required"), { code: 400 });
  }
  if (id !== undefined && (!id || !String(id).trim())) {
    throw Object.assign(new Error("id required"), { code: 400 });
  }
  if (!ALLOWED_SERVERS.includes(server)) {
    throw Object.assign(new Error("invalid server"), { code: 400 });
  }
}

/**
 * 试节点拿 JSON 数组。并行问所有节点，按数组长度取最长 —— 汇合节点对歌单有截断
 * （实测 met.liiiu.cn 封顶 200，qijieya / amarea 可回 910），只取第一个非空的会漏歌。
 * 等长取 NODES 顺序靠前的；失败原因全收集，全挂了才抛，报错能看出是哪几个节点的问题。
 */
async function fetchJsonList(ctx, path, timeoutMs = 8000) {
  const settled = await Promise.all(NODES.map(async (node) => {
    try {
      const res = await ctx.network.fetch(`${node}${path}`, { method: "GET", timeoutMs });
      if (!res.ok) return { error: `${hostOf(node)} → HTTP ${res.status}` };
      const raw = await res.json();
      if (Array.isArray(raw) && raw.length > 0) return { raw, host: hostOf(node) };
      return { error: `${hostOf(node)} → 空结果` };
    } catch (err) {
      return { error: `${hostOf(node)} → ${err?.message || err}` };
    }
  }));
  const errors = [];
  let best = null;
  for (const r of settled) {
    if (r.error) { errors.push(r.error); continue; }
    if (!best || r.raw.length > best.raw.length) best = r;
  }
  if (best) return { raw: best.raw, host: best.host };
  throw new Error(`所有 Meting 节点均不可用: ${errors.join("; ")}`);
}

/** 试节点读纯文本（歌词走这条）。 */
async function fetchText(ctx, path, timeoutMs = 8000, gate) {
  const errors = [];
  for (const node of NODES) {
    if (gate) await gate.schedule(); // 控制错误（冷却/取消）必须原样外传，不能并入节点错误
    try {
      const res = await ctx.network.fetch(`${node}${path}`, { method: "GET", timeoutMs });
      if (!res.ok) {
        if (res.status === 405 || res.status === 429) {
          const retryAfterMs = gate?.cool ? gate.cool(res.status, 'lyric') : 0;
          throw Object.assign(new Error('上游暂时拒绝请求'), { code: res.status, stage: 'lyric', cooldown: true, retryAfterMs });
        }
        errors.push(`${hostOf(node)} → HTTP ${res.status}`);
        continue;
      }
      const text = (await res.text()).trim();
      if (text) return { text, host: hostOf(node), url: `${node}${path}` };
      errors.push(`${hostOf(node)} → 空`);
    } catch (err) {
      if (err?.cooldown || err?.name === 'AbortError') throw err;
      errors.push(`${hostOf(node)} → ${err?.message || err}`);
    }
  }
  throw new Error(`所有 Meting 节点均无结果: ${errors.join("; ")}`);
}

export async function searchMusic(ctx, { keyword, server = "netease", limit = 30 }) {
  assertQuery({ keyword, server });

  const path = `?server=${encodeURIComponent(server)}&type=search&id=${encodeURIComponent(keyword)}`;
  const { raw, host } = await fetchJsonList(ctx, path);
  return { results: raw.map(normalizeTrack).slice(0, limit), host, total: raw.length };
}

/* ── 网易云官方搜索（支持分页） ────────────────────────────
 *
 * 为什么另起一条：公共 Meting 节点**不接受翻页参数**（实测给 page/limit/n 都回同一批 30 条），
 * 所以走节点的网易云搜索天然封顶 30。官方 cloudsearch 接口按 offset/limit 真分页，
 * 并且 music.163.com 早已在 manifest 白名单（取歌单真名时就在用），不触发扩权审批。
 *
 * 契约（硬约定）：**对外返回形状与走节点时完全一致** —— results[].{id,title,author,pic,lrc,url}
 * 加 total。字段翻译全部在 normalizeNeteaseSong 里做，路由层既有的 toGoUrl / metingStableId
 * 原样复用，一字不改。
 */
const NETEASE_SEARCH_API = "https://music.163.com/api/cloudsearch/pc";
const NETEASE_HEADERS = {
  "User-Agent": "Mozilla/5.0",
  Referer: "https://music.163.com",
};

/**
 * 官方曲目 → Meting 同形字段。
 *   官方：name / ar[].name / al.picUrl / dt   Meting：title / author / pic
 * 官方搜索**不回播放地址**，这里合成一条与 Meting 同形的 url（`?server=netease&type=url&id=…`），
 * 让路由层的 toGoUrl 抠 id 的逻辑（按 `?id=` 取）原样工作 —— 对外形状因此不变。
 */
function normalizeNeteaseSong(s) {
  const id = String(s?.id ?? "").trim();
  const artists = Array.isArray(s?.ar) ? s.ar : (Array.isArray(s?.artists) ? s.artists : []);
  const album = s?.al || s?.album || {};
  return {
    id,
    title: String(s?.name ?? ""),
    author: artists.map((a) => String(a?.name ?? "")).filter(Boolean).join(" / "),
    pic: String(album?.picUrl ?? ""),
    lrc: "",
    dur: Number(s?.dt ?? s?.duration) / 1000 || 0,
    url: id ? `${PREFERRED_NODE}?server=netease&type=url&id=${encodeURIComponent(id)}` : "",
  };
}

/**
 * 网易云官方搜索（分页）。offset/limit 直接透传官方；total = 接口真实 songCount（精确总数）。
 * 拿不到时抛错，由路由决定降级。
 */
export async function searchNeteaseOfficial(ctx, { keyword, offset = 0, limit = 30, cookie = "" }) {
  assertQuery({ keyword, server: "netease" });
  const off = Math.max(0, Number(offset) || 0);
  const lim = Math.min(Math.max(Number(limit) || 30, 1), 100);
  const apiUrl = `${NETEASE_SEARCH_API}?s=${encodeURIComponent(keyword)}&type=1&offset=${off}&limit=${lim}`;
  const res = await ctx.network.fetch(apiUrl, { method: "GET", timeoutMs: 8000, headers: { ...NETEASE_HEADERS, ...(cookie ? { Cookie: cookie } : {}) } });
  if (!res.ok) throw new Error(`netease search HTTP ${res.status}`);
  const data = await res.json().catch(() => null);
  const result = data?.result || {};
  const songs = Array.isArray(result.songs) ? result.songs : [];
  return {
    results: songs.map(normalizeNeteaseSong),
    host: "music.163.com",
    total: Number(result.songCount) || songs.length,
  };
}

export async function getLyric(ctx, { id, server = "netease", gate } = {}) {
  assertQuery({ id, server });

  // type=lrc 回的是 text/plain 的 LRC 原文，不是 JSON：
  //   [00:00.00] 作词 : 黑金雨\n[00:00.25] 作曲 : ...
  const path = `?server=${encodeURIComponent(server)}&type=lrc&id=${encodeURIComponent(id)}`;
  const { text, host, url } = await fetchText(ctx, path, 8000, gate);
  return { lyric: text, host, url };
}

/* ── 网易云官方歌单详情 ────────────────────────────
 *
 * 公共 Meting 节点对歌单长度不一致（见 fetchJsonList 注释），所以网易云歌单优先走
 * 官方 v6 详情接口 /api/v6/playlist/detail?id=…&n=1000：
 *  - 自己的歌单（如「我喜欢的音乐」）带 cookie 时一次回全量曲目（实测 910 首
 *    12881021 回 923 条、约 2.29 MB、约 0.9 s，在 manifest 的 5 MB 上限内）；
 *  - **别人的公开歌单**官方只给前 20 首（未登录 6~10 首），但 trackIds / trackCount
 *    是真实总数（实测 1060 首的公开歌单 tracks=20 / trackIds=1060 / trackCount=1060）——
 *    必须按 trackIds/trackCount 判截断，否则会把 20 首当完整歌单吞掉。
 *  - 截断时按 trackIds 顺序用 /api/v3/song/detail 分批补齐（实测 v3 回 ar/al/dt，
 *    与 normalizeNeteaseSong 对齐；单批 100 条 URL ~3KB、200ms 内，300 条会被拒）。
 *    补齐成功则不再算截断；补齐失败保留截断结果，交给路由降级 Meting。
 *  - 旧接口 /api/playlist/detail 对公开歌单连 trackCount 都报 20，无法识别截断。
 * 字段风格与 cloudsearch 不同：artists[].name / album.picUrl / duration(ms)，
 * 交给 normalizeNeteaseSong 统一翻译。非 200、code≠200、tracks 缺失一律抛错，
 * 由路由降级到 Meting。
 */
const NETEASE_PLAYLIST_API = "https://music.163.com/api/v6/playlist/detail";
const NETEASE_SONG_DETAIL_API = "https://music.163.com/api/v3/song/detail";
const BACKFILL_BATCH = 100;
const BACKFILL_CONCURRENCY = 4;

/** 取一批歌曲详情（v3：songs[].{id,name,ar,al,dt}）。失败抛错，由补齐逻辑整体放弃。 */
async function fetchNeteaseSongBatch(ctx, ids, cookie, timeoutMs) {
  const q = encodeURIComponent(JSON.stringify(ids.map((id) => ({ id: Number(id) || id }))));
  const res = await ctx.network.fetch(`${NETEASE_SONG_DETAIL_API}?c=${q}`, {
    method: "GET",
    timeoutMs,
    headers: { ...NETEASE_HEADERS, ...(cookie ? { Cookie: cookie } : {}) },
  });
  if (!res.ok) throw new Error(`netease song detail HTTP ${res.status}`);
  const data = await res.json().catch(() => null);
  if (Number(data?.code) !== 200) throw new Error(`netease song detail code ${data?.code ?? "?"}`);
  const songs = Array.isArray(data?.songs) ? data.songs : [];
  if (!songs.length) throw new Error("netease song detail empty");
  return songs;
}

/** 按 trackIds 顺序批量补齐曲目；任何一批失败或总超时都返回 null（不改原截断结果）。 */
async function backfillNeteaseTracks(ctx, { trackIds, cookie, timeoutMs }) {
  const ids = [];
  const seen = new Set();
  for (const item of trackIds) {
    const id = String(item?.id ?? item ?? "").trim();
    if (!/^\d+$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  if (!ids.length) return null;
  const deadline = Date.now() + Math.max(1000, Number(timeoutMs) || 10000);
  const byId = new Map();
  const groupSize = BACKFILL_BATCH * BACKFILL_CONCURRENCY;
  for (let i = 0; i < ids.length; i += groupSize) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return null;
    const batches = [];
    for (let j = 0; j < BACKFILL_CONCURRENCY; j++) {
      const start = i + j * BACKFILL_BATCH;
      if (start >= ids.length) break;
      batches.push(ids.slice(start, start + BACKFILL_BATCH));
    }
    try {
      const results = await Promise.all(
        batches.map((batch) => fetchNeteaseSongBatch(ctx, batch, cookie, Math.max(1000, remaining))),
      );
      for (const songs of results) {
        for (const s of songs) {
          const t = normalizeNeteaseSong(s);
          if (t.id) byId.set(t.id, t);
        }
      }
    } catch {
      return null;
    }
  }
  const ordered = ids.map((id) => byId.get(id)).filter(Boolean);
  return ordered.length ? ordered : null;
}

export async function fetchNeteasePlaylist(ctx, { id, cookie = "", timeoutMs = 10000 }) {
  if (!/^\d+$/.test(String(id || ""))) throw new Error("netease playlist id must be numeric");
  assertQuery({ id, server: "netease" });
  const apiUrl = `${NETEASE_PLAYLIST_API}?id=${encodeURIComponent(id)}&n=1000`;
  const res = await ctx.network.fetch(apiUrl, {
    method: "GET",
    timeoutMs,
    headers: { ...NETEASE_HEADERS, ...(cookie ? { Cookie: cookie } : {}) },
  });
  if (!res.ok) throw new Error(`netease playlist HTTP ${res.status}`);
  const data = await res.json().catch(() => null);
  if (Number(data?.code) !== 200) throw new Error(`netease playlist code ${data?.code ?? "?"}`);
  // 实测 v6 把歌单放在 playlist 下（旧 api 接口在 result 下），两个都接。
  const pl = data?.playlist || data?.result;
  if (!pl || typeof pl !== "object" || !Array.isArray(pl.tracks)) throw new Error("netease playlist missing tracks");
  let tracks = pl.tracks.map(normalizeNeteaseSong);
  const rawTrackIds = Array.isArray(pl.trackIds) ? pl.trackIds : [];
  const name = String(pl.name || "").trim();
  const meta = {
    name,
    creator: String(pl.creator?.nickname || "").trim(),
    cover: String(pl.coverImgUrl || "").trim(),
    trackCount: Number(pl.trackCount) || 0,
  };
  // trackCount 比实际曲目数少一点点（下架/隐私歌）属正常，差 5% 以上才算截断。
  // trackIds 是歌单真实顺序清单，tracks 明显短于它同样算截断（本人 >1000 首被 n=1000 截断）。
  const truncatedByIds = rawTrackIds.length > tracks.length && tracks.length * 20 < rawTrackIds.length * 19;
  let truncated = (meta.trackCount > 0 && tracks.length * 20 < meta.trackCount * 19) || truncatedByIds;
  if (truncated && rawTrackIds.length > tracks.length) {
    const filled = await backfillNeteaseTracks(ctx, { trackIds: rawTrackIds, cookie, timeoutMs });
    if (filled && filled.length > tracks.length) {
      const filledIds = new Set(filled.map((t) => t.id));
      const extras = tracks.filter((t) => t.id && !filledIds.has(t.id));
      tracks = [...filled, ...extras];
      truncated = meta.trackCount > 0 && tracks.length * 20 < meta.trackCount * 19;
    }
  }
  return { tracks, host: "music.163.com", meta: name ? meta : null, truncated };
}

export async function fetchMetingList(ctx, { id, server = "netease", timeoutMs = 10000 }) {
  assertQuery({ id, server });

  const path = `?server=${encodeURIComponent(server)}&type=playlist&id=${encodeURIComponent(id)}`;
  const { raw, host } = await fetchJsonList(ctx, path, timeoutMs);
  return { tracks: raw.map(normalizeTrack), host };
}

/** 单曲详情：type=song 返回单个对象（不是数组），形状与 search 单项一致。 */
export async function fetchMetingSong(ctx, { id, server = "netease", timeoutMs = 8000 }) {
  assertQuery({ id, server });

  const path = `?server=${encodeURIComponent(server)}&type=song&id=${encodeURIComponent(id)}`;
  const errors = [];
  for (const node of NODES) {
    try {
      const res = await ctx.network.fetch(`${node}${path}`, { method: "GET", timeoutMs });
      if (!res.ok) {
        errors.push(`${hostOf(node)} → HTTP ${res.status}`);
        continue;
      }
      const raw = await res.json();
      // 有的节点回对象、有的回单元素数组——两种都接
      const obj = Array.isArray(raw) ? raw[0] : raw;
      if (obj && (obj.title || obj.url)) return { track: normalizeTrack(obj), host: hostOf(node) };
      errors.push(`${hostOf(node)} → 空结果`);
    } catch (err) {
      errors.push(`${hostOf(node)} → ${err?.message || err}`);
    }
  }
  throw new Error(`所有 Meting 节点均不可用: ${errors.join("; ")}`);
}
