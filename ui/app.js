/* ============================================================
   Hana 极简播放器 · 生产 UI
   纯原生 JS：真 <audio> 驱动、后端路由拉真数据、记忆走 hana.storage.global
   主题只消费宿主 hana.theme（不定义同名变量）
   ============================================================ */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var SHOT = params.get('shot') === '1';
  if (SHOT) document.body.classList.add('is-shot');

  /* ---------- 当前主题的深浅（权威源）----------
   * 宿主在 iframe URL 里给了 hana-theme-appearance（'light' | 'dark'）=「当前主题
   * 属于深还是浅」。这才是 App 该看的答案；prefers-color-scheme 是操作系统的口音，
   * 与 Hana 主题无关。先落到 <html data-appearance>，让主题样式表还没拉回来的
   * 那一瞬（沉浸色/纱极性）也读得到。
   * 【别拿系统深浅去挑宿主给的两套调色板 —— 那就是当初两个 bug 的根因。】 */
  var HOST_APPEARANCE = params.get('hana-theme-appearance') || '';
  if (HOST_APPEARANCE === 'dark' || HOST_APPEARANCE === 'light') {
    document.documentElement.setAttribute('data-appearance', HOST_APPEARANCE);
  }

  /* ---------- 卡片鉴权 ----------
   * App 卡片的 iframe URL 带 `appSurfaceSession`。后端路由（/api/apps/<id>/routes/...）
   * 靠它鉴权 —— 宿主**不**给页面注入 cookie、也不替页面加头，必须自己带上。
   * fetch 走 header（`X-Hana-App-Surface-Session`，与旧 UI 同路）；
   * <audio>/封面这类改不了头的，走 query（宿主两种都认）。
   * 票只在发请求时贴，存进 playlist.json 的永远是干净 URL。 */
  var SURFACE_SESSION = params.get('appSurfaceSession') || '';
  var SESSION_HEADER = 'X-Hana-App-Surface-Session';
  function sameOrigin(url) {
    try { return new URL(url, location.href).origin === location.origin; }
    catch (e) { return url.charAt(0) === '/'; }
  }
  function withSession(url) {
    if (!SURFACE_SESSION || !url) return url;
    if (url.indexOf('appSurfaceSession=') >= 0) return url;
    if (!sameOrigin(url)) return url;
    return url + (url.indexOf('?') > -1 ? '&' : '?') + 'appSurfaceSession=' + encodeURIComponent(SURFACE_SESSION);
  }
  function apiFetch(url, init) {
    init = init || {};
    if (SURFACE_SESSION) {
      var h = new Headers(init.headers || {});
      if (!h.has(SESSION_HEADER)) h.set(SESSION_HEADER, SURFACE_SESSION);
      init.headers = h;
    }
    return fetch(url, init);
  }

  /* ---------- 后端 ----------
   * 页面由宿主从 /api/apps/<id>/ui/ 下发，路由挂在 /api/apps/<id>/routes/ 下：
   * 同源相对路径，plain fetch 即可（与旧 UI 一致，不需要 surface session）。 */
  var APP_ID = (function () {
    var m = /^\/api\/apps\/([^/]+)\/ui(?:\/|$)/.exec(location.pathname || '');
    return m ? m[1] : 'hanako-simple-player';
  })();
  var API = '/api/apps/' + APP_ID + '/routes';

  /* 旧包名迁移（改名留下的债）。
   * 本 App 从 `hanako-audio-player` 改名成 `hanako-simple-player` 之后，磁盘上
   * playlist.json 里存的是当初写死的**旧包名前缀**绝对路径
   * （/api/apps/<旧id>/routes/…）。旧 app 已停用、路由不再注册，这些地址一律 404 ——
   * 表现是「一点播放就 404，元素加载失败，却被提示成自动播放被拦」。
   * 读时归一：把「任意 appId 的 /routes/ 前缀」改成当前 appId；只有真正指向某个
   * app 路由前缀的才动，其余（本地媒体相对路径 / 外链）原样保留。
   * ⚠️ 判据写成「appId ≠ 当前就归一」，别写死单个旧包名 —— 将来再改名照样能治。 */
  var APP_ROUTE_RE = /^\/api\/apps\/([^/]+)\/routes(\/.*)?$/;
  var appUrlRewrote = false;   // 归一是否真的改过东西（boot 时据此触发一次全量回写自愈）
  function normalizeAppUrl(url) {
    var s = String(url || '');
    var qi = s.indexOf('?');
    var pathPart = qi >= 0 ? s.slice(0, qi) : s;
    var query = qi >= 0 ? s.slice(qi) : '';
    var m = APP_ROUTE_RE.exec(pathPart);
    if (!m || m[1] === APP_ID) return s;
    appUrlRewrote = true;
    return '/api/apps/' + APP_ID + '/routes' + (m[2] || '') + query;
  }

  var ENDPOINT = {
    playlist: API + '/widget/api/playlist',
    lists: API + '/api/lists',
    track: API + '/api/track',
    nowPlaying: API + '/api/now-playing',
    lrcLoad: API + '/widget/api/lrc/load',
    lrcSave: API + '/widget/api/lrc/save',
    musicLrc: API + '/widget/api/music/lrc',
    lrcProxy: API + '/widget/api/music/lrc-proxy',
    ttml: API + '/widget/api/music/ttml',
    song: API + '/widget/api/music/song',
    musicPlaylist: API + '/widget/api/music/playlist',
    diagnoseNetease: API + '/widget/api/music/diagnose',
    search: API + '/widget/api/music/search',
    hot: API + '/widget/api/music/hot',
    charts: API + '/widget/api/music/charts',
    chartTracks: API + '/widget/api/music/chart-tracks',
    radios: API + '/widget/api/music/radios',
    radioPrograms: API + '/widget/api/music/radio-programs',
    biliParts: API + '/widget/api/music/bili-parts',
    biliResolve: API + '/widget/api/music/bili-resolve',
    coverCatalog: API + '/widget/api/music/cover-catalog',
    catalogArtist: API + '/api/catalog/artist',
    catalogBuild: API + '/api/catalog/build',
    catalogIndex: API + '/api/catalog/index',
    catalogCover: API + '/api/catalog/cover',
    catalogLyric: API + '/api/catalog/lyric',
    importFile: API + '/widget/api/import-file',
    scanFolder: API + '/widget/api/scan-folder',
    playbackState: API + '/api/playback-state',
    audioOwner: API + '/api/audio-owner'
  };

  function apiJson(url, init) {
    return apiFetch(url, init).then(function (r) {
      return r.text().then(function (txt) {
        var body = null;
        try { body = txt ? JSON.parse(txt) : null; } catch (e) { body = null; }
        return { ok: r.ok, status: r.status, body: body };
      });
    });
  }
  function apiGetJson(url, signal) { return apiJson(url, { cache: 'no-store', signal: signal }); }
  function apiPostJson(url, data, signal) {
    return apiJson(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data), signal: signal
    });
  }
  function apiDeleteJson(url) { return apiJson(url, { method: 'DELETE' }); }
  function apiText(url, signal) {
    return apiFetch(url, { cache: 'no-store', signal: signal }).then(function (r) {
      return r.text().then(function (txt) { return { ok: r.ok, status: r.status, text: txt }; });
    });
  }

  var MODES = [
    { key: 'list', label: '列表循环', icon: 'i-repeat' },
    { key: 'one', label: '单曲循环', icon: 'i-repeat-one' },
    { key: 'shuffle', label: '随机播放', icon: 'i-shuffle' }
  ];

  /* ---------- 曲目对象 ----------
   * 接口约定：{ id, name, url, mode, dur, group, pic? }，在线导入时 author 另存。
   * id：本地 = 文件名（含扩展名）；在线 = `server:metingId`。
   * 老数据没有 id 时自己派生稳定键（不能不给——后端按稳定 id 去重，
   * 空 id 会把几条无 url 的老条目并成一条，那是数据损失）。 */
  function deriveId(t, url) {
    var id = String(t.id || '').trim();
    if (id) return id;
    var mg = /\/widget\/media\/([^/?#]+)/.exec(url);
    if (mg) return decodeURIComponent(mg[1]);
    var go = /\/music\/go\/([A-Za-z0-9_-]+)(?:\?[^#]*)?/.exec(url);
    var server = /[?&]server=([^&#]+)/.exec(url);
    if (go) return (server ? decodeURIComponent(server[1]) : 'netease') + ':' + go[1];
    var qid = /[?&]id=([^&#]+)/.exec(url);
    if (qid && server) return decodeURIComponent(server[1]) + ':' + decodeURIComponent(qid[1]);
    /* 旧版导入的「在线」曲目只有搜索词（searchKey），没有 url/id。
     * 给它一个稳定的 search: 键，别用歌名（同名会互相覆盖）。 */
    if (t.searchKey) return 'search:' + String(t.searchKey).trim();
    return 'name:' + String(t.name || t.title || '').trim();
  }

  /* 归属列表：'local' = 本地（固定文件夹），'imp:N' = 第 N 个导入歌单。
   * 同一首歌可以同时存在于多个列表 —— 稳定 id 会重复，所以列表内定位一律用
   * uid = `list|id`（见 uidOf），不能用裸 id。 */
  function listOf(t) { return String((t && t.list) || '').trim(); }
  function uidOf(t) { return listOf(t) + '|' + String((t && t.id) || ''); }

  function normalizeTrack(raw) {
    var t = raw && typeof raw === 'object' ? raw : {};
    /* 读时归一：旧包名（或任意非当前 appId）的 /routes/ 前缀改写成当前 appId，
     * 保证改名前的历史曲目也能播。 */
    var url = normalizeAppUrl(t.url || '');
    var mode = t.mode === '在线' ? '在线' : (t.mode === '本地' ? '本地' : (t.group === '在线音乐' ? '在线' : '本地'));
    var title = String(t.name || t.title || '').trim() || '未命名';
    var author = String(t.author || '').trim();
    var id = deriveId(t, url);
    var list = listOf(t);
    return {
      id: id,
      list: list,
      uid: list + '|' + id,
      title: title,
      /* 只放真歌手（author）：拿不到就空。绝不用 group 冒充（来源重做）。 */
      artist: author,
      author: author,
      url: url,
      source: mode === '在线' ? 'online' : 'local',
      mode: mode,
      group: String(t.group || '').trim(),
      pic: String(t.pic || '').trim(),
      lrcUrl: String(t.lrcUrl || t.lrc || '').trim(),
      dur: Number(t.dur) > 0 ? Number(t.dur) : 0,
      raw: t
    };
  }

  /* 回写形状：保留未识别字段（后端去重会合并同 id 的补充信息，别丢） */
  function toStoredTrack(t) {
    var out = {};
    var k;
    for (k in t.raw) if (Object.prototype.hasOwnProperty.call(t.raw, k)) out[k] = t.raw[k];
    out.id = t.id;
    out.list = t.list;
    out.name = t.title;
    /* 落盘也写归一后的地址：让 playlist.json 每次保存逐步自愈，
     * 旧前缀化石自己变成新前缀，以后再改名不再留债。 */
    out.url = normalizeAppUrl(t.url);
    out.mode = t.mode;
    out.dur = t.dur || 0;
    out.group = t.group;
    if (t.author) out.author = t.author; else delete out.author;
    if (t.pic) out.pic = t.pic; else delete out.pic;
    if (t.lrcUrl) out.lrcUrl = t.lrcUrl; else delete out.lrcUrl;
    delete out.title;
    delete out.lrc;
    return out;
  }

  /* 歌词设置属于音频，不属于歌单。喜欢/最近播放/导入列表可以各有一份副本。 */
  function inheritLyricSettings(t) {
    var src = findAnyById(t.id);
    if (!src || !src.raw) return;
    ['lyricOffset', 'lyricMatch', 'catalogLyric'].forEach(function (key) {
      if (!Object.prototype.hasOwnProperty.call(t.raw, key) &&
          Object.prototype.hasOwnProperty.call(src.raw, key)) t.raw[key] = src.raw[key];
    });
    // 源曲目可能只有共享 catalogMatch；把同一官方身份归一成 catalogLyric。
    // 不复制 catalogBackup，也不改目标已存在的手工绑定/偏移。
    if (!Object.prototype.hasOwnProperty.call(t.raw, 'catalogLyric')) {
      var auto = catalogLyricOf(src);
      if (auto) t.raw.catalogLyric = { provider: 'netease', songId: auto.songId, at: Date.now() };
    }
  }
  function setTrackLyricOffset(t, ms) {
    var entries = state.tracks.filter(function (x) { return x.id === t.id; });
    if (entries.indexOf(t) < 0) entries.push(t);
    entries.forEach(function (x) {
      if (!x.raw) x.raw = {};
      if (ms === null) delete x.raw.lyricOffset;
      else x.raw.lyricOffset = ms;
    });
  }

  /* ---------- 状态（接口约定的 playback-state 字段） ---------- */
  var state = {
    tracks: [],
    lists: [],          // [{ id:'local'|'fav'|'imp:N', name }]，顺序即顶部切换条顺序
    activeList: 'fav',  // 全新会话默认落在「我的喜欢」（它排切换条最前，当首页）
    localDir: '',       // 本地固定文件夹绝对路径（空 = 没设过）
    currentUid: '',
    progress: 0,
    volume: 0.8,
    muted: false,
    mode: 'list',
    playing: false,
    needsResume: false, // 自动播放被拦时的「继续播放」引导
    follow: true,
    page: 'play',
    drawer: false,
    splitRatio: 0.62,   // 长卡：舞台占比（可拖分隔线），默认 62%
    lyricLines: [],
    loadError: ''
  };

  /* ---------- 出声所有权：后端发证，双通道只通知/催让位 ----------
   * BC 能构造但不互通（不透明源/不同分区）是实测反例，所以 storage 订阅常驻。
   * 不能 set→get 自封 owner，也不能无回执超时强播；暂停确认和授权都绑定 generation。 */
  var ownerId = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  var ownerGeneration = 0;
  var ownerRecord = null, ownerRecordKey = '', ownerSelfKey = '';
  var ownerChannel = null, ownerSubscription = null, ownerYieldId = '';
  var ownerSequence = 0, audioRequestGen = 0, ownerWaiting = null;
  var needsTakeover = false, restoreAwaitHandoff = false, ownerTearingDown = false;
  var activePlayIntent = false, teardownResumeIntent = false;
  var playRequestPending = false;
  // 用户意图先反馈；所有权操作串行，避免旧的 stop 回执取消后一次播放。
  var transportIntent = null, transportRevision = 0, transportTail = Promise.resolve();
  var ownerDocLockName = 'hana-simple-player-audio-doc';
  var ownerDocLockHeld = false, ownerDocLockSupported = false;
  var ownerDocLockReady = null, ownerDocLockQueued = false, ownerDocLockEpoch = 0;
  var ownerAliveReady = null;
  function nextOwnerRequest() { return ownerId + '-' + (++ownerSequence); }
  function ownerKey(record) { return JSON.stringify(record); }
  function ownerCommand(input) {
    return apiPostJson(ENDPOINT.audioOwner, input).then(function (res) {
      if (!res.ok || !res.body || !res.body.ok) throw new Error('audio ownership unavailable');
      publishOwner(res.body.record);
      observeOwner(res.body.record, true);
      return res.body;
    });
  }
  function publishOwner(record) {
    if (!record) return;
    ownerSelfKey = ownerKey(record);
    if (ownerChannel) {
      try { ownerChannel.postMessage({ type: 'owner', record: record }); } catch (e) { /* storage 仍在线 */ }
    }
  }
  function pauseForOwner(takeover) {
    // 后台文档可能到 seek 等待上限仍没加载 metadata，play() 已将 paused 置 false，
    // 媒体时钟却还是 0。接管时保留恢复位置，避免随后 pause/timeupdate 把进度冲回 0。
    if (takeover && audio.readyState === 0 && state.progress > 0) pendingSeek = state.progress;
    ++audioRequestGen; ++resolveGen;
    pendingAutoplay = false;
    activePlayIntent = false;
    playRequestPending = false;
    clearInterval(seekRetryTimer); seekRetryTimer = 0;
    lastPlayingAt = 0;
    state.playing = false;
    needsTakeover = !!takeover;
    state.needsResume = false;
    audio.pause();
    renderPlayState(); renderResume(); msPlayback('paused');
  }
  function finishOwnerWait(allowed) {
    if (!ownerWaiting) return;
    var waiting = ownerWaiting;
    ownerWaiting = null;
    clearTimeout(waiting.timer);
    waiting.resolve(!!allowed);
  }
  function observeOwner(record, authoritative) {
    if (!record || typeof record.ownerId !== 'string' || typeof record.revision !== 'number') return;
    if (ownerRecord && record.revision < ownerRecord.revision) return;
    var key = ownerKey(record), changed = key !== ownerRecordKey;
    ownerRecord = record; ownerRecordKey = key;
    var pending = record.pending;
    if (record.ownerId === ownerId && pending && pending.fromGeneration === record.generation && (ownerGeneration === record.generation || audio.paused)) {
      if (ownerYieldId !== pending.claimId) {
        ownerYieldId = pending.claimId;
        var generation = record.generation;
        pauseForOwner(!!pending.ownerId);
        ownerGeneration = 0;
        // pause() 同步置 paused，事件异步且已暂停时不重发；处理完成后幂等确认。
        ownerCommand({ action: 'yield', ownerId: ownerId, generation: generation,
          claimId: pending.claimId, snapshot: snapshot() }).catch(function () {
          ownerYieldId = ''; // 失败不假装让位完成；下一条真实通知可重试。
        });
      }
    } else if (record.ownerId && record.ownerId !== ownerId && changed) {
      var restoring = pendingAutoplay && pendingPlayReason === 'restore';
      if (restoring) {
        restoreAwaitHandoff = true;
        queueOwnerDocRecovery();
      }
      // 恢复时先落 seek，再经 claim 校验存活；提前取消 pendingAutoplay 会让
      // 已拿锁的新文档永远走不到 reap，也会打断正在完成的恢复 seek。
      if (ownerGeneration || state.playing || (pendingAutoplay && !restoring)) pauseForOwner(!!record.ownerId || !!(pending && pending.ownerId));
      ownerGeneration = 0;
    }
    if (authoritative && !record.ownerId) ownerGeneration = 0;
    if (authoritative && record.ownerId === ownerId && !pending) {
      ownerGeneration = record.generation;
      if (ownerWaiting && record.claimId === ownerWaiting.claimId) finishOwnerWait(true);
    } else if (ownerWaiting && pending && pending.ownerId !== ownerId) finishOwnerWait(false);
    if (!record.ownerId && !pending && record.cause === 'stop' && changed) {
      restoreAwaitHandoff = false;
      pauseForOwner(false);
      ownerGeneration = 0;
      finishOwnerWait(false);
    } else if (!record.ownerId && !pending && record.resume && restoreAwaitHandoff && authoritative && !ownerTearingDown) {
      restoreAwaitHandoff = false;
      requestPlay('restore');
    }
  }
  function refreshAudioOwner() {
    return apiGetJson(ENDPOINT.audioOwner).then(function (res) {
      if (res.ok && res.body && res.body.ok) observeOwner(res.body.record, true);
    }).catch(function () { /* 读失败不授权 */ });
  }
  function subscribeAudioOwner() {
    var storage = hanaStorage();
    if (!ownerSubscription && storage && typeof storage.onChanged === 'function') {
      ownerSubscription = storage.onChanged(function (keys) {
        if (keys && keys.indexOf('player-audio-owner') >= 0) refreshAudioOwner();
      });
      refreshAudioOwner(); // onChanged 无初始推送，补一次读，关闭订阅前的竞速窗口。
    }
  }
  function acquireOwnerDocLock(options) {
    var epoch = ++ownerDocLockEpoch;
    return new Promise(function (resolve) {
      try {
        navigator.locks.request(ownerDocLockName, options, function (lock) {
          if (epoch !== ownerDocLockEpoch) { resolve(false); return; }
          if (!lock) { resolve(false); return; }
          ownerDocLockHeld = true;
          resolve(true);
          // 不在 pagehide / pause / handoff 提前释放；由浏览器在文档销毁时清账。
          return new Promise(function () {});
        }).catch(function (error) {
          if (epoch !== ownerDocLockEpoch) { resolve(false); return; }
          ownerDocLockHeld = false;
          if (error && error.name === 'AbortError') {
            pauseForOwner(true); finishOwnerWait(false);
            // steal 只是撤锁，暂停仍在旧文档异步发生。主动回读并 yield，
            // 新页必须收到后端暂停确认才播；BC/storage 通知全丢也能完成。
            refreshAudioOwner();
          } else ownerDocLockSupported = false;
          resolve(false);
        });
      } catch (e) { ownerDocLockSupported = false; resolve(false); }
    });
  }
  function initOwnerDocLock() {
    if (ownerDocLockReady) return;
    try {
      ownerDocLockSupported = !!(navigator.locks && typeof navigator.locks.request === 'function');
      if (ownerDocLockSupported) {
        // 单独的文档存活锁永不 steal：全局锁被偷走不等于旧文档死亡。
        // 防止“stealer 先销毁、旧页还没处理 AbortError”被误判成孤儿。
        ownerAliveReady = new Promise(function (resolve) {
          navigator.locks.request(ownerDocLockName + '-alive-' + ownerId, { ifAvailable: true }, function (lock) {
            resolve(!!lock);
            if (lock) return new Promise(function () {});
          }).catch(function () { ownerDocLockSupported = false; resolve(false); });
        }).catch(function () { ownerDocLockSupported = false; return false; });
        ownerDocLockReady = acquireOwnerDocLock({ ifAvailable: true });
      }
    } catch (e) { ownerDocLockSupported = false; }
    if (!ownerDocLockReady) ownerDocLockReady = Promise.resolve(false);
  }
  function queueOwnerDocRecovery() {
    if (!ownerDocLockSupported || ownerDocLockQueued || ownerDocLockHeld) return;
    ownerDocLockQueued = true;
    acquireOwnerDocLock({}).then(function (held) {
      ownerDocLockQueued = false;
      // 普通排队没有超时、没有 steal；只有旧文档真正销毁才获得锁。
      if (held && restoreAwaitHandoff && !ownerTearingDown && !pendingAutoplay) requestPlay('restore');
    });
  }
  function ownerReapProof(reason) {
    var record = ownerRecord;
    if (!ownerDocLockSupported || !ownerDocLockHeld || !record || !record.ownerId || record.ownerId === ownerId
      || !/^(restore|boot|user|resume|media|track|stop)$/.test(reason)) return Promise.resolve(null);
    return ownerAliveReady.then(function (alive) {
      if (!alive || !ownerDocLockHeld) return null;
      return navigator.locks.request(ownerDocLockName + '-alive-' + record.ownerId, { ifAvailable: true }, function (lock) {
        // 只有全局锁 + 对端存活锁都可用才清点，绝不把 steal 本身当死亡证明。
        return lock && ownerDocLockHeld ? { reap: true, reapOwnerId: record.ownerId, reapGeneration: record.generation } : null;
      }).catch(function () { return null; });
    });
  }
  function initAudioOwner() {
    initOwnerDocLock();
    try {
      if (typeof window.BroadcastChannel === 'function') {
        ownerChannel = new window.BroadcastChannel('hana-simple-player-audio');
        ownerChannel.onmessage = function (event) {
          var record = event.data && event.data.type === 'owner' && event.data.record;
          if (!record || ownerKey(record) === ownerSelfKey) return;
          // 内容比较 + 精确自写记录双重收敛，不采用“忽略下一次”，接收者从不再 claim。
          observeOwner(record, false);
          refreshAudioOwner(); // BC 不能自封授权，获准起播仍须后端确认。
        };
      }
    } catch (e) { ownerChannel = null; }
    subscribeAudioOwner();
  }
  function claimAudio(reason, token) {
    var claimId = nextOwnerRequest();
    var explicit = /^(user|resume|media|track)$/.test(reason);
    return ownerDocLockReady.then(function () {
      if (token !== audioRequestGen || ownerTearingDown) return null;
      if (ownerDocLockSupported && !ownerDocLockHeld && !explicit) {
        needsTakeover = true; renderResume();
        if (reason === 'restore') { restoreAwaitHandoff = true; queueOwnerDocRecovery(); }
        return null;
      }
      return refreshAudioOwner().then(function () { return ownerReapProof(reason); }).then(function (proof) {
        if (token !== audioRequestGen || ownerTearingDown) return null;
        var input = { action: 'claim', ownerId: ownerId, claimId: claimId, reason: reason };
        if (proof) { input.reap = true; input.reapOwnerId = proof.reapOwnerId; input.reapGeneration = proof.reapGeneration; }
        return ownerCommand(input);
      });
    }).then(function (reply) {
      if (!reply) return false;
      // 先提交 pending 再 steal。旧页 AbortError 主动回读能看见待确认的申请。
      if (explicit && ownerDocLockSupported && !ownerDocLockHeld) {
        return acquireOwnerDocLock({ steal: true }).then(function () {
          return refreshAudioOwner();
        }).then(function () { return ownerReapProof(reason); }).then(function (proof) {
          if (!proof || token !== audioRequestGen || ownerTearingDown) return reply;
          return ownerCommand({ action: 'claim', ownerId: ownerId, claimId: claimId, reason: reason,
            reap: true, reapOwnerId: proof.reapOwnerId, reapGeneration: proof.reapGeneration });
        });
      }
      return reply;
    }).then(function (reply) {
      if (!reply) return false;
      if (token !== audioRequestGen || ownerTearingDown) return false;
      if (reply.granted) return true;
      needsTakeover = true; renderResume();
      if (reason === 'restore') { restoreAwaitHandoff = true; refreshAudioOwner(); return false; }
      finishOwnerWait(false);
      return new Promise(function (resolve) {
        ownerWaiting = { claimId: claimId, resolve: resolve, timer: setTimeout(function () {
          // 一次回读补通知丢失；不是心跳轮询，也绝不把沉默判为死亡。
          refreshAudioOwner().then(function () { finishOwnerWait(false); });
        }, 1500) };
        refreshAudioOwner();
      });
    });
  }
  function requestPlay(reason) {
    // 用户起播覆盖还在等 seek 的 boot 意图；否则后到的 loadedmetadata
    // 会再发 restore，把刚申请的 user token 作废（并发 boot 紧接抢播的旧 flaky）。
    if (/^(user|resume|media|track)$/.test(reason || 'user')) pendingAutoplay = false;
    var token = ++audioRequestGen;
    restoreAwaitHandoff = false;
    playRequestPending = true;
    renderPlayState();
    return claimAudio(reason || 'user', token).then(function (allowed) {
      if (!allowed || token !== audioRequestGen || !ownerGeneration || ownerTearingDown
        || (ownerDocLockSupported && !ownerDocLockHeld)) return false;
      needsTakeover = false;
      activePlayIntent = true;
      return audio.play().then(function () {
        if (token !== audioRequestGen) return false;
        activePlayIntent = false;
        state.needsResume = false; renderResume(); persistNow();
        return true;
      }).catch(function (error) {
        if (token !== audioRequestGen) return false;
        activePlayIntent = false;
        onAutoplayBlocked(error);
        return ownerCommand({ action: 'release', ownerId: ownerId, generation: ownerGeneration,
          claimId: nextOwnerRequest(), snapshot: snapshot() }).then(function () { return false; });
      });
    }).catch(function () {
      if (token === audioRequestGen) { state.playing = false; needsTakeover = true; renderPlayState(); renderResume(); }
      return false;
    }).then(function (result) {
      if (token === audioRequestGen) { playRequestPending = false; renderPlayState(); }
      return result;
    });
  }
  function pauseAll() {
    var generation = ownerGeneration;
    restoreAwaitHandoff = false;
    pauseForOwner(false);
    finishOwnerWait(false);
    return ownerDocLockReady.then(function () { return refreshAudioOwner(); }).then(function () {
      return ownerReapProof('stop');
    }).then(function (proof) {
      var input = { action: 'stop', ownerId: ownerId, generation: generation,
        claimId: nextOwnerRequest(), snapshot: snapshot() };
      if (proof) { input.reap = true; input.reapOwnerId = proof.reapOwnerId; input.reapGeneration = proof.reapGeneration; }
      return ownerCommand(input);
    }).catch(function () {});
  }
  function playbackWanted() {
    return transportIntent !== null ? transportIntent :
      (playRequestPending || pendingAutoplay || activePlayIntent || !audio.paused);
  }
  function setPlaybackIntent(wanted, reason) {
    var revision = ++transportRevision;
    transportIntent = !!wanted;
    // 取消无需等网络，也不能等尚未完成的 play()；先失效旧请求，再排 stop。
    if (!wanted) { pauseForOwner(false); finishOwnerWait(false); }
    renderPlayState();
    transportTail = transportTail.catch(function () {}).then(function () {
      if (revision !== transportRevision || ownerTearingDown) return;
      return wanted ? requestPlay(reason || 'user') : pauseAll();
    }).then(function () {
      if (revision === transportRevision) { transportIntent = null; renderPlayState(); }
    });
    return transportTail;
  }

  /* ---------- 记忆：播放状态与歌单元数据走后端路由 ----------
   * 播放状态改后端路由的原因（拖进/拖出 bug）：hana.storage.global.set 是异步 IPC，
   * 页面卸载时可能来不及发出；而「拖进/拖出 = 整份文档被换掉」需要旧文档在 pagehide
   * 时把快照可靠地交给宿主。后端路由可以用 sendBeacon / keepalive fetch，专为卸载时
   * 发一次请求设计，能跨文档存活。快照落 app-data/playback.json。
   * 歌单元数据走后端的同一宿主键；本地文件夹仍走 hana.storage.global，它们不涉及卸载竞速。 */
  function hanaStorage() {
    return (window.hana && window.hana.storage && window.hana.storage.global) || null;
  }
  function unwrapStored(v) {
    if (v && typeof v === 'object' && !Array.isArray(v) && ('value' in v)) return v.value;
    return v;
  }
  /* 真实播放位置：优先读媒体时钟（`audio.currentTime`），而不是 state.progress ——
   * 后者只在 timeupdate（~250ms 一次，后台还会被节流）里更新，落盘时可能已经晚了好几秒。
   * 续播落点未到位时（pendingSeek>0）以 state.progress 为准（那是要去的目标位置）。 */
  function liveProgress() {
    var t = currentTrack();
    if (t && t.url && !(pendingSeek > 0) && isFinite(audio.currentTime) && audio.currentTime > 0) {
      if (audio.getAttribute('src') === withSession(t.url)) return audio.currentTime;
    }
    return state.progress;
  }

  function snapshot() {
    var ct = currentTrack();
    /* 在播判定：正常看 state.playing；但卸载时若刚还在播（<1.2s），
     * 即便 audio 已被迫 pause 也仍算在播 —— 否则新文档不会续播。 */
    var playing = !needsTakeover && !!ownerGeneration && (!!state.playing || (unloading && lastPlayingAt && (Date.now() - lastPlayingAt) < 1200));
    return {
      currentId: state.currentUid,
      activeList: state.activeList,
      progress: Math.round(liveProgress() * 10) / 10,
      volume: state.volume,
      muted: !!state.muted,
      mode: state.mode,
      playing: !!playing,
      /* 随机模式的来路：拖进/拖出会整份换文档，不落盘就丢了 */
      shuffleTrail: shuffleTrail.slice(-SHUFFLE_TRAIL_MAX),
      /* 当前曲目整条带上（拖进/拖出 = 整份文档被换掉）。
       * playlist.json 的写入是异步的：点搜索结果直接播的那一刻，盘上可能还没有这条
       * （没有任何 savePlaylist 触发过），新文档按 currentId 找不到 → 回退到列表第一首。
       * 把整条曲目放进快照，新文档可直接重建，不再赌盘上的 playlist 够不够新。 */
      currentTrack: ct ? toStoredTrack(ct) : null
    };
  }

  /* 常规写入：串行链 + **真节流**（不是防抖）。
   * 之前写成 900ms 防抖：连续播放时 timeupdate 每 ~250ms 重置一次定时器，
   * 于是**播放期间一次都不落盘** —— 盘上留着的永远是「上一个显式动作」
   * （切歌/暂停/拖动进度条那一下）。拖动到 3:00 后再播到 4:30 切卡片，
   * 新文档读回的就是 3:00。改成「最多每 1.2s 写一次」，位置始终跟着实际播放走。 */
  var writeChain = Promise.resolve();
  var writeTimer = 0;
  var lastWriteAt = 0;
  var WRITE_MIN_GAP = 1200;
  function persistNow() {
    clearTimeout(writeTimer);
    writeTimer = 0;
    lastWriteAt = Date.now();
    var snap = snapshot();
    var generation = ownerGeneration;
    writeChain = writeChain.then(function () {
      return apiJson(ENDPOINT.playbackState, { method: 'POST', headers: {
        'Content-Type': 'application/json', 'x-player-audio-owner': ownerId,
        'x-player-audio-generation': String(generation)
      }, body: JSON.stringify(snap) }).then(function (res) {
        if (!res.ok) console.warn('[player] playback-state 写入失败', res.status);
      }).catch(function (e) {
        console.warn('[player] playback-state 写入异常', e);
      });
    });
    return writeChain;
  }
  function persistThrottled() {
    var now = Date.now();
    if (now - lastWriteAt >= WRITE_MIN_GAP) { persistNow(); return; }   // 距上次写够久 → 立即写
    if (writeTimer) return;                                            // 已排了尾部写，不重复排
    writeTimer = setTimeout(persistNow, WRITE_MIN_GAP - (now - lastWriteAt));
  }
  function persistState() { persistThrottled(); }

  /* 卸载落盘：sendBeacon（首选）→ keepalive fetch（兜底）。
   * 票走 query（同 withSession 口径，宿主 header/query 两种都认）。 */
  function beaconPlayback() {
    var snap = snapshot();
    var url = withSession(ENDPOINT.playbackState);
    url += (url.indexOf('?') >= 0 ? '&' : '?') + 'audioOwnerId=' + encodeURIComponent(ownerId) + '&audioGeneration=' + ownerGeneration;
    var body = JSON.stringify(snap);
    try {
      if (navigator.sendBeacon) {
        var blob = new Blob([body], { type: 'application/json' });
        if (navigator.sendBeacon(url, blob)) return true;
      }
    } catch (e) { /* 落到 keepalive fetch */ }
    try {
      apiFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body,
        keepalive: true
      });
      return true;
    } catch (e) { /* 都不行就算了 */ }
    return false;
  }

  function loadPlaybackState() {
    return apiGetJson(ENDPOINT.playbackState).then(function (res) {
      if (res.ok && res.body && res.body.ok && res.body.state && typeof res.body.state === 'object') {
        return res.body.state;
      }
      return null;
    }).catch(function () { return null; });
  }

  /* ---------- 歌单：列表元数据 + 本地固定文件夹 ----------
   * 列表元数据由后端读写同一个 player-lists 键；本地文件夹仍走 hana.storage.global。
   * 曲目本身仍写在 playlist.json（每条带 list 字段）。
   * 宿主存储不可用时（纯浏览器 / 无宿主 / 卡在 SDK 落地前）退化为内存态：
   * 功能照常，只是不跨重启。绝不写 localStorage（契约）。 */
  var LISTS_KEY = 'player-lists';
  var LOCALDIR_KEY = 'player-local-dir';
  var FIRST_RUN_KEY = 'player-cookie-notice-seen';   // 首次 cookie 说明是否已读
  var WELCOME_KEY = 'player-welcome-seeded';         // 首次欢迎歌是否已播种
  var memStore = {};

  /* 读存储，返回 { ok, value }：ok=false 表示这次**没读到**（宿主未就绪 / 超时 / 报错）。
   * 存储走宿主桥（v2 应用态存储经宿主代调 server），刚 reload 时桥可能还没应答，
   * 所以超时给宽（5s）；调用方据此避免拿「默认值」覆盖盘上的真实数据。 */
  function storeRead(key) {
    var st = hanaStorage();
    var fallback = Object.prototype.hasOwnProperty.call(memStore, key) ? memStore[key] : null;
    if (!st) return Promise.resolve({ ok: false, value: fallback });
    return Promise.resolve(st.get(key, { timeoutMs: 5000 })).then(function (raw) {
      var v = unwrapStored(raw);
      if (v !== null && v !== undefined) memStore[key] = v;
      return { ok: true, value: v === undefined ? null : v };
    }).catch(function () { return { ok: false, value: fallback }; });
  }
  function storeGet(key) {
    return storeRead(key).then(function (r) { return r.value; });
  }
  function storeSet(key, value) {
    memStore[key] = value;
    var st = hanaStorage();
    if (!st) return Promise.resolve();
    return Promise.resolve(st.set(key, value)).catch(function (e) {
      console.warn('[player] ' + key + ' 写入失败', e);
    });
  }

  function findList(id) {
    for (var i = 0; i < state.lists.length; i++) if (state.lists[i].id === id) return state.lists[i];
    return null;
  }
  function ensureList(id, name) {
    var l = findList(id);
    if (!l) { l = { id: id, name: name || id }; state.lists.push(l); }
    else if (name && !l.name) l.name = name;
    return l;
  }
  function listNum(id) {
    var m = /^imp:(\d+)$/.exec(String(id || ''));
    return m ? parseInt(m[1], 10) : 999999;
  }
  /* 没有保存名字时的默认显示名（元数据丢失时用，避免标题显示 imp:1） */
  function defaultListName(id) {
    if (id === 'fav') return '我的喜欢';
    if (id === 'recent') return '最近播放';
    if (id === 'local') return '本地';
    var m = /^imp:(\d+)$/.exec(String(id || ''));
    return m ? '歌单 ' + m[1] : String(id || '');
  }

  /* 歌单名压缩（切换条展示用）：罐头歌单叫「Can_0201喜欢的音乐」→ 显示「Can_0201」。
   * 规则可预期：先去掉「喜欢的音乐 / 的歌单 / 歌单」这类后缀，标点归一，
   * 仍超过 8 字就截断加省略号。完整名放 title 悬停。自动名「歌单 3」归一成编号。 */
  function compressListName(name) {
    var raw = String(name == null ? '' : name).trim();
    if (!raw) return '';
    var auto = /^(?:歌单|单曲|本地文件)\s+(\d+)$/.exec(raw);
    if (auto) return auto[1];
    var s = raw.replace(/\s*(?:的)?(?:喜欢的音乐|喜欢的歌曲|喜欢的歌|喜欢的单曲|的歌单|歌单)$/, '').trim();
    if (!s) s = raw;
    s = s.replace(/[，、]/g, ',').replace(/[。]/g, '.').replace(/[：]/g, ':').replace(/\s+/g, ' ').trim();
    if (s.length > 8) s = s.slice(0, 8) + '…';
    return s;
  }

  /* 切换条上显示的列表名：我的喜欢 / 本地固定；导入歌单走压缩名，没有名字退编号。 */
  function listDisplayName(l) {
    if (!l) return '';
    if (l.id === 'fav') return '我的喜欢';
    if (l.id === 'recent') return '最近播放';
    if (l.id === 'local') return '本地';
    var name = String(l.name || '').trim();
    var shown = compressListName(name);
    if (shown) return shown;
    return String(l.id || '').replace(/^imp:/, '');
  }

  /* 曲目的「来源」名 = 它所属列表的名字（本地 →「本地」）。列表没了就退回默认名。 */
  function sourceName(t) {
    var id = listOf(t);
    var l = findList(id);
    if (l && l.name) return l.name;
    if (id === 'local') return '本地';
    if (id) return defaultListName(id);
    return t.mode === '在线' ? '在线' : '本地';
  }
  function nextImportId(name, prefix) {
    libraryEdit++;
    var reservation = listsSaveChain.then(function () {
      return apiPostJson(ENDPOINT.lists + '/allocate', { name: name, prefix: prefix || '歌单' });
    }).then(function (res) {
      if (!res.ok || !res.body || !res.body.ok || !res.body.list) throw new Error('无法分配歌单编号');
      return res.body.list.id;
    });
    listsSaveChain = reservation.catch(function (e) { console.warn('[player] 歌单创建失败', e); });
    return reservation; // 编号只有后端一套；后端不可用时明确失败，不在前端猜号。
  }
  var listsSaveChain = Promise.resolve();
  var listsBase = null;
  var libraryEdit = 0;
  function copyLists(lists) {
    return lists.map(function (l) { return { id: l.id, name: l.name }; });
  }
  function readLists() {
    return apiGetJson(ENDPOINT.lists).then(function (res) {
      if (res.ok && res.body && res.body.ok && Array.isArray(res.body.lists) && res.body.lists.length) {
        return { ok: true, value: res.body.lists };
      }
      return storeRead(LISTS_KEY);
    }).catch(function () { return storeRead(LISTS_KEY); });
  }
  function saveLists() {
    var snapshot = copyLists(state.lists), base = listsBase;
    if (base && listNamesKey(base) === listNamesKey(snapshot)) return listsSaveChain;
    listsBase = snapshot;
    libraryEdit++;
    listsSaveChain = listsSaveChain.then(function () {
      var payload = { lists: snapshot };
      if (base) payload.baseLists = base;
      return apiPostJson(ENDPOINT.lists, payload).then(function (res) {
        if (!res.ok || !res.body || !res.body.ok) throw new Error('lists 写入失败 ' + res.status);
        return res;
      });
    }).catch(function (e) {
      listsBase = null; // 下次明确全量保存；不能把失败快照当作已落盘。
      console.warn('[player] 歌单名保存失败', e);
      toast('歌单名保存失败，请稍后重试');
    });
    return listsSaveChain;
  }

  var listsUnsubscribe = null, listsRefreshing = false, listsDirty = false;
  function refreshLibrary() {
    listsDirty = true;
    if (reorderGesture && reorderGesture.armed) return;
    if (listsRefreshing) return;
    listsRefreshing = true;
    function pull() {
      listsDirty = false;
      // 自己的写广播也重拉，等本地保存链落定再比内容，避免读取尚未写完的曲目。
      Promise.all([listsSaveChain, saveChain]).then(function () {
        var edit = libraryEdit;
        return Promise.all([readLists(), loadPlaylist()]).then(function (values) {
          if (reorderGesture && reorderGesture.armed) { listsDirty = true; return; }
          if (edit !== libraryEdit) { listsDirty = true; return; }
          var read = values[0], tracks = values[1];
          if (!read.ok || !Array.isArray(read.value)) return;
          var oldNames = listNamesKey(), oldTracks = JSON.stringify(state.tracks.filter(function (t) { return !t.detached; }).map(function (t) { return t.raw; }));
          var current = currentTrack();
          playlistBase = JSON.parse(JSON.stringify(tracks.map(function (t) { return t.raw; })));
          // audio 的 loadedmetadata 会补运行时时长；比较盘上 raw，不能把那种补值当外部改动。
          var changedTracks = oldTracks !== JSON.stringify(tracks.map(function (t) { return t.raw; }));
          state.lists = copyLists(read.value);
          listsBase = copyLists(state.lists);
          if (!findList(state.activeList)) state.activeList = 'local';
          if (changedTracks) {
            if (current && !tracks.some(function (t) { return t.uid === current.uid; })) {
              current.detached = true; tracks.push(current); // 已移除的当前录音仍可播完。
            }
            applyTracks(tracks);
          }
          // 不忽略「下一条」广播；即使自己写回也只按内容决定是否重渲染。
          if (oldNames !== listNamesKey() || changedTracks) renderAll();
        });
      }).catch(function (e) { console.warn('[player] 歌单刷新失败', e); }).then(function () {
        if (listsDirty && !(reorderGesture && reorderGesture.armed)) pull();
        else listsRefreshing = false;
      });
    }
    pull();
  }
  function subscribeLists() {
    var st = hanaStorage();
    if (listsUnsubscribe || !st || typeof st.onChanged !== 'function') return;
    listsUnsubscribe = st.onChanged(function (keys) {
      if (keys.indexOf(LISTS_KEY) >= 0 || keys.indexOf('player-library-revision') >= 0) refreshLibrary();
    });
  }
  window.addEventListener('pagehide', function () {
    if (listsUnsubscribe) { listsUnsubscribe(); listsUnsubscribe = null; }
  });
  window.addEventListener('pageshow', subscribeLists);

  /* ---------- 我的喜欢（fav 固定列表）----------
   * 判定用**稳定 id**（不是 uid）：同一首歌在不同列表里 uid 不同，用 uid 判会
   * 出现「在原歌单点过心、切到我的喜欢里心是灭的」。
   * 加入 = 在 fav 列表里放一份副本；取消 = 只摘掉 fav 那份，原歌单纹丝不动。
   * 这沿用了现有约定：同一首歌可同时存在于多个列表。 */
  function favEntryOf(stableId) {
    var id = String(stableId || '').trim();
    if (!id) return null;
    for (var i = 0; i < state.tracks.length; i++) {
      var t = state.tracks[i];
      if (t.list === 'fav' && t.id === id) return t;
    }
    return null;
  }
  function isFav(stableId) { return !!favEntryOf(stableId); }

  function findAnyById(stableId) {
    var id = String(stableId || '').trim();
    for (var i = 0; i < state.tracks.length; i++) {
      if (state.tracks[i].id === id) return state.tracks[i];
    }
    return null;
  }

  function addFav(stableId) {
    if (favEntryOf(stableId)) return true;
    var src = findAnyById(stableId);
    if (!src) return false;
    ensureList('fav', '我的喜欢');
    var stored = toStoredTrack(src);   // 借用回写形状，保住 pic/author/lrcUrl/raw 补充字段
    stored.list = 'fav';
    prependTracks([normalizeTrack(stored)]);
    savePlaylist();
    return true;
  }

  /* 取消喜欢。若正在播的恰好是 fav 里那份副本，不能直接掋掉指针：
   *  · 原歌单/其他列表里有同一首歌 → 把播放指针转过去（无缝，不打断）；
   *  · 确实没有别的副本 → 打 detached（只够播完当前这首，不回写盘，
   *    下次启动不会把「我的喜欢」里已取消的那首重建）。 */
  function removeFav(stableId) {
    var id = String(stableId || '').trim();
    if (!id) return false;
    var playingEntry = null;
    state.tracks = state.tracks.filter(function (t) {
      if (!(t.list === 'fav' && t.id === id)) return true;
      if (t.uid === state.currentUid) { playingEntry = t; return true; }   // 暂留
      return false;
    });
    if (playingEntry) {
      var alt = null;
      for (var i = 0; i < state.tracks.length; i++) {
        var x = state.tracks[i];
        if (x.id === id && x.uid !== playingEntry.uid) { alt = x; break; }
      }
      if (alt) {
        state.currentUid = alt.uid;
        state.tracks = state.tracks.filter(function (t) { return t.uid !== playingEntry.uid; });
      } else {
        playingEntry.detached = true;
      }
    }
    savePlaylist();
    return false;
  }

  /* 切换喜欢。返回切换后的状态。 */
  function toggleFav(stableId) {
    if (isFav(stableId)) return removeFav(stableId);
    return addFav(stableId);
  }

  /* 「最近播放」：任何来源播过的歌都自动记进去，**最近在前**（存储顺序 = 显示顺序）。
   * 按**稳定 id** 去重（同曲不同列表的副本只记一条）；已在则移到最前（重播更新顺序）。
   * 不是收藏，所以**不看红心**；也不落 detached 的临时条目。
   * 上限 RECENT_MAX 条，超出丢**最旧**（末尾）。写盘交给调用方（playTrack 里已 persistNow）。 */
  var RECENT_MAX = 100;
  /* recent 列表里一条曲目在 state.tracks 中的「首条 / 末条」下标（只关心 recent 项）。
   * 没找到返回 -1。插入/丢弃都靠它，避免把「列表内顺序」和「全局下标」搞混。 */
  function recentBounds() {
    var first = -1, last = -1;
    for (var i = 0; i < state.tracks.length; i++) {
      if (state.tracks[i].list !== 'recent') continue;
      if (first < 0) first = i;
      last = i;
    }
    return { first: first, last: last };
  }
  function recordRecent(t) {
    if (!t || !t.id) return;
    ensureList('recent', '最近播放');
    var id = t.id;
    var existing = null, existingIdx = -1;
    for (var i = 0; i < state.tracks.length; i++) {
      if (state.tracks[i].list === 'recent' && state.tracks[i].id === id) { existing = state.tracks[i]; existingIdx = i; break; }
    }
    var at = bumpRecentClock();
    var fresh;
    if (existing) {
      /* 已在最近播放：若内容有更新（封面/歌手/时长补齐）就刷新，保留原 uid。 */
      var src = toStoredTrack(t);
      src.list = 'recent';
      src.recentAt = at;
      fresh = normalizeTrack(src);
      fresh.uid = existing.uid;
    } else {
      var stored = toStoredTrack(t);
      stored.list = 'recent';
      stored.recentAt = at;
      fresh = normalizeTrack(stored);
    }
    /* 位置规则：时间戳 recentAt 是真正的时间轴，**播放中不重排**。
     *
     * 旧实现每播一首就把它顶到段首，当前曲于是在列表里不停上浮，视觉顺序和听觉顺序
     * 对不上（2026-10-23 罐头反馈「点下一曲永远在第一、第二首之间打转」）。
     * 业界同款做法：Spotify / Apple Music 的 Recently Played 是**历史视图**，播放中不实时重排；
     * 决定「下一首」的是播放时建立的 queue 快照，与这份历史列表解耦。
     *
     * 所以：已在列表里的曲目 → 原位换内容，不动位置（这是之前打转的原因）；
     *       新曲目（首次播）→ 插到段首，因为它本来就是一个新条目。
     * 真正确认顺序的重排只在重新进这个列表时发生（见 resortRecent）。 */
    if (existing) {
      state.tracks.splice(existingIdx, 1, fresh);   // 原位替换，不移动
    } else {
      var b = recentBounds();
      if (b.first >= 0) state.tracks.splice(b.first, 0, fresh);
      else prependTracks([fresh]);
    }
    /* 超限：从**最旧**（recent 段末尾）开始丢，不能丢掉正在播的那首。 */
    var over = countRecent() - RECENT_MAX;
    for (var k = 0; k < over; k++) {
      var bb = recentBounds();
      if (bb.last < 0) break;
      var dropIdx = bb.last;
      /* 末尾两条都可能是正在播的（顺序可能反）；从后往前找第一条非当前项删。 */
      while (dropIdx >= bb.first && state.tracks[dropIdx] && state.tracks[dropIdx].uid === state.currentUid) dropIdx--;
      if (dropIdx < bb.first) break;   // 整段只剩正在播的那条：本轮不再丢
      state.tracks.splice(dropIdx, 1);
    }
  }
  function countRecent() {
    var n = 0;
    for (var i = 0; i < state.tracks.length; i++) if (state.tracks[i].list === 'recent') n++;
    return n;
  }

  /* 单调递增的时间戳：同一毫秒内连播两首也不会撞值，排序稳定。 */
  var recentClock = 0;
  function bumpRecentClock() {
    var now = Date.now();
    recentClock = now > recentClock ? now : recentClock + 1;
    return recentClock;
  }

  /* 进入「最近播放」时按 recentAt 降序重排（最新的在最上）。
   * 只在**切进这个列表**时跑，播放中不跑 —— 否则就成了边播边动。
   * 老数据没有 recentAt（都是 0），稳定排序会原样保留原有顺序。 */
  function resortRecent() {
    var b = recentBounds();
    if (b.first < 0) return;
    var seg = state.tracks.slice(b.first, b.last + 1);
    var before = '';
    for (var s = 0; s < seg.length; s++) before += seg[s].uid + '\n';
    seg.sort(function (x, y) {
      var ax = Number(x && x.raw && x.raw.recentAt) || 0;
      var ay = Number(y && y.raw && y.raw.recentAt) || 0;
      return ay - ax;
    });
    var after = '';
    for (var t = 0; t < seg.length; t++) after += seg[t].uid + '\n';
    if (after === before) return;   // 顺序没变就不动，也不落盘
    for (var i = 0; i < seg.length; i++) state.tracks[b.first + i] = seg[i];
    savePlaylist();
  }

  /* 把一颗红心按当前状态刷成「亮/灭」。按钮可复用（队列行、播放页各一个）。 */
  function paintFav(btn, t) {
    if (!btn) return;
    var on = !!(t && isFav(t.id));
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    var label = on ? '取消喜欢' : '加入我的喜欢';
    btn.setAttribute('aria-label', label);
    btn.title = label;
  }

  /* 红心反馈：填充立即更新，比例 1 → 1.16 → .98 → 1（只作用于图标，不动布局）。 */
  function popHeart(btn) {
    if (!btn) return;
    btn.classList.remove('is-pop');
    void btn.offsetWidth;
    btn.classList.add('is-pop');
    clearTimeout(btn._popT);
    btn._popT = setTimeout(function () { btn.classList.remove('is-pop'); }, 400);
  }

  /* 每个列表内按 uid 去重（跨列表不去重 —— 同一首歌在两个歌单里是合理的）。
   * 保留首次出现的位置，后出现的同 uid 项并入（补齐 pic/author 之类）。 */
  function dedupeWithinLists(tracks) {
    var seen = {};
    var out = [];
    for (var i = 0; i < tracks.length; i++) {
      var t = tracks[i];
      if (!t.uid) t.uid = uidOf(t);
      if (seen[t.uid] !== undefined) { out[seen[t.uid]] = t; continue; }
      seen[t.uid] = out.length;
      out.push(t);
    }
    tracks.length = 0;
    for (var j = 0; j < out.length; j++) tracks.push(out[j]);
  }

  /* 旧数据迁移（幂等）：
   *  · 本地列表 = 严格等于那个固定文件夹（拍板），所以旧数据不再往 local 塞；
   *    一律按原 group 各自成一个导入列表，按首次出现顺序编 1/2/3…
   *  · group 缺失 → "未分类"
   *  · 每个列表内按稳定 id 去重；跨列表不去重
   *  · 已经带 list 字段的数据原样保留，再跑一次不改变结构
   * 返回是否真正改写了曲目（需要回写 playlist.json）。 */
  function migrateLists(tracks, savedLists) {
    var i, t;
    var needsAssign = false;
    for (i = 0; i < tracks.length; i++) {
      if (!String(tracks[i].list || '').trim()) { needsAssign = true; break; }
    }

    /* 「我的喜欢」是固定列表：任何迁移路径下都保证它在，且不可删/不可重命名。
     * 它排在排序函数的第一位（见下），所以这里只需确保存在。 */
    if (needsAssign) {
      var groupToId = {};
      var ordered = [];
      var seq = 0;
      for (i = 0; i < tracks.length; i++) {
        t = tracks[i];
        var list = String(t.list || '').trim();
        if (!list) {
          var g = String(t.group || '').trim() || '未分类';
          if (!groupToId[g]) { seq++; groupToId[g] = { id: 'imp:' + seq, name: g }; ordered.push(groupToId[g]); }
          list = groupToId[g].id;
        }
        t.list = list;
        t.uid = uidOf(t);
      }
      state.lists = [{ id: 'local', name: '本地' }];
      for (i = 0; i < ordered.length; i++) state.lists.push(ordered[i]);
    } else {
      state.lists = [];
      ensureList('local', '本地');
      if (savedLists && savedLists.length) {
        for (i = 0; i < savedLists.length; i++) {
          var s = savedLists[i];
          if (s && s.id && s.id !== 'local') ensureList(String(s.id), String(s.name || s.id));
        }
      }
      for (i = 0; i < tracks.length; i++) {
        t = tracks[i];
        if (t.list && t.list !== 'local') ensureList(t.list, defaultListName(t.list));
        t.uid = uidOf(t);
      }
    }

    dedupeWithinLists(tracks);
    ensureList('fav', '我的喜欢');   // 固定列表，永不缺位
    ensureList('recent', '最近播放');   // 固定列表，永不缺位
    /* 切换条顺序：我的喜欢 → 最近播放 → 本地 → 导入歌单（imp:N 按编号）。 */
    var listRank = function (id) {
      return id === 'fav' ? 0 : (id === 'recent' ? 1 : (id === 'local' ? 2 : 3));
    };
    state.lists.sort(function (a, b) {
      var ra = listRank(a.id), rb = listRank(b.id);
      if (ra !== rb) return ra - rb;
      if (ra === 3) return listNum(a.id) - listNum(b.id);
      return 0;
    });
    return needsAssign;
  }

  /* SDK 是 ES module，可能比本脚本晚落地；宿主没给就走无宿主降级（不留 localStorage） */
  function waitForHana(timeoutMs) {
    return new Promise(function (resolve) {
      if (window.hana) return resolve(true);
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; resolve(false); } }, timeoutMs);
      window.addEventListener('hana-sdk-ready', function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(true);
      });
    });
  }

  /* 首次使用提示：只弹一次。
   * 条件卡得紧：**只有「存储确实读过且读到空」才弹** ——
   * 存储不可用（纯浏览器 / 宿主未就绪 / 测试无头环境）时读不到，就不弹，
   * 否则每次启动都弹一次，那是骚扰不是提示。 */
  /* 首次卡里的「想加歌」那句：位置随布局变（＋ 在长卡下方 / 窄卡与独立窗要经右下角队列）。
   * 卡片打开时填一次；换布局时若卡片还开着也重写（照 refreshEmptyHint 的路子）。 */
  function fillFirstRunAddHint() {
    var el = $('frAddHint');
    if (el) el.textContent = '想加歌：点' + importSpotText() + '，可以用链接、本地文件或文件夹添加。';
  }
  function closeFirstRun(remember) {
    var el = $('firstRun');
    if (el) el.hidden = true;
    if (remember) storeSet(FIRST_RUN_KEY, 1);
    /* cookie 首启提示关掉后，接着弹工具箱提示（避免两弹层同时出现）。 */
    storeRead(RIPPLE_TIP_KEY).then(maybeShowRippleTip);
  }

  /* ---------- 涟漪工具箱首启提示（只弹一次）----------
   * 默认门槛偏克制，首启告知「涟漪可调、入口在左下角」。
   * 只在工具箱**真实可见**的宽窗弹（窄卡里按钮不显示，提示了也找不到）；
   * 存储读不到就不弹（不吃骚扰）；截图模式不弹（保图确定性）。 */
  /* 键名带 -v2：v1 已写过（居中版曾弹过一次），宿主存储有内存缓存，改键名才能重新触发一次。 */
  var RIPPLE_TIP_KEY = 'player-ripple-tip-seen-v2';
  function closeRippleTip(remember) {
    var el = $('rippleTip');
    if (el) el.hidden = true;
    if (remember) storeSet(RIPPLE_TIP_KEY, 1);
  }
  function rippleToolVisible() {
    /* 与 CSS 的 .player[data-layout="wide"] .ripple-tool-btn { display:inline-flex } 对齐。 */
    return player && player.getAttribute('data-layout') === 'wide';
  }
  function maybeShowRippleTip(read) {
    var el = $('rippleTip');
    if (!el || SHOT) return;
    if (!read || read.ok !== true) return;   // 读不到 → 不弹
    if (read.value) return;                  // 已读过 → 不弹
    if ($('firstRun') && !$('firstRun').hidden) return;   // 与 cookie 首启提示错开，不叠弹
    if (!rippleToolVisible()) return;        // 窄卡没有工具箱，不当
    el.hidden = false;
    var ok = $('rippleTipOk');
    if (ok && !ok._bound) { ok._bound = true; ok.addEventListener('click', function () { closeRippleTip(true); }); }
  }

  function maybeShowFirstRun(read) {
    var el = $('firstRun');
    if (!el || SHOT) return;                 // 截图模式不打扰（保持图确定性）
    if (!read || read.ok !== true) return;   // 读不到 → 不弹
    if (read.value) return;                  // 已读过 → 不弹
    fillFirstRunAddHint();                    // 「＋ 在哪」按当前布局落地
    el.hidden = false;
    var ok = $('firstRunOk');
    if (ok && !ok._bound) { ok._bound = true; ok.addEventListener('click', function () { closeFirstRun(true); }); }
  }

  /* ---------- 首次使用的欢迎歌 ----------
   * 罐头拍板：内置一首免费在线曲目，单独放一个歌单「塞壬唱片」，作为首次打开时的欢迎内容。
   * **只走我们自己的在线取源**（go 跳板 + Meting 节点），不随包分发任何媒体资源 ——
   * 所以不涉「打包再分发」的授权问题；歌词/封面/音轨都按常规在线曲目那套懒加载。
   * 触发条件与首次提示同一条纪律：**只在「播放列表确实读到、且确实为空、且没播种过」时**
   * 播一次。存储读不到（宿主未就绪 / 纯浏览器）不播 —— 否则每次启动都补一遍，那是骚扰。
   * 播种成功即打标；删掉歌单或后来清空列表后不再补回；不自动进「我的喜欢」。 */
  var WELCOME_LIST_NAME = '塞壬唱片';
  var WELCOME_TRACK_ID = 'netease:1460626792';
  function welcomeTrack() {
    return {
      id: WELCOME_TRACK_ID,
      name: "Everything's Alright",
      author: '塞壬唱片-MSR / DJ OKAWARI / 澤田かおり',
      url: API + '/widget/api/music/go/1460626792?server=netease',
      mode: '在线',
      dur: 250,
      pic: 'https://p1.music.126.net/C_dc-WuRU4YKJREo4A2Wbw==/109951165115215198.jpg',
      group: WELCOME_LIST_NAME
    };
  }
  function maybeSeedWelcome(read) {
    if (SHOT || !read || read.ok !== true || read.value || state.tracks.length) return Promise.resolve(false);
    return nextImportId(WELCOME_LIST_NAME).then(function (id) {
      state.lists.push({ id: id, name: WELCOME_LIST_NAME });
      saveLists();
      mergeTracks([welcomeTrack()], id);
      savePlaylist();
      storeSet(WELCOME_KEY, 1);
      state.activeList = id;                        // 落到欢迎歌单，首屏就能看到它
      var wt = null;
      for (var i = 0; i < state.tracks.length; i++) {
        if (state.tracks[i].id === WELCOME_TRACK_ID && state.tracks[i].list === id) { wt = state.tracks[i]; break; }
      }
      if (wt && !state.currentUid) state.currentUid = wt.uid;
      renderAll();
      /* 「默认待播放」：把音轨先挂上（不自动出音），点播放键直接能响。 */
      if (wt) loadAudio(wt, 0, false);
      persistNow();
      return true;
    });
  }

  /* ---------- 播放列表：读写都走后端（与工具侧共用 playlist.json） ---------- */
  function loadPlaylist() {
    return apiGetJson(ENDPOINT.playlist).then(function (res) {
      if (!res.ok || !res.body || !Array.isArray(res.body.tracks)) {
        throw new Error('playlist 接口异常 ' + res.status);
      }
      return res.body.tracks.map(normalizeTrack);
    });
  }

  var saveChain = Promise.resolve();
  var playlistBase = null;
  function savePlaylist() {
    libraryEdit++;
    /* detached 曲目（删列表时被豁免、只为播完当前那首的运行时条目）不回写盘：
     * 否则下次启动会按它的 list 把已删列表重建出来。 */
    var payload = { tracks: state.tracks.filter(function (t) { return !t.detached; }).map(toStoredTrack) };
    if (playlistBase) payload.baseTracks = playlistBase;
    playlistBase = JSON.parse(JSON.stringify(payload.tracks));
    saveChain = saveChain.then(function () {
      return apiPostJson(ENDPOINT.playlist, payload).then(function (res) {
        if (!res.ok) console.warn('[player] playlist 写入失败', res.status);
        if (!res.ok) playlistBase = null;
        return res;
      });
    }).catch(function (e) {
      console.warn('[player] playlist 写入异常', e);
      playlistBase = null;
    });
    return saveChain;
  }

  /* 新增放到列表顶部；批量保留传入顺序，不倒序、不移动已有曲目。 */
  function prependTracks(tracks) {
    if (tracks.length) state.tracks = tracks.concat(state.tracks);
  }

  /* 按 uid 合并；已有项只补充信息，真正新增项整批置顶。 */
  function mergeTracks(incoming, listId) {
    var index = Object.create(null), freshIndex = Object.create(null);
    var fresh = [], i;
    for (i = 0; i < state.tracks.length; i++) index[state.tracks[i].uid] = i;
    for (i = 0; i < incoming.length; i++) {
      var t = normalizeTrack(incoming[i]);
      inheritLyricSettings(t);
      t.list = listId;
      t.uid = uidOf(t);
      if (index[t.uid] !== undefined) {
        state.tracks[index[t.uid]] = t;
      } else if (freshIndex[t.uid] !== undefined) {
        fresh[freshIndex[t.uid]] = t;
      } else {
        freshIndex[t.uid] = fresh.length;
        fresh.push(t);
      }
    }
    prependTracks(fresh);
    return fresh.length;
  }

  /* ---------- 元素 ---------- */
  var frame = $('frame');
  var player = $('player');
  var sceneTop = $('sceneTop');
  var queue = $('queue');
  var queueHead = $('queueHead');
  var listTabs = $('listTabs');
  var queueList = $('queueList');
  var lyrics = $('lyrics');
  var lyricWrap = $('lyricWrap');
  var lyricScrim = $('lyricScrim');
  var drawerScrim = $('drawerScrim');
  var seek = $('seek');
  var vol = $('vol');
  var rangePointers = {};
  function rangeHeld(el) {
    return Object.keys(rangePointers).some(function (id) { return rangePointers[id] === el; });
  }
  var toastEl = $('toast');
  var audio = $('audio');

  /* 沉浸工具层：播放态自动隐藏底栏，任一交互立即唤回。两种承载里指针事件的可达性
   * 不同，触发源因此分形态：
   *  · 卡片（body[data-shell="card"]）：指针移出可见面能收到 pointerleave，沿用出窗判据，
   *    窗内静止不隐藏。
   *  · 独立窗口（body[data-shell="window"]）：iframe 铺满原生窗口，指针移出窗口时
   *    pointerleave 不派发；改用「无指针活动」计时——移出后收不到事件本身就是静止证据。
   *    代价：窗内静止不动超过阈值同样隐藏，与涟漪「不动则静」的语义一致。
   * 公开 SDK 没有原生窗口指针进出通知；独立窗口的判据由此绕开那个缺口。 */
  var controls = $('controls');
  var immersivePointerInside = true;
  var immersivePointers = new Set();
  var immersiveKeyboard = false;
  var immersiveHideTimer = 0;
  var immersiveIdleTimer = 0;
  var IMMERSIVE_HIDE_MS = 3000;
  var immersiveFullPlayer = new URLSearchParams(location.search).get('view') !== 'compact';
  var immersiveShellWindow = !!(document.body && document.body.getAttribute('data-shell') === 'window');
  player.setAttribute('data-ete', immersiveFullPlayer ? '1' : '0');

  function searchIsVisible() {
    return !$('searchPage').hidden || player.classList.contains('is-s-leaving');
  }
  function immersiveCandidate() {
    // 长卡下方是常驻队列与主题底栏；只在没有上下分区的播放形态启用底部沉浸。
    return !player.classList.contains('nocover') && state.page === 'play' && !searchIsVisible() &&
      immersiveFullPlayer && player.getAttribute('data-layout') !== 'long' && player.getAttribute('data-layout') !== 'strip';
  }
  function immersiveIsBlocked() {
    var focused = document.activeElement;
    return !state.playing || state.page !== 'play' || state.drawer || searchIsVisible() ||
      immersivePointers.size > 0 || lyricAlign ||
      (volGroup && volGroup.classList.contains('is-open')) ||
      !!player.querySelector('.pop:not([hidden]), .lyric-match:not([hidden]), .first-run:not([hidden])') ||
      (immersiveKeyboard && focused && player.contains(focused) &&
        focused.matches('button, input, [tabindex]'));
  }
  function setControlsHidden(hidden) {
    var value = hidden ? '1' : '0';
    if (player.getAttribute('data-controls-hidden') !== value) player.setAttribute('data-controls-hidden', value);
    controls.inert = hidden;
    if (hidden) controls.setAttribute('aria-hidden', 'true');
    else controls.removeAttribute('aria-hidden');
  }
  function immersiveArmIdle() {
    if (!immersiveShellWindow) return;
    clearTimeout(immersiveIdleTimer);
    immersiveIdleTimer = setTimeout(function () {
      immersiveIdleTimer = 0;
      if (immersiveCandidate() && !immersiveIsBlocked() && !document.hidden &&
          player.getAttribute('data-immersive') === '1') setControlsHidden(true);
      else refreshImmersiveControls();
    }, IMMERSIVE_HIDE_MS);
  }
  function refreshImmersiveControls() {
    var immersive = immersiveCandidate();
    var value = immersive ? '1' : '0';
    if (player.getAttribute('data-immersive') !== value) player.setAttribute('data-immersive', value);
    if (immersiveShellWindow) {
      // 独立窗口：隐藏交给空闲计时；这里只在「不该隐藏」时显示并停表。
      if (!immersive || immersiveIsBlocked() || document.hidden) {
        clearTimeout(immersiveIdleTimer); immersiveIdleTimer = 0;
        setControlsHidden(false);
        return;
      }
      immersiveArmIdle();
      return;
    }
    if (!immersive || immersivePointerInside || immersiveIsBlocked() || document.hidden) {
      clearTimeout(immersiveHideTimer); immersiveHideTimer = 0;
      setControlsHidden(false);
      return;
    }
    if (immersiveHideTimer || player.getAttribute('data-controls-hidden') === '1') return;
    immersiveHideTimer = setTimeout(function () {
      immersiveHideTimer = 0;
      if (!immersivePointerInside && !document.hidden && !immersiveIsBlocked() &&
          player.getAttribute('data-immersive') === '1') setControlsHidden(true);
      else refreshImmersiveControls();
    }, IMMERSIVE_HIDE_MS);
  }
  function wakeImmersiveControls() {
    clearTimeout(immersiveHideTimer); immersiveHideTimer = 0;
    setControlsHidden(false);
    immersiveArmIdle();
  }
  function pointerInViewport(e) {
    return e.clientX >= 0 && e.clientY >= 0 && e.clientX < innerWidth && e.clientY < innerHeight;
  }
  if (immersiveShellWindow) {
    /* 独立窗口：指针一旦不再产生活动，就视同已经离开窗口。 */
    document.addEventListener('pointermove', function () {
      immersiveKeyboard = false; wakeImmersiveControls();
    }, { passive: true });
    document.addEventListener('pointerdown', function (e) {
      immersiveKeyboard = false;
      immersivePointers.add(e.pointerId);
      wakeImmersiveControls();
    }, true);
  } else {
    /* 卡片：判「指针是否离开本可见面」。 */
    document.documentElement.addEventListener('pointerenter', function () {
      immersivePointerInside = true; wakeImmersiveControls();
    });
    document.documentElement.addEventListener('pointerleave', function (e) {
      // 只有顶部的有效坐标可能是宿主 Chrome。全零事件没有可用位置，按 leave 处理。
      var hasPosition = e.clientX !== 0 || e.clientY !== 0;
      if (hasPosition && pointerInViewport(e) && e.clientY < 40) return;
      immersivePointerInside = false; refreshImmersiveControls();
    });
    document.addEventListener('pointermove', function (e) {
      var inside = pointerInViewport(e);
      // 鼠标回到内容区后结束旧的键盘操作保护，否则按钮残留焦点会永久挡住出窗计时。
      var keyboardEnded = inside && immersiveKeyboard;
      if (inside) immersiveKeyboard = false;
      if (inside === immersivePointerInside && !keyboardEnded) return;
      immersivePointerInside = inside;
      if (inside) wakeImmersiveControls(); else refreshImmersiveControls();
    }, { passive: true });
    document.addEventListener('pointerdown', function (e) {
      immersiveKeyboard = false;
      immersivePointerInside = pointerInViewport(e);
      immersivePointers.add(e.pointerId);
      wakeImmersiveControls();
    }, true);
  }
  function endImmersivePointer(e) {
    immersivePointers.delete(e.pointerId);
    if (immersiveShellWindow) wakeImmersiveControls();
    else { immersivePointerInside = pointerInViewport(e); refreshImmersiveControls(); }
  }
  document.addEventListener('pointerup', endImmersivePointer);
  document.addEventListener('pointercancel', endImmersivePointer);
  document.addEventListener('keydown', function () {
    immersiveKeyboard = true; wakeImmersiveControls(); refreshImmersiveControls();
  }, true);
  document.addEventListener('focusin', refreshImmersiveControls);
  document.addEventListener('focusout', function () { queueMicrotask(refreshImmersiveControls); });
  window.addEventListener('focus', function () { wakeImmersiveControls(); refreshImmersiveControls(); });
  window.addEventListener('blur', function () {
    immersivePointers.clear();
    // 焦点变化不能推断鼠标是否在原生窗口里，保留最后一次可确认的边界状态。
    refreshImmersiveControls();
  });
  document.addEventListener('visibilitychange', refreshImmersiveControls);
  window.addEventListener('pagehide', function () { clearTimeout(immersiveHideTimer); clearTimeout(immersiveIdleTimer); });
  // 菜单、歌词校准、音量浮层都有既有显隐入口。仅观察其状态，不另改业务生命周期。
  var immersiveObserver = new MutationObserver(refreshImmersiveControls);
  immersiveObserver.observe(player, {
    attributes: true, attributeFilter: ['class', 'data-playing', 'data-page', 'data-drawer', 'data-layout']
  });
  // 不观察逐字高亮/歌词行的每帧 class 更新，避免装饰动效不断触发控制层检查。
  player.querySelectorAll('.pop, .lyric-match, .first-run, .vol-group, #lyricWrap, #searchPage').forEach(function (el) {
    immersiveObserver.observe(el, { attributes: true, attributeFilter: ['hidden', 'class'] });
  });

  /* ---------- 工具 ---------- */
  function icon(id, cls) {
    return '<svg class="icon ' + (cls || '') + '" aria-hidden="true"><use href="#' + id + '"></use></svg>';
  }
  function fmtTime(s) {
    s = Math.max(0, Math.round(s));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  var sourceQueueUid = ''; // 已删列表的当前曲仅在来源入口临时展示，不写入歌单。
  function visibleTracks() {
    var out = [];
    for (var i = 0; i < state.tracks.length; i++) {
      if (state.tracks[i].list === state.activeList) out.push(state.tracks[i]);
    }
    var sourceTrack = trackByUid(sourceQueueUid);
    if (sourceTrack && sourceTrack.uid === state.currentUid &&
        (sourceTrack.detached || !findList(sourceTrack.list)) &&
        state.activeList === (sourceTrack.mode === '在线' ? 'recent' : 'local') && out.indexOf(sourceTrack) < 0) out.push(sourceTrack);
    return out;
  }
  function trackByUid(uid) {
    if (!uid) return null;
    for (var i = 0; i < state.tracks.length; i++) {
      if (state.tracks[i].uid === uid) return state.tracks[i];
    }
    return null;
  }
  function currentTrack() {
    var t = trackByUid(state.currentUid);
    if (t) return t;
    var vis = visibleTracks();
    return vis[0] || state.tracks[0] || null;
  }
  function currentIndex() {
    var vis = visibleTracks();
    for (var i = 0; i < vis.length; i++) {
      if (vis[i].uid === state.currentUid) return i;
    }
    return -1;
  }
  /* 时长：优先拿真实 <audio> 的（本地/在线都可能比列表里存的准） */
  function trackDuration(t) {
    if (!t) return 0;
    if (t.uid === state.currentUid && isFinite(audio.duration) && audio.duration > 0) return audio.duration;
    return Number(t.dur) > 0 ? Number(t.dur) : 0;
  }
  var toastTimer = 0;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2600);
  }
  /* 真实歌名里会有引号/尖括号，进 innerHTML 前必须转义 */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  /* 封面源：B站图床（*.hdslb.com）有**防盗链** —— 只认空 Referer 或自家域名。
   * 浏览器加载任何子资源都会自动带当前页 Referer，于是 B站封面全被 403
   * （数据没丢，playlist.json 里 pic 有值，只是加载被拒）。
   * 修法：B站图床改走本 App 的同源代理 /widget/api/music/cover（代理内部带
   * bilibili Referer）；其余源（网易云等）原样返回，别多绕。
   * ⚠️ 返回值**不带** surface session，由调用点既有 withSession() 统一贴（对照 msArtwork）。 */
  function coverSrc(pic) {
    var url = String(pic || '').trim();
    if (!url) return '';
    if (!/^https?:\/\//i.test(url)) return url;                     // 只代理 http(s) 绝对地址
    if (url.indexOf(API + '/') === 0 || url.indexOf('/api/apps/') === 0) return url;   // 别双重代理
    var host = '';
    try { host = new URL(url, location.href).hostname; } catch (e) { return url; }
    if (!/(^|\.)hdslb\.com$/i.test(host)) return url;             // 只拦 B站图床，网易云等原样
    return API + '/widget/api/music/cover?url=' + encodeURIComponent(url);
  }
  /* 封面：有 pic 就用在线封面，没有（或加载失败）就露兜底渐变 */
  function coverImage(url) {
    return url ? 'url(' + JSON.stringify(withSession(coverSrc(url))) + '), var(--cover-fallback)' : 'var(--cover-fallback)';
  }
  /* 舞台封面专用：不叠兜底层 —— contain 的留白要让底下的环境色透出来，
   * 而不是盖一块纸（队列行的小封面仍用 coverImage，那里留白小、叠兜底更稳）。 */
  function coverStageImage(url) {
    return url ? 'url(' + JSON.stringify(withSession(coverSrc(url))) + ')' : 'var(--cover-fallback)';
  }
  function coverUrlOnly(url) {
    return url ? 'url(' + JSON.stringify(withSession(coverSrc(url))) + ')' : 'none';
  }

  /* ============================================================
     封面主色调（背景色来源）
     网易式：右列（歌词那侧）铺一层「封面主色调」平色，封面右缘淡出融进去。
     —— 不再用「封面模糊照片」当底（照片里的集中色会被糊成一坨暖块）。
     做法：整图降采样 → 4bit 量化统计 → 取占比最多的色（跳过近中性，
     没有才退回全图最多）。同时算亮度定字色极性 data-ambient。
     封面带 CORS，canvas 取像素不 taint；非 CORS / 解码失败静默退回主题极性。
     ============================================================ */
  var coverAR = 0;             // 封面画幅比（只读自然尺寸，不碰 canvas）
  var coverProbeToken = 0;     // 切歌竞态：过期结果丢弃
  var ambientCache = {};       // pic → { color, polarity }（或 null=失败）
  var ambientPending = {};     // 同一张封面只解码一次；resize 不重复采样
  var stripSampleCount = 0;
  var stagePic = '';           // 当前舞台封面
  var lyricAccentSource = null, lyricAccentState = null;

  function lumOf(c) {
    function ch(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]);
  }

  /* RGB → HSL（h 0~360, s/l 0~1）。 */
  function toHsl(c) {
    var r = c[0] / 255, g = c[1] / 255, b = c[2] / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    var h = 0, s = 0, l = (mx + mn) / 2;
    if (d > 1e-6) {
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0));
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return [h, s, l];
  }
  /* HSL → RGB。 */
  function fromHsl(h, s, l) {
    h = ((h % 360) + 360) % 360;
    function f(n) {
      var k = (n + h / 30) % 12;
      var a = s * Math.min(l, 1 - l);
      return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    }
    return [f(0), f(8), f(4)];
  }
  /* 背景撞色：取主色的互补色相（转 150° 附近，够撞但不髿），
   * 再按极性定亮度 —— 深纱上提亮、浅纱上压深，保证在纱上可读。
   * 输入主色 + 'light'/'dark'（当前极性）。 */
  function accentFrom(color, polarity) {
    var hsl = toHsl(color);
    var h = hsl[0] + 150;                       // 互补偏一点，避开刺眼的纯 180
    var s = Math.max(0.42, Math.min(0.72, hsl[1] * 0.9 + 0.22)); // 保底彩度
    var l = polarity === 'dark' ? 0.72 : 0.40;  // 深纱亮、浅纱暗
    return fromHsl(h, s, l);
  }

  /* ============================================================
     涟漪三层色（bass 光波 / 鼓点等高线 / 镲片小环）
     ------------------------------------------------------------
     设计约束（罐头 2026-10-12）：
       ① 不跟歌词色（--hl-accent）混 —— 每层偏一定色相角，与歌词拉开；
       ② “弱一档” —— 饱和度相比歌词色降一档（更素，不抢镜头）；
       ③ 不被封面环境色吃掉 —— 与背景保持最低对比度。
     做法：以歌词色（同 --hl-accent 的派生 h/s）为基，逐层偏色相 + 降饱和，
     明度从设计基线出发、**仅在必要时**向远端微移，直到与背景对比达标（solveByContrast）。
     为什么不能只固定明度：背景是封面主色，可为任意明度；中调背景上固定明度必撞车
     （实测最弱对比 1.1，等于隐形）。
     ============================================================ */
  var RIPPLE_HUE_OFF = { bass: -30, kick: 16, mid: 34, hat: 60 };   // 色相偏移（度）
  /* 饱和度倍率（“弱一档”）：相对歌词色降一档，但不降成灰 ——
     实测降太狠（0.78）时三层在强饱和背景上会掳成一堆低饱和色，看不清。 */
  var RIPPLE_SAT_MUL = { bass: 0.86, kick: 0.90, mid: 0.92, hat: 0.96 };
  var RIPPLE_LIGHT_BASE = { bass: 0.60, kick: 0.60, mid: 0.61, hat: 0.62 }; // 深底明度基线
  var RIPPLE_DARK_BASE = { bass: 0.42, kick: 0.42, mid: 0.43, hat: 0.44 };  // 浅底明度基线
  /* 与背景的最低对比。细线/细光波要 **4.0** 才真正看得清 ——
     实测 2.2 时「数学及格、肉眼隐形」（罐头 2026-10-12 真机反馈）。 */
  var RIPPLE_MIN_CONTRAST = 4.0;
  /* 对比度（WCAG 相对亮度比）：与 lumOf 同一套系数，避免两处口径不一致。 */
  function contrastOf(a, b) {
    var la = lumOf(a), lb = lumOf(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  /* 解一个明度：从 baseL 向两端对称扩散，取第一个对比达标的 L；
     全都不达标时退而取对比最大者。返回 [r,g,b]。 */
  function solveByContrast(h, s, bg, baseL, floor) {
    floor = floor || RIPPLE_MIN_CONTRAST;
    var best = null;
    for (var d = 0; d <= 200; d += 2) {   // d 单位为 1/100，上限 2.0（可一路扫到两端）
      var dd = d / 100;
      var tries = d === 0 ? [baseL] : [baseL - dd, baseL + dd];
      for (var i = 0; i < tries.length; i++) {
        var L = tries[i];
        if (L < 0.04 || L > 0.96) continue;
        var c = fromHsl(h, s, L);
        if (contrastOf(c, bg) >= floor) { if (!best || dd < best.d) best = { d: dd, c: c }; }
      }
      if (best && best.d <= dd) break;
    }
    if (best) return best.c;
    var fallback = null, fbCt = -1;
    for (var L2 = 4; L2 <= 96; L2 += 2) {
      var c2 = fromHsl(h, s, L2 / 100);
      var ct = contrastOf(c2, bg);
      if (ct > fbCt) { fbCt = ct; fallback = c2; }
    }
    return fallback || fromHsl(h, s, 0.5);
  }
  /* 从「歌词色基」（同一个 h/s 派生源）生成三层色。
     accent = 歌词色（用于反推其 h/s 基），bg = 背景主色，polarity = 'light'/'dark'。 */
  function ripplePalette(accent, bg, polarity) {
    var ahsl = toHsl(accent);
    var dark = polarity !== 'light';
    var out = {};
    var keys = ['bass', 'kick', 'mid', 'hat'];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var h = ahsl[0] + RIPPLE_HUE_OFF[k];
      var s = Math.max(0.28, Math.min(0.85, ahsl[1] * RIPPLE_SAT_MUL[k]));
      var baseL = (dark ? RIPPLE_LIGHT_BASE : RIPPLE_DARK_BASE)[k];
      out[k] = solveByContrast(h, s, bg, baseL, k === 'hat' ? 5.5 : RIPPLE_MIN_CONTRAST);
    }
    return out;
  }
  function rgbStr(c) { return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')'; }
  /* 解析 CSS 计算出的颜色字符串 → [r,g,b]。
   * 主题变量可能是 #rrggbb / rgb(a)() / color-mix 算完的 rgb() 串；
   * 宿主主题文件里也确有 #FFF 这种三位写法（delve 主题），一并认。 */
  function rgbStr2arr(s) {
    if (!s) return null;
    s = String(s).trim();
    var m = s.match(/^#([0-9a-f]{3,8})$/i);
    if (m) {
      var h = m[1];
      if (h.length === 3 || h.length === 4) h = h.replace(/(.)/g, '$1$1');
      if (h.length < 6) return null;
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
    m = s.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
    if (m) return [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3])];
    return null;
  }

  function hueDistance(a, b) {
    var d = Math.abs(a - b) % 360;
    return Math.min(d, 360 - d);
  }
  /* 六区面积相同：24° 内同色的区数最多者为主力，亮度加权破同数平局。
   * 不只转主力色 180°（可能撞到另一支星光）：在整组色相圆的空隙中做 maximin，
   * 最大化与最近星光的距离；同分时优先主力的互补方向。六色最差仍有 30° 空隙。
   * 灰星光没有有效色相；退回主题互补档。明度复用 solveByContrast，不牺牲彩度换灰字。 */
  function lyricAccentFromStars(stars, bg, polarity, theme) {
    var colors = stars && stars.length ? stars : [theme], hues = [], main = 0, bestWeight = -1;
    for (var i = 0; i < colors.length; i++) {
      var hsl = toHsl(colors[i]), weight = lumOf(colors[i]) * 0.1;
      if (hsl[1] > 0.12) hues.push(hsl[0]);
      for (var j = 0; j < colors.length; j++) {
        if (hueDistance(hsl[0], toHsl(colors[j])[0]) < 24) weight += 1 + lumOf(colors[j]) * 0.2;
      }
      if (weight > bestWeight) { main = i; bestWeight = weight; }
    }
    var themeHue = toHsl(theme)[0], preferred = ((hues.length ? toHsl(colors[main])[0] : themeHue) + 180) % 360;
    function nearest(h) {
      var d = 180;
      for (var k = 0; k < hues.length; k++) d = Math.min(d, hueDistance(h, hues[k]));
      return d;
    }
    var choices = [preferred];
    hues.sort(function (a, b) { return a - b; });
    for (i = 0; i < hues.length; i++) choices.push((hues[i] + ((hues[(i + 1) % hues.length] - hues[i] + 360) % 360) / 2) % 360);
    /* 全同色时上面的环隙为零，但 preferred 已是互补色。 */
    choices.sort(function (a, b) { return nearest(b) - nearest(a) || hueDistance(a, preferred) - hueDistance(b, preferred); });
    var hue = choices[0], color = solveByContrast(hue, 0.72, bg, polarity === 'dark' ? 0.72 : 0.36, 4.5);
    var chroma = (Math.max.apply(Math, color) - Math.min.apply(Math, color)) / 255, fallback = !(stars && stars.length) || !hues.length;
    if (chroma < 0.18 || toHsl(color)[1] < 0.4) {
      /* 彩度不足时用主题互补档的偏好重选，但仍守住整组最大色距，不倒退撞色。 */
      preferred = (themeHue + 180) % 360;
      choices.sort(function (a, b) { return nearest(b) - nearest(a) || hueDistance(a, preferred) - hueDistance(b, preferred); });
      hue = choices[0];
      color = solveByContrast(hue, 0.9, bg, polarity === 'dark' ? 0.68 : 0.32, 4.5);
      fallback = true;
    }
    return { color: color, dominant: main, minHueDistance: nearest(toHsl(color)[0]),
      contrast: contrastOf(color, bg), saturation: toHsl(color)[1], fallback: fallback, background: bg };
  }
  function refreshLyricAccent() {
    var cs = getComputedStyle(player), root = getComputedStyle(document.documentElement);
    var theme = rgbStr2arr(cs.getPropertyValue('--hk-accent').trim());
    var themeBg = rgbStr2arr(cs.getPropertyValue('--hk-bg').trim());
    if (!theme || !themeBg) return;
    var res = lyricAccentSource, pol = res && res.color ? res.polarity : themePolarity();
    var bg = themeBg, stars = [], tone = resolveTone();
    if (res && res.color) {
      var veil = rgbStr2arr(root.getPropertyValue(pol === 'dark' ? '--veil-ink' : '--veil-paper').trim());
      /* 与 --lyric-scrim 实际渲染浓度一致（dark 30% / light 26%）。
       * 别用 --veil-*-a —— 那是另一层纱的浓度（42%/34%），比歌词遮罩厚，
       * 算出来的 bg 偏暗 → solveByContrast 选色对比虚高 → 实际渲染掉到 3.6:1。 */
      var alpha = pol === 'dark' ? 0.30 : 0.26;
      bg = res.color.map(function (v, i) { return veil ? veil[i] * alpha + v * (1 - alpha) : v; });
      var spark = res.stripField && res.stripField.spark;
      if (spark) stars = spark[tone].map(rgbStr2arr);
    }
    lyricAccentState = lyricAccentFromStars(stars, bg, pol, theme);
    player.style.setProperty('--ambient-accent', rgbStr(lyricAccentState.color));
    /* --lyric-current 由 CSS 的 data-ambient 两态控制，不再 inline 覆盖。
     * inline style 优先级高于一切 CSS —— 导致极性/主题切换时字色无法跟随。 */
  }

  /* 占比最多的色（4bit/通道量化）。近中性色（灰/黑/白）降权，优先取有彩的：
   * 纯灰底当背景平淡，封面里的彩才是「主色调」的观感来源。 */
  function dominantColor(data, w, h) {
    var buckets = {};
    for (var i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      var r = data[i], g = data[i + 1], b = data[i + 2];
      var key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      var bk = buckets[key] || (buckets[key] = { n: 0, r: 0, g: 0, b: 0 });
      bk.n++; bk.r += r; bk.g += g; bk.b += b;
    }
    var best = null, bestColored = null;
    for (var k in buckets) {
      if (!Object.prototype.hasOwnProperty.call(buckets, k)) continue;
      var x = buckets[k];
      var avg = [Math.round(x.r / x.n), Math.round(x.g / x.n), Math.round(x.b / x.n)];
      var mx = Math.max(avg[0], avg[1], avg[2]), mn = Math.min(avg[0], avg[1], avg[2]);
      var sat = mx === 0 ? 0 : (mx - mn) / mx;
      if (!best || x.n > best.n) best = { n: x.n, c: avg };
      if (sat >= 0.14 && (!bestColored || x.n > bestColored.n)) bestColored = { n: x.n, c: avg };
    }
    return bestColored ? bestColored.c : (best ? best.c : null);
  }

  /* 平面主色下选字色极性：哪种纱（浅纱墨字 / 深纱纸字）在该底色上对比度更高。 */
  function polarityFor(color) {
    var cs = getComputedStyle(document.documentElement);
    function hex(s) {
      var m = /^#([0-9a-f]{6})$/i.exec(String(s).trim());
      if (!m) return null;
      var v = parseInt(m[1], 16);
      return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    }
    function ratio(a, b) {
      var la = lumOf(a), lb = lumOf(b);
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    }
    function over(fg, bg, a) { return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)]; }
    var sets = [
      { key: 'light', veil: hex(cs.getPropertyValue('--veil-paper')), text: hex(cs.getPropertyValue('--on-veil-ink')), a: parseFloat(cs.getPropertyValue('--veil-paper-a')) },
      { key: 'dark', veil: hex(cs.getPropertyValue('--veil-ink')), text: hex(cs.getPropertyValue('--on-veil-paper')), a: parseFloat(cs.getPropertyValue('--veil-ink-a')) }
    ];
    var best = null;
    for (var i = 0; i < sets.length; i++) {
      var s = sets[i];
      if (!s.veil || !s.text || !(s.a > 0)) continue;
      var bg = over(s.veil, color, s.a);
      var ct = ratio(s.text, bg);
      if (!best || ct > best.ct) best = { key: s.key, ct: ct };
    }
    return best ? best.key : (lumOf(color) > 0.45 ? 'light' : 'dark');
  }

  function themePolarity() {
    /* 优先读宿主给的权威深浅（data-appearance），其次主题字面量 light/dark，
     * 再次按真实底色 --hk-surface 算，最后才退系统深浅。
     * data-theme 现在装的是主题 id（midnight / warm-paper …），不再当深浅用；
     * 之前只认字面量 'dark'/'light'，既接不住主题 id、又掉回系统深浅，
     * 于是「系统浅色 + 主题深色」时纱/字挑错极性。 */
    var ap = document.documentElement.getAttribute('data-appearance');
    if (ap === 'dark' || ap === 'light') return ap;
    /* 按实际底色算，排在 data-theme 字面量之前 ——
     * HTML 里有写死的 data-theme="light" 占位，先信它会在真·auto 时把系统深色钉成浅。 */
    try {
      var s = getComputedStyle(document.documentElement).getPropertyValue('--hk-surface').trim();
      var c = rgbStr2arr(s);
      if (c) return lumOf(c) > 0.5 ? 'light' : 'dark';
    } catch (e) { /* 读不到就继续退 */ }
    var t = document.documentElement.getAttribute('data-theme');
    if (t === 'dark' || t === 'light') return t;
    try { return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; }
    catch (e) { return 'light'; }
  }

  /* 把「当前主题深浅」落到 <html data-appearance>，供 CSS 选压在强调色上的字
   * （--hk-on-accent）等。三个分支：
   *   - 宿主主题已生效（主题样式表定义了 --bg）→ 按实际底色 --hk-bg 算（换主题后自动跟上）；
   *   - 主题还没回来、但 URL 有权威值 → 用 HOST_APPEARANCE 垫；
   *   - 真·auto（两者都无）→ 读 --hk-bg（此时 = fallback，本来就按系统深浅切）→ 与 CSS 兜底一致。
   * 总之不用系统深浅去猜宿主主题的深浅；系统深浅只在真·auto 时才该参与。 */
  function syncAppearance() {
    var ap = '';
    try {
      var cs = getComputedStyle(document.documentElement);
      var hasHost = !!cs.getPropertyValue('--bg').trim();
      if (!hasHost && HOST_APPEARANCE) {
        ap = HOST_APPEARANCE;
      } else {
        var c = rgbStr2arr(cs.getPropertyValue('--hk-bg').trim());
        if (c) ap = lumOf(c) > 0.5 ? 'light' : 'dark';
      }
    } catch (e) { /* 读不到就退 URL 值 */ }
    if (!ap) ap = HOST_APPEARANCE;
    if (ap && document.documentElement.getAttribute('data-appearance') !== ap) {
      document.documentElement.setAttribute('data-appearance', ap);
    }
  }

  /* 「悬停抬升」的两档物理得按【真实底色】选，不能猜主题名。
   * 宿主主题 id 有十来个（warm-paper / midnight / high-contrast / delve …），
   * data-theme 只有 light/dark 两种写法，靠名字判会误判。
   * 直接读 --hk-surface（= 控制条 / 队列那层面板色，也是 .player 的底色桥）算相对亮度。
   * .5 不写死 —— 取 [0.5] 附近都给 light（浅纸那一片都在 0.8+，深板岩在 0.06）。 */
  function resolveTone() {
    var raw = '';
    try { raw = getComputedStyle(player).getPropertyValue('--hk-bg').trim(); }
    catch (e) { raw = ''; }
    var c = rgbStr2arr(raw) || (themePolarity() === 'light' ? [252, 250, 245] : [65, 77, 86]);
    return lumOf(c) > 0.5 ? 'light' : 'dark';
  }
  function applyTone() {
    syncAppearance();   // 先把当前主题深浅落到 data-appearance（--hk-on-accent 等要用）
    var tone = resolveTone();
    if (player.getAttribute('data-tone') !== tone) player.setAttribute('data-tone', tone);
    refreshLyricAccent();
  }
  /* 无宿主主题时（走 CSS 的 prefers-color-scheme 兜底），macOS 切深浅不会派主题事件，
   * 得自己听 —— 否则 data-tone 停在启动那一刻，悬停光在浅底上用了深底那套。 */
  try {
    var toneMq = matchMedia('(prefers-color-scheme: dark)');
    var onToneMq = function () { setTimeout(applyTone, 0); };
    if (toneMq.addEventListener) toneMq.addEventListener('change', onToneMq);
    else if (toneMq.addListener) toneMq.addListener(onToneMq);
  } catch (e) { /* 老引擎：不管，启动时那一判已够用 */ }

  /* 无封面 / 取色失败时的三层色：以主题底色（--hk-bg）为背景、主题强调色为基，
     走同一套 ripplePalette（偏色相 + 弱一档 + 对比解算）。
     为什么不让 CSS 兑底：color-mix 只能做明度/饱和差，四层会掳成一堆低饱和灰。 */
  function applyRipplePaletteFallback() {
    var bg = rgbStr2arr(getComputedStyle(player).getPropertyValue('--hk-bg').trim())
      || (themePolarity() === 'light' ? [248, 244, 237] : [52, 66, 75]);
    var accentArr = rgbStr2arr(getComputedStyle(document.documentElement).getPropertyValue('--hk-accent').trim())
      || (themePolarity() === 'light' ? [83, 125, 150] : [201, 154, 175]);
    var pol = lumOf(bg) > 0.5 ? 'light' : 'dark';
    /* 主题强调色是主色，不一定是「背景撞色」；无封面时用它派生即可（相移后仍分得开）。 */
    var pal = ripplePalette(accentArr, bg, pol);
    player.style.setProperty('--rl-bass', rgbStr(pal.bass));
    player.style.setProperty('--rl-kick', rgbStr(pal.kick));
    player.style.setProperty('--rl-mid', rgbStr(pal.mid));
    player.style.setProperty('--rl-hat', rgbStr(pal.hat));
  }

  function applyAmbient(res) {
    lyricAccentSource = res || null;
    ['light', 'dark'].forEach(function (tone) {
      if (res && res.stripField) player.style.setProperty('--strip-field-' + tone, res.stripField[tone]);
      else player.style.removeProperty('--strip-field-' + tone);
      ['glow'].forEach(function (layer) {
        var value = res && res.stripField && res.stripField[layer];
        if (value) player.style.setProperty('--strip-' + layer + '-' + tone, value[tone]);
        else player.style.removeProperty('--strip-' + layer + '-' + tone);
      });
      for (var i = 0; i < 6; i++) {
        var spark = res && res.stripField && res.stripField.spark;
        if (spark) player.style.setProperty('--strip-star-' + i + '-' + tone, spark[tone][i]);
        else player.style.removeProperty('--strip-star-' + i + '-' + tone);
      }
    });
    player.setAttribute('data-strip-ambient', res && res.stripField ? '1' : '0');
    syncStripAmbient();
    if (!res || !res.color) {
      /* 取色失败 / 无封面：撤掉主色底，退回主题纸面；字色跟主题。
         但涟漪三层色仍要算（用主题底色当背景）—— 否则交给 CSS 兑底
         （--hk-accent 混 --hk-surface）会把四层混成一堆低饱和灰，分不出来。 */
      player.style.removeProperty('--ambient-color');
      player.classList.remove('ambient-ok');
      refreshLyricAccent();
      player.setAttribute('data-ambient', player.classList.contains('nocover') ? 'none' : themePolarity());
      applyRipplePaletteFallback();
      if (rippleHandle) rippleHandle.refreshPalette();
      return;
    }
    player.style.setProperty('--ambient-color', rgbStr(res.color));
    /* 横条与竖卡共用：从星光六区的主力/整组色相空隙求撞色，再按纱上对比解明度。 */
    refreshLyricAccent();
    var accent = lyricAccentState.color;
    /* 涟漪三层色：以歌词色为基逐层偏色相 + 降饱和（弱一档），明度解算保证不被背景吃掉。 */
    var pal = ripplePalette(accent, res.color, res.polarity);
    player.style.setProperty('--rl-bass', rgbStr(pal.bass));
    player.style.setProperty('--rl-kick', rgbStr(pal.kick));
    player.style.setProperty('--rl-mid', rgbStr(pal.mid));
    player.style.setProperty('--rl-hat', rgbStr(pal.hat));
    player.classList.add('ambient-ok');
    player.setAttribute('data-ambient', res.polarity);
    /* 涟漪三层色已变：让 canvas 重读（它只观察自身尺寸与 body class，不会自己跟）。 */
    if (rippleHandle) rippleHandle.refreshPalette();
  }

  /* 取色还没回来时的临时态：先按主题极性亮字，出结果再校正 */
  function applyAmbientPending() {
    lyricAccentSource = null;
    refreshLyricAccent();
    /* 换封面先撤下旧横条色场；异步取色完成前只用主题兜底，不能串到上一首。 */
    ['light', 'dark'].forEach(function (tone) {
      ['field', 'glow'].forEach(function (layer) { player.style.removeProperty('--strip-' + layer + '-' + tone); });
      for (var i = 0; i < 6; i++) player.style.removeProperty('--strip-star-' + i + '-' + tone);
    });
    player.setAttribute('data-strip-ambient', '0');
    syncStripAmbient();
    if (!player.classList.contains('nocover')) player.setAttribute('data-ambient', themePolarity());
  }

  /* 取色用小图：网易云封面支持 ?param=100y100（约 25KB），省流量也快。
   * B站图床走的是本 App 同源代理（coverSrc）—— 代理 URL 里没有 .music.126.net，
   * 所以 param 不会被误加；同源后 getImageData 也必然不 taint。 */
  function ambientUrl(url) {
    var u = withSession(coverSrc(url));
    if (/\.music\.126\.net/.test(u) && u.indexOf('param=') < 0) {
      u += (u.indexOf('?') > -1 ? '&' : '?') + 'param=100y100';
    }
    return u;
  }

  /* 取封面主色调（与画幅探测分开：非 CORS 封面也要量得出画幅） */
  function probeAmbient(pic, token) {
    if (Object.prototype.hasOwnProperty.call(ambientCache, pic)) {
      applyAmbient(ambientCache[pic]);
      return;
    }
    if (Object.prototype.hasOwnProperty.call(ambientPending, pic)) { ambientPending[pic] = token; return; }
    ambientPending[pic] = token;
    var img = new Image();
    var settled = false;
    function done(res) {
      if (settled) return;
      settled = true;
      ambientCache[pic] = res || null;
      var latest = ambientPending[pic];
      delete ambientPending[pic];
      if (latest !== coverProbeToken) return;
      applyAmbient(res);
    }
    img.crossOrigin = 'anonymous';
    img.onload = function () {
      try {
        var SW = 40, SH = 40;
        var cv = document.createElement('canvas');
        cv.width = SW; cv.height = SH;
        var ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0, SW, SH);
        var data = ctx.getImageData(0, 0, SW, SH).data;
        var color = dominantColor(data, SW, SH);
        var field = stripColorField(data, SW, SH);
        done(color ? { color: color, polarity: polarityFor(color), stripField: field } : null);
      } catch (e) {
        /* 非 CORS 封面 / 解码失败 / getImageData 抛 SecurityError → 静默退回 */
        done(null);
      }
    };
    img.onerror = function () { done(null); };
    img.src = ambientUrl(pic);
  }

  /* 六个空间分区各自保留代表色。仅封面解码时生成，两套明度供宿主主题切换，
   * 播放和 resize 只改变裁切/布局，不重新拉伸色场或再读像素。 */
  function stripColorField(data, w, h) {
    var colors = [], brightColors = [], x, y, col, row;
    for (row = 0; row < 2; row++) for (col = 0; col < 3; col++) {
      var pixels = [];
      for (y = Math.floor(row * h / 2); y < Math.floor((row + 1) * h / 2); y++) {
        for (x = Math.floor(col * w / 3); x < Math.floor((col + 1) * w / 3); x++) {
          var at = (y * w + x) * 4;
          pixels.push(data[at], data[at + 1], data[at + 2], data[at + 3]);
        }
      }
      colors.push(toHsl(dominantColor(pixels, pixels.length / 4, 1) || [128, 128, 128]));
      /* 同一份六区像素挑较亮的有色样本，再复用 dominantColor；不解码/采样第二次。
       * 白字和灰高光不拿来替代封面色。暗封面仍保留它自己的色相。 */
      var candidates = [], brightPixels = [], k;
      for (k = 0; k < pixels.length; k += 4) {
        var rgb = [pixels[k], pixels[k + 1], pixels[k + 2]], hsl = toHsl(rgb);
        if (pixels[k + 3] > 128 && hsl[1] > .12 && hsl[2] < .94) {
          candidates.push({ rgb: rgb, score: hsl[2] + hsl[1] * .12 });
        }
      }
      candidates.sort(function (a, b) { return b.score - a.score; });
      for (k = 0; k < Math.ceil(candidates.length * .3); k++) {
        brightPixels.push(candidates[k].rgb[0], candidates[k].rgb[1], candidates[k].rgb[2], 255);
      }
      brightColors.push(brightPixels.length ? toHsl(dominantColor(brightPixels, brightPixels.length / 4, 1)) : colors[colors.length - 1]);
    }
    stripSampleCount++;
    var fields = { glow: {}, spark: {} };
    ['light', 'dark'].forEach(function (tone) {
      var light = tone === 'light';
      /* 底色逐字恢复 1003131718 的色场，满进度合成在 CSS 常驻呈现。 */
      fields[tone] = colors.map(function (c, i) {
        var color = rgbStr(fromHsl(c[0], c[1], light ? .79 : .24));
        return 'radial-gradient(ellipse at ' + ((i % 3) * 50) + '% ' + (i < 3 ? '0' : '100') + '%, ' + color + ', transparent 68%)';
      }).reverse().join(',') + ',linear-gradient(' + rgbStr(fromHsl(colors[0][0], colors[0][1], light ? .83 : .22)) + ', ' + rgbStr(fromHsl(colors[5][0], colors[5][1], light ? .83 : .22)) + ')';
      fields.spark[tone] = brightColors.map(function (c) {
        return rgbStr(fromHsl(c[0], Math.min(1, c[1] * 1.15), Math.max(light ? .48 : .62, Math.min(.78, c[2]))));
      });
      fields.glow[tone] = brightColors.map(function (c, i) {
        return 'radial-gradient(ellipse 22% 90% at ' + (8 + i * 17) + '% ' + (i % 2 ? '88' : '12') + '%, ' + fields.spark[tone][i] + ', transparent 80%)';
      }).join(',');
    });
    return fields;
  }

  /* 舞台指标（纯呈现）：长卡背景只在上方播放区，其余形态贯通到底栏。
   * 封面宽度 = 背景高 × 画幅比；阅读列只跟窗口宽走，不依赖封面画幅。
   * 过渡：封面右缘用 --seam 羽化，薄纱在阅读列起点变满；共用 --band 带宽。 */
  function updateStageMetrics() {
    var sceneEl = $('scene');
    if (!sceneEl) return;
    if (isStrip()) { if (stagePic) probeAmbient(stagePic, coverProbeToken); return; }
    var backdrop = $('playerBackdrop');
    // 共用同一份背景与封面，跟随所属容器裁切；拖分区时不需另算背景高度。
    var backdropHost = player.getAttribute('data-layout') === 'long' ? sceneEl : player;
    if (backdrop.parentNode !== backdropHost) backdropHost.prepend(backdrop);
    var w = sceneEl.clientWidth;
    var h = backdrop.clientHeight;
    if (!(w > 0) || !(h > 0)) return;
    var ar = coverAR > 0 ? coverAR : 1;
    var coverW = Math.max(96, h * ar);
    /* 带宽：跟舞台宽走，夹在 120~220 */
    var band = Math.max(120, Math.min(220, w * 0.19));
    /* 接缝：淡出带末端（seam+band/2）必须收在封面右缘内 —— 否则封面 mask 走到
     * 元素边界还没淡完，就会被硬切一刀（那条接缝）。留 8px 余量，末端落在封面宽
     * 的 ~94% 处（与高手做法一致：淡出在封面内部就结束，末尾一段全透）。 */
    var seam = coverW - band * 0.5 - 8;
    /* 竖图的淡出仍须在图片内部结束；阅读列不再依赖这条接缝。 */
    seam = Math.max(0, Math.min(seam, w * 0.58));
    /* 定稿阅读列：大卡 52%，长/方卡 38%；最终字号仍由实际阅读区计算。 */
    var contentX;
    if (player.getAttribute('data-layout') === 'wide') {
      contentX = w * 0.52;
      contentX = Math.min(contentX, w - 210);
    } else {
      // 卡片同样不跟横图变窄，保留约六成可读宽度。
      contentX = w * 0.38;
    }
    player.style.setProperty('--cover-w', Math.round(coverW) + 'px');
    player.style.setProperty('--seam', Math.round(seam) + 'px');
    player.style.setProperty('--band', Math.round(band) + 'px');
    player.style.setProperty('--content-x', Math.round(contentX) + 'px');
    var hostTextSize = parseFloat(getComputedStyle(player).getPropertyValue('--lyric-reading-size')) || 15;
    var wideTitle = player.getAttribute('data-layout') === 'wide';
    // 主标题高于队列歌单名（15px）；大卡在上一轮20px基础上加2px。
    var titleMax = hostTextSize + (wideTitle ? 7 : 3);
    var titleMin = hostTextSize + (wideTitle ? 5 : 3);
    player.style.setProperty('--track-title-size', Math.min(titleMax, Math.max(titleMin, sceneEl.clientHeight * .07), Math.max(titleMin, (w - contentX - 20) * .14)) + 'px');
    if (stagePic) probeAmbient(stagePic, coverProbeToken);
    measureLyricTop();
  }
  /* 歌词阅读列必须从标题块下方开始，否则歌名/歌手/元信息会与歌词行叠字。
   * 标题块高度随歌名行数与 meta 有无变化，所以量而不是写死。 */
  function measureLyricTop() {
    var sceneEl = $('scene');
    if (!sceneEl) return;
    var host = sceneTop;
    if (!host || host.offsetParent === null) return;
    var hb = host.getBoundingClientRect();
    var sb = sceneEl.getBoundingClientRect();
    var gap = 10;
    var top = Math.max(44, Math.round(hb.bottom - sb.top + gap));
    player.style.setProperty('--lyric-top', top + 'px');
    // 拖长卡分隔线时至少留一块可读区域，队列仍有自己的滚动空间。
    if (player.getAttribute('data-layout') === 'long') {
      var available = $('stage').clientHeight;
      player.style.setProperty('--lyric-scene-min', Math.max(0, Math.min(available - 100, top + 128)) + 'px');
    } else player.style.removeProperty('--lyric-scene-min');
  }
  function probeCover(pic) {
    var token = ++coverProbeToken;
    if (!pic) {
      coverAR = 0;
      applyAmbient(null);
      updateStageMetrics();
      return;
    }
    applyAmbientPending();
    /* 画幅比例：只读 Image 自然尺寸 —— 绝不碰 canvas（非 CORS 封面也要量得出来） */
    var img = new Image();
    img.onload = function () {
      if (token !== coverProbeToken) return;
      coverAR = img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 0;
      updateStageMetrics();   /* 尺寸齐了再由它触发取色（带可见右缘比例） */
    };
    img.onerror = function () {
      if (token !== coverProbeToken) return;
      coverAR = 0;
      updateStageMetrics();
    };
    img.src = withSession(coverSrc(pic));
  }
  /* 队列封面懒加载：超长歌单（900+ 首）不能一渲染就给每行赋 background-image ——
   * 那会让浏览器立刻请求/解码上千张封面。只在行进入滚动容器（queueList 自身就是
   * overflow-y 滚动容器）视口附近才赋值。没有 IntersectionObserver 时退回全量赋值。
   * 重渲染前 reset 断开旧观察器；cover 变化时 applyCovers 会对当前可见行立刻更新。 */
  var queueCoverObserver = null;
  var queueCoverVisible = new Set();
  var QUEUE_COVER_MARGIN = '200px 0px';

  function applyRowCover(el) {
    var row = el && el.closest ? el.closest('.q-row') : null;
    var tr = row ? trackByUid(row.getAttribute('data-uid')) : null;
    var img = coverImage(tr ? (tr.pic || '') : '');
    if (el._hanakoCoverImg !== img) {
      el._hanakoCoverImg = img;
      el.style.backgroundImage = img;
    }
  }
  function resetQueueCoverObserver() {
    if (queueCoverObserver) queueCoverObserver.disconnect();
    queueCoverVisible.clear();
  }
  function ensureQueueCoverObserver() {
    if (!window.IntersectionObserver) return null;
    if (queueCoverObserver) return queueCoverObserver;
    queueCoverObserver = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i], el = entry.target;
        if (entry.isIntersecting) {
          queueCoverVisible.add(el);
          applyRowCover(el);
        } else {
          queueCoverVisible.delete(el);
        }
      }
    }, { root: queueList, rootMargin: QUEUE_COVER_MARGIN });
    return queueCoverObserver;
  }
  function applyCovers() {
    var t = currentTrack();
    var pic = t && t.pic ? t.pic : '';
    stagePic = pic;
    /* 呈现层标记：无封面时走「纸面留白」兜底（只切 CSS 变量，不动业务） */
    player.classList.toggle('nocover', !pic);
    $('cover').style.backgroundImage = coverStageImage(pic);
    $('stripCover').style.backgroundImage = coverImage(pic);
    /* 晕开层：同一张封面的模糊放大副本（取色失败时的兜底） */
    $('coverHaze').style.backgroundImage = coverUrlOnly(pic);
    probeCover(pic);
    var obs = ensureQueueCoverObserver();
    if (!obs) {
      var allRows = queueList.querySelectorAll('.q-row');
      for (var ai = 0; ai < allRows.length; ai++) {
        var allTr = trackByUid(allRows[ai].getAttribute('data-uid'));
        var allEl = allRows[ai].querySelector('.q-cover');
        if (allEl && allTr) allEl.style.backgroundImage = coverImage(allTr.pic || '');
      }
      return;
    }
    queueCoverVisible.forEach(function (el) {
      if (el.isConnected) applyRowCover(el);
    });
    var rows = queueList.querySelectorAll('.q-row .q-cover');
    for (var i = 0; i < rows.length; i++) {
      if (!rows[i]._hanakoCoverObserved) {
        rows[i]._hanakoCoverObserved = true;
        obs.observe(rows[i]);
      }
    }
  }

  /* ============================================================
     渲染
     ============================================================ */
  /* 元信息行（罐头指定）：来源 = 这首歌所属歌单名，格式「来源·<歌单名>」，
   * 用间隔点。本地列表 →「来源·本地」。不再吃 group（v1 遗留），也不再显示专辑
   * （后端无此字段，硬留只会多一个空标签）。 */
  function metaLine(t) {
    return '来源·' + sourceName(t);
  }

  /* 控制条曲目信息（宽窗专属）：同步搜索返回封面、歌名与歌手；没曲目就清空。 */
  function setCtlTrack(t) {
    setSearchCover(t);
    var copy = $('ctlTitle');
    if (!copy) return;
    var nameEl = $('ctlTitleText'), artistEl = $('ctlArtist');
    if (nameEl) nameEl.textContent = t ? (t.title || '') : '';
    if (artistEl) artistEl.textContent = t ? (t.author || '') : '';
    copy.title = t ? ((t.title || '') + (t.author ? ' · ' + t.author : '')) : '';
  }
  /* 切歌时给曲目信息一次「从下方 5px 回位」的入场（只作用于文字）。 */
  function flashCtlTrack() {
    var box = $('controls');
    if (!box) return;
    box.classList.remove('is-changing');
    void box.offsetWidth;
    box.classList.add('is-changing');
    clearTimeout(flashCtlTrack._t);
    flashCtlTrack._t = setTimeout(function () { box.classList.remove('is-changing'); }, 320);
  }

  /* 歌手名行：舞台上的歌手名同时是「搜这位歌手」的入口（三种布局都能开搜索页）。
   * actionable=false 时只当一行字看（无曲目时的引导语 / 拿不到歌手），禁用点击并隐去搜索字形。 */
  function setArtistLine(text, actionable) {
    var btn = $('trackArtist');
    if (!btn) return;
    var name = $('trackArtistName');
    if (name) name.textContent = text || '';
    btn.hidden = !text;
    btn.disabled = !actionable;
    var label = actionable ? ('搜索歌手：' + text) : '';
    btn.title = label;
    if (actionable) btn.setAttribute('aria-label', label);
    else btn.removeAttribute('aria-label');
  }

  /* 「＋ 在哪」的位置短语（随布局变）：＋ 住在队列面板头部（#importBtn），而队列在三种布局里
   * 位置不同 —— 长卡常驻在下方、窄卡是独立一页、独立窗是右侧抽屉。
   * 空列表引导语与首次欢迎卡共用这一份，避免两处口径漂移。 */
  function importSpotText() {
    return player.getAttribute('data-layout') === 'long' ? '下方播放列表里的 ＋' : '右下角队列里的 ＋';
  }

  /* 空列表时的引导语：把位置短语拼成一句（＋ 的方位随布局变）。 */
  function emptyImportHint() {
    return '点' + importSpotText() + ' 添加';
  }

  /* 换布局（长卡/窄卡/独立窗）后 ＋ 的位置跟着变，空列表引导语要重写。 */
  function refreshEmptyHint() {
    if (currentTrack()) return;
    setArtistLine(emptyImportHint(), false);
  }

  function setTrackEntry(el, label) {
    if (label) {
      el.setAttribute('role', 'button');
      el.setAttribute('tabindex', '0');
      el.setAttribute('aria-label', label);
    } else {
      el.removeAttribute('role'); el.removeAttribute('tabindex'); el.removeAttribute('aria-label');
    }
  }
  function openSongSearch() {
    var t = currentTrack();
    if (!t) return;
    searchInput.value = t.title;
    searchScope = 'song'; renderSearchScope();
    openSearch(); doSearch();
  }
  function openTrackSource() {
    var t = currentTrack();
    if (!t) return;
    var list = listOf(t), target = t;
    if (!findList(list) || t.detached) {
      // 列表已删：优先使用仍在库里的同曲副本（在线曲通常在最近播放）。
      target = state.tracks.filter(function (x) { return x.id === t.id && !x.detached && findList(x.list); })[0];
      list = target ? target.list : (t.mode === '在线' ? 'recent' : 'local');
    }
    sourceQueueUid = target ? '' : t.uid;
    if (list === 'recent') resortRecent();   // 从播放页跳进来也算「切进列表」
    state.activeList = list;
    queueSearchQuery = ''; queueSearchOpen = false;
    renderQueue();
    var layout = player.getAttribute('data-layout');
    if (layout === 'compact') setCompactPage('queue');
    else if (layout === 'wide') setDrawer(true);
    centerCurrentInQueue(target ? target.uid : t.uid);
    persistState();
  }
  function bindTrackEntry(id, action) {
    var el = $(id);
    el.addEventListener('click', function (e) { e.stopPropagation(); if (currentTrack()) action(); });
    el.addEventListener('keydown', function (e) {
      if (currentTrack() && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault(); e.stopPropagation(); action();
      }
    });
  }
  bindTrackEntry('trackTitle', openSongSearch);
  bindTrackEntry('trackMeta', openTrackSource);

  function renderTrack() {
    var t = currentTrack();
    var favBtn = $('stageFavBtn');
    var favTextBtn = $('favBtn');
    /* 播放页红心是空标签（只有外壳），图标得自己塞（只塞一次）。 */
    if (favBtn && !favBtn.querySelector('use')) favBtn.innerHTML = icon('i-heart');
    setTrackEntry($('trackTitle'), t ? '搜索这首歌：' + t.title : '');
    setTrackEntry($('trackMeta'), t ? '打开来源歌单：' + sourceName(t) : '');
    if (!t) {
      $('trackTitle').textContent = '还没有曲目';
      $('trackTitle').removeAttribute('title');
      setArtistLine(emptyImportHint(), false);
      $('trackMeta').textContent = '';
      setCtlTrack(null);
      lyricState = 'idle'; renderAsk();
      paintFav(favBtn, null);
      paintFav(favTextBtn, null);
      if (favBtn) favBtn.hidden = true;   // 没曲目可喜欢，不留孤零零一颗心
      seek.max = '0';
      $('durTime').textContent = '--:--';
      applyCovers();
      syncMediaSession();
      renderStrip();
      return;
    }
    $('trackTitle').textContent = t.title;
    $('trackTitle').title = t.title;
    /* 副标题只放真歌手：拿不到就留空省略，不把来源/分组冒充歌手（R3）。
     * 有歌手时它同时是「搜这位歌手」的入口。 */
    setArtistLine(t.author || '', !!t.author);
    $('trackMeta').textContent = metaLine(t);
    setCtlTrack(t);
    paintFav(favBtn, t);
    paintFav(favTextBtn, t);
    if (favBtn) favBtn.hidden = false;
    var d = trackDuration(t);
    seek.max = String(d || 0);
    $('durTime').textContent = d ? fmtTime(d) : '--:--';
    applyCovers();
    measureLyricTop();
    syncMediaSession();
    renderStrip();
  }

  /* 歌单切换条的溢出处理：原生横向滚 + 两侧按需渐隐 + 当前项跟随。
   * 为什么不能只靠 overflow-x：滚动条藏了，用户看不出「后面还有」。
   * 为什么不能每次重渲染都把当前项滚进来：点心/移出也会重渲染，那会抢走用户手动滚的位置；
   * 所以只在「激活项真的换了」时才滚（lastActiveTabId 比对）。 */
  var lastActiveTabId = null;
  var TAB_PAD = 14;   // 与 .list-tabs 左右 padding 一致，改 CSS 要同步
  function updateTabFade() {
    if (!listTabs) return;
    var max = listTabs.scrollWidth - listTabs.clientWidth;
    var over = max > 1;
    listTabs.classList.toggle('is-scroll-l', over && listTabs.scrollLeft > 1);
    listTabs.classList.toggle('is-scroll-r', over && listTabs.scrollLeft < max - 1);
  }
  function ensureTabVisible(tab) {
    if (!tab || !listTabs) return;
    var sl = listTabs.scrollLeft, vw = listTabs.clientWidth;
    var l = tab.offsetLeft, r = l + tab.offsetWidth;
    if (l < sl + TAB_PAD) listTabs.scrollLeft = Math.max(0, l - TAB_PAD);
    else if (r > sl + vw - TAB_PAD) listTabs.scrollLeft = r - vw + TAB_PAD;
    updateTabFade();
  }
  function renderListTabs() {
    if (!listTabs) return;
    var html = '';
    for (var i = 0; i < state.lists.length; i++) {
      var l = state.lists[i];
      var label = listDisplayName(l);
      var active = l.id === state.activeList;
      html += '<button class="list-tab' + (active ? ' is-active' : '') + '" id="listTab' + i + '" type="button" role="tab"' +
        ' aria-selected="' + (active ? 'true' : 'false') + '" data-list="' + esc(l.id) + '"' +
        ' aria-keyshortcuts="Alt+Shift+ArrowLeft Alt+Shift+ArrowRight" aria-description="长按拖动排序" title="' + esc(l.name || label) + '">' + esc(label) + '</button>';
    }
    listTabs.innerHTML = html;
    if (state.activeList !== lastActiveTabId) {
      lastActiveTabId = state.activeList;
      ensureTabVisible(listTabs.querySelector('.list-tab.is-active'));
    }
    updateTabFade();
  }

  /* 列表空时的安静引导（不是空白） */
  function emptyGuide() {
    if (state.activeList === 'fav') {
      return '<li class="q-empty q-guide">' +
        '<p class="q-guide-text">还没有喜欢的歌</p>' +
        '<p class="q-guide-hint">在队列或播放页点亮红心，就会收到这里</p>' +
        '</li>';
    }
    if (state.activeList === 'recent') {
      return '<li class="q-empty q-guide">' +
        '<p class="q-guide-text">还没有播放记录</p>' +
        '<p class="q-guide-hint">播放过的歌会自动收在这里，最近的在最前</p>' +
        '</li>';
    }
    if (state.activeList === 'local') {
      if (!state.localDir) {
        return '<li class="q-empty q-guide">' +
          '<p class="q-guide-text">还没有选择本地文件夹</p>' +
          '<button class="q-guide-btn" id="localPickBtn" type="button">' +
            icon('i-folder', 'icon-sm') + '<span>选择文件夹</span>' +
          '</button>' +
          '</li>';
      }
      return '<li class="q-empty q-guide">' +
        '<p class="q-guide-text">这个文件夹里还没有音频文件</p>' +
        '<button class="q-guide-btn" id="localRescanBtn" type="button">' +
          icon('i-repeat', 'icon-sm') + '<span>重新扫描</span>' +
        '</button>' +
        '</li>';
    }
    return '<li class="q-empty">这个歌单还没有曲目</li>';
  }

  var queueSearchOpen = false;
  var queueSearchQuery = '';
  var queueSearchList = '';

  function queueSearchText(text) {
    return String(text || '').normalize('NFKC').toLowerCase().trim();
  }
  function filteredQueueTracks(tracks) {
    var query = queueSearchText(queueSearchQuery);
    if (!query) return tracks;
    var words = query.split(/\s+/);
    return tracks.filter(function (t) {
      var text = queueSearchText(t.title + ' ' + (t.author || ''));
      return words.every(function (word) { return text.indexOf(word) !== -1; });
    });
  }
  function syncQueueSearch() {
    $('queueSearch').hidden = !queueSearchOpen;
    $('queueSearchBtn').setAttribute('aria-expanded', queueSearchOpen ? 'true' : 'false');
    $('queueSearchInput').value = queueSearchQuery;
    $('queueSearchClear').hidden = !queueSearchQuery;
  }
  function setQueueSearchOpen(open) {
    queueSearchOpen = open;
    if (!open) queueSearchQuery = '';
    closePops();
    renderQueue();
    if (open) $('queueSearchInput').focus();
    else $('queueSearchBtn').focus();
  }
  $('queueSearchBtn').addEventListener('click', function () { setQueueSearchOpen(!queueSearchOpen); });
  $('queueSearchInput').addEventListener('input', function () {
    queueSearchQuery = this.value;
    closePops();
    renderQueue();
    queueList.scrollTop = 0;
  });
  $('queueSearchClear').addEventListener('click', function () {
    queueSearchQuery = '';
    renderQueue();
    $('queueSearchInput').focus();
  });
  $('queueSearchInput').addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    if (e.isComposing) return;
    e.preventDefault();
    if (queueSearchQuery) {
      queueSearchQuery = '';
      renderQueue();
    } else setQueueSearchOpen(false);
  });

  function renderQueue() {
    if (reorderGesture && reorderGesture.armed) {
      if (state.activeList !== reorderGesture.list) cancelReorder(false);
      else {
        // 播放与元数据可以更新；握住的 DOM 和几何在落位之前保留。
        queueList.querySelectorAll('.q-row').forEach(function (row) {
          row.classList.toggle('is-current', row.getAttribute('data-uid') === state.currentUid);
        });
        return;
      }
    }
    var focused = document.activeElement;
    var focusedRow = focused && focused.closest && focused.closest('.q-hit') ? focused.closest('.q-row') : null;
    var focusedTab = focused && focused.closest ? focused.closest('.list-tab') : null;
    var focusUid = focusedRow ? focusedRow.getAttribute('data-uid') : null;
    var focusList = focusedTab ? focusedTab.getAttribute('data-list') : null;
    if (queueSearchList !== state.activeList) {
      queueSearchList = state.activeList;
      queueSearchOpen = false;
      queueSearchQuery = '';
    }
    syncQueueSearch();
    renderListTabs();
    var all = visibleTracks();
    var vis = filteredQueueTracks(all);
    var html = '';
    for (var i = 0; i < vis.length; i++) {
      var t = vis[i];
      var cur = t.uid === state.currentUid;
      html += '<li class="q-row' + (cur ? ' is-current' : '') + '" id="qRow' + i + '" data-id="' + esc(t.id) + '" data-uid="' + esc(t.uid) + '">' +
        '<button class="q-hit" id="qHit' + i + '" type="button"' +
          (state.activeList !== 'recent' && !queueSearchText(queueSearchQuery) ? ' aria-keyshortcuts="Alt+Shift+ArrowUp Alt+Shift+ArrowDown" aria-description="长按拖动排序"' : (queueSearchText(queueSearchQuery) ? ' aria-description="清空搜索后可拖动排序"' : '')) +
          ' title="' + esc(t.title + (t.artist ? ' — ' + t.artist : '')) + '">' +
          '<span class="q-cover"></span>' +
          '<span class="q-meta">' +
            '<span class="q-title">' + esc(t.title) + (t.raw && t.raw.catalogPending ? '<span class="q-pending">待确认</span>' : '') + '</span>' +
            /* 队列第二行：有歌手显歌手，没有就留空（不让 group 再冒充） */
            '<span class="q-artist">' + esc(t.author || '') + '</span>' +
          '</span>' +
          /* SVG 描边保持原样；缩放交给 HTML 外层，避免 SVG path 动画每帧触发布局。 */
          '<span class="q-eq" aria-hidden="true">' +
            '<span><svg viewBox="0 0 24 24"><path d="M6.5 9.5v9"/></svg></span>' +
            '<span><svg viewBox="0 0 24 24"><path d="M12 5.5v13"/></svg></span>' +
            '<span><svg viewBox="0 0 24 24"><path d="M17.5 11.5v7"/></svg></span>' +
          '</span>' +
          '<span class="q-dur">' + (t.dur ? fmtTime(t.dur) : '--:--') + '</span>' +
        '</button>' +
        '<button class="q-fav' + (isFav(t.id) ? ' is-on' : '') + '" id="qFav' + i + '" type="button" aria-pressed="' + (isFav(t.id) ? 'true' : 'false') + '" aria-label="' + (isFav(t.id) ? '取消喜欢' : '加入我的喜欢') + '" title="' + (isFav(t.id) ? '取消喜欢' : '加入我的喜欢') + '">' + icon('i-heart') + '</button>' +
        '<button class="q-more" id="qMore' + i + '" type="button" aria-label="更多操作：' + esc(t.title) + '">' + icon('i-more') + '</button>' +
      '</li>';
    }
    if (!html) html = queueSearchText(queueSearchQuery)
      ? '<li class="q-empty q-guide"><p class="q-guide-text">没有匹配的歌曲</p><p class="q-guide-hint">换个歌名或歌手试试，或清空搜索</p></li>'
      : emptyGuide();
    resetQueueCoverObserver();
    queueList.innerHTML = html;
    applyCovers();
    var n = vis.length;
    $('queueCount').textContent = queueSearchText(queueSearchQuery) ? n + ' / ' + all.length : String(all.length);
    $('queueBtnCount').textContent = String(all.length);
    // 队列头显示当前列表名（重命名后这里可见）；本地页固定「本地」
    var act = findList(state.activeList);
    var qt = $('queueTitle');
    if (qt && !renaming) qt.textContent = (act && act.name) || '播放队列';
    var rb = $('renameBtn');
    if (rb) rb.hidden = !(act && act.id !== 'local' && act.id !== 'fav' && act.id !== 'recent');
    if (focusUid || focusList) {
      var entries = (focusUid ? queueList : listTabs).querySelectorAll(focusUid ? '.q-row' : '.list-tab');
      var found = Array.prototype.find.call(entries, function (el) { return el.getAttribute(focusUid ? 'data-uid' : 'data-list') === (focusUid || focusList); });
      if (found) {
        var focusTarget = focusUid ? found.querySelector('.q-hit') : found;
        try { focusTarget.focus({ preventScroll: true }); } catch (e) { focusTarget.focus(); }
      }
    }
  }

  /* 把正在播的那首滚进队列可视区中部。切列表 / 切歌时调（罐头拍板）。
   * 为什么不在 renderQueue 里无条件重建后就居中：点心/移出等操作也会重渲染，
   * 那时不该抢用户的滚动位置。所以只在两个明确时机调。 */
  function centerCurrentInQueue(uid) {
    if (reorderGesture && reorderGesture.armed) return;
    if (!queueList) return;
    var row = uid ? Array.prototype.find.call(queueList.querySelectorAll('.q-row'), function (el) { return el.getAttribute('data-uid') === uid; }) : queueList.querySelector('.q-row.is-current');
    if (!row) return;
    var rTop = row.offsetTop;
    var rH = row.offsetHeight;
    var vH = queueList.clientHeight;
    var max = queueList.scrollHeight - vH;
    if (max <= 0) return;   // 内容不滚，无需居中
    var target = Math.max(0, Math.min(rTop - vH / 2 + rH / 2, max));
    queueList.scrollTop = target;
  }

  function renderResume() {
    var btn = $('resumeBtn');
    if (btn) {
      btn.hidden = !state.needsResume && !needsTakeover;
      var label = btn.querySelector('span');
      if (label) label.textContent = needsTakeover ? '接管播放' : '继续播放';
    }
  }

  function renderProgress() {
    var t = currentTrack();
    var row = $('progressAmbient').parentNode;
    var d = trackDuration(t);
    seek.max = String(d > 0 ? d : 0); seek.disabled = !t || !(d > 0);
    if (!t) {
      seek.value = '0';
      $('curTime').textContent = '0:00';
      seek.style.setProperty('--fill', '0%');
      row.style.setProperty('--progress-fill', '0%');
      setAttrIf(row, 'data-progress', 'empty');
      seek.setAttribute('aria-valuetext', '0:00 / 时长未知');
      renderStrip();
      return;
    }
    var p = d ? Math.min(state.progress, d) : state.progress;
    p = Math.max(0, isFinite(p) ? p : 0);
    if (!rangeHeld(seek)) seek.value = String(p);
    $('curTime').textContent = fmtTime(p);
    var fill = d ? (p / d * 100) : 0;
    seek.style.setProperty('--fill', fill.toFixed(2) + '%');
    row.style.setProperty('--progress-fill', fill.toFixed(2) + '%');
    setAttrIf(row, 'data-progress', !d || p <= 0 ? 'empty' : (p >= d ? 'full' : 'partial'));
    seek.setAttribute('aria-valuetext', fmtTime(p) + ' / ' + (d ? fmtTime(d) : '时长未知'));
    renderStrip();
  }

  function renderVolume() {
    var v = Math.round(state.volume * 100);
    /* 静音时滑条归零（轨道也空），但 state.volume 原样保留 —— 取消静音直接回来，不用另存“上次音量”。 */
    var shown = state.muted ? 0 : v;
    if (!rangeHeld(vol)) vol.value = String(shown);
    vol.style.setProperty('--fill', shown + '%');
    var muted = state.muted || v === 0;
    /* 音量档：弧线 1/2/3 条随音量递增（静音走 X）。三档弧线同心，越响越宽。 */
    var lvl = v >= 67 ? 3 : (v >= 34 ? 2 : 1);
    $('muteBtn').innerHTML = icon(muted ? 'i-volume-mute' : ('i-volume-' + lvl));
    $('muteBtn').setAttribute('aria-label', muted ? '取消静音' : '静音');
    $('muteBtn').title = muted ? '取消静音' : '静音';
    renderStrip();
  }

  function renderMode() {
    var m = MODES.filter(function (x) { return x.key === state.mode; })[0] || MODES[0];
    var btn = $('modeBtn');
    btn.innerHTML = icon(m.icon);
    btn.setAttribute('aria-label', '播放模式：' + m.label + '（点击切换）');
    btn.title = '播放模式：' + m.label;
    renderStrip();
  }

  function renderPlayState() {
    /* 播放/暂停两枚字形都在 DOM 里（.glyph-play / .glyph-pause），交叉淡入淡出由
       #player[data-playing] 切换 —— 不重写 innerHTML，圆与位置不跳。 */
    var btn = $('playBtn');
    var wanted = playbackWanted();
    btn.setAttribute('aria-label', wanted ? '暂停' : '播放');
    btn.title = wanted ? '暂停' : '播放';
    player.setAttribute('data-playing', wanted ? '1' : '0');
    renderStrip();
  }

  /* 歌词不再有用户开关：有词就显歌词，无词时只剩封面 + 涟漪。
   * data-lyrics 保留为常量 "1" —— CSS 的换层交叉动画以它做命名空间，别删。 */
  function renderLyricMode() {
    player.setAttribute('data-lyrics', '1');
  }

  /* ============================================================
     指针涟漪（Canvas 2D 装饰层）：兼顶旧「频谱」的位置
     ------------------------------------------------------------
     2026-10-10 采用「流光」：照 docs/player-ui/ripple-lab.html 的 light 模式移植
     双缓冲高度场 → 水面法线化成明暗（低分辨率放大成柔光）+ 压扁圆环。
     音频反应：captureStream() 另拷一路接 Analyser（绝不用 createMediaElementSource），
     鼓点落波、低频定强度；跨源抛错则退回纯指针，绝不静音。
     强度两档（由 #player[data-haslyrics] 决定）：无词 0.50（放），有词 0.32（收）；
     数值对齐 lab 的「波澜」滑杆。
     层序：涟漪在薄纱之上、文字之下 —— 封面区与歌词区都可见，又不压字。
     行为约定：
       · 指针移动累计路程才落波；按下 → 更大的多层环；
       · 播放且空闲时低频自起（一呼一吸）；无波期间不起 rAF；
       · 暂停后约 400ms 收敛，随后停止；暂停期间忽略指针，不会被鼠标唤醒；
       · 截图模式冻结当前帧；reduced-motion / 页面隐藏 / 离开视口 → 停调度。
     ============================================================ */
  var rippleHandle = null;

  function initRipples() {
    var scene = $('scene');
    var canvas = $('rippleCanvas');
    if (!scene || !canvas || !canvas.getContext) return null;
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;
    var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var waves = [], trail = [], raf = 0, timer = 0, last = 0, accumulator = 0;
    var width = 0, height = 0, dpr = 1;
    var cols = 0, rows = 0, field = null, previous = null, fieldEnergy = 0;
    var playing = !!(audio && !audio.paused && !audio.ended);
    var destroyed = false, inView = true, drain = 0;
    var point = null, travel = 0, emitted = 0, inputAt = 0, sinceInject = 0;
    var low = null, lc = null, pixels = null;
    var dprQuery;
    var pointerOptions = { passive: true, capture: true };
    var MAX_WAVES = 40, MAX_TRAIL = 40;
    /* 基强度两档：无词更放（水面当主角），有词更收（不扰读词）。
       数值对齐 docs/player-ui/ripple-lab.html 的「波澜」滑杆（0.5 比 lab 最低档 0.6 略轻）。
       它管「输入力度 / 场能量 / 环的基础 alpha」，**不是**最终可见倍率。 */
    function baseStrength() { return (player && player.getAttribute('data-haslyrics') === '1') ? 0.32 : 0.50; }
    /* 演示定稿：三组真实能量门槛 + 三组绘制浓淡。旧版灵敏度/推动量不迁作新门槛。
       schemaVersion 隔离旧存储；透明度和调试倍率只进入 draw/paintField，不改声音或波场。
       默认值 = 罐头真机调定的档位（门槛偏高、浓淡偏淡），作为三组基准与重置目标。 */
    var RIPPLE_DEFAULTS = {
      schemaVersion: 2,
      bassThreshold: 0.0137, beatThreshold: 0.0178, hatThreshold: 0.0018,
      bassOpacity: 0.6, beatOpacity: 0.1, hatOpacity: 0.05
    };
    var tune = Object.assign({}, RIPPLE_DEFAULTS);
    /* 量程：门槛左端保留到出厂松端（0.004 / 0.005 / 0.0003），右端给到出厂值 7~12 倍，
       让基准落在中偏右、两侧都有余量。颜色浓淡三组统一 0–180%（下限 0 = 整组关闭），
       默认 60% / 10% / 5% 落在左侧偏淡区。 */
    var TUNE_LIMITS = {
      bassThreshold: [0.004, 0.028], beatThreshold: [0.005, 0.036], hatThreshold: [0.0003, 0.0036],
      bassOpacity: [0, 1.8], beatOpacity: [0, 1.8], hatOpacity: [0, 1.8]
    };
    var AUDIO_STRENGTH = 2.6, visualGain = 2.6, WARMUP_MS = 320;
    var tuneListeners = [];
    function getTune() { return Object.assign({}, tune); }
    function setTune(patch) {
      if (patch && patch.schemaVersion != null && patch.schemaVersion !== 2) return getTune();
      Object.keys(TUNE_LIMITS).forEach(function (k) {
        if (patch == null) tune[k] = RIPPLE_DEFAULTS[k];
        else if (typeof patch[k] === 'number' && isFinite(patch[k])) {
          tune[k] = Math.max(TUNE_LIMITS[k][0], Math.min(TUNE_LIMITS[k][1], patch[k]));
        }
      });
      var snap = getTune();
      for (var i = 0; i < tuneListeners.length; i++) { try { tuneListeners[i](snap); } catch (e) {} }
      if (!blocked()) { draw(); wake(); }
      return snap;
    }

    function shot() { return document.body.classList.contains('is-shot'); }
    function blocked() {
      return destroyed || (reduce && reduce.matches) || shot() || document.hidden ||
        !inView || !width || !height;
    }
    function clear() { ctx.clearRect(0, 0, width, height); }
    function stop() { cancelAnimationFrame(raf); clearTimeout(timer); raf = timer = last = accumulator = 0; }
    function resetPointer() { point = null; travel = 0; sinceInject = 0; }
    function needsFrame() {
      return !!(waves.length || trail.length || fieldEnergy > 0.00002 || drain > 0);
    }

    /* ============================================================
       音频反应（真 FFT）：把 <audio> 的音频另拷一路接 AnalyserNode，
       鼓点落波、低频定强度 —— 水面跟着音乐起伏。

       只走 captureStream()、**绝不** createMediaElementSource：
         后者把元素输出重定向进 Web Audio 且不可逆；跨源音频（网易 CDN）
         一旦进去浏览器会输出全零（歌在播、时间在走，但完全没声音），
         而全曲共用一个 <audio>，一次建链就再也退不回。
       captureStream() 不碰元素输出：同源（走 music/go 的同源分片代理）拿到
       MediaStream 能读频域；跨源抛错 → 捕获后退回纯指针，**绝不静音**。
       ============================================================ */
    var audioCtx = null, msSrc = null, analyser = null, freqData = null, prevBins = null, analysisSink = null;
    var audioReady = false, audioBuilding = false, audioRaf = 0;
    /* 只读诊断：最近一次 attach 的结果/失败原因、已捕获轨道。只在 attach/detach 写，不参与调度。 */
    var lastAttachOk = null, lastAttachAt = 0, lastCaptureError = null, capturedTrack = null;
    /* 代次：异步 resume/attach 的过期结果不得挂回新歌；detach 会 ++ 使在途请求失效。 */
    var audioGen = 0;
    var BANDS = null, binHz = 0;        // 每个分析器建一次：三频段的 bin 索引区间
    var analysisOn = false;             // 分析调度开关：hidden/离屏/reduced-motion/截图/暂停时真停
    var lastRead = 0, envBass = 0, envs = null, fluxBg = null;
    var onsetCount = 0, warmupUntil = 0, warmupSamples = null, bassField = 0;
    var lastOnsets = { bass: -1e9, low: -1e9, mid: -1e9, high: -1e9 };
    var lastKickAt = -1e9, pkFloor = 1, signalStats = null;
    var COOLDOWNS = { bass: 420, low: 320, mid: 288, high: 150 };

    function audioSupported() {
      return !!(window.AudioContext || window.webkitAudioContext) && !!(audio && audio.captureStream);
    }
    /* 三频段 bin 区间。40~180Hz 低频看包络；180~2000Hz 中频补起音；2000~8000Hz 只做修饰判断。 */
    function makeBands(bins, bHz) {
      var spec = [[40, 180, 'bass'], [180, 2000, 'mid'], [2000, 8000, 'high']];
      var out = {};
      for (var i = 0; i < spec.length; i++) {
        var lo = Math.max(1, Math.floor(spec[i][0] / bHz));
        var hi = Math.min(bins, Math.max(lo + 1, Math.ceil(spec[i][1] / bHz)));
        out[spec[i][2]] = { start: lo, end: hi };
      }
      return out;
    }
    function attachAudio(gen) {
      if (audioCtx.state !== 'running') return false;
      try {
        var stream = audio.captureStream();
        var tracks = stream.getAudioTracks ? stream.getAudioTracks() : [];
        if (!tracks.length) throw new Error('no audio track');
        var ms = audioCtx.createMediaStreamSource(stream);
        var an = audioCtx.createAnalyser();
        an.fftSize = 4096;                // 44.1k 下 ≈10.8Hz/bin：40~180Hz 低频才有足够分辨率
        an.smoothingTimeConstant = 0.2;   // 降平滑（原 0.65 会把起音抹平）；平滑改由我方包络负责
        an.minDecibels = -90; an.maxDecibels = -15;
        var g = audioCtx.createGain();
        g.gain.value = 0;                 // 副本静音：只取数据，不与元素自身出声叠加
        ms.connect(an); an.connect(g); g.connect(audioCtx.destination);  // 图要通到 destination，Analyser 才会被拉数据
        detachAudio();                    // 先释放可能残存的旧链（同代内只允许一条）
        msSrc = ms; analyser = an; analysisSink = g; audioGen = gen;
        capturedTrack = tracks[0] || null;   // 注意：必须在 detachAudio 之后赋，detach 会清空它
        freqData = new Float32Array(an.frequencyBinCount);
        prevBins = { bass: new Float32Array(an.frequencyBinCount), mid: new Float32Array(an.frequencyBinCount), high: new Float32Array(an.frequencyBinCount) };
        binHz = audioCtx.sampleRate / an.fftSize;
        BANDS = makeBands(freqData.length, binHz);
        resetAnalysis(performance.now());
        audioReady = true; audioBuilding = false;
        lastAttachOk = true; lastAttachAt = Date.now();
        if (playing && !blocked()) startAnalysis();
        return true;
      } catch (e) {
        /* 只读诊断：catch 本身不分类（跨源 / 无轨道 / AudioContext 未 running 都落到这里），
           所以只记录原始 name+message，不在代码里替它下结论。 */
        lastAttachOk = false; lastAttachAt = Date.now();
        lastCaptureError = { name: String((e && e.name) || 'Error'), message: String((e && e.message) || '').slice(0, 160), at: lastAttachAt };
        detachAudio();                     // 跨源 / 不支持：退回纯指针，绝不静音
        return false;
      }
    }
    function buildAudio() {
      if (audioBuilding || audioReady || !audioSupported() || !audio.src) return;
      var gen = ++audioGen;
      audioBuilding = true;
      if (!audioCtx) {
        try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
        catch (e) { audioBuilding = false; return; }
      }
      if (audioCtx.state === 'running') { if (!attachAudio(gen)) audioBuilding = false; return; }
      audioCtx.resume().then(function () {
        if (gen !== audioGen) { audioBuilding = false; return; }   // 过期代次：新歌已换/链已拆
        if (!attachAudio(gen)) audioBuilding = false;
      }).catch(function () { audioBuilding = false; });
    }
    function detachAudio() {
      audioGen++;                        // 使在途 resume/attach 全部失效
      stopAnalysis();
      if (msSrc) { try { msSrc.disconnect(); } catch (e) {} msSrc = null; }
      if (analyser) { try { analyser.disconnect(); } catch (e) {} analyser = null; }
      if (analysisSink) { try { analysisSink.disconnect(); } catch (e) {} analysisSink = null; }
      freqData = null; prevBins = null; BANDS = null;
      audioReady = false; audioBuilding = false;
      capturedTrack = null;
      envBass = 0; envs = null; fluxBg = null; bassField = 0;
    }
    /* 诊断用：按需读一次当前频谱（读到独立缓冲，不碰 freqData / prevBins，不参与起音判定）。
       只回答「此刻有没有有限、非静音的值」，不改调度、不改绘制。 */
    var diagBins = null;
    function sampleSpectrum() {
      if (!analyser) return { available: false, reason: 'no-analyser' };
      if (!diagBins || diagBins.length !== analyser.frequencyBinCount) diagBins = new Float32Array(analyser.frequencyBinCount);
      try { analyser.getFloatFrequencyData(diagBins); }
      catch (e) { return { available: false, reason: String((e && e.name) || 'read-failed') }; }
      var peak = -Infinity, finite = 0, nonSilent = 0;
      for (var i = 0; i < diagBins.length; i++) {
        var v = diagBins[i];
        if (!isFinite(v)) continue;
        finite++;
        if (v > -100) nonSilent++;
        if (v > peak) peak = v;
      }
      return {
        available: true, at: Date.now(),
        finiteBins: finite, nonSilentBins: nonSilent,
        peakDb: isFinite(peak) ? Math.round(peak * 10) / 10 : null
      };
    }
    function round3(v) { return isFinite(v) ? Math.round(v * 1000) / 1000 : null; }
    /* 清过期统计：换源/seek/重建链/重新可见后调用，避免上一帧频谱与起伏历史被当强鼓点。 */
    function resetAnalysis(now) {
      envBass = 0;
      envs = { bass: { fast: 0, slow: 0 }, mid: { fast: 0, slow: 0 }, high: { fast: 0, slow: 0 } };
      fluxBg = { bass: 0, mid: 0, high: 0 };
      if (prevBins) Object.keys(prevBins).forEach(function (k) { prevBins[k].fill(0); });
      lastRead = 0; onsetCount = 0; lastKickAt = -1e9; pkFloor = 1;
      Object.keys(lastOnsets).forEach(function (k) { lastOnsets[k] = -1e9; kindCounts[k] = 0; });
      warmupUntil = now + WARMUP_MS;
      warmupSamples = { bass: [], mid: [], high: [] };
    }
    /* 分析调度与可见性同步：hidden/离屏/reduced-motion/截图/暂停都不排尾帧。 */
    function startAnalysis() {
      if (destroyed || !audioReady) return;
      if (!analysisOn) { analysisOn = true; resetAnalysis(performance.now()); }
      if (!audioRaf) { lastRead = 0; audioRaf = requestAnimationFrame(audioLoop); }
    }
    function stopAnalysis() {
      analysisOn = false;
      if (audioRaf) { cancelAnimationFrame(audioRaf); audioRaf = 0; }
    }
    function audioLoop() {
      audioRaf = 0;
      if (destroyed || !audioReady || !analysisOn) return;
      /* 真停：不再像旧实现那样即使 blocked() 也在尾部继续排 rAF。
         恢复走 sync()/resume() 的 startAnalysis（内部重新预热 + 清过期起音）。 */
      if (blocked() || !playing) { analysisOn = false; return; }
      readSignal(performance.now(), null);
      audioRaf = requestAnimationFrame(audioLoop);
    }
    /* 一阶渐近（分离上升/回落时长，单位秒）。 */
    function approach(cur, target, up, down, dt) {
      var k = target > cur ? (1 - Math.exp(-dt / Math.max(0.001, up))) : (1 - Math.exp(-dt / Math.max(0.001, down)));
      return cur + (target - cur) * k;
    }
    function clamp01(v) { return v <= 0 ? 0 : (v >= 1 ? 1 : v); }
    /* 能量 → 0..1（dB 线性档）。静音 ~1e-7 归零；正常低音 1e-3~1e-2 落在中高段。 */
    function normEnergy(e) {
      if (!isFinite(e) || e <= 0) return 0;
      return clamp01((10 * Math.log10(e) + 58) / 38);
    }
    function bandEnergy(start, end) {
      if (!freqData) return 0;
      var sum = 0;
      for (var n = start; n < end; n++) { var v = freqData[n]; if (isFinite(v)) sum += Math.pow(10, v / 10); }
      return Math.sqrt(sum / Math.max(1, end - start));
    }
    /* 频段边界可能共用 bin；每一路保留自己的历史，互不覆盖谱通量。 */
    function bandFlux(start, end, prev) {
      var f = 0;
      for (var n = start; n < end; n++) {
        var cur = isFinite(freqData[n]) ? Math.pow(10, freqData[n] / 10) : 0;
        if (cur > prev[n]) f += cur - prev[n];
        prev[n] = cur;
      }
      return f / Math.max(1, end - start);
    }
    function fluxRatio(f, bg) {
      if (!isFinite(f) || f <= 0) return 0;
      return !isFinite(bg) || bg <= 1e-11 ? 6 : f / bg;
    }
    function audioWaveCount(activeOnly) {
      var n = 0;
      for (var i = 0; i < waves.length; i++) if (waves[i].origin === 'audio' && (!activeOnly || !waves[i].fading)) n++;
      return n;
    }
    var kindCounts = { bass: 0, low: 0, mid: 0, high: 0 };
    var ringCalls = 0;
    function dropAudio(power, kind, x, y) {
      if (blocked()) return false;
      /* 正常演出最多十四组；超预算的最老波用 450ms 退场，不在半路硬切。 */
      if (audioWaveCount(true) >= 14) {
        for (var i = 0; i < waves.length; i++) {
          if (waves[i].origin === 'audio' && !waves[i].fading) {
            waves[i].fading = true; waves[i].life = Math.min(waves[i].life, waves[i].age + 0.45); break;
          }
        }
      }
      if (waves.length >= MAX_WAVES) {
        for (var q = 0; q < waves.length; q++) if (!waves[q].fading) {
          waves[q].fading = true; waves[q].life = Math.min(waves[q].life, waves[q].age + 0.3); break;
        }
        if (waves.length >= MAX_WAVES + 6) waves.shift();
      }
      kindCounts[kind]++;
      waves.push({ x: x, y: y, age: 0, power: power, origin: 'audio', kind: kind,
        life: kind === 'high' ? 1.1 + power * 0.15 : 1.5 + power * 0.2, phase: Math.random() * 6.28 });
      /* 只有 bass 的离散脉冲进入光波场：鼓点、镲片只画线，不再留下固定注水点。 */
      if (kind === 'bass') inject(x, y, 2.2, power * AUDIO_STRENGTH * 2);
      wake();
      return true;
    }
    function bassAnchorX() {
      var coverRatio = 0.34;
      try {
        var cw = parseFloat(getComputedStyle(player).getPropertyValue('--cover-w'));
        if (isFinite(cw) && cw > 0 && width > 0) coverRatio = Math.max(0.15, Math.min(0.6, cw / width));
      } catch (e) {}
      return coverRatio * 0.5 + 0.06;
    }
    function triggerOnset(power, kind, now) {
      if (now - lastOnsets[kind] < COOLDOWNS[kind]) return false;
      var count = kindCounts[kind] + 1, x, y;
      /* 空间分工（避开「重合」）：bass 仍锚在封面区（原位，不动）；鼓点/镲片是节拍，
         推到右侧歌词一侧。只移动节拍类 —— 两者不再叠在同一处。
         x 仍以 bassAnchorX() 为基准，右推用相对量，随封面宽度自适应。 */
      if (kind === 'bass') { x = bassAnchorX() + Math.sin(count * 1.3) * 0.09; y = 0.48 + Math.cos(count * 0.9) * 0.14; }
      else if (kind === 'low') { x = bassAnchorX() + 0.20 + Math.sin(count * 2.4) * 0.10; y = 0.58 + Math.cos(count * 1.7) * 0.09; }
      else if (kind === 'mid') { x = bassAnchorX() + 0.26 + Math.sin(count * 2.4) * 0.09; y = 0.66 + Math.cos(count * 1.7) * 0.07; }
      else { x = bassAnchorX() + 0.23 + Math.sin(count * 2.4) * 0.11; y = 0.40 + Math.cos(count * 1.7) * 0.10; }
      if (!dropAudio(power, kind, Math.max(0.05, Math.min(0.95, x)), Math.max(0.16, Math.min(0.84, y)))) return false;
      lastOnsets[kind] = now;
      if (kind !== 'bass') onsetCount++;
      return true;
    }
    function readSignal(now, forceBass) {
      if (forceBass != null) {
        envBass = Math.max(envBass, Math.min(1, forceBass * 4));
        if (playing && !blocked()) triggerOnset(0.35 + envBass * 0.9, 'bass', now);
        return envBass;
      }
      if (!analyser || !audioReady || !analysisOn) return;
      var dt = lastRead ? Math.min(0.12, Math.max(0.008, (now - lastRead) / 1000)) : 1 / 30;
      lastRead = now;
      try { analyser.getFloatFrequencyData(freqData); } catch (e) { return; }
      var be = bandEnergy(BANDS.bass.start, BANDS.bass.end), bf = bandFlux(BANDS.bass.start, BANDS.bass.end, prevBins.bass);
      var me = bandEnergy(BANDS.mid.start, BANDS.mid.end), mf = bandFlux(BANDS.mid.start, BANDS.mid.end, prevBins.mid);
      var he = bandEnergy(BANDS.high.start, BANDS.high.end), hf = bandFlux(BANDS.high.start, BANDS.high.end, prevBins.high);
      var eb = envs.bass, em = envs.mid, eh = envs.high;
      eb.fast = approach(eb.fast, be, 0.04, 0.09, dt); eb.slow = approach(eb.slow, be, 1.4, 1.4, dt);
      em.fast = approach(em.fast, me, 0.04, 0.09, dt); em.slow = approach(em.slow, me, 1, 1, dt);
      eh.fast = approach(eh.fast, he, 0.04, 0.09, dt); eh.slow = approach(eh.slow, he, 0.6, 0.6, dt);
      fluxBg.bass = fluxBg.bass * 0.97 + bf * 0.03;
      fluxBg.mid = fluxBg.mid * 0.97 + mf * 0.03;
      fluxBg.high = fluxBg.high * 0.985 + hf * 0.015;
      envBass = approach(envBass, normEnergy(be), 0.12, 0.5, dt);
      /* 中位背景排除开场鼓峰；captureStream 尚未出帧的静音不参与中位数。 */
      if (now < warmupUntil) {
        if (be > 1e-7) warmupSamples.bass.push(be);
        if (me > 1e-7) warmupSamples.mid.push(me);
        if (he > 1e-7) warmupSamples.high.push(he);
        return;
      }
      if (warmupSamples) {
        Object.keys(envs).forEach(function (k) {
          var a = warmupSamples[k].sort(function (x, y) { return x - y; });
          envs[k].slow = a.length ? a[Math.floor(a.length / 2)] : envs[k].fast;
        });
        warmupSamples = null;
      }
      var sum = 0, peak = 0;
      for (var n = BANDS.bass.start; n < BANDS.bass.end; n++) {
        var e = isFinite(freqData[n]) ? Math.pow(10, freqData[n] / 10) : 0;
        sum += e; peak = Math.max(peak, e);
      }
      var pk = clamp01(Math.pow(peak / Math.max(1e-9, sum / Math.max(1, BANDS.bass.end - BANDS.bass.start)) / 4, 1 / 3));
      if (pk < pkFloor) pkFloor = pk;
      else pkFloor += (1 - pkFloor) * (1 - Math.exp(-dt / 0.45));
      var lowRatio = eb.fast / Math.max(1e-9, eb.slow);
      var bassOn = eb.fast > tune.bassThreshold && pk > 0.60 && pkFloor > 0.54 && lowRatio < 2.6;
      /* 快包络会滞后于起音；谱能量须仍在增长，避免开场/底鼓尾巴的假鼓点。
         密集鼓被 FFT 平滑后比值偏低，用相对谱通量补抓，不依赖录音电平。 */
      var kickOn = eb.fast > tune.beatThreshold && bf > be * be * 0.015 &&
        (lowRatio > 1.6 || (lowRatio > 1.15 && fluxRatio(bf, fluxBg.bass) > 2.4));
      if (kickOn) lastKickAt = now;
      if (kickOn || (now - lastKickAt < 280 && pkFloor < 0.75)) bassOn = false;
      var midOn = em.fast > tune.beatThreshold * 0.24 && em.fast > em.slow * 1.45 && fluxRatio(mf, fluxBg.mid) > 1.6;
      var highFlux = fluxRatio(hf, fluxBg.high);
      signalStats = { lowRatio: lowRatio, bf: bf, bgLow: fluxBg.bass, highFlux: highFlux };
      var highOn = eh.fast > tune.hatThreshold && highFlux > 1.2 && (eh.fast > eh.slow * 1.15 || highFlux > 1.9);
      /* 四路独立冷却：同一帧可同时有鼓和镲，不互相吞掉。 */
      if (bassOn) triggerOnset(Math.max(0.4, Math.min(1.6, 0.35 + normEnergy(be) * 0.9)), 'bass', now);
      if (kickOn) triggerOnset(Math.max(0.4, Math.min(1.9, 0.55 + normEnergy(be) * 0.9)), 'low', now);
      if (midOn) triggerOnset(Math.max(0.4, Math.min(1.8, 0.45 + normEnergy(me) * 0.7)), 'mid', now);
      if (highOn) triggerOnset(Math.max(0.35, Math.min(1.6, 0.38 + normEnergy(he) * 0.5)), 'high', now);
    }

    function size() {
      if (destroyed || shot()) return;   // 截图时连 backing store 都不改
      var w = canvas.clientWidth, h = canvas.clientHeight;
      var ratio = Math.min(window.devicePixelRatio || 1, 2);
      if (w === width && h === height && ratio === dpr && field) return;
      width = w; height = h; dpr = ratio;
      canvas.width = Math.max(1, Math.round(w * ratio));
      canvas.height = Math.max(1, Math.round(h * ratio));
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      /* 高度场网格：约每 4.8 CSS px 一格，封顶 260×160（照 lab）。 */
      cols = Math.max(3, Math.min(260, Math.round(width / 4.8)));
      rows = Math.max(3, Math.min(160, Math.round(height / 4.8)));
      field = new Float32Array(cols * rows);
      previous = new Float32Array(cols * rows);
      /* 流光要一块低分辨率画布：高度场先化成明暗图，再放大成柔光。 */
      if (!low) { low = document.createElement('canvas'); lc = low.getContext('2d'); }
      low.width = cols; low.height = rows;
      pixels = lc.createImageData(cols, rows);
      fieldEnergy = 0;
      resetPointer();
      if (!blocked()) draw();
    }

    /* 局部高斯扰动：把一个波「注入」高度场。 */
    function inject(nx, ny, radius, power) {
      if (!field) return;
      var x = nx * (cols - 1), y = ny * (rows - 1), r = Math.ceil(radius * 2.4);
      for (var j = Math.max(1, Math.floor(y) - r); j < Math.min(rows - 1, Math.ceil(y) + r); j++) {
        for (var i = Math.max(1, Math.floor(x) - r); i < Math.min(cols - 1, Math.ceil(x) + r); i++) {
          var d = (i - x) * (i - x) + (j - y) * (j - y);
          field[j * cols + i] += Math.exp(-d / (radius * radius)) * power;
        }
      }
      fieldEnergy = 1;
    }

    /* 落一个波包（按下 / 呼吸 / 指针累计路程）：环 + 高度场能量。 */
    function drop(x, y, power) {
      if (blocked()) return;
      if (waves.length >= MAX_WAVES) waves.shift();
      waves.push({
        x: x, y: y, age: 0, power: power, origin: 'pointer',
        life: 2.9 + power * 0.35, phase: Math.random() * 6.28
      });
      inject(x, y, 1.7 + power * 0.7, power * baseStrength() * 1.8);
      wake();
    }

    /* 双缓冲高度场推进：邻域平均 + 阻尼，波会真的传播与干涉。 */
    function stepField() {
      var sum = 0;
      for (var y = 1; y < rows - 1; y++) {
        for (var x = 1; x < cols - 1; x++) {
          var i = y * cols + x;
          var v = ((field[i - 1] + field[i + 1] + field[i - cols] + field[i + cols]) * 0.5 - previous[i]) * 0.972;
          previous[i] = v; sum += v * v;
        }
      }
      var swap = previous; previous = field; field = swap;
      fieldEnergy = sum / (cols * rows);
      bassField = fieldEnergy;   // 真实场能量（不含 inject 的活动标记）
    }

    /* 把 CSS 计算后的颜色串解成 [r,g,b]：能直接取 rgb() 就取，否则用 1×1 画布兜底。
       带一层 cache（按颜色串去重），避免每帧重复建 canvas。 */
    var rgbCacheMap = {};
    function resolveRGB(col) {
      if (!col) col = 'rgb(0,0,0)';
      if (rgbCacheMap[col]) return rgbCacheMap[col];
      var out, m = /rgba?\(([^)]+)\)/.exec(col);
      if (m) {
        var q = m[1].split(/[,\s\/]+/);
        out = [parseFloat(q[0]) || 0, parseFloat(q[1]) || 0, parseFloat(q[2]) || 0];
      } else {
        var probe = document.createElement('canvas'); probe.width = probe.height = 1;
        var pc = probe.getContext('2d'); pc.fillStyle = col; pc.fillRect(0, 0, 1, 1);
        var d = pc.getImageData(0, 0, 1, 1).data; out = [d[0], d[1], d[2]];
      }
      rgbCacheMap[col] = out; return out;
    }
    /* 四类颜色（bass 光波 / 鼓点 / 军鼓 / 镲片）从 CSS 变量读。
       变量由 applyAmbient 写入（有封面时按封面主色解算）；无封面时吃 CSS 兜底值。
       主题/封面变化由 sync() 重读（readRippleRGB）。 */
    var rippleRGB = { bass: [0, 0, 0], kick: [0, 0, 0], mid: [0, 0, 0], hat: [0, 0, 0], pointer: [0, 0, 0], backdrop: [0, 0, 0] };
    function readRippleRGB() {
      var cs = getComputedStyle(canvas);
      rippleRGB.pointer = resolveRGB(cs.color);
      rippleRGB.backdrop = rgbStr2arr(getComputedStyle(player).getPropertyValue('--ambient-color')) || resolveRGB(getComputedStyle(player).getPropertyValue('--hk-bg').trim());
      rippleRGB.bass = resolveRGB((cs.getPropertyValue('--rl-bass') || '').trim() || cs.color);
      rippleRGB.kick = resolveRGB((cs.getPropertyValue('--rl-kick') || '').trim() || cs.color);
      rippleRGB.mid = resolveRGB((cs.getPropertyValue('--rl-mid') || '').trim() || cs.color);
      rippleRGB.hat = resolveRGB((cs.getPropertyValue('--rl-hat') || '').trim() || cs.color);
    }
    function strokeOf(kind) {
      var c = rippleRGB.kick;
      if (kind === 'mid') c = rippleRGB.mid;
      else if (kind === 'high') c = rippleRGB.hat;
      else if (kind !== 'low') c = rippleRGB.pointer;
      return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')';
    }

    /* 歌词区衰减掩膜：用实际歌词区矩形算，布局/尺寸变化后由 sync() 重算。
       目的：歌词附近局部降低动效，不改歌词透明度、不让整屏随鼓点闪亮。
       返回每格（cols*rows）的 0..1 权重（1 = 全强度，0 = 完全减）。 */
    var attMask = null, attKey = '';
    function computeAttMask() {
      if (!cols || !rows || !width || !height) { attMask = null; return; }
      var wrap = $('lyricWrap');
      var shotNow = document.body.classList.contains('is-shot');
      var visible = !!wrap && !shotNow && player.getAttribute('data-haslyrics') === '1';
      if (wrap) visible = visible && wrap.offsetParent !== null;
      var key = [cols, rows, width | 0, height | 0, visible ? 1 : 0].join(':');
      if (key === attKey && attMask) return;
      attKey = key;
      if (!visible) { attMask = null; return; }
      var rb = wrap.getBoundingClientRect();
      var canvasRect = canvas.getBoundingClientRect();
      if (!rb.width || !rb.height) { attMask = null; return; }
      /* 归一化矩形（相对舞台）。 */
      var x0 = (rb.left - canvasRect.left) / Math.max(1, canvasRect.width);
      var x1 = (rb.right - canvasRect.left) / Math.max(1, canvasRect.width);
      var y0 = (rb.top - canvasRect.top) / Math.max(1, canvasRect.height);
      var y1 = (rb.bottom - canvasRect.top) / Math.max(1, canvasRect.height);
      /* 羽化边（归一化）。 */
      var fw = 0.05, fh = 0.06;
      attMask = new Float32Array(cols * rows);
      attMask.fill(1);   // ⚠ 默认全强度！否则封面区留在初始 0 → 光波被整片抹掉
      var MIN_W = 0.30;   // 歌词区里至少保留三成强度：水面仍在，只是不抢字
      for (var j = 0; j < rows; j++) {
        var ny = (j + 0.5) / rows;
        var wy = 0;
        if (ny >= y0 && ny <= y1) wy = 1;
        else if (ny >= y0 - fh && ny < y0) wy = (ny - (y0 - fh)) / fh;
        else if (ny > y1 && ny <= y1 + fh) wy = ((y1 + fh) - ny) / fh;
        if (wy <= 0) continue;   // 非歌词行：保持 1（不动）
        for (var i = 0; i < cols; i++) {
          var nx = (i + 0.5) / cols;
          var wx = 0;
          if (nx >= x0 && nx <= x1) wx = 1;
          else if (nx >= x0 - fw && nx < x0) wx = (nx - (x0 - fw)) / fw;
          else if (nx > x1 && nx <= x1 + fw) wx = ((x1 + fw) - nx) / fw;
          if (wx <= 0) continue;   // 非歌词列：保持 1（不动）
          attMask[j * cols + i] = 1 - wx * wy * (1 - MIN_W);
        }
      }
    }

    /* 演示定稿的坡度光照；浓淡只乘最终 alpha，歌词区保留原有阅读掩膜。 */
    function paintField(fade) {
      if (!pixels) return;
      var rgb = rippleRGB.bass, data = pixels.data;
      for (var y = 1; y < rows - 1; y++) {
        for (var x = 1; x < cols - 1; x++) {
          var i = y * cols + x, o = i * 4;
          var dx = field[i + 1] - field[i - 1], dy = field[i + cols] - field[i - cols];
          var edge = Math.abs(dx * 0.65 + dy * 0.85), slope = Math.sqrt(dx * dx + dy * dy);
          var att = attMask ? attMask[i] : 1;
          var a = Math.min(0.22, (edge * 0.10 + slope * 0.035) * AUDIO_STRENGTH * 0.5) * (0.35 + 0.65 * envBass);
          data[o] = rgb[0]; data[o + 1] = rgb[1]; data[o + 2] = rgb[2];
          data[o + 3] = Math.round(Math.min(0.9, a * tune.bassOpacity * att * visualGain / AUDIO_STRENGTH) * 255);
        }
      }
      lc.putImageData(pixels, 0, 0);
      ctx.globalAlpha = fade; ctx.imageSmoothingEnabled = true;
      ctx.drawImage(low, 0, 0, width, height);
    }

    /* 压扁的椭圆环（水面透视），形状带一点随机扰动。 */
    function ringPath(w, r, phase) {
      ringCalls++;   // 测试探针：每次实际画一层环都计数
      var x = w.x * width, y = w.y * height;
      ctx.beginPath();
      for (var n = 0; n <= 88; n++) {
        var a = n / 88 * Math.PI * 2;
        var def = 1 + Math.sin(a * 3 + w.phase + phase) * 0.014 + Math.sin(a * 7 - w.age) * 0.005;
        var px = x + Math.cos(a) * r * def, py = y + Math.sin(a) * r * 0.68 * def;
        if (n === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
    }

    function drawAudioRing(w, life, fade) {
      var hat = w.kind === 'high', kick = w.kind === 'low';
      var end = life < 0.30 ? 1 : Math.pow(Math.max(0, (1 - life) / 0.70), 1.5);
      if (w.fading) end *= Math.min(1, (w.life - w.age) / 0.35);
      var baseAlpha = Math.min(1, w.age / 0.06) * 1.4 * fade * visualGain / AUDIO_STRENGTH;
      var power = Math.max(0.25, Math.min(1, (w.power - 0.35) / 1.2));
      var dim = Math.min(width, height), gap = hat ? 5 : 10;
      var reach = Math.min(dim * (hat ? 0.11 : 0.24), dim * ((hat ? 0.05 : kick ? 0.15 : 0.13) + power * 0.12));
      var radius = 4 + reach * Math.min(1, life * 1.15);
      var layers = Math.max(3, Math.min(hat ? 6 : 9, Math.floor(radius / gap)));
      var opacity = hat ? tune.hatOpacity : tune.beatOpacity;
      for (var k = 0; k < layers; k++) {
        var r = radius - k * gap;
        if (r < 1.5) continue;
        var alpha = Math.min(0.94, baseAlpha * end * Math.pow(1 - k / layers, 1.15) * (hat ? 0.75 : 1) * opacity);
        if (alpha <= 0.006) continue;
        ringPath(w, r, k * 0.16);
        if (hat) {
          ctx.strokeStyle = rgbStr(rippleRGB.backdrop); ctx.lineWidth = 3; ctx.globalAlpha = alpha * 0.3; ctx.stroke();
        }
        ctx.strokeStyle = strokeOf(w.kind); ctx.lineWidth = hat ? 1.05 : 0.8;
        ctx.globalAlpha = alpha; ctx.stroke();
      }
    }

    function draw() {
      clear();
      ringCalls = 0;   // 探针：本轮绘制实际画了几层环
      if (reduce && reduce.matches) return;
      computeAttMask();   // 歌词区衰减掩膜（布局/尺寸变化后重算，带 key 记忆）
      /* 颜色分工：bass 光波 / 鼓点 / 军鼓 / 镲片 各吃自己的色（由 CSS 变量给，
         随封面主色解算）；指针波与尾流仍用主题强调色。
         颜色只在主题/封面变化时变，由 sync() 重读并缓存（不每帧 getComputedStyle）。 */
      var fade = drain > 0 ? Math.min(1, drain / 0.4) : 1;
      var s = baseStrength();
      /* 调试倍率只改变绘制透明度。 */
      var vis = Math.min(1.5, s * visualGain);
      if (fieldEnergy > 0.000005) paintField(fade);
      for (var i = 0; i < waves.length; i++) {
        var w = waves[i], p = w.age / w.life;
        if (w.kind === 'bass') continue;
        if (w.origin === 'audio') { drawAudioRing(w, p, fade); continue; }
        var birth = Math.min(1, w.age / 0.10), end = Math.pow(1 - p, 1.8);
        var reach = Math.min(width, height) * (0.44 + w.power * 0.14);
        var radius = 8 + reach * (1 - Math.pow(1 - p, 2));
        var audio = w.origin === 'audio';
        /* 指针保留四层主环/回声；音频波已交给 drawAudioRing。 */
        var layers = 4;
        var echo = [1, 0.42, 0.24, 0.13];
        var kindMul = (audio && w.kind === 'high') ? 0.72 : 1;
        ctx.strokeStyle = audio ? strokeOf(w.kind) : 'rgb(' + rippleRGB.pointer.join(',') + ')';
        for (var k = 0; k < layers; k++) {
          var r = radius - k * (audio ? 9 : 10 + w.power * 5) * (1 - p * 0.45);
          if (r < 3) continue;
          var base = audio ? 0.52 * echo[k] : (0.60 - k * 0.105);
          var alpha = birth * end * base * vis * fade * kindMul;
          ringPath(w, r, k * 0.3);
          ctx.lineWidth = k === 0 ? 5 : 2.5; ctx.globalAlpha = alpha * 0.075; ctx.stroke();
          ctx.lineWidth = k === 0 ? 1.25 : 0.7; ctx.globalAlpha = alpha; ctx.stroke();
        }
        if (!audio && w.age < 0.55) {
          ctx.globalAlpha = (1 - w.age / 0.55) * 0.8 * Math.min(1.2, vis) * fade; ctx.lineWidth = 0.8;
          ctx.beginPath(); ctx.arc(w.x * width, w.y * height, 2 + w.age * 14, 0, Math.PI * 2); ctx.stroke();
        }
      }
      if (trail.length > 1) {
        ctx.strokeStyle = 'rgb(' + rippleRGB.pointer.join(',') + ')';
        for (var t = 1; t < trail.length; t++) {
          ctx.globalAlpha = Math.max(0, 1 - trail[t].age / 0.65) * 0.45 * Math.min(1.2, vis) * fade;
          ctx.lineWidth = 0.65 + 1.8 * (1 - trail[t].age / 0.65);
          ctx.beginPath();
          ctx.moveTo(trail[t - 1].x * width, trail[t - 1].y * height);
          ctx.lineTo(trail[t].x * width, trail[t].y * height);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }

    function breathe() {
      timer = 0;
      if (blocked() || !playing) return;
      /* 真实音频可读时停掉随机呼吸波（不再以随机波伪装音乐驱动）；
         捕获不可用时保留原先的降级呼吸。 */
      if (audioReady) { schedule(); return; }
      // 鼠标仍在缓慢移动时，不让呼吸波与交互争抢。
      if (performance.now() - inputAt < 4500) { schedule(); return; }
      drop(0.25 + Math.random() * 0.5, 0.3 + Math.random() * 0.4, 0.7);
      schedule();
    }
    function schedule() {
      if (!timer && playing && !blocked()) {
        timer = setTimeout(breathe, 5000 + Math.random() * 2500);
      }
    }
    function wake() {
      if (blocked() || (!playing && drain <= 0)) return;
      if (!needsFrame()) { schedule(); return; }
      clearTimeout(timer); timer = 0;
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
    }
    function frame(now) {
      raf = 0;
      if (blocked()) { stop(); return; }
      var dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      if (!playing) {
        drain = Math.max(0, drain - dt);
        if (!drain) {
          waves.length = 0; trail.length = 0;
          if (field) { field.fill(0); previous.fill(0); }
          fieldEnergy = bassField = 0; clear(); return;
        }
      }
      for (var i = waves.length - 1; i >= 0; i--) {
        waves[i].age += dt;
        if (waves[i].age >= waves[i].life) waves.splice(i, 1);
      }
      for (var t = trail.length - 1; t >= 0; t--) {
        trail[t].age += dt;
        if (trail[t].age > 0.65) trail.splice(t, 1);
      }
      accumulator += dt;
      if (fieldEnergy > 0.00002) {
        var steps = 0;
        while (accumulator >= 1 / 60 && steps < 3) { stepField(); accumulator -= 1 / 60; steps++; }
      } else accumulator = 0;
      if (!waves.length && !trail.length && fieldEnergy < 0.00002) {
        fieldEnergy = bassField = 0;
        if (field) { field.fill(0); previous.fill(0); }
      }
      draw();
      if (needsFrame()) raf = requestAnimationFrame(frame);
      else { last = 0; schedule(); }
    }

    function sync() {
      if (destroyed) return;
      stop(); attKey = ''; resetPointer();
      if (reduce && reduce.matches) {
        waves.length = 0; trail.length = 0;
        if (field) { field.fill(0); previous.fill(0); }
        fieldEnergy = 0; bassField = 0; drain = 0; stopAnalysis(); clear(); return;
      }
      if (shot()) { stopAnalysis(); return; }   // 保留最后一帧及波的年龄（分析也真停）
      size();
      readRippleRGB();   // 主题/封面变化后重读三层色（--rl-bass/kick/mid/hat）
      if (!blocked()) {
        /* 恢复可见：重建时间基准，清理过期起音历史，避免补发积压鼓点。 */
        if (audioReady && playing) startAnalysis(); else stopAnalysis();
        draw(); wake();
      } else {
        stopAnalysis();
      }
    }
    function resume() {
      if (destroyed || playing) return;
      playing = true; drain = 0;
      lastRead = 0; warmupUntil = performance.now() + WARMUP_MS;   // 恢复后重新预热
      buildAudio();
      if (audioReady && !blocked()) startAnalysis();
      sync();
    }
    function pause(immediate) {
      if (destroyed) return;
      if (!playing && immediate !== true) return;   // audio 的事件对象不视作 immediate
      playing = false;
      stopAnalysis();
      drain = immediate === true ? 0 : 0.4;
      if (immediate === true) { waves.length = 0; trail.length = 0; }
      sync();
    }

    function emptied() { detachAudio(); pause(); }
    function resetSignal() {
      waves.length = 0; trail.length = 0;
      if (field) { field.fill(0); previous.fill(0); }
      fieldEnergy = bassField = 0;
      resetAnalysis(performance.now());
      if (!blocked()) draw();
    }

    function position(e) {
      var r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, t: performance.now() };
    }
    function allowed(e) {
      return playing && !blocked() && e.isPrimary !== false && e.pointerType !== 'touch';
    }
    function move(e) {
      if (!allowed(e)) return;
      var p = position(e);
      inputAt = p.t;
      if (point) {
        var dx = (p.x - point.x) * width, dy = (p.y - point.y) * height;
        var dist = Math.sqrt(dx * dx + dy * dy);
        var speed = dist / Math.max(1, p.t - point.t);
        travel = speed > 0.055 ? travel + dist : 0;
        sinceInject = speed > 0.055 ? sinceInject + dist : 0;
        /* 指针不再「见动就喂」：累计走够 8px 才落一笔，波才散得开；慢速游走完全不落笔。 */
        if (speed > 0.07 && sinceInject > 8) {
          trail.push({ x: p.x, y: p.y, age: 0 });
          if (trail.length > MAX_TRAIL) trail.shift();
          inject(p.x, p.y, 1.6, Math.min(1.4, speed) * baseStrength() * 0.35);
          sinceInject = 0;
          wake();
        }
        if (travel > 30 && p.t - emitted > 130) {
          drop(p.x, p.y, Math.min(1.0, 0.35 + speed * 0.3));
          travel = 0; emitted = p.t;
        }
      }
      point = p;
    }
    function down(e) {
      if (!playing || blocked() || e.isPrimary === false || e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest('button,input')) return;
      var p = position(e);
      inputAt = p.t;
      drop(p.x, p.y, 1.8);
    }

    function watchDpr() {
      if (!window.matchMedia) return;
      if (dprQuery && dprQuery.removeEventListener) dprQuery.removeEventListener('change', dprChanged);
      dprQuery = window.matchMedia('(resolution: ' + window.devicePixelRatio + 'dppx)');
      if (dprQuery.addEventListener) dprQuery.addEventListener('change', dprChanged);
    }
    function dprChanged() { watchDpr(); sync(); }

    var resize = window.ResizeObserver ? new ResizeObserver(sync) : null;
    if (resize) resize.observe(canvas);
    var visibility = window.IntersectionObserver ? new IntersectionObserver(function (entries) {
      inView = entries[0].isIntersecting; sync();
    }) : null;
    if (visibility) visibility.observe(canvas);
    var classes = window.MutationObserver ? new MutationObserver(sync) : null;
    if (classes) classes.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    if (reduce && reduce.addEventListener) reduce.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('resize', sync);
    scene.addEventListener('pointermove', move, pointerOptions);
    scene.addEventListener('pointerdown', down, pointerOptions);
    scene.addEventListener('pointerleave', resetPointer, pointerOptions);
    scene.addEventListener('pointercancel', resetPointer, pointerOptions);
    if (audio) {
      audio.addEventListener('play', resume);
      audio.addEventListener('pause', pause);
      audio.addEventListener('ended', pause);
      audio.addEventListener('emptied', emptied);
      audio.addEventListener('seeking', resetSignal);
    }
    watchDpr();
    // 初始状态跟随当前 audio（可能是恢复的“在播”态，也可能未播）
    playing = !!(audio && !audio.paused && !audio.ended);
    sync();

    return {
      resume: resume,
      pause: pause,
      /* 测试用：读波数 / 手动喂一圈（与 __playerDebug 同类的探针） */
      stats: function () {
        return {
          waves: waves.length, trail: trail.length, field: fieldEnergy, playing: playing,
          raf: !!raf, w: width, h: height, cols: cols, rows: rows,
          strength: baseStrength(), gain: visualGain, audioWaves: audioWaveCount(),
          /* 三层色（测试用）：当前实际用的 bass/kick/mid/hat RGB。 */
          colors: { bass: rippleRGB.bass.slice(), kick: rippleRGB.kick.slice(), mid: rippleRGB.mid.slice(), hat: rippleRGB.hat.slice() },
          mask: attMask ? (function () { var m = 1; for (var i = 0; i < attMask.length; i++) if (attMask[i] < m) m = attMask[i]; return m; })() : null
        };
      },
      poke: function (x, y, strong) { drop(x, y, strong ? 1.8 : 0.8); return waves.length; },
      /* 换歌/换主题后重读三层色（applyAmbient 写入 CSS 变量后调用）。 */
      refreshPalette: function () { readRippleRGB(); if (!blocked()) { draw(); wake(); } },
      /* 测试用：音频链状态 / 直接喂一个低频包络 / 喂一次音频瞬态（真机走同一条 readSignal） */
      audioState: function () {
        return {
          ready: audioReady, analysing: analysisOn, playing: playing,
          envBass: envBass, onsets: onsetCount, bassField: bassField,
          waves: waves.length, audioWaves: audioWaveCount(), gain: visualGain,
          kinds: Object.assign({}, kindCounts),
          activeAudioWaves: audioWaveCount(true), signal: signalStats,
          /* 起音内部量（调试/校准用）：快包络 / 慢背景 / 谱通量 / 通量背景 */
          eFast: envs ? envs.bass.fast : 0, eSlow: envs ? envs.bass.slow : 0,
          mFast: envs ? envs.mid.fast : 0, mSlow: envs ? envs.mid.slow : 0,
          hFast: envs ? envs.high.fast : 0, hSlow: envs ? envs.high.slow : 0,
          bf: fluxBg ? fluxBg.bass : 0, mf: fluxBg ? fluxBg.mid : 0, hf: fluxBg ? fluxBg.high : 0
        };
      },
      /* 只读诊断（按需调用；不进卡片 state、不落盘、不改调度）。
         字段按「采集链 / 轨道 / 频谱 / 分析 / 调度」分组，避免把 ready=false 当成错误分类。 */
      diagnostics: function () {
        var track = capturedTrack;
        return {
          audioContext: { exists: !!audioCtx, state: audioCtx ? String(audioCtx.state) : null },
          capture: {
            supported: audioSupported(),
            ready: audioReady,
            analysing: analysisOn,
            building: audioBuilding,
            lastAttachOk: lastAttachOk,
            lastAttachAt: lastAttachAt || null,
            lastError: lastCaptureError
          },
          streamTrack: track ? { readyState: String(track.readyState), muted: !!track.muted, enabled: !!track.enabled } : null,
          spectrum: sampleSpectrum(),
          analysis: {
            envBass: round3(envBass),
            onsets: onsetCount,
            kinds: Object.assign({}, kindCounts),
            lastReadAt: lastRead || null,
            signal: signalStats ? {
              lowRatio: round3(signalStats.lowRatio),
              bassFlux: round3(signalStats.bf),
              fluxBgLow: round3(signalStats.bgLow),
              highFlux: round3(signalStats.highFlux)
            } : null
          },
          scheduler: {
            playing: playing,
            hidden: !!document.hidden,
            inView: inView,
            reducedMotion: !!(reduce && reduce.matches),
            shot: shot(),
            blocked: blocked(),
            width: width, height: height,
            waves: waves.length, audioWaves: audioWaveCount()
          }
        };
      },
      /* 测试探针：喂单值低频包络，真实播放始终走 FFT。 */
      audioPoke: function (level) { return readSignal(performance.now(), level == null ? 0.08 : level); },
      pokeOnset: function (power, kind) { return triggerOnset(power == null ? 1.2 : power, kind === 'mid' ? 'mid' : (kind === 'high' ? 'high' : 'low'), performance.now()); },
      /* 测试探针：单独画一个波，回报实际画了几层环（验证各类的圈数预算）。 */
      ringLayers: function (kind) {
        var saved = waves.slice(), savedTrail = trail.slice();
        waves.length = 0; trail.length = 0;
        waves.push({ x: 0.5, y: 0.5, age: 0.5, power: 1.0, origin: 'audio', kind: kind === 'bass' ? 'bass' : kind === 'high' ? 'high' : (kind === 'low' ? 'low' : 'mid'), life: 1.2, phase: 0 });
        draw();
        var n = ringCalls;
        waves.length = 0;
        for (var i = 0; i < saved.length; i++) waves.push(saved[i]);
        for (var t = 0; t < savedTrail.length; t++) trail.push(savedTrail[t]);
        return n;
      },
      /* 调试倍率保留，纯绘制参数，不再出现在玩具箱或存储中。 */
      setGain: function (g) { if (isFinite(g)) visualGain = Math.max(0.2, Math.min(4, Number(g))); if (!blocked()) draw(); return visualGain; },
      getTune: getTune,
      setTune: setTune,
      resetTune: function () { return setTune(null); },
      defaults: function () { return Object.assign({}, RIPPLE_DEFAULTS); },
      onTune: function (fn) { tuneListeners.push(fn); },
      resetAnalysis: function () { resetAnalysis(performance.now()); },
      /* 测试用：清场（波包 / 尾流 / 高度场 / 包络 / 起音历史）——夹具间彻底隔离。 */
      clear: function () {
        waves.length = 0; trail.length = 0;
        if (field) { field.fill(0); previous.fill(0); }
        fieldEnergy = 0; bassField = 0; drain = 0;
        resetAnalysis(performance.now());
        attKey = ''; draw();
      },
      destroy: function () {
        if (destroyed) return;
        destroyed = true; stop(); detachAudio(); waves.length = 0; trail.length = 0; clear();
        if (resize) resize.disconnect();
        if (visibility) visibility.disconnect();
        if (classes) classes.disconnect();
        if (reduce && reduce.removeEventListener) reduce.removeEventListener('change', sync);
        if (dprQuery && dprQuery.removeEventListener) dprQuery.removeEventListener('change', dprChanged);
        document.removeEventListener('visibilitychange', sync);
        window.removeEventListener('resize', sync);
        scene.removeEventListener('pointermove', move, pointerOptions);
        scene.removeEventListener('pointerdown', down, pointerOptions);
        scene.removeEventListener('pointerleave', resetPointer, pointerOptions);
        scene.removeEventListener('pointercancel', resetPointer, pointerOptions);
        if (audio) {
          audio.removeEventListener('play', resume);
          audio.removeEventListener('pause', pause);
          audio.removeEventListener('ended', pause);
          audio.removeEventListener('emptied', emptied);
          audio.removeEventListener('seeking', resetSignal);
        }
      }
    };
  }

  function renderLyrics() {
    var has = state.lyricLines.length > 0;
    player.setAttribute('data-haslyrics', has ? '1' : '0');
    syncPanels(true);   // 可见层若变了，做一次交叉淡入淡出
    var html = '';
    if (!has) {
      /* 无词不再显示「暂无歌词」—— 改由频谱接管（motion 5） */
      html = '';
    } else {
      for (var i = 0; i < state.lyricLines.length; i++) {
        html += '<p class="lyric-line" data-i="' + i + '"><span class="lyric-text">' + esc(state.lyricLines[i].text) + '</span></p>';
      }
    }
    stopLyricFrames();
    lyrics.innerHTML = has ? '<div class="lyric-flow">' + html + '</div>' : '';
    lyricGeometry = { nodes: Array.from(lyrics.querySelectorAll('.lyric-line')), centers: [], slopes: [], clock: [], content: lyrics.firstElementChild, height: 0, width: 0, maxScroll: 0, residual: 0, painted: [] };
    lyricNeedsMeasure = true;
    buildLyricClock();
    syncStripLyricFont();
  }

  function renderChrome() {
    if (lyricAlign && (state.page !== 'play' || state.drawer || (searchPage && !searchPage.hidden))) closeLyricAlign();
    player.setAttribute('data-page', state.page);
    player.setAttribute('data-drawer', state.drawer ? '1' : '0');
    player.setAttribute('data-search', (searchPage && !searchPage.hidden) ? '1' : '0');
    syncLyricFrames();
    drawerScrim.hidden = !(player.getAttribute('data-layout') === 'wide' && state.drawer);

    // 搜索入口按钮：已开时提示「收起搜索」
    var seBtn = $('searchEntryBtn');
    if (seBtn) {
      var sOpen = !!(searchPage && !searchPage.hidden);
      seBtn.setAttribute('aria-expanded', sOpen ? 'true' : 'false');
      var sLabel = sOpen ? '收起搜索' : '搜索歌曲';
      seBtn.title = sLabel;
      seBtn.setAttribute('aria-label', sLabel);
    }

    var qBtn = $('queueBtn');
    var lay = player.getAttribute('data-layout');
    var isLong = lay === 'long';
    qBtn.classList.toggle('is-static', isLong);
    qBtn.disabled = isLong;
    var qLabel = isLong ? '播放队列（常驻显示）'
      : (lay === 'compact'
        ? (state.page === 'queue' ? '回到播放' : '打开队列')
        : (state.drawer ? '收起队列' : '展开队列'));
    qBtn.title = qLabel;
    qBtn.setAttribute('aria-label', qLabel);
  }

  /* ============================================================
     歌词
     ============================================================ */
  var lyricIndex = -1;
  var lyricGen = 0;
  var lyricBaseOffset = 0;     // 词源自带的提前量（ms）；绝不回写到用户调整
  var lyricAlign = null;      // 草稿，只在「完成」时写 raw / playlist
  var lyricPress = null;
  var lyricAlignRaf = 0;
  var lyricHintTimer = 0, lyricHintCount = 0;
  var lyricSuppressClickUntil = 0;
  var LYRIC_OFFSET_LIMIT = 600000;

  /* 标题靠近宿主正文，歌词峰值比标题小3px；字体沿用现有栈。
   * 行数是软约束，空间不足时守住11px；宽高增加也不把字推大。 */
  var LYRIC_VIEW = { wide: { rows: 10, preference: .85 }, long: { rows: 6, preference: 1.10 }, compact: { rows: 5, preference: .90 } };
  var LYRIC_WAVE_PEAK = .15;
  var lyricGeometry = { nodes: [], centers: [], slopes: [], clock: [], content: null, height: 0, width: 0, maxScroll: 0, residual: 0, painted: [] };
  var lyricFlowRaf = 0, lyricInView = true, lyricFocus = 0;
  var lyricFrameAt = 0, lyricFrameEpoch = 0, lyricFrameRecoveries = 0;
  var lyricNeedsMeasure = true, lyricSurfaceStopped = false, lyricHostVisible = true;
  var lyricMeasureRaf = 0, lyricLifecycleStop = null, lyricEnvelopeStop = null;
  var lyricReturn = null;

  // 单调三次插值：长短句交替、时间间隔不等时，行中心和波峰速度都连续。
  function lyricSlopes(points, x, y) {
    return points.map(function (p, i) {
      if (!i || i === points.length - 1) return 0;
      var h0 = p[x] - points[i - 1][x], h1 = points[i + 1][x] - p[x];
      var d0 = (p[y] - points[i - 1][y]) / h0, d1 = (points[i + 1][y] - p[y]) / h1;
      if (!(d0 > 0 && d1 > 0)) return 0;
      var w0 = 2 * h1 + h0, w1 = h1 + 2 * h0;
      return (w0 + w1) / (w0 / d0 + w1 / d1);
    });
  }
  function lyricInterpolate(a, b, slopeA, slopeB, fraction, dx) {
    var t = Math.max(0, Math.min(1, fraction)), t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * dx * slopeA
      + (-2 * t3 + 3 * t2) * b + (t3 - t2) * dx * slopeB;
  }
  function buildLyricClock() {
    var clock = [];
    state.lyricLines.forEach(function (line, i) {
      var last = clock[clock.length - 1];
      if (last && line.t === last.t) { last.f = i; return; } // 同刻翻译/双语不制造零时长段
      if (last && line.t - last.t > 12) clock.push({ t: line.t - 6, f: last.f }); // 长间奏先停留，接近下一句再流入
      clock.push({ t: line.t, f: i });
    });
    var slopes = lyricSlopes(clock, 't', 'f');
    clock.forEach(function (p, i) { p.slope = slopes[i]; });
    lyricGeometry.clock = clock;
  }
  function lyricFocusAt(time) {
    var clock = lyricGeometry.clock;
    if (!clock.length || time <= clock[0].t) return clock.length ? clock[0].f : 0;
    for (var i = 1; i < clock.length; i++) {
      if (time < clock[i].t) {
        var a = clock[i - 1], b = clock[i], dt = b.t - a.t;
        return lyricInterpolate(a.f, b.f, a.slope, b.slope, (time - a.t) / dt, dt);
      }
    }
    return clock[clock.length - 1].f;
  }
  function lyricCenterAt(focus) {
    var g = lyricGeometry, n = Math.max(0, Math.min(g.centers.length - 1, focus));
    var a = Math.floor(n), b = Math.min(a + 1, g.centers.length - 1);
    return a === b ? g.centers[a] : lyricInterpolate(g.centers[a], g.centers[b], g.slopes[a], g.slopes[b], n - a, 1);
  }
  function scrollLyricPosition(target) {
    var g = lyricGeometry;
    target = Math.max(0, Math.min(g.maxScroll, target));
    lyrics.scrollTop = target;
    // Chromium 的 scrollTop 可能舍入到整像素，用内容层补回慢流动的亚像素。
    g.residual = lyrics.scrollTop - target;
    if (g.content) g.content.style.transform = 'translateY(' + g.residual.toFixed(4) + 'px)';
  }
  function paintLyricFlow() {
    if (isStrip()) return;
    var g = lyricGeometry;
    if (!g.nodes.length || !g.centers.length || lyricAlign) return;
    var still = reducedMotion() || SHOT;
    lyricFocus = still ? Math.max(0, lyricIndex) : lyricFocusAt(lyricTimeAt(liveProgress()));
    // 先读回 scrollTop，再写波峰样式；写完样式才读几何会强迫每帧再算一次样式。
    if (state.follow) {
      var target = lyricCenterAt(lyricFocus) - g.height / 2;
      if (lyricReturn) {
        var p = Math.min(1, (performance.now() - lyricReturn.at) / 500);
        target = lyricReturn.from + (target - lyricReturn.from) * (p * p * (3 - 2 * p));
        if (p === 1) lyricReturn = null;
      }
      scrollLyricPosition(target);
    }
    var first = Math.max(0, Math.floor(lyricFocus) - 4), last = Math.min(g.nodes.length - 1, Math.ceil(lyricFocus) + 4);
    var flowing = canFlowLyrics();
    var active = [];
    for (var i = first; i <= last; i++) active.push(i);
    g.painted.forEach(function (i) {
      if (i >= first && i <= last) return;
      g.nodes[i].style.removeProperty('--lyric-scale');
      g.nodes[i].style.removeProperty('--lyric-opacity');
      g.nodes[i].style.removeProperty('--lyric-strength');
      g.nodes[i].classList.remove('is-flowing');
    });
    active.forEach(function (i) {
      var strength = Math.exp(-.5 * Math.pow(i - lyricFocus, 2));
      var node = g.nodes[i];
      // 位移/缩放逐帧保留精度；肉眼不可分的色阶合并，免得长句每帧反复栅格化。
      setLyricStyle(node, '--lyric-scale', (still ? 1 : 1 + g.wavePeak * strength).toFixed(5));
      setLyricStyle(node, '--lyric-opacity', (.65 + .35 * strength).toFixed(3));
      /* 色相插值曲线：原来是三次方（焦点行只到 68%），任何强调色都被 --lyric-near 的灰
       * 稀释成「深灰」，看起来只有黑白。1.8 次方让焦点行到 ~82%，相邻行 ~42% ——
       * 仍然只集中在焦点附近，但颜色立得住。 */
      setLyricStyle(node, '--lyric-strength', (Math.pow(strength, 1.8) * 100).toFixed(0) + '%');
      if (node.classList.contains('is-flowing') !== flowing) node.classList.toggle('is-flowing', flowing);
    });
    g.painted = active;
  }
  function setLyricStyle(node, key, value) {
    if (node.style.getPropertyValue(key) !== value) node.style.setProperty(key, value);
  }
  function cancelLyricFrame() {
    if (lyricFlowRaf) cancelAnimationFrame(lyricFlowRaf);
    lyricFlowRaf = 0;
    lyricFrameAt = 0; lyricFrameEpoch++;
  }
  function stopLyricFrames() {
    cancelLyricFrame();
    // 只为波峰附近最多十行留合成层；暂停/浏览/离屏时释放，长歌词不会堆满 GPU 层。
    if (lyricGeometry) lyricGeometry.painted.forEach(function (i) { lyricGeometry.nodes[i].classList.remove('is-flowing'); });
  }
  function canFlowLyrics() {
    var g = lyricGeometry;
    var base = player.getAttribute('data-layout') !== 'strip' && !SHOT && !reducedMotion() && lyricSurfaceVisible() && lyricInView && !lyricAlign && state.follow
      // 宽窗歌单是局部浮层，露出的歌词继续流动；窄卡队列/搜索整面替换才暂停。
      && !lyricNeedsMeasure && g.nodes.length > 0 && g.height > 0 && g.width > 0 && g.centers.length === g.nodes.length && state.page === 'play'
      && player.getAttribute('data-search') !== '1';
    if (!base) return false;
    /* 回位动画在跑的时候不看时钟、也不看 seeking：
     * 点歌词跳转必然经过一段 seeking，那几帧把动画掐了，用户看到的就是瞬移。 */
    if (lyricReturn) return true;
    var clock = g.clock, time = lyricTimeAt(liveProgress()), moving = false;
    for (var i = 1; i < clock.length; i++) {
      if (time >= clock[i - 1].t && time < clock[i].t) { moving = clock[i].f !== clock[i - 1].f; break; }
    }
    return !audio.seeking && !audio.paused && !audio.ended && audio.readyState >= 3 && moving;
  }
  function startLyricFrames() {
    // 搬窗时浏览器可能撤掉待执行帧，业务句柄仍非零。媒体事件是低频兜底，
    // 不增加常驻 timer，也不在正常每帧里读布局。
    if (lyricFlowRaf && performance.now() - lyricFrameAt > 250) {
      stopLyricFrames(); lyricFrameRecoveries++;
    }
    if (lyricFlowRaf || !canFlowLyrics()) return;
    var epoch = lyricFrameEpoch;
    lyricFrameAt = performance.now();
    var handle = lyricFlowRaf = requestAnimationFrame(function () {
      if (epoch !== lyricFrameEpoch || handle !== lyricFlowRaf) return;
      // 先清当前帧，再更新。updateLyricIndex 内的启动入口只会登记下一枚帧。
      lyricFlowRaf = 0; lyricFrameAt = performance.now();
      if (!lyricSurfaceVisible()) { stopLyricFrames(); return; }
      // 保留当前句的语义时间戳；视觉波峰可以提前流向下一句。
      updateLyricIndex(false);
      startLyricFrames();
    });
  }
  function syncLyricFrames() {
    if (!lyricGeometry) return;
    stopLyricFrames();
    if (!canFlowLyrics()) lyricReturn = null;
    if (lyricSurfaceVisible()) paintLyricFlow();
    startLyricFrames();
  }
  function lyricSurfaceVisible() {
    return !lyricSurfaceStopped && lyricHostVisible && !document.hidden;
  }
  function refreshLyricVisibility() {
    // 仅在恢复/无效可见性时读，避免迟到的离屏通知永久阻止启动。
    var r = lyricWrap.getBoundingClientRect(), f = frame.getBoundingClientRect();
    lyricInView = lyricSurfaceVisible() && r.width > 0 && r.height > 0
      && r.right > Math.max(0, f.left) && r.left < Math.min(window.innerWidth, f.right)
      && r.bottom > Math.max(0, f.top) && r.top < Math.min(window.innerHeight, f.bottom);
    return lyricInView;
  }
  function refreshLyricLayout() {
    var w = frame.clientWidth, h = frame.clientHeight;
    if (!(w > 0 && h > 0)) return;
    var next = choosePlayerLayout(w, h);
    // 首次挂载/迁窗可能连 frame 的 RO 也漏掉，正预算恢复后按真实形态补布局。
    if (next !== player.getAttribute('data-layout')) applyLayout();
  }
  function recoverLyricSurface() {
    lyricNeedsMeasure = true;
    if (!lyricSurfaceVisible()) { stopLyricFrames(); return; }
    // 可见面恢复只取消帧句柄，不摘合成提示；连续缩放不反复销毁/创建附近行的层。
    cancelLyricFrame(); refreshLyricLayout(); measureLyricTop();
    if (!refreshLyricVisibility()) { stopLyricFrames(); return; }
    sizeLyricPad();
    // 恢复事件可能早于宿主提交新尺寸，下一帧再测一次；仍为零则等 RO/媒体脉冲。
    if (!lyricMeasureRaf) lyricMeasureRaf = requestAnimationFrame(function () {
      lyricMeasureRaf = 0;
      if (!lyricSurfaceVisible()) return;
      refreshLyricLayout(); measureLyricTop();
      if (refreshLyricVisibility()) sizeLyricPad();
    });
  }
  function recoverLyricOnMediaPulse() {
    var g = lyricGeometry;
    if (!lyricSurfaceVisible() || !state.follow || lyricAlign || SHOT || reducedMotion()
      || state.page !== 'play' || player.getAttribute('data-search') === '1'
      || !g.nodes.length) return;
    // 真离屏只读矩形，不重排整首歌词；有效稳态完全不读几何。
    if (lyricNeedsMeasure || !g.height || !g.width) refreshLyricLayout();
    if (!lyricInView) {
      if (lyricNeedsMeasure || !g.height || !g.width) measureLyricTop();
      if (!refreshLyricVisibility()) return;
    }
    if (lyricNeedsMeasure || !g.height || !g.width || g.centers.length !== g.nodes.length) {
      measureLyricTop(); sizeLyricPad();
    }
    startLyricFrames();
  }
  function subscribeLyricSurface() {
    var hana = window.hana;
    if (!hana || lyricSurfaceStopped) return;
    if (!lyricLifecycleStop && hana.lifecycle && typeof hana.lifecycle.subscribe === 'function') {
      lyricLifecycleStop = hana.lifecycle.subscribe(function (s) {
        lyricHostVisible = !s || s.visible !== false;
        syncStripAmbient();
        recoverLyricSurface();
      });
    }
    if (!lyricEnvelopeStop && hana.envelope && typeof hana.envelope.subscribe === 'function') {
      lyricEnvelopeStop = hana.envelope.subscribe(function (s) { if (s) recoverLyricSurface(); });
    }
  }

  function validLyricOffset(v) {
    var n = typeof v === 'number' ? v : 0;
    return isFinite(n) ? Math.max(-LYRIC_OFFSET_LIMIT, Math.min(LYRIC_OFFSET_LIMIT, Math.round(n))) : 0;
  }
  function savedLyricOffset(t) { return validLyricOffset(t && t.raw && t.raw.lyricOffset); }
  function lyricTimeAt(mediaTime) {
    var off = lyricAlign ? lyricAlign.draft : savedLyricOffset(currentTrack());
    return mediaTime + (lyricBaseOffset + off) / 1000;
  }
  function describeLyricOffset(ms) {
    return ms ? '歌词' + (ms > 0 ? '提前 ' : '延后 ') + (Math.abs(ms) / 1000).toFixed(2) + 's' : '原始节奏';
  }

  function sizeLyricPad() {
    // 读外层真实预算：滚动容器的旧 padding 会撑住 clientHeight，不能拿它反推新高度。
    var h = lyricWrap.clientHeight, w = lyrics.clientWidth, g = lyricGeometry;
    if (!g) return;
    if (!h || !w) {
      stopLyricFrames();
      // 零尺寸不是可用的旧几何；换歌/迁窗初期必须留下一次重测需求。
      g.height = 0; g.width = 0; g.centers = []; g.slopes = []; g.maxScroll = 0;
      lyricNeedsMeasure = true;
      return;
    }
    var anchor = -1, distance = Infinity, anchorY = 0;
    if (!state.follow && !lyricAlign) g.centers.forEach(function (y, i) {
      var d = Math.abs(y - lyrics.scrollTop - g.height / 2);
      if (d < distance) { anchor = i; distance = d; anchorY = y - lyrics.scrollTop; }
    });
    var view = LYRIC_VIEW[player.getAttribute('data-layout')] || LYRIC_VIEW.long;
    var peakSize = Math.max(11, parseFloat(getComputedStyle($('trackTitle')).fontSize) - 3);
    // 峰值始终留在标题下方；极小预算时收幅度，避免基础字号跌破11px。
    g.wavePeak = Math.min(LYRIC_WAVE_PEAK, Math.max(0, peakSize / 11 - 1));
    var waveMax = 1 + g.wavePeak;
    player.style.setProperty('--lyric-wave-max', String(waveMax));
    var proposed = Math.min(w / waveMax / 12.5, (h / view.rows - 9) / (1.55 * waveMax)) * view.preference;
    var font = Math.max(11, Math.min(peakSize / waveMax, proposed));
    lyrics.style.setProperty('--lyric-font', font.toFixed(1) + 'px');
    var pad = h / 2;
    lyrics.style.paddingTop = pad + 'px';
    lyrics.style.paddingBottom = pad + 'px';
    if (g.content) g.content.style.transform = 'none';
    g.residual = 0; g.height = h; g.width = w;
    var reserves = g.nodes.map(function (node) { return node.firstElementChild.offsetHeight * g.wavePeak / 2 + 4.5; });
    g.nodes.forEach(function (node, i) {
      var reserve = reserves[i];
      node.style.paddingTop = reserve + 'px';
      node.style.paddingBottom = reserve + 'px';
    });
    g.centers = g.nodes.map(function (node) { return pad + node.offsetTop + node.offsetHeight / 2; });
    g.slopes = lyricSlopes(g.centers.map(function (y, i) { return { x: i, y: y }; }), 'x', 'y');
    // 行高在波峰动效中稳定，滚动范围只需在歌词/字号/容器尺寸重测后更新。
    g.maxScroll = Math.max(0, lyrics.scrollHeight - h);
    lyricNeedsMeasure = false;
    if (anchor >= 0 && g.centers[anchor] != null) lyrics.scrollTop = Math.max(0, g.centers[anchor] - anchorY);
    if (lyricAlign) { measureAlignLines(); paintLyricAlign(); }
    else { paintLyricFlow(); startLyricFrames(); }
  }

  function centerCurrentLine(instant) {
    if (!state.follow || lyricAlign) return;
    if (!instant && !reducedMotion() && !SHOT) lyricReturn = { from: lyrics.scrollTop - lyricGeometry.residual, at: performance.now() };
    else lyricReturn = null;
    paintLyricFlow(); startLyricFrames();
  }

  function updateLyricIndex(instant) {
    var idx = -1;
    var time = lyricTimeAt(liveProgress());
    for (var i = 0; i < state.lyricLines.length; i++) {
      if (state.lyricLines[i].t <= time + 0.001) idx = i; else break;
    }
    var previousIndex = lyricIndex, stripTransition = null;
    var stripTrackUid = state.currentUid || '';
    var stripSample = stripLyricSample;
    if (idx !== lyricIndex) {
      stripTransition = buildStripLyricTransition(previousIndex, idx, time, !!instant, stripSample, stripTrackUid);
      lyricIndex = idx;
      var nodes = lyricGeometry.nodes;
      for (var j = 0; j < nodes.length; j++) {
        var d = j - idx;
        nodes[j].classList.toggle('is-current', d === 0);
        nodes[j].classList.toggle('is-near', Math.abs(d) === 1);
        if (d === 0) nodes[j].setAttribute('aria-current', 'true');
        else nodes[j].removeAttribute('aria-current');
      }
    }
    stripLyricSample = { uid: stripTrackUid, generation: lyricGen, index: idx, time: time };
    if (instant) lyricReturn = null;
    renderStrip(stripTransition);
    syncStripLyricLead();
    paintLyricFlow(); startLyricFrames();
  }

  /* 歌词跟随：滚完停 3s 自动回归（motion 2）。
   * 去掉「回到当前歌词」按钮 —— 不再需要手动回。
   * 定时器在交互进行中不触发；每次滚动/指针交互重置计时。
   * 回位是「自愈」的：松手事件可能根本送不到（在卡片/窗口外松手、
   * 宿主自己接管了拖拽），所以不能把回位押在 pointerup 上 —— 只要 follow 关着，
   * 就必有一枚 3s 定时器在跑，到时把僵死的按压清掉再回位。 */
  var followTimer = 0;
  function clearFollowTimer() { if (followTimer) { clearTimeout(followTimer); followTimer = 0; } }
  function scheduleResume() {
    clearFollowTimer();
    if (state.follow || lyricAlign) return;
    followTimer = setTimeout(function () {
      followTimer = 0;
      if (lyricAlign) return;
      if (lyricPress && lyricPress.dragging) { scheduleResume(); return; }   // 校准拖拽中：不打扰，继续等
      clearLyricPress(true);   // 非拖拽的残留按压一定是僵死的（松手事件丢了）
      resumeFollow();
    }, 3000);
  }
  function pauseFollow() {
    if (lyricAlign) return;
    lyrics.classList.add('is-browsing');
    if (state.follow) state.follow = false;
    lyricReturn = null; stopLyricFrames();
    if (lyricGeometry.content) lyricGeometry.content.style.transform = 'none';
    lyricGeometry.residual = 0;
    scheduleResume();
  }
  function resumeFollow() {
    clearFollowTimer();
    state.follow = true;
    lyrics.classList.remove('is-browsing');
    centerCurrentLine(false);
  }

  /* 校准时用连续的「时间 → 行中心」插值，和阅读共用稳定行几何。
   * 播放时钟始终前进；鼠标只改变固定的提前量，停手/松手不会重新锚定音频时间。 */
  function measureAlignLines() {
    if (!lyricAlign) return;
    var nodes = lyrics.querySelectorAll('.lyric-line');
    lyricAlign.points = [];
    for (var i = 0; i < nodes.length; i++) {
      lyricAlign.points.push({ t: state.lyricLines[i].t, y: lyricGeometry.centers[i], node: nodes[i] });
    }
    lyricAlign.width = lyrics.clientWidth;
    lyricAlign.height = lyrics.clientHeight;
  }
  function alignPosition(time) {
    var pts = lyricAlign.points;
    if (!pts.length) return 0;
    if (time <= pts[0].t) return pts[0].y;
    for (var i = 1; i < pts.length; i++) {
      if (time < pts[i].t) {
        var prev = pts[i - 1], next = pts[i];
        return prev.y + (next.y - prev.y) * (time - prev.t) / (next.t - prev.t);
      }
    }
    return pts[pts.length - 1].y;
  }
  function alignDragScale() {
    var pts = lyricAlign.points, now = lyricTimeAt(liveProgress()), samples = [];
    for (var i = 1; i < pts.length; i++) {
      var dt = pts[i].t - pts[i - 1].t, dy = pts[i].y - pts[i - 1].y;
      if (Math.abs(pts[i].t - now) <= 20 && dt >= 0.15 && dt <= 12 && dy > 0) samples.push(dt * 1000 / dy);
    }
    samples.sort(function (a, b) { return a - b; });
    return Math.max(10, Math.min(250, samples.length ? samples[Math.floor(samples.length / 2)] : 80));
  }
  function paintLyricAlign() {
    if (!lyricAlign) return;
    if (lyricAlign.width !== lyrics.clientWidth || lyricAlign.height !== lyrics.clientHeight) measureAlignLines();
    updateLyricIndex(true);
    var position = alignPosition(lyricTimeAt(liveProgress()));
    scrollLyricPosition(position - lyrics.clientHeight / 2);
    var nearest = null, distance = Infinity;
    lyricAlign.points.forEach(function (p) {
      var d = Math.abs(p.y - position);
      if (d < distance) { nearest = p; distance = d; }
    });
    if (nearest !== lyricAlign.candidate) {
      if (lyricAlign.candidate) lyricAlign.candidate.node.classList.remove('is-align-candidate');
      if (nearest) nearest.node.classList.add('is-align-candidate');
      lyricAlign.candidate = nearest;
    }
    var label = describeLyricOffset(lyricAlign.draft);
    if ($('lyricAlignValue').textContent !== label) $('lyricAlignValue').textContent = label;
  }
  function stopAlignFrames() {
    if (lyricAlignRaf) cancelAnimationFrame(lyricAlignRaf);
    lyricAlignRaf = 0;
  }
  function startAlignFrames() {
    if (!lyricAlign || lyricAlignRaf || document.hidden || audio.paused) return;
    function frame() {
      lyricAlignRaf = 0;
      if (!lyricAlign || document.hidden) return;
      paintLyricAlign();
      if (!audio.paused) lyricAlignRaf = requestAnimationFrame(frame);
    }
    lyricAlignRaf = requestAnimationFrame(frame);
  }
  function hideLyricHint() {
    clearTimeout(lyricHintTimer);
    $('lyricAlignHint').hidden = true;
  }
  function openLyricAlign() {
    if (lyricAlign) return true;
    var t = currentTrack();
    if (!t || lyricState !== 'ready' || !state.lyricLines.length || !lyricWrap.clientHeight || state.page !== 'play') return false;
    lyricAlign = { uid: t.uid, gen: lyricGen, original: savedLyricOffset(t), draft: savedLyricOffset(t), points: [], saving: false };
    lyricReturn = null; stopLyricFrames();
    clearFollowTimer(); hideLyricHint();
    state.follow = false;
    lyrics.classList.remove('is-browsing');
    lyricWrap.classList.add('is-aligning');
    $('lyricAlignTools').hidden = false;
    $('lyricAlignGuide').hidden = false;
    // 上下都留足半屏：首句/末句也能到现在线，不受普通阅读 padding 的限制。
    sizeLyricPad();
    measureAlignLines(); paintLyricAlign(); startAlignFrames();
    return true;
  }
  function clearLyricPress(rollback) {
    var p = lyricPress;
    if (!p) return;
    clearTimeout(p.timer);
    lyricPress = null;
    if (p.dragging) lyricSuppressClickUntil = Date.now() + 350;
    lyricWrap.classList.remove('is-align-dragging');
    if (rollback && p.dragging && lyricAlign) { lyricAlign.draft = p.original; paintLyricAlign(); }
    try { if (lyricWrap.hasPointerCapture(p.id)) lyricWrap.releasePointerCapture(p.id); } catch (e) {}
    if (!lyricAlign) scheduleResume();
  }
  function closeLyricAlign() {
    clearLyricPress(false); stopAlignFrames();
    lyricAlign = null;
    lyricWrap.classList.remove('is-aligning', 'is-align-dragging');
    $('lyricAlignTools').hidden = true;
    $('lyricAlignGuide').hidden = true;
    lyrics.querySelectorAll('.is-align-candidate').forEach(function (el) { el.classList.remove('is-align-candidate'); });
    sizeLyricPad();
    lyricIndex = -1;
    state.follow = true;
    clearFollowTimer();
    lyrics.classList.remove('is-browsing');
    updateLyricIndex(true);
  }
  function changeLyricOffset(amount) {
    if (!lyricAlign || lyricAlign.saving) return;
    lyricAlign.draft = validLyricOffset(amount === null ? 0 : lyricAlign.draft + amount);
    paintLyricAlign();
  }
  function commitLyricAlign() {
    var edit = lyricAlign, t = currentTrack();
    if (!edit || edit.saving || !t || t.uid !== edit.uid || lyricGen !== edit.gen) return;
    edit.saving = true;
    var originals = state.tracks.filter(function (x) { return x.id === t.id; }).map(function (x) {
      return { track: x, present: Object.prototype.hasOwnProperty.call(x.raw, 'lyricOffset'), value: x.raw.lyricOffset };
    });
    setTrackLyricOffset(t, edit.draft);
    $('lyricAlignDone').disabled = true;
    savePlaylist().then(function (res) {
      $('lyricAlignDone').disabled = false;
      if (!res || !res.ok) {
        originals.forEach(function (x) { if (x.present) x.track.raw.lyricOffset = x.value; else delete x.track.raw.lyricOffset; });
        edit.saving = false;
        toast('歌词调整暂未保存，请重试');
        return;
      }
      if (lyricAlign === edit) closeLyricAlign();
      persistNow();
      toast(edit.draft ? describeLyricOffset(edit.draft).replace('歌词', '歌词已') : '歌词已恢复原始节奏');
    });
  }
  function beginAlignDrag(p) {
    if (!openLyricAlign() || lyricAlign.saving) return;
    p.dragging = true;
    p.original = lyricAlign.draft;
    p.scale = alignDragScale();  // 一次拖动只量一次，播放经过间奏也不改尺子
    lyricWrap.classList.add('is-align-dragging');
    try { lyricWrap.setPointerCapture(p.id); } catch (e) {}
    var selection = window.getSelection();
    if (selection) selection.removeAllRanges();
  }
  lyricWrap.addEventListener('wheel', function (e) {
    if (lyricAlign) { e.preventDefault(); return; }
    pauseFollow();
    if (lyricState === 'ready' && lyricHintCount < 3) {
      lyricHintCount++;
      hideLyricHint(); $('lyricAlignHint').hidden = false;
      lyricHintTimer = setTimeout(hideLyricHint, 2500);
    }
  }, { passive: false });
  lyricWrap.addEventListener('touchstart', pauseFollow, { passive: true });
  lyricWrap.addEventListener('touchmove', function () { scheduleResume(); }, { passive: true });
  lyricWrap.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 || e.pointerType !== 'mouse' || e.target.closest('.lyric-align-tools')) return;
    if (lyricState !== 'ready' || !state.lyricLines.length || (lyricAlign && lyricAlign.saving)) return;
    // 保留原生滚动条的拖拽，别把滚动条长按识别成歌词校准。
    if (e.clientX >= lyrics.getBoundingClientRect().right - 10) { pauseFollow(); return; }
    clearLyricPress(true);
    pauseFollow();   // 它已经立好 3s 自愈定时器，这里别再清：松手事件丢了也得能自己回位
    var p = lyricPress = { id: e.pointerId, x: e.clientX, y: e.clientY, dragging: false, timer: 0 };
    if (lyricAlign) { beginAlignDrag(p); e.preventDefault(); }
    else p.timer = setTimeout(function () { if (lyricPress === p) beginAlignDrag(p); }, 450);
  });
  lyricWrap.addEventListener('pointermove', function (e) {
    var p = lyricPress;
    if (!p || p.id !== e.pointerId) return;
    if (!p.dragging) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6) clearTimeout(p.timer);
      return;
    }
    e.preventDefault();
    lyricAlign.draft = validLyricOffset(p.original - (e.clientY - p.y) * p.scale);
    paintLyricAlign();
  });
  // 松手只停止拖动，绝不拿松手时刻重算偏移；工具保留，能继续试听/微调。
  lyricWrap.addEventListener('pointerup', function () { clearLyricPress(false); });
  lyricWrap.addEventListener('pointercancel', function () { clearLyricPress(true); });
  lyricWrap.addEventListener('lostpointercapture', function () { clearLyricPress(true); });
  lyricWrap.addEventListener('pointerleave', function () { if (lyricPress && !lyricPress.dragging) clearLyricPress(false); });
  window.addEventListener('pointerup', function () { clearLyricPress(false); });
  window.addEventListener('blur', function () { clearLyricPress(true); });
  lyrics.addEventListener('scroll', function () { if (!state.follow) scheduleResume(); }, { passive: true });
  lyrics.addEventListener('click', function (e) {
    if (lyricAlign || Date.now() < lyricSuppressClickUntil) return;
    var line = e.target.closest('.lyric-line');
    if (line) seekLyricLine(Number(line.getAttribute('data-i')));
  });
  /* 点一句歌词跳过去：音频立刻跳，视图滑过去。
   * 顺序很重要 —— 先立起回位动画（resumeFollow → centerCurrentLine(false)）再刷高亮；
   * 这里绝不能走 updateLyricIndex(true)，那一下瞬移会把刚立起来的动画抹掉。 */
  function seekLyricLine(i) {
    var line = state.lyricLines[i], t = currentTrack();
    if (!line || !t) return;
    var time = Math.max(0, line.t - (lyricBaseOffset + savedLyricOffset(t)) / 1000);
    if (isFinite(audio.duration) && audio.duration > 0) time = Math.min(time, audio.duration);
    markStripLyricDiscontinuity();
    try { audio.currentTime = time; } catch (e) { return; }
    state.progress = time;
    resumeFollow();
    updateLyricIndex(false);
    renderProgress(); persistNow();
  }
  $('lyricAlignEarlier').addEventListener('click', function () { changeLyricOffset(50); });
  $('lyricAlignLater').addEventListener('click', function () { changeLyricOffset(-50); });
  $('lyricAlignReset').addEventListener('click', function () { changeLyricOffset(null); });
  $('lyricAlignDone').addEventListener('click', commitLyricAlign);
  audio.addEventListener('play', startAlignFrames);
  audio.addEventListener('pause', function () { stopAlignFrames(); paintLyricAlign(); });
  audio.addEventListener('seeked', paintLyricAlign);
  ['play', 'playing', 'pause', 'ended', 'seeking', 'seeked', 'emptied', 'waiting'].forEach(function (name) { audio.addEventListener(name, syncLyricFrames); });
  document.addEventListener('visibilitychange', recoverLyricSurface);
  window.addEventListener('pagehide', function () {
    lyricSurfaceStopped = true; lyricNeedsMeasure = true;
    stopLyricFrames();
    if (lyricMeasureRaf) { cancelAnimationFrame(lyricMeasureRaf); lyricMeasureRaf = 0; }
    if (lyricLifecycleStop) { lyricLifecycleStop(); lyricLifecycleStop = null; }
    if (lyricEnvelopeStop) { lyricEnvelopeStop(); lyricEnvelopeStop = null; }
  });
  window.addEventListener('pageshow', function () {
    lyricSurfaceStopped = false;
    subscribeLyricSurface(); recoverLyricSurface();
  });
  window.addEventListener('hana-sdk-ready', subscribeLyricSurface);
  window.addEventListener('resize', recoverLyricSurface);
  audio.addEventListener('timeupdate', recoverLyricOnMediaPulse);
  audio.addEventListener('playing', recoverLyricOnMediaPulse);
  if (window.IntersectionObserver) new IntersectionObserver(function (entries) {
    lyricInView = entries[entries.length - 1].isIntersecting;
    if (lyricInView) recoverLyricSurface(); else syncLyricFrames();
  }).observe(lyricWrap);
  if (window.ResizeObserver) new ResizeObserver(function () {
    refreshLyricVisibility(); measureLyricTop(); sizeLyricPad();
  }).observe(lyricWrap);
  var lyricMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (lyricMotionQuery.addEventListener) lyricMotionQuery.addEventListener('change', syncLyricFrames);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { clearLyricPress(true); if (lyricAlign) closeLyricAlign(); }
  });

  /* 纯解析：候选歌词也会过 parseLrc，不能在这里改正在显示的词源偏移。 */
  function parseLrcDocument(text) {
    var re = /\[offset\s*:\s*([+-]?\d+)\s*\]/gi, match, offset = 0;
    while ((match = re.exec(String(text || '')))) offset = validLyricOffset(Number(match[1]));
    return { lines: parseLrc(text), advanceMs: offset };
  }

  /* LRC：[mm:ss.xx] 行级时间戳，一行可带多个 */
  /* 占位词识别：有些纯音乐曲目，歌词源会回一句「这似乎是一首纯音乐呢」「纯音乐，请欣赏」之类，
   * 当成正常歌词显示反而遮住背景。视作「无词」（交给涟漪/封面）。 */
  function lyricIsPlaceholder(lines) {
    if (!lines || !lines.length) return true;
    // 只看前 3 句，防误伤正经歌词
    var head = lines.slice(0, 3).map(function (l) { return String(l.text || ''); }).join(' ');
    if (!head.trim()) return true;
    return /纯音乐|請欣賞|请欣赏|尽情欣赏|無歌詞|无歌词|暂无歌词|instrumental/i.test(head);
  }

  /* ---------- 「原文（翻译）」拆分（只给横条呈现层用） ----------
   * 日文歌词常把中文翻译塞进句尾括号里，横条按一行自然换行会把中文拦腰折断。
   * 这里纯解析出 { main, sub }（括号本身去掉），交给横条显式排成两行；
   * state.lyricLines / parseLrc / 竖卡渲染一概不动。
   * 判定口径（全部满足才拆，否则返回 null 由调用方整行原样渲染）：
   *   1. 存在成对括号（半角 () / 全角（）【】），一行多个时只认最后那个；
   *   2. 该括号在句尾（其后只允许空白与破折号类收尾符）；
   *   3. 主行含日文假名 —— 纯中文行不拆；
   *   4. 括号内是正经译文（含汉字），且不是 Live/伴奏/Inst/ver./feat. 这类版本标注。 */
  var LYRIC_KANA = /[\u3040-\u309F\u30A0-\u30FF]/;
  var LYRIC_HAN = /[\u3400-\u4DBF\u4E00-\u9FFF]/;
  var LYRIC_BRACKETS = { '(': ')', '（': '）', '【': '】' };
  var LYRIC_TAIL = /^[\s\u3000\u2014\u2013\-~\uFF5E\u30FC\u2026\u30FB.,\u3001\uFF0C\u3002!\uFF01?\uFF1F]*$/;
  var LYRIC_NOTE = /(?:^|[^a-z])(?:live|inst|instrumental|off[\s\-]?vocal|tv[\s\-]?size|remix|ver|version|feat|cover|demo|acoustic)(?![a-z])|\u30E9\u30A4\u30D6|\u4F34\u594F|\u7EAF\u97F3\u4E50|\u65E0\u6B4C\u8BCD|\u7FFB\u5531|\u8BD5\u542C/i;
  function splitLyricTranslation(text) {
    var raw = String(text == null ? '' : text), i, ch;
    if (!raw) return null;
    var last = null;
    for (i = 0; i < raw.length; i++) {
      ch = raw.charAt(i);
      if (!(ch in LYRIC_BRACKETS)) continue;
      var end = raw.indexOf(LYRIC_BRACKETS[ch], i + 1);
      if (end < 0) continue;
      var inner = raw.slice(i + 1, end);
      if (/[()\uFF08\uFF09\u3010\u3011]/.test(inner)) continue;  // 嵌套/不配对：不当翻译
      last = { start: i, end: end, inner: inner };
      i = end;                                    // 多个括号时只认最后那个
    }
    if (!last) return null;
    var tail = raw.slice(last.end + 1);
    if (!LYRIC_TAIL.test(tail)) return null;
    var main = raw.slice(0, last.start).replace(/[\s\u3000]+$/, '');
    var sub = last.inner.replace(/^[\s\u3000]+|[\s\u3000]+$/g, '')
      + tail.replace(/[\s\u3000]+/g, '');
    if (!main || !sub) return null;
    if (!LYRIC_KANA.test(main)) return null;      // 主行不是日文：不拆
    if (!LYRIC_HAN.test(sub)) return null;        // 译文得有汉字：罗马音/和声不算翻译
    if (LYRIC_NOTE.test(sub)) return null;        // 版本/演出标注不是翻译
    return { main: main, sub: sub };
  }

  function parseLrc(text) {
    if (!text) return [];
    var out = [];
    var lines = String(text).split(/\r?\n/);
    var re = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      re.lastIndex = 0;
      var stamps = [];
      var m;
      while ((m = re.exec(line))) {
        var frac = m[3] ? parseInt(m[3].length >= 3 ? m[3] : m[3] + '0', 10) : 0;
        stamps.push(parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + frac / 1000);
      }
      if (!stamps.length) continue;
      var body = line.replace(re, '').trim();
      for (var s = 0; s < stamps.length; s++) out.push({ t: stamps[s], text: body });
    }
    out.sort(function (a, b) { return a.t - b.t; });
    return out;
  }

  /* TTML（AMLL 逐字库）：只取行级 —— 剥掉字级 <span>，留 <p begin> 文本 */
  function parseTtmlTime(v) {
    var m = /^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(String(v || ''));
    if (!m) return 0;
    return (parseInt(m[1] || '0', 10) * 3600) + parseInt(m[2], 10) * 60 + parseFloat(m[3]);
  }
  function parseTtml(text) {
    if (!text || !/<p[\s>]/i.test(text)) return [];
    var out = [];
    var re = /<p\b[^>]*\bbegin="([^"]+)"[^>]*>([\s\S]*?)<\/p>/g;
    var m;
    while ((m = re.exec(text))) {
      var body = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (body) out.push({ t: parseTtmlTime(m[1]), text: body });
    }
    out.sort(function (a, b) { return a.t - b.t; });
    return out;
  }

  function onlineIdOf(t) {
    /* 只认真正的 Meting 数字 id（server:123 / …/music/go/123），
     * search: 开头的伪 id 不是 id，交给 lrcUrl / 搜索路径。 */
    var m = /^[a-z]+:(\d+)$/.exec(String(t.id || ''));
    if (m) return m[1];
    var g = /\/music\/go\/([0-9]+)/.exec(t.url || '');
    return g ? g[1] : '';
  }
  function onlineServerOf(t) {
    /* 先看 url 上的 server（在线曲目都有），再退到 id 前缀。
     * 旧版 searchKey 曲目的 id 是 `search:…` 伪前缀，不能当 server 用。 */
    var s = /[?&]server=([^&#]+)/.exec(t.url || '');
    if (s) return decodeURIComponent(s[1]);
    var m = /^([a-z]+):/.exec(String(t.id || ''));
    if (m && m[1] !== 'search') return m[1];
    return 'netease';
  }

  /* 归一化标题：去空白、去括号后缀（(Live)/(伴奏) 等）、小写。 */
  function normLyricTitle(s) {
    return String(s || '').toLowerCase()
      .replace(/[\s\u3000]+/g, '')
      .replace(/[（(【\[].*?[）)】\]]/g, '');
  }
  function normLyricAuthor(s) {
    return String(s || '').toLowerCase().replace(/[\s\u3000\/、,，&]+/g, '');
  }

  /* ============================================================
     歌词关键词清洗（cleanLyricQuery）
     ------------------------------------------------------------
     为什么需要它：B站（以及部分搬运源）的曲目标题是**一整条广告**，
     「【4K珍藏】南拳妈妈《下雨天》MV极致修复！（收录于2008年专辑《…》）」；
     而 author 字段是 **UP 主**不是歌手。原来跨源兜底直接拿
       [title, author].join(' ')
     去搜，等于拿一句广告去搜歌 —— 匹配算法再准也没用（搜索这一步就废）。
     实测（2026-10-11，真实 B站搜索结果 20 条）：
       · 脏串搜不到；换成「下雨天 南拳妈妈」第一条即命中。

     解析优先级（罐头拍板）：
       ① 有《》→ 取第一个「不在括号内」的《》内容当歌名（最强锚点）；
       ② 无《》→ 去成对括号 → 剥噪声词（画质/音质/字幕/营销/场景/结构词）
                 → 在分隔符处截断取前段；
       ③ 顺手抽歌手：紧邻书名号或分隔符、≤8 个 CJK 字（或 ≤3 个拉丁词）、
          不含数字与残留符号 —— **取不到就留空，宁可空也不塞错的**。
     守卫：合集/串烧/纯音乐/伴奏这类标题判为 ok=false，不做自动兜底
     （那类视频本来就不该配到原唱的词），只留给「手动匹配」出手。

     这是纯函数：同一份会被用在**两端** —— 匹配端 pickLyricHit + 关键词构造端
     crossLyric。两端必须走同一份，否则一处改了另一处会漂。
     ============================================================ */
  var LQ_SEP = /[|｜丨\/／\u2013\u2014\u2015\-–—~～·・♪♫☆★✦✧，,。.；;：:！!？?「」『』‘’“”]+/;
  var LQ_EDGE = /^[\s\-–—_|｜丨\/／·・☆★✦✧♫♪，,。.；;：:！!？?]+|[\s\-–—_|｜丨\/／·・☆★✦✧♫♪，,。.；;：:！!？?]+$/g;
  var LQ_NOISE_EN = ['4k', '8k', '2k', '1080p', '2160p', '1440p', '720p', '480p', 'hd', 'hdr', 'uhd',
    'hi-res', 'hires', 'hi-fi', 'hifi', 'lossless', 'flac', 'ape', 'mv', 'pv', 'playlist', 'bgm', 'official'];
  var LQ_NOISE_MIX = ['hr音质', '无损音质', '高品质', '官方mv', '官方版'];
  var LQ_NOISE_CN = [
    '百万豪装录音棚', '录音棚', '大声听', '自测全网最清', '全网最清',
    '超清', '高清', '蓝光', '无损', '母带', '黑胶',
    '动态歌词', '歌词版', '字幕版', '中日字幕', '双语字幕', '中文字幕', '字幕',
    '修复版', '修复', '重制版', '重制', '完整版', '纯享版', '纯享', '收藏级', '珍藏版', '珍藏',
    '原版', '正式版', '简体', '繁体', '超清版',
    '指法技巧精讲', '技巧精讲', '精讲', '教程', '指法',
    '神作', '超治愈', '超感人', '超好听', '极致', '究极', '天花板', '私藏馆', '私藏', '宝藏', '必听',
    '助眠', '解压', '治愈', '放松', '背景音乐',
    '歌单', '合集', '精选', '串烧', '盘点', '终于弹了这首',
    '纯音乐', '伴奏', '钢琴曲', '轻音乐', '钢琴版'
  ];
  /* 合集 / 器乐类：命中即不做自动兜底（交给手动匹配）。
   * 注意「歌单」不算 —— 搬运标题里「循环歌单」很常见，容易被误伤。 */
  var LQ_COLLECTIONY = /合集|合辑|串烧|盘点|playlist|\d{2,}\s*首|首连播|连播|精选集/i;
  var LQ_INSTRUMENTAL = /纯音乐|伴奏|instrumental|钢琴曲|轻音乐|钢琴版|卡拉\s*ok/i;

  function lqUniqSpaces(s) { return String(s || '').replace(/[\s\u3000]+/g, ' ').trim(); }
  function lqEsc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function lqStripBrackets(s) {
    return String(s || '').replace(/[（(【\[｛{「『《][^）)】\]｝}」』》]*[）)】\]｝}」』》]/g, ' ');
  }
  function lqStripNoise(s) {
    var t = ' ' + String(s || '') + ' ';
    var i;
    for (i = 0; i < LQ_NOISE_EN.length; i++) t = t.replace(new RegExp('\\b' + lqEsc(LQ_NOISE_EN[i]) + '\\b', 'gi'), ' ');
    for (i = 0; i < LQ_NOISE_MIX.length; i++) t = t.replace(new RegExp(lqEsc(LQ_NOISE_MIX[i]), 'gi'), ' ');
    for (i = 0; i < LQ_NOISE_CN.length; i++) t = t.split(LQ_NOISE_CN[i]).join(' ');
    t = t.replace(/\b\d{3,4}[pP]?\b/g, ' ');
    t = t.replace(LQ_EDGE, ' ');
    t = t.replace(/^\s*[\u4e00-\u9fa5]\s+/, '');      // 前导单字（「在 买辣椒也用券」的「在」）
    return lqUniqSpaces(t);
  }
  /* 第一个「不在括号内」的《》内容 —— 括在【】/（）里的书名号是专辑名，不算。 */
  function lqFirstBookTitle(s) {
    var str = String(s || ''), re = /《([^》]+)》/g, m;
    while ((m = re.exec(str))) {
      var before = str.slice(0, m.index);
      var open = (before.match(/[（(【\[｛{「『]/g) || []).length;
      var close = (before.match(/[）)】\]｝}」』]/g) || []).length;
      if (open === close) return lqUniqSpaces(m[1]);
    }
    return '';
  }
  function lqHasCJK(s) { return /[\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af]/.test(s); }
  function lqHasAlpha(s) { return /[a-zA-Z]/.test(s); }
  var LQ_BAD_NAME = /[《》【】（）()「」『』|｜丨\/／：:，,。.；;！!？?~～·・♪♫☆★]/;
  /* 歌手候选是否像个人名：≤8 个 CJK 字 / ≤3 个拉丁词，不含数字与残留符号。 */
  function lqIsNameLike(s) {
    var t = lqUniqSpaces(s);
    if (!t || /\d/.test(t)) return false;
    if (LQ_BAD_NAME.test(t)) return false;
    if (!lqHasCJK(t) && !lqHasAlpha(t)) return false;
    if (lqHasCJK(t)) return t.replace(/\s/g, '').length <= 8;
    return t.split(/\s+/).length <= 3 && t.length <= 24;
  }
  function lqTidySong(s) {
    var t = lqUniqSpaces(s);
    if (!t) return '';
    t = lqUniqSpaces(String(t).replace(LQ_EDGE, ' '));
    if (lqHasCJK(t)) {
      var seg = (t.split(LQ_SEP)[0] || '').trim();
      t = seg || (t.split(/\s+/)[0] || t);
    }
    return lqUniqSpaces(String(t).replace(LQ_EDGE, ' '));
  }
  /* 洗出来的歌名像不像真的（不含残留分隔符、长度合理）。 */
  function lqSongPlausible(s) {
    var t = lqUniqSpaces(s);
    if (!t) return false;
    if (LQ_SEP.test(t)) return false;
    if (lqHasCJK(t)) return t.replace(/\s/g, '').length <= 20;
    return t.length <= 60 && t.split(/\s+/).length <= 12;
  }
  function cleanLyricQuery(title, author) {
    var raw = lqUniqSpaces(title);
    var song = '', artist = '';
    var bt = lqFirstBookTitle(raw);
    if (bt) {
      song = lqTidySong(bt);
      var idx = raw.indexOf('《' + bt);
      var head = idx > 0 ? raw.slice(0, idx) : '';
      var tailAll = raw.slice(idx + ('《' + bt + '》').length);
      var hc = lqStripNoise(lqStripBrackets(head));
      if (lqIsNameLike(hc)) artist = hc;
      if (!artist) {
        var parts = tailAll.split(LQ_SEP).map(function (x) { return lqStripNoise(lqStripBrackets(x)); }).filter(Boolean);
        for (var i = 0; i < parts.length; i++) { if (lqIsNameLike(parts[i])) { artist = parts[i]; break; } }
      }
    } else {
      var noBr = lqStripBrackets(raw);
      var segs = noBr.split(LQ_SEP).map(function (x) { return lqStripNoise(x); }).filter(Boolean);
      if (segs.length >= 2 && lqIsNameLike(segs[0])) {
        artist = segs[0];
        song = lqTidySong(segs.slice(1).join(' '));
      } else {
        song = lqTidySong(segs.join(' ') || noBr);
      }
    }
    song = lqUniqSpaces(song);
    artist = lqIsNameLike(artist) ? lqUniqSpaces(artist) : '';
    if (artist && song && artist === song) artist = '';
    var collectiony = LQ_COLLECTIONY.test(raw) || LQ_INSTRUMENTAL.test(raw);
    var ok = lqSongPlausible(song) && !collectiony;
    return { song: song, artist: artist, keyword: [song, artist].filter(Boolean).join(' '), ok: ok };
  }

  /* 曲目 → 歌词搜索用的一组字段。返回 null = 这首不做自动兜底（合集/纯音乐）。
   * 脏标题（B站那类）→ 用解析出的歌名+歌手，**丢掉 UP 主**；
   * 干净标题 → 歌名原样 + 原始歌手（这时 author 是真歌手，别丢）。 */
  function lyricQueryOf(title, author) {
    var c = cleanLyricQuery(title, author);
    if (!c.ok) return null;
    var raw = lqUniqSpaces(title);
    var dirty = c.song !== raw;
    var song = c.song || raw;
    var artist = dirty ? c.artist : (c.artist || String(author || '').trim());
    return { song: song, artist: artist, keyword: [song, artist].filter(Boolean).join(' '), dirty: dirty };
  }

  /* 从搜索结果里挑一个「标题对得上」的（作者对得上加权），防同名不同版本乱匹配。
   * 只有当标题完全相等，或标题部分包含 + 作者也对得上时才接受；
   * 没有歌手的曲目（纯音乐等）只认标题完全相等。宁可没词，不可错配。
   * 查询词与候选标题都先过 cleanLyricQuery（两端同一份规则）。 */
  function pickLyricHit(list, title, author) {
    var q = lyricQueryOf(title, author);
    if (!q) return null;
    var want = normLyricTitle(q.song);
    if (!want) return null;
    var wantA = normLyricAuthor(q.artist);
    var best = null, bestScore = 0;
    for (var i = 0; i < (list || []).length; i++) {
      var it = list[i];
      if (!it || !it.url) continue;
      var nm = normLyricTitle(cleanLyricQuery(it.title, it.author).song || it.title);
      if (!nm) continue;
      var exact = nm === want;
      var ts = exact ? 3 : (nm.indexOf(want) >= 0 || want.indexOf(nm) >= 0 ? 2 : 0);
      if (!ts) continue;
      var na = normLyricAuthor(it.author);
      var as = (wantA && na && (na === wantA || na.indexOf(wantA) >= 0 || wantA.indexOf(na) >= 0)) ? 2 : 0;
      // 接受条件：标题完全相等，或（标题部分包含且作者对得上）。
      // 没有歌手时不做部分匹配 —— 防纯音乐被配成同名歌曲的人工版。
      if (!exact && !as) continue;
      var score = ts + as;
      if (score > bestScore) { bestScore = score; best = it; }
    }
    return best;
  }

  /* 降级链：离线库 → 绑定的关键词 → music/lrc → lrc-proxy → ttml(404 退空) → **跨源兜底**。
   * 每次带代次，迟到响应不许覆盖新歌。 */
  function loadLyrics(t) {
    if (lyricAlign) closeLyricAlign();
    clearLyricPress(false); hideLyricHint();
    clearStripLyricAnimation(); resetStripLyricSample();
    var gen = ++lyricGen;
    lyricBaseOffset = 0;
    state.lyricLines = [];
    lyricIndex = -1;
    lyricState = 'loading';     // 三态之一：只有最终确实无词才亮入口（防每次换曲闪一下）
    renderLyrics();
    renderAsk();
    sizeLyricPad();
    if (!t || !t.title) { lyricState = 'none'; renderAsk(); return; }

    function done(lines, cacheText, baseOffset) {
      if (gen !== lyricGen) return;
      // 占位词（「这似乎是一首纯音乐呢」等）当空处理：不占歌词层，回到封面 + 涟漪。
      // 不落盘这句，免得下次读离线库又当它有词。
      if (lyricIsPlaceholder(lines)) { lines = []; cacheText = null; }
      state.lyricLines = lines;
      lyricBaseOffset = validLyricOffset(baseOffset);
      lyricIndex = -1;
      renderLyrics();
      sizeLyricPad();
      updateLyricIndex(true);
      if (cacheText) apiPostJson(ENDPOINT.lrcSave, { name: t.title, lrc: cacheText }).catch(function () {});
    }
    function doneLrc(text, cacheText) {
      var doc = parseLrcDocument(text);
      return done(doc.lines, cacheText, doc.advanceMs);
    }
    function ttmlTry() {
      if (gen !== lyricGen) return Promise.resolve();
      var id = onlineIdOf(t);
      if (!id) return Promise.resolve();
      var platform = onlineServerOf(t) === 'tencent' ? 'qq' : 'ncm';
      return apiText(ENDPOINT.ttml + '?id=' + encodeURIComponent(id) + '&platform=' + platform).then(function (r) {
        if (gen !== lyricGen) return;
        if (r.ok && /<tt[\s>]/i.test(r.text)) {
          var lines = parseTtml(r.text);
          if (lines.length) return done(lines, null);
        }
      }).catch(function () {});
    }
    function online() {
      if (gen !== lyricGen) return Promise.resolve();
      var id = onlineIdOf(t);
      // 1) 有 meting id → music/lrc（后端直接问 meting，不受 host 白名单限制）
      if (id) {
        return apiText(ENDPOINT.musicLrc + '?id=' + encodeURIComponent(id) + '&server=' + encodeURIComponent(onlineServerOf(t))).then(function (r) {
          if (gen !== lyricGen) return;
          if (r.ok && r.text && !/^lyric fetch failed/.test(r.text)) return doneLrc(r.text, r.text);
          return proxy();
        }).catch(function () { return proxy(); });
      }
      return proxy();

      // 2) 拿到的是 lrc 文件地址而非 id → lrc-proxy
      function proxy() {
        if (gen !== lyricGen) return Promise.resolve();
        if (!(t.lrcUrl && /^https?:/i.test(t.lrcUrl))) return ttmlTry();
        return apiText(ENDPOINT.lrcProxy + '?url=' + encodeURIComponent(t.lrcUrl)).then(function (r) {
          if (gen !== lyricGen) return;
          if (r.ok && r.text && !/^lyric fetch failed/.test(r.text)) return doneLrc(r.text, r.text);
          return ttmlTry();
        }).catch(function () { return ttmlTry(); });
      }
    }

    // 跨源兜底：本平台/本 id 拿不到词时，拿「清洗后的歌名+歌手」去别的平台搜一次，
    // 命中标题匹配的首条再取词。只兜 online 曲目；本地文件不动（避免纯音乐乱配）。
    //
    // 关键词构造（关键一步）：**不能**再拿 t.title 原文拼 —— B站标题是一整条广告，
    // 拿它去搜必然空手。改为过 lyricQueryOf（= cleanLyricQuery + 脏标题时丢掉 UP 主）。
    // 若用户手动绑过（raw.lyricMatch），优先用它。
    function crossLyric() {
      if (gen !== lyricGen) return Promise.resolve();
      if (state.lyricLines.length) return Promise.resolve();    // 已有词，不兜
      if (t.mode !== '在线') return Promise.resolve();
      var bound = lyricMatchOf(t);
      var q = bound ? { song: bound.song, artist: bound.artist, keyword: [bound.song, bound.artist].filter(Boolean).join(' ') } : lyricQueryOf(t.title, t.author);
      if (!q || !q.keyword) return Promise.resolve();          // 合集/纯音乐 → 不自动兜底

      var cur = onlineServerOf(t);
      var servers = ['netease', 'tencent', 'kugou'].filter(function (s) { return s !== cur; });
      if (bound) servers.unshift(cur);                          // 手动绑过：先试本平台

      function next(i) {
        if (gen !== lyricGen || i >= servers.length) return Promise.resolve();
        var sv = servers[i];
        return apiGetJson(ENDPOINT.search + '?keyword=' + encodeURIComponent(q.keyword) + '&server=' + encodeURIComponent(sv)).then(function (res) {
          if (gen !== lyricGen) return;
          var list = (res.ok && res.body && res.body.ok && Array.isArray(res.body.results)) ? res.body.results : [];
          // 手动绑定时只认用户输入的关键词，不再对标题做二次筛选
          var hit = bound ? pickByQuery(list, q.keyword) : pickLyricHit(list, t.title, t.author);
          var hid = hit ? onlineIdOf(hit) : '';
          if (!hid) return next(i + 1);
          return apiText(ENDPOINT.musicLrc + '?id=' + encodeURIComponent(hid) + '&server=' + encodeURIComponent(sv)).then(function (r) {
            if (gen !== lyricGen) return;
            if (r.ok && r.text && !/^lyric fetch failed/.test(r.text)) {
              var lines = parseLrc(r.text);
              if (lines.length) return doneLrc(r.text, r.text);   // 标题对上了才落盘
            }
            return next(i + 1);
          }).catch(function () { return next(i + 1); });
        }).catch(function () { return next(i + 1); });
      }
      return next(0);
    }

    // 手动绑定优先于离线库：绑定过就先用它重取一次（离线库可能没存住 / 被清）。
    // 有 pick（用户在手选候选里定下的那条）就直接按它取词 —— 否则按关键词重搜，
    // 万一用户选的是 tencent 那条，重搜可能又挑回 netease。
    function runBoundFirst() {
      var bound = lyricMatchOf(t);
      if (!bound || !bound.keyword) return Promise.resolve(false);
      var gen0 = gen;
      function useText(id, sv, hop) {
        return apiText(ENDPOINT.musicLrc + '?id=' + encodeURIComponent(id) + '&server=' + encodeURIComponent(sv)).then(function (r) {
          if (gen0 !== lyricGen) return true;
          if (r.ok && r.text && !/^lyric fetch failed/.test(r.text)) {
            var lines = parseLrc(r.text);
            if (lines.length) { doneLrc(r.text, r.text); return true; }
          }
          return hop ? hop() : false;
        }).catch(function () { return hop ? hop() : false; });
      }
      if (bound.mid) {
        return useText(bound.mid, bound.server || 'netease', null);
      }
      return apiGetJson(ENDPOINT.search + '?keyword=' + encodeURIComponent(bound.keyword) + '&server=netease').then(function (res) {
        if (gen0 !== lyricGen) return true;
        var list = (res.ok && res.body && res.body.ok && Array.isArray(res.body.results)) ? res.body.results : [];
        var hit = pickByQuery(list, bound.keyword);
        var hid = hit ? onlineIdOf(hit) : '';
        if (!hid) return false;
        return useText(hid, 'netease', null);
      }).catch(function () { return false; });
    }

    function localByName(name) {
      if (!name) return Promise.resolve(false);
      return apiGetJson(ENDPOINT.lrcLoad + '?name=' + encodeURIComponent(name)).then(function (res) {
        if (gen !== lyricGen) return true;
        if (res.ok && res.body && res.body.ok && res.body.lrc) { doneLrc(res.body.lrc, null); return state.lyricLines.length > 0; }
        return false;
      }).catch(function () { return false; });
    }
    function autoCatalog() {
      var c = catalogLyricOf(t);
      if (!c) return Promise.resolve(false);
      return apiText(ENDPOINT.catalogLyric + '?songId=' + encodeURIComponent(c.songId)).then(function (r) {
        if (gen !== lyricGen) return true;
        if (r.ok && r.text && !/^lyric fetch failed/.test(r.text)) {
          // doneLrc 保留 [offset:...] 的 advanceMs；自动词仍不按名称落盘。
          doneLrc(r.text, null);
          if (state.lyricLines.length) return true;
        }
        return false;
      }).catch(function () { return false; });
    }
    function legacyChain() {
      return runBoundFirst().then(function (bound) {
        if (bound || gen !== lyricGen) return;
        return online();
      }).then(function () {
        if (gen === lyricGen && !state.lyricLines.length) return crossLyric();
      });
    }
    localByName(t.title).then(function (found) {
      if (found || gen !== lyricGen) return true;
      var old = t.raw && t.raw.catalogBackup && t.raw.catalogBackup.name;
      if (!old || old === t.title) return false;
      return localByName(old);
    }).then(function (found) {
      if (found || gen !== lyricGen) return;
      if (lyricMatchOf(t)) return legacyChain();
      // 已有权威官方身份：只按 provider/songId 取词；失败/无词不退回名称模糊搜索。
      if (catalogLyricOf(t)) return autoCatalog();
      return legacyChain();
    }).then(function () {
      if (gen !== lyricGen) return;
      lyricState = state.lyricLines.length ? 'ready' : 'none';
      renderAsk();
    });
  }

  /* ---------- 无词入口 + 手动匹配（罐头拍板：单入口、有词不打扰） ---------- */
  var lyricState = 'idle';   // idle | loading | ready | none
  function renderAsk() {
    var el = $('lyricAsk');
    if (!el) return;
    /* 只在当前曲目「确实无词」且看着播放页时亮。加载中不亮 —— 否则每次换曲都会闪。
     * 纯音乐（占位词被当无词）也亮：那类恰恰最需要手动救（罐头认可）。 */
    el.hidden = !(lyricState === 'none' && state.page === 'play' && currentTrack());
  }

  function lmNote(msg, isErr) {
    var el = $('lmNote');
    if (!el) return;
    el.textContent = msg || '';
    el.classList.toggle('is-err', !!isErr);
  }
  function openLyricMatch() {
    var pop = $('lyricMatchPop');
    if (!pop) return;
    var t = currentTrack();
    if (!t) return;
    var c = cleanLyricQuery(t.title, t.author);
    var bound = lyricMatchOf(t);
    // 预填：优先已绑定的，否则精简结果（精简结果可能是空 —— 那就让用户自己输）
    if ($('lmSong')) $('lmSong').value = (bound && bound.song) || c.song || '';
    if ($('lmArtist')) $('lmArtist').value = (bound && bound.artist) || c.artist || '';
    var sub = $('lmOrigin');
    if (sub) {
      sub.textContent = '原标题：' + String(t.title || '').slice(0, 60) +
        (c.ok ? '（已自动精简，可手改）' : '（标题像合集/纯音乐，请手动填）');
    }
    lmNote('');
    lmCandidateList = []; renderLmCandidates();   // 新开面板：清掉上次的候选
    pop.hidden = false;
    var go = $('lmGoBtn');
    if (go && !go._bound) {
      go._bound = true;
      go.addEventListener('click', submitLyricMatch);
    }
    var nameField = $('lmSong');
    if (nameField) setTimeout(function () { try { nameField.focus(); nameField.select(); } catch (e) {} }, 30);
  }
  function closeLyricMatch() {
    var pop = $('lyricMatchPop');
    if (pop) pop.hidden = true;
  }

  /* 用用户输入的「歌名+歌手」去各源搜一次，**列出候选让人挑**（罐头：匹配错了要能挑）。
   * 不再「搜到第一条命中的就绑」——算法再准也会有偏差，把选择权交回用户。
   * 点候选行才绑（见 bindLmCandidate），取词/失败状态照旧用 lmNote 提示。 */
  var LM_MAX = 5;              // 最多列 5 条候选
  var lmCandidateList = [];    // 当前候选（索引对应 DOM 上的 data-lm-cand）

  function renderLmCandidates() {
    var ol = $('lmCandidates');
    if (!ol) return;
    if (!lmCandidateList.length) { ol.hidden = true; ol.innerHTML = ''; return; }
    var h = '';
    for (var i = 0; i < lmCandidateList.length; i++) {
      var c = lmCandidateList[i];
      h += '<li class="lm-cand"><button class="lm-cand-hit" type="button" data-lm-cand="' + i + '" title="绑定这条歌词">' +
        '<span class="lm-cand-meta">' +
          '<span class="lm-cand-title">' + esc(c.title) + '</span>' +
          '<span class="lm-cand-artist">' + esc(c.author || '未知歌手') + '</span>' +
        '</span>' +
        '<span class="lm-cand-src">' + esc(serverLabel(c.server)) + '</span>' +
      '</button></li>';
    }
    ol.innerHTML = h;
    ol.hidden = false;
  }

  function submitLyricMatch() {
    var t = currentTrack();
    if (!t) return;
    var song = lqUniqSpaces($('lmSong') ? $('lmSong').value : '');
    var artist = lqUniqSpaces($('lmArtist') ? $('lmArtist').value : '');
    var keyword = [song, artist].filter(Boolean).join(' ').trim();
    if (!keyword) { lmNote('先填一个歌名', true); return; }
    var go = $('lmGoBtn');
    if (go) go.disabled = true;
    lmCandidateList = []; renderLmCandidates();
    lmNote('正在搜索…');
    var gen = lyricGen;                      // 跟当前歌词代次走（用户中途切歌就放弃）
    var servers = [];
    [onlineServerOf(t) || 'netease', 'netease', 'tencent', 'kugou'].forEach(function (s) {
      if (servers.indexOf(s) < 0) servers.push(s);
    });
    var words = keyword.toLowerCase().split(/\s+/).filter(Boolean);
    var seen = {};
    var found = [];
    var i = 0;

    function scoreOf(it) {
      var hay = (String(it.title || '') + ' ' + String(it.author || '')).toLowerCase();
      var n = 0;
      for (var w = 0; w < words.length; w++) if (hay.indexOf(words[w]) >= 0) n++;
      return n;
    }
    function finish() {
      if (gen !== lyricGen) return;
      if (go) go.disabled = false;
      if (!found.length) { lmNote('没找到相关歌词，换个关键词试试', true); return; }
      // 相关度（命中关键词数）高者在前，同分保持源顺序
      found.sort(function (a, b) { return b._score - a._score; });
      lmCandidateList = found.slice(0, LM_MAX).map(function (c) {
        return { title: c.title, author: c.author, server: c.server, mid: c.mid };
      });
      renderLmCandidates();
      lmNote('找到 ' + lmCandidateList.length + ' 条，点一条绑定');
    }
    function step() {
      if (gen !== lyricGen) return;
      if (i >= servers.length) { finish(); return; }
      var sv = servers[i++];
      apiGetJson(ENDPOINT.search + '?keyword=' + encodeURIComponent(keyword) + '&server=' + encodeURIComponent(sv)).then(function (res) {
        if (gen !== lyricGen) return;
        var list = (res.ok && res.body && res.body.ok && Array.isArray(res.body.results)) ? res.body.results : [];
        for (var j = 0; j < list.length; j++) {
          var it = list[j];
          if (!it || !it.url || !it.title) continue;
          var sc = scoreOf(it);
          if (sc <= 0) continue;                       // 一条关键词都不沾的，不列（宁缺毋滥）
          var mid = onlineIdOf(it);
          if (!mid) continue;
          var key = sv + ':' + mid;
          if (seen[key]) continue;
          seen[key] = 1;
          found.push({ title: String(it.title || ''), author: String(it.author || ''), server: sv, mid: mid, _score: sc });
        }
        // 已经攒够足够的候选就不再打后面的源（省请求）；否则继续
        if (found.length >= LM_MAX * 3) { finish(); return; }
        step();
      }).catch(function () { step(); });
    }
    step();
  }

  /* 点某条候选 = 绑这条：先取一次词确认能出词，能则绑并关面板。
   * 绑定带 pick（源 + id），重载时 runBoundFirst 会**直接按它取词**，
   * 不再按关键词重新解析 —— 否则选了 tencent 那条，重载可能又挑回 netease。 */
  function bindLmCandidate(idx) {
    var t = currentTrack();
    var c = lmCandidateList[idx];
    if (!t || !c) return;
    lmNote('正在取词…');
    apiText(ENDPOINT.musicLrc + '?id=' + encodeURIComponent(c.mid) + '&server=' + encodeURIComponent(c.server)).then(function (r) {
      if (r.ok && r.text && !/^lyric fetch failed/.test(r.text)) {
        var lines = parseLrc(r.text);
        if (lines.length && !lyricIsPlaceholder(lines)) {
          var song = lqUniqSpaces($('lmSong') ? $('lmSong').value : '');
          var artist = lqUniqSpaces($('lmArtist') ? $('lmArtist').value : '');
          var kw = [song, artist].filter(Boolean).join(' ').trim();
          bindLyricMatch(t, song, artist, kw, { server: c.server, mid: c.mid, title: c.title });
          closeLyricMatch();
          toast('歌词已绑定：' + (c.title || kw));
          return;
        }
      }
      lmNote('这条没取到歌词，换一条试试', true);
    }).catch(function () { lmNote('取词失败，换一条试试', true); });
  }

  /* 落盘绑定（写 raw.lyricMatch）+ 重跑歌词链。
   * pick = 用户在候选里选中那一条的 { server, mid, title }；有它才能确定性取词
   * （见 runBoundFirst），没有则退回按 keyword 取。 */
  function bindLyricMatch(t, song, artist, keyword, pick) {
    if (!t.raw || typeof t.raw !== 'object') t.raw = {};
    t.raw.lyricMatch = { song: song || '', artist: artist || '', keyword: keyword || '', at: Date.now() };
    if (pick && pick.server && pick.mid) {
      t.raw.lyricMatch.server = pick.server;
      t.raw.lyricMatch.mid = String(pick.mid);
      if (pick.title) t.raw.lyricMatch.title = String(pick.title);
    }
    // 换词源后旧校准不再成立；同音频的所有歌单副本一起更新。
    state.tracks.forEach(function (x) { if (x.id === t.id) x.raw.lyricMatch = t.raw.lyricMatch; });
    setTrackLyricOffset(t, null);
    savePlaylist();
    // 重跑一次歌词链（loadLyrics 会先认绑定），立即显示上线
    if (t.uid === state.currentUid) loadLyrics(t);
  }

  /* 「重新精简」：把两个输入框重置回自动精简的结果。 */
  function resetLyricMatch() {
    var t = currentTrack();
    if (!t) return;
    var c = cleanLyricQuery(t.title, t.author);
    if ($('lmSong')) $('lmSong').value = c.song || '';
    if ($('lmArtist')) $('lmArtist').value = c.artist || '';
    lmCandidateList = []; renderLmCandidates();   // 换了关键词：候选作废
    lmNote(c.ok ? '' : '这首的标题像合集/纯音乐，自动精简不可靠，建议自己填', false);
  }

  /* 手动匹配绑定：存在曲目 raw.lyricMatch = { song, artist, keyword, at }。
   * 随 playlist.json 落盘（toStoredTrack 会把 raw 原样带回），拆窗贴回也在。 */
  function catalogLyricOf(t) {
    var m = t && t.raw && (t.raw.catalogLyric || t.raw.catalogMatch);
    if (!m || m.provider !== 'netease') return null;
    var id = String(m.songId || '');
    return /^\d{1,12}$/.test(id) ? { provider: 'netease', songId: id } : null;
  }

  function lyricMatchOf(t) {
    var m = t && t.raw && t.raw.lyricMatch;
    if (!m || typeof m !== 'object') return null;
    var song = lqUniqSpaces(m.song), artist = lqUniqSpaces(m.artist);
    var keyword = lqUniqSpaces(m.keyword) || [song, artist].filter(Boolean).join(' ');
    if (!keyword) return null;
    var server = String(m.server || '').trim();
    var mid = String(m.mid || '').replace(/\D/g, '');
    return { song: song, artist: artist, keyword: keyword, server: server, mid: mid };
  }

  /* 手动绑定用：按用户关键词取「看起来最匹配」的一条。
   * 用户既然手动输了词，就不再拿原曲名去筛 —— 只要求关键词的每个词都出现在
   * 候选的「标题+歌手」里，避免拿到第一条不相关的。 */
  function pickByQuery(list, keyword) {
    var words = String(keyword || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return (list || [])[0] || null;
    var firstWithUrl = null;
    for (var i = 0; i < (list || []).length; i++) {
      var it = list[i];
      if (!it || !it.url) continue;
      if (!firstWithUrl) firstWithUrl = it;
      var hay = (String(it.title || '') + ' ' + String(it.author || '')).toLowerCase();
      var all = true;
      for (var w = 0; w < words.length; w++) { if (hay.indexOf(words[w]) < 0) { all = false; break; } }
      if (all) return it;
    }
    return firstWithUrl;
  }

  /* ============================================================
     音频引擎
     ============================================================ */
  var pendingSeek = 0;
  var pendingAutoplay = false;
  var pendingPlayReason = 'track';
  var durSaveTimer = 0;

  function scheduleDurSave() {
    clearTimeout(durSaveTimer);
    durSaveTimer = setTimeout(function () { savePlaylist(); }, 1500);
  }

  function loadAudio(t, seekTo, autoplay, playReason) {
    if (!t || !t.url) {
      audio.removeAttribute('src');
      try { audio.load(); } catch (e) {}
      pendingAutoplay = false;
      renderPlayState();
      return;
    }
    var srcUrl = withSession(t.url);
    var same = audio.getAttribute('src') === srcUrl;
    if (!same) {
      audio.src = srcUrl;
      try { audio.load(); } catch (e) {}
    }
    pendingSeek = seekTo > 0 ? seekTo : 0;
    pendingAutoplay = !!autoplay;
    pendingPlayReason = playReason || 'track';
    scheduleSeekRetry();
    if (same && pendingAutoplay && audio.paused) {
      // 同一首（恢复场景）：直接播
      pendingAutoplay = false;
      setPlaybackIntent(true, pendingPlayReason);
    }
    renderPlayState();
  }

  /* 卸载期：拖进/拖出 = 整份文档被换掉，audio 销毁可能补发一次 pause。
   * 那一下不能当成「用户暂停」写回 playing=false，否则新文档读到 false 就永不续播。
   * 但 pause 有时跑在 pagehide 前面（那时 unloading 还没置位）—— 所以另记
   * lastPlayingAt，快照时若「刚还在播」就仍算在播，不让一次被迫暂停把续播灭掉。 */
  var unloading = false;
  var lastPlayingAt = 0;

  function flushOnTeardown() {
    if (ownerTearingDown) return;
    var generation = ownerGeneration, snap = snapshot();
    snap.playing = !needsTakeover && !!generation && (state.playing || activePlayIntent);
    teardownResumeIntent = snap.playing;
    ownerTearingDown = true;
    unloading = true;   // 之后 audio 销毁补发的 pause 不写回
    pauseForOwner(needsTakeover);
    finishOwnerWait(false);
    // 用户选的显式交接：先停媒体，再原子保存续播意图/释放。失联绝不靠超时接管。
    if (generation) {
      var body = JSON.stringify({ action: 'handoff', ownerId: ownerId, generation: generation,
        claimId: nextOwnerRequest(), snapshot: snap });
      var url = withSession(ENDPOINT.audioOwner);
      var sent = false;
      try { sent = navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: 'application/json' })); } catch (e) {}
      if (!sent) apiFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true }).catch(function () {});
    }
    ownerGeneration = 0;
    if (ownerSubscription) { ownerSubscription(); ownerSubscription = null; }
    if (ownerChannel) { ownerChannel.close(); ownerChannel = null; }
  }
  window.addEventListener('pagehide', flushOnTeardown);
  /* 有些宿主拆 iframe 时不派 pagehide/visibilitychange（直接移除节点），
   * unload 也不保证 —— 所以真正靠得住的是上面的**周期落盘**；
   * 这几条只是「能赶上就赶上」的额外保险。 */
  window.addEventListener('unload', flushOnTeardown);
  window.addEventListener('beforeunload', flushOnTeardown);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { try { beaconPlayback(); } catch (e) {} }
    else unloading = false;   // 只是被隐藏后又回来（并未真卸载）
  });
  window.addEventListener('pageshow', function () {
    if (ownerTearingDown) {
      ownerTearingDown = false; initAudioOwner();
      if (teardownResumeIntent) requestPlay('restore');
      teardownResumeIntent = false;
    }
    unloading = false;
  });

  /* play() 失败有两种完全不同的原因，别混为一谈：
   *   · NotAllowedError —— 浏览器自动播放策略拦截（没有用户手势）。这才是
   *     「继续播放」引导该管的事。
   *   · 其它（NotSupportedError 等）—— 媒体本身加载失败（源 404 / 解码不了），
   *     跟自动播放无关；真实原因由 audio 的 'error' 事件给出，这里不再冒充。
   * 之前不分青红皂白一律报「自动播放被拦」：改名后旧前缀 404 全被说成「被拦」，
   * 把排查方向带偏了。 */
  function onAutoplayBlocked(e) {
    if (e && e.name === 'AbortError') return;
    state.playing = false;
    if (e && e.name === 'NotAllowedError') {
      // 不归零：保留进度与暂停态，给一个轻量的「继续播放」引导（而不是 toast 完就停死）
      state.needsResume = true;
      renderPlayState();
      renderResume();
      toast('自动播放被拦，点「继续播放」');
      return;
    }
    // 加载/解码类失败：只收播放态，真相交给 audio 'error' 处理（不弹假的「被拦」）
    state.needsResume = false;
    renderPlayState();
    renderResume();
  }

  /* 恢复进度：loadedmetadata 时媒体往往还不可 seek（seekable=[0,0]），此时赋
   * currentTime 会被忽略或夹到已缓冲范围。把 seek 挂到多个就绪事件上，并配一个短重试
   * 定时器，可 seek 了再落。落成功后清 pendingSeek。这是续播能接上位置的关键。 */
  var seekRetryTimer = 0;
  /* 续播起播：落点没到位前先不出声。否则会先从头/错误位置放出来几百毫秒，
   * 再跳到正确位置 —— 听感就是「退回上一句重放」。落点到位（或放弃）后再 play。 */
  function maybeResumeAutoplay() {
    if (!pendingAutoplay || pendingSeek > 0) return;
    if (audio.paused) {
      pendingAutoplay = false;
      setPlaybackIntent(true, pendingPlayReason);
    } else {
      pendingAutoplay = false;
    }
  }
  function scheduleSeekRetry() {
    if (seekRetryTimer || !(pendingSeek > 0)) return;
    var tries = 0;
    /* 续播落点可能要等媒体缓冲/可 seek 才能落（分片代理尤甚），窗口给宽一点（约 9s）；
     * 等起播时不能抱太久（最多 ~3s）—— 宁可接受一次轻微错位，也别让新文档长时间不发声。
     * 放弃时清 pendingSeek，否则 timeupdate 会永远被挡住、进度条冻死。 */
    var cap = pendingAutoplay ? 20 : 60;
    seekRetryTimer = setInterval(function () {
      tries++;
      applyPendingSeek();
      if (pendingSeek <= 0 || tries > cap) {
        clearInterval(seekRetryTimer); seekRetryTimer = 0;
        if (pendingSeek > 0) { pendingSeek = 0; renderProgress(); }
        maybeResumeAutoplay();
      }
    }, 150);
  }
  function applyPendingSeek() {
    if (!(pendingSeek > 0) || audio.seeking) return;
    var sk = audio.seekable;
    if (!sk || !sk.length || sk.end(0) <= 0) return;   // 还不可 seek，等下一个事件/重试
    var dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    var target = dur ? Math.min(pendingSeek, Math.max(0, dur - 0.25)) : pendingSeek;
    // 目标超出当前可 seek 范围就先不落，等缓冲跟上来
    if (sk.end(0) < target) return;
    try { audio.currentTime = target; } catch (e) { return; }
    pendingSeek = 0;
    renderProgress();
    maybeResumeAutoplay();
  }

  audio.addEventListener('loadedmetadata', function () {
    var t = currentTrack();
    var real = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    if (t && real > 0 && !(Number(t.dur) > 0)) { t.dur = real; scheduleDurSave(); }
    applyPendingSeek();
    renderTrack();
    renderQueue();
    renderProgress();
    maybeResumeAutoplay();   // 落点已到位/无落点才起播；否则等重试把 seek 落下去
  });
  audio.addEventListener('loadeddata', applyPendingSeek);
  audio.addEventListener('canplay', applyPendingSeek);
  audio.addEventListener('progress', applyPendingSeek);
  audio.addEventListener('seeked', function () {
    if (!isFinite(audio.currentTime)) return;
    state.progress = audio.currentTime;
    renderProgress();
    /* 落点后默认瞬移到位；但如果正有一次回位动画在跑（点歌词跳转 / 滚轮回弹），
     * 就让它跑完 —— 否则 seeking 一结束动画就被抹成瞬移。 */
    updateLyricIndex(!lyricReturn);
    syncPositionState(true);
  });

  audio.addEventListener('timeupdate', function () {
    if (!isFinite(audio.currentTime)) return;
    if (!audio.paused) lastPlayingAt = Date.now();
    /* 续播落点还没到位时，不要拿刚起播的 0 把 state.progress 冲掉 ——
     * 那会让刚落盘的位置立刻变 0（下一次拖走就从头播）。落点到位或放弃后自动恢复。 */
    if (pendingSeek > 0) { updateLyricIndex(false); syncPositionState(); return; }
    state.progress = audio.currentTime;
    renderProgress();
    updateLyricIndex(false);
    syncPositionState();
    persistState();
  });

  audio.addEventListener('play', function () {
    if (!ownerGeneration || needsTakeover || ownerTearingDown || (ownerDocLockSupported && !ownerDocLockHeld)) { audio.pause(); return; }
    state.playing = true;
    state.needsResume = false;
    renderPlayState();
    renderResume();
    msPlayback('playing');
    if (rippleHandle) rippleHandle.resume();
  });
  audio.addEventListener('pause', function () {
    // 卸载逼出的暂停不写回（否则新文档永不续播）
    if (unloading) return;
    activePlayIntent = false;
    state.playing = false;
    renderPlayState();
    msPlayback('paused');
    if (rippleHandle) rippleHandle.pause();
  });
  audio.addEventListener('ended', function () { onTrackEnd(); });
  var diagnoseSeq = 0;
  var unavailableTrack = null;
  var unavailablePop = $('unavailablePop');

  function advanceAfterUnavailable(track) {
    if (!track || state.currentUid !== track.uid) return;
    var vis = visibleTracks();
    if (vis.length < 2) {
      pendingAutoplay = false;
      activePlayIntent = false;
      state.playing = false;
      state.progress = 0;
      audio.pause();
      audio.removeAttribute('src');
      try { audio.load(); } catch (e) {}
      renderPlayState();
      renderProgress();
      persistNow();
      return;
    }
    var nextIndex = stepIndex(1);
    var next = nextIndex >= 0 ? vis[nextIndex] : null;
    if (!next || next.uid === track.uid) {
      next = null;
      for (var i = 0; i < vis.length; i++) if (vis[i].uid !== track.uid) { next = vis[i]; break; }
    }
    if (next) playTrack(next.uid);
  }

  function showNeteaseUnavailable(track) {
    unavailableTrack = track;
    var copy = $('unavailableCopy');
    if (copy) copy.textContent = '《' + (track.title || '未命名') + '》已在网易云下架或无版权，网易云拿不到音源。可以去 B站找替代，或从当前歌单删除这首。';
    if (unavailablePop) unavailablePop.hidden = false;
  }

  function diagnoseNeteaseFailure(track, token) {
    var match = track && /^netease:(\d+)$/.exec(String(track.id || ''));
    if (!match) { toast('播放失败：' + (track ? track.title : '')); return; }
    apiGetJson(withSession(ENDPOINT.diagnoseNetease + '?id=' + encodeURIComponent(match[1]))).then(function (res) {
      if (token !== diagnoseSeq || state.currentUid !== track.uid) return;
      var verdict = res.body && res.body.status;
      if (verdict === 'unavailable') {
        showNeteaseUnavailable(track);
        window.setTimeout(function () { advanceAfterUnavailable(track); }, 250);
      } else if (verdict === 'available') {
        toast('网易云有可用音源，但当前播放链路失败，请检查网络或稍后重试');
      } else {
        toast('无法确认歌曲版权状态，可能是网络或音源节点故障，请稍后重试');
      }
    }).catch(function () {
      if (token !== diagnoseSeq || state.currentUid !== track.uid) return;
      toast('无法确认歌曲版权状态，可能是网络或音源节点故障，请稍后重试');
    });
  }

  if (unavailablePop) {
    $('unavailableBiliBtn').addEventListener('click', function () {
      var track = unavailableTrack;
      unavailablePop.hidden = true;
      if (!track || !searchInput) return;
      if (searchPage && !searchPage.hidden) clearSearch();
      searchSeq++;
      searchBusy = false;
      searchLoadingMore = false;
      searchPaginated = true;
      searchServer = 'bilibili';
      searchScope = 'song';
      searchInput.value = String(track.title || '') + (track.author ? ' ' + track.author : '');
      renderSearchServers();
      renderSearchScope();
      openSearch();
      doSearch();
    });
    $('unavailableRemoveBtn').addEventListener('click', function () {
      var track = unavailableTrack;
      unavailablePop.hidden = true;
      if (!track || !trackByUid(track.uid)) return;
      moreTargetUid = track.uid;
      $('removeBtn').click();
    });
    $('unavailableCloseBtn').addEventListener('click', function () { unavailablePop.hidden = true; });
  }

  audio.addEventListener('error', function () {
    var t = currentTrack();
    if (!t || !t.url) return;
    state.playing = false;
    activePlayIntent = false;
    renderPlayState();
    if (/^netease:\d+$/.test(String(t.id || ''))) {
      diagnoseNeteaseFailure(t, ++diagnoseSeq);
      return;
    }
    toast('播放失败：' + t.title);
  });

  /* ============================================================
     系统「正在播放」（macOS 控制中心 / 媒体键）
     宿主是 Electron，Chromium 把 navigator.mediaSession 桥到 macOS 的 MediaRemote：
     metadata → 面板的标题/歌手/封面，action handler → 面板按钮与键盘媒体键。
     **没注册 handler 的命令，系统不转发给页面**（按了没反应），所以上一曲/下一曲/
     进度得显式接上；默认动作只兜播放/暂停。
     ============================================================ */
  var mediaSessionApi = (typeof navigator !== 'undefined' && navigator.mediaSession) ? navigator.mediaSession : null;

  function msPlayback(name) {
    if (!mediaSessionApi) return;
    try { mediaSessionApi.playbackState = name; } catch (e) {}
  }

  var lastPosAt = 0;
  /* 进度：系统靠这条外推进度条；不报的话面板上那条是浏览器默认值，未必对。
   * 时长未知时报了会抛，所以先判有效时长；节流约 1s，seek/切歌后强制刷。 */
  function syncPositionState(force) {
    if (!mediaSessionApi || typeof mediaSessionApi.setPositionState !== 'function') return;
    var dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    if (!dur) return;
    var now = Date.now();
    if (!force && now - lastPosAt < 900) return;
    var pos = isFinite(audio.currentTime) ? Math.max(0, Math.min(audio.currentTime, dur)) : 0;
    try {
      mediaSessionApi.setPositionState({
        duration: dur,
        playbackRate: audio.playbackRate > 0 ? audio.playbackRate : 1,
        position: pos
      });
      lastPosAt = now;
    } catch (e) {}
  }

  /* 系统面板的封面必须**同源**：跨源图 Chromium 拓不到像素，artwork 会被静默丢掉
   * （面板退回占位图）。所以经 App 自己的路由代理一次，顺带把网易云封面要成 512。 */
  function msArtwork(pic) {
    if (!pic) return [];
    var proxied = API + '/widget/api/music/cover?size=512&url=' + encodeURIComponent(pic);
    return [{ src: withSession(proxied), sizes: '512x512', type: 'image/jpeg' }];
  }

  /* 元数据：只喂真字段，拿不到就不给（宁可空着，也别拿歌单名冒充歌手） */
  function syncMediaSession() {
    if (!mediaSessionApi) return;
    var t = currentTrack();
    if (!t) {
      try { mediaSessionApi.metadata = null; } catch (e) {}
      msPlayback('none');
      return;
    }
    var meta = { title: t.title || '未命名' };
    if (t.author) meta.artist = t.author;
    meta.album = sourceName(t);
    var art = msArtwork(t.pic);
    if (art.length) meta.artwork = art;
    try { mediaSessionApi.metadata = new MediaMetadata(meta); } catch (e) {}
    syncPositionState(true);
  }

  function msSeekBy(delta) {
    var dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    var to = Math.max(0, (audio.currentTime || 0) + delta);
    if (dur) to = Math.min(to, dur);
    markStripLyricDiscontinuity();
    try { audio.currentTime = to; } catch (e) { return; }
    state.progress = to;
    renderProgress();
    updateLyricIndex(true);
    syncPositionState(true);
  }

  function msStep(dir) {
    var i = stepIndex(dir);
    var vis = visibleTracks();
    if (i >= 0 && vis[i]) playTrack(vis[i].uid);
  }

  /* handler 一次性挂上：面板按钮 / 媒体键 → 与页面内控件同一套逻辑 */
  (function bindMediaSessionActions() {
    if (!mediaSessionApi || typeof mediaSessionApi.setActionHandler !== 'function') return;
    function on(name, fn) { try { mediaSessionApi.setActionHandler(name, fn); } catch (e) {} }
    on('play', function () { if (currentTrack()) setPlaybackIntent(true, 'media'); });
    on('pause', function () { setPlaybackIntent(false, 'media'); });
    on('previoustrack', function () { msStep(-1); });
    on('nexttrack', function () { msStep(1); });
    on('stop', function () {
      try { audio.currentTime = 0; } catch (e) {}
      state.playing = false;
      state.progress = 0;
      renderPlayState();
      renderProgress();
      syncPositionState(true);
      setPlaybackIntent(false, 'media');
    });
    on('seekbackward', function (d) { msSeekBy(-((d && d.seekOffset) || 10)); });
    on('seekforward', function (d) { msSeekBy((d && d.seekOffset) || 10); });
    on('seekto', function (d) {
      if (!d || typeof d.seekTime !== 'number') return;
      var dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      var to = dur ? Math.min(d.seekTime, dur) : d.seekTime;
      if (d.fastSeek && typeof audio.fastSeek === 'function') {
        try { audio.fastSeek(to); } catch (e) { audio.currentTime = to; }
      } else {
        try { audio.currentTime = to; } catch (e) { return; }
      }
      syncPositionState(true);
    });
  })();

  /* ============================================================
     随机播放的「上一曲」：回家的路
     随机的下一曲是掷骰子，上一曲不是 —— 它得回到**刚听过的那一首**。
     所以随机模式里留一条「听过的路」（uid 栈，末尾永远是当前曲目）：
       · 换曲（下一曲 / 自动续播 / 点队列）→ 压栈
       · 上一曲 → 先弹掉当前，再取新的末尾；路上没有（刚开始、或换了歌单）
         → 退回顺序上一首，不再随机（再随机一次就是你提的那个毛病）
     栈随快照落盘，拖进/拖出换文档也还在。
     ============================================================ */
  var SHUFFLE_TRAIL_MAX = 50;
  var shuffleTrail = [];

  function shuffleTrailPush(uid) {
    if (!uid) return;
    if (shuffleTrail[shuffleTrail.length - 1] === uid) return;
    shuffleTrail.push(uid);
    if (shuffleTrail.length > SHUFFLE_TRAIL_MAX) {
      shuffleTrail.splice(0, shuffleTrail.length - SHUFFLE_TRAIL_MAX);
    }
  }

  /* 往回走一步：返回上一条的 uid，没有来路返回 ''。
   * 顺带把已不在当前歌单的旧条目弹掉（切歌单后那条路就断了）。 */
  function shuffleBackUid() {
    var vis = visibleTracks();
    var cur = state.currentUid;
    if (shuffleTrail.length && shuffleTrail[shuffleTrail.length - 1] === cur) shuffleTrail.pop();
    while (shuffleTrail.length) {
      var uid = shuffleTrail[shuffleTrail.length - 1];
      for (var k = 0; k < vis.length; k++) if (vis[k].uid === uid) return uid;
      shuffleTrail.pop();
    }
    return '';
  }

  function stepIndex(dir) {
    var vis = visibleTracks();
    var n = vis.length;
    if (!n) return -1;
    var i = currentIndex();
    if (i < 0) return dir >= 0 ? 0 : n - 1;
    if (state.mode === 'shuffle') {
      if (n === 1) return 0;
      if (dir < 0) {
        var back = shuffleBackUid();
        for (var k = 0; k < n; k++) if (vis[k].uid === back) return k;
        return (i - 1 + n) % n;      // 没有来路：按顺序往回，别随机
      }
      var j = i;
      while (j === i) j = Math.floor(Math.random() * n);
      return j;
    }
    /* 顺序模式：直接跟着**当前看得见的那份顺序**走。
     * 这成立的前提是「最近播放」不再边播边重排（见 recordRecent 的「原位换内容」分支）——
     * 列表顺序在播放中是稳定的，实时下标就是用户眼里的顺序。 */
    return (i + dir + n) % n;
  }

  function onTrackEnd() {
    if (!ownerGeneration || needsTakeover || ownerTearingDown) return;
    if (state.mode === 'one') {
      audio.currentTime = 0;
      setPlaybackIntent(true, 'repeat');
      return;
    }
    var i = stepIndex(1);
    var vis = visibleTracks();
    if (i >= 0 && vis[i]) playTrack(vis[i].uid);
  }

  var resolveGen = 0;

  /* 旧版导入的在线曲目只有 searchKey：按搜索词搜完整音频（主源失败依次降级）。
   * 命中后把 url/pic/lrcUrl 补进曲目并回写列表，再交给音频引擎。 */
  function ensurePlayable(t) {
    if (t.url) return Promise.resolve(t);
    var raw = t.raw || {};
    var key = String(raw.searchKey || '').trim();
    if (!key) { toast('无法获取音频：' + t.title); return Promise.resolve(null); }
    var primary = raw.searchServer || 'netease';
    var servers = [primary].concat(['netease', 'tencent', 'kugou'].filter(function (s) { return s !== primary; }));
    var token = ++resolveGen;
    toast('搜索 ' + t.title + '…');
    function tryServer(i) {
      if (i >= servers.length) return Promise.resolve(null);
      return apiGetJson(ENDPOINT.search + '?keyword=' + encodeURIComponent(key) + '&server=' + servers[i]).then(function (res) {
        if (res.ok && res.body && res.body.ok && Array.isArray(res.body.results)) {
          for (var j = 0; j < res.body.results.length; j++) {
            if (res.body.results[j] && res.body.results[j].url) return res.body.results[j];
          }
        }
        return tryServer(i + 1);
      }).catch(function () { return tryServer(i + 1); });
    }
    return tryServer(0).then(function (hit) {
      if (token !== resolveGen) return null;
      if (!hit || !hit.url) { toast('所有源均未找到：' + t.title); return null; }
      t.url = hit.url;
      if (hit.pic) t.pic = hit.pic;
      if (hit.lrc) t.lrcUrl = hit.lrc;
      if (hit.author) { t.author = hit.author; t.artist = hit.author; }
      raw.url = t.url;
      raw.mode = t.mode;
      if (t.author) raw.author = t.author;
      if (t.pic) raw.pic = t.pic;
      if (t.lrcUrl) raw.lrcUrl = t.lrcUrl;
      savePlaylist();
      return t;
    });
  }

  function playTrack(uid, keepProgress) {
    var t = trackByUid(uid);
    if (!t) return;
    var changed = uid !== state.currentUid;
    if (changed) {
      clearStripLyricAnimation(); resetStripLyricSample();
      ++transportRevision; transportIntent = null;
      ++audioRequestGen; playRequestPending = false; activePlayIntent = false;
      finishOwnerWait(false);
    }
    if (changed && lyricAlign) closeLyricAlign();
    state.currentUid = uid;
    /* 记入「最近播放」（任何来源播的歌都记，最近在前）。
     * 不记 detached 的临时条目（那是列表被删后只够播完的残体）。
     * 只在真正换曲时记，同一首重复播不反复重排。 */
    if (changed && !t.detached) recordRecent(t);
    if (changed && state.mode === 'shuffle') shuffleTrailPush(uid);
    if (changed && !keepProgress) state.progress = 0;
    /* 换曲时立刻把列表落盘：最近播放/当前曲目必须能在下一次拖进拖出时被找到。
     * 以前只有「dur 未知」的曲目会因 loadedmetadata 触发一次 savePlaylist，
     * 搜索/榜单里带 dur 的曲目（尤其 B站）就永远不落盘 —— 拖走即丢歌。 */
    if (changed) savePlaylist();
    if (changed) {
      lyricIndex = -1;
      state.follow = true;
      clearFollowTimer();
      if (lyrics) lyrics.classList.remove('is-browsing');
      flashCtlTrack();   // 曲目信息入场（从下方 5px 回位）
    }
    state.playing = !changed && !!ownerGeneration && !audio.paused && !needsTakeover;
    state.needsResume = false;
    pendingAutoplay = true;
    renderTrack();
    renderQueue();
    if (changed) centerCurrentInQueue();   // 切歌时把新曲滚进视野中部（罐头拍板）
    renderProgress();
    renderPlayState();
    renderResume();
    updateLyricIndex(true);
    if (changed) loadLyrics(t);
    if (t.url) {
      loadAudio(t, changed ? 0 : state.progress, true);
    } else {
      // 无 url：可能是旧版 searchKey 曲目，异步解析后再播
      ensurePlayable(t).then(function (ok) {
        if (state.currentUid !== t.uid) return;
        if (!ok) { pendingAutoplay = false; renderPlayState(); return; }
        renderTrack();
        renderQueue();
        loadLyrics(t);
        loadAudio(t, 0, true);
      });
    }
    persistNow();
    if (t.mode === '在线') apiPostJson(ENDPOINT.nowPlaying, { title: t.title, source: '在线' }).catch(function () {});
  }

  /* ============================================================
     控件
     ============================================================ */
  $('playBtn').addEventListener('click', function () {
    if (!currentTrack()) return;
    setPlaybackIntent(!playbackWanted(), 'user');
  });

  /* 「继续播放」引导：自动播放被拦时点一下恢复 */
  if ($('resumeBtn')) {
    $('resumeBtn').addEventListener('click', function () {
      if (!currentTrack()) return;
      setPlaybackIntent(true, 'resume');
    });
  }

  $('prevBtn').addEventListener('click', function () {
    var i = stepIndex(-1);
    var vis = visibleTracks();
    if (i >= 0 && vis[i]) playTrack(vis[i].uid);
  });

  $('nextBtn').addEventListener('click', function () {
    var i = stepIndex(1);
    var vis = visibleTracks();
    if (i >= 0 && vis[i]) playTrack(vis[i].uid);
  });

  $('modeBtn').addEventListener('click', function () {
    var i = MODES.map(function (m) { return m.key; }).indexOf(state.mode);
    state.mode = MODES[(i + 1) % MODES.length].key;
    renderMode();
    persistNow();
  });

  seek.addEventListener('input', function () {
    var v = parseFloat(seek.value) || 0;
    state.progress = v;
    markStripLyricDiscontinuity();
    if (currentTrack()) { try { audio.currentTime = v; } catch (e) {} }
    renderProgress();
    updateLyricIndex(false);
    persistState();
  });

  vol.addEventListener('input', function () {
    state.volume = (parseInt(vol.value, 10) || 0) / 100;
    state.muted = state.volume === 0;
    audio.volume = state.volume;
    audio.muted = state.muted;
    renderVolume();
    persistState();
  });

  $('muteBtn').addEventListener('click', function () {
    if (state.muted || state.volume === 0) {
      state.muted = false;
      if (state.volume === 0) state.volume = 0.6;
    } else {
      state.muted = true;
    }
    audio.muted = state.muted;
    audio.volume = state.volume;
    renderVolume();
    persistState();
  });

  /* ---------- 音量浮层：悬停 / 聚焦向上弹出竖条，移开即收 ----------
   * 点按钮仍是「切静音」（上面那条）。浮层挂在 .vol-group 里，
   * 鼠标从按钮挪到浮层上不算离开组，所以不会中途收起；拖动滑条期间也不收。 */
  var volGroup = player.querySelector('.vol-group');
  var muteBtn = $('muteBtn');
  var volPopShown = false;
  var volCloseTimer = 0;
  var volDragging = false;

  function openVolPop() {
    if (volCloseTimer) { clearTimeout(volCloseTimer); volCloseTimer = 0; }
    if (volPopShown) return;
    volPopShown = true;
    volGroup.classList.add('is-open');
    muteBtn.setAttribute('aria-expanded', 'true');
    if (typeof syncInteractiveRegions === 'function') syncInteractiveRegions();
  }
  function closeVolPop() {
    if (volCloseTimer) { clearTimeout(volCloseTimer); volCloseTimer = 0; }
    if (!volPopShown) return;
    volPopShown = false;
    volGroup.classList.remove('is-open');
    muteBtn.setAttribute('aria-expanded', 'false');
    if (typeof syncInteractiveRegions === 'function') syncInteractiveRegions();
  }
  function closeVolPopSoon() {
    if (volCloseTimer) clearTimeout(volCloseTimer);
    volCloseTimer = setTimeout(function () { volCloseTimer = 0; closeVolPop(); }, 90);
  }

  if (volGroup) {
    volGroup.addEventListener('pointerenter', openVolPop);
    volGroup.addEventListener('pointerleave', function () {
      if (!volDragging) closeVolPopSoon();
    });
    volGroup.addEventListener('focusin', openVolPop);
    volGroup.addEventListener('focusout', function (e) {
      if (!volGroup.contains(e.relatedTarget)) closeVolPop();
    });
    vol.addEventListener('pointerdown', function () { volDragging = true; openVolPop(); });
    document.addEventListener('pointerup', function () {
      if (!volDragging) return;
      volDragging = false;
      if (!volGroup.matches(':hover') && !volGroup.contains(document.activeElement)) closeVolPopSoon();
    });
  }

  $('favBtn').addEventListener('click', function () {
    var t = currentTrack();
    if (!t) return;
    var nowOn = toggleFav(t.id);
    renderTrack();
    renderQueue();
    popHeart(this);
    toast(nowOn ? '已加入我的喜欢' : '已取消喜欢');
  });

  /* 歌词显隐：有词/无词交叉淡入淡出（motion 4）。
   * 无词时不再有「替身内容」要交班——涟漪常驻在底层（不随这首变化），
   * 所以只需歌词本身入场/退场。display 不能过渡 → 过渡期间用 .is-swap-*
   * 强制挂载，到时摘类回到 resting 的 display:none（延迟卸载）。 */
  var SWAP_MS = 220;
  var lastPanel = null;   // 'lyric' | 'blank'，只在「歌词显示态真的变了」时才过渡

  function syncPanels(animate) {
    var has = player.getAttribute('data-haslyrics') === '1';
    var next = has ? 'lyric' : 'blank';
    if (lastPanel === next) return;
    if (lastPanel && animate) swapPanels(has);
    lastPanel = next;
  }

  function swapPanels(lyricsOn) {
    var show = lyricsOn ? lyricWrap : null;
    var hide = lyricsOn ? null : lyricWrap;
    // 退场：保持挂载淡出，到时摘类
    if (hide) {
      clearTimeout(hide.__swapT);
      hide.classList.remove('is-swap-in');
      hide.classList.add('is-swap-out');
      hide.__swapT = setTimeout(function () {
        hide.classList.remove('is-swap-out');
        hide.__swapT = 0;
      }, SWAP_MS);
    }
    // 入场：淡入 + 轻微上浮
    if (show) {
      clearTimeout(show.__swapT); show.__swapT = 0;
      show.classList.remove('is-swap-out');
      show.classList.remove('is-swap-in');
      void show.offsetWidth;
      show.classList.add('is-swap-in');
    }
  }

  /* 搜索 / 封面 / 队列共用时长、缓动与开始时间。反向时先读当前呈现值再取消旧动画，
   * finished 只由最新一组调用收尾；不以独立定时器猜测卸载时刻。 */
  function reducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }
  function surfaceFrame(el, to, hiddenFrom) {
    if (!el) return null;
    var cs = getComputedStyle(el), from = {};
    var hidden = cs.display === 'none';
    Object.keys(to).forEach(function (key) { from[key] = hidden && hiddenFrom ? hiddenFrom[key] : cs[key]; });
    return { el: el, from: from, to: to };
  }
  function animateSurfaces(frames, done) {
    frames = frames.filter(Boolean);
    var reduce = reducedMotion();
    var cs = getComputedStyle(player);
    var duration = Number(cs.getPropertyValue('--surface-motion-ms')) || 320;
    var easing = cs.getPropertyValue('--surface-motion-ease').trim() || 'cubic-bezier(0.22, 0.61, 0.36, 1)';
    var animations = [];
    frames.forEach(function (f) {
      if (f.el._surfaceAnim) { f.el._surfaceAnim.cancel(); f.el._surfaceAnim = null; }
      if (SHOT || !f.el.animate || getComputedStyle(f.el).display === 'none') return;
      var from = Object.assign({}, f.from), to = Object.assign({}, f.to);
      if (reduce) {
        /* 减少动态时只淡入淡出，不插值尺寸、间距或位移。 */
        if (!Object.prototype.hasOwnProperty.call(to, 'opacity')) return;
        from = { opacity: from.opacity }; to = { opacity: to.opacity };
      }
      var anim = f.el.animate([from, to], { duration: duration, easing: easing, fill: 'both' });
      f.el._surfaceAnim = anim;
      animations.push({ el: f.el, anim: anim });
    });
    /* 所有元素共享同一帧的时间零点，包括占位宽度与封面缩放。 */
    var start = document.timeline.currentTime;
    animations.forEach(function (a) { if (start !== null) a.anim.startTime = start; });
    if (!animations.length) { if (done) done(); return; }
    Promise.all(animations.map(function (a) { return a.anim.finished; })).then(function () {
      if (!animations.every(function (a) { return a.el._surfaceAnim === a.anim; })) return;
      if (done) done();
      animations.forEach(function (a) { a.el._surfaceAnim = null; a.anim.cancel(); });
    }, function () {
      /* 中途反向：旧回调不得卸载新页面。跨布局切换时也释放旧组未被复用的元素。 */
      animations.forEach(function (a) {
        if (a.el._surfaceAnim === a.anim) { a.el._surfaceAnim = null; a.anim.cancel(); }
      });
    });
  }

  function setSearchCover(t) {
    var img = $('searchCoverImg'), btn = $('searchCoverBtn');
    if (!img || !btn) return;
    var src = t && t.pic ? withSession(coverSrc(t.pic)) : '';
    if ((img.getAttribute('src') || '') === src) return;
    img.hidden = true; btn.classList.remove('has-cover');
    img.onload = function () { img.hidden = false; btn.classList.add('has-cover'); };
    img.onerror = function () { img.hidden = true; btn.classList.remove('has-cover'); };
    if (src) img.src = src; else img.removeAttribute('src');
  }

  function setDrawer(open) {
    if (open === state.drawer && !player.classList.contains('is-q-leaving')) return;
    var frames = [
      surfaceFrame($('queue'), { transform: open ? 'none' : 'translateX(100%)', opacity: open ? '1' : '0' }, { transform: 'translateX(100%)', opacity: '0' }),
      surfaceFrame(drawerScrim, { opacity: open ? '1' : '0' }, { opacity: '0' })
    ];
    state.drawer = open;
    player.classList.toggle('is-q-leaving', !open);
    renderChrome();
    animateSurfaces(frames, function () { player.classList.remove('is-q-leaving'); });
    persistState();
  }

  function setCompactPage(next) {
    var open = next === 'queue';
    var frames = [
      surfaceFrame($('queue'), { transform: open ? 'none' : 'translateX(100%)', opacity: open ? '1' : '0' }, { transform: 'translateX(100%)', opacity: '0' }),
      surfaceFrame($('scene'), { transform: open ? 'translateX(-6%)' : 'none', opacity: open ? '0' : '1' }, { transform: 'translateX(-6%)', opacity: '0' })
    ];
    state.page = next;
    player.classList.toggle('is-q-in', open);
    player.classList.toggle('is-q-leaving', !open);
    renderChrome(); renderAsk();
    animateSurfaces(frames, function () { player.classList.remove('is-q-in', 'is-q-leaving'); });
    persistState();
  }

  $('queueBtn').addEventListener('click', function () {
    var layout = player.getAttribute('data-layout');
    if (layout === 'wide') setDrawer(!state.drawer);
    else if (layout === 'compact') setCompactPage(state.page === 'play' ? 'queue' : 'play');
    else { renderChrome(); persistState(); }   // long：队列常驻，无抽屉
  });

  $('backBtn').addEventListener('click', function () { setCompactPage('play'); });

  /* 播放页红心（曲名下方 meta 旁）：点一下切换对当前曲的喜欢。 */
  if ($('stageFavBtn')) $('stageFavBtn').addEventListener('click', function () {
    var t = currentTrack();
    if (!t) return;
    var nowOn = toggleFav(t.id);
    renderQueue();
    renderTrack();
    popHeart(this);
    toast(nowOn ? '已加入我的喜欢' : '已取消喜欢');
  });

  $('drawerCloseBtn').addEventListener('click', closeDrawer);

  function closeDrawer() { setDrawer(false); }

  drawerScrim.addEventListener('click', closeDrawer);

  /* ---------- 队列行 / 浮层 ---------- */
  var moreTargetUid = null;
  var moreAnchor = null;      // 「⋯」菜单打开时的锚（移动浮层定位用）
  var morePop = $('morePop');
  var movePop = $('movePop');
  var importPop = $('importPop');
  var matchPop = $('matchPop'), editPop = $('editPop');
  var songEditPop = $('songEditPop'), songEditTargetUid = '', songEditSeq = 0, songEditLoadSeq = 0, songEditBusy = false, songEditSaving = false, songEditController = null;
  var songEditRef = null, songEditCandidates = [], songEditCovers = [], songEditCover = null, songEditDefaultCover = null, songEditIdentity = null;
  var songEditAttempted = false, songEditAttemptFailed = false, songEditAttemptReason = '', songEditAttemptArtist = '', songEditCoverDirty = false;
  var songEditRestoreInfoDraft = false, songEditRestoreCoverDraft = false;
  var listPop = $('listPop');
  var importNote = $('importNote');
  var importBusy = false;

  function setNote(msg) { if (importNote) importNote.textContent = msg || ''; }

  /* ============================================================
     涟漪参数「玩具箱」面板（仅宽窗，左下角）
     ------------------------------------------------------------
     三组门槛/浓淡 + 重置 + 说明；实时生效（改后续帧的观感，不重建分析链、不动音量）。
     存储键 player-ripple-tune（跟 player-split 同路），SDK 就绪后读，读不到用默认。
     面板皮复用 .pop；图标常态半透明，hover/聚焦/打开提亮；沉浸淡出、截图隐藏由 CSS 管。
     ============================================================ */
  var RIPPLE_TUNE_KEY = 'player-ripple-tune';
  var rippleToolBtn = $('rippleToolBtn');
  var rippleToolPop = $('rippleToolPop');
  var rippleSaveTimer = 0;

  function rippleTuneNow() { return rippleHandle ? rippleHandle.getTune() : null; }
  function rippleSaveTune() {
    clearTimeout(rippleSaveTimer);
    rippleSaveTimer = setTimeout(function () {
      rippleSaveTimer = 0;
      var t = rippleTuneNow();
      if (t) storeSet(RIPPLE_TUNE_KEY, t);
    }, 300);
  }
  /* 把 6 个滑杆/输出同步到当前 tune（打开面板、重置、外部 setTune 后调）。 */
  function renderRippleTune() {
    var t = rippleTuneNow();
    if (!t || !rippleToolPop) return;
    ['bassThreshold', 'bassOpacity', 'beatThreshold', 'beatOpacity', 'hatThreshold', 'hatOpacity'].forEach(function (k) {
      var opacity = /Opacity$/.test(k), value = opacity ? Math.round(t[k] * 100) : t[k];
      var el = $('rt_' + k);
      if (el && String(el.value) !== String(value)) el.value = value;
      var out = $('rtv_' + k);
      if (out) out.textContent = opacity ? value + '%' : Number(value).toFixed(k === 'hatThreshold' ? 5 : 4);
    });
  }
  function openRippleTool() {
    if (!rippleToolPop) return;
    renderRippleTune();
    rippleToolPop.hidden = false;
    if (rippleToolBtn) rippleToolBtn.setAttribute('aria-expanded', 'true');
  }
  function closeRippleTool() {
    if (!rippleToolPop || rippleToolPop.hidden) return;
    rippleToolPop.hidden = true;
    if (rippleToolBtn) rippleToolBtn.setAttribute('aria-expanded', 'false');
  }
  if (rippleToolBtn && rippleToolPop) {
    rippleToolBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (rippleToolPop.hidden) { closePops(); openRippleTool(); } else closeRippleTool();
    });
    rippleToolPop.addEventListener('click', function (e) { e.stopPropagation(); });
    ['bassThreshold', 'bassOpacity', 'beatThreshold', 'beatOpacity', 'hatThreshold', 'hatOpacity'].forEach(function (k) {
      var el = $('rt_' + k);
      if (!el) return;
      el.addEventListener('input', function () {
        if (!rippleHandle) return;
        var patch = {}; patch[k] = Number(el.value) / (/Opacity$/.test(k) ? 100 : 1);
        rippleHandle.setTune(patch);
        renderRippleTune(); rippleSaveTune();
      });
    });
    var rtReset = $('rtResetBtn');
    if (rtReset) rtReset.addEventListener('click', function () {
      if (!rippleHandle) return;
      rippleHandle.resetTune();
      renderRippleTune();
      rippleSaveTune();
    });
  }

  function closePops() {
    morePop.hidden = true;
    importPop.hidden = true;
    if (unavailablePop) unavailablePop.hidden = true;
    if (listPop) listPop.hidden = true;
    if (movePop) movePop.hidden = true;
    if (songEditPop && !songEditPop.hidden) closeSongEditor();
    if (matchPop && !matchPop.hidden) closeMatchPanel();
    if (editPop && !editPop.hidden) closeEditPanel();
    if (rippleToolPop) closeRippleTool();
    if (coverPanel && !coverJob && !singleCoverBusy) { coverPanel.hidden = true; ++coverPanelSeq; }
    if (coverPickPanel && !coverPickPanel.hidden) closeCoverChooser();
    $('importBtn').setAttribute('aria-expanded', 'false');
    moreTargetUid = null;
    moreAnchor = null;
    suppressTabId = '';
  }

  /* 把浮层定位到锚点下方（越界就翻到上方）；锚在 .q-more 图标按钮上。 */
  function placePop(pop, anchor) {
    var pr = queue.getBoundingClientRect();
    var ar = anchor.getBoundingClientRect();
    pop.hidden = false;
    var w = pop.offsetWidth;
    var h = pop.offsetHeight;
    var top = ar.bottom - pr.top + 6;
    if (top + h > pr.height - 8) top = Math.max(8, ar.top - pr.top - h - 6);
    var left = ar.right - pr.left - w;
    left = Math.max(8, Math.min(left, pr.width - w - 8));
    pop.style.top = top + 'px';
    pop.style.left = left + 'px';
  }

  /* ---------- 长按排序：稳定 DOM、局部弹簧、松手一次提交 ---------- */
  var reorderGesture = null, reorderPending = false, reorderClick = null;
  var REORDER_HOLD_MS = 450, REORDER_SLOP = 8;

  function movedBefore(items, key, beforeKey, keyOf) {
    var source = null, rest = [];
    items.forEach(function (item) { if (keyOf(item) === key) source = item; else rest.push(item); });
    if (!source) return null;
    var at = beforeKey === null ? rest.length : rest.findIndex(function (item) { return keyOf(item) === beforeKey; });
    if (at < 0) return null;
    rest.splice(at, 0, source);
    return rest;
  }
  function restoreReorderKeys(items, keys, keyOf) {
    var byKey = Object.create(null), known = Object.create(null), at = 0;
    items.forEach(function (item) { byKey[keyOf(item)] = item; });
    var ordered = keys.filter(function (key) { known[key] = true; return !!byKey[key]; });
    return items.map(function (item) { return known[keyOf(item)] ? byKey[ordered[at++]] : item; });
  }
  function putTrackOrder(list, own) {
    var at = 0;
    state.tracks = state.tracks.map(function (t) { return t.list === list && !t.detached ? own[at++] : t; });
  }
  function submitReorder(kind, key, beforeKey, list) {
    if (reorderPending) return false;
    var keyOf = kind === 'tabs' ? function (l) { return l.id; } : function (t) { return t.uid; };
    var own = kind === 'tabs' ? state.lists : state.tracks.filter(function (t) { return t.list === list && !t.detached; });
    var next = movedBefore(own, key, beforeKey, keyOf);
    if (!next) { toast('列表已更新，请重新拖动'); refreshLibrary(); return false; }
    var previous = own.map(keyOf), target = kind === 'tracks' ? trackByUid(key) : null;
    var anchor = kind === 'tracks' && beforeKey ? trackByUid(beforeKey) : null;
    var payload = kind === 'tabs' ? { id: key, beforeId: beforeKey } : {
      list: list, id: target.id, url: target.raw.url || target.url,
      beforeId: anchor ? anchor.id : null, beforeUrl: anchor ? (anchor.raw.url || anchor.url) : null
    };
    if (kind === 'tabs') { state.lists = next; listsBase = copyLists(next); }
    else { putTrackOrder(list, next); playlistBase = state.tracks.filter(function (t) { return !t.detached; }).map(toStoredTrack); }
    libraryEdit++;
    reorderPending = true;
    // 同一页面的改名、导入、切歌落盘先落定，服务器也使用同一个串行写者。
    var pending = Promise.all([listsSaveChain, saveChain]).then(function () {
      return apiPostJson(kind === 'tabs' ? ENDPOINT.lists + '/reorder' : API + '/api/playlist/reorder', payload);
    }).then(function (res) {
      if (!res.ok || !res.body || !res.body.ok) throw new Error((res.body && res.body.error) || '排序写入失败');
    }).catch(function (err) {
      // 只恢复排序，不能拿整份旧快照覆盖期间的新曲目、改名或删除。
      if (kind === 'tabs') { state.lists = restoreReorderKeys(state.lists, previous, keyOf); listsBase = null; }
      else {
        var latest = state.tracks.filter(function (t) { return t.list === list && !t.detached; });
        putTrackOrder(list, restoreReorderKeys(latest, previous, keyOf)); playlistBase = null;
      }
      libraryEdit++;
      console.warn('[player] 排序保存失败', err);
      toast('排序未保存，已恢复并重新同步列表');
    });
    if (kind === 'tabs') listsSaveChain = pending;
    else saveChain = pending;
    pending.then(function () {
      reorderPending = false;
      renderQueue();
      refreshLibrary();
    });
    return true;
  }

  function reorderLayout(p) {
    var order = p.items.slice(), source = order.splice(p.originalIndex, 1)[0];
    order.splice(p.index, 0, source);
    var pos = p.first;
    order.forEach(function (item) { item.dest = pos; item.target = pos - item.start; pos += item.size + p.gap; });
    p.order = order;
  }
  function reorderSpring(item, field, velocity, target, dt) {
    // 两个小步限制低帧率数值误差；阻尼略低于临界值，只有克制的回弹。
    for (var i = 0; i < 2; i++) {
      item[velocity] += (520 * (target - item[field]) - 32 * item[velocity]) * dt / 2;
      item[field] += item[velocity] * dt / 2;
    }
  }
  function reorderFrame(now) {
    var p = reorderGesture;
    if (!p || !p.armed) return;
    var dt = Math.min(0.034, Math.max(0.001, (now - (p.lastFrame || now - 16)) / 1000));
    p.lastFrame = now;
    var scroll = p.horizontal ? p.container.scrollLeft : p.container.scrollTop;
    if (p.phase === 'drag') {
      var bounds = p.container.getBoundingClientRect();
      var low = p.horizontal ? bounds.left : bounds.top, high = p.horizontal ? bounds.right : bounds.bottom;
      var edge = Math.min(40, (high - low) / 4), speed = 0;
      if (p.pointer < low + edge) speed = -Math.pow(Math.min(1, (low + edge - p.pointer) / edge), 2) * 420;
      else if (p.pointer > high - edge) speed = Math.pow(Math.min(1, (p.pointer - high + edge) / edge), 2) * 420;
      if (p.moved && speed) {
        if (p.horizontal) p.container.scrollLeft += speed * dt;
        else p.container.scrollTop += speed * dt;
        scroll = p.horizontal ? p.container.scrollLeft : p.container.scrollTop;
      }
      // 中心可以到首尾边缘；否则等高行被边界钳住，会永远跨不过首项/末项中心。
      p.ghostPos = Math.max(p.first - p.source.size / 2, Math.min(p.last - p.source.size / 2, p.source.start + p.pointer - p.down + scroll - p.scrollStart));
      var center = p.ghostPos + p.source.size / 2;
      while (p.index < p.items.length - 1) {
        var right = p.order[p.index + 1];
        if (center <= right.dest + right.size / 2 + 4) break;
        p.index++; reorderLayout(p);
      }
      while (p.index > 0) {
        var left = p.order[p.index - 1];
        if (center >= left.dest + left.size / 2 - 4) break;
        p.index--; reorderLayout(p);
      }
    } else {
      if (p.reduce) p.ghostPos = p.source.dest;
      else reorderSpring(p, 'ghostPos', 'ghostVelocity', p.source.dest, dt);
    }
    var quiet = true;
    p.items.forEach(function (item) {
      if (item === p.source) return;
      var distance = Math.abs(item.dest + item.size / 2 - p.ghostPos - p.source.size / 2);
      var pressure = p.phase === 'drag' && p.moved ? Math.pow(Math.max(0, 1 - distance / ((item.size + p.source.size) / 2 + 36)), 3) : 0;
      var scaleTarget = p.reduce ? 1 : 1 - 0.035 * pressure;
      if (p.reduce) { item.offset = item.target; item.scale = 1; }
      else { reorderSpring(item, 'offset', 'velocity', item.target, dt); reorderSpring(item, 'scale', 'scaleVelocity', scaleTarget, dt); }
      var transform = p.horizontal
        ? 'translate3d(' + item.offset.toFixed(2) + 'px,0,0) scale(' + item.scale.toFixed(4) + ',1)'
        : 'translate3d(0,' + item.offset.toFixed(2) + 'px,0) scale(1,' + item.scale.toFixed(4) + ')';
      if (transform !== item.transform) { item.el.style.transform = transform; item.transform = transform; }
      if (Math.abs(item.offset - item.target) > 0.15 || Math.abs(item.velocity) > 1 || Math.abs(item.scale - 1) > 0.001) quiet = false;
    });
    var lift = p.reduce ? 1 : (p.phase === 'drag' ? 1.015 : 1 + 0.015 * Math.max(0, 1 - (now - p.settleAt) / 180));
    p.ghost.style.transform = p.horizontal
      ? 'translate3d(' + (p.ghostPos - scroll).toFixed(2) + 'px,' + p.cross + 'px,0) scale(' + lift + ')'
      : 'translate3d(' + p.cross + 'px,' + (p.ghostPos - scroll).toFixed(2) + 'px,0) scale(' + lift + ')';
    if (p.phase === 'settle' && ((quiet && Math.abs(p.ghostPos - p.source.dest) < 0.2 && now - p.settleAt >= 180) || now - p.settleAt > 600 || p.reduce)) {
      finishReorder(); return;
    }
    p.frame = requestAnimationFrame(reorderFrame);
  }
  function finishReorder(repaint) {
    var p = reorderGesture;
    if (!p) return;
    reorderGesture = null;
    clearTimeout(p.timer); cancelAnimationFrame(p.frame || 0);
    if (p.pointerId !== null) { try { p.container.releasePointerCapture(p.pointerId); } catch (e) {} }
    p.container.classList.remove('is-reorder-press', 'is-reordering');
    if (p.items) p.items.forEach(function (item) { item.el.style.removeProperty('transform'); item.el.classList.remove('is-reorder-source'); });
    if (p.layer) p.layer.remove();
    if (p.armed && repaint !== false) renderQueue();
    if (listsDirty && repaint !== false) refreshLibrary();
  }
  function cancelReorder(repaint) {
    var p = reorderGesture;
    if (p && p.armed) reorderClick = { container: p.container, until: Date.now() + 800 };
    finishReorder(repaint);
  }
  function armReorder(p) {
    if (reorderGesture !== p || !p.el.isConnected) return;
    p.container.classList.add('is-reordering');
    var cr = p.container.getBoundingClientRect(), qr = queue.getBoundingClientRect();
    var scroll = p.horizontal ? p.container.scrollLeft : p.container.scrollTop;
    p.items = Array.prototype.map.call(p.container.querySelectorAll(p.selector), function (el) {
      var r = el.getBoundingClientRect();
      return { el: el, key: el.getAttribute(p.attribute), start: (p.horizontal ? r.left - cr.left : r.top - cr.top) + scroll,
        size: p.horizontal ? r.width : r.height, offset: 0, velocity: 0, scale: 1, scaleVelocity: 0 };
    });
    p.originalIndex = p.items.findIndex(function (item) { return item.el === p.el; });
    if (p.originalIndex < 0) { cancelReorder(); return; }
    p.source = p.items[p.originalIndex]; p.index = p.originalIndex;
    p.first = p.items[0].start;
    p.gap = p.items.length > 1 ? Math.max(0, p.items[1].start - p.items[0].start - p.items[0].size) : 0;
    p.last = p.items[p.items.length - 1].start + p.items[p.items.length - 1].size;
    p.scrollStart = scroll; p.ghostPos = p.source.start; p.ghostVelocity = 0;
    p.reduce = reducedMotion() || SHOT;
    var r = p.el.getBoundingClientRect();
    p.cross = p.horizontal ? r.top - cr.top : r.left - cr.left;
    p.layer = document.createElement('div'); p.layer.className = 'reorder-layer'; p.layer.setAttribute('aria-hidden', 'true');
    p.layer.style.cssText = 'left:' + (cr.left - qr.left) + 'px;top:' + (cr.top - qr.top) + 'px;width:' + cr.width + 'px;height:' + cr.height + 'px';
    p.ghost = p.el.cloneNode(true); p.ghost.removeAttribute('id');
    p.ghost.querySelectorAll('[id]').forEach(function (el) { el.removeAttribute('id'); });
    p.ghost.setAttribute('inert', ''); p.ghost.classList.add('reorder-ghost');
    p.ghost.style.width = r.width + 'px'; p.ghost.style.height = r.height + 'px';
    p.layer.appendChild(p.ghost); queue.appendChild(p.layer);
    p.el.classList.add('is-reorder-source');
    p.armed = true; p.phase = 'drag';
    closePops(); reorderLayout(p);
    if (p.pointerId !== null) { try { p.container.setPointerCapture(p.pointerId); } catch (e) {} }
    p.frame = requestAnimationFrame(reorderFrame);
  }
  function beginReorder(container, kind, e, pointerId, touchId) {
    if (reorderGesture || reorderPending || renaming || (kind === 'tabs' ? !listsBase : !playlistBase)) return;
    var hit = e.target.closest(kind === 'tabs' ? '.list-tab' : '.q-hit');
    if (!hit || !container.contains(hit)) return;
    var el = kind === 'tabs' ? hit : hit.closest('.q-row');
    if (kind === 'tracks' && (state.activeList === 'recent' || queueSearchText(queueSearchQuery))) return;
    reorderClick = null;
    var p = reorderGesture = { container: container, kind: kind, list: state.activeList, el: el,
      selector: kind === 'tabs' ? '.list-tab' : '.q-row', attribute: kind === 'tabs' ? 'data-list' : 'data-uid',
      horizontal: kind === 'tabs', pointerId: pointerId, touchId: touchId, downX: e.clientX, downY: e.clientY,
      down: kind === 'tabs' ? e.clientX : e.clientY, pointer: kind === 'tabs' ? e.clientX : e.clientY, moved: false, armed: false };
    container.classList.add('is-reorder-press');
    p.timer = setTimeout(function () { armReorder(p); }, REORDER_HOLD_MS);
  }
  function moveReorder(e) {
    var p = reorderGesture;
    if (!p || p.phase === 'settle') return;
    var travel = Math.max(Math.abs(e.clientX - p.downX), Math.abs(e.clientY - p.downY));
    if (!p.armed) { if (travel > REORDER_SLOP) cancelReorder(); return; }
    p.pointer = p.horizontal ? e.clientX : e.clientY;
    if (travel > REORDER_SLOP) p.moved = true;
  }
  function dropReorder() {
    var p = reorderGesture;
    if (!p || p.phase === 'settle') return;
    if (!p.armed) { finishReorder(); return; }
    reorderClick = { container: p.container, until: Date.now() + 800 };
    if (!p.moved) {
      finishReorder();
      return;
    }
    // 最后一记 move 和 up 可能落在同一帧，提交前更新命中位置。
    cancelAnimationFrame(p.frame || 0); reorderFrame(performance.now());
    if (p.index !== p.originalIndex) {
      var anchor = p.order[p.index + 1];
      submitReorder(p.kind, p.source.key, anchor ? anchor.key : null, p.list);
    }
    p.phase = 'settle'; p.settleAt = performance.now();
  }
  function bindReorder(container, kind) {
    container.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch' || e.button !== 0 || e.isPrimary === false) return;
      reorderClick = null; // 下一次真实按下代表新操作，不吞掉红心/更多按钮。
      beginReorder(container, kind, e, e.pointerId, null);
    });
    container.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { cancelReorder(); return; }
      reorderClick = null;
      var t = e.touches[0];
      beginReorder(container, kind, { target: e.target, clientX: t.clientX, clientY: t.clientY }, null, t.identifier);
    }, { passive: true });
    container.addEventListener('scroll', function () { if (reorderGesture && reorderGesture.container === container && !reorderGesture.armed) cancelReorder(); }, { passive: true });
    container.addEventListener('pointerleave', function () { if (reorderGesture && reorderGesture.container === container && !reorderGesture.armed && reorderGesture.touchId === null) cancelReorder(); });
    ['click', 'dblclick'].forEach(function (event) {
      container.addEventListener(event, function (e) {
        if ((reorderGesture && reorderGesture.armed) || (e.detail !== 0 && reorderClick && reorderClick.container === container && Date.now() < reorderClick.until)) {
          e.preventDefault(); e.stopImmediatePropagation();
        }
      }, true);
    });
    container.addEventListener('contextmenu', function (e) {
      if (reorderGesture) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
    container.addEventListener('keydown', function (e) {
      if (!e.altKey || !e.shiftKey || reorderGesture || reorderPending) return;
      var backwards = e.key === (kind === 'tabs' ? 'ArrowLeft' : 'ArrowUp');
      if (!backwards && e.key !== (kind === 'tabs' ? 'ArrowRight' : 'ArrowDown')) return;
      if (kind === 'tracks' && (state.activeList === 'recent' || queueSearchText(queueSearchQuery))) return;
      var item = e.target.closest(kind === 'tabs' ? '.list-tab' : '.q-row');
      if (!item) return;
      var attr = kind === 'tabs' ? 'data-list' : 'data-uid', key = item.getAttribute(attr);
      var els = Array.prototype.slice.call(container.querySelectorAll(kind === 'tabs' ? '.list-tab' : '.q-row'));
      var at = els.indexOf(item), to = at + (backwards ? -1 : 1);
      if (to < 0 || to >= els.length) return;
      e.preventDefault();
      var before = backwards ? els[to] : els[to + 1];
      if (submitReorder(kind, key, before ? before.getAttribute(attr) : null, state.activeList)) {
        renderQueue();
        var focus = Array.prototype.find.call(container.querySelectorAll(kind === 'tabs' ? '.list-tab' : '.q-row'), function (el) { return el.getAttribute(attr) === key; });
        if (focus) (kind === 'tabs' ? focus : focus.querySelector('.q-hit')).focus();
      }
    });
  }
  bindReorder(queueList, 'tracks');
  if (listTabs) bindReorder(listTabs, 'tabs');
  document.addEventListener('pointermove', function (e) {
    if (!reorderGesture || reorderGesture.pointerId !== e.pointerId) return;
    if (reorderGesture.armed) e.preventDefault();
    moveReorder(e);
  }, { passive: false });
  document.addEventListener('pointerup', function (e) { if (reorderGesture && reorderGesture.pointerId === e.pointerId) dropReorder(); });
  document.addEventListener('pointercancel', function (e) { if (reorderGesture && reorderGesture.pointerId === e.pointerId) cancelReorder(); });
  document.addEventListener('lostpointercapture', function (e) { if (reorderGesture && reorderGesture.pointerId === e.pointerId && reorderGesture.phase === 'drag') cancelReorder(); });
  document.addEventListener('touchmove', function (e) {
    var p = reorderGesture;
    if (!p || p.touchId === null) return;
    if (e.touches.length !== 1) { cancelReorder(); return; }
    if (p.armed && e.cancelable) e.preventDefault();
    var t = e.touches[0]; moveReorder({ clientX: t.clientX, clientY: t.clientY });
  }, { passive: false });
  document.addEventListener('touchend', function (e) {
    var p = reorderGesture;
    if (!p || p.touchId === null) return;
    if (Array.prototype.some.call(e.changedTouches, function (t) { return t.identifier === p.touchId; })) {
      if (p.armed && e.cancelable) e.preventDefault();
      dropReorder();
    }
  }, { passive: false });
  document.addEventListener('touchcancel', function () { if (reorderGesture && reorderGesture.touchId !== null) cancelReorder(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && reorderGesture && reorderGesture.phase !== 'settle') { e.preventDefault(); e.stopImmediatePropagation(); cancelReorder(); } }, true);
  window.addEventListener('blur', function () { if (reorderGesture && reorderGesture.phase !== 'settle') cancelReorder(); });
  window.addEventListener('pagehide', function () { cancelReorder(false); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) cancelReorder(); });
  if (window.ResizeObserver) new ResizeObserver(function () {
    if (reorderGesture && reorderGesture.armed && reorderGesture.phase !== 'settle') cancelReorder();
  }).observe(queue);

  queueList.addEventListener('click', function (e) {
    // 空列表引导按钮（本地页）
    if (e.target.closest('#localPickBtn')) { pickLocalFolder(); return; }
    if (e.target.closest('#localRescanBtn')) { syncLocalFolder(true); return; }

    // 红心：加/取消「我的喜欢」。不改列表归属，只动 fav 那份副本。
    var favHit = e.target.closest('.q-fav');
    if (favHit) {
      e.stopPropagation();
      var fr = favHit.closest('.q-row');
      var ft = trackByUid(fr.getAttribute('data-uid'));
      if (ft) {
        var nowOn = toggleFav(ft.id);
        renderQueue();
        renderTrack();
        toast(nowOn ? '已加入我的喜欢' : '已取消喜欢');
      }
      return;
    }

    var more = e.target.closest('.q-more');
    if (more) {
      e.stopPropagation();
      var row = more.closest('.q-row');
      moreTargetUid = row.getAttribute('data-uid');
      moreAnchor = more;
      var t = trackByUid(moreTargetUid);
      $('moreTitle').textContent = t ? t.title + ' — ' + t.artist : '';
      if ($('moreRef')) $('moreRef').textContent = referenceSummary(t);
      /* 「移动到…」只给真歌单（fav + imp:）显示 —— 本地/最近播放不出入口。
       * 本地移动会破坏「本地严格=文件夹」不变式；最近播放想收藏直接点红心。 */
      var mv = $('moveBtn');
      if (mv) mv.hidden = !moveTargetAllowed(t);
      importPop.hidden = true;
      if (movePop) movePop.hidden = true;
      placePop(morePop, more);
      return;
    }
    var hit = e.target.closest('.q-hit');
    if (hit) {
      var li = hit.closest('.q-row');
      playTrack(li.getAttribute('data-uid'));
    }
  });

  /* 顶部歌单切换条 */
  var suppressTabId = '';   // 管理菜单打开后，锚点上的 click 不误切列表
  if (listTabs) {
    // 溢出提示：滚动位置一变就重算两侧渐隐；宿主改宽（ResizeObserver）也要跟着重算
    listTabs.addEventListener('scroll', updateTabFade, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(updateTabFade).observe(listTabs);
    // 鼠标竖滚轮 → 横向滚（触控板/触摸本来就能横滑；鼠标用户原来只能按住 shift）
    listTabs.addEventListener('wheel', function (e) {
      if (listTabs.scrollWidth - listTabs.clientWidth <= 1) return;
      var d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!d) return;
      e.preventDefault();
      listTabs.scrollLeft += d;
    }, { passive: false });
    listTabs.addEventListener('click', function (e) {
      var tab = e.target.closest('.list-tab');
      if (!tab) return;
      if (suppressTabId && tab.getAttribute('data-list') === suppressTabId) { suppressTabId = ''; return; }
      var id = tab.getAttribute('data-list');
      if (!id || id === state.activeList) return;
      renaming = false;
      if (id === 'recent') resortRecent();   // 切进来才按时间重排；播放中不动
      state.activeList = id;
      renderQueue();
      centerCurrentInQueue();   // 切回该列表时，把正在播的那首滚进视野中部
      renderTrack();
      persistState();
    });
    // 双击当前项 → 重命名（内联输入，轻量）
    listTabs.addEventListener('dblclick', function (e) {
      var tab = e.target.closest('.list-tab.is-active');
      if (tab) startRename();
    });
    // 右键导入列表 → 删除确认（轻量浮层，不用模态）
    listTabs.addEventListener('contextmenu', function (e) {
      var tab = e.target.closest('.list-tab');
      if (!tab) return;
      var id = tab.getAttribute('data-list');
      if (!id || id === 'local') return;   // 本地不可删，不弹
      e.preventDefault();
      openListPop(tab);
    });
    // 长按只排序；歌单管理留给右键。
  }

  /* ---------- 歌单重命名（内联编辑，不用模态） ---------- */
  var renaming = false;
  function startRename() {
    var l = findList(state.activeList);
    if (!l || l.id === 'local' || l.id === 'fav' || l.id === 'recent') return;  // 本地/我的喜欢/最近播放名固定
    var host = $('queueTitle');
    if (!host || host.querySelector('input')) return;
    renaming = true;
    host.innerHTML = '<input class="list-name-input" id="listNameInput" type="text" maxlength="40" aria-label="歌单名">';
    var inp = $('listNameInput');
    inp.value = l.name || '';
    inp.focus();
    try { inp.select(); } catch (e) {}
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
      else if (e.key === 'Escape') { e.preventDefault(); cancelRename(); }
    });
    inp.addEventListener('blur', commitRename);
  }
  function commitRename() {
    var inp = $('listNameInput');
    if (!inp) return;
    var l = findList(state.activeList);
    var v = String(inp.value || '').trim();
    if (l && v) { l.name = v; saveLists(); }
    renaming = false;
    renderQueue();  // 重渲染队列头，输入框自然移除
  }
  function cancelRename() { renaming = false; renderQueue(); }
  if ($('renameBtn')) $('renameBtn').addEventListener('click', function (e) { e.stopPropagation(); startRename(); });

  /* ---------- 歌单删除（右键导入列表）---------- */
  var listDeleteTarget = null;
  function openListPop(tab) {
    if (!tab) return;
    var id = tab.getAttribute('data-list');
    if (!id || id === 'local' || id === 'fav' || id === 'recent') return;   // 固定列表不出删除菜单
    var l = findList(id);
    if (!l) return;
    listDeleteTarget = id;
    var title = $('listPopTitle');
    if (title) title.textContent = '歌单管理 · ' + (l.name || defaultListName(id));
    closePops();
    placePop(listPop, tab);
    suppressTabId = id;   // 紧随长按释放的 click 不当作切列表
  }
  /* 删除一个导入列表：删元数据 + 删该列表下所有曲目条目。
   * 正在播的那首被删时：继续播完，只把列表从切换条拿掉 —— 办法是**豁免当前曲目**
   * （在 state.tracks 里给它打 detached 标记、保留运行时条目；否则 currentTrack() 找不到它，
   * 标题/进度/歌词会崩）。detached 条目不回写盘（见 savePlaylist），下次启动不会把已删列表重建。
   * 本地列表不可删（它是固定文件夹的投影）。 */
  function deleteList(id) {
    id = String(id || '');
    if (!id || id === 'local') { toast('本地列表不可删除'); return false; }
    if (id === 'fav') { toast('「我的喜欢」不可删除，逐首取消红心即可'); return false; }
    if (id === 'recent') { toast('「最近播放」不可删除'); return false; }
    var l = findList(id);
    if (!l) return false;
    var keepUid = state.currentUid;
    var dropped = 0;
    state.tracks = state.tracks.filter(function (t) {
      if (t.list !== id) return true;
      if (t.uid === keepUid) { t.detached = true; return true; }   // 豁免正在播的那首
      dropped++;
      return false;
    });
    state.lists = state.lists.filter(function (x) { return x.id !== id; });
    saveLists();
    if (state.activeList === id) {
      state.activeList = findList('local') ? 'local' : (state.lists[0] ? state.lists[0].id : 'local');
    }
    savePlaylist();   // 全量回写（detached 条目不落盘）
    renderQueue();
    renderTrack();
    renderProgress();
    persistNow();
    toast('已删除歌单「' + (l.name || defaultListName(id)) + '」' + (dropped ? '，' + dropped + ' 首' : ''));
    return true;
  }
  if (listPop) {
    $('listDeleteBtn').addEventListener('click', function (e) {
      e.stopPropagation();
      var id = listDeleteTarget;
      listDeleteTarget = null;
      closePops();
      if (id) deleteList(id);
    });
    $('listCancelBtn').addEventListener('click', function (e) {
      e.stopPropagation();
      listDeleteTarget = null;
      closePops();
    });
  }

  /* 删除：先本地移除（即时反馈），再叫后端删列表 + 清 media/lyrics；失败回滚 */
  $('removeBtn').addEventListener('click', function () {
    if (!moreTargetUid) return;
    var uid = moreTargetUid;
    var target = trackByUid(uid);
    var wasCurrent = uid === state.currentUid;
    var idx = currentIndex();
    closePops();

    var prevTracks = state.tracks.slice();
    var prevUid = state.currentUid;
    var prevProgress = state.progress;

    state.tracks = state.tracks.filter(function (x) { return x.uid !== uid; });
    if (wasCurrent) {
      var vis = visibleTracks();
      if (vis.length) {
        var next = vis[Math.min(idx < 0 ? 0 : idx, vis.length - 1)];
        state.currentUid = next.uid;
        state.progress = 0;
        playTrack(next.uid);
      } else {
        state.currentUid = '';
        state.progress = 0;
        state.playing = false;
        audio.removeAttribute('src');
        try { audio.load(); } catch (e) {}
        lyricIndex = -1;
        state.lyricLines = [];
        renderLyrics();
        renderTrack();
        renderPlayState();
      }
    }
    renderQueue();
    renderProgress();
    persistNow();
    toast('已从队列移除');

    // 后端按 id + list 定位（同一首歌在两个歌单里各自独立删除）
    var qs = '?id=' + encodeURIComponent(target ? target.id : '') +
             '&list=' + encodeURIComponent(target ? target.list : '');
    function rollback() {
      toast('移除失败，已恢复');
      state.tracks = prevTracks;
      state.currentUid = prevUid;
      state.progress = prevProgress;
      renderQueue();
      renderTrack();
      renderProgress();
    }
    apiDeleteJson(ENDPOINT.track + qs).then(function (res) {
      if (!res.ok) rollback();
    }).catch(rollback);
  });

  /* ============================================================
     队列行「⋯」菜单：移动到… / 复制歌名
     ------------------------------------------------------------
     移动语义：同一首歌在两个歌单是**两条独立记录**（uid = list|id），所以「移动」
     = 从原歌单摘 + 往目标歌单树（目标已有同 id 则去重），移动 ≠ 复制。
     正在播的那首被移走时**转播放指针**（目标里的副本），不断播；移动场景必定留副本，
     所以不会出现 detached（那条只留给 removeFav/deleteList 的「全库无副本」情形）。
     ============================================================ */

  /* 「移动到…」入口是否显示：只有真歌单才能当移动的源/目标。
   * fav + imp: 可展示；local（严格=固定文件夹）与 recent（历史流，想收藏直接点心）不出入口。 */
  function moveTargetAllowed(t) {
    var id = t && t.list;
    return !!id && id !== 'local' && id !== 'recent';
  }

  /* 可移动到的目标：fav + 所有 imp: 列表，排除 local / recent，排除当前所在列表。 */
  function moveTargetsFor(srcList) {
    var out = [];
    for (var i = 0; i < state.lists.length; i++) {
      var l = state.lists[i];
      if (!l || !l.id) continue;
      if (l.id === 'local' || l.id === 'recent') continue;   // 本地/最近播放不能当目标
      if (l.id === srcList) continue;                        // 移到自己 = 无操作
      out.push(l);
    }
    return out;
  }

  /* 从原歌单移到目标歌单。返回 true 表示真移了。 */
  function moveTrackTo(uid, dstList) {
    var t = trackByUid(uid);
    if (!t || !dstList || dstList === t.list) return false;
    if (!findList(dstList)) return false;
    var srcUid = uid;
    var wasCurrent = uid === state.currentUid;
    /* 目标已有同 id 副本 → 不新建；否则用回写形状落一份（raw 里的歌词设置随之带走）。 */
    var dstCopy = null;
    for (var i = 0; i < state.tracks.length; i++) {
      if (state.tracks[i].list === dstList && state.tracks[i].id === t.id) { dstCopy = state.tracks[i]; break; }
    }
    if (!dstCopy) {
      var stored = toStoredTrack(t);
      stored.list = dstList;
      dstCopy = normalizeTrack(stored);
      prependTracks([dstCopy]);
    }
    /* 摘掉原记录（移动 ≠ 复制：原歌单不留副本）。 */
    state.tracks = state.tracks.filter(function (x) { return x.uid !== srcUid; });
    /* 正在播的那首被移走 → 把指针转到目标副本（音频源同一个 url，不断播）。 */
    if (wasCurrent) {
      state.currentUid = dstCopy.uid;
      var trailN = shuffleTrail.length;
      if (trailN && shuffleTrail[trailN - 1] === srcUid) shuffleTrail[trailN - 1] = dstCopy.uid;   // 栈顶永远是当前曲目
    }
    savePlaylist();
    renderQueue();
    renderTrack();
    renderProgress();
    persistNow();
    var l = findList(dstList);
    toast('已移到《' + ((l && l.name) || defaultListName(dstList)) + '》');
    return true;
  }

  /* 移动浮层：列出目标，空则给明确提示。 */
  var moveTargetList = null;   // 打开浮层时快照的目标列表（点击处理器用）
  function openMovePop() {
    if (!movePop) return;
    var t = trackByUid(moreTargetUid);
    if (!t) return;
    moveTargetList = moveTargetsFor(t.list);
    var host = $('moveList');
    var note = $('moveNote');
    if (!moveTargetList.length) {
      if (host) host.innerHTML = '';
      if (note) note.textContent = '没有可移动到的歌单（先新建一个歌单，或直接加入《我的喜欢》）';
    } else {
      if (note) note.textContent = '';
      var html = '';
      for (var i = 0; i < moveTargetList.length; i++) {
        var l = moveTargetList[i];
        var label = listDisplayName(l) || defaultListName(l.id);
        html += '<button class="pop-item" type="button" data-move-to="' + esc(l.id) + '">' +
          icon('i-list', 'icon-sm') + '<span>' + esc(label) + '</span></button>';
      }
      if (host) host.innerHTML = html;
    }
    /* 定位到「移动到…」那一行下方；拿不到锚（浮层由脚本开）就沿用原菜单位置。 */
    var anchor = $('moveBtn') || moreAnchor;
    if (anchor) placePop(movePop, anchor);
    else movePop.hidden = false;
    morePop.hidden = true;
  }

  if ($('moveBtn')) $('moveBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    openMovePop();
  });
  if ($('moveList')) $('moveList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-move-to]');
    if (!b) return;
    e.stopPropagation();
    var dst = b.getAttribute('data-move-to');
    var uid = moreTargetUid;
    closePops();
    if (uid) moveTrackTo(uid, dst);
  });

  /* 手势内同步复制：Chromium 要求剪贴板写入**由用户手势直接触发**。
   * hana.clipboard.writeText 是 iframe → postMessage → 宿主 renderer 的异步往返，
   * 等宿主真执行时用户激活已过期，请求被拒（真机就是「复制失败」）。
   * 所以同步优先：execCommand 必须在**任何 await 之前**跑，否则手势没了、它也失效。
   * 返回 boolean（无头/真机返回不一定可靠 → 失败就退异步兜底）。
   * ⚠️ 临时 textarea 用 position:absolute（沙箱禁 fixed）。 */
  function copyTextSync(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = String(text);
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:absolute;left:-9999px;top:0;opacity:0';   // 别用 position:fixed（沙箱禁）
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  /* 复制歌名（**只歌名**，不带歌手）。
   * ⚠️ 2026-10-11 复制改同步 execCommand 优先：同步成功即 return；失败才退异步兜底。
   * 同步那一步必须钉在手势第一行 —— 用户激活是一次性的，任何前面的 await / DOM 操作
   * 都可能吃掉它（将来在中间插一个 await，同一个 bug 会以更隐蔽的方式回来）。 */
  if ($('copyNameBtn')) $('copyNameBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var t = trackByUid(moreTargetUid);
    if (!t) return;
    var name = String(t.title || '').trim();
    if (!name) { toast('这首歌没有歌名'); return; }
    /* ★ 同步复制最先跑（先于任何 DOM 操作），成功即收工。 */
    if (copyTextSync(name)) { closePops(); toast('已复制歌名'); return; }
    closePops();
    var clip = window.hana && window.hana.clipboard;
    if (!clip || typeof clip.writeText !== 'function') { toast('当前环境不支持复制'); return; }
    Promise.resolve(clip.writeText(name)).then(function () {
      toast('已复制歌名');
    }).catch(function () {
      toast('复制失败');
    });
  });

  if ($('copyArtistBtn')) $('copyArtistBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var t = trackByUid(moreTargetUid);
    if (!t) return;
    var artist = String(t.author || '').trim();
    if (!artist) { toast('这首歌没有歌手'); return; }
    // 同步复制必须最先跑，先于任何关闭/异步；复制的是当前显示歌手，不是参考身份。
    if (copyTextSync(artist)) { closePops(); toast('已复制歌手'); return; }
    closePops();
    var clip = window.hana && window.hana.clipboard;
    if (!clip || typeof clip.writeText !== 'function') { toast('当前环境不支持复制'); return; }
    Promise.resolve(clip.writeText(artist)).then(function () { toast('已复制歌手'); }).catch(function () { toast('复制失败'); });
  });

  if ($('editSongBtn')) $('editSongBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var t = trackByUid(moreTargetUid);
    closePops();
    if (t) openSongEditor(t);
  });

  $('importBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var open = importPop.hidden;
    closePops();
    if (open) {
      setNote('');
      placePop(importPop, $('importBtn'));
      $('importBtn').setAttribute('aria-expanded', 'true');
      var input = $('linkInput');
      if (input) setTimeout(function () { input.focus(); }, 30);
    }
  });

  function afterImport(added, label) {
    renderQueue();
    renderTrack();
    if (added > 0) {
      savePlaylist();
      toast(label + '：新增 ' + added + ' 首');
      setNote('已新增 ' + added + ' 首');
    } else {
      toast(label + '：没有新曲目（可能已存在）');
      setNote('没有新曲目（可能已存在）');
    }
  }

  /* 新建一个导入列表并切过去 */
  function newImportList(namePrefix) {
    return nextImportId(undefined, namePrefix).then(function (id) {
      var l = { id: id, name: namePrefix + ' ' + id.replace(/^imp:/, '') };
      state.lists.push(l);
      saveLists();
      state.activeList = id;
      return id;
    });
  }

  /* 单曲 / 本地文件的归处（拍板 1，**仅本地文件那条路**）：归到**当前激活列表**；
   * 当前页是本地列表时（本地严格等于固定文件夹，塞不进去）退化为新建/复用
   * 一个名为 nameIfLocal 的导入列表（复用同名列表，避免越建越多），并切过去。
   * ⚠️ 链接导入（网易云单曲 / B站视频）**不再走这里** —— 它改用 resolveLinkTarget()
   * 直落「我的喜欢」（见下），否则在 fav/recent/local 页粘链接会偷偷长出一个「单曲」歌单。 */
  function resolveImportTarget(nameIfLocal) {
    if (/^imp:/.test(state.activeList) && findList(state.activeList)) return Promise.resolve(state.activeList);
    for (var i = 0; i < state.lists.length; i++) {
      if (state.lists[i].id !== 'local' && state.lists[i].name === nameIfLocal) {
        state.activeList = state.lists[i].id;
        return Promise.resolve(state.lists[i].id);
      }
    }
    return nextImportId(nameIfLocal).then(function (id) {
      state.lists.push({ id: id, name: nameIfLocal });
      saveLists();
      state.activeList = id;
      return id;
    });
  }

  /* 链接导入的落点（拍板）：**直落「我的喜欢」**，不新建列表、不切激活列表。
   * 与红心 / 搜索结果「加入」同一心智 —— 导入 = 收藏。原来只认 `imp:`，
   * 在 fav/recent/local 页粘链接会跳过它、去 `resolveImportTarget` 新建一个
   * 名为「单曲」的歌单（用户莫名多出一个列表），这里把它封掉。 */
  function resolveLinkTarget() {
    ensureList('fav', '我的喜欢');
    return 'fav';
  }

  /* 链接导入落 fav 后的收尾：落盘 + 重渲染 + toast。
   * added > 0 → 新增；= 0 → 已在「我的喜欢」里（不能说「新增 0 首」）。 */
  function afterImportToFav(added) {
    renderQueue();
    renderTrack();
    if (added > 0) {
      savePlaylist();
      toast('已加入《我的喜欢》');
      setNote('已加入《我的喜欢》');
    } else {
      toast('《我的喜欢》里已有这首');
      setNote('已在《我的喜欢》里');
    }
  }

  /* 链接分流：只做**路由**（该走哪条导入路），不做解析权威。
   * B站的抠号（BV / av / 整段文案 / ?p=N）全在后端 parseBiliInput —— 前端不重复实现，
   * 避免两处口径漂移；这里只判「像不像 B站」以及「有没有数字 id」。
   *
   * 为什么 bili 排在 num 前面：B站链接会夹 `vd_source=<40位hex>` 这类参数，
   * 先判 B站能避免误伤；而裸数字与 BV/av 互不重叠，无歧义。
   * 返回 'bili' | 'num' | 'unknown'。 */
  function detectLinkKind(v) {
    var s = String(v || '').trim();
    if (!s) return 'unknown';
    if (/bilibili\.com|b23\.tv/i.test(s)) return 'bili';
    if (/(?:^|[^0-9A-Za-z])[Bb][Vv][0-9A-Za-z]{10}(?![0-9A-Za-z])/.test(s)) return 'bili';
    if (/(?:^|[^0-9A-Za-z])[Aa][Vv]\d{1,12}(?![0-9A-Za-z])/.test(s)) return 'bili';
    if (/[?&]id=\d+/.test(s) || /^\d+$/.test(s)) return 'num';
    return 'unknown';
  }

  /* B站链接导入（「添加曲目」面板的链接框）：整段原文丢给后端 bili-resolve，
   * 后端回一条与搜索结果同形的曲目，这里只负责落列表。
   * 落点：**直落「我的喜欢」**（与红心/搜索结果加入同一心智），不新建「单曲」歌单、
   * 也不切激活列表。 */
  function importBiliLink(raw) {
    setNote('正在解析…');
    apiGetJson(ENDPOINT.biliResolve + '?url=' + encodeURIComponent(raw)).then(function (res) {
      if (!res.ok || !res.body || !res.body.ok || !res.body.track) {
        setNote('解析失败：' + ((res.body && res.body.error) || res.status));
        return;
      }
      var b = res.body;
      /* ⚠️ 必须显式补 mode/group：normalizeTrack 在无 mode/group 时把曲目当「本地」——
       *  ① 来源标错；② 跨源歌词兜底的 `t.mode !== '在线'` 守卫会把 B站曲目直接跳过。 */
      var item = Object.assign({}, b.track, { mode: '在线', group: '在线音乐' });
      var added = mergeTracks([item], resolveLinkTarget());
      var multi = !!b.multi && Number(b.parts) > 1;
      afterImportToFav(added);
      if (multi) {
        // 多 P 只声明事实，不在这里长出展开树：整条合集导入归搜索页（那边有分P上下文）。
        setNote('该视频共 ' + b.parts + ' 集，已加入第 ' + (item.page || 1) + ' 集');
      } else {
        setNote('已加入：' + (item.title || 'B站视频'));
      }
      var input = $('linkInput');
      if (input) input.value = '';
    }).catch(function () { setNote('解析失败：网络错误'); });
  }

  /* 在线链接导入：单曲 / 歌单 / B站视频
   *  · 歌单 → 新建一个导入列表（按导入顺序编号，名「歌单 N」，可重命名），并切过去
   *  · 单曲 → **直落「我的喜欢」**（与红心/搜索加入同一心智），不新建「单曲」歌单、不切列表
   *  · B站 → 先分流给 bili-resolve（它认链接/裸 BV 号/av 号/整段分享文案） */
  function importLink(raw) {
    var v = String(raw || '').trim();
    if (!v) { setNote('请先粘贴链接'); return; }
    var kind = detectLinkKind(v);
    if (kind === 'bili') { importBiliLink(v); return; }
    if (kind === 'unknown') {
      setNote('认不出这个链接：支持网易云歌曲 / 歌单，或 B站视频链接 / BV 号');
      return;
    }
    var isPlaylist = /playlist|toplist|album|discover\/toplist/i.test(v) || /\/album\?/.test(v);
    var idm = /[?&]id=(\d+)/.exec(v);
    var id = idm ? idm[1] : (/^\d+$/.test(v) ? v : '');
    if (!id) { setNote('无法从链接里识别歌曲 / 歌单 id'); return; }
    setNote('正在解析…');
    var url = isPlaylist
      ? ENDPOINT.musicPlaylist + '?id=' + encodeURIComponent(id) + '&server=netease'
      : ENDPOINT.song + '?id=' + encodeURIComponent(id) + '&server=netease';
    apiGetJson(url).then(function (res) {
      if (!res.ok || !res.body || !res.body.ok) {
        setNote('解析失败：' + ((res.body && res.body.error) || res.status));
        return;
      }
      var list = isPlaylist ? (res.body.tracks || []) : (res.body.track ? [res.body.track] : []);
      return Promise.resolve(isPlaylist ? newImportList('歌单') : resolveLinkTarget()).then(function (targetId) {
        /* 歌单真名（netease 官方接口给的 meta.name）：写进列表元数据，切换条显示压缩名。
         * 后端取不到时 meta 缺失，列表保持自动名「歌单 N」（切换条退回编号）。 */
        if (isPlaylist) {
          var meta = res.body.meta;
          var metaName = meta && String(meta.name || '').trim();
          if (metaName) {
            var nl = findList(targetId);
            if (nl) {
              nl.name = metaName;
              if (meta.creator) nl.creator = String(meta.creator).trim();
              saveLists();
            }
          }
        }
        var added = mergeTracks(list, targetId);
        if (isPlaylist) afterImport(added, '在线歌单');
        else afterImportToFav(added);
        var input = $('linkInput');
        if (input) input.value = '';
      });
    }).catch(function () { setNote('解析失败：网络错误'); });
  }

  /* 本地文件 / 文件夹：需要宿主文件选择器（hana.resources.pick）。
   * 纯浏览器里拿不到磁盘绝对路径 —— 明确提示，不假装能用。 */
  function hostPick(input) {
    if (!window.hana || !window.hana.resources || typeof window.hana.resources.pick !== 'function') {
      return Promise.reject(new Error('宿主不支持文件选择'));
    }
    return window.hana.resources.pick(input);
  }

  /* 扫描本地固定文件夹，**替换** local 列表内容（拍板：本地 = 严格等于该文件夹）。
   * 扫描失败时不动已存内容（不误删）。 */
  function syncLocalFolder(announce) {
    if (!state.localDir) return Promise.resolve(0);
    ensureList('local', '本地');
    return apiGetJson(ENDPOINT.scanFolder + '?path=' + encodeURIComponent(state.localDir)).then(function (r) {
      if (!r.ok || !r.body || !r.body.ok) {
        if (announce) toast('扫描失败：' + ((r.body && r.body.error) || r.status));
        return 0;
      }
      // 仍严格等于扫描结果；保留已有文件的顺序，只把新发现的文件置顶。
      var files = r.body.files || [];
      var scanned = Object.create(null);
      files.forEach(function (file) {
        var t = normalizeTrack(file);
        t.list = 'local';
        scanned[uidOf(t)] = true;
      });
      state.tracks = state.tracks.filter(function (x) { return x.list !== 'local' || scanned[x.uid]; });
      mergeTracks(files, 'local');
      var count = state.tracks.filter(function (x) { return x.list === 'local'; }).length;
      // 正在播的那首若被本次替换移除，保留当前播放指针不强行切歌
      savePlaylist();
      renderQueue();
      if (announce) toast(count > 0 ? '本地文件夹：' + count + ' 首' : '文件夹里没有音频文件');
      return count;
    }).catch(function () { if (announce) toast('扫描失败：网络错误'); return 0; });
  }

  /* 选本地固定文件夹（入口：本地页引导按钮 / 导入面板「本地文件夹」） */
  function pickLocalFolder() {
    if (importBusy) return;
    importBusy = true;
    setNote('请选择文件夹…');
    hostPick({ mode: 'directory' }).then(function (res) {
      var ref = res && res.resources && res.resources[0];
      var dir = ref && ref.path;
      if (!dir) { setNote('未选择文件夹'); importBusy = false; return; }
      state.localDir = String(dir);
      storeSet(LOCALDIR_KEY, state.localDir);
      if (!findList('local')) ensureList('local', '本地');
      state.activeList = 'local';
      setNote('正在扫描…');
      return syncLocalFolder(true);
    }).catch(function (e) {
      setNote(e && e.message ? e.message : '文件夹选择不可用');
    }).then(function () { importBusy = false; });
  }

  function importLocalFiles() {
    if (importBusy) return;
    importBusy = true;
    setNote('请选择文件…');
    hostPick({ mode: 'file', multiple: true }).then(function (res) {
      var refs = (res && res.resources) || [];
      var paths = refs.map(function (r) { return r && r.path; }).filter(Boolean);
      if (!paths.length) { setNote('未选择文件'); importBusy = false; return; }
      setNote('导入 ' + paths.length + ' 个文件…');
      return Promise.all(paths.map(function (p) {
        return apiGetJson(ENDPOINT.importFile + '?path=' + encodeURIComponent(p))
          .then(function (r) { return (r.ok && r.body && r.body.ok) ? r.body : null; })
          .catch(function () { return null; });
      })).then(function (items) {
        // 本地文件不再往「本地列表」（那严格等于固定文件夹），归到当前导入列表；
        // 当前页是本地时新建/复用名为「本地文件」的导入列表。
        return resolveImportTarget('本地文件').then(function (target) {
          afterImport(mergeTracks(items.filter(Boolean), target), '本地文件');
        });
      });
    }).catch(function (e) {
      setNote(e && e.message ? e.message : '文件选择不可用');
    }).then(function () { importBusy = false; });
  }

  /* ---------- 歌手补齐（拍板 3，一次性全量）----------
   * 旧数据（有 searchKey、无 author）逐首走 music/search 取首条 author 写回。
   * 串行/≤3 并发 + 节流；单项失败不中断；幂等（已有 author 跳过）；带进度。
   * 只在用户点「补全歌手」时跑，**不**开机自动跑。 */
  var backfilling = false;
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function backfillTargets() {
    var out = [];
    for (var i = 0; i < state.tracks.length; i++) {
      var t = state.tracks[i];
      if (String(t.author || '').trim()) continue;                    // 幂等：已有歌手跳过
      if (String((t.raw && t.raw.searchKey) || '').trim()) out.push(t);
    }
    return out;
  }
  function backfillArtists() {
    if (backfilling) return Promise.resolve();
    var targets = backfillTargets();
    if (!targets.length) { toast('歌手已齐，无需补全'); setNote('歌手已补全'); return Promise.resolve(); }
    backfilling = true;
    var btn = $('backfillBtn');
    if (btn) btn.disabled = true;
    var cursor = 0, done = 0, ok = 0;
    setNote('补全歌手 0/' + targets.length + '…');
    toast('开始补全 ' + targets.length + ' 首的歌手');

    function worker() {
      if (cursor >= targets.length) return Promise.resolve();
      var t = targets[cursor++];
      var key = String((t.raw && t.raw.searchKey) || '').trim();
      var server = String((t.raw && t.raw.searchServer) || 'netease');
      return apiGetJson(ENDPOINT.search + '?keyword=' + encodeURIComponent(key) + '&server=' + encodeURIComponent(server))
        .then(function (res) {
          if (res.ok && res.body && res.body.ok && Array.isArray(res.body.results)) {
            for (var j = 0; j < res.body.results.length; j++) {
              var a = res.body.results[j] && String(res.body.results[j].author || '').trim();
              if (a) { t.author = a; t.artist = a; if (t.raw) t.raw.author = a; ok++; break; }
            }
          }
        })
        .catch(function () { /* 单项失败不中断整体 */ })
        .then(function () {
          done++;
          setNote('补全歌手 ' + done + '/' + targets.length + '…');
          if (done % 25 === 0) savePlaylist();   // 中途落盘，防打断丢进度
          return sleep(80).then(worker);         // 节流
        });
    }
    var runners = [];
    for (var k = 0; k < 3; k++) runners.push(worker());   // ≤3 并发
    return Promise.all(runners).then(function () {
      backfilling = false;
      if (btn) btn.disabled = false;
      savePlaylist();
      renderQueue();
      renderTrack();
      setNote('歌手补全完成：' + ok + '/' + targets.length);
      toast('歌手补全完成：' + ok + '/' + targets.length);
    });
  }

  /* ---------- 封面补全：先解析身份，再查候选；批量只碰 B站，单曲任意平台 ---------- */
  // 比较键只忽略空白：数字、横杠、斜线和真正的括号都参与歌名身份。
  function coverKey(s) {
    return String(s || '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  }
  // 仅用于歌名的末句号兼容；不得用于歌手、版本或其它标点。
  function coverTitleKey(s) {
    return coverKey(s).replace(/\.$/, '');
  }
  // 歌名比较的有限派生键：只把带空白的独立 & 当作 and；Candy / R&B 不改。
  function coverTitleLooseKey(s) {
    return String(s || '').normalize('NFKC').toLowerCase()
      .replace(/\s+&\s+/g, ' and ').replace(/\s+/g, '').replace(/\.$/, '');
  }
  // 只分离明确的影视来源副标题；版本括号、未知括号和真正歌名括号保留。
  function coverTitleInfo(raw) {
    var v = coverSong(raw), song = v.song, source = '';
    song = song.replace(/[（(]\s*from\s+([^()（）]+?)\s*[)）]/ig, function (all, inner) {
      if (!/\b(?:soundtrack|motion\s+picture|film|ost)\b|原声|电影/i.test(inner)) return all;
      source = coverTitleKey(inner);
      return '';
    }).replace(/\s+/g, ' ').trim();
    return { raw: v.song, song: song, key: coverTitleKey(song), loose: coverTitleLooseKey(song), source: source };
  }
  // 0=官方标题精确，1=官方 alias，2=and/& 或已识别来源副标题派生；-1=不匹配。
  function coverTitleMatchRank(qSong, s) {
    var q = coverTitleInfo(qSong), c = coverTitleInfo(s.title);
    if (q.source && c.source && q.source !== c.source) return -1;
    if (coverKey(c.raw) === coverKey(q.raw)) return 0;
    var aliases = Array.isArray(s.aliases) ? s.aliases : [];
    for (var i = 0; i < aliases.length; i++) {
      var a = coverTitleInfo(aliases[i]);
      if (q.source && a.source && q.source !== a.source) continue;
      if (coverKey(a.raw) === coverKey(q.raw)) return 1;
    }
    return q.loose === c.loose ? 2 : -1;
  }
  // 弱标题匹配下，真实主歌名或合作艺人身份不同就是歧义，不能靠同专辑族吞掉。
  function coverTitleIdentity(s) {
    var info = coverTitleInfo(s.title);
    var ids = (s.artists || []).map(function (a) { return Number(a.id); }).sort().join(',');
    return info.loose + '|' + ids;
  }
  function coverTitleAmbiguous(hits, rank) {
    if (!hits.length || rank <= 0) return false;
    var seen = Object.create(null);
    hits.forEach(function (s) { seen[coverTitleIdentity(s)] = true; });
    return Object.keys(seen).length > 1;
  }
  function coverArtists(s) {
    return String(s || '').split(/\s*(?:、|,|，|&|\s+\/\s+|\s+[x×]\s+|\s+feat\.?\s+)\s*/i).map(function (n) { return n.trim(); }).filter(Boolean);
  }
  // 官方时长统一成秒；搜索/专辑字段兼容旧缓存。0 = 未知，不是 0 秒。
  function coverDuration(s) {
    var n = Number(s && s.duration);
    if (!(n > 0) && s && s.dt) n = Number(s.dt) / 1000;
    return isFinite(n) && n > 0 ? n : 0;
  }
  function coverDurationTolerance(d) {
    d = Number(d) || 0;
    return d > 0 ? Math.min(30, Math.max(15, d * 0.05)) : 0;
  }
  function coverDurationDelta(trackDur, candDur) {
    var a = Number(trackDur) || 0, b = coverDuration({ duration: candDur });
    return a > 0 && b > 0 ? Math.abs(a - b) : null;
  }
  function coverDurationAllows(trackDur, candDur) {
    var delta = coverDurationDelta(trackDur, candDur), base = coverDuration({ duration: candDur });
    return delta == null || !(base > 0) ? null : delta <= coverDurationTolerance(base);
  }
  // 只清明确的质量/画质/广告词；版本词（Live/现场/翻唱…）必须留给 coverVersion。
  var COVER_DECOR = /无损|音质|画质|高清|超清|高音质|完整版|官方|蓝光|杜比|母带|\b(?:official|hi-?res|hq|sq|4k|8k|1080p?|720p|flac|wav|mp3|ape|mv|pv|video|audio|24bit|16bit|96khz|48khz)\b/gi;
  function coverCleanDecor(s) {
    return String(s || '').replace(COVER_DECOR, ' ').replace(/\s+/g, ' ').trim();
  }
  function coverCleanTags(s) {
    // 方括号/鱼尾号里的装饰与版本分开处理：不能把【Live高清】整段删掉。
    return String(s || '').replace(/[【\[]([^】\]]*)[】\]]/g, function (all, inner) {
      inner = String(inner || '').trim();
      if (!inner) return ' ';
      // 广告/收录专辑标签整段丢弃；专辑名不是歌曲锚点。
      if (/专辑\s*[《「]/.test(inner) || /^收录/.test(inner)) return ' ';
      if (/^\d{4}$/.test(inner)) return ' '; // [2012] 是发行线索，不是歌名
      var clean = coverCleanDecor(inner);
      if (!clean) return ' ';
      if (coverVersion(clean)) return ' (' + clean + ') ';
      // 未知标签不是可证实的装饰，原样保留，避免误删真实标题。
      return ' ' + all + ' ';
    });
  }
  function coverVersion(s) {
    s = String(s || '').replace(/[’‘`´]/g, "'");
    var out = [];
    [['live', /\blive\b|现场|演唱会/i], ['remix', /\bremix\b|混音/i],
      ['instrumental', /伴奏|off.?vocal|instrumental|karaoke/i], ['piano', /钢琴版|piano\s*(?:ver|version)/i],
      ['cover', /翻唱|\bcover\b/i], ['rerecord', /taylor'?s version|重录|再录|重制版/i], ['remaster', /重制|再录|remaster|re.?record/i]].forEach(function (v) { if (v[1].test(s)) out.push(v[0]); });
    return out.sort().join(',');
  }
  function coverHasKana(s) { return /[\u3040-\u30ff]/.test(String(s || '')); }
  function coverSong(s) {
    var parts = [], base = String(s || '').trim();
    base = base.replace(/[（(]([^()（）]*)[)）]/g, function (all, inner) {
      var clean = coverCleanDecor(inner);
      if (coverVersion(clean)) { if (clean) parts.push(clean); return ''; }
      if (!clean) return ''; // 纯音质/画质括号不是歌名
      // 日文歌名后的纯中文译名不是身份；真正的括号歌名仍然保留。
      if (coverHasKana(base) && /^[\u3400-\u9fff\s·・、，,.\-—–]+$/.test(clean)) return '';
      return all;
    }).trim();
    // 只拆有明确边界的版本后缀，不能把名为 Live 的歌曲拆成空串。
    var suffix = /^(.*?)\s+((?:.*\s+)?remix|现场版?|演唱会|混音|伴奏|钢琴版|翻唱|instrumental|重制|再录)$/i.exec(base);
    if (suffix && suffix[1]) { base = suffix[1].trim(); parts.push(suffix[2]); }
    return { song: base, version: coverVersion(parts.join(' ')), detail: parts.join(' ') };
  }
  function cleanCoverQuery(title) {
    var s = String(title || '').normalize('NFKC').trim();
    // 标签先拆「装饰/版本」；只去确定的外包装，保留未知括号、数字与标点。
    s = coverCleanTags(s).trim()
      .replace(/^(?:\d{1,3}[.、]|#\d{1,3}\s)\s*(?=[^\d\s])/, '')
      .replace(/^纯音乐\s+(?=\d{4}\s)/, '')
      .replace(/^\d{4}\s+\d{1,2}\s+\d{1,2}\s+/, '')
      .replace(/\s+(?:MV|PV)\s*$/i, '')
      .trim();
    var forms = [], seen = Object.create(null);
    function add(song, artists) {
      var q = coverSong(song), key = JSON.stringify([coverKey(q.song), artists]);
      if (!q.song || seen[key]) return;
      seen[key] = true; q.artists = artists; forms.push(q);
    }
    // 广告括号中的专辑名不是歌曲锚点；单首书名号可附带独立版本信息。
    var books = [], bookRe = /《([^》]+)》/g, b;
    while ((b = bookRe.exec(s))) if (!/专辑\s*$/.test(s.slice(Math.max(0, b.index - 4), b.index))) books.push(b);
    if (books.length === 1) {
      b = books[0];
      var before = s.slice(0, b.index).replace(/[-–—:\s]+$/, '').trim();
      var after = s.slice(b.index + b[0].length).trim();
      add(b[1] + (/^[（(]/.test(after) ? ' ' + after : ''), before && !/[【】\[\]]|合集|精选|专辑/.test(before) ? coverArtists(before) : []);
    }
    var re = /\s+[-–—]\s+/g, split, splits = 0;
    while ((split = re.exec(s)) && splits < 2) {
      var left = s.slice(0, split.index).trim(), right = s.slice(split.index + split[0].length).trim();
      if (!left || !right) continue;
      add(right, coverArtists(left)); add(left, coverArtists(right)); splits++;
    }
    add(s, []);
    var first = forms[0] || { song: '', artists: [], version: '' };
    return { song: first.song, artists: first.artists, version: first.version, forms: forms, text: s,
      ok: !!s && !/串烧|联唱|medley|mashup|\s\+\s/i.test(s) && books.length < 2 };
  }
  function coverGuess(title) {
    var q = cleanCoverQuery(title), explicit = q.forms.filter(function (f) { return f.artists.length; });
    if (explicit.length === 1) return { song: explicit[0].song, artist: explicit[0].artists.join('、') };
    // 两种拆分方向都成立时不猜谁是歌手，交给当前面板确认。
    if (!explicit.length) return { song: q.song || String(title || '').trim(), artist: '' };
    return { song: q.text || q.song, artist: '' };
  }
  function coverArtistMatches(name, artist) {
    return [artist.name].concat(artist.aliases || []).some(function (n) { return coverKey(n) === coverKey(name); });
  }
  function coverCandidateMatches(q, artists, s, allowExtra) {
    if (coverTitleMatchRank(q.song, s) < 0) return false;
    var ids = (s.artists || []).map(function (a) { return Number(a.id); });
    if (allowExtra) {
      // 缺省歌手是归属线索，不是“只能独唱”；官方合作曲目可多出已验证歌手。
      if (!artists.every(function (a) { return ids.indexOf(Number(a.id)) >= 0; })) return false;
    } else if (ids.slice().sort().join(',') !== artists.map(function (a) { return Number(a.id); }).sort().join(',')) return false;
    var v = coverSong(s.title), version = coverVersion(v.detail + ' ' + s.album + ' ' + s.subType);
    if (q.version !== version) return false;
    // 明确的年份/混音人等细节必须在官方版本描述中出现，通用 Live 也仍受下方歧义检查。
    var detail = coverKey(q.detail).replace(/live|现场|演唱会|remix|混音|instrumental|伴奏|offvocal|karaoke|pianoversion|pianover|钢琴版|cover|翻唱|remaster|重制|再录/g, '');
    return !detail || coverKey(v.detail + ' ' + s.album + ' ' + s.subType).indexOf(detail) >= 0;
  }
  // 发行层次：官方 albumType 优先；只有类型缺失时才用名称边界推断。
  function coverEdition(s) {
    return /deluxe|expanded|special|bonus|anniversary|remaster|reissue|collector|limited|legacy|豪华|特别|典藏|纪念|加值|扩展|再版|重制版|完整版/i.test(String(s || ''));
  }
  function coverAlbumBase(name) {
    var s = String(name || '').replace(/[（(]([^()（）]*)[)）]/g, function (all, inner) {
      return coverEdition(inner) ? '' : all;
    });
    s = s.replace(/\s*[-–—:]\s*(?:deluxe|expanded|special|bonus|anniversary|remaster(?:ed)?|reissue|collector'?s?|limited|legacy)(?:\s+edition)?\s*$/i, '');
    return s.replace(/\s+/g, ' ').trim();
  }
  // 只认官方类型与带边界的名称；The Best Damn Thing 不能因为含 best 被当精选。
  function coverAlbumClass(s) {
    var type = String(s.albumType || '').trim();
    var album = String(s.album || ''), sub = String(s.subType || '');
    if (/现场|演唱会|\blive\b/i.test(album + ' ' + sub) || /现场|\blive\b/i.test(type)) return 'live';
    if (/精选|合辑|collection|compilation|anthology|greatest\s+hits/i.test(type)) return 'compilation';
    // 两张专辑拼在一起的合装（如 Let Go/Under My Skin）不是规范录音室专辑。
    if (Number(s.albumSize) >= 20 && /\/|\s\+\s/.test(album)) return 'compilation';
    // 只有确认歌手专辑表完整时，未见才是“不归属”证据；more=true 不能否定老专辑。
    if (s.albumListKnown && s.albumListComplete && !s.albumListed) return 'other';
    if (/^专辑$|^album$/i.test(type)) return 'studio';
    if (/^single$/i.test(type)) return 'single';
    if (/^ep$/i.test(type)) return 'ep';
    if (/(?:^|[\s(（])(?:精选|精选集|合辑|greatest\s+hits|best\s+of|the\s+best\s+of|collection|compilation|anthology)(?:$|[\s)）])/i.test(album)) return 'compilation';
    var size = Number(s.albumSize) || 0;
    if (size > 0 && size <= 3 && coverKey(album) === coverKey(coverSong(s.title).song)) return 'single';
    if (size > 0) return 'studio';
    // 无类型/无track数时，带名字的普通专辑按录音室专辑处理；真正的合辑名已在上面拦截。
    return album ? 'studio' : 'other';
  }
  function coverAlbumRank(s) {
    var c = coverAlbumClass(s);
    if (c === 'studio') return 0;
    if (c === 'live') return 1;
    if (c === 'ep') return 2;
    if (c === 'single') return 3;
    if (c === 'compilation') return 4;
    return 5;
  }
  function coverAlbumSort(s, artists) {
    var self = (artists || []).some(function (a) { return coverKey(coverAlbumBase(s.album)) === coverKey(a.name); }) ? 0 : 1;
    return [coverAlbumRank(s), self, Number(s.albumSize) > 40 ? 1 : 0,
      coverEdition(s.album) ? 1 : 0, Number(s.published) || Number.MAX_SAFE_INTEGER,
      Number(s.albumId) || 0];
  }
  function coverAlbumCompare(a, b, artists) {
    var x = coverAlbumSort(a, artists), y = coverAlbumSort(b, artists);
    for (var i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
  }
  // 除 albumId 外全部同级：没有证据在两张正式发行之间选，保留原图而不是硬挑。
  function coverAlbumTie(a, b, artists) {
    var x = coverAlbumSort(a, artists), y = coverAlbumSort(b, artists);
    for (var i = 0; i < 5; i++) if (x[i] !== y[i]) return false;
    return true;
  }
  function coverReleaseFamily(s) {
    var base = coverKey(coverAlbumBase(s.album));
    if (!base) base = 'album:' + (s.albumId || '');
    var ids = (s.artists || []).map(function (a) { return Number(a.id); }).sort().join(',');
    return coverAlbumClass(s) + '|' + ids + '|' + base;
  }
  function coverBestTitleHits(hits) {
    if (!hits.length) return hits;
    var best = Math.min.apply(null, hits.map(function (s) { return s.titleRank == null ? 0 : s.titleRank; }));
    var bestHits = hits.filter(function (s) { return (s.titleRank == null ? 0 : s.titleRank) === best; });
    return coverTitleAmbiguous(bestHits, best) ? [] : bestHits;
  }
  // 同一规范发行的不同目录条目（标准/豪华/重复上架）归为一族；不同 songId 不再一票否决。
  function chooseCoverHit(hits) {
    if (!hits.length) return null;
    var best = Object.create(null), keys = [];
    hits.forEach(function (s) {
      var k = coverReleaseFamily(s), old = best[k];
      if (!old) { best[k] = s; keys.push(k); }
      else if (coverAlbumCompare(s, old, s.artists || []) < 0) best[k] = s;
    });
    keys.sort(function (a, b) { return coverAlbumCompare(best[a], best[b], best[a].artists || []); });
    if (!keys.length) return null;
    var top = best[keys[0]];
    for (var i = 1; i < keys.length; i++) if (coverAlbumTie(best[keys[i]], top, top.artists || [])) return null;
    return top;
  }
  function coverAlbumMeta(s, albumMap, albumListKnown, albumListComplete) {
    var a = albumMap[String(s.albumId)] || {}, out = {};
    for (var k in s) out[k] = s[k];
    out.albumId = s.albumId || a.id;
    out.album = a.name || s.album || '';
    out.albumType = a.type || s.albumType || '';
    out.subType = a.subType || s.subType || '';
    out.published = Number(a.published || s.albumPublished || s.published) || 0;
    out.albumSize = Number(a.size || s.albumSize) || 0;
    out.pic = a.pic || s.pic || '';
    out.albumListKnown = !!albumListKnown;
    out.albumListComplete = !!albumListComplete;
    out.albumListed = !!(a && a.id);
    return out;
  }
  function pickCoverMatch(title, artist, dictionary) {
    var q = cleanCoverQuery(title), artists = Array.isArray(artist) ? artist : artist ? [artist] : [];
    if (!q.ok || !artists.length) return null;
    var explicit = q.forms.filter(function (f) { return f.artists.length === artists.length && f.artists.every(function (n) { return artists.some(function (a) { return coverArtistMatches(n, a); }); }); });
    var forms = explicit.length ? explicit : q.forms.filter(function (f) { return !f.artists.length; });
    var allowExtra = !explicit.length;
    var candidates = dictionary.filter(function (s) { return !!s.pic && forms.some(function (f) { return coverCandidateMatches(f, artists, s, allowExtra); }); });
    // 精确标题优先，其次官方 alias，最后才是有限派生等价。
    var ranked = candidates.map(function (s) {
      return { s: s, rank: Math.min.apply(null, forms.map(function (f) { return coverTitleMatchRank(f.song, s); }).filter(function (r) { return r >= 0; })) };
    });
    var bestRank = Math.min.apply(null, ranked.map(function (x) { return x.rank; }));
    var exact = ranked.filter(function (x) { return x.rank === bestRank; }).map(function (x) { return x.s; });
    if (coverTitleAmbiguous(exact, bestRank)) return null;
    return chooseCoverHit(exact);
  }
  function coverTargets(listId, includeMatched) {
    var seen = Object.create(null);
    return state.tracks.filter(function (t) {
      if (t.list !== listId || t.detached || t.id.indexOf('bilibili:') !== 0 || seen[t.id]) return false;
      seen[t.id] = true;
      if (!includeMatched && t.raw.coverMatch) return false;
      // 已有自选/非B站封面不覆盖。
      return includeMatched || !t.pic || /^https?:\/\/[^/]*hdslb\.com\//i.test(t.pic);
    });
  }
  var coverPanel = $('coverPop'), coverListId = '', coverJob = null, coverPanelSeq = 0;
  var coverPickPanel = $('coverPickPop'), coverPickSeq = 0, coverPickBusy = false, coverPickSaving = false, coverPickTarget = null,
    coverPickIdentity = null, coverPickChoices = [], coverPickSelected = null, coverPickDefault = null, coverPickCurrentId = '',
    coverPickController = null;
  var coverMode = 'batch', coverSingleUid = '', singleCoverBusy = false;
  function coverStatus(s) { $('coverNote').textContent = s; }
  function coverPanelBusy(busy) {
    $('coverSong').disabled = busy;
    $('coverArtist').disabled = busy;
    $('coverStartBtn').disabled = busy;
    $('coverRestoreBtn').disabled = busy;
    if ($('catalogRestoreBtn')) $('catalogRestoreBtn').disabled = busy;
    $('coverCloseBtn').disabled = false;
    $('coverCloseBtn').textContent = busy ? '停止' : '关闭';
  }
  async function coverData(query, signal) {
    var res = await apiJson(ENDPOINT.coverCatalog + '?' + new URLSearchParams(query), { cache: 'no-store', signal: signal });
    if (!res.ok || !res.body || !res.body.ok) {
      var error = new Error((res.body && (res.body.upstreamMessage || res.body.error)) || '封面接口请求失败');
      error.status = res.status; error.stage = query.kind;
      if (res.body && res.body.requiresVerification) {
        error.requiresVerification = true; error.nonRetryable = true;
        error.code = res.body.code || res.status; error.upstreamMessage = res.body.upstreamMessage || res.body.error || error.message;
      }
      throw error;
    }
    return res.body;
  }
  function coverLookup(signal) {
    var memo = Object.create(null);
    return function (query) {
      var key = JSON.stringify(query);
      if (!memo[key]) memo[key] = coverData(query, signal).catch(function (e) { delete memo[key]; throw e; });
      return memo[key];
    };
  }
  async function coverResolve(title, defaultName, lookup) {
    var q = cleanCoverQuery(title), options = [], error = null, COVER_ALBUM_READ_MAX = 4;
    function note(e, stage) {
      if (!e || e.name === 'AbortError') return;
      if (stage && !e.stage) e.stage = stage;
      if (!error || !error.status) error = e;
    }
    if (!q.ok) return { match: null, reason: 'unsupported', suggestion: coverGuess(title) };
    async function identity(names) {
      if (!names.length || names.length > 4) return null;
      var artists = [];
      for (var n = 0; n < names.length; n++) {
        var data;
        try { data = await lookup({ kind: 'artist', name: names[n] }); }
        catch (e) { if (e.name === 'AbortError' || e.cooldown || e.requiresVerification) throw e; if (e.status !== 404 && e.status !== 409) note(e, 'artist'); return null; }
        if (!data.artist || !coverArtistMatches(names[n], data.artist)) return null;
        if (artists.some(function (a) { return Number(a.id) === Number(data.artist.id); })) return null;
        artists.push(data.artist);
      }
      return artists;
    }
    // 先确认缺省歌手，再用它判断标题两侧哪一侧是歌手；不能只因第一侧确实是歌手就停止。
    var defaultArtists = null;
    if (defaultName) defaultArtists = await identity(coverArtists(defaultName));
    function usesDefault(f) {
      return !!(defaultArtists && f.artists.length === defaultArtists.length &&
        f.artists.every(function (n) { return defaultArtists.some(function (a) { return coverArtistMatches(n, a); }); }));
    }
    var explicitForms = q.forms.filter(function (f) { return f.artists.length; }).sort(function (a, b) {
      return (usesDefault(b) ? 1 : 0) - (usesDefault(a) ? 1 : 0);
    });
    for (var i = 0; i < explicitForms.length && options.length < 2; i++) {
      var explicit = await identity(explicitForms[i].artists);
      if (!explicit) continue;
      options.push({ form: explicitForms[i], artists: explicit });
      // 缺省歌手这一侧确认后立即停止；另一方向只有在有证据时才继续尝试。
      if (usesDefault(explicitForms[i])) break;
    }
    if (!options.length && defaultArtists) {
      q.forms.forEach(function (f) { if (!f.artists.length) options.push({ form: f, artists: defaultArtists }); });
    }
    var suggestion = options.length
      ? { song: options[0].form.song, artist: options[0].artists.map(function (a) { return a.name; }).join('、') }
      : coverGuess(title);
    if (!options.length) return { match: null, reason: error ? 'error' : 'clue', error: error, suggestion: suggestion };
    var hits = [], bindings = Object.create(null), unread = [], reads = 0, optionBest = [];
    for (var j = 0; j < options.length; j++) {
      var option = options[j], artists = option.artists, f = option.form, result, optionHitsBefore = hits.length;
      try { result = await lookup({ kind: 'search', title: f.song, artist: artists.map(function (a) { return a.name; }).join(' ') }); }
      catch (e) { if (e.name === 'AbortError' || e.cooldown || e.requiresVerification) throw e; note(e, 'search'); continue; }
      var ids = artists.map(function (a) { return Number(a.id); }).sort().join(',');
      var allowExtra = !f.artists.length;
      var rawCandidates = (result.tracks || []).filter(function (s) {
        if (!coverCandidateMatches(f, artists, s, allowExtra)) return false;
        var got = (s.artists || []).map(function (a) { return Number(a.id); });
        return allowExtra ? artists.every(function (a) { return got.indexOf(Number(a.id)) >= 0; }) : got.slice().sort().join(',') === ids;
      });
      if (!rawCandidates.length) continue;
      // 读专辑前先按标题优先级收紧；弱别名若有不同主歌名/合作身份，直接视为歧义。
      var rawRanked = rawCandidates.map(function (s) { return { s: s, rank: coverTitleMatchRank(f.song, s) }; });
      var rawBest = Math.min.apply(null, rawRanked.map(function (x) { return x.rank; }));
      rawCandidates = rawRanked.filter(function (x) { return x.rank === rawBest; }).map(function (x) { return x.s; });
      if (coverTitleAmbiguous(rawCandidates, rawBest)) continue;
      var albumMap = Object.create(null), albumListKnown = false, albumListComplete = false;
      try {
        // 一张歌手专辑表即可给几十个候选分层，不必逐张读专辑。
        var albumList = await lookup({ kind: 'albums', id: artists[0].id });
        (albumList.albums || []).forEach(function (a) { albumMap[String(a.id)] = a; });
        albumListKnown = true; albumListComplete = !albumList.more;
      } catch (e) { if (e.name === 'AbortError' || e.cooldown || e.requiresVerification) throw e; note(e, 'albums'); }
      var candidates = rawCandidates.map(function (s) { return coverAlbumMeta(s, albumMap, albumListKnown, albumListComplete); })
        .filter(function (s) { return s.albumId && coverCandidateMatches(f, artists, s, allowExtra); });
      if (!candidates.length) continue;
      var byFamily = Object.create(null), families = [];
      candidates.forEach(function (s) {
        var key = coverReleaseFamily(s);
        if (!byFamily[key]) { byFamily[key] = { key: key, candidates: [s], best: s }; families.push(byFamily[key]); }
        else {
          byFamily[key].candidates.push(s);
          if (coverAlbumCompare(s, byFamily[key].best, artists) < 0) byFamily[key].best = s;
        }
      });
      families.sort(function (a, b) { return coverAlbumCompare(a.best, b.best, artists); });
      for (var fi = 0; fi < families.length && reads < COVER_ALBUM_READ_MAX; fi++) {
        var family = families[fi], albumIds = [];
        family.candidates.slice().sort(function (a, b) { return coverAlbumCompare(a, b, artists); }).forEach(function (s) {
          if (s.albumId && albumIds.indexOf(s.albumId) < 0) albumIds.push(s.albumId);
        });
        var read = false;
        for (var ai = 0; ai < albumIds.length && reads < COVER_ALBUM_READ_MAX; ai++) {
          reads++;
          var album;
          try { album = await lookup({ kind: 'album', id: albumIds[ai] }); }
          catch (e) { if (e.name === 'AbortError' || e.cooldown || e.requiresVerification) throw e; note(e, 'album'); continue; }
          var matched = false;
          (album.tracks || []).forEach(function (s) {
            if (!s.pic) return;
            if (!family.candidates.some(function (c) { return Number(c.songId) === Number(s.songId); })) return;
            var merged = coverAlbumMeta(s, albumMap, albumListKnown, albumListComplete);
            if (coverCandidateMatches(f, artists, merged, allowExtra)) {
              merged.titleRank = coverTitleMatchRank(f.song, merged);
              hits.push(merged); bindings[merged.songId] = artists; matched = true;
            }
          });
          if (matched) { read = true; break; }
        }
        if (!read) unread.push(family);
        if (hits.length) {
          var picked = chooseCoverHit(hits);
          if (picked && fi + 1 < families.length && coverAlbumRank(families[fi + 1].best) > coverAlbumRank(picked)) break;
        }
      }
      if (hits.length > optionHitsBefore) {
        var optionPick = chooseCoverHit(coverBestTitleHits(hits.slice(optionHitsBefore)));
        if (optionPick) optionBest.push(optionPick);
      }
    }
    // 标题两侧都解析成歌手且各自命中不同发行：真双向冲突，保留原图。
    if (optionBest.length > 1) {
      var firstFamily = coverReleaseFamily(optionBest[0]);
      if (optionBest.some(function (m) { return coverReleaseFamily(m) !== firstFamily; }))
        return { match: null, reason: 'no-match', suggestion: suggestion };
    }
    var match = chooseCoverHit(coverBestTitleHits(hits));
    if (match) {
      var selectedRank = coverAlbumRank(match), selectedFamily = coverReleaseFamily(match), hitIds = Object.create(null);
      hits.forEach(function (s) { hitIds[String(s.songId)] = true; });
      // 只让同级或更高优先级的读取失败阻断；低优先级精选/合辑未读不影响正式专辑选择。
      var blocked = unread.some(function (f) {
        if (coverReleaseFamily(f.best) === selectedFamily || coverAlbumRank(f.best) > selectedRank) return false;
        // 失败项全是已确认的同一批 songId，是重复收录/同录音，不是新歧义。
        return !f.candidates.every(function (c) { return hitIds[String(c.songId)]; });
      });
      if (blocked) return { match: null, reason: 'error', error: error || new Error('更高优先级候选读取失败，无法确认封面'), suggestion: suggestion };
      return { match: match, artists: bindings[match.songId] || match.artists, suggestion: suggestion };
    }
    return { match: null, reason: error ? 'error' : 'no-match', error: error, suggestion: suggestion };
  }
  // 混合歌单的逐曲参照：歌名是锚点，艺人/时长只做相关性；允许同曲不同版本作代餐。
  function referenceTrackDuration(t) {
    var d = Number(t && t.dur) || 0;
    if (!(d > 0) && t && t.uid === state.currentUid && isFinite(audio.duration) && audio.duration > 0) d = audio.duration;
    return d > 0 ? d : 0;
  }
  function referenceArtistIds(artists) {
    return (artists || []).map(function (a) { return Number(a.id); }).filter(function (id) { return id > 0; });
  }
  function referenceArtistMatch(artists, candidate) {
    if (!artists || !artists.length) return { overlap: 0, exact: false };
    var ids = referenceArtistIds(candidate && candidate.artists), want = referenceArtistIds(artists);
    var overlap = want.filter(function (id) { return ids.indexOf(id) >= 0; }).length;
    return { overlap: overlap, exact: want.length === ids.length && want.every(function (id) { return ids.indexOf(id) >= 0; }) };
  }
  function referenceSongFor(title, strictArtist) {
    var q = cleanCoverQuery(title), forms = q.forms;
    var names = strictArtist ? (Array.isArray(strictArtist) ? strictArtist : coverArtists(strictArtist)) : [];
    if (names.length) {
      // 指定歌手时优先用标题中能对上该歌手的“歌名侧”，否则用明确拆出的另一侧歌名；不把整条“B - Song”交给 A 搜。
      var hit = forms.find(function (f) { return f.artists.length && f.artists.some(function (n) { return names.some(function (a) { return coverKey(n) === coverKey(a); }); }); });
      if (hit) return hit;
      var explicitForm = forms.find(function (f) { return f.artists.length; });
      if (explicitForm) return explicitForm;
    }
    return forms.find(function (f) { return !f.artists.length; }) || forms[0];
  }
  function referenceArtistAllowed(required, c) {
    if (!required || !required.length) return true;
    return referenceArtistMatch(required, c).overlap === required.length;
  }
  function referenceCandidateScore(c) {
    var d = c._delta == null ? 1e9 : c._delta;
    return [c.titleRank == null ? 9 : c.titleRank, c._artistExact ? 0 : 1, c._artistOverlap ? 0 : 1, d, coverAlbumRank(c)];
  }
  function referenceCandidateSort(a, b) {
    var x = referenceCandidateScore(a), y = referenceCandidateScore(b);
    for (var i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
  }
  function referenceDecorateDuration(c, trackDur) {
    c.duration = coverDuration(c) || 0;
    c._delta = coverDurationDelta(trackDur, c.duration);
    c._tolerance = coverDurationTolerance(c.duration);
    c._allowed = coverDurationAllows(trackDur, c.duration);
  }
  function referenceMergeAlbum(c, hit, trackDur) {
    var keep = { titleRank: c.titleRank, _artistOverlap: c._artistOverlap, _artistExact: c._artistExact };
    for (var k in hit) c[k] = hit[k];
    c.titleRank = keep.titleRank; c._artistOverlap = keep._artistOverlap; c._artistExact = keep._artistExact;
    c.albumId = hit.albumId || c.albumId; c.album = hit.album || c.album;
    if (hit.artists && hit.artists.length) c.artists = hit.artists;
    referenceDecorateDuration(c, trackDur);
  }
  async function referenceResolve(title, clue, lookup, opts) {
    opts = opts || {};
    var q = cleanCoverQuery(title), trackDur = Number(opts.duration) || 0, candidates = [], error = null, seen = Object.create(null);
    function note(e, stage) {
      if (!e || e.name === 'AbortError') return;
      if (stage && !e.stage) e.stage = stage;
      if (!error || !error.status) error = e;
    }
    if (!q.ok) return { match: null, reason: 'unsupported', candidates: [] };
    async function identity(names) {
      if (!names || !names.length || names.length > 4) return null;
      var out = [];
      for (var i = 0; i < names.length; i++) {
        var data;
        try { data = await lookup({ kind: 'artist', name: names[i] }); }
        catch (e) { if (e.name === 'AbortError' || e.cooldown || e.requiresVerification) throw e; if (e.status !== 404 && e.status !== 409) note(e, 'artist'); return null; }
        if (!data.artist || !coverArtistMatches(names[i], data.artist)) return null;
        if (out.some(function (a) { return Number(a.id) === Number(data.artist.id); })) return null;
        out.push(data.artist);
      }
      return out;
    }
    var options = [], seenArtists = Object.create(null);
    function addOption(form, artists, rank) {
      if (!form || !form.song) return;
      var key = (artists ? referenceArtistIds(artists).sort().join(',') : 'title') + '|' + coverKey(form.song);
      if (seenArtists[key]) return;
      seenArtists[key] = true;
      options.push({ form: form, artists: artists, rank: rank || 0 });
    }
    var clueNames = clue ? coverArtists(clue) : [];
    var strictArtist = !!opts.requireArtist && clueNames.length > 0;
    if (clueNames.length) {
      var clueArtists = await identity(clueNames);
      if (clueArtists) addOption(referenceSongFor(title, clueNames), clueArtists, 0);
      else if (strictArtist) return { match: null, reason: 'artist', candidates: [] };
    }
    if (!strictArtist) {
      // 标题中显式写出的艺人优先于歌单缺省线索；Anti-Hero 这种无空格连字符不再拆。
      var explicit = q.forms.filter(function (f) { return f.artists.length; });
      for (var ei = 0; ei < explicit.length && ei < 2; ei++) {
        var ea = await identity(explicit[ei].artists);
        if (ea) { addOption(explicit[ei], ea, 0); break; }
      }
      // 纯歌名也能搜官方歌曲；没有可靠艺人线索时不强拆标题。
      addOption(q.forms.find(function (f) { return !f.artists.length; }) || q.forms[0], null, 1);
    }
    for (var oi = 0; oi < options.length; oi++) {
      var option = options[oi], form = option.form, artists = option.artists;
      var result;
      try { result = await lookup({ kind: 'search', title: form.song, artist: artists ? artists.map(function (a) { return a.name; }).join(' ') : '' }); }
      catch (e) { if (e.name === 'AbortError' || e.cooldown || e.requiresVerification) throw e; note(e, 'search'); continue; }
      (result.tracks || []).forEach(function (s) {
        if (!s || !s.songId || !s.albumId) return;
        var rank = coverTitleMatchRank(form.song, s);
        if (rank < 0) return;
        var am = referenceArtistMatch(artists, s);
        // 有明确艺人线索时，所有指定歌手都必须对上；不能凭同名套不同歌手或丢掉合作方。
        if (artists && artists.length && am.overlap !== artists.length) return;
        var key = String(s.songId);
        if (seen[key]) return;
        seen[key] = true;
        var c = {}; for (var k in s) c[k] = s[k];
        c.titleRank = rank; c._artistOverlap = am.overlap; c._artistExact = am.exact; c._requiredArtists = artists;
        c.duration = coverDuration(s);
        c._delta = coverDurationDelta(trackDur, c.duration);
        c._tolerance = coverDurationTolerance(c.duration);
        c._allowed = coverDurationAllows(trackDur, c.duration);
        candidates.push(c);
      });
      if (candidates.length && !opts.collectAll) break;
    }
    if (!candidates.length && error) return { match: null, reason: 'error', error: error, candidates: [] };
    candidates.sort(referenceCandidateSort);
    var readAlbums = Object.create(null), albumReads = 0, READ_MAX = 3, pick = null;
    async function ensureDuration(c) {
      if (!trackDur || c._albumChecked || albumReads >= READ_MAX) return;
      if (!readAlbums[c.albumId]) {
        albumReads++;
        readAlbums[c.albumId] = lookup({ kind: 'album', id: c.albumId });
      }
      try {
        var album = await readAlbums[c.albumId];
        var hit = (album.tracks || []).find(function (s) { return Number(s.songId) === Number(c.songId); });
        if (hit) { referenceMergeAlbum(c, hit, trackDur); c._artistRejected = !referenceArtistAllowed(c._requiredArtists, c); }
        c._albumChecked = true;
      } catch (e) {
        if (e.name === 'AbortError' || e.cooldown || e.requiresVerification) throw e;
        c._albumChecked = true;
        note(e, 'album');
      }
    }
    for (var ci = 0; ci < candidates.length; ci++) {
      var c = candidates[ci];
      if (trackDur) await ensureDuration(c);
      if (c._artistRejected) continue;
      if (!trackDur) { pick = c; break; }
      if (c._allowed === true) { pick = c; break; }
      // 官方缺时长但标题/艺人身份已足够明确时可用；未知不当 0 秒通过。
      if (c._allowed == null && c.titleRank <= 1 && c._artistExact) { pick = c; break; }
    }
    candidates = candidates.filter(function (c) { return !c._artistRejected; });
    if (!pick) return { match: null, reason: candidates.length ? 'duration' : (error ? 'error' : 'no-match'), error: error, candidates: candidates };
    var matchArtists = (pick.artists || []).filter(function (a) { return a && Number(a.id); });
    if (!matchArtists.length) return { match: null, reason: 'no-match', error: error, candidates: candidates };
    var match = {}; for (var mk in pick) match[mk] = pick[mk];
    match.artists = matchArtists;
    // 默认图仍由 albumId 缓存入口提供；搜索/专辑返回的原始 CDN 图只用于候选预览。
    if (match.albumId) match.pic = ENDPOINT.catalogCover + '?albumId=' + encodeURIComponent(match.albumId);
    return { match: match, artists: matchArtists, candidates: candidates, suggestion: { song: match.title, artist: matchArtists.map(function (a) { return a.name; }).join('、') } };
  }
  function guessCoverArtist(text) {
    // 歌单名开头的【歌手】是缺省线索，真正身份仍由官方歌手搜索结果确认。
    var hit = /^[【\[]([^】\]]{1,40})[】\]]/.exec(String(text || '').trim());
    return hit ? hit[1].trim() : '';
  }
  function coverPanelMode(mode) {
    coverMode = mode;
    $('coverSongRow').hidden = mode !== 'single';
    $('coverSongLabel').hidden = mode !== 'single';
    $('coverArtistLabel').textContent = mode === 'single' ? '指定歌手（可留空，逐曲识别）' : mode === 'enrich' ? '指定歌手（可留空；留空才逐曲混合）' : '指定歌手（可留空）';
    $('coverRestoreBtn').hidden = mode === 'single';
    $('coverRestoreBtn').textContent = mode === 'enrich' ? (enrichSingleUid ? '恢复此曲原封面' : '恢复本歌单原封面') : '恢复原封面';
    if ($('catalogRestoreBtn')) $('catalogRestoreBtn').hidden = mode !== 'enrich';
    if ($('coverResetNote')) $('coverResetNote').hidden = mode !== 'enrich';
    $('coverStartBtn').textContent = mode === 'single' ? '重试' : mode === 'enrich' ? '开始整理' : '开始';
  }
  async function openCoverPanel(listId) {
    if (matchSaving || editSaving) { toast('匹配正在保存，请稍后再试'); return; }
    if (coverJob) { placePop(coverPanel, $('importBtn')); return; }
    if (singleCoverBusy) { toast('单曲封面正在获取，请稍后再试'); return; }
    enrichSingleUid = ''; closePops(); coverPanelMode('batch'); coverSingleUid = '';
    coverListId = listId || state.activeList;
    var seq = ++coverPanelSeq, list = findList(coverListId), ts = coverTargets(coverListId, false);
    $('coverTitle').textContent = '补全封面 · ' + ((list && list.name) || defaultListName(coverListId));
    var names = [];
    ts.forEach(function (t) { var q = cleanCoverQuery(t.title); if (q.artists.length === 1 && names.indexOf(q.artists[0]) < 0) names.push(q.artists[0]); });
    var guess = guessCoverArtist(list && list.name) || (names.length === 1 ? names[0] : '');
    var input = $('coverArtist');
    $('coverSong').value = ''; input.value = ''; input.placeholder = guess ? '可留空；线索：' + guess : '填写指定歌手'; coverPanelBusy(false);
    coverStatus((ts.length ? '在线补全仅处理本歌单的 B站曲目，可留空按逐曲线索匹配。' : '本歌单没有待补全的 B站曲目。') + '恢复原封面支持所有平台；同曲副本会同步。');
    placePop(coverPanel, $('importBtn')); input.focus();
    if (!guess) return;
    try {
      var data = await coverData({ kind: 'artist', name: guess });
      if (seq === coverPanelSeq && !coverPanel.hidden && !coverJob && !singleCoverBusy && input.value === guess && coverArtistMatches(guess, data.artist)) input.value = data.artist.name;
    } catch (e) { /* 预填探测失败保留用户输入，不阻塞逐曲匹配。 */ }
  }
  function openSingleCoverPanel(t, guess, note) {
    if (matchSaving || editSaving) { toast('匹配正在保存，请稍后再试'); return; }
    enrichSingleUid = ''; closePops(); coverPanelMode('single');
    coverListId = t.list; coverSingleUid = t.uid; ++coverPanelSeq;
    $('coverTitle').textContent = '获取此曲封面';
    $('coverSong').value = (guess && guess.song) || t.title || '';
    $('coverArtist').value = (guess && guess.artist) || '';
    coverPanelBusy(false);
    coverStatus(note || '修改歌名或歌手后重试；只替换本曲封面。');
    placePop(coverPanel, $('importBtn')); $('coverSong').focus();
  }
  function closeCoverChooser() {
    if (coverPickSaving) return;
    if (coverPickController) { try { coverPickController.abort(); } catch (e) {} }
    ++coverPickSeq; coverPickBusy = false; coverPickTarget = null; coverPickIdentity = null; coverPickChoices = []; coverPickSelected = null; coverPickDefault = null; coverPickCurrentId = '';
    coverPickPanel.hidden = true;
  }
  function savedCoverIdentity(t) {
    var m = t.raw && t.raw.catalogMatch;
    if (!m || m.provider !== 'netease' || !m.artist || !Number(m.songId) || !Number(m.albumId)) return null;
    var names = coverArtists(m.artist), saved = Array.isArray(m.artists) ? m.artists : [], out = [];
    for (var i = 0; i < names.length; i++) {
      var hit = saved.find(function (a) { return a && coverArtistMatches(names[i], a); });
      if (hit && Number(hit.id)) out.push({ id: Number(hit.id), name: hit.name || names[i] });
      else if (i === 0 && Number(m.artistId)) out.push({ id: Number(m.artistId), name: names[i] });
      else return null;
    }
    return out.length === names.length && out.length ? { title: m.title || t.title, songId: m.songId, albumId: m.albumId, artists: out } : null;
  }
  async function coverChooserIdentity(t, lookup) {
    var saved = savedCoverIdentity(t);
    if (saved) return saved;
    var m = t.raw && t.raw.catalogMatch;
    if (m && m.provider === 'netease' && Number(m.songId) && Number(m.albumId)) {
      // 旧绑定缺合作方 ID 时，先从已绑定官方曲目补，不按名字重猜标题。
      try {
        var album = await lookup({ kind: 'album', id: m.albumId });
        var bound = coverBoundFromAlbum(t, album);
        var names = coverArtists(m.artist || t.author || '');
        if (bound && bound.artists.length >= names.length) {
          return { title: bound.title, songId: bound.songId, albumId: bound.albumId, artists: bound.artists, fallbackMatch: bound };
        }
      } catch (e) { if (e.name === 'AbortError') throw e; }
    }
    if (m && m.provider === 'netease' && m.artist) {
      // 已有官方身份但缺合作方 ID 时，只补身份查询，不重搜歌名。
      var names = coverArtists(m.artist), out = [], known = Array.isArray(m.artists) ? m.artists : [];
      for (var i = 0; i < names.length; i++) {
        var hit = known.find(function (a) { return a && coverArtistMatches(names[i], a); });
        if (hit && Number(hit.id)) { out.push({ id: Number(hit.id), name: hit.name || names[i] }); continue; }
        if (i === 0 && Number(m.artistId)) { out.push({ id: Number(m.artistId), name: names[i] }); continue; }
        try {
          var data = await lookup({ kind: 'artist', name: names[i] });
          if (!data.artist || !coverArtistMatches(names[i], data.artist)) return null;
          out.push(data.artist);
        } catch (e) { if (e.name === 'AbortError') throw e; return null; }
      }
      return out.length ? { title: m.title || t.title, songId: m.songId, albumId: m.albumId, artists: out } : null;
    }
    // 未整理曲目：仅做一次封面身份确认，不写歌曲信息。
    var name = singleCoverName(t) || (t.list && findList(t.list) ? guessCoverArtist(findList(t.list).name) : '');
    if (!name) return null;
    var resolved = await coverResolve(t.title, name, lookup);
    if (!resolved.match) return null;
    return { title: resolved.match.title, songId: resolved.match.songId, albumId: resolved.match.albumId, artists: (resolved.match.artists && resolved.match.artists.length ? resolved.match.artists : resolved.artists) || [], fallbackMatch: resolved.match };
  }
  async function coverChooserLoad(identity, t, lookup) {
    var q = cleanCoverQuery(identity.title || t.title);
    var form = q.forms.find(function (f) { return !f.artists.length; }) || q.forms[0];
    if (!form || !identity.artists.length) return { choices: [], defaultInfo: null };
    var artists = identity.artists, allowExtra = false, byAlbum = Object.create(null);
    function add(s, rank) {
      if (!s || !s.pic || !s.albumId || !coverCandidateMatches(form, artists, s, allowExtra)) return;
      var key = String(s.albumId), old = byAlbum[key];
      if (!old || rank < old.rank) byAlbum[key] = { s: s, rank: rank };
    }
    try {
      var result = await lookup({ kind: 'search', title: form.song, artist: artists.map(function (a) { return a.name; }).join(' ') });
      (result.tracks || []).forEach(function (s) { add(s, coverTitleMatchRank(form.song, s)); });
    } catch (e) { if (e.name === 'AbortError') throw e; }
    var defaultInfo = null, selected = t.raw.coverMatch && t.raw.coverMatch.albumId;
    try {
      var album = await lookup({ kind: 'album', id: identity.albumId });
      (album.tracks || []).forEach(function (s) {
        if (!s.pic || !coverCandidateMatches(form, artists, s, allowExtra)) return;
        var meta = { songId: s.songId, title: s.title, artists: s.artists || artists, albumId: identity.albumId,
          album: s.album || t.raw.album || (identity.fallbackMatch && identity.fallbackMatch.album) || '', albumType: '', pic: s.pic };
        add(meta, coverTitleMatchRank(form.song, meta));
        if (!defaultInfo || Number(meta.albumId) === Number(identity.albumId)) defaultInfo = meta;
      });
    } catch (e) { if (e.name === 'AbortError') throw e; }
    if (identity.fallbackMatch) add(identity.fallbackMatch, 0);
    var choices = Object.keys(byAlbum).map(function (k) { return byAlbum[k].s; });
    if (!defaultInfo) {
      var found = choices.find(function (s) { return Number(s.albumId) === Number(identity.albumId); });
      defaultInfo = found || null;
    }
    if (!defaultInfo && identity.fallbackMatch && Number(identity.fallbackMatch.albumId) === Number(identity.albumId)) defaultInfo = identity.fallbackMatch;
    if (defaultInfo) {
      defaultInfo.album = defaultInfo.album || t.raw.album || '';
      defaultInfo.default = true;
      if (!choices.some(function (s) { return Number(s.albumId) === Number(identity.albumId); })) choices.push(defaultInfo);
    }
    // 候选不是“只留最佳”：同曲/全艺人/录音版本已由 coverCandidateMatches 确认；
    // rank 只用于排序/标默认，弱匹配若出现不同主歌名或合作身份才拒绝。
    if (coverTitleAmbiguous(choices, 2)) choices = [];
    if (defaultInfo && !choices.some(function (s) { return Number(s.albumId) === Number(defaultInfo.albumId); })) choices.push(defaultInfo);
    choices.sort(function (a, b) {
      var ad = Number(a.albumId) === Number(identity.albumId) ? 0 : 1;
      var bd = Number(b.albumId) === Number(identity.albumId) ? 0 : 1;
      return ad - bd || coverTitleMatchRank(form.song, a) - coverTitleMatchRank(form.song, b) || Number(b.published || 0) - Number(a.published || 0);
    });
    return { choices: choices.slice(0, 8), defaultInfo: defaultInfo };
  }
  function coverThumb(pic) {
    var s = String(pic || '');
    if (!/^https?:\/\/[^/]*music\.126\.net\//i.test(s)) return s;
    if (/([?&])param=/.test(s)) return s.replace(/([?&])param=[^&]*/, '$1param=120y120');
    return s + (s.indexOf('?') >= 0 ? '&' : '?') + 'param=120y120';
  }
  function coverCurrentChoice(t, choices) {
    var m = t.raw && t.raw.coverMatch;
    return choices.find(function (c) {
      return (m && Number(c.albumId) === Number(m.albumId) && c.pic === m.pic) || (t.pic && c.pic === t.pic);
    }) || null;
  }
  function renderCoverChooser() {
    var list = $('coverChoiceList'); list.textContent = '';
    coverPickChoices.forEach(function (choice) {
      var b = document.createElement('button'), art = document.createElement('span'), img = document.createElement('img'), copy = document.createElement('span'), name = document.createElement('span'), meta = document.createElement('span');
      b.type = 'button'; b.className = 'cover-choice'; b.setAttribute('aria-pressed', coverPickSelected && choice.albumId === coverPickSelected.albumId ? 'true' : 'false');
      art.className = 'cover-choice-art'; img.loading = 'lazy'; img.alt = ''; img.src = withSession(coverThumb(choice.pic)); img.onerror = function () { img.hidden = true; };
      art.appendChild(img); copy.className = 'cover-choice-copy'; name.className = 'cover-choice-album'; name.textContent = choice.album || '未命名专辑';
      meta.className = 'cover-choice-meta';
      var tags = [];
      if (Number(choice.albumId) === Number(coverPickIdentity.albumId)) tags.push('默认专辑');
      var currentId = coverPickCurrentId;
      if (Number(choice.albumId) === Number(currentId)) tags.push('当前封面');
      meta.textContent = tags.length ? tags.join(' · ') : '同录音专辑';
      copy.appendChild(name); copy.appendChild(meta); b.appendChild(art); b.appendChild(copy); b.appendChild(document.createElement('span'));
      b.addEventListener('click', function () {
        coverPickSelected = choice; renderCoverChooser();
        $('coverPickNote').textContent = '已选择「' + (choice.album || '未命名专辑') + '」；确认后只更换封面。';
      });
      list.appendChild(b);
    });
    $('coverPickApplyBtn').disabled = !coverPickSelected || coverPickBusy;
  }
  async function openCoverChooser(t) {
    if (!t) return;
    if (matchSaving || editSaving) { toast('匹配正在保存，请稍后再试'); return; }
    if (coverJob || singleCoverBusy || coverPickBusy) { toast('封面任务进行中，请稍后再试'); return; }
    closePops(); ++coverPickSeq;
    coverPickTarget = t; coverPickIdentity = null; coverPickChoices = []; coverPickSelected = null; coverPickDefault = null; coverPickCurrentId = ''; coverPickSaving = false;
    $('coverPickTitle').textContent = '更换封面 · ' + t.title;
    $('coverPickTrack').textContent = t.title + (t.author ? ' · ' + t.author : '');
    $('coverPickNote').textContent = '正在复用已保存的歌曲与歌手身份…';
    $('coverChoiceList').textContent = ''; $('coverPickApplyBtn').disabled = true; $('coverPickCancelBtn').disabled = false;
    coverPickPanel.hidden = false; placePop(coverPickPanel, $('importBtn'));
    var seq = coverPickSeq, controller = new AbortController(); coverPickController = controller; coverPickBusy = true;
    var lookup = coverLookup(controller.signal);
    try {
      var identity = await coverChooserIdentity(t, lookup);
      if (seq !== coverPickSeq) return;
      if (!identity) {
        coverPickBusy = false; coverPickPanel.hidden = true; ++coverPickSeq;
        openSingleCoverPanel(t, coverGuess(t.title), '缺少可复用的官方身份；请补填一次，仅用于确认封面，不改歌曲信息。');
        return;
      }
      coverPickIdentity = identity;
      $('coverPickTrack').textContent = (identity.title || t.title) + ' · ' + identity.artists.map(function (a) { return a.name; }).join(' / ');
      var loaded = await coverChooserLoad(identity, t, lookup);
      if (seq !== coverPickSeq) return;
      coverPickChoices = loaded.choices; coverPickDefault = loaded.defaultInfo;
      var currentChoice = coverCurrentChoice(t, coverPickChoices);
      coverPickCurrentId = currentChoice ? currentChoice.albumId : '';
      coverPickSelected = currentChoice || coverPickDefault || coverPickChoices[0] || null;
      renderCoverChooser();
      if (!coverPickChoices.length) $('coverPickNote').textContent = '没有找到同录音的其他专辑封面。';
      else if (!coverPickCurrentId) $('coverPickNote').textContent = '当前为其他封面；选择候选后只更换封面。';
      else if (coverPickChoices.length === 1) $('coverPickNote').textContent = '当前只有默认专辑封面，没有其他可选专辑。';
      else $('coverPickNote').textContent = '选择同曲同录音的专辑封面；取消不会改动封面。';
    } catch (e) {
      if (seq === coverPickSeq) $('coverPickNote').textContent = e.name === 'AbortError' ? '已取消。' : '读取封面候选失败：' + e.message;
    } finally {
      if (seq === coverPickSeq) { coverPickBusy = false; renderCoverChooser(); }
    }
  }
  async function applyCoverChoiceFromPanel() {
    if (coverPickBusy || !coverPickTarget || !coverPickSelected || !coverPickIdentity) return;
    var seq = coverPickSeq, t = coverPickTarget, choice = coverPickSelected, identity = coverPickIdentity, def = coverPickDefault;
    var controller = new AbortController(); coverPickController = controller; coverPickBusy = true; coverPickSaving = true;
    $('coverPickApplyBtn').disabled = true; $('coverPickCancelBtn').disabled = true; $('coverPickNote').textContent = '正在应用封面…';
    var snapshots = [];
    try {
      if (!await probeCoverImage(choice.pic, controller.signal)) throw new Error('封面图片加载失败');
      if (seq !== coverPickSeq) return;
      var current = trackByUid(t.uid);
      if (!current || current.detached) throw new Error('这首已移出歌单');
      if (Number(choice.albumId) === Number(identity.albumId)) snapshots = applyDefaultCover(current.id, { pic: choice.pic }, identity.artists, Date.now());
      else snapshots = applyAlternateCover(current.id, choice, identity.artists, def || {}, Date.now());
      renderQueue(); renderTrack();
      var saved = await savePlaylist();
      if (!saved || !saved.ok) throw new Error('保存失败');
      snapshots = []; toast(Number(choice.albumId) === Number(identity.albumId) ? '已恢复默认封面' : '已更换封面');
      coverPickBusy = false; coverPickSaving = false; closeCoverChooser();
    } catch (e) {
      if (snapshots.length) rollbackCovers(snapshots);
      if (seq === coverPickSeq) $('coverPickNote').textContent = e.name === 'AbortError' ? '已取消，原封面保留。' : '应用失败：' + e.message + '；原封面保留。';
    } finally {
      if (seq === coverPickSeq) { coverPickBusy = false; coverPickSaving = false; $('coverPickCancelBtn').disabled = false; renderCoverChooser(); }
    }
  }
  function closeCoverPanel() {
    if (coverJob) { if (!coverJob.saving) coverJob.controller.abort(); return; }
    if (singleCoverBusy) return;
    ++coverPanelSeq; coverSingleUid = ''; coverMode = 'batch'; enrichSingleUid = ''; coverPanel.hidden = true;
  }
  function probeCoverImage(pic, signal) {
    signal = signal || new AbortController().signal;
    return new Promise(function (resolve, reject) {
      var img = new Image(), timer;
      function done(ok) {
        clearTimeout(timer); img.onload = img.onerror = null;
        signal.removeEventListener('abort', abort);
        if (signal.aborted) reject(new DOMException('Aborted', 'AbortError')); else resolve(ok);
      }
      function abort() { img.removeAttribute('src'); done(false); }
      if (signal.aborted) { abort(); return; }
      signal.addEventListener('abort', abort, { once: true });
      img.crossOrigin = 'anonymous';
      img.onload = function () { done(img.naturalWidth > 0); }; img.onerror = function () { done(false); };
      timer = setTimeout(function () { img.removeAttribute('src'); done(false); }, 8000);
      img.src = withSession(pic);
    });
  }
  function applyCoverMatch(id, match, artists, at, tx) {
    var names = artists.map(function (a) { return a.name; });
    var snapshots = [];
    state.tracks.forEach(function (t) {
      if (t.id !== id || t.detached) return;
      var old = t.raw.coverMatch;
      if (tx && (old || (t.pic && !/^https?:\/\/[^/]*hdslb\.com\//i.test(t.pic)))) return;
      var meta = { originalPic: old && typeof old.originalPic === 'string' ? old.originalPic : t.pic,
        source: 'netease', artistId: artists.length === 1 ? artists[0].id : artists.map(function (a) { return a.id; }),
        artist: names.join('、'), artists: artists.map(function (a) { return { id: a.id, name: a.name }; }),
        title: match.title, songId: match.songId, albumId: match.albumId, album: match.album, pic: match.pic, at: at };
      snapshots.push({ uid: t.uid, pic: t.pic, metadata: old,
        basePresent: Object.prototype.hasOwnProperty.call(t.raw, 'coverBasePic'), base: t.raw.coverBasePic,
        rawPicPresent: Object.prototype.hasOwnProperty.call(t.raw, 'pic'), rawPic: t.raw.pic });
      if (tx) {
        enrichTxSnap(tx, t);
        enrichTxWrite(tx, t, 'pic', match.pic);
        enrichTxRaw(tx, t, 'pic', match.pic);
        enrichTxRaw(tx, t, 'coverMatch', meta);
      } else {
        // 单曲获取仍保持原语义：同 id 副本一起换，快照由 rollbackCovers 用。
        t.raw.coverMatch = meta;
        t.pic = t.raw.pic = match.pic;
      }
    });
    return snapshots;
  }
  function applyDefaultCover(id, match, artists, at, tx) {
    var snapshots = [];
    state.tracks.forEach(function (t) {
      if (t.id !== id || t.detached) return;
      var old = t.raw.coverMatch;
      var base = t.raw.coverBasePic || (old && typeof old.originalPic === 'string' ? old.originalPic : t.pic);
      snapshots.push({ uid: t.uid, pic: t.pic, metadata: old,
        basePresent: Object.prototype.hasOwnProperty.call(t.raw, 'coverBasePic'), base: t.raw.coverBasePic,
        rawPicPresent: Object.prototype.hasOwnProperty.call(t.raw, 'pic'), rawPic: t.raw.pic });
      if (tx) {
        enrichTxSnap(tx, t);
        enrichTxWrite(tx, t, 'pic', match.pic);
        enrichTxRaw(tx, t, 'pic', match.pic);
        enrichTxRaw(tx, t, 'coverBasePic', base);
        enrichTxRaw(tx, t, 'coverMatch', undefined);
      } else {
        t.pic = t.raw.pic = match.pic;
        t.raw.coverBasePic = base;
        delete t.raw.coverMatch;
      }
    });
    return snapshots;
  }
  function applyAlternateCover(id, choice, artists, defaultInfo, at, tx) {
    var snapshots = [];
    state.tracks.forEach(function (t) {
      if (t.id !== id || t.detached) return;
      var old = t.raw.coverMatch;
      var base = t.raw.coverBasePic || (old && typeof old.originalPic === 'string' ? old.originalPic : t.pic);
      var meta = { originalPic: base, defaultPic: (old && old.defaultPic) || defaultInfo.pic || '',
        defaultAlbumId: (old && old.defaultAlbumId) || defaultInfo.albumId || '',
        defaultAlbum: (old && old.defaultAlbum) || defaultInfo.album || '',
        source: 'netease', title: choice.title || t.title, songId: choice.songId,
        albumId: choice.albumId, album: choice.album, pic: choice.pic,
        artistId: artists.length === 1 ? artists[0].id : artists.map(function (a) { return a.id; }),
        artist: artists.map(function (a) { return a.name; }).join('、'),
        artists: artists.map(function (a) { return { id: a.id, name: a.name }; }), at: at };
      snapshots.push({ uid: t.uid, pic: t.pic, metadata: old,
        basePresent: Object.prototype.hasOwnProperty.call(t.raw, 'coverBasePic'), base: t.raw.coverBasePic,
        rawPicPresent: Object.prototype.hasOwnProperty.call(t.raw, 'pic'), rawPic: t.raw.pic });
      if (tx) {
        enrichTxSnap(tx, t);
        enrichTxWrite(tx, t, 'pic', choice.pic);
        enrichTxRaw(tx, t, 'pic', choice.pic);
        enrichTxRaw(tx, t, 'coverBasePic', base);
        enrichTxRaw(tx, t, 'coverMatch', meta);
      } else {
        t.pic = t.raw.pic = choice.pic;
        t.raw.coverBasePic = base;
        t.raw.coverMatch = meta;
      }
    });
    return snapshots;
  }
  function rollbackCovers(snapshots) {
    snapshots.forEach(function (s) {
      var t = trackByUid(s.uid); if (!t) return;
      t.pic = s.pic;
      if (s.rawPicPresent) t.raw.pic = s.rawPic; else delete t.raw.pic;
      if (s.metadata) t.raw.coverMatch = s.metadata; else delete t.raw.coverMatch;
      if (s.basePresent) t.raw.coverBasePic = s.base; else delete t.raw.coverBasePic;
    });
    renderQueue(); renderTrack();
  }
  function setSingleCoverBusy(busy) {
    singleCoverBusy = busy;
    if ($('getCoverBtn')) $('getCoverBtn').disabled = busy;
    $('coverFetchStatus').hidden = !busy;
  }
  // B站 author 是 UP 主，不是歌手；其他平台的 author 才可能是平台歌手元数据。
  function singleCoverName(t) {
    var m = t.raw && t.raw.catalogMatch;
    if (m && m.provider === 'netease' && typeof m.artist === 'string' && m.artist.trim()) return m.artist.trim();
    return t.id.indexOf('bilibili:') === 0 ? '' : String(t.author || '').trim();
  }
  async function getTrackCover(t) {
    if (!t || singleCoverBusy) return;
    if (coverJob) { toast('歌单封面任务进行中，请完成后再试'); return; }
    var q = cleanCoverQuery(t.title), name = singleCoverName(t);
    var guess = coverGuess(t.title);
    if (!name && t.list) {
      var list = findList(t.list);
      if (list) name = guessCoverArtist(list.name) || '';
    }
    if (name && !guess.artist) guess.artist = name;
    if (!q.forms.some(function (f) { return f.artists.length; }) && !name) {
      openSingleCoverPanel(t, guess, '缺少歌手线索；可补填歌名或歌手后重试。');
      return;
    }
    setSingleCoverBusy(true);
    var uid = t.uid, id = t.id, title = t.title, snapshots = [], lookup = coverLookup();
    try {
      var out = await coverResolve(title, name, lookup);
      if (!out.match) {
        toast(out.reason === 'error' ? '获取封面失败：' + (out.error ? out.error.message : '接口异常') : '没有找到可靠的封面，请修改关键词后重试');
        openSingleCoverPanel(t, (out.suggestion && out.suggestion.artist ? out.suggestion : guess),
          out.reason === 'error' ? '接口暂时失败；可修改歌名或歌手后重试。' : '没有找到可靠的封面；可修改歌名或歌手后重试。');
        return;
      }
      if (!await probeCoverImage(out.match.pic)) {
        toast('封面图片加载失败，原封面保留');
        openSingleCoverPanel(t, (out.suggestion && out.suggestion.artist ? out.suggestion : guess), '封面图片加载失败；可修改关键词后重试，原封面保留。');
        return;
      }
      var current = trackByUid(uid);
      if (!current || current.detached) { toast('这首已移出歌单，未更换封面'); return; }
      if (coverJob) { openSingleCoverPanel(t, (out.suggestion && out.suggestion.artist ? out.suggestion : guess), '歌单封面任务进行中，请完成后再试。'); return; }
      snapshots = applyCoverMatch(id, out.match, out.artists, Date.now());
      var saved = await savePlaylist();
      if (!saved || !saved.ok) throw new Error('保存失败');
      snapshots = [];
      renderQueue(); renderTrack(); toast('已获取此曲封面');
    } catch (e) {
      if (snapshots.length) rollbackCovers(snapshots);
      if (e.name === 'AbortError') toast('已停止');
      else if (e.requiresVerification) {
        toast('需要账号验证（' + (e.code || '') + '）：' + (e.upstreamMessage || e.message));
        openSingleCoverPanel(t, guess, '上游要求账号验证：' + (e.upstreamMessage || e.message) + '；已保留输入，处理验证后再试。');
      } else {
        toast('获取封面失败：' + e.message + '，原封面保留');
        openSingleCoverPanel(t, guess, '请求失败；已保留歌名，可补填或修改后重试。');
      }
    } finally { setSingleCoverBusy(false); }
  }
  if ($('getCoverBtn')) $('getCoverBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var t = trackByUid(moreTargetUid);
    if (t) openCoverChooser(t);
  });

  async function startSingleCoverFill() {
    var t = trackByUid(coverSingleUid);
    if (!t || t.detached) { coverStatus('这首已不在歌单里，无法补封面。'); return; }
    var song = $('coverSong').value.trim(), name = $('coverArtist').value.trim();
    if (!song) { coverStatus('请先填写歌名。'); $('coverSong').focus(); return; }
    if (!name && !cleanCoverQuery(song).forms.some(function (f) { return f.artists.length; })) {
      coverStatus('请填写歌手，或用「歌手-歌名」格式填写歌名。'); $('coverArtist').focus(); return;
    }
    var job = { controller: new AbortController(), saving: false }, signal = job.controller.signal;
    coverJob = job; coverPanelBusy(true);
    var snapshots = [];
    try {
      coverStatus('查找封面…');
      var out = await coverResolve(song, name, coverLookup(signal));
      if (!out.match) {
        coverStatus(out.reason === 'error' ? '接口暂时失败，已保留你的输入；可稍后重试。' : '没有可靠的匹配，原封面保留；可修改歌名或歌手再试。');
        return;
      }
      if (!await probeCoverImage(out.match.pic, signal)) { coverStatus('封面图片加载失败，原封面保留；可稍后重试。'); return; }
      var current = trackByUid(coverSingleUid);
      if (!current || current.detached) { coverStatus('这首已移出歌单，未更换封面。'); return; }
      job.saving = true; $('coverCloseBtn').disabled = true;
      snapshots = applyCoverMatch(current.id, out.match, out.artists, Date.now());
      var saved = await savePlaylist();
      if (!saved || !saved.ok) throw new Error('保存失败');
      snapshots = [];
      renderQueue(); renderTrack(); toast('已获取此曲封面');
      ++coverPanelSeq; coverSingleUid = ''; coverMode = 'batch'; coverPanel.hidden = true;
    } catch (e) {
      if (snapshots.length) rollbackCovers(snapshots);
      coverStatus(signal.aborted ? '已停止；原封面保留，已保留你的输入。' : (e.requiresVerification ? '需要账号验证（' + (e.code || '') + '）：' + (e.upstreamMessage || e.message) + '；已保留输入。' : '获取失败：' + e.message + '；已保留输入，可重试。'));
    } finally { if (coverJob === job) coverJob = null; coverPanelBusy(false); }
  }

  async function startBatchCoverFill() {
    if (matchSaving || editSaving) { toast('匹配正在保存，请稍后再试'); return; }
    if (coverPickBusy || (coverPickPanel && !coverPickPanel.hidden)) { toast('请先取消或完成封面选择'); return; }
    if (coverJob) return;
    if (singleCoverBusy) { coverStatus('单曲封面正在获取，请稍后再试。'); return; }
    var listId = coverListId, targets = coverTargets(listId, false);
    if (!targets.length) { coverStatus('没有待补全的 B站曲目；已匹配或自选封面会跳过。'); return; }
    var name = $('coverArtist').value.trim();
    var job = { controller: new AbortController(), saving: false }, signal = job.controller.signal;
    coverJob = job; coverPanelBusy(true);
    var changed = 0, skipped = 0, failed = 0, lastError = '', snapshots = [], lookup = coverLookup(signal);
    var failedStages = Object.create(null);
    function stageLabel(stage) { return stage === 'artist' ? '歌手' : stage === 'search' ? '歌曲搜索' : stage === 'albums' ? '专辑列表' : stage === 'album' ? '专辑' : stage === 'image' ? '封面图片' : stage === 'other' ? '其他' : ''; }
    function countStage(stage) { stage = stage || 'other'; failedStages[stage] = (failedStages[stage] || 0) + 1; }
    var ready = [], imageResults = Object.create(null);
    try {
      for (var j = 0; j < targets.length; j++) {
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
        coverStatus('匹配封面 ' + (j + 1) + '/' + targets.length + '…');
        var t = targets[j], out;
        try { out = await coverResolve(t.title, name, lookup); }
        catch (e) { if (e.name === 'AbortError') throw e; failed++; countStage(e.stage); lastError = e.message; continue; }
        if (!out.match) {
          if (out.reason === 'error') {
            failed++; countStage(out.error && out.error.stage);
            if (out.error) lastError = (out.error.stage ? stageLabel(out.error.stage) + '：' : '') + out.error.message;
          } else skipped++;
          continue;
        }
        if (!(out.match.pic in imageResults)) {
          try { imageResults[out.match.pic] = await probeCoverImage(out.match.pic, signal); }
          catch (e) { if (e.name === 'AbortError') throw e; imageResults[out.match.pic] = false; }
        }
        if (!imageResults[out.match.pic]) { failed++; countStage('image'); continue; }
        ready.push({ id: t.id, match: out.match, artists: out.artists });
      }
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      job.saving = true;
      $('coverCloseBtn').disabled = true;
      // 匹配期间可能切换/删除歌单；提交前重新确认原歌单仍有该曲目，不影响其他歌单。
      var currentIds = coverTargets(listId, false).map(function (t) { return t.id; }), at = Date.now();
      ready.forEach(function (r) {
        if (currentIds.indexOf(r.id) < 0) { skipped++; return; }
        snapshots = snapshots.concat(applyCoverMatch(r.id, r.match, r.artists, at)); changed++;
      });
      if (changed) {
        renderQueue(); renderTrack();
        var saved = await savePlaylist();
        if (!saved || !saved.ok) throw new Error('保存失败，已恢复原封面');
      }
      var remaining = coverTargets(listId, false).length;
      var summary = '已补全 ' + changed + ' 首，还有 ' + remaining + ' 首未补全。';
      if (failed) {
        var stages = Object.keys(failedStages).map(function (st) { return (stageLabel(st) || '其他') + ' ' + failedStages[st]; }).join('、');
        summary += '其中 ' + failed + ' 首请求失败' + (lastError ? '（' + lastError + '）' : '') + (stages ? '；阶段：' + stages : '') + '，可稍后重试。';
      }
      if (skipped) summary += (failed ? '，' : '其中 ') + skipped + ' 首未匹配。';
      if (remaining) summary += '可点击歌曲后的「⋯」→「获取此曲封面」单独补充。';
      else if (changed) summary += '本歌单封面已齐。';
      coverStatus(summary);
      toast('封面补全完成：' + changed + ' 首' + (remaining ? '，' + remaining + ' 首待补' : ''));
    } catch (e) {
      if (snapshots.length) rollbackCovers(snapshots);
      coverStatus(e.name === 'AbortError' ? '已停止；未提交本次匹配，原封面保留。' : '补全未完成：' + e.message + '。原封面保留。');
    } finally { if (coverJob === job) coverJob = null; coverPanelBusy(false); }
  }
  function startCoverFill() {
    if (coverMode === 'single') return startSingleCoverFill();
    if (coverMode === 'enrich') return startEnrich();
    return startBatchCoverFill();
  }
  function coverRestoreTargets(listId, uid) {
    var seen = Object.create(null);
    return state.tracks.filter(function (t) {
      var m = t.raw.coverMatch, base = t.raw.coverBasePic || (m && m.originalPic);
      if (t.list !== listId || t.detached || (uid && t.uid !== uid) || seen[t.id] || !m || typeof base !== 'string') return false;
      seen[t.id] = true;
      return true;
    });
  }
  async function restoreCovers(listId, uid) {
    if (coverJob) return;
    listId = listId || coverListId || state.activeList;
    var ids = coverRestoreTargets(listId, uid).map(function (t) { return t.id; });
    if (!ids.length) { coverStatus(uid ? '此曲没有可恢复的原封面。' : '没有可恢复的原封面。'); return; }
    var snapshots = [], job = { saving: true }; coverJob = job; coverPanelBusy(true); $('coverCloseBtn').disabled = true;
    state.tracks.forEach(function (t) {
      var m = t.raw.coverMatch, base = t.raw.coverBasePic || (m && m.originalPic);
      if (ids.indexOf(t.id) < 0 || typeof base !== 'string') return;
      snapshots.push({ uid: t.uid, pic: t.pic, metadata: m,
        basePresent: Object.prototype.hasOwnProperty.call(t.raw, 'coverBasePic'), base: t.raw.coverBasePic });
      t.pic = t.raw.pic = base; delete t.raw.coverMatch; delete t.raw.coverBasePic;
    });
    renderQueue(); renderTrack();
    try {
      var saved = await savePlaylist();
      if (!saved || !saved.ok) throw new Error('保存失败');
      coverStatus('已恢复 ' + ids.length + ' 首原封面，其他列表副本已同步。'); toast('已恢复原封面');
    } catch (e) { rollbackCovers(snapshots); coverStatus('恢复失败，请稍后重试。'); }
    finally { coverJob = null; coverPanelBusy(false); }
  }
  /* ---------- 统一整理事务 ---------- */
  var enrichSingleUid = '';
  function enrichSnapshot(t) {
    var raw = {}, keys = ['album', 'albumId', 'songId', 'catalogMatch', 'catalogLyric', 'catalogBackup', 'pic', 'coverMatch', 'coverBasePic'];
    keys.forEach(function (k) { raw[k] = { present: Object.prototype.hasOwnProperty.call(t.raw || {}, k), value: t.raw ? t.raw[k] : undefined }; });
    return { track: t, uid: t.uid, list: t.list, title: t.title, author: t.author, artist: t.artist, pic: t.pic, raw: raw };
  }
  function enrichTx() { return { snaps: [], writes: [], seen: Object.create(null) }; }
  function enrichTxSnap(tx, t) {
    if (!t || tx.seen[t.uid]) return;
    tx.seen[t.uid] = 1; tx.snaps.push(enrichSnapshot(t));
  }
  function enrichTxWrite(tx, t, field, value) {
    var last = null;
    for (var i = tx.writes.length - 1; i >= 0; i--) {
      var w = tx.writes[i];
      if (w.uid === t.uid && w.list === t.list && w.field === field && !w.rawKey) { last = w; break; }
    }
    if (last) last.value = value;
    else tx.writes.push({ uid: t.uid, list: t.list, field: field, value: value,
      had: Object.prototype.hasOwnProperty.call(t, field), prev: t[field] });
    t[field] = value;
  }
  function enrichTxRaw(tx, t, key, value) {
    if (!t.raw) t.raw = {};
    var last = null;
    for (var i = tx.writes.length - 1; i >= 0; i--) {
      var w = tx.writes[i];
      if (w.uid === t.uid && w.list === t.list && w.rawKey === key) { last = w; break; }
    }
    if (last) last.value = value;
    else tx.writes.push({ uid: t.uid, list: t.list, rawKey: key, value: value,
      had: Object.prototype.hasOwnProperty.call(t.raw, key), prev: t.raw[key] });
    if (value === undefined) delete t.raw[key]; else t.raw[key] = value;
  }
  function enrichSame(a, b) {
    if (a === b) return true;
    try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; }
  }
  function enrichTrackByWrite(w) {
    return state.tracks.find(function (t) { return t.uid === w.uid && t.list === w.list && !t.detached; });
  }
  function enrichTxRollback(tx) {
    if (!tx) return;
    for (var i = tx.writes.length - 1; i >= 0; i--) {
      var w = tx.writes[i], t = enrichTrackByWrite(w);
      if (!t) continue;
      if (w.rawKey) {
        var has = Object.prototype.hasOwnProperty.call(t.raw || {}, w.rawKey);
        if (w.value === undefined ? !has : enrichSame(t.raw[w.rawKey], w.value)) {
          if (w.had) t.raw[w.rawKey] = w.prev; else delete t.raw[w.rawKey];
        }
      } else if (enrichSame(t[w.field], w.value)) {
        if (w.had) t[w.field] = w.prev; else delete t[w.field];
      }
    }
  }
  function enrichTxCanCommit(tx, targets, listId) {
    for (var i = 0; i < targets.length; i++) {
      var target = targets[i];
      if (!state.tracks.some(function (x) { return x.uid === target.uid && x.list === listId && !x.detached; })) return false;
    }
    for (var j = 0; j < tx.writes.length; j++) {
      var w = tx.writes[j], t = enrichTrackByWrite(w);
      if (!t) return false;
      if (w.rawKey) {
        var has = Object.prototype.hasOwnProperty.call(t.raw || {}, w.rawKey);
        if (w.value === undefined ? has : (!has || !enrichSame(t.raw[w.rawKey], w.value))) return false;
      } else if (!Object.prototype.hasOwnProperty.call(t, w.field) || !enrichSame(t[w.field], w.value)) return false;
    }
    return true;
  }
  function enrichAbortError() { return new DOMException('Aborted', 'AbortError'); }
  function enrichWait(job, ms) {
    var signal = job.controller.signal;
    return new Promise(function (resolve, reject) {
      if (signal.aborted) { reject(enrichAbortError()); return; }
      var timer = setTimeout(done, Math.max(0, Number(ms) || 0));
      function cleanup() { clearTimeout(timer); signal.removeEventListener('abort', onAbort); }
      function done() { cleanup(); resolve(); }
      function onAbort() { cleanup(); reject(enrichAbortError()); }
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }
  function enrichJobAwait(job, promise) {
    var signal = job.controller.signal;
    if (signal.aborted) return Promise.reject(enrichAbortError());
    return new Promise(function (resolve, reject) {
      var settled = false;
      function cleanup() { signal.removeEventListener('abort', onAbort); }
      function onAbort() { if (settled) return; settled = true; cleanup(); reject(enrichAbortError()); }
      signal.addEventListener('abort', onAbort, { once: true });
      Promise.resolve(promise).then(function (v) {
        if (settled) return; settled = true; cleanup(); resolve(v);
      }, function (e) {
        if (settled) return; settled = true; cleanup(); reject(e);
      });
    });
  }
  function enrichRetryMs(body) {
    var v = body && (body.retryAfterMs != null ? body.retryAfterMs : body.retry_after_ms);
    if (v == null && body && body.cooldown && typeof body.cooldown === 'object') v = body.cooldown.retryAfterMs;
    var n = Number(v);
    return isFinite(n) && n > 0 ? n : 60000;
  }
  function enrichRequest(job, stage, request) {
    function attempt() {
      if (job.controller.signal.aborted) return Promise.reject(enrichAbortError());
      return Promise.resolve().then(request).then(function (res) {
        var body = res && res.body, status = Number(res && res.status) || 0;
        if (!body && res && typeof res.text === 'string') {
          try { body = res.text ? JSON.parse(res.text) : null; } catch (parseErr) { body = null; }
          if (body) res.body = body;
        }
        var code = Number(body && body.code) || status;
        // 领域“无词”是正常结果，不是请求异常；仅在服务明确标记时放行。
        if (body && body.noLyric === true) return res;
        if (body && body.requiresVerification === true) {
          var ve = new Error((body.upstreamMessage || body.error || '上游要求账号验证'));
          ve.code = Number(body.code) || status; ve.stage = body.stage || stage;
          ve.requiresVerification = true; ve.nonRetryable = true;
          ve.upstreamMessage = body.upstreamMessage || body.error || ve.message;
          job.protectedStop = true; job.verification = { code: ve.code, message: ve.upstreamMessage, stage: ve.stage };
          throw ve;
        }
        if (status === 405 || status === 429 || code === 405 || code === 429 || (body && body.cooldown === true)) {
          var e = new Error('上游暂时拒绝请求（HTTP ' + code + '）');
          e.cooldown = true; e.code = code; e.stage = (body && body.stage) || stage;
          e.retryAfterMs = enrichRetryMs(body); throw e;
        }
        if (!res || !res.ok || (body && body.ok === false)) {
          var be = new Error((body && body.error) || '请求失败（HTTP ' + status + '）');
          be.code = code; be.stage = (body && body.stage) || stage; throw be;
        }
        return res;
      });
    }
    return attempt().catch(function (e) {
      if (!e || !e.cooldown) throw e;
      if (job.cooldownUsed) { job.protectedStop = true; throw e; }
      job.cooldownUsed = true; job.stage = 'cooldown';
      coverStatus('上游暂拒（HTTP ' + e.code + '，' + (e.stage || stage) + '）；冷却等待 ' + Math.max(1, Math.round(e.retryAfterMs / 1000)) + ' 秒，仅一次恢复，可停止。');
      return enrichWait(job, e.retryAfterMs).then(attempt).catch(function (e2) {
        if (e2 && e2.cooldown) job.protectedStop = true;
        throw e2;
      });
    });
  }
  function enrichRecordFailure(job, err, stage) {
    job.requestErrors = (job.requestErrors || 0) + 1;
    var st = (err && err.stage) || stage || 'request';
    job.failedStages[st] = (job.failedStages[st] || 0) + 1;
    var code = err && err.code ? String(err.code) : 'ERR';
    job.failedCodes[st + '/' + code] = (job.failedCodes[st + '/' + code] || 0) + 1;
  }
  function enrichCall(job, stage, request) {
    return enrichJobAwait(job, enrichRequest(job, stage, request)).catch(function (e) {
      if (e && e.name === 'AbortError') throw e;
      if (e && e.requiresVerification) {
        job.protectedStop = true;
        job.verification = job.verification || { code: e.code, message: e.upstreamMessage || e.message, stage: e.stage || stage };
        enrichRecordFailure(job, e, stage); throw e;
      }
      if (e && e.cooldown && job.protectedStop) { enrichRecordFailure(job, e, stage); throw e; }
      enrichRecordFailure(job, e, stage);
      return null;
    });
  }
  function enrichCoverPreflight(job, url) {
    return enrichCall(job, 'cover', function () {
      return apiFetch(url, { cache: 'no-store', signal: job.controller.signal }).then(function (r) {
        return r.text().then(function (txt) {
          var body = null; try { body = txt ? JSON.parse(txt) : null; } catch (e) { body = null; }
          return { ok: r.ok, status: r.status, body: body };
        });
      });
    });
  }
  function enrichResolveFallback(job, title, name) {
    var lookup = function (query) {
      return enrichCall(job, 'match', function () {
        return apiJson(ENDPOINT.coverCatalog + '?' + new URLSearchParams(query), { cache: 'no-store', signal: job.controller.signal });
      }).then(function (res) {
        if (!res || !res.body || !res.body.ok) {
          var e = new Error((res && res.body && res.body.error) || '封面查询失败');
          e.status = res && res.status; e.code = (res && res.body && res.body.code) || e.status;
          e.stage = query.kind; throw e;
        }
        return res.body;
      });
    };
    return coverResolve(title, name, lookup);
  }
  function enrichSummary(job, info, cover, lyric, noLyric, unmatched, unprocessed) {
    var parts = ['标准信息 ' + info + ' 首', '封面 ' + cover + ' 首', '歌词 ' + lyric + ' 首'];
    if (noLyric) parts.push('无词 ' + noLyric + ' 首');
    if (unmatched) parts.push('未匹配 ' + unmatched + ' 首');
    if (job.deferred) parts.push('待处理 ' + job.deferred + ' 首（可用整理此曲继续）');
    if (unprocessed) parts.push('未处理 ' + unprocessed + ' 首');
    if (job.requestErrors) {
      var stages = Object.keys(job.failedStages).map(function (s) { return s + ' ' + job.failedStages[s]; }).join('、');
      var codes = Object.keys(job.failedCodes).join('、');
      parts.push('请求异常 ' + job.requestErrors + ' 次' + (stages ? '（' + stages + '；' + codes + '）' : ''));
    }
    return parts.join('；') + '。';
  }

  async function openEnrichPanel(listId, uid, force) {
    if (matchSaving || editSaving) { toast('匹配正在保存，请稍后再试'); return; }
    if (coverJob) { placePop(coverPanel, $('importBtn')); return; }
    if (singleCoverBusy) { toast('单曲封面正在获取，请稍后再试'); return; }
    if (coverPickBusy || (coverPickPanel && !coverPickPanel.hidden)) { toast('请先取消或完成封面选择'); return; }
    closePops(); coverPanelMode('enrich'); coverSingleUid = ''; enrichSingleUid = uid || ''; enrichForce = !!force; coverListId = listId || state.activeList;
    var list = findList(coverListId), single = enrichSingleUid ? trackByUid(enrichSingleUid) : null;
    var ts = state.tracks.filter(function (t) { return (!enrichSingleUid || t.uid === enrichSingleUid) && t.list === coverListId && !t.detached && t.id.indexOf('bilibili:') === 0; });
    // B站 author 是 UP 主，不能当歌手预填；只复用官方身份或歌单线索。
    var guess = single ? singleCoverName(single) : (guessCoverArtist(list && list.name) || '');
    $('coverTitle').textContent = single ? '整理此曲 · ' + single.title : '整理歌单 · ' + ((list && list.name) || defaultListName(coverListId));
    $('coverSongRow').hidden = !single; $('coverSongLabel').hidden = !single;
    if (single) $('coverSongLabel').textContent = '歌名（重新识别用，最终采用官方名）';
    $('coverSong').value = single ? single.title : '';
    // 猜测只作为占位提示，不能伪装成用户明确填写；明确输入才启用指定歌手优先。
    $('coverArtist').value = '';
    $('coverArtist').placeholder = guess ? '可留空；线索：' + guess : '填写指定歌手';
    coverPanelBusy(false);
    coverStatus((single ? '重新识别此曲的官方参考，信息/默认图/自动词共用；原信息会备份，同 id 副本同步。' : '逐曲识别官方参考；填写指定歌手时优先且不跨歌手，留空才逐曲混合。信息/默认图/自动词共用，每份副本备份原信息，不改播放地址、id/顺序。' + (ts.length ? '' : '本歌单没有 B站曲目。')));
    placePop(coverPanel, $('importBtn')); $('coverArtist').focus();
  }

  /* ---------- 更换参考匹配 / 手动显示信息（不改身份与歌词） ---------- */
  var matchTargetUid = '', matchSeq = 0, matchCandidates = [], matchSelected = null, matchBusy = false, matchSaving = false, matchController = null;
  var editTargetUid = '', editSaving = false;
  function refDurationText(d) { return Number(d) > 0 ? fmtTime(Number(d)) : '时长未知'; }
  function referenceSummary(t) {
    if (!t) return '';
    var m = t.raw && t.raw.catalogMatch, d = referenceTrackDuration(t);
    if (!m || m.provider !== 'netease' || !Number(m.songId)) return (t.raw && t.raw.catalogPending ? '待确认（指定歌手 ' + (t.raw.catalogPending.artist || '') + '）；' : '参考：未绑定官方曲目；') + '音轨 ' + refDurationText(d);
    var album = (m && m.album) || (t.raw && t.raw.album) || '';
    return (t.raw && t.raw.catalogPending ? '待确认（指定歌手 ' + (t.raw.catalogPending.artist || '') + '）；' : '') + '参考：' + (m.title || t.title) + ' · ' + (m.artist || '未知歌手') +
      (album ? ' · ' + album : '') + '；官方 ' + refDurationText(m.duration) + '；音轨 ' + refDurationText(d);
  }
  function closeMatchPanel() {
    if (matchSaving) return;
    if (matchController) { try { matchController.abort(); } catch (e) {} }
    ++matchSeq; matchBusy = false; matchTargetUid = ''; matchCandidates = []; matchSelected = null;
    if (matchPop) matchPop.hidden = true;
  }
  function openMatchPanel(t) {
    if (!t || !matchPop) return;
    if (matchSaving || editSaving) { toast('匹配正在保存，请稍后再试'); return; }
    if (coverJob || singleCoverBusy || coverPickBusy || (coverPickPanel && !coverPickPanel.hidden)) { toast('封面任务进行中，请稍后再试'); return; }
    closePops(); ++matchSeq; matchTargetUid = t.uid; matchCandidates = []; matchSelected = null; matchBusy = false; matchSaving = false; matchController = null;
    var m = t.raw && t.raw.catalogMatch;
    $('matchTitle').textContent = '更换匹配 · ' + t.title;
    $('matchCurrent').textContent = referenceSummary(t);
    $('matchSong').value = (m && m.title) || t.title || '';
    $('matchArtist').value = (m && m.artist) || '';
    $('matchNote').textContent = '先搜索，再点候选；应用后信息、默认图、自动词共用这条参考。';
    $('matchList').textContent = ''; $('matchApplyBtn').disabled = true; $('matchCancelBtn').disabled = false; $('matchSearchBtn').disabled = false;
    matchPop.hidden = false; placePop(matchPop, $('importBtn'));
    $('matchSong').focus();
  }
  function matchVersionText(s) {
    var v = coverSong(s && s.title), detail = v.detail || '';
    return detail ? detail : '';
  }
  function renderMatchChoices() {
    var list = $('matchList'); list.textContent = '';
    matchCandidates.forEach(function (c) {
      var b = document.createElement('button'), title = document.createElement('span'), meta = document.createElement('span'), dur = document.createElement('span');
      b.type = 'button'; b.className = 'match-choice'; b.setAttribute('aria-pressed', matchSelected && Number(matchSelected.songId) === Number(c.songId) ? 'true' : 'false');
      title.className = 'match-choice-title'; title.textContent = c.title || '未命名';
      var tags = [], cur = matchTargetUid && trackByUid(matchTargetUid), cm = cur && cur.raw && cur.raw.catalogMatch;
      if (cm && Number(cm.songId) === Number(c.songId)) tags.push('当前参考');
      if (c._allowed === false) tags.push('超出时长容差');
      else if (c._allowed === true) tags.push('时长接近');
      if (matchVersionText(c)) tags.push(matchVersionText(c));
      if (tags.length) { title.appendChild(document.createTextNode(' ')); var tg = document.createElement('span'); tg.className = 'match-tag'; tg.textContent = tags.join(' · '); title.appendChild(tg); }
      meta.className = 'match-choice-meta';
      meta.textContent = ((c.artists || []).map(function (a) { return a.name; }).join(' / ') || '未知歌手') + (c.album ? ' · ' + c.album : '');
      dur.className = 'match-choice-dur';
      var trackDur = cur ? referenceTrackDuration(cur) : 0;
      var durTail = !trackDur ? ' · 音轨时长未知' : (c._delta == null ? ' · 官方时长未知' : ' · 差 ' + Math.round(c._delta) + ' 秒 / 容差 ' + Math.round(c._tolerance || 0) + ' 秒');
      dur.textContent = '官方 ' + refDurationText(c.duration) + durTail;
      b.appendChild(title); b.appendChild(meta); b.appendChild(dur);
      b.addEventListener('click', function () {
        matchSelected = c; renderMatchChoices();
        $('matchNote').textContent = '已选择「' + (c.title || '') + '」；应用后信息、默认图和自动词共用它。';
      });
      list.appendChild(b);
    });
    $('matchApplyBtn').disabled = !matchSelected || matchBusy || matchSaving;
  }

  async function searchMatchCandidates() {
    if (matchBusy || matchSaving || !matchTargetUid) return;
    var t = trackByUid(matchTargetUid), song = $('matchSong').value.trim(), artist = $('matchArtist').value.trim();
    if (!t) { closeMatchPanel(); return; }
    if (!song) { $('matchNote').textContent = '请先填写歌名。'; $('matchSong').focus(); return; }
    var seq = ++matchSeq, controller = new AbortController(); matchController = controller; matchBusy = true;
    $('matchSearchBtn').disabled = true; $('matchApplyBtn').disabled = true; $('matchCancelBtn').disabled = false;
    $('matchNote').textContent = '搜索官方候选…';
    try {
      var rr = await referenceResolve(song, artist, coverLookup(controller.signal), { duration: referenceTrackDuration(t), collectAll: false });
      if (seq !== matchSeq) return;
      matchCandidates = rr.candidates || [];
      matchSelected = (rr.match && matchCandidates.find(function (c) { return Number(c.songId) === Number(rr.match.songId); })) || matchCandidates[0] || null;
      renderMatchChoices();
      if (rr.reason === 'error') $('matchNote').textContent = '候选请求失败：' + (rr.error && rr.error.message ? rr.error.message : '接口异常') + '；可稍后重试。';
      else if (!matchCandidates.length) $('matchNote').textContent = '没有找到可用候选；可改歌名/歌手再搜。';
      else $('matchNote').textContent = '找到 ' + matchCandidates.length + ' 条候选；超差项仍可手动选用。';
    } catch (e) {
      if (seq === matchSeq) $('matchNote').textContent = e.name === 'AbortError' ? '已取消搜索。' : '搜索失败：' + e.message;
    } finally {
      if (seq === matchSeq) { matchBusy = false; $('matchSearchBtn').disabled = false; renderMatchChoices(); }
    }
  }
  async function applyMatchChoice() {
    if (matchBusy || matchSaving || !matchTargetUid || !matchSelected) return;
    var t = trackByUid(matchTargetUid); if (!t) { closeMatchPanel(); return; }
    var selected = matchSelected, job = { controller: new AbortController(), saving: false, mode: 'match', stage: 'match',
      cooldownUsed: false, protectedStop: false, requestErrors: 0, failedStages: {}, failedCodes: {}, noLyric: 0, unmatched: 0, deferred: 0, processed: 0, standard: 0, cover: 0, coverFailed: 0, lyric: 0 };
    matchController = job.controller; matchBusy = true; matchSaving = true;
    $('matchSearchBtn').disabled = true; $('matchApplyBtn').disabled = true; $('matchCancelBtn').disabled = true;
    $('matchNote').textContent = '正在应用匹配…';
    var tx = enrichTx(), match = {}; for (var k in selected) match[k] = selected[k];
    var coverChanged = false, lyricChanged = false;
    try {
      try {
        var album = await enrichCall(job, 'album', function () { return coverData({ kind: 'album', id: selected.albumId }, job.controller.signal); });
        var hit = album && (album.tracks || []).find(function (s) { return Number(s.songId) === Number(selected.songId); });
        if (hit) { for (var hk in hit) match[hk] = hit[hk]; match.albumId = selected.albumId; match.album = hit.album || selected.album; match.duration = coverDuration(hit) || selected.duration; }
      } catch (e) {
        // 账号验证/冷却保护不能被手动入口吞掉后继续请求图片和歌词。
        if (e.name === 'AbortError' || e.requiresVerification || e.cooldown) throw e;
      }
      if (!match.artists || !match.artists.length) match.artists = selected.artists || [];
      if (!match.artists.length) throw new Error('候选缺少歌手信息');
      if (match.albumId) match.pic = ENDPOINT.catalogCover + '?albumId=' + encodeURIComponent(match.albumId);
      enrichApplyReference(tx, t, match, match.artists);
      if (match.pic) {
        var pre = await enrichCoverPreflight(job, match.pic);
        if (pre && pre.ok) {
          try {
            if (await enrichJobAwait(job, probeCoverImage(match.pic, job.controller.signal))) coverChanged = applyDefaultCover(t.id, match, match.artists, Date.now(), tx).length > 0;
          } catch (e) { if (e.name === 'AbortError' || e.requiresVerification || e.cooldown) throw e; }
        }
      }
      lyricChanged = await enrichApplyLyric(tx, job, t, match);
      if (!enrichTxCanCommit(tx, [t], t.list)) throw new Error('目标已变化，未提交本次匹配');
      job.saving = true; renderQueue(); renderTrack();
      var saved = await savePlaylist();
      if (!saved || !saved.ok) throw new Error('保存失败');
      if (t.uid === state.currentUid) loadLyrics(t);
      var doneNote = '匹配已更新';
      if (!coverChanged && match.pic) doneNote += '；默认封面未更新，保留原图';
      if (t.raw && t.raw.lyricMatch) doneNote += '；手动歌词保留';
      else if (!lyricChanged) doneNote += '；自动歌词未取到';
      matchSaving = false; matchBusy = false; closeMatchPanel(); toast(doneNote);
    } catch (e) {
      enrichTxRollback(tx); renderQueue(); renderTrack();
      matchSaving = false; matchBusy = false;
      if (matchPop && !matchPop.hidden) {
        $('matchNote').textContent = e.name === 'AbortError' ? '已取消，原匹配保留。' : '应用失败：' + e.message + '；原匹配保留。';
        $('matchSearchBtn').disabled = false; $('matchCancelBtn').disabled = false; renderMatchChoices();
      }
    }
  }
  function closeEditPanel() {
    if (editSaving) return;
    editTargetUid = ''; if (editPop) editPop.hidden = true;
  }
  function openEditPanel(t) {
    if (!t || !editPop) return;
    if (matchSaving || editSaving) { toast('匹配正在保存，请稍后再试'); return; }
    if (coverJob || singleCoverBusy || coverPickBusy || (coverPickPanel && !coverPickPanel.hidden)) { toast('封面任务进行中，请稍后再试'); return; }
    closePops(); editTargetUid = t.uid; editSaving = false;
    $('editTitle').textContent = '编辑显示信息 · ' + t.title;
    $('editSong').value = t.title || '';
    $('editArtist').value = t.author || '';
    $('editAlbum').value = (t.raw && (t.raw.album || (t.raw.catalogMatch && t.raw.catalogMatch.album))) || '';
    $('editNote').textContent = '只改当前副本的显示；不更换参考身份、封面或歌词。';
    $('editSaveBtn').disabled = false; $('editCancelBtn').disabled = false;
    editPop.hidden = false; placePop(editPop, $('importBtn')); $('editSong').focus();
  }
  async function saveEditPanel() {
    if (editSaving || !editTargetUid) return;
    var t = trackByUid(editTargetUid); if (!t) { closeEditPanel(); return; }
    var title = $('editSong').value.trim(), author = $('editArtist').value.trim(), album = $('editAlbum').value.trim();
    if (!title) { $('editNote').textContent = '歌名不能为空。'; $('editSong').focus(); return; }
    editSaving = true; $('editSaveBtn').disabled = true; $('editCancelBtn').disabled = true; $('editNote').textContent = '正在保存…';
    var tx = enrichTx();
    try {
      enrichEnsureBackup(tx, t);
      enrichTxWrite(tx, t, 'title', title);
      enrichTxWrite(tx, t, 'author', author);
      enrichTxWrite(tx, t, 'artist', author);
      enrichTxRaw(tx, t, 'album', album || undefined);
      renderQueue(); renderTrack();
      var saved = await savePlaylist();
      if (!saved || !saved.ok) throw new Error('保存失败');
      editSaving = false; closeEditPanel(); toast('显示信息已保存');
    } catch (e) {
      enrichTxRollback(tx); renderQueue(); renderTrack();
      editSaving = false; $('editSaveBtn').disabled = false; $('editCancelBtn').disabled = false;
      $('editNote').textContent = '保存失败：' + e.message + '；已回滚。';
    }
  }

  /* ---------- 编辑歌曲：显示信息/参考/封面/歌词草稿，一次保存 ---------- */
  function songEditNote(msg, err) {
    var el = $('songEditNote'); if (!el) return;
    el.textContent = msg || ''; el.classList.toggle('is-err', !!err);
  }
  function songEditCoverNote(msg) { var el = $('songEditCoverNote'); if (el) el.textContent = msg || ''; }
  function songEditArtistText(artists) { return (artists || []).map(function (a) { return a.name; }).join(' / '); }
  function closeSongEditor() {
    if (songEditSaving) return;
    if (songEditController) { try { songEditController.abort(); } catch (e) {} }
    ++songEditSeq; ++songEditLoadSeq; songEditBusy = false; songEditTargetUid = '';
    songEditRef = null; songEditCandidates = []; songEditCovers = []; songEditCover = null; songEditDefaultCover = null; songEditIdentity = null;
    songEditAttempted = false; songEditAttemptFailed = false; songEditAttemptReason = ''; songEditAttemptArtist = ''; songEditCoverDirty = false; songEditRestoreInfoDraft = false; songEditRestoreCoverDraft = false;
    if (songEditPop) songEditPop.hidden = true;
  }
  function songEditCurrent(t) {
    var m = t && t.raw && t.raw.catalogMatch;
    if (!m || m.provider !== 'netease' || !Number(m.songId)) return '当前：未绑定官方参考';
    var album = (t.raw && t.raw.album) || m.album || '';
    return '当前参考：' + (m.title || t.title) + ' · ' + (m.artist || '未知歌手') + (album ? ' · ' + album : '');
  }
  function songEditLyric(t) {
    if (t.raw && t.raw.lyricMatch) return '手动歌词：' + (t.raw.lyricMatch.title || t.raw.lyricMatch.song || '已绑定') + '（手工绑定与偏移不会被覆盖）';
    var auto = catalogLyricOf(t);
    return auto ? '自动歌词：songId ' + auto.songId : '暂无自动歌词；可保存参考后重试，或手动匹配。';
  }
  async function loadSongEditorCovers(ref) {
    if (!songEditTargetUid || songEditSaving) return;
    var t = trackByUid(songEditTargetUid); if (!t) return;
    var seq = ++songEditLoadSeq, controller = new AbortController();
    if (songEditController) { try { songEditController.abort(); } catch (e) {} }
    songEditController = controller;
    songEditCoverNote(ref ? '正在读取参考的封面…' : '正在读取当前参考的封面…');
    try {
      var identity = ref
        ? { title: ref.title, songId: ref.songId, albumId: ref.albumId, artists: ref.artists || [], fallbackMatch: ref }
        : await coverChooserIdentity(t, coverLookup(controller.signal));
      if (seq !== songEditLoadSeq) return;
      if (!identity || !identity.artists || !identity.artists.length) {
        songEditIdentity = null; songEditCovers = []; songEditDefaultCover = null; songEditCover = null;
        renderSongEditCovers(); songEditCoverNote('没有可复用的官方身份；请先查找版本。');
        return;
      }
      var loaded = await coverChooserLoad(identity, t, coverLookup(controller.signal));
      if (seq !== songEditLoadSeq || songEditSaving) return;
      songEditIdentity = identity; songEditCovers = loaded.choices || []; songEditDefaultCover = loaded.defaultInfo || null;
      if (!songEditCoverDirty) songEditCover = ref ? (songEditDefaultCover || songEditCovers[0] || null) : (coverCurrentChoice(t, songEditCovers) || songEditDefaultCover || songEditCovers[0] || null);
      renderSongEditCovers();
      songEditCoverNote(songEditCovers.length ? '选择后只改草稿；保存时才应用封面。' : '没有找到同录音的其他专辑封面。');
    } catch (e) {
      if (seq !== songEditLoadSeq) return;
      songEditCoverNote(e.name === 'AbortError' ? '已取消读取。' : '封面候选读取失败：' + e.message);
    }
  }
  function renderSongEditCovers() {
    var list = $('songEditCovers'); if (!list) return;
    list.textContent = '';
    songEditCovers.forEach(function (c) {
      var b = document.createElement('button'), art = document.createElement('span'), img = document.createElement('img'), copy = document.createElement('span'), name = document.createElement('span'), meta = document.createElement('span');
      b.type = 'button'; b.className = 'cover-choice'; b.setAttribute('aria-pressed', songEditCover && Number(songEditCover.albumId) === Number(c.albumId) ? 'true' : 'false');
      art.className = 'cover-choice-art'; img.loading = 'lazy'; img.alt = ''; img.src = withSession(coverThumb(c.pic)); img.onerror = function () { img.hidden = true; };
      copy.className = 'cover-choice-copy'; name.className = 'cover-choice-album'; name.textContent = c.album || '未命名专辑';
      meta.className = 'cover-choice-meta';
      var tags = [];
      if (songEditIdentity && Number(c.albumId) === Number(songEditIdentity.albumId)) tags.push('默认专辑');
      if (songEditRef && Number(c.albumId) === Number(songEditRef.albumId)) tags.push('参考默认');
      meta.textContent = tags.length ? tags.join(' · ') : '同录音专辑';
      art.appendChild(img); copy.appendChild(name); copy.appendChild(meta); b.appendChild(art); b.appendChild(copy); b.appendChild(document.createElement('span'));
      b.addEventListener('click', function () {
        if (songEditSaving) return;
        songEditCover = c; songEditCoverDirty = true; songEditRestoreCoverDraft = false; renderSongEditCovers();
        songEditCoverNote('已选择「' + (c.album || '未命名专辑') + '」；保存时才应用。');
      });
      list.appendChild(b);
    });
  }

  function renderSongEditCandidates() {
    var list = $('songEditCandidates'); if (!list) return;
    list.textContent = '';
    var t = trackByUid(songEditTargetUid), current = t && t.raw && t.raw.catalogMatch;
    songEditCandidates.forEach(function (c) {
      var b = document.createElement('button'), title = document.createElement('span'), meta = document.createElement('span'), dur = document.createElement('span');
      b.type = 'button'; b.className = 'match-choice'; b.setAttribute('aria-pressed', songEditRef && Number(songEditRef.songId) === Number(c.songId) ? 'true' : 'false');
      title.className = 'match-choice-title'; title.textContent = c.title || '未命名';
      var tags = [];
      if (current && Number(current.songId) === Number(c.songId)) tags.push('当前参考');
      if (c._allowed === false) tags.push('超出时长容差');
      else if (c._allowed === true) tags.push('时长接近');
      var version = coverSong(c.title).detail || ''; if (version) tags.push(version);
      if (tags.length) { var tag = document.createElement('span'); tag.className = 'match-tag'; tag.textContent = tags.join(' · '); title.appendChild(document.createTextNode(' ')); title.appendChild(tag); }
      meta.className = 'match-choice-meta'; meta.textContent = songEditArtistText(c.artists) + (c.album ? ' · ' + c.album : '');
      dur.className = 'match-choice-dur';
      var trackDur = t ? referenceTrackDuration(t) : 0;
      var tail = !trackDur ? ' · 音轨时长未知' : (c._delta == null ? ' · 官方时长未知' : ' · 差 ' + Math.round(c._delta) + ' 秒 / 容差 ' + Math.round(c._tolerance || 0) + ' 秒');
      dur.textContent = '官方 ' + refDurationText(c.duration) + tail;
      b.appendChild(title); b.appendChild(meta); b.appendChild(dur);
      b.addEventListener('click', function () {
        if (songEditSaving) return;
        songEditRef = c; songEditCoverDirty = false; songEditCover = null; songEditRestoreInfoDraft = false; songEditRestoreCoverDraft = false; songEditCovers = []; songEditDefaultCover = null; songEditIdentity = null; renderSongEditCovers();
        $('songEditName').value = c.title || $('songEditName').value;
        $('songEditArtist').value = songEditArtistText(c.artists);
        $('songEditAlbum').value = c.album || '';
        $('songEditSearchArtist').value = songEditArtistText(c.artists);
        renderSongEditCandidates(); songEditNote('已预览「' + (c.title || '') + '」；保存后信息/默认图/自动词共用它。');
        loadSongEditorCovers(c);
      });
      list.appendChild(b);
    });
  }
  async function searchSongEditorReferences() {
    if (!songEditTargetUid || songEditBusy || songEditSaving) return;
    var t = trackByUid(songEditTargetUid), title = $('songEditName').value.trim(), artist = $('songEditSearchArtist').value.trim();
    if (!t) { closeSongEditor(); return; }
    if (!title) { songEditNote('请先填写歌名。', true); $('songEditName').focus(); return; }
    songEditAttempted = true; songEditAttemptFailed = false; songEditAttemptReason = ''; songEditAttemptArtist = artist;
    songEditBusy = true; $('songEditSearchBtn').disabled = true; $('songEditSave').disabled = true;
    var seq = ++songEditSeq, controller = new AbortController(); songEditController = controller;
    songEditNote('正在查找版本…');
    try {
      var rr = await referenceResolve(title, artist, coverLookup(controller.signal), { duration: referenceTrackDuration(t), collectAll: false, requireArtist: !!artist });
      if (seq !== songEditSeq) return;
      songEditCandidates = rr.candidates || [];
      songEditRef = null;
      songEditAttemptFailed = !!artist && !rr.match;
      songEditAttemptReason = rr.reason || '';
      renderSongEditCandidates();
      if (rr.reason === 'artist') songEditNote('指定歌手身份不明确；保存时会保留原样并标待确认。', true);
      else if (rr.reason === 'duration') songEditNote('指定歌手的版本都超出时长容差；可手动选择候选，或保存后标待确认。', true);
      else if (rr.reason === 'error') songEditNote('候选请求失败：' + (rr.error && rr.error.message ? rr.error.message : '接口异常') + '；未自动改参考。', true);
      else if (!songEditCandidates.length) songEditNote('没有找到可用候选；保存时会保留原样。', true);
      else songEditNote('找到 ' + songEditCandidates.length + ' 条候选；点一条预览，保存才提交。');
    } catch (e) {
      if (seq === songEditSeq) songEditNote(e.name === 'AbortError' ? '已取消查找。' : '查找失败：' + e.message, true);
    } finally {
      if (seq === songEditSeq) { songEditBusy = false; $('songEditSearchBtn').disabled = false; $('songEditSave').disabled = !!songEditSaving; }
    }
  }
  function openSongEditor(t) {
    if (!t || !songEditPop) return;
    if (songEditSaving || matchSaving || editSaving) { toast('匹配正在保存，请稍后再试'); return; }
    if (coverJob || singleCoverBusy || coverPickBusy || (coverPickPanel && !coverPickPanel.hidden)) { toast('封面任务进行中，请稍后再试'); return; }
    closePops(); ++songEditSeq; ++songEditLoadSeq; songEditTargetUid = t.uid; songEditRef = null; songEditCandidates = []; songEditCovers = []; songEditCover = null; songEditDefaultCover = null; songEditIdentity = null; songEditCoverDirty = false; songEditRestoreInfoDraft = false; songEditRestoreCoverDraft = false; songEditAttempted = false; songEditAttemptFailed = false; songEditAttemptReason = ''; songEditAttemptArtist = ''; songEditBusy = false; songEditSaving = false;
    $('songEditTitle').textContent = '编辑歌曲 · ' + t.title;
    $('songEditTrack').textContent = t.title + (t.author ? ' · ' + t.author : '');
    $('songEditName').value = t.title || '';
    $('songEditArtist').value = t.author || (t.raw && t.raw.catalogMatch && t.raw.catalogMatch.artist) || '';
    $('songEditAlbum').value = (t.raw && (t.raw.album || (t.raw.catalogMatch && t.raw.catalogMatch.album))) || '';
    var pendingArtist = (t.raw && t.raw.catalogPending && t.raw.catalogPending.artist) || '';
    $('songEditSearchArtist').value = pendingArtist || (t.raw && t.raw.catalogMatch && t.raw.catalogMatch.artist) || '';
    $('songEditSearchArtist').placeholder = '指定歌手或留空；当前显示：' + ($('songEditArtist').value || '未知');
    $('songEditRef').textContent = songEditCurrent(t);
    $('songEditLyric').textContent = songEditLyric(t);
    $('songEditPending').hidden = !(t.raw && t.raw.catalogPending);
    $('songEditPending').textContent = (t.raw && t.raw.catalogPending) ? '待确认：指定歌手 ' + (t.raw.catalogPending.artist || '') + ' 暂无合适版本；保存不会自动换人。' : '';
    songEditNote('可直接改显示信息；查找版本后先预览，保存才提交。');
    songEditCoverNote('正在读取封面…'); $('songEditCandidates').textContent = ''; $('songEditCovers').textContent = '';
    ['songEditName', 'songEditArtist', 'songEditAlbum', 'songEditSearchArtist', 'songEditSearchBtn', 'songEditSave', 'songEditCancel', 'songEditRestoreInfo', 'songEditRestoreCover', 'songEditLyricBtn', 'songEditCopyArtist', 'songEditCoverReload'].forEach(function (id) { if ($(id)) $(id).disabled = false; });
    songEditPop.hidden = false; placePop(songEditPop, $('importBtn')); $('songEditName').focus();
    loadSongEditorCovers(null);
  }

  function songEditDirty() {
    if (!songEditTargetUid) return false;
    var t = trackByUid(songEditTargetUid); if (!t) return false;
    var oldAlbum = (t.raw && (t.raw.album || (t.raw.catalogMatch && t.raw.catalogMatch.album))) || '';
    return !!songEditRef || !!(songEditCoverDirty && songEditCover) || songEditRestoreInfoDraft || songEditRestoreCoverDraft ||
      $('songEditName').value.trim() !== t.title || $('songEditArtist').value.trim() !== (t.author || '') || $('songEditAlbum').value.trim() !== oldAlbum;
  }
  async function saveSongEditor() {
    if (songEditSaving || !songEditTargetUid) return;
    var t = trackByUid(songEditTargetUid); if (!t) { closeSongEditor(); return; }
    var name = $('songEditName').value.trim(), artist = $('songEditArtist').value.trim(), album = $('songEditAlbum').value.trim();
    if (!name) { songEditNote('歌名不能为空。', true); $('songEditName').focus(); return; }
    var ref = songEditRef, refArtists = ref && ref.artists ? ref.artists : [];
    var oldAlbum = (t.raw && (t.raw.album || (t.raw.catalogMatch && t.raw.catalogMatch.album))) || '';
    var displayChanged = name !== t.title || artist !== t.author || album !== oldAlbum;
    var pendingChanged = !!(songEditAttemptFailed && songEditAttemptArtist && !ref);
    var coverChoice = songEditCoverDirty ? songEditCover : null;
    if (!ref && !coverChoice && !displayChanged && !pendingChanged && !songEditRestoreInfoDraft && !songEditRestoreCoverDraft) { closeSongEditor(); return; }
    if (ref && !refArtists.length) { songEditNote('候选缺少完整歌手信息，未保存。', true); return; }
    songEditSaving = true; ++songEditLoadSeq; if (songEditController) { try { songEditController.abort(); } catch (e) {} }
    ['songEditName', 'songEditArtist', 'songEditAlbum', 'songEditSearchArtist', 'songEditSearchBtn', 'songEditSave', 'songEditCancel', 'songEditRestoreInfo', 'songEditRestoreCover', 'songEditLyricBtn', 'songEditCopyArtist', 'songEditCoverReload'].forEach(function (id) { if ($(id)) $(id).disabled = true; });
    var job = { controller: new AbortController(), saving: false, mode: 'editor', stage: 'match', cooldownUsed: false, protectedStop: false, requestErrors: 0, failedStages: {}, failedCodes: {}, noLyric: 0, unmatched: 0, deferred: 0, processed: 0, standard: 0, cover: 0, coverFailed: 0, lyric: 0 };
    var tx = enrichTx(), coverFailed = false, coverChanged = false, lyricChanged = false;
    try {
      if (ref) enrichApplyReference(tx, t, ref, refArtists);
      if (displayChanged) {
        enrichEnsureBackup(tx, t);
        enrichTxWrite(tx, t, 'title', name);
        enrichTxWrite(tx, t, 'author', artist);
        enrichTxWrite(tx, t, 'artist', artist);
        enrichTxRaw(tx, t, 'album', album || undefined);
      }
      if (pendingChanged) enrichMarkPending(tx, t, songEditAttemptArtist, songEditAttemptReason || 'artist');
      var restoredInfo = false, restoredCover = false;
      if (songEditRestoreInfoDraft) restoredInfo = enrichRestoreInfoTx(tx, t);
      var applyCover = songEditRestoreCoverDraft ? null : coverChoice;
      if (ref && !applyCover) applyCover = { albumId: ref.albumId, album: ref.album, title: ref.title, songId: ref.songId, pic: ref.pic };
      if (applyCover) {
        var coverArtists = ref ? refArtists : (songEditIdentity && songEditIdentity.artists ? songEditIdentity.artists : []);
        var pic = applyCover.pic;
        if (ref && Number(applyCover.albumId) === Number(ref.albumId)) pic = ENDPOINT.catalogCover + '?albumId=' + encodeURIComponent(ref.albumId);
        if (coverArtists.length && pic && await enrichJobAwait(job, probeCoverImage(pic, job.controller.signal))) {
          var defAlbumId = ref ? ref.albumId : (songEditIdentity && songEditIdentity.albumId);
          if (Number(applyCover.albumId) === Number(defAlbumId)) coverChanged = applyDefaultCover(t.id, { pic: pic }, coverArtists, Date.now(), tx).length > 0;
          else {
            var defInfo = ref ? { albumId: ref.albumId, album: ref.album, pic: ENDPOINT.catalogCover + '?albumId=' + encodeURIComponent(ref.albumId) } : (songEditDefaultCover || { pic: pic });
            coverChanged = applyAlternateCover(t.id, applyCover, coverArtists, defInfo, Date.now(), tx).length > 0;
          }
        } else coverFailed = true;
      }
      if (songEditRestoreCoverDraft) restoredCover = enrichRestoreCoverTx(tx, t);
      if (ref) lyricChanged = await enrichApplyLyric(tx, job, t, ref);
      if (!enrichTxCanCommit(tx, [t], t.list)) throw new Error('目标已变化，未提交本次编辑');
      job.saving = true; renderQueue(); renderTrack();
      var saved = await savePlaylist();
      if (!saved || !saved.ok) throw new Error('保存失败');
      if (ref && t.uid === state.currentUid) loadLyrics(t);
      var msg = '已保存';
      if (ref) msg += '；参考已更新';
      if (coverFailed) msg += '；封面未更新，保留原图';
      if (ref && t.raw && t.raw.lyricMatch) msg += '；手动歌词保留';
      else if (ref && !lyricChanged) msg += '；自动歌词未取到';
      if (pendingChanged) msg += '；已标待确认';
      if (restoredInfo) msg += '；原始信息已恢复';
      if (restoredCover) msg += '；原图已恢复';
      songEditSaving = false; closeSongEditor(); toast(msg);
    } catch (e) {
      enrichTxRollback(tx); renderQueue(); renderTrack();
      songEditSaving = false;
      if (songEditPop && !songEditPop.hidden) {
        songEditNote(e.name === 'AbortError' ? '已取消，原信息保留。' : '保存失败：' + e.message + '；已回滚。', true);
        ['songEditName', 'songEditArtist', 'songEditAlbum', 'songEditSearchArtist', 'songEditSearchBtn', 'songEditSave', 'songEditCancel', 'songEditRestoreInfo', 'songEditRestoreCover', 'songEditLyricBtn', 'songEditCopyArtist', 'songEditCoverReload'].forEach(function (id) { if ($(id)) $(id).disabled = false; });
      }
    }
  }

  function catalogArtistDict(index) {
    var dict = [];
    (index.albums || []).forEach(function (a) {
      (a.tracks || []).forEach(function (t) {
        var c = {}; for (var k in t) c[k] = t[k];
        c.album = a.name; c.albumType = a.type || ''; c.albumSize = a.size || 0;
        c.published = Number(a.published) || Number(c.published) || 0;
        c.pic = ENDPOINT.catalogCover + '?albumId=' + encodeURIComponent(a.id);
        dict.push(c);
      });
    });
    return dict;
  }

  function catalogRestoreInfo(listId, uid) {
    if (coverJob) return Promise.resolve({ ok: false, busy: true });
    listId = listId || coverListId || state.activeList;
    var tx = enrichTx(), count = 0;
    state.tracks.forEach(function (t) {
      if (t.list !== listId || t.detached || (uid && t.uid !== uid) || !t.raw || !t.raw.catalogBackup) return;
      var b = t.raw.catalogBackup;
      enrichTxSnap(tx, t); count++;
      if (Object.prototype.hasOwnProperty.call(b, 'name')) enrichTxWrite(tx, t, 'title', b.name || t.title);
      if (Object.prototype.hasOwnProperty.call(b, 'author')) enrichTxWrite(tx, t, 'author', b.author || '');
      if (Object.prototype.hasOwnProperty.call(b, 'artist')) enrichTxWrite(tx, t, 'artist', b.artist);
      if (b.hadAlbum === true) enrichTxRaw(tx, t, 'album', b.album);
      else if (b.hadAlbum === false) enrichTxRaw(tx, t, 'album', undefined);
      else if (Object.prototype.hasOwnProperty.call(b, 'album')) enrichTxRaw(tx, t, 'album', b.album || '');
      if (b.hadAlbumId === true) enrichTxRaw(tx, t, 'albumId', b.albumId);
      else if (b.hadAlbumId === false) enrichTxRaw(tx, t, 'albumId', undefined);
      else if (Object.prototype.hasOwnProperty.call(b, 'albumId')) enrichTxRaw(tx, t, 'albumId', b.albumId);
      if (b.hadSongId === true) enrichTxRaw(tx, t, 'songId', b.songId);
      else if (b.hadSongId === false) enrichTxRaw(tx, t, 'songId', undefined);
      else if (Object.prototype.hasOwnProperty.call(b, 'songId')) enrichTxRaw(tx, t, 'songId', b.songId);
    });
    if (!count) { coverStatus('没有可恢复的原始曲目信息。'); return Promise.resolve({ ok: false, empty: true }); }
    renderQueue(); renderTrack();
    coverJob = { saving: true, mode: 'enrich' }; coverPanelBusy(true);
    return savePlaylist().then(function (res) {
      if (!res || !res.ok) { enrichTxRollback(tx); renderQueue(); renderTrack(); coverStatus('恢复失败，已回滚。'); return { ok: false }; }
      coverStatus('已恢复原始歌名/歌手/专辑，封面和歌词绑定未动。'); toast('原始曲目信息已恢复'); return { ok: true, count: count };
    }).catch(function () {
      enrichTxRollback(tx); renderQueue(); renderTrack(); coverStatus('恢复失败，已回滚。'); return { ok: false };
    }).finally(function () { coverJob = null; coverPanelBusy(false); });
  }

  function enrichBindingUsable(t, singleMode, seedTitle, seedArtist) {
    var m = t.raw && t.raw.catalogMatch;
    if (!m || m.provider !== 'netease' || !Number(m.songId) || !Number(m.albumId)) return false;
    var boundTitle = m.title || t.title;
    if (seedTitle && seedTitle !== t.title && seedTitle !== boundTitle) return false;
    if (seedArtist) {
      // 旧绑定必须包含本次手填歌手；指定 A 时 A/B 合作绑定可复用，B 绑定不能复用。
      var typed = coverArtists(seedArtist), bound = coverArtists(m.artist || t.author || '');
      if (!typed.length || !typed.every(function (n) {
        return bound.some(function (b) { return coverKey(n) === coverKey(b); });
      })) return false;
    }
    return true;
  }
  function coverBoundFromAlbum(t, album) {
    var m = t.raw && t.raw.catalogMatch;
    if (!m || m.provider !== 'netease' || !Number(m.songId) || !Number(m.albumId)) return null;
    var expected = coverArtists(m.artist || t.author || ''), out = { title: m.title || t.title, songId: Number(m.songId), albumId: Number(m.albumId), album: t.raw.album || '',
      pic: '', duration: Number(m.duration) || 0, artists: [], boundArtistId: Number(m.artistId) || 0, bound: true }, hit = null;
    if (album && Array.isArray(album.tracks)) hit = album.tracks.find(function (s) { return Number(s.songId) === Number(m.songId); });
    if (hit) {
      out.title = hit.title || out.title; out.album = hit.album || out.album; out.duration = coverDuration(hit) || out.duration;
      // 仍走既有 albumId 持久图缓存；不直接使用搜索/专辑返回的原始 CDN 大图。
      if (hit.pic) out.pic = ENDPOINT.catalogCover + '?albumId=' + encodeURIComponent(m.albumId);
      out.artists = (hit.artists || []).filter(function (a) { return a && Number(a.id); });
    }
    if (!out.artists.length && Array.isArray(m.artists)) out.artists = m.artists.filter(function (a) { return a && Number(a.id); });
    var completeMeta = Array.isArray(m.artists) && m.artists.length >= expected.length && expected.length > 0;
    if (!out.artists.length && expected.length === 1 && Number(m.artistId)) {
      out.artists = [{ id: Number(m.artistId), name: expected[0] }]; completeMeta = true;
    }
    // 找不到对应官方曲目时，只有完整可信身份才允许保留；不能把首位歌手冒充合作全身份。
    if (!hit && !completeMeta) return null;
    if (out.artists.length < expected.length) return null;
    return out;
  }
  async function enrichBoundMatch(t, job, albumCache) {
    var m = t.raw.catalogMatch, key = String(m.albumId);
    if (!albumCache[key]) albumCache[key] = enrichCall(job, 'cover', function () {
      return coverData({ kind: 'album', id: m.albumId }, job.controller.signal);
    });
    var album = await albumCache[key];
    return coverBoundFromAlbum(t, album);
  }

  function enrichReferenceChanged(t, match) {
    var old = t.raw && t.raw.catalogMatch;
    return !old || Number(old.songId) !== Number(match.songId) || Number(old.albumId) !== Number(match.albumId);
  }
  // 只建立最初备份；已有备份绝不重写（编辑显示信息和自动整理共用）。
  function enrichEnsureBackup(tx, x) {
    if (!x.raw.catalogBackup) {
      var b = { name: x.title, author: x.author || '', at: Date.now(), version: 2,
        hadAlbum: Object.prototype.hasOwnProperty.call(x.raw, 'album'),
        hadAlbumId: Object.prototype.hasOwnProperty.call(x.raw, 'albumId'),
        hadSongId: Object.prototype.hasOwnProperty.call(x.raw, 'songId') };
      if (Object.prototype.hasOwnProperty.call(x, 'artist')) b.artist = x.artist;
      if (b.hadAlbum) b.album = x.raw.album;
      if (b.hadAlbumId) b.albumId = x.raw.albumId;
      if (b.hadSongId) b.songId = x.raw.songId;
      enrichTxRaw(tx, x, 'catalogBackup', b);
    }
  }
  function enrichMarkPending(tx, t, artist, reason) {
    if (!t.raw) t.raw = {};
    enrichTxRaw(tx, t, 'catalogPending', { artist: String(artist || ''), reason: String(reason || 'no-match'), at: Date.now() });
  }
  function enrichClearPending(tx, t) {
    if (t.raw && Object.prototype.hasOwnProperty.call(t.raw, 'catalogPending')) enrichTxRaw(tx, t, 'catalogPending', undefined);
  }
  function enrichRestoreInfoTx(tx, t) {
    var b = t.raw && t.raw.catalogBackup;
    if (!b) return false;
    enrichTxSnap(tx, t);
    if (Object.prototype.hasOwnProperty.call(b, 'name')) enrichTxWrite(tx, t, 'title', b.name || t.title);
    if (Object.prototype.hasOwnProperty.call(b, 'author')) enrichTxWrite(tx, t, 'author', b.author || '');
    if (Object.prototype.hasOwnProperty.call(b, 'artist')) enrichTxWrite(tx, t, 'artist', b.artist);
    if (b.hadAlbum === true) enrichTxRaw(tx, t, 'album', b.album);
    else if (b.hadAlbum === false) enrichTxRaw(tx, t, 'album', undefined);
    else if (Object.prototype.hasOwnProperty.call(b, 'album')) enrichTxRaw(tx, t, 'album', b.album || '');
    if (b.hadAlbumId === true) enrichTxRaw(tx, t, 'albumId', b.albumId);
    else if (b.hadAlbumId === false) enrichTxRaw(tx, t, 'albumId', undefined);
    else if (Object.prototype.hasOwnProperty.call(b, 'albumId')) enrichTxRaw(tx, t, 'albumId', b.albumId);
    if (b.hadSongId === true) enrichTxRaw(tx, t, 'songId', b.songId);
    else if (b.hadSongId === false) enrichTxRaw(tx, t, 'songId', undefined);
    else if (Object.prototype.hasOwnProperty.call(b, 'songId')) enrichTxRaw(tx, t, 'songId', b.songId);
    return true;
  }
  function enrichRestoreCoverTx(tx, t) {
    var old = t.raw && t.raw.coverMatch, base = t.raw && (t.raw.coverBasePic || (old && old.originalPic));
    if (typeof base !== 'string') return false;
    enrichTxSnap(tx, t);
    enrichTxWrite(tx, t, 'pic', base);
    enrichTxRaw(tx, t, 'pic', base);
    enrichTxRaw(tx, t, 'coverMatch', undefined);
    enrichTxRaw(tx, t, 'coverBasePic', undefined);
    return true;
  }
  // 参考身份驱动信息/默认图/自动词；手工 lyricMatch/offset 一律不碰。
  function enrichApplyReference(tx, t, match, artists) {
    var copies = [], author = (artists || []).map(function (a) { return a.name; }).join(' / ');
    state.tracks.forEach(function (x) {
      if (x.id !== t.id || !x.raw) return;
      enrichTxSnap(tx, x); copies.push(x);
      enrichEnsureBackup(tx, x);
      enrichClearPending(tx, x);
      // 旧自动词属于旧参考，先撤掉；手工 lyricMatch 不动。
      if (!x.raw.lyricMatch && enrichReferenceChanged(x, match)) enrichTxRaw(tx, x, 'catalogLyric', undefined);
      enrichTxWrite(tx, x, 'title', match.title);
      enrichTxWrite(tx, x, 'author', author);
      enrichTxWrite(tx, x, 'artist', author);
      enrichTxRaw(tx, x, 'album', match.album);
      enrichTxRaw(tx, x, 'albumId', match.albumId);
      enrichTxRaw(tx, x, 'songId', match.songId);
      enrichTxRaw(tx, x, 'catalogMatch', { provider: 'netease', songId: match.songId, albumId: match.albumId, title: match.title,
        duration: coverDuration(match) || 0,
        artistId: artists.length ? artists[0].id : 0, artist: author,
        artists: artists.map(function (a) { return { id: a.id, name: a.name }; }), at: Date.now() });
    });
    return copies;
  }
  function enrichLookup(job) {
    return function (query) {
      return enrichCall(job, 'match', function () {
        return apiJson(ENDPOINT.coverCatalog + '?' + new URLSearchParams(query), { cache: 'no-store', signal: job.controller.signal });
      }).then(function (res) {
        if (!res || !res.body || !res.body.ok) {
          var e = new Error((res && res.body && res.body.error) || '封面查询失败');
          e.status = res && res.status; e.code = (res && res.body && res.body.code) || e.status;
          e.stage = query.kind; throw e;
        }
        return res.body;
      });
    };
  }
  async function enrichApplyLyric(tx, job, t, match) {
    if (!match.songId || (t.raw && t.raw.lyricMatch)) return false;
    var lr = await enrichCall(job, 'lyric', function () { return apiText(ENDPOINT.catalogLyric + '?songId=' + encodeURIComponent(match.songId), job.controller.signal); });
    if (!lr || !lr.ok) return false;
    var lb = null; try { lb = lr.text ? JSON.parse(lr.text) : null; } catch (e) { lb = null; }
    if (lb && lb.ok === false) return false;
    if (!lr.text || /^lyric fetch failed/.test(lr.text)) return false;
    state.tracks.forEach(function (x) { if (x.id === t.id && x.raw && !x.raw.lyricMatch) enrichTxRaw(tx, x, 'catalogLyric', { provider: 'netease', songId: match.songId, at: Date.now() }); });
    return true;
  }
  var enrichForce = false;
  async function startEnrich() {
    if (matchSaving || editSaving) { coverStatus('匹配正在保存，请稍后再试。'); return; }
    if (coverJob) return;
    if (singleCoverBusy) { coverStatus('单曲封面正在获取，请稍后再试。'); return; }
    if (coverPickBusy || (coverPickPanel && !coverPickPanel.hidden)) { coverStatus('请先取消或完成封面选择。'); return; }
    var listId = coverListId, targets = state.tracks.filter(function (t) { return t.list === listId && !t.detached && t.id.indexOf('bilibili:') === 0; });
    if (enrichSingleUid) targets = targets.filter(function (t) { return t.uid === enrichSingleUid; });
    if (!targets.length) { coverStatus('本歌单没有 B站曲目。'); return; }
    var singleMode = !!enrichSingleUid, force = enrichForce; enrichForce = false;
    var seedTitle = singleMode ? ($('coverSong').value.trim() || targets[0].title) : '';
    // 批量与单曲都读取用户实际填写的歌手；留空才是逐曲混合。
    var seedArtist = $('coverArtist').value.trim();
    var job = { controller: new AbortController(), saving: false, mode: 'enrich', stage: 'match',
      cooldownUsed: false, protectedStop: false, requestErrors: 0, failedStages: {}, failedCodes: {},
      noLyric: 0, unmatched: 0, deferred: 0, pending: 0, processed: 0, standard: 0, cover: 0, coverFailed: 0, lyric: 0 }, signal = job.controller.signal;
    coverJob = job; coverPanelBusy(true);
    var tx = enrichTx(), infoIds = Object.create(null), coverIds = Object.create(null), lyricIds = Object.create(null), lookup = enrichLookup(job), boundAlbums = Object.create(null), pendingNames = [];
    job.unprocessed = targets.length;
    try {
      // 逐曲识别：歌单歌手只作为显示线索，不整单套用；已绑定身份优先复用。
      for (var j = 0; j < targets.length; j++) {
        if (signal.aborted) throw enrichAbortError();
        job.processed = j; job.unprocessed = Math.max(0, targets.length - j);
        var t = targets[j];
        if (!state.tracks.some(function (x) { return x.uid === t.uid && x.list === listId && !x.detached; })) { job.unmatched++; continue; }
        var pending = t.raw && t.raw.catalogPending, pendingArtist = pending && pending.artist ? pending.artist : '';
        // 空歌手批量没有新意图：已有待确认要求继续保留，不能复用旧 B 或清掉 A。
        if (!seedArtist && !singleMode && pendingArtist) { job.pending++; pendingNames.push(t.title); continue; }
        var desiredArtist = seedArtist || (singleMode ? pendingArtist : '');
        var queryTitle = singleMode ? seedTitle : t.title, match = null, artists = null;
        if (!force && enrichBindingUsable(t, singleMode, seedTitle, desiredArtist)) {
          var bm = await enrichBoundMatch(t, job, boundAlbums);
          if (bm) { match = bm; artists = bm.artists; }
          else {
            // 旧绑定缺曲目/缺完整艺人：保留；明确指定歌手时标待确认，不猜标题改绑。
            if (desiredArtist) { enrichMarkPending(tx, t, desiredArtist, 'binding'); job.pending++; pendingNames.push(t.title); }
            else job.unmatched++;
            continue;
          }
        } else {
          coverStatus('识别 ' + (j + 1) + '/' + targets.length + '：' + queryTitle + '…');
          var rr = await referenceResolve(queryTitle, desiredArtist, lookup, { duration: referenceTrackDuration(t), collectAll: false, requireArtist: !!desiredArtist });
          if (rr.match) { match = rr.match; artists = rr.artists; }
          else {
            if (rr.reason === 'duration') job.deferred++;
            else job.unmatched++;
            if (desiredArtist) { enrichMarkPending(tx, t, desiredArtist, rr.reason || 'no-match'); job.pending++; pendingNames.push(t.title); }
            continue;
          }
        }
        if (!match || !artists || !artists.length) { job.unmatched++; continue; }
        coverStatus('匹配 ' + (j + 1) + '/' + targets.length + '：' + match.title + '…');
        enrichApplyReference(tx, t, match, artists);
        infoIds[t.id] = true; job.standard++;
        var copy = state.tracks.find(function (x) { return x.id === t.id && !x.detached; });
        if (copy && match.pic) {
          coverStatus('补图 ' + (j + 1) + '/' + targets.length + '：' + match.title + '…');
          var pre = await enrichCoverPreflight(job, match.pic);
          if (pre && pre.ok) {
            try {
              if (await enrichJobAwait(job, probeCoverImage(match.pic, signal))) {
                if (applyDefaultCover(t.id, match, artists, Date.now(), tx).length) { coverIds[t.id] = true; job.cover++; }
              } else job.coverFailed++;
            } catch (e) {
              if (e.name === 'AbortError') throw e;
              job.coverFailed++;
              enrichRecordFailure(job, e, 'cover');
            }
          } else job.coverFailed++;
        } else if (copy) job.coverFailed++;
        if (await enrichApplyLyric(tx, job, t, match)) lyricIds[t.id] = true;
        job.processed = j + 1; job.unprocessed = Math.max(0, targets.length - job.processed);
      }
      if (signal.aborted) throw enrichAbortError();
      if (!enrichTxCanCommit(tx, targets, listId)) throw new Error('目标已变化，未提交本次整理');
      job.saving = true; $('coverCloseBtn').disabled = true;
      renderQueue(); renderTrack();
      var saved = await savePlaylist();
      if (!saved || !saved.ok) throw new Error('保存失败，已恢复本轮修改');
      var info = Object.keys(infoIds).length, cover = Object.keys(coverIds).length, lyric = Object.keys(lyricIds).length;
      job.standard = info; job.cover = cover; job.lyric = lyric;
      var summary = enrichSummary(job, info, cover, lyric, job.noLyric, job.unmatched, Math.max(0, targets.length - job.processed));
      if (job.coverFailed) summary += '默认封面未成功 ' + job.coverFailed + ' 首，当前封面保留。';
      if (job.pending) summary += '待确认 ' + job.pending + ' 首（' + pendingNames.slice(0, 4).join('、') + (pendingNames.length > 4 ? ' 等' : '') + '）：原信息/封面/歌词保留，可从歌曲菜单重试。';
      summary += '原信息已备份，可在同一面板恢复。';
      if (state.currentUid) { var cur = trackByUid(state.currentUid); if (cur) loadLyrics(cur); }
      coverStatus(summary); toast('歌单整理完成');
    } catch (e) {
      var pi = Object.keys(infoIds).length, pc = Object.keys(coverIds).length, pl = Object.keys(lyricIds).length;
      var psum = enrichSummary(job, pi, pc, pl, job.noLyric, job.unmatched, Math.max(0, targets.length - job.processed));
      var vnote = job.verification ? '需要账号验证（' + (job.verification.code || '') + '）：' + (job.verification.message || '') + '；' : '';
      if (e.name !== 'AbortError' && e.message !== '目标已变化，未提交本次整理' &&
          job.protectedStop && (pi || pc || pl) && enrichTxCanCommit(tx, targets, listId)) {
        job.saving = true; $('coverCloseBtn').disabled = true; renderQueue(); renderTrack();
        try {
          var psaved = await savePlaylist();
          if (psaved && psaved.ok) { coverStatus('已保护停止。' + vnote + psum + '已保存此前可信成果。'); toast('整理已保护停止'); return; }
        } catch (saveErr) { /* fall through to rollback */ }
      }
      enrichTxRollback(tx);
      renderQueue(); renderTrack();
      if (e.name === 'AbortError') coverStatus('已停止；本轮未提交，原信息和封面保留。');
      else if (e.message === '目标已变化，未提交本次整理') coverStatus('目标已变化，未提交本次整理。');
      else if (job.protectedStop) coverStatus((vnote || '已保护停止；') + psum + '本轮未保存未完成部分。');
      else coverStatus('整理未完成：' + e.message + '。已回滚。');
    } finally { if (coverJob === job) coverJob = null; coverPanelBusy(false); }
  }

  $('coverStartBtn').addEventListener('click', startCoverFill);
  $('coverRestoreBtn').addEventListener('click', function () { restoreCovers(coverListId, coverMode === 'enrich' && enrichSingleUid ? enrichSingleUid : ''); });
  if ($('catalogRestoreBtn')) $('catalogRestoreBtn').addEventListener('click', function () { catalogRestoreInfo(coverListId, enrichSingleUid || ''); });
  $('coverCloseBtn').addEventListener('click', closeCoverPanel);
  $('coverPickCancelBtn').addEventListener('click', closeCoverChooser);
  $('coverPickApplyBtn').addEventListener('click', applyCoverChoiceFromPanel);
  $('coverArtist').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); startCoverFill(); } });
  $('listCoverBtn').addEventListener('click', function () { openEnrichPanel(listDeleteTarget); });
  if ($('enrichTrackBtn')) $('enrichTrackBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var t = trackByUid(moreTargetUid);
    closePops();
    if (t) openEnrichPanel(t.list, t.uid, true);
  });
  if ($('matchTrackBtn')) $('matchTrackBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var t = trackByUid(moreTargetUid);
    closePops();
    if (t) openMatchPanel(t);
  });
  if ($('editInfoBtn')) $('editInfoBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    var t = trackByUid(moreTargetUid);
    closePops();
    if (t) openEditPanel(t);
  });
  if ($('matchSearchBtn')) $('matchSearchBtn').addEventListener('click', searchMatchCandidates);
  if ($('matchCancelBtn')) $('matchCancelBtn').addEventListener('click', closeMatchPanel);
  if ($('matchApplyBtn')) $('matchApplyBtn').addEventListener('click', applyMatchChoice);
  ['matchSong', 'matchArtist'].forEach(function (id) {
    var el = $(id); if (el) el.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); searchMatchCandidates(); } });
  });
  if ($('songEditSearchBtn')) $('songEditSearchBtn').addEventListener('click', searchSongEditorReferences);
  if ($('songEditCoverReload')) $('songEditCoverReload').addEventListener('click', function () { loadSongEditorCovers(songEditRef); });
  if ($('songEditCancel')) $('songEditCancel').addEventListener('click', closeSongEditor);
  if ($('songEditSave')) $('songEditSave').addEventListener('click', saveSongEditor);
  ['songEditName', 'songEditSearchArtist'].forEach(function (id) {
    var el = $(id); if (el) el.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); searchSongEditorReferences(); } });
  });
  ['songEditName', 'songEditArtist', 'songEditAlbum'].forEach(function (id) {
    var el = $(id); if (el) el.addEventListener('input', function () { songEditRestoreInfoDraft = false; });
  });
  if ($('songEditCopyArtist')) $('songEditCopyArtist').addEventListener('click', function () {
    if (songEditSaving) return;
    var artist = $('songEditArtist').value.trim();
    if (!artist) { toast('这首歌没有歌手'); return; }
    if (copyTextSync(artist)) { toast('已复制歌手'); return; }
    var clip = window.hana && window.hana.clipboard;
    if (!clip || typeof clip.writeText !== 'function') { toast('当前环境不支持复制'); return; }
    Promise.resolve(clip.writeText(artist)).then(function () { toast('已复制歌手'); }).catch(function () { toast('复制失败'); });
  });
  if ($('songEditLyricBtn')) $('songEditLyricBtn').addEventListener('click', function () {
    if (songEditSaving) return;
    var t = trackByUid(songEditTargetUid);
    if (!t) return;
    if (songEditDirty()) { songEditNote('有未保存修改；请先保存或取消，再调整歌词。', true); return; }
    if (t.uid !== state.currentUid) { toast('请先在播放页播放此曲，再调整歌词'); return; }
    closeSongEditor(); openLyricMatch();
  });
  if ($('songEditRestoreInfo')) $('songEditRestoreInfo').addEventListener('click', function () {
    if (songEditSaving) return;
    var t = trackByUid(songEditTargetUid); if (!t) return;
    var b = t.raw && t.raw.catalogBackup;
    if (!b) { songEditNote('没有可恢复的原始信息；未整理过或备份已不存在。', true); return; }
    songEditRestoreInfoDraft = true; songEditRef = null; songEditCandidates = []; renderSongEditCandidates();
    $('songEditName').value = b.name || t.title;
    $('songEditArtist').value = Object.prototype.hasOwnProperty.call(b, 'author') ? (b.author || '') : (t.author || '');
    $('songEditAlbum').value = Object.prototype.hasOwnProperty.call(b, 'album') ? (b.album || '') : '';
    songEditNote('已准备恢复原始信息；保存才写入，取消不写。参考选择已取消。');
  });
  if ($('songEditRestoreCover')) $('songEditRestoreCover').addEventListener('click', function () {
    if (songEditSaving) return;
    var t = trackByUid(songEditTargetUid); if (!t) return;
    var old = t.raw && t.raw.coverMatch, base = t.raw && (t.raw.coverBasePic || (old && old.originalPic));
    if (typeof base !== 'string') { songEditNote('没有可恢复的原图。', true); return; }
    songEditRestoreCoverDraft = true; songEditRef = null; songEditCandidates = []; songEditCover = null; songEditCoverDirty = false; renderSongEditCandidates();
    songEditNote('已准备恢复原图；保存才写入，取消不写。参考选择已取消。');
  });
  if ($('editCancelBtn')) $('editCancelBtn').addEventListener('click', closeEditPanel);
  if ($('editSaveBtn')) $('editSaveBtn').addEventListener('click', saveEditPanel);

  /* ============================================================
     搜索页（罐头最初需求：左下角换搜索入口 + 一个搜索页）
     ------------------------------------------------------------
     入口长在独立窗口（wide）控制条最左；点开是一张整页浮层：
     输入框 + 平台选择 + 结果列表，每行主体点一下直接播、行尾一颗红心
     收藏到「我的喜欢」（加入 = 红心，同一件事；播放 ≠ 喜欢）。
     后端 /widget/api/music/search 已存在，这里只做界面与落库。
     ============================================================ */
  var SEARCH_SERVERS = [
    { id: 'netease', label: '网易云' },
    { id: 'bilibili', label: 'B站' },
    { id: 'tencent', label: 'QQ' },
    { id: 'kugou', label: '酷狗' }
  ];
  var searchServer = 'netease';
  var searchScope = 'song';   // 'song' 搜歌曲 / 'artist' 搜歌手（后台同一关键词接口）
  var searchResults = [];
  var searchBusy = false;
  var searchSeq = 0;   // 代次：连打两次搜索，旧响应不许覆盖新结果
  var SEARCH_PAGE = 30;         // 每页条数（前后端同口径；后端默认也是 30）
  var searchKeyword = '';       // 本次搜索的关键词（翻页沿用，避免翻到一半改了输入框）
  var searchTotal = 0;          // 结果总数（后端 total；缺失/0 时退化为已载入条数）
  var searchLoadingMore = false; // 翻页在途闸：滚动事件很密，防重复触发
  var searchScrollBound = false; // 无限滚动监听只绑一次
  var searchPaginated = false;   // 当前结果区是否属于「搜索层」（可翻页）。详情层（榜单/电台）为 false
  var discoverLoaded = false;   // 推荐区是否已拉过
  var hotSongs = [];            // 热门推荐（歌曲）
  var discoverCharts = [];      // 榜单
  var discoverSheets = [];      // 推荐歌单
  var discoverRadios = [];      // 热门电台
  /* B站分P（多 P 视频的展开）：
   *  · 搜索结果里**没有**分P数，只能查 pagelist 才知道「这条有几个 P」与每 P 的标题，
   *    所以分集标记是一道二段式的：先探测（长视频才探）、再按需拉列表。
   *  · probe   bvid -> 分P数（>1 才挂分集入口；-1 = 探测在途）。只有「时长≥10min」的行参与探测。
   *  · open    bvid -> true（该行展开中）。按 bvid 而非行索引，重渲染不丢状态。
   *  · cache   bvid -> [{...}] | 'loading'（点开时拉，拉过就复用）。
   *  · probesLeft 本轮搜索还能探测多少条（不预取整页 30 条）。
   */
  var BILI_PART_MIN_DUR = 600;   // 秒：≥ 10 分钟才当疑似合集去探分P（正常单曲 3-5 min 摸不到）
  var BILI_PROBE_MAX = 10;       // 一轮搜索最多探这么多条
  var biliProbe = {};
  var biliOpen = {};
  var biliPartsCache = {};
  var biliProbesLeft = 0;
  var searchPage = $('searchPage');
  var searchList = $('searchList');
  var searchNoteEl = $('searchNote');
  var REPOSITORY_URL = 'https://github.com/wqh0201-stack/hanako-simple-player';
  /* 打开仓库页。
   * 为何不用 hana.external.open：宿主能力表里 `external.open` 的 allowedSlots
   * 只含 page / widget / settings / function-panel —— **不含 card**；而本播放器
   * 的主承载是卡片 slot，调用会被宿主按策略拒（SLOT_DENIED，提示「not allowed
   * in card slots」）。`resource.open` 的 allowedSlots 含 card，且其 `kind:"url"`
   * 分支最终同样落到平台 openExternal，效果一致。 */
  $('repoLinkBtn').addEventListener('click', function () {
    try {
      var res = window.hana && window.hana.resources;
      if (!res || typeof res.open !== 'function') throw new Error('宿主跳转尚未就绪');
      Promise.resolve(res.open({ resource: { kind: 'url', url: REPOSITORY_URL } })).catch(function (err) {
        console.warn('[player] 仓库跳转失败', err);
        /* 兼底：若某宿主版本拒了 resource.open，再试 external.open（宽窗等允许的 slot）。 */
        try {
          var ext = window.hana && window.hana.external;
          if (ext && typeof ext.open === 'function') {
            Promise.resolve(ext.open({ url: REPOSITORY_URL })).catch(function () { toast('暂时无法打开仓库，请稍后重试'); });
            return;
          }
        } catch (e) { /* fallthrough */ }
        toast('暂时无法打开仓库，请稍后重试');
      });
    } catch (err) { toast('暂时无法打开仓库，请稍后重试'); }
  });
  var searchInput = $('searchInput');
  var searchServersEl = $('searchServers');
  var searchScopeEl = $('searchScope');
  var searchSectionEl = $('searchSection');
  var searchDiscoverEl = $('searchDiscover');
  var hotListEl = $('hotList');
  var chartsGridEl = $('chartsGrid');
  var radiosGridEl = $('radiosGrid');

  function setSearchNote(msg) { if (searchNoteEl) searchNoteEl.textContent = msg || ''; }
  function setSearchSection(msg) {
    if (!searchSectionEl) return;
    if (msg) { searchSectionEl.textContent = msg; searchSectionEl.hidden = false; }
    else { searchSectionEl.textContent = ''; searchSectionEl.hidden = true; }
  }
  function renderSearchScope() {
    if (!searchScopeEl) return;
    var btns = searchScopeEl.querySelectorAll('.search-scope-btn');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute('data-scope') === searchScope;
      btns[i].classList.toggle('is-active', on);
      btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function serverLabel(id) {
    for (var i = 0; i < SEARCH_SERVERS.length; i++) if (SEARCH_SERVERS[i].id === id) return SEARCH_SERVERS[i].label;
    return id;
  }

  /* 平台条的溢出提示：卡片里它横滑（滚动条藏了），两侧按需渐隐 —— 照歌单切换条那套。
   * 宽窗不溢出 → 两个类都不加，mask 退化成全不透明（不生效）。 */
  function updateServerFade() {
    if (!searchServersEl) return;
    var max = searchServersEl.scrollWidth - searchServersEl.clientWidth;
    var over = max > 1;
    searchServersEl.classList.toggle('is-scroll-l', over && searchServersEl.scrollLeft > 1);
    searchServersEl.classList.toggle('is-scroll-r', over && searchServersEl.scrollLeft < max - 1);
  }
  function renderSearchServers() {
    if (!searchServersEl) return;
    var html = '';
    for (var i = 0; i < SEARCH_SERVERS.length; i++) {
      var s = SEARCH_SERVERS[i];
      html += '<button class="search-server' + (s.id === searchServer ? ' is-active' : '') + '" id="searchServer_' + esc(s.id) + '" type="button"' +
        ' data-server="' + esc(s.id) + '" aria-pressed="' + (s.id === searchServer ? 'true' : 'false') + '">' +
        esc(s.label) + '</button>';
    }
    searchServersEl.innerHTML = html;
    updateServerFade();   // 重渲染后溢出情况可能变了（比如刚开页时量不到）
  }

  /* ── B站分P：探测 / 拉列表 / 展开 ────────────────────────
   * 搜索结果没有分P字段，所以「这行是不是合集」要先探一次 pagelist。
   * 探测只对**时长达标**的 B站行做（正常单曲摸不到阈值），且一轮搜索有上限；
   * 拉到的条数缓存起来，重渲染不重复请求。 */
  function isBiliTrack(r) {
    var id = String((r && (r.id || r.url)) || '');
    return /^bilibili:/.test(id) || /[?&]server=bilibili/.test(String((r && r.url) || ''));
  }
  function biliBvid(r) {
    var id = String((r && r.id) || '').replace(/^bilibili:/, '').split('_')[0];
    if (id) return id;
    var m = /\/music\/go\/([A-Za-z0-9]+)/.exec(String((r && r.url) || ''));
    return m ? m[1] : '';
  }

  /* 分P继承主行封面：pagelist 不返回图，同一支视频共一张封面，所以把主行的 pic 盖到每个分P上。
   * 子行缩略图与「播该P时的舞台封面」都吃这张图（playSearchHit → track.pic → applyCovers）。 */
  function stampPartsPic(list, pic) {
    var p = String(pic || '').trim();
    if (!p || !Array.isArray(list)) return list;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && !String(list[i].pic || '').trim()) list[i].pic = p;
    }
    return list;
  }

  /* 探测一批结果里哪些是多 P（每行各自独立，不阻塞渲染）。只在「本轮还剩额度」时发起。 */
  function probeBiliParts(list) {
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!isBiliTrack(r)) continue;
      if (!(Number(r.dur) >= BILI_PART_MIN_DUR)) continue;   // 短片不值得探
      var bv = biliBvid(r);
      if (!bv || biliProbe[bv] !== undefined) continue;       // 已探过 / 在途
      if (biliProbesLeft <= 0) break;                         // 本轮额度用完
      biliProbesLeft--;
      biliProbe[bv] = -1;
      (function (bvid, pic) {
        apiGetJson(ENDPOINT.biliParts + '?bvid=' + encodeURIComponent(bvid)).then(function (res) {
          var n = (res.ok && res.body && res.body.ok && Array.isArray(res.body.results)) ? res.body.results.length : 0;
          biliProbe[bvid] = n;
          if (res.ok && res.body && res.body.ok) biliPartsCache[bvid] = stampPartsPic(res.body.results, pic);   // 缓存，点开不再请求
          renderSearchResults();
        }).catch(function () {
          biliProbe[bvid] = 0;
          renderSearchResults();
        });
      })(bv, r.pic);
    }
  }

  /* 点开/收起某行的分集树。列表没拉过就先拉（探测已缓存则直接用）。 */
  function toggleBiliParts(r) {
    var bv = biliBvid(r);
    if (!bv) return;
    if (biliOpen[bv]) { delete biliOpen[bv]; renderSearchResults(); return; }
    biliOpen[bv] = true;
    if (Array.isArray(biliPartsCache[bv])) { renderSearchResults(); return; }
    biliPartsCache[bv] = 'loading';
    renderSearchResults();
    var pic = r && r.pic;
    apiGetJson(ENDPOINT.biliParts + '?bvid=' + encodeURIComponent(bv)).then(function (res) {
      var list2 = (res.ok && res.body && res.body.ok && Array.isArray(res.body.results)) ? res.body.results : [];
      biliPartsCache[bv] = stampPartsPic(list2, pic);
      if (list2.length) biliProbe[bv] = list2.length;
      renderSearchResults();
    }).catch(function () {
      biliPartsCache[bv] = [];
      renderSearchResults();
    });
  }

  /* 分集行尾红心：单曲进「我的喜欢」（与主行红心同一套语义）。
   * 分P曲目尚未入库（搜索结果只是列表），所以借 addTrackToTarget 落 fav；
   * 已在 fav 则走 removeFav（与原行红心 toggleSearchFav 一致）。 */
  function togglePartFav(part) {
    if (!part) return;
    var id = deriveId(part, part.url);
    if (isFav(id)) { removeFav(id); toast('已取消喜欢'); }
    else { addTrackToTarget(part); }
    renderQueue(); renderTrack();
    renderSearchResults();
  }

  /* 把某条视频的全部分集导入成一个新歌单（imp:N）——长合集本该可整体管理，
   * 不塞「我的喜欢」（134 首混进收藏夹很难收拾）。走 mergeTracks 同一条路。 */
  function importBiliParts(r) {
    var bv = biliBvid(r);
    var parts = biliPartsCache[bv];
    if (!Array.isArray(parts) || !parts.length) { toast('分集还没拉到，稍后再试'); return; }
    var nameRaw = String(r.title || 'B站合集').trim() || 'B站合集';
    return nextImportId(nameRaw).then(function (id) {
      state.lists.push({ id: id, name: nameRaw });
      saveLists();
      var items = parts.map(function (p) {
        var o = Object.assign({}, p);
        o.list = id;
        o.mode = '在线';
        o.group = '在线音乐';
        if (!o.title && o.page) o.title = 'P' + o.page;
        return o;
      });
      var added = mergeTracks(items, id);
      state.activeList = id;
      savePlaylist();
      renderAll();
      toast('已导入「' + nameRaw + '」共 ' + added + ' 首');
    }).catch(function (e) { toast(e.message || '歌单创建失败'); });
  }

  /* 把某条视频的全部分集加入「我的喜欢」 */
  function favAllBiliParts(r) {
    var bv = biliBvid(r);
    var parts = biliPartsCache[bv];
    if (!Array.isArray(parts) || !parts.length) { toast('分集还没拉到，稍后再试'); return; }
    ensureList('fav', '我的喜欢');
    var incoming = parts.filter(function (part) { return !isFav(deriveId(part, part.url)); });
    var n = mergeTracks(incoming, 'fav');
    if (n) savePlaylist();
    renderQueue(); renderTrack();
    renderSearchResults();
    toast(n ? '已加入「我的喜欢」：' + n + ' 首' : '这些分集都已在「我的喜欢」里');
  }

  /* 分集子面板（展开时嵌在主行下方的那块树）。 */
  function renderPartsTree(r, idx) {
    var bv = biliBvid(r);
    var parts = biliPartsCache[bv];
    var h = '';
    if (parts === 'loading' || parts === undefined) {
      return '<div class="bili-tree"><div class="bili-subtools"><span class="bili-count">正在拉取分集…</span></div></div>';
    }
    if (!Array.isArray(parts) || !parts.length) {
      return '<div class="bili-tree"><div class="bili-subtools"><span class="bili-count">分集拉取失败</span></div></div>';
    }
    h += '<div class="bili-tree"><div class="bili-subtools">'
      + '<button class="bili-tbtn primary" type="button" data-bili-all="' + idx + '">全部加入我的喜欢</button>'
      + '<button class="bili-tbtn" type="button" data-bili-imp="' + idx + '">导入成歌单</button>'
      + '<span class="bili-count">共 ' + parts.length + ' 集</span>'
      + '</div><ol class="bili-plist">';
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      var pid = deriveId(p, p.url);
      var on = isFav(pid);
      var thumb = String(p.pic || '').trim();
      var thumbStyle = thumb
        ? ' style="--cover-image:url(&quot;' + esc(withSession(coverSrc(thumb))).replace(/"/g, '') + '&quot;);--cover-fallback:none"'
        : '';
      h += '<li class="bili-prow">'
        + '<button class="bili-phit" type="button" data-bili-p="' + i + '" data-bili-row="' + idx + '" title="' + esc(String(p.title || '')) + '">'
          + '<span class="q-cover bili-pcover"' + thumbStyle + '></span>'
          + '<span class="bili-pidx">P' + esc(String(p.page || (i + 1))) + '</span>'
          + '<span class="bili-pname">' + esc(String(p.title || ('P' + (i + 1)))) + '</span>'
          + '<span class="bili-pdur">' + (Number(p.dur) > 0 ? fmtTime(p.dur) : '--:--') + '</span>'
        + '</button>'
        + '<button class="search-fav' + (on ? ' is-on' : '') + '" type="button" data-bili-fav="' + i + '" data-bili-row="' + idx + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + (on ? '取消喜欢' : '加入我的喜欢') + '" title="' + (on ? '取消喜欢' : '加入我的喜欢') + '">' + icon('i-heart', 'icon-sm') + '</button>'
        + '</li>';
    }
    h += '</ol></div>';
    return h;
  }

  /* 是否为搜索层里的一条普通结果：推荐区不做分P展开，保持轻。 */
  function showPartsFor(r, i) {
    if (!searchPaginated) return false;   // 详情层（榜单/电台）不展开分P
    if (!isBiliTrack(r)) return false;
    var n = biliProbe[biliBvid(r)];
    return n === -1 || n > 1;             // 在途或确为多 P 才挂入口
  }

  /* 该行是否已是「确实多P」（已探到 >1）—— 点击分流用它。
   * 探测在途（-1）或 1 集时不接管点击，避免还没探完就把播放点了。 */
  function isMultiPartRow(r, i) {
    if (!showPartsFor(r, i)) return false;
    return Number(biliProbe[biliBvid(r)]) > 1;
  }

  /* 搜索结果行：封面 + 标题/歌手 + 行尾红心（收藏到我的喜欢）。
   * B站多 P 视频在标题后挂一枚「分集 N」，点开在行下长出分集树（不跳页）。 */
  function renderSearchResults() {
    if (!searchList) return;
    if (!searchResults.length) {
      searchList.innerHTML = '<li class="search-empty">' +
        (searchBusy ? '正在搜索…' : '在上方输入歌名或歌手，回车开始搜索') + '</li>';
      return;
    }
    var html = '';
    for (var i = 0; i < searchResults.length; i++) {
      var r = searchResults[i];
      var title = String(r.title || r.name || '').trim() || '未命名';
      var author = String(r.author || '').trim();
      var favOn = isFav(deriveId(r, r.url));
      var bv = biliBvid(r);
      var showParts = showPartsFor(r, i);
      var open = !!biliOpen[bv];
      var pn = biliProbe[bv];
      var mark = '';
      if (showParts) {
        var cnt = pn > 1 ? String(pn) : '';
        /* 纯提示器：不可点、无按钮语言。展开靠点行主体/标题（见点击分流）。 */
        mark = '<span class="bili-mark">分集' + (cnt ? ' <span class="bili-n">' + cnt + '</span>' : '') + '</span>';
      }
      /* 有分P的行：标题行换成展开/收起（点击交给行主体分流），不播放；
       * 无分P：正常播放。aria-label 跟着变，给读屏一个真语义。 */
      var hint = showParts ? (open ? '收起分集：' : '展开分集：') + title : '播放 ' + title;
      html += '<li class="search-row' + (open ? ' is-open' : '') + (showParts ? ' has-parts' : '') + '" id="searchRow' + i + '" data-i="' + i + '">' +
        '<button class="search-hit" id="searchHit' + i + '" type="button" data-i="' + i + '" aria-label="' + esc(hint) + '">' +
          '<span class="q-cover"></span>' +
          '<span class="q-meta">' +
            '<span class="q-line1"><span class="q-title">' + esc(title) + '</span>' + mark + '</span>' +
            '<span class="q-artist">' + esc(author) + '</span>' +
          '</span>' +
        '</button>' +
        '<button class="search-fav' + (favOn ? ' is-on' : '') + '" id="searchFav' + i + '" type="button" data-i="' + i + '"' +
          ' aria-pressed="' + (favOn ? 'true' : 'false') + '" aria-label="' + (favOn ? '取消喜欢' : '加入我的喜欢') + '" title="' + (favOn ? '取消喜欢' : '加入我的喜欢') + '">' +
          icon('i-heart', 'icon-sm') +
        '</button>' +
        (showParts && open ? renderPartsTree(r, i) : '') +
      '</li>';
    }
    // 翻页尾巴：仅在「搜索层 + 还有下一页」时出现（详情层不挂，见 searchPaginated）
    if (searchPaginated && searchResults.length < searchTotal) {
      html += '<li class="search-more" id="searchMore">' +
        (searchLoadingMore ? '正在加载…' : '') + '</li>';
    }
    searchList.innerHTML = html;
    applySearchCovers();
  }

  /* 搜索结果封面：搜索结果里带 pic（封面地址），与队列同一套 cover 变量 */  function applySearchCovers() {
    if (!searchList) return;
    var rows = searchList.querySelectorAll('.search-row');
    for (var i = 0; i < rows.length; i++) {
      var idx = Number(rows[i].getAttribute('data-i'));
      var r = searchResults[idx];
      var cov = rows[i].querySelector('.q-cover');
      if (!cov || !r) continue;
      var pic = String(r.pic || '').trim();
      if (pic) {
        cov.style.setProperty('--cover-image', 'url("' + withSession(coverSrc(pic)).replace(/"/g, '') + '")');
        cov.style.setProperty('--cover-fallback', 'none');
      } else {
        cov.style.removeProperty('--cover-image');
        cov.style.setProperty('--cover-fallback', 'var(--hk-surface)');
      }
    }
  }

  function searchMotionFrames(open) {
    return [
      surfaceFrame(searchPage, { transform: open ? 'none' : 'translateX(-100%)', opacity: open ? '1' : '0' }, { transform: 'translateX(-100%)', opacity: '0' }),
      surfaceFrame($('searchCoverSlot'), { width: open ? '44px' : '0px', marginRight: open ? '4px' : '-4px' }),
      surfaceFrame($('searchCoverBtn'), { transform: open ? 'none' : 'scale(.35)', opacity: open ? '1' : '0' })
    ];
  }
  function syncSearchCoverAction(open) {
    var slot = $('searchCoverSlot'), btn = $('searchCoverBtn');
    if (!slot || !btn) return;
    if (!open && slot.contains(document.activeElement)) {
      var entry = $('searchEntryBtn');
      if (entry) entry.focus({ preventScroll: true });
    }
    slot.inert = !open;
    slot.setAttribute('aria-hidden', open ? 'false' : 'true');
    btn.disabled = !open;
  }
  function openSearch() {
    if (!searchPage || (!searchPage.hidden && !player.classList.contains('is-s-leaving'))) return;
    var frames = searchMotionFrames(true);
    player.classList.remove('is-s-leaving');
    searchPage.hidden = false;
    syncSearchCoverAction(true);
    setSearchCover(currentTrack());
    renderChrome();
    renderSearchServers(); renderSearchScope(); renderSearchResults();
    bindSearchScroll();
    if (!String((searchInput && searchInput.value) || '').trim()) loadDiscover();
    animateSurfaces(frames);
    if (searchInput) setTimeout(function () {
      if (!searchPage.hidden && !player.classList.contains('is-s-leaving')) {
        try { searchInput.focus(); } catch (e) {}
      }
    }, 30);
  }
  function closeSearch() {
    if (!searchPage || searchPage.hidden || player.classList.contains('is-s-leaving')) return;
    var frames = searchMotionFrames(false);
    searchLoadingMore = false;
    player.classList.add('is-s-leaving');
    syncSearchCoverAction(false);
    renderChrome();
    animateSurfaces(frames, function () {
      searchPage.hidden = true;
      player.classList.remove('is-s-leaving');
      renderChrome();
    });
  }
  function toggleSearch() {
    if (searchPage && !searchPage.hidden && !player.classList.contains('is-s-leaving')) closeSearch(); else openSearch();
  }

  /* 点歌手名：以这位歌手为关键词直接搜歌手 —— 关键词预填、范围切「搜歌手」、立刻出结果。
   * 搜索页在三种布局都能开：入口不必占控制条空间，舞台上的歌手名就是入口。 */
  function openArtistSearch(name) {
    name = String(name || '').trim();
    if (!name) return;
    if (searchInput) searchInput.value = name;
    if (searchPage && searchPage.hidden) openSearch();   // 关键词已填 → openSearch 不再拉推荐区
    searchScope = 'artist';
    renderSearchScope();
    doSearch();
  }

  /* 搜索页内的「返回」：按层级退 —— 详情层（搜索结果/榜单/电台）→ 推荐区根层 →
   * 再按才退出搜索（罐头拍板）。左下角入口按钮不跑这套，直接 toggle 退出。 */
  function searchGoBack() {
    if (!searchPage || searchPage.hidden) return;
    if (!discoverActive()) { clearSearch(); return; }   // 详情 → 回推荐区
    closeSearch();                                       // 根层 → 退出搜索
  }

  /* 推荐区显示/隐藏：未搜索时显示推荐区、隐藏结果表；搜索时相反。
   * 两者共用同一个滚动容器高度（.search-discover 与 .search-list 都 flex:1，
   * 同时只显示一个，布局不跳）。 */
  function setDiscoverVisible(on) {
    if (searchDiscoverEl) searchDiscoverEl.hidden = !on;
    if (searchList) searchList.hidden = on;
    if (searchSectionEl && on) setSearchSection('');
    // 「返回」标签随层级变：详情层「返回」，根层「收起」
    var bb = $('searchBackBtn');
    if (bb) {
      var lbl = bb.querySelector('span');
      if (lbl) lbl.textContent = on ? '收起' : '返回';
      bb.setAttribute('aria-label', on ? '收起搜索' : '返回上一页');
    }
  }
  function discoverActive() {
    return !!(searchDiscoverEl && !searchDiscoverEl.hidden);
  }

  /* 推荐区：热门歌曲 + 榜单/歌单 + 热门电台，三块各自并行拉（拉不到就空着）。
   * 只在搜索页空白时拉一次，后续缓存。 */
  function loadDiscover() {
    setDiscoverVisible(true);
    if (discoverLoaded) { setSearchNote(''); return; }
    discoverLoaded = true;
    if (hotListEl) hotListEl.innerHTML = '<li class="discover-loading">加载中…</li>';
    if (chartsGridEl) chartsGridEl.innerHTML = '<p class="discover-loading">加载中…</p>';
    if (radiosGridEl) radiosGridEl.innerHTML = '<p class="discover-loading">加载中…</p>';

    apiGetJson(ENDPOINT.hot + '?limit=6').then(function (res) {
      hotSongs = (res.ok && res.body && res.body.ok && Array.isArray(res.body.results)) ? res.body.results : [];
      renderHotSongs();
    }).catch(function () { hotSongs = []; renderHotSongs(); });

    apiGetJson(ENDPOINT.charts + '?limit=8').then(function (res) {
      var b = (res.ok && res.body) || {};
      discoverCharts = b.charts || [];
      discoverSheets = b.sheets || [];
      renderCharts();
    }).catch(function () { discoverCharts = []; discoverSheets = []; renderCharts(); });

    apiGetJson(ENDPOINT.radios + '?limit=8').then(function (res) {
      discoverRadios = (res.ok && res.body && res.body.ok && Array.isArray(res.body.results)) ? res.body.results : [];
      renderRadios();
    }).catch(function () { discoverRadios = []; renderRadios(); });
  }

  function coverVars(el, pic) {
    if (!el) return;
    pic = String(pic || '').trim();
    if (pic) {
      el.style.setProperty('--cover-image', 'url("' + withSession(coverSrc(pic)).replace(/"/g, '') + '")');
      el.style.setProperty('--cover-fallback', 'none');
    } else {
      el.style.removeProperty('--cover-image');
      el.style.setProperty('--cover-fallback', 'var(--hk-surface)');
    }
  }

  var HOT_MAX = 6;   // 热门歌曲只显前 6 条：多了会把下面「榜单/电台」顶出屏（真机反馈）

  /* 热门歌曲：复用搜索结果行的样子（行尾红心） */
  function renderHotSongs() {
    if (!hotListEl) return;
    if (!hotSongs.length) {
      hotListEl.innerHTML = '<li class="discover-loading">（推荐暂时拉不到）</li>';
      return;
    }
    var html = '';
    var n = Math.min(hotSongs.length, HOT_MAX);
    for (var i = 0; i < n; i++) {
      var r = hotSongs[i];
      var favOn = isFav(deriveId(r, r.url));
      html += '<li class="search-row" id="hotRow' + i + '" data-hot="' + i + '">' +
        '<button class="search-hit" id="hotHit' + i + '" type="button" data-hot="' + i + '" aria-label="播放 ' + esc(String(r.title || '').trim()) + '">' +
          '<span class="q-cover"></span>' +
          '<span class="q-meta"><span class="q-title">' + esc(String(r.title || '').trim()) + '</span>' +
          '<span class="q-artist">' + esc(String(r.author || '').trim()) + '</span></span>' +
        '</button>' +
        '<button class="search-fav' + (favOn ? ' is-on' : '') + '" id="hotFav' + i + '" type="button" data-hot="' + i + '"' +
          ' aria-pressed="' + (favOn ? 'true' : 'false') + '" aria-label="' + (favOn ? '取消喜欢' : '加入我的喜欢') + '" title="' + (favOn ? '取消喜欢' : '加入我的喜欢') + '">' +
          icon('i-heart', 'icon-sm') +
        '</button></li>';
    }
    hotListEl.innerHTML = html;
    var rows = hotListEl.querySelectorAll('.search-row');
    for (var j = 0; j < rows.length; j++) {
      coverVars(rows[j].querySelector('.q-cover'), hotSongs[Number(rows[j].getAttribute('data-hot'))].pic);
    }
  }

  /* 榜单 / 推荐歌单：横向卡片，点一张拉它的前 N 首进结果区 */
  function renderCharts() {
    if (!chartsGridEl) return;
    var items = discoverCharts.map(function (x) { return Object.assign({}, x, { _kind: 'chart' }); })
      .concat(discoverSheets.map(function (x) { return Object.assign({}, x, { _kind: 'sheet' }); }));
    if (!items.length) { chartsGridEl.innerHTML = '<p class="discover-loading">（榜单暂时拉不到）</p>'; return; }
    var html = '';
    for (var i = 0; i < items.length; i++) {
      var c = items[i];
      html += '<button class="discover-card" id="chartCard' + i + '" type="button" data-kind="' + c._kind + '" data-id="' + esc(c.id) + '" data-name="' + esc(c.name) + '">' +
        '<span class="discover-card-cover"></span>' +
        '<span class="discover-card-name">' + esc(c.name) + '</span>' +
        (c.note ? '<span class="discover-card-note">' + esc(c.note) + '</span>' : '') +
      '</button>';
    }
    chartsGridEl.innerHTML = html;
    var cards = chartsGridEl.querySelectorAll('.discover-card');
    for (var j = 0; j < cards.length; j++) {
      coverVars(cards[j].querySelector('.discover-card-cover'), c_picAt(items, cards[j].getAttribute('data-id')));
    }
  }
  function c_picAt(items, id) {
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i].pic;
    return '';
  }

  /* 热门电台：横向卡片，点一张拉它的节目（每期是可播长音频） */
  function renderRadios() {
    if (!radiosGridEl) return;
    if (!discoverRadios.length) { radiosGridEl.innerHTML = '<p class="discover-loading">（电台暂时拉不到）</p>'; return; }
    var html = '';
    for (var i = 0; i < discoverRadios.length; i++) {
      var r = discoverRadios[i];
      html += '<button class="discover-card" id="radioCard' + i + '" type="button" data-radio="' + esc(r.id) + '" data-name="' + esc(r.name) + '">' +
        '<span class="discover-card-cover"></span>' +
        '<span class="discover-card-name">' + esc(r.name) + '</span>' +
        '<span class="discover-card-note">' + esc(r.category || '') + (r.programCount ? ' · ' + r.programCount + ' 期' : '') + '</span>' +
      '</button>';
    }
    radiosGridEl.innerHTML = html;
    var cards = radiosGridEl.querySelectorAll('.discover-card');
    for (var j = 0; j < cards.length; j++) {
      var rid = cards[j].getAttribute('data-radio');
      var pic = ''; for (var k = 0; k < discoverRadios.length; k++) if (String(discoverRadios[k].id) === rid) pic = discoverRadios[k].pic;
      coverVars(cards[j].querySelector('.discover-card-cover'), pic);
    }
  }

  /* 点开一张榜单/歌单 → 拉前 N 首，改由结果列表展示（可逐首播放/收藏） */
  function openChart(id, name) {
    if (!id) return;
    setDiscoverVisible(false);
    setSearchSection(name || '榜单');
    searchBusy = true;
    searchPaginated = false;   // 详情层不翻页（罐头拍板：只有搜索层挂翻页）
    searchTotal = 0;
    var gen = ++searchSeq;
    searchResults = [];
    renderSearchResults();
    setSearchNote('正在拉取曲目…');
    apiGetJson(ENDPOINT.chartTracks + '?id=' + encodeURIComponent(id) + '&n=30').then(function (res) {
      if (gen !== searchSeq) return;
      searchBusy = false;
      var list = (res.ok && res.body && res.body.ok && Array.isArray(res.body.results)) ? res.body.results : [];
      searchResults = list;
      searchTotal = list.length;
      renderSearchResults();
      setSearchNote(list.length ? ('共 ' + list.length + ' 首') : '这个榜单暂时取不到曲目');
    }).catch(function () {
      if (gen !== searchSeq) return;
      searchBusy = false;
      searchResults = [];
      renderSearchResults();
      setSearchNote('拉取失败：网络错误');
    });
  }

  /* 点开一档电台 → 拉它的节目（每期是个可播长音频） */
  function openRadio(id, name) {
    if (!id) return;
    setDiscoverVisible(false);
    setSearchSection(name || '电台');
    searchBusy = true;
    searchPaginated = false;   // 详情层不翻页
    searchTotal = 0;
    var gen = ++searchSeq;
    searchResults = [];
    renderSearchResults();
    setSearchNote('正在拉取节目…');
    apiGetJson(ENDPOINT.radioPrograms + '?radioId=' + encodeURIComponent(id) + '&limit=30').then(function (res) {
      if (gen !== searchSeq) return;
      searchBusy = false;
      var list = (res.ok && res.body && res.body.ok && Array.isArray(res.body.results)) ? res.body.results : [];
      searchResults = list;
      searchTotal = list.length;
      renderSearchResults();
      setSearchNote(list.length ? ('共 ' + list.length + ' 期（每期是可播的长音频）') : '这档电台暂时取不到节目');
    }).catch(function () {
      if (gen !== searchSeq) return;
      searchBusy = false;
      searchResults = [];
      renderSearchResults();
      setSearchNote('拉取失败：网络错误');
    });
  }

  /* 一次搜索请求（首屏 / 翻页共用）。带代次守卫：在途时改了关键词，旧响应自动丢弃。
   * offset/limit 是可选的请求参数（后端缺省即第一页）；返回体形状与不分页时一致，只是 total 现在有意义。 */
  function fetchSearchPage(gen, kw, server, offset, onDone, onFail) {
    apiGetJson(ENDPOINT.search + '?keyword=' + encodeURIComponent(kw) + '&server=' + encodeURIComponent(server) +
        '&offset=' + offset + '&limit=' + SEARCH_PAGE)
      .then(function (res) {
        if (gen !== searchSeq) return;
        var list = (res.ok && res.body && res.body.ok && Array.isArray(res.body.results)) ? res.body.results : [];
        var total = Number(res.body && res.body.total);
        onDone(list, total > 0 ? total : 0);
      })
      .catch(function () { if (gen !== searchSeq) return; onFail(); });
  }

  function doSearch() {
    if (searchBusy) return;
    var kw = searchInput ? String(searchInput.value || '').trim() : '';
    if (!kw) { setSearchNote('先输入关键词'); return; }
    searchBusy = true;
    var gen = ++searchSeq;
    biliProbe = {}; biliOpen = {}; biliPartsCache = {}; biliProbesLeft = BILI_PROBE_MAX;   // 新搜索：重置分P探测
    searchKeyword = kw;          // 翻页沿用这次的关键词（中途改输入框不影响在途翻页）
    searchPaginated = true;      // 搜索层可翻页（详情层不置这面旗）
    searchLoadingMore = false;
    searchTotal = 0;
    if (searchList) searchList.scrollTop = 0;
    setDiscoverVisible(false);
    setSearchSection(searchScope === 'artist' ? '歌手结果' : '歌曲结果');
    setSearchNote('正在搜索…');
    searchResults = [];
    renderSearchResults();
    fetchSearchPage(gen, kw, searchServer, 0, function (list, total) {
      searchBusy = false;
      // total 缺失/为 0（如老响应）→ 退化为本页条数，不报假数也不拦死翻页
      searchTotal = total > 0 ? total : list.length;
      if (!list.length) {
        searchResults = [];
        renderSearchResults();
        setSearchNote('没搜到「' + kw + '」，换个关键词或平台试试');
        return;
      }
      searchResults = list;
      renderSearchResults();
      probeBiliParts(list);   // 探测本页哪些是 B站多P合集（长视频才探，有额度上限）
      setSearchNote('共 ' + searchTotal + ' 条 · 来自' + serverLabel(searchServer));
    }, function () {
      searchBusy = false;
      searchResults = [];
      renderSearchResults();
      setSearchNote('搜索失败：网络错误');
    });
  }

  /* 触底加载下一页（无限滚动）。
   * 三重护栏：仅搜索层、非在途、未到 total。
   * 代次沿用当前 searchSeq（不新开）：同一关键词的下一页，中途发新搜索会自动作废旧页。 */
  function loadMoreSearch() {
    if (!searchPaginated || searchBusy || searchLoadingMore) return;
    if (!searchKeyword) return;
    if (searchResults.length >= searchTotal) return;   // 已到 total，没有下一页
    searchLoadingMore = true;
    var gen = searchSeq;
    var offset = searchResults.length;
    var kw = searchKeyword, server = searchServer;
    renderSearchResults();   // 进入「正在加载…」尾巴
    fetchSearchPage(gen, kw, server, offset, function (list, total) {
      searchLoadingMore = false;
      // 追加去重：按稳定 id，防源在翻页边界重复回上一页末尾
      var seen = {};
      for (var i = 0; i < searchResults.length; i++) seen[deriveId(searchResults[i], searchResults[i].url)] = 1;
      var added = 0;
      for (var j = 0; j < list.length; j++) {
        var id = deriveId(list[j], list[j].url);
        if (!id || seen[id]) continue;
        seen[id] = 1;
        searchResults.push(list[j]);
        added++;
      }
      // 源到底（回空 / 全是重复，如 B站 1000 截顶）：把 total 收敛为已载入数，尾巴消失
      if (!list.length || !added) searchTotal = searchResults.length;
      else if (total > 0 && total > searchTotal) searchTotal = total;
      renderSearchResults();
      probeBiliParts(list);   // 追加页同样探一次
      setSearchNote('共 ' + searchTotal + ' 条 · 来自' + serverLabel(server));
    }, function () {
      searchLoadingMore = false;
      renderSearchResults();   // 失败就收起尾巴，下次滚动再试
    });
  }

  /* 无限滚动：结果列表触底 → 加载下一页。
   * 监听对象就 .search-list（它自己 overflow-y:auto，页身不滚 —— 所以触底判定用自己这层）。 */
  function onSearchListScroll() {
    if (!searchList || searchList.hidden || !searchPaginated) return;
    if (searchList.scrollTop + searchList.clientHeight >= searchList.scrollHeight - 120) loadMoreSearch();
  }
  function bindSearchScroll() {
    if (searchScrollBound || !searchList) return;
    searchScrollBound = true;
    searchList.addEventListener('scroll', onSearchListScroll, { passive: true });
  }

  /* 清空搜索：回到推荐区 */
  function clearSearch() {
    if (searchInput) searchInput.value = '';
    searchSeq++;
    searchBusy = false;
    searchLoadingMore = false;
    searchPaginated = false;
    searchTotal = 0;
    searchKeyword = '';
    searchResults = [];
    biliProbe = {}; biliOpen = {}; biliPartsCache = {}; biliProbesLeft = 0;   // 清空搜索：分P状态一并清
    renderSearchResults();
    setSearchSection('');
    loadDiscover();
  }

  /* 搜索结果 / 推荐区的行尾红心 = 收藏，落到「我的喜欢」（与红心同一心智）。
   * 之前错把导入的规矩（落当前歌单 / 新建隐形「搜索」歌单）套到搜索上，
   * 而开卡默认就在「我的喜欢」，导致收藏后人在原处、看不到 —— 罐头拍板修正。 */
  function searchTargetList() {
    return 'fav';
  }

  /* 把一条曲目加进「我的喜欢」（搜索结果、热门、榜单、电台共用同一落库路径）。
   * 与红心一致：按稳定 id 去重，已在则不再加。 */
  function addTrackToTarget(r) {
    if (!r) return false;
    ensureList('fav', '我的喜欢');
    var id = deriveId(r, r.url);
    var target = searchTargetList();
    var already = false;
    for (var j = 0; j < state.tracks.length; j++) {
      if (state.tracks[j].id === id && state.tracks[j].list === target) { already = true; break; }
    }
    if (already) {
      toast('「我的喜欢」里已有这首');
      return false;
    }
    mergeTracks([r], target);
    savePlaylist();
    renderQueue();
    renderTrack();   // 若正播这首，播放页/控制条的红心跟着点亮
    toast('已加入「我的喜欢」：' + (r.title || r.name || ''));
    return true;
  }

  /* 搜索 / 热门行尾红心：加入 = 收藏到「我的喜欢」，与队列行红心同一套心智。
   * 搜索结果不一定已在库里，所以「加」借 addTrackToTarget（按稳定 id 落 fav），
   * 「取消」走 removeFav。点行主体只播放，不落喜欢（罐头拍板：播放 ≠ 喜欢）。 */
  function toggleSearchFav(r) {
    if (!r) return;
    var id = deriveId(r, r.url);
    if (isFav(id)) {
      removeFav(id);
      renderQueue(); renderTrack();
      toast('已取消喜欢');
    } else {
      addTrackToTarget(r);   // 自带 toast「已加入我的喜欢」
    }
    renderSearchResults();
    renderHotSongs();
  }

  /* 点搜索结果/热门行 = 直接播（不需先加入）。
   * 播完自动进「最近播放」（由 playTrack 里的 recordRecent 负责），
   * 所以不建永久列表也能在队列里看到它。 */
  function playSearchHit(r) {
    if (!r || !r.url) { toast('这首暂无播放地址'); return; }
    ensureList('recent', '最近播放');
    var target = 'recent';
    var id = deriveId(r, r.url);
    // 若已在某处（含刚刚播过的副本），直接播那一份（保 uid 稳定）
    var found = null;
    for (var i = 0; i < state.tracks.length; i++) {
      if (state.tracks[i].id === id) { found = state.tracks[i]; break; }
    }
    if (!found) {
      var stored = Object.assign({}, r);
      stored.list = target;
      var nt = normalizeTrack(stored);
      prependTracks([nt]);
      found = nt;
    }
    // 不切激活列表（不打断搜索上下文）；播放本身会由 recordRecent 把它记进最近播放
    playTrack(found.uid);
    renderSearchResults();
  }

  if ($('searchEntryBtn')) $('searchEntryBtn').addEventListener('click', toggleSearch);
  if ($('searchCoverBtn')) $('searchCoverBtn').addEventListener('click', closeSearch);

  /* 无词入口 + 手动匹配面板（罐头拍板：单入口、有词不打扰） */
  if ($('lyricAskBtn')) $('lyricAskBtn').addEventListener('click', openLyricMatch);
  if ($('lmCancelBtn')) $('lmCancelBtn').addEventListener('click', closeLyricMatch);
  if ($('lmResetBtn')) $('lmResetBtn').addEventListener('click', resetLyricMatch);
  /* 工具条里的「换歌词」（长按歌词调对齐时出现）→ 同一个手动匹配面板。
   * 从工具条调用不受 renderAsk 的「无词才亮」限制（工具条本就是长按出的）。 */
  if ($('lyricAlignSwap')) $('lyricAlignSwap').addEventListener('click', function () {
    closeLyricAlign();      // 先收工具条，避免两个浮层叠着
    openLyricMatch();
  });
  if ($('lmCandidates')) {
    $('lmCandidates').addEventListener('click', function (e) {
      var hit = e.target.closest('[data-lm-cand]');
      if (!hit) return;
      bindLmCandidate(Number(hit.getAttribute('data-lm-cand')));
    });
  }
  if ($('lyricMatchPop')) {
    // 点遮罩处关闭（点卡内不关）
    $('lyricMatchPop').addEventListener('click', function (e) {
      if (e.target === $('lyricMatchPop')) closeLyricMatch();
    });
  }
  ['lmSong', 'lmArtist'].forEach(function (id) {
    var el = $(id);
    if (el) el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); submitLyricMatch(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeLyricMatch(); }
    });
  });
  /* 舞台歌手名 = 通用搜索入口（搜索页不依赖宽窗，只是入口按钮只在独立窗） */
  if ($('trackArtist')) $('trackArtist').addEventListener('click', function () {
    var n = $('trackArtistName');
    openArtistSearch(n ? n.textContent : '');
  });
  if ($('searchBackBtn')) $('searchBackBtn').addEventListener('click', searchGoBack);
  if ($('searchGoBtn')) $('searchGoBtn').addEventListener('click', doSearch);
  if (searchInput) {
    searchInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); doSearch(); }
      else if (e.key === 'Escape') { e.preventDefault(); clearSearch(); }
    });
  }
  if (searchScopeEl) {
    searchScopeEl.addEventListener('click', function (e) {
      var btn = e.target.closest('.search-scope-btn');
      if (!btn) return;
      var sc = btn.getAttribute('data-scope');
      if (!sc || sc === searchScope) return;
      searchScope = sc;
      renderSearchScope();
      if (searchInput) searchInput.placeholder = sc === 'artist' ? '搜歌手名' : '搜歌名 / 歌手';
      if (searchInput && String(searchInput.value || '').trim()) doSearch();   // 换范围自动重搜
      else clearSearch();   // 无关键词 → 回推荐区（搜索服务不适用，重新展示）
    });
  }
  if (searchServersEl) {
    // 溢出提示：滚动位置一变就重算两侧渐隐；宿主改宽（ResizeObserver）也要跟着重算。
    // 竖滚轮 → 横滚：滚动条藏了，鼠标用户否则没法滚（触控板/触摸本来就能横滑）。
    searchServersEl.addEventListener('scroll', updateServerFade, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(updateServerFade).observe(searchServersEl);
    searchServersEl.addEventListener('wheel', function (e) {
      if (searchServersEl.scrollWidth - searchServersEl.clientWidth <= 1) return;
      var d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!d) return;
      e.preventDefault();
      searchServersEl.scrollLeft += d;
    }, { passive: false });
    searchServersEl.addEventListener('click', function (e) {
      var btn = e.target.closest('.search-server');
      if (!btn) return;
      var id = btn.getAttribute('data-server');
      if (!id || id === searchServer) return;
      searchServer = id;
      renderSearchServers();
      if (searchInput && String(searchInput.value || '').trim()) doSearch();   // 换平台自动重搜
    });
  }
  if (searchList) {
    searchList.addEventListener('click', function (e) {
      /* 分集面板内的交互先于通用分支 */
      var all = e.target.closest('[data-bili-all]');
      if (all) { favAllBiliParts(searchResults[Number(all.getAttribute('data-bili-all'))] || null); return; }
      var imp = e.target.closest('[data-bili-imp]');
      if (imp) { importBiliParts(searchResults[Number(imp.getAttribute('data-bili-imp'))]); return; }
      var partHit = e.target.closest('.bili-phit');
      if (partHit) {
        var row = searchResults[Number(partHit.getAttribute('data-bili-row'))];
        var plist = row ? biliPartsCache[biliBvid(row)] : null;
        if (Array.isArray(plist)) playSearchHit(plist[Number(partHit.getAttribute('data-bili-p'))]);
        return;
      }
      var partFav = e.target.closest('.search-fav[data-bili-fav]');
      if (partFav) {
        var row2 = searchResults[Number(partFav.getAttribute('data-bili-row'))];
        var plist2 = row2 ? biliPartsCache[biliBvid(row2)] : null;
        if (Array.isArray(plist2)) togglePartFav(plist2[Number(partFav.getAttribute('data-bili-fav'))]);
        return;
      }
      var play = e.target.closest('.search-hit');
      if (play) {
        var pi = Number(play.getAttribute('data-i'));
        /* 多 P 行：点行/标题 = 展开·收起（不播放、不加入喜欢）；其余行 = 播放（不变） */
        if (isMultiPartRow(searchResults[pi], pi)) { toggleBiliParts(searchResults[pi]); return; }
        playSearchHit(searchResults[pi]); return;
      }
      var btn = e.target.closest('.search-fav');
      if (!btn) return;
      toggleSearchFav(searchResults[Number(btn.getAttribute('data-i'))]);
    });
  }
  /* 推荐区交互：热门歌曲逐首可播可加；榜单/歌单/电台卡片点开拉列表 */
  function bindDiscover() {
    if (hotListEl) {
      hotListEl.addEventListener('click', function (e) {
        var play = e.target.closest('.search-hit');
        if (play) { playSearchHit(hotSongs[Number(play.getAttribute('data-hot'))]); return; }
        var btn = e.target.closest('.search-fav');
        if (!btn) return;
        var i = Number(btn.getAttribute('data-hot'));
        if (hotSongs[i]) toggleSearchFav(hotSongs[i]);
      });
    }
    if (chartsGridEl) {
      chartsGridEl.addEventListener('click', function (e) {
        var card = e.target.closest('.discover-card');
        if (!card) return;
        openChart(card.getAttribute('data-id'), card.getAttribute('data-name'));
      });
    }
    if (radiosGridEl) {
      radiosGridEl.addEventListener('click', function (e) {
        var card = e.target.closest('.discover-card');
        if (!card) return;
        openRadio(card.getAttribute('data-radio'), card.getAttribute('data-name'));
      });
    }
  }
  bindDiscover();

  importPop.addEventListener('click', function (e) {
    var item = e.target.closest('[data-import]');
    if (item) {
      var kind = item.getAttribute('data-import');
      if (kind === 'file') importLocalFiles();
      else if (kind === 'folder') pickLocalFolder();
      else if (kind === 'backfill') backfillArtists();
      else if (kind === 'covers') openCoverPanel(state.activeList);
      else if (kind === 'enrich') openEnrichPanel(state.activeList);
      return;
    }
    if (e.target.closest('#linkAddBtn')) {
      importLink($('linkInput') ? $('linkInput').value : '');
    }
  });
  var linkInput = $('linkInput');
  if (linkInput) {
    linkInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); importLink(linkInput.value); }
    });
  }

  document.addEventListener('pointerdown', function (e) {
    if (e.target.closest('.pop') || e.target.closest('.q-more') || e.target.closest('#importBtn') || e.target.closest('#rippleToolBtn')) return;
    closePops();
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (songEditPop && !songEditPop.hidden) { e.preventDefault(); closeSongEditor(); return; }
    if (matchPop && !matchPop.hidden) { e.preventDefault(); closeMatchPanel(); return; }
    if (editPop && !editPop.hidden) { e.preventDefault(); closeEditPanel(); return; }
    if (coverPickPanel && !coverPickPanel.hidden) { e.preventDefault(); closeCoverChooser(); return; }
    if (coverPanel && !coverPanel.hidden) { e.preventDefault(); closeCoverPanel(); return; }
    if (unavailablePop && !unavailablePop.hidden) { e.preventDefault(); unavailablePop.hidden = true; return; }
    if (lyricAlign && !lyricAlign.saving) { e.preventDefault(); closeLyricAlign(); return; }
    var lm = $('lyricMatchPop');
    if (lm && !lm.hidden) { closeLyricMatch(); return; }   // 手动匹配面板最上层
    if (volPopShown) { closeVolPop(); return; }   // 最瞬时的浮层先收
    if (rippleToolPop && !rippleToolPop.hidden) { closeRippleTool(); return; }
    if (queueSearchOpen && queue.contains(document.activeElement)) { setQueueSearchOpen(false); return; }
    if (searchPage && !searchPage.hidden) { searchGoBack(); return; }   // 分层退：详情→推荐区→退出
    if (!morePop.hidden || !importPop.hidden || (movePop && !movePop.hidden) || (listPop && !listPop.hidden)) { closePops(); return; }
    if (player.getAttribute('data-layout') === 'wide' && state.drawer) closeDrawer();
  });

  /* ============================================================
     布局：按容器尺寸切三种形态
     ============================================================ */
  /* 横条呈现只调用既有控制器，媒体时钟、随机历史与音频所有权仍共用原实现。 */
  var stripLayout = $('stripLayout'), stripBar = $('stripBar');
  var progressPlayed = $('progressPlayed'), stripStars = stripLayout && stripLayout.querySelector('.strip-sparkles');
  if (progressPlayed && stripStars) {
    var progressStars = stripStars.cloneNode(true);
    progressStars.classList.add('progress-sparkles');
    progressPlayed.appendChild(progressStars);
  }
  var stripLyricAnimation = null, stripLyricSample = null;
  var stripLyricSeeking = false, stripLyricSeekUntil = 0;
  var stripLyricFontCache = null;
  var stripSmall = false, stripMotion = null, stripMotionRaf = 0, stripTransitions = 0;
  var layoutBackdropSize = null;
  var stripStopped = false;
  var stripInView = true;
  var stripSeekGesture = null, stripFlowAnimations = [], stripFlowRate = 1;
  var stripFlowRaf = 0, stripFlowRamp = null;
  var STRIP_IN = 192, STRIP_OUT = 224, STRIP_MOTION_MS = 220;
  function isStrip() { return player.getAttribute('data-layout') === 'strip'; }
  function choosePlayerLayout(w, h) {
    // 192 = 旧窄控制面112 + 最少80舞台；退出多留32px，稳定容纳安全区与标题。
    if (layout === 'strip' && h < STRIP_OUT) return 'strip';
    if (h <= STRIP_IN && w >= h * 1.5) return 'strip';
    return w >= 720 ? 'wide' : (h < 560 ? 'compact' : 'long');
  }
  /* 只在形态切换时移动真实节点；事件监听、媒体控制器与普通卡片完全共用。 */
  var stripTransport = controls.querySelector('.transport');
  var stripSharedButtons = ['modeBtn', 'prevBtn', 'playBtn', 'nextBtn', 'favBtn', 'muteBtn'];
  var stripMounts = [$('modeBtn'), stripTransport, $('favBtn'), volGroup, seek].map(function (el) {
    var marker = document.createComment('shared-control:' + (el.id || 'transport'));
    el.parentNode.insertBefore(marker, el);
    return { el: el, marker: marker };
  });
  function mountStripControls(enabled) {
    stripSharedButtons.forEach(function (id) { $(id).classList.toggle('strip-btn', enabled); $(id).hidden = false; });
    $('playBtn').classList.toggle('strip-play', enabled);
    stripTransport.classList.toggle('strip-transport', enabled);
    volGroup.classList.toggle('strip-volume', enabled); volGroup.hidden = false;
    $('volPop').classList.toggle('strip-volume-reveal', enabled);
    seek.classList.toggle('strip-seek', enabled);
    stripMounts.forEach(function (entry) {
      if (enabled) {
        if (entry.el === seek) stripBar.insertBefore(seek, $('stripIdentity'));
        else $('stripControls').appendChild(entry.el);
      } else entry.marker.parentNode.insertBefore(entry.el, entry.marker.nextSibling);
    });
  }
  function stripControlsVisible() {
    return isStrip() && stripLayout.matches(':has(.strip-bar:hover, .strip-cover:hover, :focus-visible, :active), [data-open="1"]');
  }
  function stripText(id, text) { var el = $(id); text = String(text || ''); if (el.textContent !== text) el.textContent = text; }
  /* ---------- 横条歌词的「写 / 读」两件套 ----------
   * 命中拆分时容器里是两个行节点（main 在上、sub 在下、括号已去），否则仍是
   * 单个文本节点 —— 非翻译歌一行 DOM 都不多。所有以 textContent 做比较/写入的
   * 地方都必须走这两个函数，否则「旧句 = 新句」的早退和转场覆盖层会按拼接后的
   * 文本误判（切句被当成同句跳过，星尘就不发射了）。
   * 读：拆开过就取记下来的原始文本；没拆过（含外部直接改 textContent 的情况）
   *     用 textContent 兜底，永不返回拼接串。 */
  function writeStripLyric(el, text) {
    if (!el) return;
    text = String(text || '');
    var split = splitLyricTranslation(text);
    el._stripRawText = text;
    if (!split) { if (el.textContent !== text) el.textContent = text; return; }
    var main = el.querySelector('.strip-lyric-main'), sub = el.querySelector('.strip-lyric-sub');
    if (main && sub) {
      if (main.textContent !== split.main) main.textContent = split.main;
      if (sub.textContent !== split.sub) sub.textContent = split.sub;
      return;
    }
    el.textContent = '';
    main = document.createElement('span');
    main.className = 'strip-lyric-main';
    main.textContent = split.main;
    sub = document.createElement('span');
    sub.className = 'strip-lyric-sub';
    sub.textContent = split.sub;
    el.appendChild(main);
    el.appendChild(sub);
  }
  function stripLyricRaw(el) {
    if (!el) return '';
    if (!el.querySelector('.strip-lyric-main')) return el.textContent;
    var raw = el._stripRawText;
    if (raw == null) {
      var sub = el.querySelector('.strip-lyric-sub');
      return el.querySelector('.strip-lyric-main').textContent + '（' + (sub ? sub.textContent : '') + '）';
    }
    return String(raw);
  }
  function stripLyricTextNodes(root) {
    var nodes = [], stack = [root], node, i;
    while (stack.length) {
      node = stack.pop();
      if (node.nodeType === 3) { if (node.nodeValue) nodes.push(node); continue; }
      if (node.nodeType !== 1) continue;
      for (i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]);
    }
    return nodes;
  }
  /* 取样边界按「行」算：没拆分时行就是覆盖层本身（与旧实现逐字一致），
   * 拆分后每行各自收敛，日文行与中文行都参与取样。 */
  function stripLyricRowBounds(node, root) {
    var parent = node && node.parentNode, row = root;
    if (parent && parent !== root && /strip-lyric-(main|sub)/.test(String(parent.className || ''))) row = parent;
    return { rect: row.getBoundingClientRect(), clipped: row.scrollHeight > row.clientHeight + 1 };
  }
  /* 全曲共用一个整数档：16–22px，两行行高 1.2，上下各留 4px。
   * 因而 56px 条最高 20px，64px 及更高的条最高 22px。只在曲目/歌词、
   * 几何或字体变化时量一次，不按当前句调号，也不在转场/播放帧里测量。
   * 用真实排版测全曲最长（最难折进两行）的一行，兼顾中英文断词差异。 */
  function syncStripLyricFont() {
    if (!stripLayout || !isStrip()) return;
    var context = stripLayout.querySelector('.strip-context'), lyric = $('stripLyric');
    var width = Math.floor(context.getBoundingClientRect().width), height = context.clientHeight;
    if (!(width > 0 && height >= 16 * 2.4)) return;
    var cs = getComputedStyle(lyric), lines = state.lyricLines;
    var upper = Math.max(16, Math.min(22, Math.floor((height - 8) / 2.4)));
    var font = cs.fontFamily + '|' + cs.fontWeight + '|' + cs.fontStyle + '|' + cs.letterSpacing;
    var cached = stripLyricFontCache;
    if (cached && cached.lines === lines && cached.generation === lyricGen && cached.width === width
      && cached.height === height && cached.font === font) return;
    clearStripLyricAnimation(); // 几何变化后，不留旧行形和旧坐标的星尘。
    var measure = document.createElement('span'), probes = [], size = 16;
    measure.className = 'strip-lyric-measure'; measure.setAttribute('aria-hidden', 'true');
    measure.style.width = width + 'px';
    for (var i = 0; i < lines.length; i++) {
      var probe = document.createElement('span');
      probe.className = 'strip-lyric';
      /* 探针用真实拆分后的形态量：拆过的句子按两行排，字号才选得准。 */
      writeStripLyric(probe, lines[i].text);
      probe.style.webkitLineClamp = 'unset'; probe.style.overflow = 'visible';
      measure.appendChild(probe); probes.push(probe);
    }
    context.appendChild(measure);
    try {
      for (var candidate = upper; candidate >= 16; candidate--) {
        measure.style.setProperty('--strip-lyric-font', candidate + 'px');
        var fits = true;
        // 一次写入，再批量读：每个候选只触发一次排版，不逐句写/读交错。
        for (var j = 0; j < probes.length; j++) {
          if (probes[j].getBoundingClientRect().height > candidate * 2.4 + 0.5) { fits = false; break; }
        }
        if (fits) { size = candidate; break; }
      }
    } finally { context.removeChild(measure); }
    stripLayout.style.setProperty('--strip-lyric-font', size + 'px');
    stripLyricFontCache = { lines: lines, generation: lyricGen, width: width, height: height, font: font,
      size: size, upper: upper };
  }
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', function () {
    stripLyricFontCache = null; syncStripLyricFont();
  });
  function resetStripLyricSample() {
    stripLyricSample = null;
    stripLyricSeeking = false; stripLyricSeekUntil = 0;
  }
  function markStripLyricDiscontinuity() {
    stripLyricSeeking = true;
    stripLyricSeekUntil = performance.now() + 500;
    clearStripLyricAnimation();
  }
  function stripLyricMotionAllowed() {
    return isStrip() && !stripLayout.hidden && !stripStopped && stripInView && !document.hidden && lyricHostVisible
      && !stripControlsVisible() && !stripMotion && !SHOT && !reducedMotion()
      && !audio.paused && !audio.ended && !audio.seeking && !stripLyricSeeking
      && performance.now() >= stripLyricSeekUntil && !(pendingSeek > 0);
  }
  /* 旧句「整句同时化开」：不再从左到右擦除，全部可见字在同一短时间窗起散。
   * 时长分两段：dissolve（旧句整句淡淡化开）+ tail（星尘自己飘完的余辉）。
   * 罐头要「更慢点」：消散与余辉基准整体 ×1.3，不改阅读/播放时钟。 */
  function stripLyricTransitionDuration(interval, nextInterval) {
    var pace = Math.max(0.35, Math.min(3.2, interval));
    var dissolve = Math.round((200 + pace * 80) * 1.3);
    var appear = Math.round((150 + pace * 40) * 1.3);
    var tail = Math.round((300 + pace * 150) * 1.3);
    var particles = dissolve + tail;
    if (nextInterval > 0) {
      /* 快歌仍用相邻句间隔封顶，不积压、不延误新句。 */
      dissolve = Math.min(dissolve, Math.round(Math.max(150, nextInterval * 650)));
      appear = Math.min(appear, Math.round(Math.max(110, nextInterval * 520)));
      particles = Math.min(particles, Math.round(Math.max(220, nextInterval * 900)));
    }
    /* 提前量：旧句在切句前就起雾，切句点已基本化开。 */
    var lead = Math.round(dissolve * 0.72);
    appear = Math.min(appear, particles - lead - 16);
    return { dissolve: dissolve, lead: lead, appear: appear, particles: particles };
  }
  function buildStripLyricTransition(previousIndex, nextIndex, time, instant, sample, trackUid) {
    var lines = state.lyricLines;
    if (instant || previousIndex < 0 || nextIndex < 0 || !sample
      || sample.uid !== trackUid || sample.generation !== lyricGen || sample.index !== previousIndex
      || !stripLyricMotionAllowed() || !lines[previousIndex] || !lines[nextIndex]) return null;
    var previous = lines[previousIndex], current = lines[nextIndex];
    if (!(current.t > previous.t) || !(time > sample.time + 0.001)) return null;
    var crossed = 0, last = previous.t;
    for (var i = previousIndex + 1; i <= nextIndex; i++) {
      var stamp = lines[i].t;
      if (stamp > previous.t + 0.001 && stamp <= current.t + 0.001 && stamp !== last) {
        crossed++; last = stamp;
      }
    }
    /* 媒体时钟可能一口气跨过多组歌词；只呈现最新句，不补播中间转场。 */
    if (crossed !== 1) return null;
    var nextInterval = 0;
    for (var j = nextIndex + 1; j < lines.length; j++) {
      if (lines[j].t > current.t + 0.001) { nextInterval = lines[j].t - current.t; break; }
    }
    var timing = stripLyricTransitionDuration(current.t - previous.t, nextInterval);
    return { index: nextIndex, generation: lyricGen, trackUid: trackUid,
      interval: current.t - previous.t, nextInterval: nextInterval,
      dissolveMs: timing.dissolve, leadMs: timing.lead, appearMs: timing.appear, particleMs: timing.particles };
  }
  /* ---------- 星尘消散的「句尾提前量」 ----------
   * 消散不再等切句那一刻才起手：按这句的节奏提前 lead 毫秒，先把旧句拆成雾，
   * 切句点再加速散尽，新句随后缓缓浮现。提前量用一次性定时器预约，不常驻 rAF；
   * seek / 暂停 / 悬停 / 离屏 / 换句都会取消（统一走 clearStripLyricAnimation）。 */
  var stripLyricLead = null;
  function cancelStripLyricLead() {
    if (!stripLyricLead) return;
    if (stripLyricLead.leadTimer) clearTimeout(stripLyricLead.leadTimer);
    if (stripLyricLead.swapTimer) clearTimeout(stripLyricLead.swapTimer);
    stripLyricLead = null;
  }
  function stripLyricLeadPlan(index) {
    var lines = state.lyricLines, current = lines[index], next = lines[index + 1];
    if (!current || !next || !(next.t > current.t)) return null;
    var nextInterval = 0;
    for (var j = index + 2; j < lines.length; j++) {
      if (lines[j].t > next.t + 0.001) { nextInterval = lines[j].t - next.t; break; }
    }
    var timing = stripLyricTransitionDuration(next.t - current.t, nextInterval);
    if (!(timing.lead > 0)) return null;
    return { index: index, nextIndex: index + 1, interval: next.t - current.t, nextInterval: nextInterval,
      dissolveMs: timing.dissolve, leadMs: timing.lead, appearMs: timing.appear, particleMs: timing.particles };
  }
  function syncStripLyricLead() {
    if (stripLyricLead && stripLyricLead.index === lyricIndex
      && stripLyricLead.uid === (state.currentUid || '') && stripLyricLead.generation === lyricGen) return;
    scheduleStripLyricLead();
  }
  function scheduleStripLyricLead() {
    cancelStripLyricLead();
    if (lyricIndex < 0 || !stripLyricMotionAllowed() || state.page !== 'play') return;
    var plan = stripLyricLeadPlan(lyricIndex);
    if (!plan) return;
    var now = audio.currentTime;
    if (!isFinite(now)) return;
    var nextT = state.lyricLines[plan.nextIndex].t;
    var leadDelay = (nextT - plan.leadMs / 1000 - now) * 1000;
    if (!(leadDelay >= 16)) return;             // 来不及提前，交给切句时的兑底路径
    var token = { leadTimer: 0, swapTimer: 0, index: plan.index,
      uid: state.currentUid || '', generation: lyricGen, plan: plan };
    token.leadTimer = setTimeout(function () {
      if (stripLyricLead !== token) return;
      beginStripLyricLead(token);
    }, leadDelay);
    /* 切句点也预约一下：timeupdate 只有 ~4Hz，靠它推进会让新句迟到最多 250ms，
     * 旧句已散尽就会出现空白。多一枚一次性定时器把切句钉在拍点上；
     * audio.currentTime 可能略滞后于墙钟，所以到点没推进索引就再补几次
     * （最多 4 次 ≈ 100ms），timeupdate 先到就自然取消。 */
    function tryStripLyricSwap() {
      if (stripLyricLead !== token) return;
      updateLyricIndex(false);
      if (stripLyricLead === token && lyricIndex === token.index
        && (token.swapTries = (token.swapTries || 0) + 1) < 4) token.swapTimer = setTimeout(tryStripLyricSwap, 24);
    }
    token.swapTimer = setTimeout(tryStripLyricSwap, (nextT - now) * 1000 + 12);
    stripLyricLead = token;
  }
  function beginStripLyricLead(token) {
    if (!stripLyricMotionAllowed()) return;
    var lines = state.lyricLines, el = $('stripLyric');
    if (!lines || !el || lyricIndex !== token.index || (state.currentUid || '') !== token.uid
      || lyricGen !== token.generation || !lines[token.index]) return;
    var text = stripLyricRaw(el);
    if (!text) return;
    var plan = token.plan;
    var motion = startStripLyricDissolve(text, {
      index: plan.nextIndex, generation: lyricGen, trackUid: token.uid,
      interval: plan.interval, nextInterval: plan.nextInterval,
      dissolveMs: plan.dissolveMs, leadMs: plan.leadMs, appearMs: plan.appearMs, particleMs: plan.particleMs
    }, token.index);
    if (!motion) return;
    /* 主槽先隐起来，画面只留正在起雾的旧句；新句到切句点再淡入。 */
    el.style.visibility = 'hidden';
  }
  /* 只收动画与覆盖层/星尘，不动「句尾提前量」预约（提前量起雾时要保住切句定时器）。 */
  function clearStripLyricMotion() {
    var host = $('stripLyric');
    if (host && host.style.visibility === 'hidden') host.style.visibility = '';
    if (!stripLyricAnimation) return;
    var previous = stripLyricAnimation;
    stripLyricAnimation = null;
    if (previous.raf) cancelAnimationFrame(previous.raf);
    previous.animations.forEach(function (anim) { try { anim.cancel(); } catch (e) {} });
    if (previous.outgoing && previous.outgoing.parentNode) previous.outgoing.parentNode.removeChild(previous.outgoing);
    if (previous.dust && previous.dust.parentNode) previous.dust.parentNode.removeChild(previous.dust);
  }
  function clearStripLyricAnimation() {
    cancelStripLyricLead();
    clearStripLyricMotion();
  }
  function stripLyricRandom(seed) {
    var value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return value - Math.floor(value);
  }
  /* 可见字形的真实边界：两行、换行、省略号覆盖区都以 Range 为准。
   * 被 clamp 掉的字不进取样，也不发射粒子。 */
  function stripLyricVisibleGlyphs(outgoing) {
    /* 拆分后的旧句覆盖层不再只有一个文本节点：这里按所有行内文本节点依次取样
     * （main 行、sub 行都参与），凡是只认 firstChild 的写法都会在日文+中文双行
     * 上漏掉整行中文的字形 —— 星尘只从半句喷出来。 */
    var nodes = stripLyricTextNodes(outgoing), textRect = outgoing.getBoundingClientRect();
    var range = document.createRange();
    var glyphs = [], minX = Infinity, maxX = -Infinity;
    var textStyle = getComputedStyle(outgoing), lineHeight = parseFloat(textStyle.lineHeight);
    var ellipsisWidth = parseFloat(textStyle.fontSize);
    for (var n = 0; n < nodes.length; n++) {
      var node = nodes[n], text = node.nodeValue || '', offset = 0;
      var bounds = stripLyricRowBounds(node, outgoing);
      while (offset < text.length) {
        var length = text.charCodeAt(offset) >= 0xD800 && text.charCodeAt(offset) <= 0xDBFF ? 2 : 1;
        range.setStart(node, offset); range.setEnd(node, Math.min(text.length, offset + length));
        var rect = range.getBoundingClientRect();
        var clipped = bounds.clipped;
        if (rect.top > bounds.rect.bottom) break;
        var ellipsis = clipped && rect.top > bounds.rect.top + lineHeight * 0.5
          && rect.right > bounds.rect.right - ellipsisWidth;
        var visible = !ellipsis && /\S/.test(text.slice(offset, offset + length)) && rect.width > 0
          && rect.top >= bounds.rect.top - 1 && rect.bottom <= bounds.rect.bottom + 1
          && rect.left >= bounds.rect.left - 1 && rect.right <= bounds.rect.right + 1;
        if (visible) {
          glyphs.push({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
            text: text.slice(offset, offset + length) });
          minX = Math.min(minX, rect.left); maxX = Math.max(maxX, rect.right);
        }
        offset += length;
      }
    }
    return { glyphs: glyphs, textRect: textRect, minX: minX, maxX: maxX,
      width: maxX > minX ? maxX - minX : textRect.width };
  }
  function stripLyricDustOrigins(outgoing, count) {
    var barRect = stripBar.getBoundingClientRect(), map = stripLyricVisibleGlyphs(outgoing);
    var origins = [], glyphs = map.glyphs, i;
    for (i = 0; i < count; i++) {
      var glyph = glyphs[Math.min(glyphs.length - 1, Math.floor((i + 0.5) * glyphs.length / count))];
      origins.push(glyph
        ? { x: (glyph.left + glyph.right) / 2 - barRect.left, y: (glyph.top + glyph.bottom) / 2 - barRect.top }
        : { x: map.textRect.left + map.textRect.width / 2 - barRect.left,
          y: map.textRect.top + map.textRect.height / 2 - barRect.top });
    }
    return { parent: stripBar, parentRect: barRect, origins: origins, glyphs: map };
  }
  function stripLyricStarColor(index) {
    var probe = document.createElement('span');
    probe.style.color = 'var(--strip-star-' + (index % 6) + ')';
    stripBar.appendChild(probe);
    var color = getComputedStyle(probe).color;
    stripBar.removeChild(probe);
    return color || 'rgb(226, 214, 196)';
  }
  /* 星尘强度：罐头要「比现在弱 10%」，取相对值而非减 10 个百分点（滑杆 50%→45%）。
   * 这是唯一旋钮：数量、位移、出生窗、亮度基调同组缩放。
   * 精灵渐变 alpha / glow / core 是不随强度变化的硬常数 —— 本轮不再叠加额外 0.9，
   * 否则会连乘成 20%+ 的骤弱；0.45 本身已让整体可见强度稍弱。 */
  var STRIP_DUST_STRENGTH = 0.45;
  /* 每色一张精灵：白亮芯 + 彩色径向柔光，模仿参考稿的 sprite 材质，
   * 不再是实心纯色圆。同一轮转场里每种色只生成一次，逐帧 drawImage。 */
  var stripDustSpriteCache = {};
  function stripLyricDustSprite(color) {
    var key = String(color) + '|' + STRIP_DUST_STRENGTH.toFixed(2);
    if (stripDustSpriteCache[key]) return stripDustSpriteCache[key];
    var size = 64, cv = document.createElement('canvas');
    cv.width = cv.height = size;
    var c = cv.getContext('2d');
    var rgb = (color.match(/\d+/g) || [230, 220, 205]).slice(0, 3).map(Number);
    var toRgba = function (a) { return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + a + ')'; };
    var g = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.98)');
    g.addColorStop(0.10, 'rgba(255,255,255,0.86)');
    g.addColorStop(0.22, toRgba(0.62));
    g.addColorStop(0.46, toRgba(0.24));
    g.addColorStop(0.72, toRgba(0.07));
    g.addColorStop(1, toRgba(0));
    c.fillStyle = g; c.fillRect(0, 0, size, size);
    stripDustSpriteCache[key] = cv;
    return cv;
  }
  function createStripLyricDust(outgoing, transition) {
    var budget = Math.round((stripSmall ? 200 : 320) * STRIP_DUST_STRENGTH);
    var glyphs = stripLyricVisibleGlyphs(outgoing).glyphs;
    var layer = document.createElement('canvas'), particles = [], i;
    layer.className = 'strip-lyric-dust'; layer.setAttribute('aria-hidden', 'true');
    stripBar.appendChild(layer);
    var bar = stripBar.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    var width = Math.max(1, Math.round(bar.width)), height = Math.max(1, Math.round(bar.height));
    layer.width = Math.round(width * dpr); layer.height = Math.round(height * dpr);
    layer.style.width = width + 'px'; layer.style.height = height + 'px';
    var ctx = layer.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var colors = [];
    for (i = 0; i < 6; i++) colors.push(stripLyricStarColor(i));
    var lyricColor = getComputedStyle(outgoing).color || colors[0];
    colors.push(lyricColor);
    if (glyphs.length && ctx) {
      var step = Math.max(2, Math.round(parseFloat(getComputedStyle(outgoing).fontSize) / 7));
      /* 整句均摊：先按可见字数均分，余数逐个补到前几个字；
       * 不再为了凑预算从数组尾部删，避免后几个字完全没有粒子。 */
      var perGlyph = Math.floor(budget / glyphs.length);
      var leftover = budget - perGlyph * glyphs.length;
      var off = document.createElement('canvas'), octx = off.getContext('2d', { willReadFrequently: true });
      var font = getComputedStyle(outgoing).font;
      glyphs.forEach(function (glyph, glyphIndex) {
        var gw = Math.max(2, Math.ceil(glyph.right - glyph.left) + 2);
        var gh = Math.max(2, Math.ceil(glyph.bottom - glyph.top) + 2);
        if (off.width < gw) off.width = gw;
        if (off.height < gh) off.height = gh;
        octx.clearRect(0, 0, gw, gh);
        octx.font = font; octx.fillStyle = '#fff';
        octx.textAlign = 'center'; octx.textBaseline = 'middle';
        octx.fillText(glyph.text, gw / 2, gh / 2);
        /* 步长必须是这张小图的真实宽 gw（不是离屏画布宽），
         * 否则只有顶部几行被采到，粒子全堆到字上方——“头顶冒泡”的根因。 */
        var pixels = octx.getImageData(0, 0, gw, gh).data, hits = [];
        for (var py = 1; py < gh - 1; py += step) for (var px = 1; px < gw - 1; px += step) {
          if (pixels[(py * gw + px) * 4 + 3] > 96) hits.push({ x: px, y: py });
        }
        var midX = (glyph.left + glyph.right) / 2 - bar.left;
        var midY = (glyph.top + glyph.bottom) / 2 - bar.top;
        var qx = gw / 2, qy = gh / 2;
        var quota = perGlyph + (glyphIndex < leftover ? 1 : 0);
        for (var n = 0; n < quota && hits.length; n++) {
          var hit = hits[Math.floor(stripLyricRandom(transition.index * 97 + glyphIndex * 13 + n * 29) * hits.length)];
          var seed = transition.index * 17 + particles.length * 31 + glyphIndex;
          var rx = stripLyricRandom(seed), ry = stripLyricRandom(seed + 7);
          var ox = (hit.x - qx) / Math.max(1, qx);
          var oy = (hit.y - qy) / Math.max(1, qy);
          var kind = ry > 0.93 ? 'flare' : (ry > 0.8 ? 'nebula' : 'dot');
          particles.push({
            x: midX + (hit.x - qx), y: midY + (hit.y - qy),
            /* 从字面向外散开，位移量按参考的几十 px/s 量级，不再一味做小。 */
            vx: (ox * 34 + (rx - 0.5) * 42) * (0.55 + STRIP_DUST_STRENGTH * 0.6),
            vy: (oy * 22 + (ry - 0.5) * 30 - 12) * (0.55 + STRIP_DUST_STRENGTH * 0.6),
            amp: 1.4 + rx * 4.2, phase: ry * Math.PI * 2,
            glow: (kind === 'nebula' ? 9 + rx * 7 : kind === 'flare' ? 7 + rx * 5 : 3.4 + rx * 2.6),
            core: kind === 'flare' ? 1.5 : kind === 'nebula' ? 0.7 : 0.95,
            kind: kind, trail: ry < 0.22,
            color: colors[Math.floor(stripLyricRandom(seed + 3) * colors.length)]
          });
        }
      });
      /* 极端长句仍超预算时，按整句均匀步长抽样，而不是砍掉后半句。 */
      if (particles.length > budget) {
        var kept = [], stride = particles.length / budget;
        for (i = 0; i < budget; i++) kept.push(particles[Math.floor(i * stride)]);
        particles = kept;
      }
    }
    return { layer: layer, ctx: ctx, particles: particles,
      width: width, height: height, started: 0 };
  }
  /* 整句同时消散：旧句不左→右擦除，而是整体缓缓淡化；
   * 星尘在同一个短时间窗内从全句真实字迹同时释放，出生延迟不依赖 x/sweep/字符顺序。
   * 只靠 opacity + 轻微 blur 化开，不加 shader。 */
  function stripLyricEase(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }
  /* 起散短窗：约 dissolve 的前 38%，逐粒子随机抖动，避免“一下全爆”也不退回空间扫描。 */
  var STRIP_DUST_BIRTH_SPAN = 0.38;
  function paintStripLyricDust(motion, now) {
    var dust = motion.dustState;
    if (!dust || !dust.ctx || !motion.started) return false;
    var elapsed = now - motion.started;
    var dissolveMs = motion.transition.dissolveMs;
    var tail = Math.max(120, motion.transition.particleMs - dissolveMs);
    var total = dissolveMs + tail + 80;
    var alive = false;
    /* 1) 旧句整体淡化：进度 0→1 铺满整个 dissolve 时段，不分区、不擦除。 */
    var progress = stripLyricEase(elapsed / Math.max(1, dissolveMs));
    if (progress >= 1) {
      motion.outgoing.style.opacity = '0';
      motion.outgoing.style.filter = '';
    } else {
      motion.outgoing.style.opacity = String(1 - progress);
      var blur = progress * 0.8;
      motion.outgoing.style.filter = blur > 0.05 ? 'blur(' + blur.toFixed(2) + 'px)' : '';
    }
    /* 2) 粒子：同一短窗起散，与旧句淡化同时展开。 */
    dust.ctx.clearRect(0, 0, dust.width, dust.height);
    dust.ctx.globalCompositeOperation = 'lighter';
    var birthSpan = dissolveMs * STRIP_DUST_BIRTH_SPAN;
    for (var i = 0; i < dust.particles.length; i++) {
      var p = dust.particles[i];
      var birth = stripLyricRandom(i + 5) * birthSpan;
      var age = elapsed - birth;
      if (age <= 0) { if (elapsed < total) alive = true; continue; }
      if (age >= tail) continue;
      alive = true;
      var sec = age / 1000, life = age / tail;
      var fadeIn = Math.min(1, age / 80);
      var fadeOut = Math.max(0, 1 - Math.max(0, life - 0.16) / 0.84);
      var alpha = fadeIn * fadeOut * (0.35 + 0.6 * STRIP_DUST_STRENGTH);
      if (alpha < 0.02) continue;
      var x = p.x + p.vx * sec + Math.sin(sec * 5.2 + p.phase) * p.amp * sec;
      var y = p.y + p.vy * sec - 3 * sec * sec;
      x = Math.max(2, Math.min(dust.width - 2, x));
      y = Math.max(2, Math.min(dust.height - 2, y));
      var shrink = 0.86 + 0.3 * Math.min(1, life);
      /* 细尾迹：沿速度反方向一条短线，只给少量粒子，模仿参考的 glint。 */
      if (p.trail && age > 60) {
        dust.ctx.globalAlpha = alpha * 0.34;
        dust.ctx.strokeStyle = p.color; dust.ctx.lineWidth = 0.6;
        dust.ctx.beginPath(); dust.ctx.moveTo(x, y);
        dust.ctx.lineTo(x - p.vx * 0.045, y - p.vy * 0.045); dust.ctx.stroke();
      }
      /* 彩色径向柔光 sprite（白亮芯 + 色环）。 */
      var sprite = stripLyricDustSprite(p.color), g = p.glow * shrink;
      dust.ctx.globalAlpha = alpha * (p.kind === 'nebula' ? 0.5 : 0.62);
      dust.ctx.drawImage(sprite, x - g, y - g, g * 2, g * 2);
      /* 星芒：少量，短十字 + 白芯。 */
      if (p.kind === 'flare') {
        var ray = (3.2 + 3.4 * (1 - Math.min(1, life))) * (0.5 + STRIP_DUST_STRENGTH);
        dust.ctx.globalAlpha = alpha * 0.5;
        dust.ctx.strokeStyle = 'rgba(255,255,255,0.9)'; dust.ctx.lineWidth = 0.7;
        dust.ctx.beginPath();
        dust.ctx.moveTo(x - ray, y); dust.ctx.lineTo(x + ray, y);
        dust.ctx.moveTo(x, y - ray); dust.ctx.lineTo(x, y + ray); dust.ctx.stroke();
      }
      /* 白亮芯：所有粒子都有一点，flare/普通更亮。 */
      dust.ctx.globalAlpha = Math.min(1, alpha * (p.kind === 'nebula' ? 0.5 : 0.95));
      dust.ctx.fillStyle = '#ffffff';
      dust.ctx.beginPath();
      dust.ctx.arc(x, y, Math.max(0.4, p.core * shrink), 0, Math.PI * 2);
      dust.ctx.fill();
    }
    dust.ctx.globalAlpha = 1;
    dust.ctx.globalCompositeOperation = 'source-over';
    return alive || elapsed < total;
  }
  function runStripLyricDust(motion) {
    if (stripLyricAnimation !== motion) return;
    var alive = paintStripLyricDust(motion, performance.now());
    if (!alive) {
      motion.raf = 0;
      if (stripLyricAnimation === motion) clearStripLyricMotion();
      return;
    }
    motion.raf = requestAnimationFrame(function () { runStripLyricDust(motion); });
  }
  /* 建立旧句覆盖层 + 星尘。旧句不再需要 mask 遮罩：整句同时淡化，
   * 星尘在全句真实字迹上同一短窗释放（不再有左→右前沿）。
   * leadIndex >= 0 表示这是「句尾提前量」起的雾，切句点只淡入新句。 */
  function startStripLyricDissolve(oldText, transition, leadIndex) {
    var el = $('stripLyric');
    if (!oldText || !transition) return null;
    clearStripLyricMotion();
    var outgoing = document.createElement('span');
    outgoing.className = 'strip-lyric strip-lyric-previous';
    outgoing.setAttribute('aria-hidden', 'true');
    writeStripLyric(outgoing, oldText);   // 旧句覆盖层也按真实拆分形态排，星尘才落在真字迹上
    el.parentNode.appendChild(outgoing);
    var dust = createStripLyricDust(outgoing, transition);
    var motion = {
      outgoing: outgoing, dust: dust.layer, dustState: dust, animations: [], raf: 0,
      transition: transition, started: performance.now(),
      leadIndex: leadIndex == null ? -1 : leadIndex, appearMs: transition.appearMs || 240
    };
    stripLyricAnimation = motion;
    motion.raf = requestAnimationFrame(function () { runStripLyricDust(motion); });
    return motion;
  }
  /* 切句点：提前量已经起雾，这里只把新句从透明缓缓推到不透明，旧句继续散完。 */
  function finishStripLyricLead(text) {
    var motion = stripLyricAnimation, el = $('stripLyric');
    if (!motion) return;
    motion.leadIndex = -1;
    if (el) { el.style.visibility = ''; writeStripLyric(el, text); el.title = text; }
    if (!el || !text || !el.animate) return;
    motion.animations.push(el.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: motion.appearMs, easing: 'cubic-bezier(.22,.61,.36,1)', fill: 'forwards'
    }));
  }
  function renderStripLyric(text, transition) {
    var el = $('stripLyric');
    text = String(text || '');
    /* 句尾提前量还在跑：切句点只收尾新句，旧句覆盖层与星尘继续散完。 */
    if (stripLyricAnimation && stripLyricAnimation.leadIndex >= 0
      && stripLyricAnimation.leadIndex === lyricIndex - 1) { finishStripLyricLead(text); return; }
    var previous = stripLyricRaw(el);
    /* 与「原始未拆分文本」比：拆开过的句子 textContent 是两行拼接串，
     * 直接比 textContent 会把切句误判成同句，转场整体被跳过。 */
    if (previous === text) return;
    clearStripLyricAnimation();
    writeStripLyric(el, text); el.title = text;
    var old = previous;
    if (!old || !text || !transition || !stripLyricMotionAllowed() || !el.animate) return;
    var motion = startStripLyricDissolve(old, transition, -1);
    if (!motion) return;
    motion.animations.push(el.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: transition.appearMs, easing: 'cubic-bezier(.22,.61,.36,1)', fill: 'forwards'
    }));
  }
  function renderStrip(lyricTransition) {
    if (!stripLayout) return;
    /* 横条只是呈现层。它被挂在 renderTrack/renderProgress/renderPlayState 末尾，
     * 而那几个函数在 playTrack() 主链路里 —— 这里一旦抛异常就会打断 loadAudio，
     * 表现为「切歌后接管播放 / 播放失败」。所以整块兜住：横条出错不许影响播放。 */
    try { syncStripAmbient(); if (isStrip()) renderStripInner(lyricTransition); } catch (e) { if (!renderStrip._warned) { renderStrip._warned = true; if (window.console) console.warn('[player] strip render failed', e); } }
  }
  function syncStripAmbient() {
    if (!stripLayout) return;
    var visible = !stripStopped && stripInView && !document.hidden && lyricHostVisible
      && player.getAttribute('data-strip-ambient') === '1';
    var allowed = visible && !SHOT && !reducedMotion();
    if (!allowed && (stripSeekGesture || stripFlowRamp || stripFlowRate !== 1)) resetStripSeekEffect();
    /* 暂停时主动 seek 也给一次有界反馈；自然暂停/隐藏不会留下动画时钟。 */
    var moving = allowed && ((!audio.paused && !audio.ended) || !!stripSeekGesture || !!stripFlowRamp);
    var changed = stripLayout.getAttribute('data-ambient-motion') !== (moving ? '1' : '0');
    setAttrIf(stripLayout, 'data-ambient-motion', moving ? '1' : '0');
    setAttrIf(player, 'data-progress-motion', moving ? '1' : '0');
    if (changed) cacheStripFlowAnimations();
  }
  function setStripFlowRate(rate) {
    stripFlowRate = rate;
    stripFlowAnimations.forEach(function (a) {
      if (a.playState === 'idle') return;
      /* updatePlaybackRate 保留当前时间，不用重设 duration/动画类来加速。 */
      if (typeof a.updatePlaybackRate === 'function') a.updatePlaybackRate(rate);
      else a.playbackRate = rate;
    });
  }
  function cacheStripFlowAnimations() {
    if (!player || typeof player.getAnimations !== 'function') return;
    stripFlowAnimations = player.getAnimations({ subtree: true }).filter(function (a) {
      return a.animationName === 'strip-ambient-flow';
    });
    setStripFlowRate(stripFlowRate);
  }
  function resetStripSeekEffect() {
    if (stripFlowRaf) cancelAnimationFrame(stripFlowRaf);
    stripFlowRaf = 0; stripFlowRamp = null; stripSeekGesture = null;
    setStripFlowRate(1);
    if (stripLayout) setAttrIf(stripLayout, 'data-seek-effect', 'idle');
    if (player) setAttrIf(player, 'data-seek-effect', 'idle');
  }
  function setStripSeekEffect(mode) {
    if (stripFlowRaf) cancelAnimationFrame(stripFlowRaf);
    stripFlowRaf = 0; stripFlowRamp = null;
    setAttrIf(stripLayout, 'data-seek-effect', mode);
    setAttrIf(player, 'data-seek-effect', mode);
    syncStripAmbient(); cacheStripFlowAnimations();
    setStripFlowRate(mode === 'drag' ? 3.8 : 1.25);
  }
  function settleStripFlow(now) {
    stripFlowRaf = 0;
    if (!stripFlowRamp) return;
    var t = Math.min(1, Math.max(0, (now - stripFlowRamp.at) / 1400));
    setStripFlowRate(1 + (stripFlowRamp.from - 1) * Math.pow(1 - t, 3));
    if (t < 1) stripFlowRaf = requestAnimationFrame(settleStripFlow);
    else {
      stripFlowRamp = null; setStripFlowRate(1);
      setAttrIf(stripLayout, 'data-seek-effect', 'idle'); syncStripAmbient();
      setAttrIf(player, 'data-seek-effect', 'idle');
    }
  }
  function finishStripSeekEffect(e) {
    if (!stripSeekGesture || stripSeekGesture.id !== e.pointerId) return;
    var wasDragging = stripSeekGesture.dragging;
    stripSeekGesture = null;
    if (e.type === 'pointercancel' || document.hidden || reducedMotion()) {
      resetStripSeekEffect(); syncStripAmbient(); return;
    }
    /* 唯一新增 rAF 是这段 1.4 秒的速率回落，结束即停；不画粒子、不读 DOM 几何。 */
    setAttrIf(stripLayout, 'data-seek-kind', wasDragging ? 'drag' : 'press');
    setAttrIf(stripLayout, 'data-seek-effect', 'settle');
    setAttrIf(player, 'data-seek-kind', wasDragging ? 'drag' : 'press');
    setAttrIf(player, 'data-seek-effect', 'settle');
    stripFlowRamp = { from: stripFlowRate, at: performance.now() };
    if (stripFlowRaf) cancelAnimationFrame(stripFlowRaf);
    stripFlowRaf = requestAnimationFrame(settleStripFlow);
  }
  function renderStripInner(lyricTransition) {
    var t = currentTrack(), d = trackDuration(t), p = liveProgress();
    d = isFinite(d) && d > 0 ? d : 0;
    p = isFinite(p) ? Math.max(0, d ? Math.min(p, d) : p) : 0;
    stripText('stripTitle', t ? t.title : '还没有曲目');
    stripText('stripArtist', t ? t.author : '');
    $('stripIdentity').title = t ? t.title + (t.author ? ' · ' + t.author : '') : '';
    var line = state.lyricLines && state.lyricLines[lyricIndex];
    renderStripLyric(line && line.text ? line.text : '', lyricTransition);
    stripText('stripNow', fmtTime(p)); stripText('stripTotal', d ? fmtTime(d) : '--:--');
    stripBar.style.setProperty('--strip-fill', (d ? p / d * 100 : 0).toFixed(3) + '%');
    setAttrIf(stripBar, 'data-progress', !d || p <= 0 ? 'empty' : (p >= d ? 'full' : 'partial'));
    stripText('stripVolValue', (state.muted ? 0 : Math.round(state.volume * 100)) + '%');
  }
  function setAttrIf(el, name, value) {
    if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  }
  /* ============================================================
     宿主标题带交互区：横条在矮高度下会整条落进宿主的 44px 顶部原生拖动带
     （宿主 CSS: ._tileTop_19ca0 { top:0; left:0; right:0; height:var(--titlebar-h, 44px);
       pointer-events:none; -webkit-app-region:drag } ）。那条 -webkit-app-region:drag
     由 Electron 原生层命中，DOM 层的 pointer-events:none 压不住，指针会被宿主
     当成「拖窗口」吃掉，于是 iframe 内的点击/拖拽迟到或丢失 —— 这就是「越矮越卡」。

     解法（宿主官方通道）：上报这些控件的矩形给宿主，宿主在其上方盖一层
     ._appTitlebarInteractiveRegion（宿主 CSS 明确写 -webkit-app-region:no-drag），
     从而在这几个矩形里保留原生事件。

     宿主侧实测依据（host 1.1.7-beta）：
       ChatTranscript 中 setInteractiveRegions 能力声明
         { name:'hana.surface.set-interactive-regions', allowedSlots:['card'],
           requiresGrant:false, handle(){ …; return { applied:true } } }
       → 聊天流卡（surfaceKind=home）在支持范围内；APPS.md「只限黑板/拆窗主卡」是过时口径。
       → requiresGrant:false ⇒ **不需要任何 manifest 权限**；本项目 minAppVersion
         已是 0.1017.0（≥ 要求的 0.950.0），无需扩权。

     契约要点（APPS.md「标题栏内的交互区域」）：
       · 坐标是 iframe 视口 CSS px（= getBoundingClientRect 的值），不含 DPR；
       · 每次调用替换完整集合，最多 64 个矩形；隐藏控件要从集合移除；
       · 布局/滚动/尺寸变化后重新测量上报，合并同一帧的变化并跳过未改变的集合；
       · 不支持（旧宿主/未握手/unready）时会明确失败 ⇒ 必须静默降级。
     ============================================================ */
  var interactiveRegionsRaf = 0, interactiveRegionKey = '';
  var interactiveRegionsState = { applied: false, lastError: '', count: 0 };
  /* 每次现查，不缓存「支持与否」：宿主可能晚挂载能力，回放/reload 后也要能重新识别。 */
  function hostInteractiveRegions() {
    var hana = window.hana;
    var fn = hana && hana.surface && hana.surface.setInteractiveRegions;
    if (typeof fn !== 'function') return null;
    return function (regions) { return window.hana.surface.setInteractiveRegions(regions); };
  }
  /* 集合内容：横条里真正可交互的东西。seek 铺满整条（它就是拖进度的命中区），
   * 其余逐个上报共享控件；音量浮层展开时才把它的矩形算进来。 */
  function stripInteractiveRectangles() {
    if (!isStrip() || document.hidden) return [];
    var list = [seek];
    ['playBtn', 'prevBtn', 'nextBtn', 'modeBtn', 'favBtn', 'muteBtn'].forEach(function (id) {
      var el = $(id);
      if (el) list.push(el);
    });
    if (volPopShown && volGroup) list.push(volGroup);
    var out = [];
    list.forEach(function (el) {
      if (!el || el.hidden || el.offsetParent === null) return;
      var r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) return;
      out.push({ x: r.left, y: r.top, width: r.width, height: r.height });
    });
    /* 上限保护：契约硬限制 64 个，超了整次调用失败。 */
    if (out.length > 64) out.length = 64;
    return out;
  }
  function pushInteractiveRegions() {
    interactiveRegionsRaf = 0;
    var set = hostInteractiveRegions();
    if (!set) return;                       // 不支持 → 降级为现状，什么都不做
    var rects = stripInteractiveRectangles();
    /* 跳过未改变的集合（契约要求），也避免悬停/拖动时反复 IPC。 */
    var key = rects.map(function (r) {
      return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)].join(',');
    }).join(';');
    if (key === interactiveRegionKey) return;
    interactiveRegionKey = key;
    interactiveRegionsState.count = rects.length;
    try {
      var res = set(rects);
      Promise.resolve(res).then(function (v) {
        interactiveRegionsState.applied = !!(v && v.applied);
        interactiveRegionsState.lastError = '';
      })['catch'](fail);
    } catch (e) { fail(e); }
    function fail(e) {
      /* 宿主不支持／未握手／unready 会明确失败：静默降级，绝不影响现有交互。 */
      interactiveRegionsState.applied = false;
      interactiveRegionsState.lastError = (e && (e.code || e.message)) || String(e);
      if (window.console && console.warn) console.warn('[player] setInteractiveRegions 降级', interactiveRegionsState.lastError);
    }
  }
  /* 随布局更新（合并同一帧）——挂在既有 ResizeObserver / 布局变化节奏上，不进逐帧路径。 */
  function syncInteractiveRegions() {
    if (interactiveRegionsRaf) return;
    interactiveRegionsRaf = requestAnimationFrame(pushInteractiveRegions);
  }
  function closeStripInteraction() {
    resetStripSeekEffect(); clearStripLyricAnimation();
    stripLayout.removeAttribute('data-open');
    closeVolPop(); volDragging = false; rangePointers = {};
  }
  /* 控件组当前可见项的真实占宽（含间距）。只在布局/尺寸变化时量，不进逐帧路径。
   * 用子项 rect 求和而不是 scrollWidth：flex 不换行时 scrollWidth 不可靠。 */
  function stripControlsWidth() {
    var kids = Array.prototype.filter.call($('stripControls').children, function (el) {
      return el.offsetParent !== null && !el.hidden && getComputedStyle(el).display !== 'none';
    });
    if (!kids.length) return 0;
    var gap = parseFloat(getComputedStyle($('stripControls')).columnGap) || 0;
    var total = 0;
    kids.forEach(function (el) { total += el.getBoundingClientRect().width; });
    return total + (kids.length - 1) * gap;
  }
  /* 掉队顺序：先丢最边缘的次要键（音量→喜欢→模式），transport 是**整体**——
   * 三键要么都在要么都不在（丢半个 transport 会剩个孤零零的「上一首」，很怪）。
   * 播放键永不丢。不折叠、不收进二级面板。按真实占宽逐级丢。 */
  var STRIP_DROP_ORDER = [
    ['volGroup'],
    ['favBtn'],
    ['modeBtn'],
    ['prevBtn', 'nextBtn']
  ];
  function setGroupHidden(ids, hidden) {
    for (var i = 0; i < ids.length; i++) {
      var el = $(ids[i]);
      if (!el) continue;
      if (hidden && !el.hidden && el.id === 'volGroup') closeStripVolumeForLayout();
      el.hidden = hidden;
    }
  }
  function arrangeStripControls(avail) {
    var k;
    for (k = 0; k < STRIP_DROP_ORDER.length; k++) setGroupHidden(STRIP_DROP_ORDER[k], false);
    for (k = 0; k < STRIP_DROP_ORDER.length; k++) {
      if (stripControlsWidth() <= avail + 0.5) break;
      setGroupHidden(STRIP_DROP_ORDER[k], true);
    }
  }
  function arrangeStrip(w, h) {
    // 高度随容器收放，上下正常各留 12px；上下限防止横条过薄或变成大卡。
    player.style.setProperty('--strip-height', Math.max(56, Math.min(96, h - 24)) + 'px');
    // 按钮与身份文字尺寸固定；封面增大后按剩余真实宽度退让。
    stripSmall = w < 480;
    stripLayout.setAttribute('data-small', stripSmall ? '1' : '0');
    stripLayout.setAttribute('data-medium', w < 600 ? '1' : '0');
    var gap = Math.max(8, Math.min(16, 8 + (w - 400) / 50));
    stripLayout.style.setProperty('--strip-gap', gap.toFixed(2) + 'px');
    stripLayout.style.setProperty('--strip-transport-gap', Math.max(6, Math.min(10, gap - 4)).toFixed(2) + 'px');
    /* 轴线 = 条中线，按「内容优先」降级（用户拍板：居中，不要再偏右）：
     *   盒左固定 136（身份区右缘+12），盒中心 = 条左缘 + 136 + 盒宽/2。
     *   → R = 136 时盒与条同轴（完美居中）；R 越小轴越偏右，R = 10 即回到「紧接身份区」。
     * 只有当「居中所需的盒宽」装不下当前控件组时，才把 R 压到刚好够用的值（不低于 10）。 */
    /* 宽度不够**不折叠、不收进「更多」**：按固定优先级逐个丢按钮，最后只剩播放键
     * （用户拍板：宁可消失也不要二级面板）。可用宽取「贴左」上限（左 136 + 右 10）。 */
    var barW = stripBar.getBoundingClientRect().width;
    arrangeStripControls(barW - 136 - 10);
    function positionControls() {
      var need = stripControlsWidth();
      var right = (barW - 272 >= need) ? 136 : Math.max(10, barW - 136 - need);
      stripLayout.style.setProperty('--strip-right', right + 'px');
    }
    positionControls();
    // 喇叭能放下还不够：完整滑杆及边缘余量也必须留在条内，提前整组移除。
    var volume = volGroup, reveal = $('volPop');
    if (!volume.hidden) {
      var popupRight = volume.getBoundingClientRect().left + parseFloat(getComputedStyle(reveal).left) + reveal.offsetWidth;
      if (popupRight > stripBar.getBoundingClientRect().right - 8) {
        setGroupHidden(['volGroup'], true);
        positionControls();
      }
    }
    syncStripLyricFont();
    cacheStripFlowAnimations();
    syncInteractiveRegions();
  }
  /* 显隐仅由 CSS :hover / :focus-visible / :active 决定，没有移入计时或 inert 门闩。 */
  $('stripCover').addEventListener('click', function () {
    var open = stripLayout.getAttribute('data-open') !== '1';
    if (open) { clearStripLyricAnimation(); stripLayout.setAttribute('data-open', '1'); }
    else stripLayout.removeAttribute('data-open');
  });
  stripLayout.addEventListener('pointerenter', function () {
    if (stripControlsVisible()) clearStripLyricAnimation();
  });
  stripLayout.addEventListener('pointerover', function () {
    if (stripControlsVisible()) clearStripLyricAnimation();
  });
  stripLayout.addEventListener('focusin', function () {
    if (stripControlsVisible()) clearStripLyricAnimation();
  });
  stripLayout.addEventListener('pointerdown', function () {
    if (stripControlsVisible()) clearStripLyricAnimation();
  });
  audio.addEventListener('seeking', markStripLyricDiscontinuity);
  audio.addEventListener('seeked', function () {
    stripLyricSeeking = false; stripLyricSeekUntil = 0;
  });
  function closeStripVolumeForLayout() {
    closeVolPop(); volDragging = false;
    Object.keys(rangePointers).forEach(function (id) {
      if (rangePointers[id] !== vol) return;
      delete rangePointers[id];
      try { vol.releasePointerCapture(Number(id)); } catch (e) {}
    });
    if (volGroup.contains(document.activeElement)) $('playBtn').focus({ preventScroll: true });
  }
  [seek, vol].forEach(function (el) {
    el.addEventListener('pointerdown', function (e) {
      if (!el.disabled && e.button === 0) rangePointers[e.pointerId] = el;
    });
    el.addEventListener('lostpointercapture', finishRangePointer);
  });
  seek.addEventListener('pointerdown', function (e) {
    if (this.disabled || player.getAttribute('data-strip-ambient') !== '1' || (e.pointerType === 'mouse' && e.button !== 0) || stripSeekGesture) return;
    stripSeekGesture = { id: e.pointerId, x: e.clientX, y: e.clientY, dragging: false };
    if (reducedMotion() || SHOT) { resetStripSeekEffect(); return; }
    setStripSeekEffect('press');
  });
  document.addEventListener('pointermove', function (e) {
    var gesture = stripSeekGesture;
    if (!gesture || gesture.id !== e.pointerId || gesture.dragging) return;
    var dx = e.clientX - gesture.x, dy = e.clientY - gesture.y;
    if (dx * dx + dy * dy < 16) return;
    gesture.dragging = true; setStripSeekEffect('drag');
  });
  function finishRangePointer(e) {
    finishStripSeekEffect(e);
    if (e.type === 'pointercancel' && rangePointers[e.pointerId] === vol) { volDragging = false; closeVolPop(); }
    delete rangePointers[e.pointerId];
  }
  document.addEventListener('pointerup', finishRangePointer);
  document.addEventListener('pointercancel', finishRangePointer);
  window.addEventListener('blur', function () {
    rangePointers = {}; volDragging = false; closeVolPop(); resetStripSeekEffect(); clearStripLyricAnimation();
  });
  document.addEventListener('pointerdown', function (e) {
    if (isStrip() && !stripLayout.contains(e.target)) stripLayout.removeAttribute('data-open');
  });
  document.addEventListener('keydown', function (e) {
    if (!isStrip() || e.key !== 'Escape') return;
    closeVolPop(); stripLayout.removeAttribute('data-open');
    if (volGroup.contains(document.activeElement)) $('playBtn').focus();
  }, true);

  function captureLayoutBackdrop() {
    var holder = $('layoutBackdropGhost'), source = isStrip() ? stripLayout : $('playerBackdrop');
    var opacity = holder.hidden ? 0 : (parseFloat(holder.style.opacity) || 0);
    // 反向时保留当前已合成的层，不能从另一张满亮度的背景重新起播。
    Array.prototype.slice.call(holder.children).forEach(function (child) {
      var alpha = (parseFloat(child.style.opacity) || 0) * opacity;
      if (alpha < .01) child.remove(); else child.style.opacity = String(alpha);
    });
    var clone = source.cloneNode(true), css = getComputedStyle(source);
    if (isStrip() && stripControlsVisible()) clone.setAttribute('data-open', '1');
    clone.hidden = false; clone.classList.add('layout-snapshot'); clone.style.opacity = css.opacity;
    if (layoutBackdropSize) {
      clone.style.width = layoutBackdropSize.w + 'px'; clone.style.height = layoutBackdropSize.h + 'px';
    }
    ['--cover-w', '--seam', '--band', '--content-x', '--strip-height', '--strip-y', '--strip-right', '--strip-gap'].forEach(function (key) {
      clone.style.setProperty(key, css.getPropertyValue(key));
    });
    [clone].concat(Array.prototype.slice.call(clone.querySelectorAll('[id]'))).forEach(function (el) { el.removeAttribute('id'); });
    // 原来的淡出层仍在当前真背景之上，反向时保持同一合成顺序。
    holder.insertBefore(clone, holder.firstChild);
    while (holder.children.length > 4) holder.lastElementChild.remove();
    holder.hidden = false; holder.style.opacity = '1';
  }
  function stopStripMotion(keepBackdrop) {
    if (stripMotionRaf) cancelAnimationFrame(stripMotionRaf);
    stripMotionRaf = 0; stripMotion = null;
    if (!keepBackdrop) { $('layoutBackdropGhost').hidden = true; $('layoutBackdropGhost').textContent = ''; }
    player.removeAttribute('data-morph');
  }
  function paintStripMotion(now) {
    stripMotionRaf = 0;
    if (!stripMotion) return;
    if (document.hidden || stripStopped || !lyricHostVisible) { stopStripMotion(); return; }
    var t = Math.min(1, (now - stripMotion.start) / STRIP_MOTION_MS);
    var background = 1 - Math.pow(1 - t, 3);
    // 真背景始终完整铺底，只淡出其上的旧快照。两层同时降低 alpha 会漏出裸底。
    $('layoutBackdropGhost').style.opacity = String(1 - background);
    if (t < 1) stripMotionRaf = requestAnimationFrame(paintStripMotion); else stopStripMotion();
  }
  function startStripMotion() {
    // 时钟只在跨形态时重建，同一形态的 RO 不能延长这 220ms。
    stopStripMotion(true); stripTransitions++;
    if (SHOT || reducedMotion() || stripStopped || document.hidden || !lyricHostVisible) { stopStripMotion(); return; }
    stripMotion = { start: performance.now() };
    player.setAttribute('data-morph', '1');
    paintStripMotion(performance.now());
  }
  function prepareStrip() {
    closeVolPop(); closePops();
    if (lyricAlign) closeLyricAlign();
    if ($('lyricMatchPop') && !$('lyricMatchPop').hidden) closeLyricMatch();
    // 小条没有编辑/列表面板，保留查询与草稿，离开横条后回播放页，不自动重开浮层。
    player.querySelectorAll('[id]').forEach(function (el) {
      if (el._surfaceAnim) { el._surfaceAnim.cancel(); el._surfaceAnim = null; }
    });
    if (searchPage) searchPage.hidden = true;
    player.classList.remove('is-s-leaving', 'is-q-leaving', 'is-q-in');
    syncSearchCoverAction(false);
    if ($('firstRun')) $('firstRun').hidden = true;
    state.page = 'play'; state.drawer = false;
  }
  ['play', 'pause', 'ended'].forEach(function (type) { audio.addEventListener(type, function () {
    if (type !== 'play') {
      if (!stripSeekGesture) resetStripSeekEffect();
      clearStripLyricAnimation();
    }
    syncStripAmbient();
  }); });
  function refreshStripMotionPreference() {
    if (reducedMotion()) { stopStripMotion(); clearStripLyricAnimation(); }
    syncStripAmbient();
  }
  if (lyricMotionQuery.addEventListener) lyricMotionQuery.addEventListener('change', refreshStripMotionPreference);
  else if (lyricMotionQuery.addListener) lyricMotionQuery.addListener(refreshStripMotionPreference);
  if (window.IntersectionObserver) new IntersectionObserver(function (entries) {
    stripInView = entries[entries.length - 1].isIntersecting;
    syncStripAmbient();
  }).observe(player);
  document.addEventListener('visibilitychange', function () { if (document.hidden) { closeStripInteraction(); stopStripMotion(); } syncStripAmbient(); syncInteractiveRegions(); });
  window.addEventListener('pagehide', function () { stripStopped = true; closeStripInteraction(); stopStripMotion(); syncStripAmbient(); });
  window.addEventListener('pageshow', function () { stripStopped = false; applyLayout(); });

  /* ---------- 控制面连续换位（静听 · 连续布局）----------
   * 跨断点时，周边槽位（模式 / 音量 / 红心）从「当前可见位置」滑到新位置：
   * 先量旧矩形，提交新布局，再用 WAAPI 把差值反向位移回零。可打断 —— 新一轮
   * 直接取消上一轮动画、从当前视觉位置接上，不加等待锁。中央三键用百分比定位
   * 自然跟随宽度，全程 44×44 / 中心距 52，不做 scale/FLIP。 */
  function arrangeControls(nextForm, nextDensity) {
    var footer = $('controls');
    if (!footer) {
      player.setAttribute('data-layout', nextForm);
      player.setAttribute('data-ctl', nextDensity);
      return;
    }
    var movable = [$('modeBtn'), $('volGroup'), $('favBtn')];
    var fr = footer.getBoundingClientRect();
    var before = movable.map(function (el) {
      if (!el) return null;
      var b = el.getBoundingClientRect();
      return { x: b.left - fr.left, y: b.top - fr.top, w: b.width, h: b.height };
    });
    movable.forEach(function (el) {
      if (el && el._ctlFlip) { el._ctlFlip.cancel(); el._ctlFlip = null; }
    });
    player.setAttribute('data-layout', nextForm);
    player.setAttribute('data-ctl', nextDensity);
    if (reducedMotion() || SHOT) return;
    var afr = footer.getBoundingClientRect();
    movable.forEach(function (el, i) {
      var b0 = before[i];
      if (!el || !b0 || !b0.w) return;
      var b = el.getBoundingClientRect();
      var dx = b0.x - (b.left - afr.left);
      var dy = b0.y - (b.top - afr.top);
      if (Math.abs(dx) + Math.abs(dy) < 1) return;
      el._ctlFlip = el.animate(
        [{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'translate(0,0)' }],
        { duration: 340, easing: 'cubic-bezier(.22,.61,.36,1)' }
      );
    });
  }

  var layout = 'long';
  var ctlForm = null, ctlDensity = null;
  function applyLayout() {
    var r = frame.getBoundingClientRect();
    var w = r.width;
    var h = r.height;
    // 迁窗的零预算是挂载中间态，不能当作 compact 提交，丢 RO 时会留下错误形态。
    if (!(w > 0 && h > 0)) { lyricNeedsMeasure = true; stopLyricFrames(); return; }
    var next = choosePlayerLayout(w, h);
    /* 窄容器（真机聊天卡实测 ~312px）控制条走紧凑排布（R6）：
     * 只收排布不藏控件，断言里 control-visible:* 仍然逐个校验。 */
    player.setAttribute('data-bar', w < 420 ? 'tight' : 'loose');
    /* 控制面自身的换行点（400）与全局 data-bar（420）分开 —— 后者还管舞台文字。 */
    var density = w < 400 ? 'narrow' : 'normal';
    var formChanged = next !== layout;
    var stripCrossing = formChanged && (next === 'strip' || layout === 'strip');
    var animateCrossing = stripCrossing && ctlForm !== null;
    /* 先清掉实时歌词副本，避免它被布局过渡快照克隆后短暂残留。 */
    if (formChanged && layout === 'strip') clearStripLyricAnimation();
    if (animateCrossing && !SHOT && !reducedMotion()) captureLayoutBackdrop();
    if (formChanged) {
      if (next === 'strip') prepareStrip();
      else syncInteractiveRegions();   // 退出横条：下一帧重算 → 空集合，清掉宿主侧打洞
      closeStripInteraction();
      mountStripControls(next === 'strip');
      stripLayout.hidden = next !== 'strip';
      $('stage').inert = next === 'strip';
      controls.inert = next === 'strip';
    }
    var ctlChanged = formChanged || density !== ctlDensity;
    if (ctlChanged && ctlForm !== null && !stripCrossing && next !== 'strip') {
      arrangeControls(next, density);   // 量旧位置 → 提交新属性 → 位移回零
    } else if (ctlChanged) {
      player.setAttribute('data-layout', next);
      player.setAttribute('data-ctl', density);
    }
    if (ctlChanged) { ctlForm = next; ctlDensity = density; }
    if (formChanged) {
      layout = next;
      if (next !== 'wide') state.drawer = false;
      if (next !== 'compact') state.page = 'play';
      /* 搜索页不再因「离开宽窗」而强收：舞台上的歌手名是三种布局通用的入口，
       * 卡片里也开得了（宽窄只在头部排布上有别）。用户自己用「返回」退出。 */
      renderChrome();
      refreshEmptyHint();   // 空列表引导语里 ＋ 的方位随布局变（长卡下方 / 窄卡另一页 / 独立窗抽屉）
      // 首次卡若还开着，里面那句「＋ 在哪」也跟着布局重写
      if ($('firstRun') && !$('firstRun').hidden) fillFirstRunAddHint();
    }
    if (next === 'strip') arrangeStrip(w, h);
    updateStageMetrics();
    refreshLyricVisibility(); sizeLyricPad();
    updateLyricIndex(true);
    if (lyricAlign) { measureAlignLines(); paintLyricAlign(); }
    positionSplitHandle();
    if (animateCrossing) startStripMotion();
    var backdropRect = (isStrip() ? stripLayout : $('playerBackdrop')).getBoundingClientRect();
    layoutBackdropSize = { w: backdropRect.width, h: backdropRect.height };
    renderStrip();
    if (formChanged) cacheStripFlowAnimations();
  }
  if (window.ResizeObserver) {
    new ResizeObserver(applyLayout).observe(frame);
  } else {
    window.addEventListener('resize', applyLayout);
  }

  /* ---------- 舞台/队列 可拖分隔线（仅长卡，motion/布局）----------
   * 拖动改封面区/队列区比例，写 --stage-flex/--queue-flex；松手落盘（player-split）。
   * 只动 flex，不动 width/height；可打断（指针一抬就结束）。 */
  var SPLIT_KEY = 'player-split';
  var splitHandle = $('splitHandle');
  var stageEl = $('stage');
  function setSplit(ratio, persist) {
    var r = Math.max(0.25, Math.min(0.78, ratio));
    state.splitRatio = r;
    player.style.setProperty('--stage-flex', String(Math.round(r * 100)));
    player.style.setProperty('--queue-flex', String(Math.round((1 - r) * 100)));
    positionSplitHandle();
    updateStageMetrics();   // 长卡封面按上方播放区尺寸缩放，拖动中也保持正确画幅。
    if (persist) storeSet(SPLIT_KEY, r);
  }
  function positionSplitHandle() {
    if (!splitHandle || player.getAttribute('data-layout') !== 'long') return;
    /* 交界 = scene 的底（不是 #stage 的底 —— stage 把 queue 也包进去了）。
     * top 相对 #stage（position:relative 的祖先）。 */
    var sceneEl = $('scene');
    if (!sceneEl) return;
    var sbr = sceneEl.getBoundingClientRect();
    var stb = stageEl.getBoundingClientRect();
    splitHandle.style.top = Math.round(sbr.bottom - stb.top) + 'px';
  }
  if (splitHandle && stageEl) {
    splitHandle.hidden = false;
    var splitting = false;
    splitHandle.addEventListener('pointerdown', function (e) {
      if (player.getAttribute('data-layout') !== 'long') return;
      splitting = true;
      player.classList.add('is-splitting');
      try { splitHandle.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    });
    splitHandle.addEventListener('pointermove', function (e) {
      if (!splitting) return;
      /* 指针相对分区容器（#stage）的高度比 = 封面区占比。
       * 用 stage 自身的矩形做基准（它已排除控制条），不要用 frame。 */
      var stb = stageEl.getBoundingClientRect();
      var avail = stb.height || 1;
      var y = e.clientY - stb.top;
      setSplit(y / avail, false);
    });
    function endSplit() {
      if (!splitting) return;
      splitting = false;
      player.classList.remove('is-splitting');
      setSplit(state.splitRatio, true);
      sizeLyricPad();
    }
    splitHandle.addEventListener('pointerup', endSplit);
    splitHandle.addEventListener('pointercancel', endSplit);
    window.addEventListener('resize', positionSplitHandle);
  }

  /* ============================================================
     主题（跟随 Hana 当前主题）
     优先级：宿主显式注入的变量 > @media prefers-color-scheme 兜底 > 写死默认。
     style.css 的 --hk-* 桥已保证优先级；这里负责「让宿主值真的进来」：
     宿主把 hana-css / hana-palette-* 拼进 iframe URL，但 SDK 只在用户换主题
     （THEME_CHANGED）时才拉样式表，初始并不拉 —— 线上从未见过 theme.css 请求，
     --accent 一直落兜底就是这个原因。这里自己补初始注入：
       1) 有 hana-css → 注入单份（= 宿主当前主题，权威）；
       2) 兼容老宿主只给 palette 对时 → 按 hana-theme-appearance 选一套，仍不看系统深浅；
       3) 都没有但知道主题名 → 自己拉 /api/apps/theme.css?theme=…；
       4) 全都没有（真·auto）→ 不注水，交给 CSS 兜底层（prefers-color-scheme）。
     拉不到就静默降级，绝不硬编宿主主题值。
     ⚠️ 初始注入必须用【当前主题】，不能用 prefers-color-scheme 去挑宿主给的深浅两套 ——
     那等于拿操作系统的深浅决定 App 配色，而不是拿 Hana 主题。
     hana-theme-appearance 才是「当前主题属于深还是浅」的权威答案，
     宿主在 iframe URL 里已经给了；系统深浅只是浏览器的口音，两回事。 */
  function setThemeStyle(key, css) {
    var el = document.querySelector('style[data-app-theme="' + key + '"]');
    if (!css) {
      if (el && el.parentNode) el.parentNode.removeChild(el);
      return;
    }
    if (!el) {
      el = document.createElement('style');
      el.setAttribute('data-app-theme', key);
      (document.head || document.documentElement).appendChild(el);
    }
    el.textContent = css;
  }
  function fetchThemeCss(url) {
    return apiText(url).then(function (r) {
      return (r.ok && r.text && r.text.indexOf('{') >= 0) ? r.text : '';
    }).catch(function () { return ''; });
  }
  var themeGen = 0;
  function injectHostTheme(snap, isUpdate) {
    var gen = ++themeGen;
    function put(url, key, media) {
      return fetchThemeCss(url).then(function (css) {
        if (gen !== themeGen || !css) return;
        if (media) css = '@media (prefers-color-scheme: ' + media + ') {\n' + css + '\n}';
        setThemeStyle(key, css);
      });
    }
    if (isUpdate && snap && snap.cssUrl) {
      /* 运行时换主题：单份覆盖，初始的 palette 对必须撤掉，避免夜间态串色 */
      setThemeStyle('palette-light', '');
      setThemeStyle('palette-dark', '');
      return put(snap.cssUrl, 'base', '');
    }
    if (!isUpdate) {
      /* 当前主题（hana-css）无条件注入，不包 media —— 与 isUpdate 分支等价。
       * 真·auto 时宿主给的是 theme.css?theme=auto，服务端取不到文件、
       * fetchThemeCss 返回空 → 不注水，正好落到 CSS 的 prefers-color-scheme 兜底层。 */
      var cssUrl = params.get('hana-css');
      if (cssUrl) return put(cssUrl, 'base', '');
      /* 兼容：老宿主只给 palette 对、不给 hana-css 时，按 hana-theme-appearance 选，
       * 仍不看系统深浅（真实宿主恒给 hana-css，这条基本用不到，纯兜底）。 */
      var lightCss = params.get('hana-palette-light-css');
      var darkCss = params.get('hana-palette-dark-css');
      if (lightCss && darkCss) {
        var ap = params.get('hana-theme-appearance');
        return put(ap === 'dark' ? darkCss : lightCss, 'base', '');
      }
    }
    var name = (snap && snap.theme) || params.get('hana-theme') || '';
    if (name) return put('/api/apps/theme.css?theme=' + encodeURIComponent(name), 'base', '');
    return Promise.resolve();
  }
  function applyHostTheme() {
    var forced = params.get('theme');
    if (forced) { document.documentElement.setAttribute('data-theme', forced); applyTone(); return; }
    try {
      if (window.hana && window.hana.theme) {
        var snap0 = window.hana.theme.getSnapshot ? window.hana.theme.getSnapshot() : null;
        if (snap0 && snap0.theme) document.documentElement.setAttribute('data-theme', snap0.theme);
        injectHostTheme(snap0, false);
        if (typeof window.hana.theme.subscribe === 'function') {
          var first = true;
          window.hana.theme.subscribe(function (s) {
            if (s && s.theme) document.documentElement.setAttribute('data-theme', s.theme);
            /* 换主题（可能是异步拉样式表）之后重判一次底色，「悬停抬升」的深浅跟着走。 */
            setTimeout(applyTone, 0);
            setTimeout(applyTone, 120);
            /* 首次回调是当前快照回放，注入已在上面做过，不重复 */
            if (first) { first = false; return; }
            injectHostTheme(s, true);
          });
        }
        return;
      }
    } catch (e) { /* 无宿主主题：交给 CSS 兜底层 */ }
    injectHostTheme(null, false);
  }

  /* ============================================================
     初始化
     ============================================================ */
  function renderAll() {
    applyTone();
    renderTrack();
    renderQueue();
    renderProgress();
    renderVolume();
    renderMode();
    renderPlayState();
    renderLyricMode();
    renderLyrics();
    renderAsk();
    renderResume();
    renderChrome();
  }

  function applyTracks(tracks) {
    state.tracks = tracks;
    if (!state.tracks.length) { state.currentUid = ''; }
    else if (!trackByUid(state.currentUid)) {
      var vis = visibleTracks();
      state.currentUid = (vis[0] || state.tracks[0]).uid;
    }
  }

  function restorePlayback(pb) {
    if (pb) {
      if (typeof pb.volume === 'number' && isFinite(pb.volume)) state.volume = Math.max(0, Math.min(1, pb.volume));
      state.muted = !!pb.muted;
      if (pb.mode === 'one' || pb.mode === 'shuffle' || pb.mode === 'list') state.mode = pb.mode;
      if (Array.isArray(pb.shuffleTrail)) {
        shuffleTrail = pb.shuffleTrail
          .filter(function (x) { return typeof x === 'string' && x; })
          .slice(-SHUFFLE_TRAIL_MAX);
      }
    }
    renderVolume();
    renderMode();
    renderLyricMode();
    audio.volume = state.volume;
    audio.muted = state.muted;

    // 恢复当前曲目：优先 uid（list|id）；旧版存的是裸 id，兼容回退
    var t = trackByUid(pb && pb.currentId);
    if (!t && pb && pb.currentId) {
      for (var i = 0; i < state.tracks.length; i++) {
        if (state.tracks[i].id === pb.currentId) { t = state.tracks[i]; break; }
      }
    }
    // 盘上都没有：用快照里自带的整条曲目重建（刚播就拖走，playlist.json 还没落盘）
    if (!t && pb && pb.currentTrack && typeof pb.currentTrack === 'object') {
      var ct = normalizeTrack(pb.currentTrack);
      if (ct.id && ct.url) {
        var wantList = listOf(ct) || 'recent';
        if (!findList(wantList)) {
          wantList = findList('recent') ? 'recent' : (findList('local') ? 'local' : (state.lists[0] ? state.lists[0].id : 'local'));
        }
        ct.list = wantList;
        ct.uid = uidOf(ct);
        var already = trackByUid(ct.uid);
        if (already) {
          t = already;
        } else {
          ensureList(wantList, defaultListName(wantList));
          prependTracks([ct]);
          t = ct;
          savePlaylist();   // 重建完顺手落盘，下次拖进拖出就不用再靠快照了
          saveLists();
        }
      }
    }
    if (!t) t = visibleTracks()[0] || state.tracks[0] || null;
    if (!t) {
      renderTrack();
      renderQueue();
      renderProgress();
      renderPlayState();
      return;
    }
    state.currentUid = t.uid;
    state.progress = pb && Number(pb.progress) > 0 ? Number(pb.progress) : 0;
    var wantPlay = !!(pb && pb.playing);
    state.playing = false;
    /* 先把音频发出去（发请求、连上游、缓冲都要时间），再做渲染 ——
     * 队列可能几百行，不该挡在起播前面。 */
    if (t.url) {
      loadAudio(t, state.progress, wantPlay, 'restore');
    }
    renderTrack();
    renderQueue();
    renderProgress();
    renderPlayState();
    updateLyricIndex(true);
    loadLyrics(t);
    if (!t.url && wantPlay) {
      ensurePlayable(t).then(function (ok) {
        if (!ok || state.currentUid !== t.uid) return;
        renderTrack();
        renderQueue();
        loadLyrics(t);
        loadAudio(t, state.progress, true, 'restore');
      });
    }
  }

  /* 列表名快照：只在真名确实变了才重渲染 */
  function listNamesKey(lists) {
    return JSON.stringify(copyLists(lists || state.lists));
  }

  function boot() {
    initAudioOwner();
    renderAll();
    applyLayout();    rippleHandle = initRipples();   // 指针涟漪（不读音频；reduced-motion/截图内部自处理）
    if (rippleHandle) rippleHandle.onTune(renderRippleTune);   // 参数变化时同步面板滑杆

    /* 拖进/拖出 = 新文档从零 boot，"静默"全落在这段。把与宿主 SDK 无关的事先发出去：
     * 播放列表 / 播放状态都走后端 HTTP 路由（票在 URL query 上），不必等 hana 落地。
     * SDK 只在读歌单名 / 本地目录 / 主题订阅时等（"改名不持久化"那条纪律不变）。 */
    var dataReady = Promise.all([
      loadPlaylist().catch(function (e) {
        state.loadError = e && e.message ? e.message : String(e);
        console.warn('[player] playlist 读取失败', e);
        return null;
      }),
      loadPlaybackState()
    ]);
    /* boot() 跑在 app.js（defer）里，早于 sdk.js（module）——那时 window.hana 还没有，
     * hanaStorage() 为 null。所以存储读取必须先等宿主 SDK 落地；否则永远读回 null，
     * 而回写默认名会把用户改过的歌单名覆盖回「歌单 N」（改名不持久化的根因）。 */
    var sdkReady = waitForHana(2000);
    var listsLoaded = false;   // 播放列表是否真的读到（加载失败时不为欢迎歌播种）

    dataReady.then(function (results) {
      var tracks = results[0];
      var pb = results[1];
      /* 先用派生名把列表立起来：首屏不等存储读取（宿主桥没应答时不至于卡住） */
      if (tracks) {
        listsLoaded = true;
        playlistBase = JSON.parse(JSON.stringify(tracks.map(function (t) { return t.raw; })));
        var needsAssign = migrateLists(tracks, null);
        applyTracks(tracks);                             // 先落 state.tracks
        if (needsAssign) savePlaylist();                 // 再回写（savePlaylist 读的是 state.tracks）
        /* 旧包名叫名迁移：本次读时若有前缀被归一（改名留下的债），
         * 立即全量回写一次，让 playlist.json 首次启动就把化石洗成活字；
         * 之后不再改（appUrlRewrote 已不置位）。不污染不拖到“何时才保存”。 */
        else if (appUrlRewrote) savePlaylist();
      } else {
        state.lists = [{ id: 'local', name: '本地' }];
      }
      // 恢复当前列表
      if (pb && pb.activeList && findList(pb.activeList)) state.activeList = pb.activeList;
      else if (!findList(state.activeList)) state.activeList = 'local';
      /* 进来就落在「最近播放」时按时间排一次（播放中不再动它）。老数据没有 recentAt，稳定排序原样保留。 */
      if (state.activeList === 'recent') resortRecent();
      restorePlayback(pb);                               // ← 不等 SDK，尽早起播
      if (!tracks) toast('列表加载失败，请稍后重试');
      if (params.get('assert') === '1') setTimeout(runSelfCheck, 60);
      /* 主题与存储仍等 SDK：主题订阅要 hana.theme；存储读不到绝不能回写默认值。
       * 再读存储：读到就套用真名 / 本地目录 / 分隔比例。 */
      return sdkReady.then(function () {
        subscribeAudioOwner();
        subscribeLyricSurface();
        applyHostTheme();
        registerWindowInspection();                    // 独立窗：把音频诊断接到宿主 ui_inspect / read_state
        applyTone();                                   // 主题值落地后重判一次底色
        return Promise.all([readLists(), storeRead(LOCALDIR_KEY), storeRead(SPLIT_KEY), storeRead(RIPPLE_TUNE_KEY)]);
      });
    }).then(function (reads) {
      var listsRead = reads[0], dirRead = reads[1], splitRead = reads[2], tuneRead = reads[3];
      if (dirRead.value) { state.localDir = String(dirRead.value); syncLocalFolder(false); }
      var sp = splitRead.value;
      if (typeof sp === 'number' && sp > 0 && sp < 1) setSplit(sp, false);
      /* 新门槛存储按 schemaVersion 恢复；旧推动量/灵敏度字段忽略，读取不自动回写。 */
      if (rippleHandle && tuneRead && tuneRead.ok && tuneRead.value && typeof tuneRead.value === 'object' && tuneRead.value.schemaVersion === 2) {
        rippleHandle.setTune(tuneRead.value);
        renderRippleTune();
      }
      if (listsRead.ok) {
        var before = listNamesKey();
        if (migrateLists(state.tracks, listsRead.value)) savePlaylist();
        if (Array.isArray(listsRead.value) && listsRead.value.length) {
          // 顺序也是 player-lists 的数据；迁移派生的缺项只追加，不重排用户已存顺序。
          var derived = state.lists;
          state.lists = copyLists(listsRead.value);
          derived.forEach(function (l) { if (!findList(l.id)) state.lists.push(l); });
          listsBase = copyLists(listsRead.value);
        }
        saveLists();
        if (before !== listNamesKey()) renderAll();
      }
      subscribeLists();
      /* 首次使用提示与欢迎歌：各读各自专用的 key（不拿 listsRead 代表一切）。
       * 欢迎歌只在「列表确实读到且为空」时播一次 —— 加载失败（listsLoaded=false）不播。 */
      storeRead(FIRST_RUN_KEY).then(maybeShowFirstRun);
      /* 工具箱提示：与 cookie 提示错开（若 cookie 提示在弹，则等它关闭后再弹，见 closeFirstRun）。
      * 延迟一拍，等 applyLayout 跑完定下 data-layout，窄卡不弹。 */
      storeRead(RIPPLE_TIP_KEY).then(function (r) {
        setTimeout(function () { maybeShowRippleTip(r); }, 0);
      });
      storeRead(WELCOME_KEY).then(function (w) {
        if (listsLoaded && !state.tracks.length) return maybeSeedWelcome(w);
      }).catch(function (e) { console.warn('[player] 欢迎歌播种失败', e); });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  /* ============================================================
     自检：?assert=1 时在页面里跑一遍清单并输出到 #report
     （dev 截图/断言用；不参与正常使用）
     ============================================================ */
  function runSelfCheck() {
    var checks = [];
    var fr = frame.getBoundingClientRect();

    function add(name, ok, detail) {
      checks.push({ name: name, ok: !!ok, detail: String(detail === undefined ? '' : detail) });
    }
    function inside(r) {
      return r.left >= fr.left - 1 && r.top >= fr.top - 1 &&
             r.right <= fr.right + 1 && r.bottom <= fr.bottom + 1;
    }
    function shown(el) {
      var cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      if (el.closest('[hidden]')) return false;   // 隐藏的祖先（搜索页未唤出时整页不参与版面）
      var r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }

    /* 1. 不出现整页滚动条 */
    var de = document.documentElement;
    add('no-page-scroll',
      de.scrollHeight <= window.innerHeight + 1 && de.scrollWidth <= window.innerWidth + 1,
      'doc ' + de.scrollWidth + 'x' + de.scrollHeight + ' / viewport ' + window.innerWidth + 'x' + window.innerHeight);

    /* 2. 横向不溢出 */
    add('no-h-overflow',
      player.scrollWidth <= player.clientWidth + 1 && queueList.scrollWidth <= queueList.clientWidth + 1,
      'player ' + player.scrollWidth + '/' + player.clientWidth);

    /* 3. 顶栏在容器内可见 */
    var topbar = (player.getAttribute('data-layout') === 'compact' && state.page === 'queue')
      ? queue : sceneTop;
    var tr = topbar.getBoundingClientRect();
    add('topbar-visible', shown(topbar) && inside(tr),
      Math.round(tr.left) + ',' + Math.round(tr.top) + ' ' + Math.round(tr.width) + 'x' + Math.round(tr.height));

    /* 4. 右上 100x40 宿主安全区没有控件 */
    var safe = { left: fr.right - 100, top: fr.top, right: fr.right, bottom: fr.top + 40 };
    var hits = [];
    player.querySelectorAll('button, input').forEach(function (el) {
      if (!shown(el)) return;
      var r = el.getBoundingClientRect();
      if (r.right > safe.left && r.left < safe.right && r.bottom > safe.top && r.top < safe.bottom) {
        hits.push(el.id || el.className);
      }
    });
    add('host-safe-clear', hits.length === 0, hits.join(','));

    /* 5. 播放控制全在容器内 */
    ['playBtn', 'prevBtn', 'nextBtn', 'modeBtn', 'seek', 'muteBtn', 'favBtn', 'queueBtn'].forEach(function (id) {
      var el = $(id);
      add('control-visible:' + id, shown(el) && inside(el.getBoundingClientRect()), '');
    });
    // 音量：默认收起（三种布局都是），展开后竖条完整可见且在容器内
    var volGrp = player.querySelector('.vol-group');
    var volSlider = $('vol');
    var volClosed = !shown(volSlider);
    volGrp.classList.add('is-open');
    var volOpenOk = shown(volSlider) && inside(volSlider.getBoundingClientRect());
    volGrp.classList.remove('is-open');
    add('vol-pop-hover-slider', volClosed && volOpenOk,
      'closed=' + volClosed + ' open=' + volOpenOk);

    /* 6/7. 队列能滚到底，且滚动时顶栏不动 */
    var queueVisible = shown(queueList) && queueList.scrollHeight > queueList.clientHeight;
    if (queueVisible) {
      var before = topbar.getBoundingClientRect();
      queueList.scrollTop = 0;
      var atTop = queueList.scrollTop;
      queueList.scrollTop = queueList.scrollHeight;
      var atBottom = queueList.scrollTop;
      var after = topbar.getBoundingClientRect();
      var reached = atBottom + queueList.clientHeight >= queueList.scrollHeight - 2;
      add('queue-scroll-bottom', reached && atBottom > atTop,
        'scrollTop ' + Math.round(atTop) + ' -> ' + Math.round(atBottom) + ' / content ' + queueList.scrollHeight + ' / view ' + queueList.clientHeight);
      add('topbar-stable-on-scroll',
        Math.abs(before.top - after.top) < 0.5 && Math.abs(before.height - after.height) < 0.5,
        'top ' + before.top.toFixed(1) + ' -> ' + after.top.toFixed(1));
      queueList.scrollTop = params.get('queuepos') === 'bottom' ? queueList.scrollHeight : 0;
    } else {
      add('queue-scroll-bottom', true, 'n/a（本状态下队列不滚动：内容不足或已隐藏）');
      add('topbar-stable-on-scroll', true, 'n/a（同上）');
    }

    var hasLyrics = player.getAttribute('data-haslyrics') === '1';
    /* 7b. 歌词只滚自己：不牵动顶栏、控制条、队列 */
    if (hasLyrics && shown(lyrics) && lyrics.scrollHeight > lyrics.clientHeight + 1) {
      var topBefore = sceneTop.getBoundingClientRect().top;
      var ctlBefore = $('controls').getBoundingClientRect().top;
      var qBefore = queueList.scrollTop;
      var saved = lyrics.scrollTop;
      lyrics.scrollTop = lyrics.scrollHeight;
      var okIso = Math.abs(sceneTop.getBoundingClientRect().top - topBefore) < 0.5 &&
                  Math.abs($('controls').getBoundingClientRect().top - ctlBefore) < 0.5 &&
                  Math.abs(queueList.scrollTop - qBefore) < 0.5;
      add('lyric-scroll-isolated', okIso,
        'topbar ' + topBefore.toFixed(1) + '->' + sceneTop.getBoundingClientRect().top.toFixed(1) +
        ' / controls ' + ctlBefore.toFixed(1) + '->' + $('controls').getBoundingClientRect().top.toFixed(1) +
        ' / queueScroll ' + qBefore + '->' + queueList.scrollTop);
      lyrics.scrollTop = saved;
    } else {
      add('lyric-scroll-isolated', true, 'n/a（歌词关闭或本状态下歌词不滚动）');
    }

    /* 8. 歌词不横向溢出 */
    if (hasLyrics && shown(lyrics)) {
      add('lyric-no-overflow', lyrics.scrollWidth <= lyrics.clientWidth + 1,
        'lyrics ' + lyrics.scrollWidth + '/' + lyrics.clientWidth);
    } else {
      add('lyric-no-overflow', true, 'n/a（歌词关闭）');
    }

    /* 9. 无词时：只留封面 + 涟漪；蒙层/渐变必须保持在线（涟漪常驻在底层，不交班） */
    var rippleEl = $('rippleCanvas');
    if (!hasLyrics) {
      add('ripple-when-no-lyrics',
        !shown(lyricWrap) && shown(lyricScrim) && (reducedMotion() || !rippleEl || shown(rippleEl)),
        'wrap=' + getComputedStyle(lyricWrap).display +
        ' scrim=' + getComputedStyle(lyricScrim).display);
    } else if (shown($('scene'))) {
      add('lyrics-shown-when-lyrics-on', shown(lyricWrap) && shown(lyricScrim), '');
    } else {
      add('lyrics-shown-when-lyrics-on', true, 'n/a（本状态整页是队列页，舞台整体隐藏）');
    }

    /* 9b. 标题块与歌词文字不得重叠（无词时该区无文字，跳过） */
    if (shown($('scene')) && hasLyrics && shown(lyricWrap)) {
      var tb = sceneTop.getBoundingClientRect();
      var band = lyricWrap.getBoundingClientRect();
      add('title-not-overlap-content', band.top >= tb.bottom - 1,
        'titleBottom=' + Math.round(tb.bottom) + ' contentTop=' + Math.round(band.top));
    }

    /* 9c. 搜索页不得遮住底部控制条：它挂在 .stage 内，底线应 <= 控制条顶边 */
    var spEl = $('searchPage');
    if (spEl && !spEl.hidden) {
      var spR = spEl.getBoundingClientRect();
      var ctlR = $('controls').getBoundingClientRect();
      add('search-page-not-cover-controls', spR.bottom <= ctlR.top + 1,
        'searchBottom=' + Math.round(spR.bottom) + ' controlsTop=' + Math.round(ctlR.top));
    } else {
      add('search-page-not-cover-controls', true, 'n/a（搜索页未开）');
    }
    /* 10. 字号下限 */
    var small = [];
    player.querySelectorAll('*').forEach(function (el) {
      if (!shown(el)) return;
      if (!el.textContent.trim() && el.tagName !== 'INPUT') return;
      var fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 11) small.push((el.id || el.className || el.tagName) + '=' + fs);
    });
    add('font-min-11px', small.length === 0, small.join(','));

    /* 11. 悬停抬升（发光）
     * ① 底色极性判对：浅纸（相对亮度 > 0.5）走 light 档，深板岩走 dark 档；
     * ② 控制条辅助位悬停真的换了表面色 + 上了辉光（不再是 --hk-hover 那块底）；
     * ③ 图标位（辅助位 / 中央三键 / 播放键）都有辉光，且强度分两档。 */
    (function () {
      add('tone-matches-surface-polarity',
        (function () {
          var cs = getComputedStyle(player);
          var s = (cs.getPropertyValue('--hk-surface') || '').trim();
          var m = s.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
          var c = m ? [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3])]
                    : (themeLabel() === 'dark' ? [65, 77, 86] : [252, 250, 245]);
          function ch(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
          var L = 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]);
          var want = L > 0.5 ? 'light' : 'dark';
          return player.getAttribute('data-tone') === want;
        })(),
        'surface=' + (getComputedStyle(player).getPropertyValue('--hk-surface') || '').trim() +
        ' tone=' + player.getAttribute('data-tone'));

      /* 伪类没法用 getComputedStyle 读（第二个参数只认 ::before/::after），
       * 所以直接扫样式表：找 selectorText 命中该选择器、且声明了 box-shadow 的规则。 */
      var hoverRule = function (needle) {
        var out = [];
        try {
          var sheets = document.styleSheets;
          for (var i = 0; i < sheets.length; i++) {
            var rules = sheets[i].cssRules || [];
            for (var j = 0; j < rules.length; j++) {
              var r = rules[j];
              if (!r.selectorText || !r.style) continue;
              if (r.selectorText.indexOf(needle) < 0) continue;
              if (r.selectorText.indexOf(':hover') < 0) continue;
              out.push({ sel: r.selectorText, shadow: r.style.boxShadow || '', bg: r.style.background || r.style.backgroundColor || '' });
            }
          }
        } catch (e) { /* 读不到样式表就算了，下面报空 */ }
        return out;
      };

      var auxRule = hoverRule('.queue-btn');
      var auxShadow = auxRule.map(function (r) { return r.shadow; }).join(' | ');
      add('hover-glow-replaces-gray',
        auxRule.length > 0 && !!auxShadow && auxShadow.indexOf('var(--hv-') >= 0,
        'rules=' + auxRule.length + ' shadow=' + String(auxShadow).slice(0, 52));

      var wantSels = [
        '#searchEntryBtn', '.queue-btn', '.transport > .icon-btn', '.play-btn', '.fav-btn-bar', '.q-more', '.q-fav'
      ];
      /* #searchEntryBtn 在样式表里写作 .search-entry，单独映射 */
      var selFor = function (id) { return id === '#searchEntryBtn' ? '.search-entry' : id; };
      var missing = wantSels.filter(function (id) {
        var sel = selFor(id);
        return !hoverRule(sel).some(function (r) { return r.shadow && r.shadow.indexOf('var(--hv-') >= 0; });
      });
      add('hover-glow-on-all-controls', missing.length === 0, missing.join(','));

      var pc = getComputedStyle(player);
      var ring = (pc.getPropertyValue('--hv-ring') || '').trim();
      var ringStrong = (pc.getPropertyValue('--hv-ring-strong') || '').trim();
      add('hover-glow-two-tiers', !!ring && !!ringStrong && ring !== ringStrong,
        'ring=' + ring.slice(0, 22) + ' | strong=' + ringStrong.slice(0, 22));
    })();

    /* 12. 无 emoji */
    var emoji = /\p{Extended_Pictographic}/u.test(player.textContent);
    add('no-emoji', !emoji, '');

    /* 12. 根容器：无外描边/外阴影，四角一律直角 —— 圆角全部交给宿主
   *     （聊天卡片宿主裁卡面，独立窗窗口/系统裁）。
   *     曾自画 14px 顶部圆角 + .frame 垫 --hk-surface，浅色主题下近白，从四角漏白牙。 */
    var cs = getComputedStyle(player);
    var topR = parseFloat(cs.borderTopLeftRadius) || 0;
    var botR = parseFloat(cs.borderBottomLeftRadius) || 0;
    add('root-corners-and-no-shadow',
      topR === 0 && botR === 0 && cs.boxShadow === 'none' &&
      cs.borderTopWidth === '0px' && cs.borderLeftWidth === '0px',
      cs.borderRadius + ' / ' + cs.boxShadow);

    var payload = {
      type: 'self-check',
      case: [window.innerWidth + 'x' + window.innerHeight, themeLabel(), hasLyrics ? 'lyrics-on' : 'no-lyrics', player.getAttribute('data-layout')].join(' / '),
      passed: checks.filter(function (c) { return !c.ok; }).length === 0,
      checks: checks
    };
    var rep = $('report');
    if (rep) rep.textContent = JSON.stringify(payload, null, 2);
    return payload;
  }
  function themeLabel() {
    return document.documentElement.getAttribute('data-theme') || 'light';
  }
  /* ============================================================
     音频诊断（只读、按需）
     ------------------------------------------------------------
     目的：把「B站 有没有音频涟漪」这类问题的现场状态一次性取出来，不靠推测。
     取数入口（内部/隐藏，不向用户暴露按钮）：
       · 独立窗：hana.window.onInspect(...) → 宿主 ui_inspect / read_state
         （App-owned 原生窗口才有的正式入口；卡片 iframe 没有这个原生桥）
       · 页面内：__playerDebug.rippleAudio() 等既有只读钩子（测试/调试用）
     约束：不持久化、不进卡片 state、不每帧推；不含 Cookie / token / 完整签名 URL / 歌单。
     字段语义：track.assignedUrlIsAppRoute 说的是**赋给元素的 URL**是否本 App 路由，
     不代表最终响应来源（302 之后 currentSrc 仍是原 URL）；capture.ready=false 也不是
     错误分类，具体原因看 capture.lastError 与 audioContext.state。
     ============================================================ */
  function diagRound(v, digits) {
    var p = Math.pow(10, digits == null ? 2 : digits);
    return isFinite(v) ? Math.round(v * p) / p : null;
  }
  function audioSourceKind(t) {
    var id = String((t && t.id) || '');
    if (!id) return 'none';
    var m = /^([a-z]+):/.exec(id);
    if (m) return m[1];
    return id.indexOf('search:') === 0 ? 'search' : 'other';
  }
  function audioDiagnostics() {
    var t = currentTrack();
    var src = String(audio.currentSrc || '');
    return {
      schema: 1,
      at: new Date().toISOString(),
      build: String(window.__HANA_BUILD || ''),
      shell: String(document.body.getAttribute('data-shell') || ''),
      layout: String(player.getAttribute('data-layout') || ''),
      page: String(player.getAttribute('data-page') || ''),
      track: {
        sourceKind: audioSourceKind(t),
        mode: String((t && t.mode) || ''),
        hasUrl: !!(t && t.url),
        /* 赋给 <audio> 的 URL 是否本 App 路由（≠ 最终响应来源） */
        assignedUrlIsAppRoute: /\/api\/apps\//.test(src)
      },
      media: {
        paused: !!audio.paused, ended: !!audio.ended, seeking: !!audio.seeking,
        currentTime: diagRound(audio.currentTime, 2),
        duration: isFinite(audio.duration) ? diagRound(audio.duration, 2) : null,
        readyState: audio.readyState, networkState: audio.networkState,
        volume: diagRound(audio.volume, 2), muted: !!audio.muted,
        errorCode: audio.error ? audio.error.code : null
      },
      ownership: {
        isOwner: !!ownerGeneration, takeover: !!needsTakeover,
        docLockSupported: !!ownerDocLockSupported, statePlaying: !!state.playing
      },
      ripple: rippleHandle ? rippleHandle.diagnostics() : { exists: false }
    };
  }
  /* 独立窗才有原生桥；卡片 iframe 上 hana.window 会抛 APP_WINDOW_UNAVAILABLE，所以先看 data-shell。 */
  function registerWindowInspection() {
    try {
      var hana = window.hana;
      if (!hana || !hana.window || typeof hana.window.onInspect !== 'function') return false;
      if (String(document.body.getAttribute('data-shell') || '') !== 'window') return false;
      hana.window.onInspect(function () {
        try { return { description: '小花音乐播放器 · 音频诊断（只读）', state: audioDiagnostics() }; }
        catch (e) { return { description: '小花音乐播放器 · 音频诊断读取失败' }; }
      });
      return true;
    } catch (e) { return false; }
  }

  window.__playerSelfCheck = runSelfCheck;
  /* 自检钩子：涟漪可观测状态 + 测试时手动喂波（测试用）。 */
  window.__playerDebug = {
    stripFlowState: function () { return { rate: stripFlowRate, settling: !!stripFlowRamp, raf: !!stripFlowRaf, gesture: stripSeekGesture ? (stripSeekGesture.dragging ? 'drag' : 'press') : null }; },
    stripState: function () { return { layout: layout, hot: stripControlsVisible(), volume: isStrip() && volPopShown, small: stripSmall, motion: !!stripMotion, motionAge: stripMotion ? performance.now() - stripMotion.start : 0, transitions: stripTransitions, samples: stripSampleCount, inHeight: STRIP_IN, outHeight: STRIP_OUT, duration: STRIP_MOTION_MS, pending: Object.keys(ambientPending) }; },
    /* 宿主交互区（真机验收这轮 added）：supported=宿主有没有这个 API，
     * applied=最近一次上报是不是生效了，lastError=降级原因，rects=当前集合。 */
    interactiveRegions: function () {
      return {
        supported: !!hostInteractiveRegions(),
        applied: interactiveRegionsState.applied,
        lastError: interactiveRegionsState.lastError,
        count: interactiveRegionsState.count,
        rects: stripInteractiveRectangles(),
        cardHeight: frame ? Math.round(frame.getBoundingClientRect().height) : 0,
        stripTop: stripBar ? Math.round(stripBar.getBoundingClientRect().top) : 0,
        stripBottom: stripBar ? Math.round(stripBar.getBoundingClientRect().bottom) : 0
      };
    },
    ownerId: ownerId,
    audioOwner: function () { return { ownerId: ownerId, generation: ownerGeneration, record: ownerRecord, docLockHeld: ownerDocLockHeld, docLockSupported: ownerDocLockSupported, takeover: needsTakeover, playing: state.playing, paused: audio.paused, wanted: playbackWanted(), requesting: playRequestPending, intent: transportIntent, progress: liveProgress(), pendingSeek: pendingSeek, pendingAutoplay: pendingAutoplay, snapshot: snapshot() }; },
    requestPlay: requestPlay,
    pauseAll: pauseAll,
    persistNow: persistNow,
    cleanCoverQuery: cleanCoverQuery,
    coverGuess: coverGuess,
    openSingleCoverPanel: openSingleCoverPanel,
    getTrackCover: getTrackCover,
    pickCoverMatch: pickCoverMatch,
    openCoverPanel: openCoverPanel,
    startCoverFill: startCoverFill,
    restoreCovers: restoreCovers,
    coverInfo: function (id) { return state.tracks.filter(function (t) { return t.id === id; }).map(function (t) { return { uid: t.uid, pic: t.pic, match: t.raw.coverMatch || null }; }); },
    rippleState: function () { return rippleHandle ? rippleHandle.stats() : { exists: false }; },
    ripplePoke: function (x, y, strong) { return rippleHandle ? rippleHandle.poke(x, y, strong) : 0; },
    rippleAudio: function () { return rippleHandle ? rippleHandle.audioState() : { exists: false }; },
    rippleAudioPoke: function (level) { if (!rippleHandle) return 0; rippleHandle.audioPoke(level); return rippleHandle.audioState().waves; },
    /* 涟漪分层（测试用）：喂一次音频瞬态 / 读增幅 / 手动重置分析统计。 */
    ripplePokeOnset: function (power, kind) { return rippleHandle ? rippleHandle.pokeOnset(power, kind) : 0; },
    rippleSetGain: function (g) { return rippleHandle ? rippleHandle.setGain(g) : 0; },
    rippleResetAnalysis: function () { return rippleHandle ? rippleHandle.resetAnalysis() : 0; },
    rippleClear: function () { return rippleHandle ? rippleHandle.clear() : 0; },
    /* 涟漪可调参数（测试用）：读写 / 重置 / 默认值。 */
    rippleTune: function () { return rippleHandle ? rippleHandle.getTune() : null; },
    rippleSetTune: function (patch) { return rippleHandle ? rippleHandle.setTune(patch) : null; },
    rippleResetTune: function () { return rippleHandle ? rippleHandle.resetTune() : null; },
    rippleTuneDefaults: function () { return rippleHandle ? rippleHandle.defaults() : null; },
    /* 测试探针：单独画一个音频波，回报实际画了几层环（验证圈数预算）。 */
    rippleRingLayers: function (kind) { return rippleHandle ? rippleHandle.ringLayers(kind) : 0; },
    /* 跨源歌词兜底的匹配判定（测试用）：不依赖网络，直接喂结果集。 */
    pickLyricHit: pickLyricHit,
    lyricIsPlaceholder: lyricIsPlaceholder,
    /* 「原文（翻译）」拆分（测试用）：纯函数，直接喂一句歌词。 */
    splitLyricTranslation: splitLyricTranslation,
    normLyricTitle: normLyricTitle,
    normLyricAuthor: normLyricAuthor,
    /* 歌词关键词清洗（测试用）：纯函数，直接喂标题/歌手。 */
    cleanLyricQuery: cleanLyricQuery,
    lyricQueryOf: lyricQueryOf,
    pickByQuery: pickByQuery,
    lyricMatchOf: lyricMatchOf,
    /* 涟漪三层配色（测试用）：纯函数，直接喂封面主色与极性验证派生。 */
    ripplePalette: ripplePalette,
    rippleAccentFrom: accentFrom,
    rippleColorConfig: function () {
      return { hueOff: RIPPLE_HUE_OFF, satMul: RIPPLE_SAT_MUL, lightBase: RIPPLE_LIGHT_BASE, darkBase: RIPPLE_DARK_BASE, minContrast: RIPPLE_MIN_CONTRAST };
    },
    contrastOf: contrastOf,
    lyricAccentFromStars: lyricAccentFromStars,
    lyricAccentState: function () { return lyricAccentState; },
    stripLyricTiming: stripLyricTransitionDuration,
    stripLyricFontState: function () {
      var c = stripLyricFontCache;
      return c ? { size: c.size, upper: c.upper, width: c.width, height: c.height, count: c.lines.length } : null;
    },
    parseLrcDocument: parseLrcDocument,
    lyricAlignState: function () {
      return { active: !!lyricAlign, dragging: !!(lyricPress && lyricPress.dragging),
        draft: lyricAlign ? lyricAlign.draft : null, saved: savedLyricOffset(currentTrack()),
        base: lyricBaseOffset, time: lyricTimeAt(liveProgress()), index: lyricIndex,
        media: liveProgress(), follow: state.follow, raf: !!lyricAlignRaf,
        copies: state.tracks.filter(function (t) { return currentTrack() && t.id === currentTrack().id; }).map(function (t) { return { uid: t.uid, offset: t.raw.lyricOffset }; }) };
    },
    lyricFlowState: function () {
      return { focus: lyricFocus, index: lyricIndex, raf: !!lyricFlowRaf, follow: state.follow,
        width: lyrics.clientWidth, height: lyricGeometry.height, residual: lyricGeometry.residual,
        measuredWidth: lyricGeometry.width, maxScroll: lyricGeometry.maxScroll, needsMeasure: lyricNeedsMeasure,
        inView: lyricInView, surfaceVisible: lyricSurfaceVisible(), canFlow: canFlowLyrics(),
        frameAge: lyricFlowRaf ? performance.now() - lyricFrameAt : 0, frameRecoveries: lyricFrameRecoveries,
        position: lyrics.scrollTop - lyricGeometry.residual, font: parseFloat(lyrics.style.getPropertyValue('--lyric-font')),
        centers: lyricGeometry.centers.slice(), clock: lyricGeometry.clock.map(function (p) { return { t: p.t, f: p.f }; }) };
    },
    bindLyricMatch: bindLyricMatch,
    currentTrack: currentTrack,
    lyricAskState: function () { return { state: lyricState, hidden: $('lyricAsk') ? $('lyricAsk').hidden : null, popHidden: $('lyricMatchPop') ? $('lyricMatchPop').hidden : null }; },
    openLyricMatch: openLyricMatch,
    closeLyricMatch: closeLyricMatch,
    resetLyricMatch: resetLyricMatch,
    bindLyricMatch: bindLyricMatch,
    /* 手动匹配候选（测试用）：走真 submitLyricMatch / bindLmCandidate 控制流。 */
    lmCandidateState: function () {
      return { count: lmCandidateList.length, hidden: $('lmCandidates') ? $('lmCandidates').hidden : null,
        list: lmCandidateList.map(function (c) { return { title: c.title, author: c.author, server: c.server, mid: c.mid }; }),
        bound: currentTrack() ? lyricMatchOf(currentTrack()) : null };
    },
    lmSubmit: submitLyricMatch,
    lmBind: bindLmCandidate,
    openLyricAlign: openLyricAlign,
    closeLyricAlign: closeLyricAlign,
    /* 搜索页（测试用）：不依赖真实网络，直接喂结果验证渲染/落库。 */
    openSearch: openSearch,
    /* 链接分流（测试用）：纯函数，不依赖网络。 */
    detectLinkKind: detectLinkKind,
    importLink: importLink,
    /* 歌单管理（测试用）：最近播放记录 / 移动落点，不经 UI 直接驱动控制流。 */
    recordRecent: recordRecent,
    recentState: function () {
      return state.tracks.filter(function (t) { return t.list === 'recent'; })
        .map(function (t) { return { uid: t.uid, id: t.id, title: t.title }; });
    },
    resolveLinkTarget: resolveLinkTarget,
    /* 封面源代理（测试用）：纯函数，验 B站图床转同源。 */
    coverSrc: coverSrc,
    /* 剪贴板同步复制（测试用）：纯函数（execCommand 由测试桩控制）。 */
    copyTextSync: copyTextSync,
    moveTargetsFor: function (uid) {
      var t = trackByUid(uid);
      if (!t) return [];
      return moveTargetsFor(t.list).map(function (l) { return l.id; });
    },
    moveTrackTo: moveTrackTo,
    listIds: function () { return state.lists.map(function (l) { return l.id; }); },
    listsInfo: function () { return state.lists.map(function (l) { return { id: l.id, name: l.name }; }); },
    listTracks: function (listId) {
      return state.tracks.filter(function (t) { return t.list === listId; })
        .map(function (t) { return { uid: t.uid, id: t.id, title: t.title, artist: t.artist }; });
    },
    activeList: function () { return state.activeList; },
    currentUid: function () { return state.currentUid; },
    hasUid: function (uid) { return !!trackByUid(uid); },
    /* 曲目读数（测试用）：按 uid 取归一后的 mode/source/来源行文本，验「B站曲目落成在线」。 */
    kindOf: function (uid) {
      var t = trackByUid(uid);
      if (!t) return null;
      return { mode: t.mode, source: t.source, metaText: metaLine(t), title: t.title, id: t.id };
    },
    closeSearch: closeSearch,
    renderResults: function (list) { searchSeq++; searchBusy = false; searchPaginated = false; searchTotal = (list || []).length; searchLoadingMore = false; setDiscoverVisible(false); searchResults = list || []; renderSearchResults(); },
    /* 翻页（测试用）：真走 doSearch / loadMoreSearch 的控制流，只是不依赖键盘与滚动事件。 */
    setKeyword: function (kw) { if (searchInput) searchInput.value = kw || ''; },
    setServer: function (id) { searchServer = id; renderSearchServers(); },
    doSearch: doSearch,
    loadMore: loadMoreSearch,
    setPaginated: function (on) { searchPaginated = !!on; },
    scrollListToBottom: function () {
      if (!searchList) return 0;
      searchList.scrollTop = searchList.scrollHeight;
      return searchList.scrollTop;
    },
    setScope: function (sc) { searchScope = sc; renderSearchScope(); },
    /* 首次提示（测试用）：直接喂一个 read 结果，验弹/不弹的条件。
     * 每次先复位 hidden，避免上一次调用残留状态影响判定。 */
    firstRunState: function () {
      var el = $('firstRun');
      var hint = $('frAddHint');
      return { hidden: el ? el.hidden : null, addHint: hint ? hint.textContent : null,
        title: $('frTitle') ? $('frTitle').textContent : null };
    },
    firstRunTry: function (read) {
      var el = $('firstRun');
      if (el) el.hidden = true;
      maybeShowFirstRun(read);
      return el ? el.hidden : null;
    },
    /* 涟漪工具箱首启提示（测试用）：与 firstRun 同形，但多一层「工具箱此刻可见」条件。 */
    rippleTipState: function () {
      var el = $('rippleTip');
      return { hidden: el ? el.hidden : null, title: $('rippleTipTitle') ? $('rippleTipTitle').textContent : null };
    },
    rippleTipTry: function (read) {
      var el = $('rippleTip');
      if (el) el.hidden = true;
      maybeShowRippleTip(read);
      return el ? el.hidden : null;
    },
    /* 欢迎歌播种（测试用）：隔离验条件 —— 每个场景自己在快照上装一份 state，跑完还原，
     * 不污染主夹具。scenario：'hasTracks'（默认，模拟已用过的用户）/ 'empty'（模拟全新安装）。 */
    welcomeSeedTry: function (read, scenario) {
      var snapTracks = state.tracks, snapLists = state.lists, snapActive = state.activeList, snapUid = state.currentUid;
      var stale = {};
      state.lists = state.lists.filter(function (l) {
        if (l.name === WELCOME_LIST_NAME) { stale[l.id] = 1; return false; }
        return true;
      });
      state.tracks = state.tracks.filter(function (t) { return !stale[t.list]; });
      if (scenario === 'empty') { state.tracks = []; state.activeList = 'fav'; }
      return maybeSeedWelcome(read).then(function (ok) {
        var list = null;
        for (var i = 0; i < state.lists.length; i++) if (state.lists[i].name === WELCOME_LIST_NAME) list = state.lists[i];
        var inList = list ? state.tracks.filter(function (t) { return t.list === list.id; }) : [];
        var out = {
          seeded: ok,
          listId: list ? list.id : null,
          listName: list ? list.name : null,
          count: inList.length,
          trackId: inList[0] ? inList[0].id : null,
          trackUrl: inList[0] ? inList[0].url : null,
          activeList: state.activeList,
          favCount: state.tracks.filter(function (t) { return t.list === 'fav'; }).length
        };
        /* 还原（隔离）：场景只是探条件，不该改动主夹具。 */
        state.tracks = snapTracks; state.lists = snapLists; state.activeList = snapActive; state.currentUid = snapUid;
        renderAll();
        return out;
      });
    },
    welcomeTrack: welcomeTrack,
    clearSearch: clearSearch,
    /* B站分P（测试用）：不依赖真实网络 —— 探测/拉列表都可直接喂。 */
    biliPartsState: function () { return { probe: JSON.parse(JSON.stringify(biliProbe)), open: Object.keys(biliOpen), cacheKeys: Object.keys(biliPartsCache), probesLeft: biliProbesLeft }; },
    biliPartsProbe: function (bvid, n) { biliProbe[bvid] = n; renderSearchResults(); },
    biliPartsFeed: function (bvid, list) { biliPartsCache[bvid] = list; biliProbe[bvid] = list.length; renderSearchResults(); return list.length; },
    biliPartsToggle: function (idx) { toggleBiliParts(searchResults[idx]); },
    biliPartsImport: function (idx) { importBiliParts(searchResults[idx]); },
    biliPartsFavAll: function (idx) { favAllBiliParts(searchResults[idx]); },
    renderDiscover: function (o) {
      o = o || {};
      hotSongs = o.hot || []; discoverCharts = o.charts || []; discoverSheets = o.sheets || []; discoverRadios = o.radios || [];
      discoverLoaded = true;
      renderHotSongs(); renderCharts(); renderRadios();
    },
    searchState: function () { return { server: searchServer, scope: searchScope, results: searchResults.length, total: searchTotal, paginated: searchPaginated, loadingMore: searchLoadingMore, keyword: searchKeyword, open: !!(searchPage && !searchPage.hidden), discoverVisible: discoverActive() }; },
    /* 旧包名迁移（测试用）：纯函数，不依赖网络/真实磁盘。 */
    normalizeAppUrl: normalizeAppUrl,
    appId: function () { return APP_ID; }
  };
})();
