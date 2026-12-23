// 守评论区：盯着主人投稿的评论区，定时拉新评论交给评论引擎（engine.js）。
// 主人投稿下的新评论，通知是发给主人的号的，她的小号收不到，所以只能定时去看：
// 每个被盯的视频按时间翻页读取评论，记住看到哪了；第一次只记位置，不回旧评论。
// 只看顶层新评论；别人回复她的楼中楼走收件箱。
import { loadConfig } from './config.js';
import { loadCredential } from './credential.js';
import { clip } from './look.js';
import { writeClient, ownerName as ownerNameOf } from './interact.js';
import { pausedTasks, beginTask } from './task-state.js';
import { inQuiet } from './inbox.js';
import { collectPages } from './pages.js';
import { loadEngine, saveEngine, processBatch, reportLines, sendReport, engineLock } from './engine.js';

const VIDEO_REFRESH_MS = 30 * 60_000;
const BATCH = 12;          // 一次最多交给模型几条

// 同一秒可能有多条不同评论，分别记下该秒已经见过的 rpid。
// 旧版只有时间戳，用严格大于避免升级时把已处理的边界评论重新回复一遍。
async function readVideo(client, guard, v, now, signal) {
  const aid = v.aid;
  const cursor = guard.cursors[aid];
  const seen = new Set(guard.cursorIds[aid] ?? []);
  const first = cursor == null;
  let initialTime = guard.scans[aid]?.rows?.[0]?.at;
  const rows = await collectPages(guard.scans, aid, async (offset = '') => {
    signal.throwIfAborted();
    const page = await client.comments(aid, { sort: 'new', n: 20, offset });
    if (!Array.isArray(page.list) || page.list.some((x) => !x.rpid || x.rpid === 'undefined' || !(x.at > 0))) throw new Error('评论缺少编号或时间');
    initialTime ??= page.list[0]?.at;
    return {
      rows: page.list.map((x) => ({ ...x, id: String(x.rpid) })),
      end: page.list.some((x) => x.at < (first ? initialTime : cursor)),
      next: page.next,
    };
  });
  if (!rows) return [];
  const maxAt = rows.reduce((t, x) => Math.max(t, x.at), cursor ?? 0) || Math.floor(now / 1000) * 1000;
  const fresh = first ? [] : rows.filter((x) => x.at > cursor || (x.at === cursor && guard.cursorIds[aid] && !seen.has(x.id)));
  const items = fresh.sort((a, b) => a.at - b.at).map((x) => ({
    key: x.id, source: 'guard', oid: aid, type: 1, root: x.id, parent: x.id, rpid: x.id,
    at: x.at, user: { mid: x.mid, name: x.user }, text: x.text, replies: x.replies,
    bvid: v.bvid, title: v.title, url: `https://www.bilibili.com/video/${v.bvid}`, ownerVideo: true,
  }));
  const boundary = maxAt === cursor ? seen : new Set();
  for (const x of rows) if (x.at === maxAt) boundary.add(x.id);
  guard.cursorIds[aid] = [...boundary];
  guard.cursors[aid] = maxAt;
  return items;
}

/** 文本里的 BV 号（去重）。 */
export const bvList = (s) => [...new Set(String(s ?? '').match(/BV[0-9A-Za-z]{10}/g) ?? [])];

/** 主人最近的投稿（半小时更新一次）写进 st.guard.videos。 */
export async function refreshVideos(client, cfg, st, now = Date.now(), force = false) {
  if (!force && now - st.guard.videosAt < VIDEO_REFRESH_MS) return;
  const list = await client.upVideos(cfg.ownerMid);
  for (const v of list) st.guard.videos[v.bvid] = { ...(st.guard.videos[v.bvid] ?? {}), bvid: v.bvid, title: v.title, pubdate: v.pubdate, owner: true };
  st.guard.videosAt = now;
}

/**
 * 主人的投稿列表（设置页用）和现在盯着哪些。
 * 返回 [{bvid, title, pubdate, watched, manual, excluded, owner}]，新的在前。
 */
export function videoList(cfg, st, now = Date.now()) {
  const ex = new Set(bvList(cfg.guardExclude));
  const manual = new Set(bvList(cfg.guardVideos));
  const all = new Map(Object.values(st.guard.videos).filter((v) => v.owner !== false || manual.has(v.bvid)).map((v) => [v.bvid, v]));
  for (const b of manual) if (!all.has(b)) all.set(b, { bvid: b, title: '', pubdate: 0 });
  const recent = (v) => !(cfg.guardDays > 0 && v.pubdate && now / 1000 - v.pubdate > cfg.guardDays * 86400);
  return [...all.values()].map((v) => {
    const isManual = manual.has(v.bvid);
    const auto = cfg.guardAutoNew && v.owner !== false && recent(v);
    return { bvid: v.bvid, title: v.title ?? '', pubdate: v.pubdate ?? 0, owner: v.owner !== false, manual: isManual, excluded: ex.has(v.bvid), watched: (auto || isManual) && !ex.has(v.bvid) && v.owner !== false };
  }).sort((a, b) => (b.pubdate || 0) - (a.pubdate || 0));
}

/**
 * 设置页勾选 / 取消勾选一个投稿：改 guardExclude / guardVideos，返回要保存的配置补丁。
 */
export function togglePatch(cfg, st, bvid, watch, now = Date.now()) {
  const ex = bvList(cfg.guardExclude).filter((b) => b !== bvid);
  const manual = bvList(cfg.guardVideos);
  const v = st.guard.videos[bvid];
  const recent = v && !(cfg.guardDays > 0 && v.pubdate && now / 1000 - v.pubdate > cfg.guardDays * 86400);
  const autoCovers = cfg.guardAutoNew && v?.owner !== false && recent;
  if (watch) return { guardExclude: ex.join('\n'), guardVideos: (autoCovers || manual.includes(bvid) ? manual : [...manual, bvid]).join('\n') };
  return { guardExclude: (autoCovers ? [...ex, bvid] : ex).join('\n'), guardVideos: manual.filter((b) => b !== bvid).join('\n') };
}

let running = false;
/**
 * 看一次（定时，或者设置页「现在看一次」force=true）。
 * @param {{cfg?, getAsk?:()=>Function|null, now?, log?, force?, deps?}} o
 */
export async function pollGuard({ cfg = loadConfig(), getAsk = null, now = Date.now(), log = () => {}, force = false, deps = {} } = {}) {
  if (running) return { checked: false, reason: '正在看', error: '本轮还没结束' };
  if (!force && cfg.guardMode === 'off') return { checked: false, reason: '没开' };
  if (pausedTasks().has('guard')) return { checked: false, error: '守评论区已暂停，请先在任务中心恢复' };
  if (!cfg.ownerMid) return { checked: false, error: '还没设置主人 UID（互动 → 设置）' };
  const quiet = inQuiet(cfg.inboxQuiet, new Date(now));
  if (!force) {
    if (quiet && cfg.inboxQuietMode === 'skip') return { checked: false, reason: '安静时段' };
    if (now - loadEngine().guard.lastPoll < cfg.guardIntervalMinutes * 60_000) return { checked: false, reason: '还没到时间' };
  }
  const cred = loadCredential();
  if (!cred) return { checked: false, error: 'B站没登录' };
  const task = beginTask('guard', '等待评论引擎');
  const { signal } = task;
  running = true;
  try {
    return await engineLock(async () => {
      const st = loadEngine();
      st.guard.lastPoll = now;
      try {
        signal.throwIfAborted();
        task.phase = '检查投稿';
        const client = await (deps.writeClient ?? writeClient)(cfg, signal);
        const errors = [];
        try { await refreshVideos(client, cfg, st, now, force); }
        catch (e) { errors.push('投稿列表：' + e.message); }
        const known = new Set(st.guard.pending.map((x) => String(x.key)));
        const watched = videoList(cfg, st, now).filter((v) => v.watched);
        const fresh = [];
        for (const [i, w] of watched.entries()) {
          signal.throwIfAborted();
          task.phase = `读取评论 · ${i + 1}/${watched.length}`;
          try {
            let v = st.guard.videos[w.bvid] ?? { bvid: w.bvid };
            if (!v.aid) {
              const info = await client.view({ bvid: w.bvid });
              v = { ...v, aid: Number(info.aid), title: info.title ?? v.title ?? '', desc: clip(info.desc, 500),
                pubdate: Number(info.pubdate) || v.pubdate || 0, owner: Number(info.owner?.mid) === Number(cfg.ownerMid) };
              st.guard.videos[w.bvid] = v;
            }
            if (!v.owner) continue;
            for (const x of await readVideo(client, st.guard, v, now, signal)) {
              if (known.has(x.key)) continue;
              known.add(x.key);
              fresh.push(x);
              st.guard.pending.push(x);
            }
          } catch (e) { errors.push(w.bvid + '：' + e.message); }
        }
        // 模型和通知都可能超时。先原子保存新评论及其读取位置。
        saveEngine(st);

        signal.throwIfAborted();
        const hold = quiet && cfg.inboxQuietMode === 'hold' && !force;
        let res = { results: [] };
        const batch = st.guard.pending.filter((x) => !(x.retry?.after > now)).slice(0, BATCH);
        if (!hold && cfg.guardMode !== 'off' && batch.length) {
          task.phase = `判断 ${batch.length} 条评论`;
          const name = await ownerNameOf(client, cfg).catch(() => '');
          res = await processBatch(batch, {
            cfg, signal, ask: getAsk?.('guard') ?? null, client, selfMid: Number(cred.cookies.DedeUserID) || 0, ownerName: name, st, now, deps,
            beforeSend(x) { task.phase = '提交回复'; x.sending = true; saveEngine(st); },
          });
          for (const r of res.results) {
            if (r.action === 'held') delete batch.find((x) => x.key === r.key).sending;
          }
          const done = new Set(res.results.filter((r) => r.action !== 'held').map((r) => r.key));
          st.guard.pending = st.guard.pending.filter((x) => !done.has(x.key));
        }
        if (!hold && cfg.guardMode !== 'off') {
          const lines = reportLines(res.results, cfg.guardReport);
          task.phase = '转达处理结果';
          await sendReport(lines, { cfg, st, now, signal, notifyImpl: deps.notify, persist: saveEngine });
        }
        signal.throwIfAborted();
        if (res.error) errors.push(res.error);
        st.guard.lastError = clip(errors.join(' / '), 240);
        const n = (a) => res.results.filter((r) => r.action === a).length;
        if (fresh.length || res.results.length) log(`守评论区：新评论 ${fresh.length} 条；回了 ${n('replied')}，起草 ${n('draft')}，转告主人 ${n('notified')}，跳过 ${n('skipped')}${hold ? '（安静时段，先攒着）' : ''}`);
        return { checked: true, videos: watched.length, fresh: fresh.length, pending: st.guard.pending.length, hold, replied: n('replied'), draft: n('draft'), notified: n('notified'), skipped: n('skipped'), error: st.guard.lastError || undefined };
      } catch (e) {
        if (signal.aborted) return { checked: false, cancelled: true, error: '已取消本轮任务' };
        st.guard.lastError = clip(e?.message ?? e, 160);
        return { checked: false, error: st.guard.lastError };
      } finally {
        saveEngine(st);
      }
    });
  } finally { task.finish(); running = false; }
}
