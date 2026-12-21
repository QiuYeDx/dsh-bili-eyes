// 设置页用的本地接口（挂在 DSH 的 webServer 上，同源；开发预览服务器也复用这个 handler）。
//   GET  /api/bili-eyes?view=overview|config|inbox|act
//   POST /api/bili-eyes {action, ...}   保存配置、扫码登录、清缓存、试看、刷列表、逛一圈、查收件箱、处理草稿…
// 只接受同源请求，请求体 ≤ 16 KB。登录信息（cookies）永远不经过这个接口返回。
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import QRCode from 'qrcode';
import { videoQueue, cancelVideo } from './video-jobs.js';
import { usageReport } from './model-usage.js';
import { BiliClient } from './bili-api.js';
import { resetResultIndex } from './result-cache.js';
import { cachePath, clearDir, dirStats } from './cache-dirs.js';
import { loadConfig, saveConfig, invalidFields, DEFAULTS, FIELDS, CONFIG_FILE, DATA_DIR, DSH_HOME, PERM_ROWS, AUDIENCES, MODE_TEXT, permFor, ASK_PRESETS } from './config.js';
import { loadCredential, saveCredential, removeCredential, qrGenerate, qrPoll } from './credential.js';
import { readHistory, clearHistory } from './history.js';
import { look, lookZoom, find, usage, resetLoginCache, makeClient, InputError } from './look.js';
import { BiliError } from './bili-api.js';
import { NetError } from './net.js';
import { feed } from './feed.js';
import { surf } from './surf.js';
import { loadTrails } from './surf-agent.js';
import { taskCenter } from './task-center.js';
import { archive } from './archive.js';
import { Readable } from 'node:stream';
import { taskControl, pausedTasks } from './task-state.js';
import { loadAuto, savedPlan, autoSurfNow } from './auto-surf.js';
import { loadInbox, markStored } from './inbox.js';
import { pollInbox, ownerName, writeClient, handleDraft } from './interact.js';
import { loadDrafts, readAudit, todayCounts, deleteSent, deletedIds, visibleIds, recheckHidden, ownFollows, ownerUnfollow, recheckFollows, ownFavs, ownerUnfav, KIND_TEXT, ActError, sleep } from './act.js';
import { sessionContext, gateKind, hello, recentJudgments } from './gate.js';
import { ALL_TOOLS, commentsName, toolsFor } from './tool-list.js';
import { checkBridge } from './adapters/dsh-qq.js';
import { loadEngine, saveEngine, engineLock, engineCount, ACTION_TEXT, CATS, NOTE_MAX } from './engine.js';
import { pollGuard, videoList, togglePatch } from './guard.js';
import { asrView, saveAsr, clearAsr, testAsr } from './asr-config.js';
import { patchStatus, applyPatches, findBridgeDirs, patchCheck } from './adapters/dsh-qq-patch.js';
import { mediaBins, mediaDirOf, resetFfmpegCheck } from './media.js';
import { installFfmpeg, installState } from './ffmpeg-fetch.js';
import { updateState, checkUpdate, checkUpdateIfStale, installInfo, changelogFor, QQ_GROUP } from './update.js';
import { loadEmotes, refreshEmotes, clearFresh, emoteStale, emoteImage, pkgIdsOf } from './emote.js';
import { loadStickers, addSticker, updateSticker, removeSticker, resumeStickers, stickerBytes, stickersToday, StickerError } from './sticker.js';

export const API_ROUTE = '/api/bili-eyes';
export const TOOL_NAMES = ALL_TOOLS;
const RESULT_CACHE = path.join(DATA_DIR, 'cache');
const PKG = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export function sameOrigin(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const origin = req.headers.origin;
  if (typeof origin !== 'string' || origin === '' || origin === 'null') return true;
  const host = req.headers.host;
  if (typeof host !== 'string' || host === '') return false;
  try { return new URL(origin).host === host; } catch { return false; }
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

// 上传表情包（图片 base64）的请求可以大一些，别的都 ≤ 16 KB
const BIG_BODY = 3 * 1024 * 1024;
function readBody(req, limit = 16384) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error(limit > 16384 ? '图片太大（最大 2 MB）' : '请求太大')); req.destroy(); return; } chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('请求不是 JSON')); } });
    req.on('error', reject);
  });
}

// ── 小工具 ────────────────────────────────────────────────────────────────
export { clearDir, dirStats };

function checkWritableDir(dir) {
  try {
    if (typeof dir !== 'string' || !path.isAbsolute(dir)) return { ok: false, error: '要是绝对路径' };
    const existed = fs.existsSync(dir);
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.write-test-${process.pid}`);
    fs.writeFileSync(probe, 'ok', { flag: 'wx' });
    fs.rmSync(probe, { force: true });
    return { ok: true, existed };
  } catch (e) {
    return { ok: false, error: e.code === 'EACCES' || e.code === 'EPERM' ? '没有写入权限' : e.message };
  }
}

/** 跑一下 yt-dlp / ffmpeg / ffprobe 看版本。只允许文件名是 yt-dlp / ffmpeg / ffprobe 的程序。 */
export function toolVersion(kind, file) {
  const name = { ytdlp: 'yt-dlp', ffprobe: 'ffprobe' }[kind] ?? 'ffmpeg';
  const exe = file || name;
  if (file && !new RegExp(`^${name}(\\.exe)?$`, 'i').test(path.basename(file))) return Promise.resolve({ ok: false, error: `不是 ${name}` });
  return new Promise((resolve) => {
    execFile(exe, [kind === 'ytdlp' ? '--version' : '-version'], { timeout: 10_000, windowsHide: true }, (err, stdout) => {
      if (err) return resolve({ ok: false, error: err.code === 'ENOENT' ? (file ? '文件不存在' : '在 PATH 上找不到') : String(err.message).slice(0, 120) });
      const first = String(stdout).split('\n')[0].trim();
      resolve({ ok: true, version: kind === 'ytdlp' ? first : (first.match(/version (\S+)/)?.[1] ?? first) });
    });
  });
}

function asrInfo() {
  const file = path.join(DSH_HOME, 'asr.json');
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    return { ok: Boolean(c.baseUrl), file, baseUrl: c.baseUrl ?? '', model: c.model ?? '', managed: Array.isArray(c.manage?.start) };
  } catch { return { ok: false, file }; }
}

// 登录状态：查一次 B站接口，缓存 60 秒
let loginCache = { at: 0, value: null };
async function loginInfo(force = false) {
  if (!force && loginCache.value && Date.now() - loginCache.at < 60_000) return loginCache.value;
  const cred = loadCredential();
  let value;
  if (!cred) value = { state: 'none' };
  else {
    try {
      const nav = await new BiliClient({ cookies: cred.cookies }).nav();
      if (typeof nav.isLogin !== 'boolean') throw new Error('登录状态返回格式异常');
      value = nav.isLogin
        ? { state: 'ok', uname: nav.uname ?? cred.uname ?? '', mid: nav.mid ?? cred.mid ?? 0, vip: Boolean(nav.vipStatus), level: nav.level_info?.current_level ?? null, savedAt: cred.savedAt ?? '' }
        : { state: 'expired', uname: cred.uname ?? '', savedAt: cred.savedAt ?? '' };
    } catch (e) {
      value = { state: 'unknown', uname: cred.uname ?? '', savedAt: cred.savedAt ?? '', error: e instanceof NetError ? e.message : String(e.message).slice(0, 120) };
    }
  }
  loginCache = { at: Date.now(), value };
  return value;
}

// 「安装检查」里的 dsh-qq 补丁：门卫里填的桥接目录，加上 DSH 会话里出现过的桥接（没碰过门卫的人也看得到补丁没打）。
// 找桥接要扫会话目录，10 分钟找一次；补丁状态每次现读。
let bridgeScan = { at: 0, dirs: [] };
function bridgeChecks(cfg, judged) {
  if (Date.now() - bridgeScan.at > 600_000) bridgeScan = { at: Date.now(), dirs: findBridgeDirs(path.join(DSH_HOME, 'sessions'), judged.map((j) => j.cwd)) };
  const dirs = [...bridgeScan.dirs];
  if (cfg.qqBridgeDir && !dirs.some((d) => path.resolve(d).toLowerCase() === path.resolve(cfg.qqBridgeDir).toLowerCase())) dirs.unshift(cfg.qqBridgeDir);
  return dirs.map((d) => { try { return patchCheck(d, cfg.qqBridgeDir, patchStatus(d, toolsFor(cfg))); } catch { return null; } }).filter(Boolean);
}

// 扫码登录：二维码的 key 只留在服务端，界面只拿到图片
let pendingLogin = null;

const dataUrl = (buf) => `data:image/png;base64,${Buffer.from(buf).toString('base64')}`;

// ── 视图 ──────────────────────────────────────────────────────────────────
function cacheInfo(cfg) {
  return {
    results: dirStats(RESULT_CACHE, 'results'),
    storyboard: cfg.cacheDir ? dirStats(CACHE_DIRS.storyboard(cfg), 'storyboard') : { dir: '', bytes: 0, files: 0 },
    media: cfg.mediaDir ? dirStats(CACHE_DIRS.media(cfg), 'media') : { dir: '', bytes: 0, files: 0 },
    mediaMaxMb: cfg.mediaMaxMb,
    cacheHours: cfg.cacheHours,
    resultCacheMb: cfg.resultCacheMb,
  };
}

// 列表的筛选和分页：days（0 = 全部）、limit（一次给几条，「加载更多」就加大）
const daysSince = (q) => { const d = Number(q.get('days')); return d > 0 ? Date.now() - d * 86400_000 : 0; };
const limitOf = (q, def = 50) => Math.min(500, Math.max(10, Number(q.get('limit')) || def));
const pick = (q, k) => String(q.get(k) ?? '').trim();

async function getView(view, ctx, q = new URLSearchParams()) {
  const cfg = loadConfig();
  if (view === 'tasks') return { ...taskCenter(cfg), archive: ctx.legacy ? null : archive.snapshot({ limit: 6 }) };
  if (view === 'archive') {
    if (ctx.legacy) throw new Error('查看下载记录需要支持主人认证的 DSH 设置接口，请升级 DSH');
    return archive.snapshot({ query: pick(q, 'query').slice(0, 150), filter: pick(q, 'filter'), offset: Number(q.get('offset')), limit: 20 });
  }
  if (view === 'billing') return { report: usageReport(cfg, new Date(), true) };
  if (view === 'videoQueue') return { items: videoQueue(), capacity: cfg.videoQueueMax };
  if (view === 'overview') {
    const bins = mediaBins(cfg);
    const [login, ytdlp, ffmpeg, ffprobe] = await Promise.all([loginInfo(), toolVersion('ytdlp', cfg.ytdlpPath), toolVersion('ffmpeg', bins.ffmpegPath === 'ffmpeg' ? '' : bins.ffmpegPath), toolVersion('ffprobe', bins.ffprobePath === 'ffprobe' ? '' : bins.ffprobePath)]);
    const asr = asrInfo();
    const gk = gateKind(cfg);
    const judged = recentJudgments();
    const media = ffmpeg.ok && ffprobe.ok;
    const dl = installState();
    const onC = (p) => /^[a-z]:/i.test(p) && p[0].toLowerCase() === 'c';
    const registered = ctx.registered();
    const active = ctx.commentsTool ?? commentsName(cfg);
    const names = toolsFor({ commentsTool: active });
    const loginText = { ok: `B站已登录：${login.uname}`, expired: 'B站登录已过期', unknown: '暂时查不到 B站登录状态', none: 'B站没登录' }[login.state];
    return {
      version: PKG.version,
      login,
      usage: usage(cfg),
      modelUsage: usageReport(cfg),
      cache: cacheInfo(cfg),
      checks: [
        ...(active !== commentsName(cfg) ? [{ id: 'toolRestart', ok: false, label: '评论工具名已修改，等待重启', hint: '重启 DSH 后启用 ' + commentsName(cfg) + '。使用 dsh-qq 时请重新一键适配并重启桥接。' }] : []),
        { id: 'tools', ok: registered, label: registered ? `${names.length} 个工具已注册：${names.join('、')}` : '工具没注册', hint: registered ? '' : (ctx.registerError?.() || '在 DSH 里启用 dsh-bili-eyes 后彻底重启 DSH') },
        { id: 'ytdlp', ok: ytdlp.ok, optional: true, label: ytdlp.ok ? `yt-dlp ${ytdlp.version}` : `没有 yt-dlp：${ytdlp.error}`, hint: ytdlp.ok ? '' : '可选：插件自己能从 B站 下视频；装了 yt-dlp（winget install yt-dlp.yt-dlp）可以当后备' },
        { id: 'ffmpeg', ok: media, label: media ? `ffmpeg ${ffmpeg.version}，ffprobe ${ffprobe.version}` : `${ffmpeg.ok ? 'ffprobe' : 'ffmpeg'} 不可用：${(ffmpeg.ok ? ffprobe : ffmpeg).error}`, hint: media ? '' : '缺了它看不了画面，只有标题、简介、评论、字幕这些文字。点「下载」自动装到 DSH 的工具目录（约 50 MB），或者自己装好后在「设置 → 存储」里指定', install: !media || dl.running ? dl : null },
        { id: 'login', ok: login.state === 'ok', optional: true, label: login.state === 'ok' && login.level != null ? `${loginText}（LV${login.level}）` : loginText, hint: login.state === 'ok' ? (login.level === 0 ? 'LV0 不能发评论：去 B站 App 答题转正' : '') : '可选：不登录也能看视频；登录后才有 AI 字幕、AI 总结、1080P 放大、个性化推荐、关注动态、收件箱和写操作（建议用小号）' },
        { id: 'owner', ok: cfg.ownerMid > 0, optional: true, label: cfg.ownerMid > 0 ? `主人 UID：${cfg.ownerMid}` : '没设置主人的 B站 UID', hint: cfg.ownerMid > 0 ? '' : '可选：设置后她才能 @ 主人、私信主人、转达主人的私信（「互动 → 设置」）' },
        { id: 'gate', ok: true, optional: gk === 'builtin', label: { service: '门卫：桥接插件提供', 'dsh-qq': `门卫：dsh-qq 桥接（${cfg.qqBridgeDir}）`, http: `门卫：${cfg.gateUrl}`, builtin: '门卫：内置（按会话的 agentPreset / 工作目录判断）' }[gk], hint: (gk === 'builtin' ? '内置门卫只是推断：本机会话「先问主人」时弹 DSH 审批卡片；桥接会话只能起草、在「互动 → 待同意」里同意；收件箱没处转达。接 QQ 等桥接时最好让桥接提供门卫（docs/门卫协议.md）。' : '') + (judged.length ? ` 最近的会话：${judged.slice(0, 4).map((j) => `${j.label}${j.trusted ? '✓' : '✗'}`).join('，')}` : '') },
        ...bridgeChecks(cfg, judged),
        { id: 'inbox', ok: cfg.inboxOn, optional: true, label: cfg.inboxOn ? `收件箱：每 ${cfg.inboxIntervalSeconds} 秒查一次${cfg.inboxQuiet ? `，${cfg.inboxQuiet} 不查` : ''}` : '收件箱没开', hint: cfg.inboxOn ? (gk === 'builtin' ? '没接门卫：新消息只在收件箱中显示' : '') : '可选：在「收件箱 → 设置」里打开后，别人回复、@、私信会转达给她' },
        { id: 'disk', ok: !onC(mediaDirOf(cfg)), optional: true, label: `下载的视频放在 ${mediaDirOf(cfg)}`, hint: onC(mediaDirOf(cfg)) ? '在系统盘：视频多了占地方，可以在「设置 → 存储」换到别的盘' : '' },
        ...(registered && emoteStale(cfg, loadStickers().list) && !ctx.refreshTools?.() ? [{ id: 'emote', ok: false, optional: true, label: '表情设置改过了，但她的工具说明没更新上', hint: '平时改了马上就会更新；这次没更新上（看 DSH 日志里的「更新评论工具的说明失败」）。重启 DSH 就好。不能用的表情已经不让用了' }] : []),
        { id: 'asr', ok: asr.ok, optional: true, label: asr.ok ? `语音识别：${asr.baseUrl}${asr.model ? `（${asr.model}）` : ''}${asr.managed ? '，用到时自动拉起' : ''}` : '没配置语音识别', hint: asr.ok ? '' : '可选：没有字幕的视频就没有台词。在「设置 → 语音识别」里配：硅基流动填个 API Key 就行，也可以用本机服务' },
      ],
      todo: (() => {
        const drafts = loadDrafts().list.filter((x) => x.status === 'pending' && Date.now() - x.createdAt <= cfg.draftMinutes * 60_000).length;
        const inbox = loadInbox().items.filter((x) => x.status === 'new' || x.status === 'notified').length;
        const paused = pausedTasks();
        const auto = cfg.autoSurfOn ? savedPlan(loadAuto(), cfg) : null;
        const next = auto ? auto.slots.find((t) => !auto.done.includes(t)) ?? null : null;
        const counts = todayCounts(readAudit(500));
        return { drafts, inbox, inboxOn: cfg.inboxOn, paused: [...paused], autoSurf: { on: cfg.autoSurfOn, next, planned: !!auto?.plan }, writes: Object.entries(counts).filter(([k]) => k !== 'delete' && k !== 'visible').reduce((a, [, b]) => a + b, 0), counts };
      })(),
      configFile: CONFIG_FILE,
    };
  }
  // 顶部的版本角标：只读上次检查的结果，过期了在后台再查
  if (view === 'version') { checkUpdateIfStale(); return { update: updateState() }; }
  if (view === 'about') {
    const install = installInfo();
    const repo = String(PKG.repository?.url ?? '').replace(/^git\+/, '').replace(/\.git$/, '');
    return {
      name: PKG.name, version: PKG.version, author: PKG.author, authorUrl: repo.replace(/^(https:\/\/github\.com\/[^/]+).*$/, '$1'), license: PKG.license, qqGroup: QQ_GROUP,
      repo, bugs: PKG.bugs?.url ?? `${repo}/issues`, npm: `https://www.npmjs.com/package/${PKG.name}`,
      install, node: process.version, update: updateState(),
      changelog: changelogFor(PKG.version, { withUnreleased: install.kind === 'local' }),
    };
  }
  if (view === 'history') {
    const from = daysSince(q); const kind = pick(q, 'kind'); const source = pick(q, 'source'); const asker = pick(q, 'asker');
    const all = readHistory(1000).filter((e) => e.at >= from && (!kind || e.kind === kind) && (!source || e.source === source) && (!asker || e.ask?.asker === asker));
    const limit = limitOf(q);
    return { items: all.slice(0, limit), total: all.length };
  }
  if (view === 'actlog') {
    const entries = readAudit(2000);
    const gone = deletedIds(entries); const shown = visibleIds(entries);
    const from = daysSince(q); const kind = pick(q, 'kind'); const status = pick(q, 'status');
    const all = entries.filter((e) => e.kind !== 'delete' && e.kind !== 'visible' && e.at >= from && (!kind || e.kind === kind) && (!status || e.status === status));
    const limit = limitOf(q);
    return {
      items: all.slice(0, limit).map((e) => ({ ...e, deleted: gone.has(e.id), nowVisible: shown.has(e.id) })),
      total: all.length,
      hiddenOpen: entries.some((e) => e.status === 'hidden' && !gone.has(e.id) && !shown.has(e.id) && Date.now() - e.at < 7 * 86400_000),
      kindText: KIND_TEXT,
    };
  }
  if (view === 'trails') return { trails: loadTrails() };
  if (view === 'cache') return { cache: cacheInfo(cfg) };
  if (view === 'asr') return asrView();
  if (view === 'autosurf') {
    const st = cfg.autoSurfOn ? savedPlan(loadAuto(), cfg) : loadAuto();
    return { on: cfg.autoSurfOn, paused: pausedTasks().has('auto'), planned: !!st.plan, day: st.day, slots: cfg.autoSurfOn ? st.slots : [], done: st.done, runs: st.runs.slice(0, 15), gate: gateKind(cfg) !== 'builtin' };
  }
  // invalid：文件里现有的值超出范围的（手改过配置文件、或旧版本允许的值）；不挡保存，只在设置页提示
  if (view === 'config') return { config: cfg, activeCommentsTool: ctx.commentsTool ?? commentsName(cfg), defaults: DEFAULTS, fields: FIELDS, configFile: CONFIG_FILE, askPresets: ASK_PRESETS, invalid: invalidFields(cfg) };
  if (view === 'emotes') { ctx.refreshTools?.(); return emoteView(cfg); }
  // 「谁叫的」靠门卫认人：现在的门卫能不能给消息记录（recentMessages，协议 v2）
  if (view === 'askGate') {
    const hi = await hello(cfg);
    return { kind: hi.kind, name: hi.name, protocol: hi.protocol, supports: hi.actions.includes('recentMessages') };
  }
  if (view === 'inbox') {
    const st = loadInbox();
    const status = pick(q, 'status');   // open = 待处理（新的和已转达的）；空 = 全部
    const from = daysSince(q);
    const isOpen = (x) => x.status === 'new' || x.status === 'notified';
    const all = [...st.items].reverse().filter((x) => (x.at ?? 0) >= from && (status !== 'open' || isOpen(x)));
    const limit = limitOf(q);
    return { items: all.slice(0, limit), total: all.length, open: st.items.filter(isOpen).length, reports: loadEngine().pendingReport.length, scans: Object.keys(st.baseline?.scans ?? {}).length, lastCheck: st.lastCheck, lastError: st.lastError, started: Boolean(st.baseline), on: cfg.inboxOn, gate: gateKind(cfg) !== 'builtin' };
  }
  if (view === 'guard') {
    const st = loadEngine();
    const source = pick(q, 'source', ['guard', 'inbox']);
    const action = pick(q, 'action', Object.keys(ACTION_TEXT));
    const from = daysSince(q);
    const all = [...st.decisions].reverse().filter((d) => d.at >= from && (!source || d.source === source) && (!action || d.action === action));
    const limit = limitOf(q);
    return {
      mode: cfg.guardMode,
      inboxMode: cfg.inboxReplyMode,
      replyHome: permFor(cfg, 'reply', 'home'),
      modeText: MODE_TEXT,
      ownerMid: cfg.ownerMid,
      videos: videoList(cfg, st).map((v) => ({ ...v, note: st.notes[v.bvid] ?? '' })),
      videosAt: st.guard.videosAt,
      lastPoll: st.guard.lastPoll,
      lastError: st.guard.lastError,
      pending: st.guard.pending.length,
      scans: Object.keys(st.guard.scans).length,
      reports: st.pendingReport.length,
      today: engineCount(readAudit(2000)),
      perDay: cfg.engQuotaShared ? cfg.replyPerDay : cfg.engPerDay,
      items: all.slice(0, limit),
      total: all.length,
      actionText: ACTION_TEXT,
      cats: CATS,
      gate: gateKind(cfg) !== 'builtin',
    };
  }
  if (view === 'act') {
    const entries = readAudit(500);
    const drafts = loadDrafts();
    const login = await loginInfo();
    let owner = '';
    if (cfg.ownerMid) { try { owner = await ownerName(makeClient({ ...cfg, useLogin: true }).client, cfg); } catch { owner = ''; } }
    return {
      login,
      owner: { mid: cfg.ownerMid, name: owner },
      perm: { rows: PERM_ROWS, audiences: AUDIENCES, modeText: MODE_TEXT, values: Object.fromEntries(FIELDS.filter((f) => f.group === 'perm').map((f) => [f.key, cfg[f.key]])) },
      counts: todayCounts(entries),
      quota: { like: cfg.likePerDay, fav: cfg.favPerDay, comment: cfg.commentPerDay, reply: cfg.replyPerDay, dm: cfg.dmPerDay, post: cfg.postPerDay, follow: cfg.followPerDay },
      favs: ownFavs(readAudit(2000)),
      favFolder: cfg.favFolder || '默认收藏夹',
      follows: ownFollows(readAudit(2000)),
      followTag: cfg.followTag || DEFAULTS.followTag,
      followPausedUntil: drafts.followPausedUntil > Date.now() ? drafts.followPausedUntil : 0,
      followPauseReason: drafts.followPauseReason,
      paused: cfg.writePaused,
      pausedUntil: drafts.pausedUntil > Date.now() ? drafts.pausedUntil : 0,
      pauseReason: drafts.pauseReason,
      drafts: drafts.list.filter((d) => d.status === 'pending' || d.status === 'sending').map((d) => ({ ...d, expired: d.status === 'pending' && Date.now() - d.createdAt > cfg.draftMinutes * 60_000 })),
      kindText: KIND_TEXT,
      gate: gateKind(cfg) !== 'builtin',
    };
  }
  throw new Error(`不认识的 view：${view}`);
}

const CACHE_DIRS = {
  results: () => RESULT_CACHE,
  storyboard: (cfg) => cachePath(cfg.cacheDir, 'storyboard'),
  media: (cfg) => cachePath(cfg.mediaDir, 'media'),
};

async function postAction(body, ctx) {
  const cfg = loadConfig();
  if (ctx.legacy && (body.action === 'archive' ||
      (body.action === 'saveConfig' && Object.keys(body.config ?? {}).some((k) => k.startsWith('archive'))) ||
      (body.action === 'resetConfig' && body.group === 'archive'))) {
    throw new Error('保存视频需要支持主人认证的 DSH 设置接口，请升级 DSH');
  }
  switch (body.action) {
    case 'archive': return { message: await archive.local(body) };
    // 表情设置改了：评论、私信、动态三个工具马上换成新说明（index.js 的 refreshTools）
    case 'saveConfig': { const config = saveConfig(body.config ?? {}); ctx.refreshTools?.(); return { config, invalid: invalidFields(config) }; }
    case 'resetConfig': {
      const group = body.group;
      const keys = FIELDS.filter((f) => f.group === group).map((f) => f.key);
      if (!keys.length) throw new Error('不认识的分组');
      const config = saveConfig(Object.fromEntries(keys.map((k) => [k, DEFAULTS[k]])));
      ctx.refreshTools?.();
      return { config, invalid: invalidFields(config) };
    }
    // 表情：刷新账号的表情面板、去掉「新」标记
    case 'emoteRefresh': {
      const client = await writeClient(cfg);
      try { await refreshEmotes(client); } catch (e) { throw new Error(`没拉到表情面板：${e?.message ?? e}`); }
      ctx.refreshTools?.();
      return emoteView(loadConfig());
    }
    case 'emoteSeen': clearFresh(); return emoteView(cfg);
    // 表情包：加、改名字和说明、删、手动恢复
    case 'stickerAdd':
    case 'stickerUpdate':
    case 'stickerRemove':
    case 'stickerResume':
      try {
        if (body.action === 'stickerAdd') addSticker({ name: body.name, when: body.when, data: body.data });
        else if (body.action === 'stickerUpdate') updateSticker(body.id, { name: body.name, when: body.when });
        else if (body.action === 'stickerRemove') removeSticker(body.id);
        else resumeStickers();
      } catch (e) { if (e instanceof StickerError) throw new Error(e.message); throw e; }
      ctx.refreshTools?.();
      return emoteView(cfg);
    case 'checkPath': return checkWritableDir(String(body.path ?? '').trim());
    case 'checkTool': return toolVersion(body.kind === 'ytdlp' ? 'ytdlp' : 'ffmpeg', String(body.path ?? '').trim());
    case 'ffmpegInstall': return { install: installFfmpeg() };
    case 'ffmpegState': {
      const s = installState();
      if (s.done) resetFfmpegCheck();
      return { install: s };
    }
    case 'refreshLogin': return { login: await loginInfo(true) };
    case 'loginStart': {
      const { url, key } = await qrGenerate();
      pendingLogin = { key, at: Date.now() };
      return { qr: await QRCode.toDataURL(url, { width: 240, margin: 1 }) };
    }
    case 'loginPoll': {
      if (!pendingLogin) return { state: 'expired' };
      if (Date.now() - pendingLogin.at > 175_000) { pendingLogin = null; return { state: 'expired' }; }
      const r = await qrPoll(pendingLogin.key);
      if (r.state === 'expired') pendingLogin = null;
      if (r.state !== 'ok') return { state: r.state };
      pendingLogin = null;
      const nav = await new BiliClient({ cookies: r.cookies }).nav().catch(() => ({}));
      saveCredential({ cookies: r.cookies, refreshToken: r.refreshToken, uname: nav.uname ?? '', mid: nav.mid ?? 0, savedAt: new Date().toISOString() });
      resetLoginCache();
      return { state: 'ok', login: await loginInfo(true) };
    }
    case 'logout':
      removeCredential();
      resetLoginCache();
      return { login: await loginInfo(true) };
    case 'taskControl': return taskControl(body);
    case 'cancelVideo': return { cancelled: cancelVideo(body.id) };
    case 'clearCache': {
      const dir = CACHE_DIRS[body.which]?.(cfg);
      if (!dir) throw new Error(body.which in CACHE_DIRS ? '这个目录用的是默认位置，这里不清理' : '不认识的缓存');
      if (body.which === 'results') resetResultIndex();
      return { cleared: clearDir(dir, body.which) };
    }
    case 'clearHistory': clearHistory(); return {};
    case 'checkUpdate': return { update: await checkUpdate() };
    case 'openFolder': {
      const dir = body.which === 'data' ? DATA_DIR : CACHE_DIRS[body.which]?.(cfg);
      if (!dir) throw new Error('这个目录用的是默认位置');
      fs.mkdirSync(dir, { recursive: true });
      if (process.platform === 'win32') spawn('explorer.exe', [path.normalize(dir)], { detached: true, stdio: 'ignore' }).unref();
      else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [dir], { detached: true, stdio: 'ignore' }).unref();
      return { opened: dir };
    }
    case 'try': {
      const t = Date.now();
      try {
        let r;
        if (body.mode === 'find') r = await find({ query: body.query, order: body.order, duration: body.duration, limit: body.limit }, { source: 'ui' });
        else if (body.mode === 'zoom') r = await lookZoom({ url: body.url, from: Number(body.from), to: Number(body.to), cells: body.cells ? Number(body.cells) : undefined }, { source: 'ui' });
        else {
          const args = { url: body.url, boardMode: ['standard', 'auto', 'text'].includes(body.boardMode) ? body.boardMode : undefined, detail: body.detail === 'low' ? 'low' : 'med' };
          if (body.from !== '' && body.from != null) args.from = Number(body.from);
          if (body.to !== '' && body.to != null) args.to = Number(body.to);
          r = await look(args, { source: 'ui' });
        }
        return { text: r.text, images: r.pngs.map(dataUrl), cached: Boolean(r.cached), ms: Date.now() - t, meta: r.meta ?? null, items: r.items ?? null };
      } catch (e) {
        if (e instanceof InputError || e instanceof BiliError || e instanceof ActError) throw new Error(e.message);
        throw e;
      }
    }
    case 'feed': {
      const r = await feed({ source: body.source, up: body.up, limit: 12 }, { source: 'ui' });
      return { items: r.items, title: r.meta.title };
    }
    case 'surf': {
      const t = Date.now();
      const ask = ctx.ask?.('surf');
      const r = await surf({ direction: body.direction ?? '' }, { source: 'ui', ask, commentsTool: ctx.commentsTool });
      return { text: r.text, items: r.items ?? [], ms: Date.now() - t, model: Boolean(ask), tokens: ask?.usage, mode: r.meta?.mode ?? 'quick', steps: r.meta?.steps ?? 0 };
    }
    case 'inboxCheck': return pollInbox({ force: true, getAsk: ctx.ask, log: ctx.log });
    case 'guardNow': return pollGuard({ force: true, getAsk: ctx.ask, log: ctx.log });
    case 'guardToggle': {
      const bvid = String(body.bvid ?? '');
      if (!/^BV[0-9A-Za-z]{10}$/.test(bvid)) throw new InputError('BV 号不对');
      return { config: saveConfig(togglePatch(cfg, loadEngine(), bvid, body.watch === true)) };
    }
    case 'guardNote': {
      const bvid = String(body.bvid ?? '');
      if (!/^BV[0-9A-Za-z]{10}$/.test(bvid)) throw new InputError('BV 号不对');
      const text = String(body.text ?? '').trim();
      if (Array.from(text).length > NOTE_MAX) throw new InputError(`问答备忘最多 ${NOTE_MAX} 个字`);
      return engineLock(() => { const st = loadEngine(); if (text) st.notes[bvid] = text; else delete st.notes[bvid]; saveEngine(st); return { ok: true }; });
    }
    case 'autoSurfNow': return { run: await autoSurfNow({ ask: ctx.ask?.('auto') ?? null, log: ctx.log }) };
    case 'inboxMark': {
      const n = await markStored(body.ids, ['done', 'ignored', 'new'].includes(body.status) ? body.status : 'done');
      return { changed: n };
    }
    case 'asrSave': return saveAsr({ mode: body.mode, baseUrl: body.baseUrl, model: body.model, key: body.key, language: body.language, start: body.start });
    case 'asrClear': return clearAsr();
    case 'asrTest': return testAsr();
    case 'dshqqCheck': {
      if (!cfg.qqBridgeDir) throw new Error('还没填 dsh-qq 桥接目录（填好先保存）');
      return { check: await checkBridge(cfg.qqBridgeDir), patches: patchStatus(cfg.qqBridgeDir, toolsFor(cfg)) };
    }
    case 'dshqqPatch': {
      if (!cfg.qqBridgeDir) throw new Error('还没填 dsh-qq 桥接目录（填好先保存）');
      return { steps: applyPatches(cfg.qqBridgeDir, { revert: body.revert === true, tools: toolsFor(cfg) }) };
    }
    case 'gateTest': {
      if (gateKind(cfg) === 'builtin') throw new Error(cfg.gateMode === 'dsh-qq' ? '门卫来源选了 dsh-qq，但还没填桥接目录' : '现在用的是内置门卫（没填门卫地址，也没有桥接提供门卫服务）');
      const t = Date.now();
      const hi = await hello(cfg);
      const c = await sessionContext(cfg, 'gate-test');
      if (/门卫没响应/.test(c.label)) throw new Error(c.label);
      return { ms: Date.now() - t, label: `${c.label || '（门卫没给说明）'}；协议 v${hi.protocol}${hi.name ? `（${hi.name}）` : ''}` };
    }
    case 'ownerLookup': {
      const mid = Number(body.mid);
      if (!Number.isSafeInteger(mid) || mid <= 0) throw new Error('UID 是一串数字');
      return { owner: await makeClient({ ...cfg, useLogin: true }).client.card(mid) };
    }
    case 'draft': {
      const decision = body.decision === 'drop' ? 'drop' : 'send';
      const client = decision === 'send' ? await writeClient(cfg) : null;
      return handleDraft(Number(body.id), decision, { cfg, client, via: 'ui' });
    }
    case 'recheck': return recheckHidden({ client: await writeClient(cfg) });
    case 'unfollow': return ownerUnfollow(Number(body.mid), { cfg, client: await writeClient(cfg) });
    case 'unfav': return ownerUnfav(Number(body.aid), { cfg, client: await writeClient(cfg) });
    case 'undoTodayFollows': {
      const client = await writeClient(cfg);
      const today = new Date().toDateString();
      const list = ownFollows(readAudit(2000)).filter((f) => new Date(f.at).toDateString() === today);
      let done = 0;
      for (const f of list) {
        if (done) await sleep(5500);   // 设置页取关之间也隔 5 秒
        const r = await ownerUnfollow(f.mid, { cfg, client });
        if (r.status === 'sent') done += 1;
      }
      return { total: list.length, done };
    }
    case 'recheckFollows': return recheckFollows({ client: await writeClient(cfg) });
    case 'deleteSent': return deleteSent(String(body.id ?? ''), { cfg, client: await writeClient(cfg) });
    default: throw new Error(`不认识的操作：${body.action}`);
  }
}

/** 设置页显示的图：B站表情（代理 + 本地缓存）、主人上传的表情包。 */
async function sendImage(res, q) {
  let img = null;
  if (q.get('src') === 'sticker') {
    const item = loadStickers().list.find((x) => x.id === Number(q.get('id')));
    if (item) { try { img = { buf: stickerBytes(item), type: item.type }; } catch { img = null; } }
  } else {
    img = await emoteImage(String(q.get('url') ?? '')).catch(() => null);
  }
  if (!img) { res.writeHead(404, { 'cache-control': 'no-store' }); return res.end(); }
  res.writeHead(200, { 'content-type': img.type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' });
  return res.end(img.buf);
}

/** 「表情」页：账号里的表情系列（启用没启用）、表情包、要不要提醒重启。 */
function emoteView(cfg) {
  const cache = loadEmotes();
  const st = loadStickers();
  const on = pkgIdsOf(cfg.emotePkgs);
  return {
    at: cache.at, error: cache.error,
    packages: cache.packages.map((p) => ({ ...p, on: on.has(p.id), fresh: cache.fresh.includes(p.id) })),
    stale: emoteStale(cfg, st.list),
    stickers: st.list.map(({ id, name, when, width, height, bytes, type, uploaded }) => ({ id, name, when, width, height, bytes, type, uploaded: Boolean(uploaded?.url) })),
    stickerPausedUntil: st.pausedUntil > Date.now() ? st.pausedUntil : 0,
    stickerPauseReason: st.pauseReason,
    stickerToday: stickersToday(readAudit(2000)),
  };
}

/** 主接口。ctx.registered(): 工具是否已注册（DSH 里由插件提供，预览服务器里模拟）。 */
export function makeApiFetch(ctx) {
  const handle = makeApiHandler(ctx);
  return async (request) => {
    const req = request.body ? Readable.fromWeb(request.body) : Readable.from([]);
    req.method = request.method;
    req.url = request.url;
    req.headers = Object.fromEntries(request.headers);
    req.headers.host ??= new URL(request.url).host;
    let init, response;
    await handle(req, {
      writeHead(status, headers) { init = { status, headers }; },
      end(body) { response = new Response(body, init); },
    });
    return response;
  };
}

export function makeApiHandler(ctx = { registered: () => true }) {
  return async function handler(req, res) {
    if (!sameOrigin(req)) return json(res, 403, { ok: false, error: '只接受本机 DSH 页面的请求' });
    const url = new URL(req.url, 'http://local');
    const success = (payload) => {
      // 保存其他设置也会返回完整配置。未认证的旧接口不能借此读到视频存放位置。
      if (ctx.legacy && payload?.config && Object.hasOwn(payload.config, 'archiveDir'))
        payload = { ...payload, config: { ...payload.config, archiveDir: '' } };
      return json(res, 200, { ok: true, ...payload });
    };
    try {
      if (req.method === 'GET' && url.searchParams.get('view') === 'img') return sendImage(res, url.searchParams);
      if (req.method === 'GET') return success(await getView(url.searchParams.get('view') || 'overview', ctx, url.searchParams));
      if (req.method === 'POST') {
        const big = url.searchParams.get('upload') === 'sticker';
        const body = await readBody(req, big ? BIG_BODY : 16384);
        if ((body.action === 'stickerAdd') !== big) throw new Error('上传表情包要走 ?upload=sticker，别的操作不能');
        return success(await postAction(body, ctx));
      }
      return json(res, 405, { ok: false, error: '只支持 GET / POST' });
    } catch (e) {
      return json(res, 400, { ok: false, error: e.message, errors: e.errors });
    }
  };
}

