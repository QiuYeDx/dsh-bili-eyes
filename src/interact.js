// 工具层：把模型给的参数（链接、rpid、收件箱编号）换成写操作要的参数，交给 act.js；收件箱轮询也在这里。
import { randomUUID } from 'node:crypto';
import { loadConfig, currentConfig, DEFAULTS, isFriend } from './config.js';
import { videoUp, videoAudience, replyAudience } from './audience.js';
import { loadCredential } from './credential.js';
import { InputError, makeClient, resolveVideo, clip, wellFormed } from './look.js';
import { request, confirm, checkText, loadDrafts, readAudit, ownFollows, ownFavs, ActError } from './act.js';
import { resolveUp } from './feed.js';
import { watchedUp } from './seen-ups.js';
import { rememberOwnerSeen } from './owner-seen.js';
import { parseInput } from './url.js';
import { pausedTasks, beginTask } from './task-state.js';
import { meter } from './model-usage.js';
import { nativeApprover, sessionContext } from './gate.js';
import { ensureDevice } from './device.js';
import { loadInbox, saveInbox, checkInbox, deliver, inQuiet, formatInbox, inboxLock, markStored, byEngine, ownerVideos } from './inbox.js';
import { loadEngine, saveEngine, processBatch, reportLines, sendReport, engineLock } from './engine.js';
import { tidyEmotes, droppedNote, hasWords, refreshIfStale } from './emote.js';
import { pickSticker } from './sticker.js';

// bili_comments 返回过的评论：rpid → {root, oid, user, mid}。回复时靠它找到楼层（楼中楼的 root 不是它自己），也靠它知道回的是谁。
const seenComments = new Map();
export function rememberComments(oid, list) {
  for (const c of list) {
    seenComments.set(String(c.rpid), { root: c.root && c.root !== '0' ? String(c.root) : String(c.rpid), oid: String(oid), user: c.user, mid: Number(c.mid) || 0 });
    if (seenComments.size > 2000) seenComments.delete(seenComments.keys().next().value);
  }
}

// 主人的昵称（@ 要用），缓存一小时
let ownerCache = { mid: 0, name: '', at: 0 };
export async function ownerName(client, cfg) {
  if (!cfg.ownerMid) return '';
  if (ownerCache.mid === cfg.ownerMid && Date.now() - ownerCache.at < 3600_000 && ownerCache.name) return ownerCache.name;
  const c = await client.card(cfg.ownerMid);
  ownerCache = { mid: cfg.ownerMid, name: c.name, at: Date.now() };
  return c.name;
}

/** 工具执行上下文里的会话 id（不同版本字段名不一样，挨个试）。 */
export function sessionIdOf(exec) {
  const agent = exec?.agent?.session;
  const session = exec?.session;
  return [agent?.id, agent?.sessionId, agent?.header?.id, session?.id, session?.sessionId,
    session?.header?.id, exec?.sessionId, agent?.key, session?.key]
    .find(x => typeof x === 'string' && x) ?? '';
}

/** 写操作用的客户端：已登录，并补齐设备标识（见 device.js）。 */
export async function writeClient(cfg, signal) {
  signal?.throwIfAborted();
  const cred = loadCredential();
  if (!cred) throw new InputError('B站没登录，先在设置页扫码登录（建议用小号）');
  const client = makeClient({ ...cfg, useLogin: true }).client;
  await ensureDevice(client);
  // 频率等待、签名、上传表情包等步骤都可能跨过暂停或换号。实际 POST 前最后检查一次。
  client.beforeWrite = () => {
    if (signal?.aborted) throw new ActError('本轮已取消，未执行后续写操作');
    if (loadConfig().writePaused) throw new ActError('主人在设置页按了「全部停下」');
    if (loadCredential()?.cookies?.SESSDATA !== client.cookies.SESSDATA) throw new ActError('登录状态已改变，请重新发起操作');
  };
  return client;
}

const opts = (cfg, client, exec, extra = {}) => ({ cfg, client, signal: exec?.signal, sessionId: sessionIdOf(exec), session: exec?.agent?.session ?? exec?.session ?? null, approve: nativeApprover(exec), via: 'tool', ...extra });

async function afterSent(r, inboxId, note = '') {
  if (r.status === 'sent' && inboxId) await markStored([inboxId], 'done');
  return note ? { ...r, text: `${r.text}${note}` } : r;
}

/**
 * 正文里的表情：按当前设置去掉不能用的（emote.js），再做正文检查。
 * 返回 {text, note}；没过检查抛 ActError。顺便在后台刷新过期的表情面板。
 */
export function prepareText(kind, raw, cfg, { ownerName: name = '', mention = false, client = null } = {}) {
  if (client) refreshIfStale(() => client);
  const t = tidyEmotes(raw, cfg);
  if (kind === 'comment' && t.text && !hasWords(t.text)) throw new ActError('顶层评论要有字，不能只发表情（回复别人时可以）');
  return { text: checkText(kind, t.text, { ownerName: name, mention }), note: droppedNote(t.dropped) };
}

export async function likeTool(args, exec, { cfg = loadConfig() } = {}) {
  if (args.fav) return favTool({ url: args.url, like: true }, exec, { cfg });   // 老写法：点赞 + 收藏
  const client = await writeClient(cfg, exec?.signal);
  const { v, url } = await resolveVideo(args.url, client);
  return request({ kind: 'like', payload: { aid: v.aid }, preview: `点赞《${clip(v.title, 40)}》`, target: { bvid: v.bvid, title: v.title, oid: String(v.aid), url }, audience: videoAudience(cfg, v.owner?.mid) }, opts(cfg, client, exec));
}

/**
 * 收藏 / 取消收藏。收藏放进设置里的收藏夹（favFolder）；取消只能取消她自己收藏的（审计记录，或者在她的收藏夹里）。
 * like=true 时收藏前先点赞。
 */
export async function favTool(args, exec, { cfg = loadConfig() } = {}) {
  const kind = args.action === 'remove' ? 'unfav' : 'fav';
  const client = await writeClient(cfg, exec?.signal);
  const { v, url } = await resolveVideo(args.url, client);
  const why = clip(String(args.why ?? '').replace(/\s+/g, ' ').trim(), 60);
  const rel = await client.archiveRelation(v.aid).catch(() => null);
  if (kind === 'fav' && rel?.favorite && (!args.like || rel.like)) return { status: 'refused', text: `《${clip(v.title, 30)}》已经收藏过了${args.like ? '，也赞过了' : ''}` };
  if (kind === 'unfav' && rel && !rel.favorite) return { status: 'refused', text: `《${clip(v.title, 30)}》本来就没收藏` };
  let own = false; let folderId = ''; let folder = '';
  if (kind === 'unfav') {
    const f = ownFavs(readAudit(2000)).find((x) => x.aid === Number(v.aid));
    if (f) { own = true; folderId = f.folderId; folder = f.folder; }
    else if (cfg.favFolder) {
      // 审计只留最近的记录：再看她的收藏夹里有没有
      try {
        const fo = (await client.favFolders()).find((x) => x.title === cfg.favFolder);
        if (fo && (await client.favFolderVideos(fo.id, 20)).some((x) => x.aid === Number(v.aid))) { own = true; folderId = String(fo.id); folder = fo.title; }
      } catch { /* 查不到就按不是她收藏的处理 */ }
    }
  }
  const payload = kind === 'fav' ? { aid: v.aid, ...(args.like ? { like: true } : {}) } : { aid: v.aid, folderId, folder };
  const preview = `${kind === 'fav' ? (args.like ? '点赞并收藏' : '收藏') : '取消收藏'}《${clip(v.title, 40)}》${why ? `：${why}` : ''}`;
  return request({ kind, payload, preview, target: { bvid: v.bvid, title: v.title, oid: String(v.aid), url, why }, own, audience: videoAudience(cfg, v.owner?.mid) }, opts(cfg, client, exec));
}

// 白名单可能来自旧版桥接，读取、修改、按编号回复都必须在插件内做同一项检查。
const inboxDenied = () => ({ status: 'refused', text: '收件箱仅限主人使用，请在主人私聊或 DSH 设置页处理。' });
async function allowInbox(exec, cfg, gateOpts, action) {
  const session = exec?.agent?.session ?? exec?.session;
  const sessionId = sessionIdOf(exec) || session?.header?.id;
  if (!sessionId) return false;
  const ctx = await sessionContext(cfg, { sessionId, session }, gateOpts);
  if (!ctx.trusted) return false;
  if (ctx.gate !== 'builtin') return true;
  // 内置门卫只能推断来源，不能证明身份。由本机主人逐次允许。
  if (!session?.header || session.header.parentSession) return false;
  const approve = nativeApprover(exec);
  return Boolean(approve && await approve('允许当前会话' + action + ' B站收件箱？其中可能包含私人消息。') === 'allowed-once');
}

export async function commentTool(args, exec, { cfg = loadConfig(), gateOpts } = {}) {
  if (args.inbox && !await allowInbox(exec, cfg, gateOpts, '按编号回复')) return inboxDenied();
  const client = await writeClient(cfg, exec?.signal);
  const name = await ownerName(client, cfg).catch(() => '');
  let kind = 'comment'; let target; let payload; let who = ''; let inboxId = ''; let audience;
  if (args.inbox) {
    inboxId = String(args.inbox).trim();
    const item = loadInbox().items.find((x) => x.id === inboxId);
    if (!item) throw new InputError(`收件箱里没有 ${inboxId}`);
    if (item.kind === 'dm') throw new InputError('这是私信，不是评论；主人的私信用 bili_dm 回');
    if (!item.target || item.target.oid === '0') throw new InputError('这条消息缺少回复需要的信息，没法回');
    kind = 'reply'; who = item.user.name;
    payload = { oid: item.target.oid, type: item.target.type, root: item.target.root, parent: item.target.parent, inbox: inboxId };
    target = { ...payload, title: item.where.title, url: item.where.uri, to: who };
    // 收件箱里的评论多半在视频下（type 1）；动态下的评论不知道是谁的地盘
    const upMid = Number(item.target.type) === 1 ? (await videoUp(client, item.target.oid)) || null : null;
    audience = replyAudience(cfg, { mid: item.user?.mid, upMid });
  } else {
    const { v, url } = await resolveVideo(args.url, client);
    const rpid = String(args.rpid ?? '').replace(/^#/, '').trim();
    if (rpid) {
      if (!/^\d{1,20}$/.test(rpid)) throw new InputError('rpid 是评论前面 # 后的那串数字');
      const known = seenComments.get(rpid);
      kind = 'reply'; who = known?.user ?? '';
      payload = { oid: String(v.aid), type: 1, root: known && known.oid === String(v.aid) ? known.root : rpid, parent: rpid };
      audience = replyAudience(cfg, { mid: known && known.oid === String(v.aid) ? known.mid : 0, upMid: Number(v.owner?.mid) || null });
    } else {
      payload = { oid: String(v.aid), type: 1, root: '0', parent: '0' };
      audience = videoAudience(cfg, v.owner?.mid);
    }
    target = { ...payload, bvid: v.bvid, title: v.title, url, to: who };
  }
  let note = '';
  try { ({ text: payload.text, note } = prepareText(kind, args.text, cfg, { ownerName: name, mention: Boolean(args.mention), client })); } catch (e) { if (e instanceof ActError) return { status: 'refused', text: `没发：${e.message}` }; throw e; }
  if (name && payload.text.includes(`@${name}`)) payload.atNameToMid = { [name]: cfg.ownerMid };
  // 表情包：能带就放进 payload（发出去时才上传）；不能带只发文字，告诉她为什么
  const pick = pickSticker(args.sticker, cfg, { kind, entries: readAudit(2000) });
  if (pick.sticker) { payload.sticker = pick.sticker; target.sticker = pick.sticker.name; }
  const preview = `${kind === 'reply' ? `回复${who ? ` ${who}` : ''}` : `在《${clip(target.title, 30)}》下评论`}：${clip(payload.text, 60)}${pick.sticker ? `（带表情包「${pick.sticker.name}」）` : ''}`;
  return afterSent(await request({ kind, payload, preview, target, audience }, opts(cfg, client, exec)), inboxId, note + pick.note);
}

export async function dmTool(args, exec, { cfg = loadConfig() } = {}) {
  if (!cfg.ownerMid) return { status: 'refused', text: '没发：主人的 B站 UID 还没设置（设置页 → 互动），私信只能发给主人' };
  const client = await writeClient(cfg, exec?.signal);
  let text; let note = '';
  try { ({ text, note } = prepareText('dm', args.text, cfg, { ownerName: await ownerName(client, cfg).catch(() => ''), client })); } catch (e) { if (e instanceof ActError) return { status: 'refused', text: `没发：${e.message}` }; throw e; }
  return afterSent(await request({ kind: 'dm', payload: { to: cfg.ownerMid, text }, preview: `私信主人：${clip(text, 60)}`, target: { to: String(cfg.ownerMid) }, audience: 'own' }, opts(cfg, client, exec)), '', note);
}

export async function postTool(args, exec, { cfg = loadConfig() } = {}) {
  const client = await writeClient(cfg, exec?.signal);
  let text; let note = '';
  try { ({ text, note } = prepareText('post', args.text, cfg, { ownerName: await ownerName(client, cfg).catch(() => ''), client })); } catch (e) { if (e instanceof ActError) return { status: 'refused', text: `没发：${e.message}` }; throw e; }
  if (text.includes('@')) return { status: 'refused', text: '没发：动态里不 @ 人' };
  return afterSent(await request({ kind: 'post', payload: { text }, preview: `动态：${clip(text, 60)}`, target: {} }, opts(cfg, client, exec)), '', note);
}

/**
 * up 可以是 UID、昵称、空间链接，或者视频链接 / BV 号（取 UP 主）。返回 {mid, name}。
 */
export async function resolveFollowTarget(client, up) {
  const s = String(up ?? '').trim();
  if (!s) throw new InputError('要给 up：UID、昵称、空间链接或视频链接');
  const space = /space\.bilibili\.com\/(\d{1,19})/.exec(s);
  if (space) return resolveUp(client, space[1]);
  let video = null;
  try { video = parseInput(s); } catch { video = null; }
  if (video && (video.kind === 'short' || video.kind === 'video') && !/^\d{1,19}$/.test(s)) {
    const { v } = await resolveVideo(s, client);
    return { mid: Number(v.owner?.mid), name: v.owner?.name ?? '' };
  }
  return resolveUp(client, s);
}

export async function followTool(args, exec, { cfg = loadConfig() } = {}) {
  const kind = args.action === 'unfollow' ? 'unfollow' : 'follow';
  const why = String(args.why ?? '').replace(/\s+/g, ' ').trim();
  if (!why) throw new InputError('要写 why：为什么关注 / 取关（一句话，会记下来给主人看）');
  if (why.length > 60) throw new InputError('why 最多 60 个字');
  const client = await writeClient(cfg, exec?.signal);
  const u = await resolveFollowTarget(client, args.up);
  if (!(u?.mid > 0)) throw new InputError('没找到这个 UP 主');
  if (u.mid === Number(client.cookies.DedeUserID)) return { status: 'refused', text: '没关注：不能关注自己' };
  const attr = (await client.relation(u.mid).catch(() => ({ attribute: -1 }))).attribute;
  if (kind === 'follow' && (attr === 2 || attr === 6)) return { status: 'refused', text: `已经关注「${u.name}」了` };
  if (kind === 'unfollow' && attr === 0) return { status: 'refused', text: `本来就没关注「${u.name}」` };
  const seen = watchedUp(u.mid);
  let own = false;
  if (kind === 'unfollow') {
    own = ownFollows(readAudit(2000)).some((f) => f.mid === u.mid);
    if (!own) {
      // 审计只留最近的记录：再看她的分组里有没有这个人
      try {
        const tag = (await client.relationTags()).find((t) => t.name === (cfg.followTag || DEFAULTS.followTag));
        if (tag) own = (await client.relationTagMembers(tag.tagid)).some((m) => m.mid === u.mid);
      } catch { /* 查不到就按不是她关注的处理 */ }
    }
  }
  const preview = `${kind === 'follow' ? '关注' : '取关'} UP 主「${u.name}」：${clip(why, 40)}${seen ? `（看过他的《${clip(seen.title, 20)}》）` : ''}`;
  return request({ kind, payload: { mid: u.mid }, preview, target: { mid: String(u.mid), name: u.name, why }, watched: Boolean(seen), own, audience: isFriend(cfg, u.mid) ? 'own' : 'out' }, opts(cfg, client, exec));
}

export async function confirmTool(args, exec, { cfg = loadConfig(), gateOpts } = {}) {
  const id = Math.round(Number(String(args.draft ?? '').replace(/^#/, '')));
  if (!(id > 0)) throw new InputError('draft 是草稿编号（#后面的数字）');
  const d = loadDrafts().list.find((x) => x.id === id);
  if ((d?.kind === 'dm' || d?.payload?.inbox || d?.target?.engine === 'inbox') && !await allowInbox(exec, cfg, gateOpts, '处理关联草稿')) return inboxDenied();
  const decision = args.decision === 'drop' ? 'drop' : 'send';
  const client = decision === 'send' ? await writeClient(cfg, exec?.signal) : null;
  return handleDraft(id, decision, opts(cfg, client, exec, { gateOpts }));
}

// 设置页和聊天确认后统一更新关联的收件箱条目。
export async function handleDraft(id, decision, options) {
  const r = await confirm(id, decision, options);
  if (r.status === 'sent') {
    const d = loadDrafts().list.find((x) => x.id === id);
    if (d?.payload?.inbox) await afterSent(r, d.payload.inbox);
  }
  return r;
}

export async function inboxTool(args, exec, { cfg = loadConfig(), gateOpts } = {}) {
  const action = ['done', 'ignore'].includes(args.action) ? args.action : 'list';
  const label = { done: '标记处理完', ignore: '忽略消息', list: '查看' }[action];
  if (!await allowInbox(exec, cfg, gateOpts, label)) return inboxDenied();
  if (action === 'list') return { status: 'ok', text: formatInbox(loadInbox()) };
  const n = await markStored(args.ids, action === 'done' ? 'done' : 'ignored');
  return { status: 'ok', text: `标记了 ${n} 条为${action === 'done' ? '处理完' : '忽略'}。` };
}

// ── 收件箱轮询 ────────────────────────────────────────────────────────────
let polling = false;
const STATUS_AFTER = { replied: 'done', draft: 'notified', notified: 'notified', skipped: 'ignored', failed: 'notified', manual: 'notified' };

/** 收件箱条目 → 评论引擎的条目 */
export function engineItem(x) {
  return { key: x.id, retry: x.retry, sending: x.sending, source: 'inbox', inbox: x.id, oid: x.target.oid, type: x.target.type, root: x.target.root, parent: x.target.parent, rpid: x.target.parent, at: x.at, user: x.user, text: x.text, mine: x.mine, bvid: x.where?.bvid ?? '', title: x.where?.title ?? '', url: x.where?.uri ?? '' };
}

/** 把还没处理的回复 / @ 交给评论引擎，结果写回收件箱条目。返回处理了几条。 */
async function handleWithEngine(st, cfg, { getAsk, now, selfMid, log, task, deps = {} }) {
  const items = st.items.filter((x) => x.status === 'new' && byEngine(x, cfg) && !(x.retry?.after > now)).slice(0, 12);
  if (!items.length && !loadEngine().pendingReport.length) return 0;
  return engineLock(async () => {
    const { signal } = task;
    signal.throwIfAborted();
    const est = loadEngine();
    const batch = items.map(engineItem);
    let res = { results: [] };
    if (batch.length) {
      task.phase = `判断 ${batch.length} 条消息`;
      const client = await (deps.writeClient ?? writeClient)(cfg, task.signal);
      const name = await ownerName(client, cfg).catch(() => '');
      res = await processBatch(batch, {
        cfg, signal, ask: getAsk?.('inbox') ?? null, client, selfMid, ownerName: name, st: est, now, deps,
        beforeSend(x) { task.phase = '提交回复'; items.find((i) => i.id === x.key).sending = true; saveInbox(st); },
      });
      if (res.error) st.lastError = [st.lastError, res.error].filter(Boolean).join(' / ');
    }
    for (const r of res.results) {
      const x = st.items.find((i) => i.id === r.key);
      if (!x) continue;
      delete x.sending;
      x.retry = batch.find((b) => b.key === r.key)?.retry;
      x.engine = { action: r.action, why: r.why ?? '', reply: r.reply ?? '', draft: r.draft ?? null, at: now };
      if (STATUS_AFTER[r.action]) x.status = STATUS_AFTER[r.action];
    }
    const lines = reportLines(res.results, cfg.inboxReport);
    saveInbox(st);
    task.phase = '转达处理结果';
    await sendReport(lines, { cfg, st: est, now, signal, notifyImpl: deps.notify, persist: saveEngine });
    saveEngine(est);
    const n = res.results.filter((r) => r.action !== 'held').length;
    if (n) log(`收件箱：评论引擎处理了 ${n} 条`);
    return n;
  });
}

/**
 * 看一次。先看未读数（很轻），数字变了、或者到了兜底时间才拉完整列表。
 * 安静时段按 inboxQuietMode：skip 不查 / hold 照查但先攒着 / normal 照常。
 * force=true（设置页「现在查一次」）时不看开关、间隔和安静时段，也不攒。
 * 返回 {checked, full, added, delivered, handled, baseline, error?}
 */
export async function pollInbox(options = {}) {
  if (polling) return { checked: false, reason: '正在查', error: '本轮还没结束' };
  polling = true;
  try { return await inboxLock(() => pollInboxLocked(options)); }
  finally { polling = false; }
}

async function pollInboxLocked({ force = false, cfg = loadConfig(), now = Date.now(), log = () => {}, getAsk = null, deps = {} } = {}) {
  const st = loadInbox();
  const quiet = inQuiet(cfg.inboxQuiet, new Date(now));
  if (!force) {
    if (!cfg.inboxOn) return { checked: false, reason: '没开' };
    if (quiet && cfg.inboxQuietMode === 'skip') return { checked: false, reason: '安静时段' };
    if (now - (st.lastPoll || 0) < cfg.inboxPollSeconds * 1000) return { checked: false, reason: '还没到时间' };
  }
  if (pausedTasks().has('inbox')) return { checked: false, error: '收件箱已暂停，请先在任务中心恢复' };
  const cred = loadCredential();
  if (!cred) { st.lastPoll = now; st.lastCheck = now; st.lastError = 'B站没登录'; saveInbox(st); return { checked: false, error: st.lastError }; }
  const task = beginTask('inbox', '检查未读数');
  const { signal } = task;
  try {
    const client = deps.client ?? makeClient({ ...cfg, useLogin: true }).client;
    st.lastPoll = now;
    const key = (u) => (u ? `${u.reply}/${u.at}/${cfg.inboxDm ? u.dm : '-'}` : null);
    let full = force || !st.baseline || !!st.lastError || Object.keys(st.baseline.scans ?? {}).length > 0 || now - st.lastCheck >= cfg.inboxIntervalSeconds * 1000;
    if (!full) {
      const k = key(await client.unread().catch(() => null));
      if (!k || k !== st.unread) full = true;
    }
    let r = { added: [], baseline: false };
    if (full) {
      signal.throwIfAborted();
      task.phase = '读取收件箱';
      r = await checkInbox(client, { cfg, signal, selfMid: Number(cred.cookies.DedeUserID) || 0, state: st, now });
      if (!r.error && !r.more) st.unread = key(await client.unread().catch(() => null));
      saveInbox(st);
      rememberOwnerSeen(ownerVideos(r.added, cfg), 'inbox');
    }
    signal.throwIfAborted();
    const hold = quiet && cfg.inboxQuietMode === 'hold' && !force;
    let delivered = 0; let handled = 0;
    if (!hold) {
      task.phase = '转达新消息';
      delivered = await deliver(st, cfg, { now, signal, notifyImpl: deps.notify });
      if (delivered) saveInbox(st);
      signal.throwIfAborted();
      handled = await handleWithEngine(st, cfg, { getAsk, now, task, selfMid: Number(cred.cookies.DedeUserID) || 0, log, deps });
    }
    saveInbox(st);
    signal.throwIfAborted();
    if (r.added.length) log(`收件箱：新消息 ${r.added.length} 条，转达 ${delivered} 条${hold ? '（安静时段，先攒着）' : ''}`);
    return { checked: true, full, added: r.added.length, delivered, handled, hold, baseline: r.baseline, error: st.lastError || undefined };
  } catch (e) {
    if (signal.aborted) return { checked: false, cancelled: true, error: '已取消本轮任务' };
    st.lastError = clip(e?.message ?? e, 160);
    saveInbox(st);
    return { checked: false, error: st.lastError };
  } finally { task.finish(); }
}

// ── 模型调用（bili_surf 用）────────────────────────────────────────────────
/**
 * 拼一个 ask({system, user, maxTokens}) → Promise<string>。
 * 明确指定优先。自动任务读取 DSH 默认值，工具线程不再把上次请求头当成默认值。
 */
export function modelTarget(llm, exec, cfg, host = null) {
  if (!llm?.stream) return null;
  const fixed = String(cfg.surfModel ?? '').trim();
  if (fixed && fixed !== 'follow') {
    const match = /^([^\s/]+)\/(\S+)$/.exec(fixed);
    return match ? { provider: match[1], model: match[2] } : null;
  }
  try {
    const defaults = host?.get?.('agentDefaultModel');
    // 老宿主没有默认模型服务时，才用当前会话。默认模型服务明确返回空时不能重用旧选择。
    const sel = defaults?.currentSelection ? defaults.currentSelection()
      : exec?.agent?.model?.current?.() ?? exec?.agent?.session?.requestHeader?.()?.config ?? exec?.agent?.options;
    return sel?.provider && sel.model ? { provider: sel.provider, model: sel.model } : null;
  } catch { return null; }
}

// 只在本次宿主运行期间记住经过验证的参数能力，不把它带到同名的其他站点。
const temperatureOmissions = new WeakMap();

// 每个任务只向一个目标发送。下一轮或下一批会重新创建 ask。
function scopedModel(llm, cfg, scope, target, current) {
  const measured = meter(llm, cfg, scope);
  const key = JSON.stringify([target.provider, target.model]);
  const learned = temperatureOmissions.get(llm) ?? new Set();
  temperatureOmissions.set(llm, learned);
  const changed = () => Object.assign(new Error('模型已切换，本次任务停止，下一次按新选择运行'), { code: 'MODEL_CHANGED' });
  async function* stream(opts) {
    for (let pass = 0; ; pass++) {
      if (!current() || opts.provider !== target.provider || opts.model !== target.model) throw changed();
      const input = { ...opts };
      if (pass || learned.has(key)) delete input.temperature;
      let emitted = false;
      const retry = (e) => !emitted && !pass && input.temperature != null && !opts.signal?.aborted &&
        ['UNSUPPORTED_OPTION','INVALID_REQUEST'].includes(e?.code) && /temperature/i.test(e?.message ?? '');
      try {
        let again = false;
        for await (const ch of measured.stream(input)) {
          if (ch.type === 'finish' && !current()) throw changed();
          if (ch.type === 'finish' && ch.reason?.kind === 'error' && retry(ch.reason.failure)) { again = true; break; }
          if (ch.type !== 'usage') emitted = true;
          // 成功请求工具也表示去掉温度的请求被接受。不要在每轮工具调用时再触发一次 400。
          if (pass && ch.type === 'finish' && ['stop', 'tool-calls'].includes(ch.reason?.kind) && !opts.signal?.aborted)
            learned.add(key);
          yield ch;
        }
        if (!again) return;
      } catch (e) { if (!retry(e)) throw e; }
    }
  }
  return { stream, stats: measured.stats };
}

/**
 * 这个模型最省的思考档位（挑选、总结、顺着逛都不需要深度思考）。模型没有思考档位时返回 undefined（不传）。
 * 适配器默认是 high，不传会白花思考 token。
 */
export async function lowestEffort(llm, target) {
  try {
    const info = await llm.resolveModelInfo?.(target.provider, target.model);
    const ids = (info?.reasoning?.efforts ?? []).map((e) => e.id);
    return ['off', 'none', 'minimal', 'low'].find((x) => ids.includes(x));
  } catch { return undefined; }
}

export function makeAsk(llm, exec, cfg, host = null, scope = 'surf') {
  const comments = scope === 'guard' || scope === 'inbox';
  const resolve = () => {
    const live = currentConfig(cfg);
    return modelTarget(llm, exec, comments && live.engineModel ? { ...live, surfModel: live.engineModel } : live, host);
  };
  const target = resolve();
  if (!target) return null;
  const current = () => {
    const next = resolve();
    return next?.provider === target.provider && next.model === target.model;
  };
  const measured = scopedModel(llm, cfg, scope, target, current);
  // 仅用于模型路由，后台会话号不参与门卫判断或写操作授权。
  const id = sessionIdOf(exec) || exec?.agent?.session?.header?.id || exec?.session?.header?.id;
  const sessionId = typeof id === 'string' && id.trim() && !/[\r\n]/.test(id) ? id : 'bili-eyes-' + randomUUID();
  let effort;   // 第一次调用时查
  const ask = async ({ system, user, maxTokens = 800, timeoutMs = 90_000 }) => {
    if (effort === undefined) effort = (await lowestEffort(llm, target)) ?? null;
    let out = '';
    const signal = AbortSignal.timeout(timeoutMs);
    for await (const chunk of measured.stream({ sessionId, provider: target.provider, model: target.model, system: wellFormed(system), messages: [{ role: 'user', content: [{ type: 'text', text: wellFormed(user) }] }], maxTokens, temperature: 0.3, signal, ...(effort ? { reasoningEffort: effort } : {}) })) {
      if (chunk?.type === 'text-delta') out += chunk.text;
      if (chunk?.type === 'finish' && (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted')) {
        throw new Error(chunk.reason.failure?.message || chunk.reason.failure?.code || chunk.reason.kind);
      }
    }
    return out;
  };
  // bili_surf 的「顺着逛」要自己多轮调模型：把模型服务和目标挂在 ask 上带过去
  ask.current = current;
  ask.sessionId = sessionId;
  ask.llm = measured;
  ask.usage = measured.stats;
  ask.target = target;
  ask.effort = async () => { if (effort === undefined) effort = (await lowestEffort(llm, target)) ?? null; return effort ?? undefined; };
  return ask;
}
