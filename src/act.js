// 写操作：点赞/收藏、评论/回复、私信主人、发动态、关注/取关。要不要发、发给谁、发几条都在这里决定。
//
// 每次写都按这个顺序：权限表里那一格（这类操作 × 对谁，见 config.js 的 PERM_ROWS）→ 全部停下 / 风控暂停 → 内容检查 → 额度 → 可信判断。
//   直接做 + 可信会话 → 直接发；主人刚开口要过 → 直接发；可信会话用内置门卫 → 弹 DSH 原生审批卡片，主人点允许就发；
//   「先问主人」的其余起草（drafts.json，编号 #n），等主人同意后由 bili_confirm 或设置页发出；「主人开口才做」的其余不做、也不起草。
// 所有写操作（含起草、拒绝、失败）记进 actions.jsonl。硬上限写在代码里，模型改不了。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, saveConfig, currentConfig, DEFAULTS, permFor, permKey, permLabel } from './config.js';
import { clip } from './look.js';
import { sessionContext, ownerMessages, gateKind } from './gate.js';
import { uploadedSticker, pauseStickers } from './sticker.js';

export const DRAFTS_FILE = path.join(DATA_DIR, 'drafts.json');
export const ACTIONS_FILE = path.join(DATA_DIR, 'actions.jsonl');

export class ActError extends Error {}

export const KIND_TEXT = { like: '点赞', fav: '收藏', unfav: '取消收藏', comment: '评论', reply: '回复', dm: '私信', post: '动态', follow: '关注', unfollow: '取关' };
const QUOTA_KEY = { like: 'likePerDay', fav: 'favPerDay', unfav: 'favPerDay', comment: 'commentPerDay', reply: 'replyPerDay', dm: 'dmPerDay', post: 'postPerDay', follow: 'followPerDay', unfollow: 'followPerDay' };
// 关注：两次之间至少 10 分钟，每天最多 10 个（设置里只能调低）；取关最高只到「先问主人」
const FOLLOW = new Set(['follow', 'unfollow']);
const FOLLOW_GAP_S = 600;
const FOLLOW_HARD_CAP = 10;
const DEFAULT_FOLLOW_TAG = DEFAULTS.followTag;
const FOLLOW_STOP = new Set([22002, 22003, 22013, 40061]);   // 只是这一个人关注不了，不暂停
// 「没发：…」对关注、点赞读着别扭：按操作说「没关注」「没点赞」
export const NOT_DONE = { like: '没点赞', fav: '没收藏', unfav: '没取消收藏', comment: '没发评论', reply: '没回复', dm: '没发私信', post: '没发动态', follow: '没关注', unfollow: '没取关' };
const MAX_LEN = { comment: 300, reply: 300, dm: 500, post: 500 };
const LIGHT = new Set(['like', 'fav', 'unfav']);  // 轻操作：间隔只要 5 秒
const HIDDEN_PAUSE_MS = 2 * 3600_000;           // 评论被设成「仅自己可见」后，写操作暂停 2 小时（接着发只会更糟）
const SENT = new Set(['ok', 'hidden']);          // 算「发出去了」的状态（计额度、判重复）
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RISK_CODES = new Set([-352, -412, -509, 12015]);   // 风控类：自动暂停写操作 30 分钟
const ERROR_HINT = {
  '-101': '登录失效了，要重新扫码登录',
  '-111': '登录信息里的 csrf 不对，重新扫码登录',
  '-352': '被 B站风控拦了',
  '-412': '请求太频繁被拦了',
  '-509': '请求太频繁',
  12002: '这个视频的评论区关了',
  12015: 'B站要求验证码（风控）',
  12051: '重复评论',
  22001: '不能关注自己',
  22002: '对方的隐私设置不让关注',
  22003: '对方在黑名单里',
  22009: '关注数到上限了',
  22013: '对方账号已注销',
  40061: '用户不存在',
};

// ── 存储 ──────────────────────────────────────────────────────────────────
export function loadDrafts(file = DRAFTS_FILE) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { next: Number(s.next) || 1, list: Array.isArray(s.list) ? s.list : [], pausedUntil: Number(s.pausedUntil) || 0, pauseReason: String(s.pauseReason ?? ''), followPausedUntil: Number(s.followPausedUntil) || 0, followPauseReason: String(s.followPauseReason ?? '') };
  } catch { return { next: 1, list: [], pausedUntil: 0, pauseReason: '', followPausedUntil: 0, followPauseReason: '' }; }
}
export function saveDrafts(d, file = DRAFTS_FILE) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const open = (x) => x.status === 'pending' || x.status === 'sending';
  const keep = d.list.filter(open).concat(d.list.filter((x) => !open(x)).slice(-100));
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...d, list: keep }, null, 1));
  fs.renameSync(tmp, file);
}

let auditLines = -1;
export function audit(entry, file = ACTIONS_FILE) {
  const e = { id: crypto.randomBytes(4).toString('hex'), at: Date.now(), ...entry };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify(e)}\n`);
    auditLines = auditLines < 0 ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).length : auditLines + 1;
    if (auditLines > 2000) {
      const keep = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-1500);
      fs.writeFileSync(file, `${keep.join('\n')}\n`);
      auditLines = keep.length;
    }
  } catch { /* 审计写不进去不影响操作本身 */ }
  return e;
}
export function readAudit(limit = 500, file = ACTIONS_FILE) {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-limit).reverse()
      .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}

const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

/** 今天每类成功了几次。 */
export function todayCounts(entries, now = Date.now()) {
  const today = dayOf(now); const out = {};
  for (const e of entries) if (SENT.has(e.status) && dayOf(e.at) === today) out[e.kind] = (out[e.kind] ?? 0) + 1;
  return out;
}

// ── 内容检查 ──────────────────────────────────────────────────────────────
const URL_RE = /(https?:\/\/|www\.|b23\.tv|bili2233|\.(com|cn|net|top|xyz|cc)\b)/i;
const BILI_VIDEO_URL = /https:\/\/www\.bilibili\.com\/video\/BV[0-9A-Za-z]{10}\/?/g;

/**
 * 检查正文；返回清理后的正文。ownerName：@ 只允许 @ 这个名字。
 * mention=true 时在开头加「@主人 」（回复楼中楼时 B站 会自己加「回复 @某某」，所以楼中楼里不让手打别的 @）。
 */
export function checkText(kind, text, { ownerName = '', mention = false } = {}) {
  let t = String(text ?? '').replace(/\r/g, '').trim();
  if (!t) throw new ActError('正文是空的');
  if (t.length > MAX_LEN[kind]) throw new ActError(`${KIND_TEXT[kind]}最多 ${MAX_LEN[kind]} 个字（现在 ${t.length} 个）`);
  // 私信只发给主人：允许带 B站视频链接（推荐视频要用），别的链接照样不行
  const body = kind === 'dm' ? t.replace(BILI_VIDEO_URL, '') : t;
  if (URL_RE.test(body)) throw new ActError(kind === 'dm' ? '私信里只能带 B站视频链接' : '正文里不能带链接或网址');
  if (/\d{5,}/.test(body)) throw new ActError('正文里不能有 5 位以上的连续数字（防止带出 QQ 号、手机号、UID）');
  const ats = [...t.matchAll(/@([^\s@，。！？,.!?：:]+)/g)].map((m) => m[1]);
  const others = ats.filter((n) => !ownerName || n !== ownerName);
  if (others.length) throw new ActError(`@ 只能 @ 主人${ownerName ? `（${ownerName}）` : '（主人 UID 还没设置）'}，不能 @ ${others.join('、')}`);
  if (mention) {
    if (!ownerName) throw new ActError('主人的 B站 UID 还没设置，不能 @ 主人');
    if (!ats.includes(ownerName)) t = `@${ownerName} ${t}`;
    if (t.length > MAX_LEN[kind]) throw new ActError(`加上 @ 后超过 ${MAX_LEN[kind]} 个字`);
  }
  return t;
}

// ── 主人的话：同意 / 不同意 ────────────────────────────────────────────────
// 主人怎么说都行，不要求固定的词：「发」「可以」「嗯」「关注吧」「是滴 关注吧」「点吧」都算同意。
// 判断方法：短句（30 字内），去掉语气词、标点、表情、草稿编号后，剩下的只由「同意的词 + 这类操作的动词 + 无关紧要的虚词」组成。
// 「好看」「你看着办吧」这类剩下别的字的，不算表态。先看拒绝，再看同意。
const NO_RE = /(不发|别发|不要|不用|算了|取消|不行|不可以|别了|不准|驳回|不同意|先别|等等|等一下|再说|再想想|不关注|别关注|不点|别点|不评论|别评论|不回|别回|别取关|不取关|no\b|nope)/i;
const YES_WORDS = ['发出去', '发吧', '发', '可以', '行', '好的', '好', '嗯', '是的', '是', '对的', '对', '没问题', '同意', '批准', '准了', '去吧', '去', '冲', 'okay', 'okk', 'ok', 'yes', 'go', '就这样', '就这么办', '确认', '按', '搞', '弄', '整'];
const FILLER = ['一下', '下', '给我', '帮我', '就', '快', '赶紧', '那就', '那', '这个', '它', '他', '她', '吧', '呗'];
export const ACTION_WORDS = {
  like: ['点赞', '点', '赞'], fav: ['点赞', '收藏', '点', '赞', '收', '藏', '存'], unfav: ['取消收藏', '取消', '移出', '删掉', '删', '不收藏'],
  comment: ['评论', '回复', '回', '留言', '评'], reply: ['回复', '回', '评论'],
  dm: ['私信', '发私信'], post: ['发动态', '动态'],
  follow: ['关注', '关', '粉'], unfollow: ['取关', '取消关注', '不关注', '别关注'],
};
// 撤销类操作（取关、取消收藏）的话本身就带「取消」「不关注」，判断拒绝前先去掉
const undoText = (t, kind) => (kind === 'unfollow' ? t.replace(/取消关注|不关注了?/g, '') : kind === 'unfav' ? t.replace(/取消收藏|不收藏了?|移出收藏/g, '') : t);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const yesRe = (kind) => new RegExp(`^(?:${[...(ACTION_WORDS[kind] ?? []), ...YES_WORDS, ...FILLER].sort((a, b) => b.length - a.length).map(esc).join('|')})+$`, 'i');

/** 一句话是不是在同意（kind：草稿是哪类操作，用来认「关注吧」「点吧」这种直接说动作的）。 */
export function isYes(text, kind) {
  const core = String(text ?? '').toLowerCase()
    .replace(/#?\s*\d{1,4}\s*号?/g, '')                       // 草稿编号
    .replace(/[^\p{Script=Han}a-z]/gu, '')                     // 标点、空格、表情、颜文字
    .replace(/[吧呗啊呀哈嘛啦哦噢喔呢滴哒的了嘞咯捏]/g, (c) => (c === '吧' || c === '呗' ? c : ''));  // 语气词（吧、呗 留给 FILLER）
  return Boolean(core) && yesRe(kind).test(core);
}

/**
 * 主人在草稿之后说的话里，有没有对这条草稿表态。消息按时间从新到旧看，第一条表态的算数。
 * 带编号（「发 #3」「3 不发」）的只对那条草稿有效；不带编号的对最新的草稿有效（由调用方保证）。
 * 返回 'yes' | 'no' | null。
 */
export function judge(messages, draftId, kind = '') {
  const sorted = [...messages].sort((a, b) => b.at - a.at);
  for (const m of sorted) {
    const t = String(m.text ?? '').trim();
    if (!t || t.length > 30) continue;
    const num = /#\s*(\d{1,4})\b|(?:^|\s)(\d{1,4})\s*号?(?=\s|$)/.exec(t);
    const n = num ? Number(num[1] ?? num[2]) : null;
    if (n != null && n !== Number(draftId)) continue;
    // 取关时「不关注了」、取消收藏时「取消收藏吧」是同意，不是拒绝
    if (NO_RE.test(undoText(t, kind))) return 'no';
    if (/[?？]/.test(t)) continue;   // 「嗯？」「发？」是在问，不是同意
    if (isYes(t, kind)) return 'yes';
  }
  return null;
}

// 主人自己开口要她做的：点名了这类操作的词（只用两个字以上的、或不会误会的）
const OWNER_ASK_MS = 5 * 60_000;
const ASK_WORDS = {
  like: ['点赞', '点个赞', '点一下赞'], fav: ['收藏'], unfav: ['取消收藏', '移出收藏'], comment: ['评论', '留言'], reply: ['回复', '回一下', '回他', '回她', '回个'],
  dm: ['私信'], post: ['动态'], follow: ['关注'], unfollow: ['取关', '取消关注'],
};
/** 主人最近的话里，有没有一句是在要她做这类操作。有就返回那句话。 */
export function ownerAsked(messages, kind) {
  const words = ASK_WORDS[kind] ?? [];
  for (const m of [...messages].sort((a, b) => b.at - a.at)) {
    const t = String(m.text ?? '').trim();
    if (!t || t.length > 40 || /[?？]/.test(t)) continue;
    if (NO_RE.test(undoText(t, kind)) || /(别|不要|不用|不准|不许|没让|不是让|禁止)/.test(t)) return null;
    if (words.some((w) => t.includes(w))) return t;
  }
  return null;
}

/** 给模型看的：这类操作，主人怎么回算同意（举例，不是规定）。 */
export function yesExamples(kind) {
  const verb = { like: '点吧', fav: '收藏吧', unfav: '取消吧', comment: '发吧', reply: '回吧', dm: '发吧', post: '发吧', follow: '关注吧', unfollow: '取关吧' }[kind] ?? '发吧';
  return `「可以」「嗯」「${verb}」`;
}

// ── 执行 ──────────────────────────────────────────────────────────────────
function explain(e) {
  const code = e?.code;
  const hint = ERROR_HINT[String(code)];
  return `${hint ? `${hint}：` : ''}${e?.message ?? e}${code != null && typeof code === 'number' ? `（代码 ${code}）` : ''}`;
}

let verifyDelayMs = 2000;
/** 测试用：发评论后隔多久查可见性。 */
export function setVerifyDelay(ms) { verifyDelayMs = ms; }

/**
 * 发完之后用自己的视角查这条评论的状态，查几次（刚发出去可能还在审核）。
 * 0 = 别人看得到；17 = 仅自己可见；null = 查不到。
 */
async function verifyCommentState(client, { oid, type, rpid, root }) {
  if (!rpid || !client.commentState) return null;
  let state = null;
  for (let i = 0; i < 3; i += 1) {
    if (i > 0) await sleep(verifyDelayMs * i);   // 2s → 再等 2s → 再等 4s
    try { state = await client.commentState({ oid, type, rpid, root }); } catch { state = null; }
    if (state != null && Number(state) === 0) return 0;
  }
  return state == null ? null : Number(state);
}

/**
 * 关注 / 取关，发完核实（评论被悄悄藏起来过，关注也照样查）：隔 1.5、3、6 秒各查一次关系。
 * 关注成功后放进设置里的关注分组（followTag，没有就建）；分组失败不影响关注本身。
 */
async function performFollow(client, d, tagName) {
  const mid = Number(d.payload.mid);
  const follow = d.kind === 'follow';
  try { await client.modifyRelation(mid, follow ? 1 : 2); }
  catch (e) { if (!(follow && e?.code === 22014)) throw e; }   // 22014 = 已经关注过
  let attr = null;
  for (const wait of [verifyDelayMs * 0.75, verifyDelayMs * 1.5, verifyDelayMs * 3]) {
    await sleep(wait);
    try { attr = (await client.relation(mid)).attribute; } catch { attr = null; }
    if (follow ? attr === 2 || attr === 6 : attr === 0) break;
  }
  const confirmed = follow ? attr === 2 || attr === 6 : attr === 0;
  let tagNote = '';
  if (follow && confirmed) {
    try {
      const tag = (await client.relationTags()).find((t) => t.name === tagName);
      const tagid = tag ? Number(tag.tagid) : await client.createRelationTag(tagName);
      await client.addToRelationTag(mid, tagid);
    } catch (e) { tagNote = `（没放进「${tagName}」分组：${e?.message ?? e}）`; }
  }
  return { unconfirmed: !confirmed, state: attr, info: confirmed ? `${KIND_TEXT[d.kind]}好了（B站上已核实）${tagNote}` : `${KIND_TEXT[d.kind]}请求 B站 接受了，但查不到关系变化` };
}

/** 设置里的收藏夹（没有就建）；favFolder 留空 = 默认收藏夹。返回 {id, title}。 */
export async function favFolderFor(client, cfg) {
  const name = String(cfg?.favFolder ?? '').trim();
  if (!name) return { id: await client.defaultFavFolder(), title: '默认收藏夹' };
  const hit = (await client.favFolders()).find((f) => f.title === name);
  return hit ?? { id: await client.createFavFolder(name), title: name };
}

/**
 * 收藏（可同时点赞）/ 取消收藏，发完核实：隔 1.5、3、6 秒各查一次这个视频和我的关系。
 * 取消收藏只从当初放进去的那个收藏夹移出；它要是还在别的收藏夹里，B站仍显示已收藏，这时看那个收藏夹里还有没有它。
 */
async function performFav(client, d, cfg, auditFile) {
  const p = d.payload; const aid = Number(p.aid);
  const fav = d.kind === 'fav';
  if (fav && p.like) {
    try {
      await client.likeVideo(aid);
      // 后续收藏失败也不能遗漏已经成功的点赞。
      audit({ kind: 'like', status: 'ok', how: 'fav', target: d.target }, auditFile);
    } catch (e) { if (e?.code !== 65006) throw e; }
  }
  const folder = fav || !p.folderId ? await favFolderFor(client, cfg) : { id: Number(p.folderId), title: p.folder || '收藏夹' };
  if (fav) await client.favVideo(aid, folder.id); else await client.unfavVideo(aid, folder.id);
  let rel = null; let ok = false;
  for (const wait of [verifyDelayMs * 0.75, verifyDelayMs * 1.5, verifyDelayMs * 3]) {
    await sleep(wait);
    try { rel = await client.archiveRelation(aid); } catch { rel = null; }
    ok = fav ? Boolean(rel?.favorite && (!p.like || rel.like)) : rel?.favorite === false;
    if (ok) break;
  }
  let note = '';
  if (!fav && !ok && rel?.favorite) {
    const still = await client.favFolderVideos(folder.id, 20).then((l) => l.some((x) => x.aid === aid), () => null);
    if (still === false) { ok = true; note = '（它还在别的收藏夹里）'; }
  }
  const what = fav ? `${p.like ? '点赞并' : ''}收藏` : '取消收藏';
  return {
    unconfirmed: !ok, state: rel ? `favorite=${rel.favorite}${p.like ? `, like=${rel.like}` : ''}` : null, folderId: folder.id, folderTitle: folder.title,
    info: ok ? `${what}好了（${fav ? '放进' : '从'}「${folder.title}」${fav ? '' : '移出'}，B站上已核实）${note}` : `${what}请求 B站 接受了，但查不到变化`,
  };
}

/** 真正发请求。返回 {rpid?, info, state?, hidden?}。 */
async function perform(client, d, cfg, auditFile) {
  const p = d.payload;
  if (d.kind === 'like') {
    try { await client.likeVideo(p.aid); }
    catch (e) { if (e?.code !== 65006) throw e; }   // 65006 = 已经赞过
    return { info: '点赞好了' };
  }
  if (d.kind === 'fav' || d.kind === 'unfav') return performFav(client, d, cfg, auditFile);
  if (d.kind === 'comment' || d.kind === 'reply') {
    // 表情包：真正发的时候才传图（传过的用记下的地址）；传不上就只发文字
    let pictures = null; let stickerNote = '';
    if (p.sticker && d.kind === 'reply') stickerNote = '（楼中楼 B站 不让带图，表情包没带上，只发了文字）';
    else if (p.sticker) {
      try { pictures = [await uploadedSticker(client, p.sticker)]; }
      catch (e) { stickerNote = `（表情包「${p.sticker.name}」没传上去：${e?.message ?? e}，只发了文字）`; }
    }
    const r = await client.addComment({ oid: p.oid, type: p.type, message: p.text, root: p.root, parent: p.parent, atNameToMid: p.atNameToMid, pictures });
    const rpid = String(r?.rpid_str ?? r?.rpid ?? '');
    // B站接受了不等于别人看得到：发评论接口返回的 reply.state 是 0（乐观值），实际可能被设成
    // 「仅自己可见」（state 17，风控或审核中），接口照样返回成功。只能发完用自己的视角再查一遍。
    const state = await verifyCommentState(client, { oid: p.oid, type: p.type, rpid, root: d.kind === 'reply' ? p.root : 0 });
    const withPic = pictures ? `（带表情包「${p.sticker.name}」）` : '';
    return { rpid, state, hidden: state != null && state !== 0, withPic: Boolean(pictures), info: (state === 0 ? `${KIND_TEXT[d.kind]}发出去了${withPic}（已确认别人看得到）` : `${KIND_TEXT[d.kind]}发出去了${withPic}`) + stickerNote };
  }
  if (d.kind === 'dm') { await client.sendDm({ receiverMid: p.to, text: p.text }); return { info: '私信发出去了' }; }
  if (FOLLOW.has(d.kind)) return performFollow(client, d, cfg?.followTag || DEFAULT_FOLLOW_TAG);
  if (d.kind === 'post') { const r = await client.postDynamic(p.text); return { rpid: String(r?.dyn_id_str ?? ''), info: '动态发出去了' }; }
  throw new ActError(`不认识的操作 ${d.kind}`);
}

// 不在等待 DSH 审批卡片时持锁。进入提交阶段后，后台、工具和设置页共用同一队列。
// 预览服务器和 DSH 可能在不同进程中共享数据目录，用独占文件阻止同时提交。
const queues = new Map();
async function serialized(file, fn) {
  const key = path.resolve(file);
  const previous = queues.get(key) ?? Promise.resolve();
  const job = previous.then(async () => {
    fs.mkdirSync(path.dirname(key), { recursive: true });
    const lock = key + '.lock';
    try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      return { status: 'refused', text: '其他进程正在写入，暂不执行。若进程已异常退出，请先核实 B站记录和 drafts.json.lock。' };
    }
    try { return await fn(); }
    finally { fs.unlinkSync(lock); }
  });
  const tail = job.catch(() => {});
  queues.set(key, tail);
  try { return await job; }
  finally { if (queues.get(key) === tail) queues.delete(key); }
}

function pauseReason(cfg, drafts, kind, now) {
  if (cfg.writePaused) return '主人在设置页按了「全部停下」';
  if (drafts.pausedUntil > now) return `${drafts.pauseReason || '刚才被 B站风控拦过'}，写操作暂停到 ${new Date(drafts.pausedUntil).toLocaleTimeString()}`;
  if (FOLLOW.has(kind) && drafts.followPausedUntil > now) return `${drafts.followPauseReason || '关注被 B站拦过'}，关注暂停到 ${new Date(drafts.followPausedUntil).toLocaleString()}`;
  return '';
}

// 草稿只保存可序列化数据。评论引擎的计数规则由来源重建，以最终发送时的配置为准。
function limitReason(req, cfg, entries, now) {
  const { kind, payload, target } = req;
  if (req.quota) {
    const count = req.quota.count(entries, now);
    if (count >= req.quota.max) return `今天的「${req.quota.label}」额度用完了（${count}/${req.quota.max}）`;
  }
  if (kind === 'fav' && payload?.like && (todayCounts(entries, now).like ?? 0) >= cfg.likePerDay) return '今天的「点赞」额度用完了，不能同时点赞并收藏';
  const engine = kind === 'reply' && target?.engine;
  const sent = entries.filter((e) => SENT.has(e.status) && e.kind === kind);
  const quota = engine && !cfg.engQuotaShared ? cfg.engPerDay
    : FOLLOW.has(kind) ? Math.min(FOLLOW_HARD_CAP, cfg.followPerDay) : cfg[QUOTA_KEY[kind]];
  const used = todayCounts(engine && !cfg.engQuotaShared ? sent.filter((e) => e.target?.engine) : sent, now)[kind] ?? 0;
  if (used >= quota) return `今天的「${engine && !cfg.engQuotaShared ? '评论引擎回复' : KIND_TEXT[kind]}」额度用完了（${used}/${quota}）`;
  if (kind === 'comment' && sent.some((e) => String(e.target?.oid) === String(payload.oid))) return '这个视频下面我已经评论过了（同一个视频只发一条顶层评论）';
  if (kind === 'reply') {
    const max = req.maxPerParent ?? (engine ? cfg.engRounds : 2);
    const field = engine ? 'root' : 'parent';
    if (sent.filter((e) => String(e.target?.[field]) === String(payload[field])).length >= max) return `这条评论我已经回过${max === 2 ? '两' : ' ' + max + ' '}次了`;
    if (engine && sent.filter((e) => e.target?.engine && String(e.target.oid) === String(payload.oid) && now - e.at < 3600_000).length >= cfg.engPerVideoHour) return '这个视频本小时的引擎回复额度用完了';
  }
  return '';
}

/**
 * 写操作的入口。
 * @param {object} req {kind, payload, preview, target, audience}：payload 是发请求要的参数，preview 是给人看的一句话，target 记进审计。
 *   audience 对谁：'own' 自己人 / 'home' 主人评论区里的别人 / 'out' 外面的人；判断不出时给几个，按最严的那格算。不给 = 外面的人。
 *   评论引擎（engine.js）还会带上自己的规矩，覆盖默认的：
 *   quota {max, count(entries, now), label} 单独的额度；maxPerParent 同一条评论最多回几次；gapSeconds 两次至少隔多久
 * @param {object} o {cfg, client, sessionId, via:'tool'|'ui', draftsFile, auditFile, now}
 * @returns {Promise<{status:'sent'|'draft'|'refused'|'failed', text:string, draft?:object}>}
 */
export async function request(req, options = {}) {
  const { client, sessionId = '', session = null, approve = null, via = 'tool', draftsFile = DRAFTS_FILE, auditFile = ACTIONS_FILE, gateOpts } = options;
  let cfg = currentConfig(options.cfg);
  let now = options.now ?? Date.now();
  const { kind } = req;
  const audience = [].concat(req.audience ?? 'out');
  const perm = permFor(cfg, kind, audience);
  let { mode } = perm;
  if (kind === 'unfollow' && mode === 'auto') mode = 'approve';   // 取关永远先问主人
  const refuse = (why) => { audit({ kind, status: 'refused', target: req.target, text: req.payload?.text, error: why }, auditFile); return { status: 'refused', text: `${NOT_DONE[kind]}：${why}` }; };
  // 主人定的规矩：直接说清楚，免得她起草、去问主人、或者换个说法再试
  if (mode === 'off') return refuse(`权限表里「${perm.label}」是关着的（设置页 → 互动 → 设置）。这是主人定的：不用起草，也不用问主人，别换个说法再试；主人问起就照实说这一格关着。`);
  const check = (drafts, entries) => {
    if (kind === 'unfollow' && !req.own) return '只能取关她自己关注的人（号上原来就有的关注不能动）';
    if (kind === 'unfav' && !req.own) return '只能取消她自己收藏的视频（账号里原来就有的收藏不能动）';
    return pauseReason(cfg, drafts, kind, now) || limitReason(req, cfg, entries, now);
  };
  const initial = check(loadDrafts(draftsFile), readAudit(2000, auditFile));
  if (initial) return refuse(initial);

  // 后台「自己逛」没有会话：开没开、开到哪一档是主人在设置里定的，按可信算
  const ctx = via === 'background' ? { trusted: true, label: '自己逛（后台）', gate: 'background' } : await sessionContext(cfg, session ? { sessionId, session } : sessionId, gateOpts);
  // 关注「直接发」只对她最近真看过的 UP 主：就算会话可信，这一轮也可能是逛的时候被评论带偏的
  const own = audience.length === 1 && audience[0] === 'own';
  const autoOk = mode === 'auto' && (kind !== 'follow' || req.watched || own || via === 'ui');
  let how = autoOk && (ctx.trusted || via === 'ui') ? (via === 'ui' ? 'ui' : 'auto') : '';
  let asked;
  if (!how && ctx.gate !== 'builtin' && via === 'tool') {
    const recent = await ownerMessages(cfg, session ? { sessionId, session } : sessionId, now - OWNER_ASK_MS, gateOpts);
    asked = recent && ownerAsked(recent, kind);
    if (asked) how = 'owner-asked';
  }
  if (!how && ctx.gate === 'builtin' && ctx.trusted && approve) {
    const outcome = await approve(`B站${KIND_TEXT[kind]}：${clip(req.preview, 120)}`);
    if (outcome === 'allowed-once') how = 'card';
    if (outcome === 'rejected') {
      audit({ kind, status: 'rejected', target: req.target, text: req.payload?.text, how: 'card' }, auditFile);
      return { status: 'refused', text: `主人在审批卡片上点了拒绝，${NOT_DONE[kind]}。别换个说法再试。` };
    }
    // 'cancelled' / 'unavailable'（没有窗口能弹卡片）：「先问主人」照常起草
  }
  return serialized(draftsFile, () => {
    if (options.signal?.aborted || options.routeCurrent?.() === false)
      return { status: 'refused', cancelled: true, text: '本轮已取消，或模型已切换' };
    cfg = currentConfig(cfg);
    now = options.now ?? Date.now();
    const latest = permFor(cfg, kind, audience);
    if (latest.mode !== perm.mode || latest.key !== perm.key) return refuse('审批期间权限变了，请重新发起');
    const drafts = loadDrafts(draftsFile);
    const entries = readAudit(2000, auditFile);
    const reason = check(drafts, entries);
    if (reason) return refuse(reason);
    for (const x of drafts.list) {
      if (x.status === 'pending' && now - x.createdAt > cfg.draftMinutes * 60_000) x.status = 'expired';
    }
    const pendingSame = drafts.list.find((x) => x.status === 'pending' && x.kind === kind && JSON.stringify(x.payload) === JSON.stringify(req.payload));
    if (pendingSame) return { status: 'draft', draft: pendingSame, text: `这条已经起草过了（#${pendingSame.id}），还在等主人同意。` };
    if (how) {
      const target = asked ? { ...req.target, asked: clip(asked, 40) } : req.target;
      return send({ ...req, target }, { cfg, client, now, auditFile, draftsFile, how });
    }
    if (mode === 'asked') return refuse(`「${perm.label}」是「主人开口才做」，这次不是主人开口要的，所以不做。不用起草，也不用问主人，别换个说法再试。`);
    return createDraft({ req, drafts, kind, audience, perm, mode, now, sessionId, ctx, draftsFile, auditFile, client });
  });
}

function createDraft({ req, drafts, kind, audience, perm, mode, now, sessionId, ctx, draftsFile, auditFile, client }) {
  // 起草
  const draft = { id: drafts.next, account: String(client?.cookies?.DedeUserID ?? ''), kind, payload: req.payload, preview: req.preview, target: req.target, audience, modeKey: perm.key, createdAt: now, sessionId: String(sessionId), where: ctx.label, status: 'pending', ...(req.gapSeconds ? { gapSeconds: req.gapSeconds } : {}) };
  drafts.next += 1;
  drafts.list.push(draft);
  saveDrafts(drafts, draftsFile);
  audit({ kind, status: 'draft', draft: draft.id, target: req.target, text: req.payload?.text, where: ctx.label }, auditFile);
  const how = ctx.gate !== 'builtin'
    ? `用你自己的话问主人一句（说清楚要${KIND_TEXT[kind]}什么）。主人回一句同意的话就行，比如${yesExamples(kind)}，不用说特定的词，也别要求主人说某个词；主人同意后调用 bili_confirm({draft: ${draft.id}})。主人说不要就调用 bili_confirm({draft: ${draft.id}, decision: "drop"})。`
    : '要主人在 DSH 设置页「B站伙伴 → 互动 → 待同意」里点同意才会发出，跟主人说一声就好。';
  const why = mode === 'auto' && kind === 'follow' && !req.watched ? '最近 14 天没看过这个 UP 主的视频，所以要先问主人。' : '';
  return { status: 'draft', draft, text: `还没${KIND_TEXT[kind]}，先起草了 #${draft.id}：${clip(req.preview, 80)}。${why}${how}` };
}

/** 所有发送都在写锁中；包括设置页直接取关和取消收藏。 */
async function send(d, { cfg, client, now = Date.now(), auditFile = ACTIONS_FILE, draftsFile = DRAFTS_FILE, how = 'auto', draftId = null, claim }) {
  cfg = currentConfig(cfg);
  const entries = readAudit(2000, auditFile);
  const paused = pauseReason(cfg, loadDrafts(draftsFile), d.kind, now);
  if (paused) return { status: 'refused', text: paused };
  const gap = LIGHT.has(d.kind) || (FOLLOW.has(d.kind) && how === 'ui') ? 5 : (d.gapSeconds ?? cfg.writeGapSeconds);
  const last = entries.find((e) => e.status === 'ok' && (LIGHT.has(d.kind) || !LIGHT.has(e.kind)));
  // 关注之间另有 10 分钟间隔；主人在设置页手动取关不受它限制
  const lastFollow = FOLLOW.has(d.kind) && how !== 'ui' ? entries.find((e) => FOLLOW.has(e.kind) && SENT.has(e.status)) : null;
  const waitFor = (e, g) => (e && now - e.at < g * 1000 ? Math.ceil((g * 1000 - (now - e.at)) / 1000) : 0);
  const wait = Math.max(waitFor(last, gap), waitFor(lastFollow, FOLLOW_GAP_S));
  if (wait > 0) {
    return { status: 'refused', wait, text: `${NOT_DONE[d.kind]}：离上一次${waitFor(lastFollow, FOLLOW_GAP_S) ? '关注' : '写操作'}太近，${wait} 秒后再试${draftId ? `（草稿 #${draftId} 还留着）` : ''}` };
  }
  claim?.();
  try {
    const r = await perform(client, d, cfg, auditFile);
    if (r.unconfirmed) {
      audit({ kind: d.kind, status: 'unconfirmed', how, draft: draftId, target: d.target, state: r.state }, auditFile);
      if (FOLLOW.has(d.kind)) pauseFollow(draftsFile, now + 24 * 3600_000, `上一次${KIND_TEXT[d.kind]}没核实到`);
      return { status: 'failed', text: `${r.info}（状态 ${r.state ?? '查不到'}）。照实告诉主人，别说「${KIND_TEXT[d.kind]}好了」${FOLLOW.has(d.kind) ? '；关注先暂停 24 小时' : '，也别马上重试'}。` };
    }
    if (r.hidden) {
      audit({ kind: d.kind, status: 'hidden', how, draft: draftId, target: d.target, text: d.payload?.text, rpid: r.rpid ?? '', state: r.state }, auditFile);
      const drafts = loadDrafts(draftsFile);
      drafts.pausedUntil = now + HIDDEN_PAUSE_MS;
      drafts.pauseReason = '上一条评论被 B站设成了仅自己可见';
      saveDrafts(drafts, draftsFile);
      if (r.withPic) pauseStickers('上一条带表情包的评论被 B站设成了仅自己可见', { now });
      return { status: 'hidden', rpid: r.rpid, text: `${KIND_TEXT[d.kind]}发出去了，但 B站把它设成了「仅自己可见」（风控或审核，状态 ${r.state}），别人看不到，被 @ 的人也收不到通知。照实告诉主人，别说「发好了」，也别换个说法重发；写操作先暂停 2 小时${r.withPic ? '，表情包停用 24 小时' : ''}。` };
    }
    audit({ kind: d.kind, status: 'ok', how, draft: draftId, target: r.folderId ? { ...d.target, folderId: String(r.folderId), folder: r.folderTitle } : d.target, text: d.payload?.text, rpid: r.rpid ?? '', state: r.state ?? null }, auditFile);
    const unsure = r.state == null && (d.kind === 'comment' || d.kind === 'reply') ? '（没能确认别人看不看得到）' : '';
    return { status: 'sent', text: `${r.info}：${clip(d.preview, 80)}${unsure}`, rpid: r.rpid };
  } catch (e) {
    if (e instanceof ActError) throw e;
    if (RISK_CODES.has(e?.code)) {
      const drafts = loadDrafts(draftsFile);
      drafts.pausedUntil = now + 30 * 60_000;
      drafts.pauseReason = '刚才被 B站风控拦过';
      saveDrafts(drafts, draftsFile);
    }
    const why = explain(e);
    audit({ kind: d.kind, status: 'fail', how, draft: draftId, target: d.target, text: d.payload?.text, error: why }, auditFile);
    let extra = RISK_CODES.has(e?.code) ? '，写操作先暂停 30 分钟' : '';
    if (FOLLOW.has(d.kind)) {
      if (e?.code === 22009) {
        try { saveConfig({ permFollowOwn: 'off', permFollowOut: 'off' }); } catch { /* 改不了配置也要告诉主人 */ }
        extra = '。关注数到上限了，已经把「关注」关掉，告诉主人';
      } else if (!FOLLOW_STOP.has(e?.code)) {
        pauseFollow(draftsFile, now + 6 * 3600_000, `${KIND_TEXT[d.kind]}被 B站拦过（${why}）`);
        extra += '，关注先暂停 6 小时';
      }
    }
    return { status: 'failed', text: `B站拒绝了，${NOT_DONE[d.kind]}：${why}。别反复重试${extra}。` };
  }
}

function pauseFollow(draftsFile, until, reason) {
  const drafts = loadDrafts(draftsFile);
  drafts.followPausedUntil = until;
  drafts.followPauseReason = reason;
  saveDrafts(drafts, draftsFile);
}

/** 她收藏的视频：审计里收藏成功、之后没取消的。[{aid, bvid, title, folderId, folder, at, why}]，新的在前。 */
export function ownFavs(entries) {
  const out = new Map();
  for (const e of [...entries].reverse()) {   // 旧 → 新
    const aid = Number(e.target?.oid ?? e.target?.aid);
    if (!aid || !SENT.has(e.status)) continue;
    if (e.kind === 'fav') out.set(aid, { aid, bvid: e.target.bvid ?? '', title: e.target.title ?? '', folderId: e.target.folderId ?? '', folder: e.target.folder ?? '', at: e.at, why: e.target.why ?? '' });
    if (e.kind === 'unfav') out.delete(aid);
  }
  return [...out.values()].reverse();
}

/** 设置页：主人直接取消她收藏的某个视频（不看档位，只看是不是她收藏的）。 */
export function ownerUnfav(aid, options = {}) {
  return serialized(options.draftsFile ?? DRAFTS_FILE, () => unfavLocked(aid, options));
}
async function unfavLocked(aid, { cfg, client, auditFile = ACTIONS_FILE, draftsFile = DRAFTS_FILE, now = Date.now() } = {}) {
  const f = ownFavs(readAudit(2000, auditFile)).find((x) => x.aid === Number(aid));
  if (!f) throw new ActError('这个视频不是她收藏的');
  return send({ kind: 'unfav', payload: { aid: f.aid, folderId: f.folderId, folder: f.folder }, preview: `取消收藏《${clip(f.title, 30)}》`, target: { oid: String(f.aid), bvid: f.bvid, title: f.title, why: '主人在设置页取消' } }, { cfg, client, now, auditFile, draftsFile, how: 'ui' });
}

/** 她关注的人：审计里关注成功、之后没取关的。[{mid, name, at, why}]，新的在前。 */
export function ownFollows(entries) {
  const out = new Map();
  for (const e of [...entries].reverse()) {   // 旧 → 新
    const mid = Number(e.target?.mid);
    if (!mid || !SENT.has(e.status)) continue;
    if (e.kind === 'follow') out.set(mid, { mid, name: e.target.name ?? '', at: e.at, why: e.target.why ?? '' });
    if (e.kind === 'unfollow') out.delete(mid);
  }
  return [...out.values()].reverse();
}

/**
 * 处理一条草稿。decision：'send' 发出 / 'drop' 丢掉。
 * via='tool' 时，发出前要门卫确认主人在草稿之后表过态（judge）；via='ui' 时直接按 decision 执行。
 */
export function confirm(draftId, decision, options = {}) {
  return serialized(options.draftsFile ?? DRAFTS_FILE, () => confirmLocked(draftId, decision, options));
}

async function confirmLocked(draftId, decision, options) {
  if (options.signal?.aborted) return { status: 'refused', cancelled: true, text: '本轮已取消，草稿未处理' };
  const { client, sessionId = '', via = 'tool', draftsFile = DRAFTS_FILE, auditFile = ACTIONS_FILE, gateOpts } = options;
  let cfg = currentConfig(options.cfg);
  let now = options.now ?? Date.now();
  const drafts = loadDrafts(draftsFile);
  const d = drafts.list.find((x) => x.id === Number(draftId));
  if (!d) return { status: 'refused', text: `没有草稿 #${draftId}` };
  if (d.status !== 'pending') return { status: 'refused', text: `草稿 #${d.id} 已经${{ sending: '进入发送流程，请先核实 B站记录', sent: '发出了', rejected: '丢掉了', expired: '过期了', failed: '发失败了' }[d.status] ?? '处理过了'}` };
  // send 可能刚写入风控暂停，不能用等待前的整份文件覆盖它。
  const finish = (status, result) => {
    const latest = loadDrafts(draftsFile);
    const item = latest.list.find((x) => x.id === d.id);
    if (!item) throw new ActError('找不到原草稿，请核实 B站记录');
    Object.assign(item, { status, result, doneAt: now });
    saveDrafts(latest, draftsFile);
  };
  if (now - d.createdAt > cfg.draftMinutes * 60_000) { finish('expired', ''); return { status: 'refused', text: `草稿 #${d.id} 过期了（超过 ${cfg.draftMinutes} 分钟），要发就重新起草` }; }
  if (decision === 'drop' && via === 'ui') {
    finish('rejected', via);
    audit({ kind: d.kind, status: 'rejected', draft: d.id, target: d.target, text: d.payload?.text, how: via }, auditFile);
    return { status: 'refused', text: `草稿 #${d.id} 丢掉了` };
  }
  if (cfg.writePaused) return { status: 'refused', text: `${NOT_DONE[d.kind]}：主人在设置页按了「全部停下」` };
  // 0.6.0 留下的草稿记的是老档位名（commentMode、guardMode…），按「外面的人」那格算
  const cell = d.modeKey?.startsWith('perm') ? d.modeKey : permKey(d.kind, 'out');
  if (cfg[cell] === 'off' || (d.modeKey && !d.modeKey.startsWith('perm') && cfg[d.modeKey] === 'off')) return { status: 'refused', text: `${NOT_DONE[d.kind]}：主人把「${permLabel(cell)}」关了` };
  if (drafts.pausedUntil > now) return { status: 'refused', text: `${NOT_DONE[d.kind]}：写操作暂停到 ${new Date(drafts.pausedUntil).toLocaleTimeString()}（${drafts.pauseReason || '刚被风控拦过'}）` };
  let how = 'ui';
  if (via !== 'ui') {
    if (gateKind(cfg, gateOpts) === 'builtin') return { status: 'refused', text: `没法确认主人同意了：没接门卫。草稿 #${d.id} 要主人在设置页里点同意。` };
    const msgs = await ownerMessages(cfg, sessionId || d.sessionId, d.createdAt, gateOpts);
    if (options.signal?.aborted) return { status: 'refused', cancelled: true, text: '本轮已取消，草稿未处理' };
    if (!msgs) return { status: 'refused', text: '门卫没响应，没法确认主人同意了，草稿先留着。' };
    // 不带编号的表态只对最新那条待同意的草稿有效
    const newest = Math.max(...drafts.list.filter((x) => x.status === 'pending').map((x) => x.id));
    const relevant = d.id === newest ? msgs : msgs.filter((m) => /\d/.test(m.text));
    const verdict = judge(relevant, d.id, d.kind);
    if (verdict === 'no') {
      finish('rejected', 'owner');
      audit({ kind: d.kind, status: 'rejected', draft: d.id, target: d.target, text: d.payload?.text, how: 'owner' }, auditFile);
      return { status: 'refused', text: `主人说不要，草稿 #${d.id} 丢掉了，没${KIND_TEXT[d.kind]}。` };
    }
    if (verdict !== 'yes') {
      // 不能把门卫从主人私聊取得的消息带回群聊。
      return { status: 'refused', text: `还没看到主人表态（草稿 #${d.id}）。先等主人回话，或者再用自己的话问一句；${d.id === newest ? '' : `有好几条草稿时让主人带上编号（比如「#${d.id} 可以」）；`}别跟主人说只认某个词，主人说${yesExamples(d.kind)}都算。` };
    }
    if (decision === 'drop') return { status: 'refused', text: '没有收到主人拒绝这份草稿的指令，已保留。' };
    how = 'owner';
  }
  cfg = currentConfig(cfg);
  now = options.now ?? Date.now();
  if (now - d.createdAt > cfg.draftMinutes * 60_000) {
    finish('expired', '');
    return { status: 'refused', text: '草稿已过期，请重新起草' };
  }
  const account = String(client?.cookies?.DedeUserID ?? '');
  if (account !== (d.account ?? '')) return { status: 'refused', text: '草稿的账号不匹配或旧草稿缺少账号信息，请丢掉后重新起草' };
  if (d.kind === 'dm' && Number(d.payload.to) !== Number(cfg.ownerMid)) return { status: 'refused', text: '主人 UID 已更改，请重新起草' };
  const current = permFor(cfg, d.kind, d.audience ?? 'out');
  if (current.mode === 'off' || current.mode === 'asked') return { status: 'refused', text: '当前权限不允许发送这条草稿' };
  const entries = readAudit(2000, auditFile);
  if (d.kind === 'unfollow' && !ownFollows(entries).some((f) => f.mid === Number(d.payload.mid))) return { status: 'refused', text: '无法核实这份草稿的关注记录，请重新核实' };
  const reason = limitReason(d, cfg, entries, now);
  if (reason) return { status: 'refused', text: reason };
  if (d.target?.engine) d.gapSeconds = cfg.engGapSeconds;
  let r;
  try {
    r = await send(d, { cfg, client, now, auditFile, draftsFile, how, draftId: d.id, claim: () => finish('sending', '发送中，若进程中断请先核实 B站记录') });
  } catch (e) {
    if (e instanceof ActError) finish('failed', e.message);
    throw e;
  }
  if (r.status === 'sent' || r.status === 'hidden') finish('sent', r.rpid ?? '');
  else if (r.status === 'failed') finish('failed', r.text);
  return r;
}

/** 设置页：主人直接取关她关注的某个人（不看档位，只看是不是她关注的）。 */
export function ownerUnfollow(mid, options = {}) {
  return serialized(options.draftsFile ?? DRAFTS_FILE, () => unfollowLocked(mid, options));
}
async function unfollowLocked(mid, { cfg, client, auditFile = ACTIONS_FILE, draftsFile = DRAFTS_FILE, now = Date.now() } = {}) {
  const f = ownFollows(readAudit(2000, auditFile)).find((x) => x.mid === Number(mid));
  if (!f) throw new ActError('这个人不是她关注的');
  return send({ kind: 'unfollow', payload: { mid: f.mid }, preview: `取关「${f.name}」`, target: { mid: String(f.mid), name: f.name, why: '主人在设置页取关' } }, { cfg, client, now, auditFile, draftsFile, how: 'ui' });
}

/** 设置页「再核实一次」：她关注的人现在还在关注吗。返回 {checked, missing:[名字]}。 */
export async function recheckFollows({ client, auditFile = ACTIONS_FILE } = {}) {
  const list = ownFollows(readAudit(2000, auditFile));
  const missing = [];
  for (const f of list) {
    const attr = (await client.relation(f.mid).catch(() => ({ attribute: -1 }))).attribute;
    if (attr === 0) missing.push(f.name || String(f.mid));
  }
  return { checked: list.length, missing };
}

/** 设置页：删掉一条自己发的评论（审计里那条 ok 的记录）。 */
export function deleteSent(auditId, options = {}) {
  return serialized(options.draftsFile ?? DRAFTS_FILE, () => deleteLocked(auditId, options)).then((result) => {
    if (result.status === 'refused') throw new ActError(result.text);
    return result;
  });
}
async function deleteLocked(auditId, { cfg, client, auditFile = ACTIONS_FILE, draftsFile = DRAFTS_FILE }) {
  const paused = pauseReason(currentConfig(cfg), loadDrafts(draftsFile), 'delete', Date.now());
  if (paused) throw new ActError(paused);
  const e = readAudit(2000, auditFile).find((x) => x.id === auditId && SENT.has(x.status));
  if (!e) throw new ActError('找不到这条记录');
  if (!(e.kind === 'comment' || e.kind === 'reply') || !e.rpid) throw new ActError('只有评论和回复能在这里删');
  await client.delComment({ oid: e.target.oid, type: e.target.type ?? 1, rpid: e.rpid });
  audit({ kind: 'delete', status: 'ok', ref: e.id, target: e.target, text: e.text }, auditFile);
  return { deleted: e.id };
}

/**
 * 设置页「再查一次」：把最近 7 天「仅自己可见」的评论重新查一遍，变公开了就记一条 visible。
 * 返回 {checked, nowVisible}。
 */
export async function recheckHidden({ client, auditFile = ACTIONS_FILE, now = Date.now() } = {}) {
  const entries = readAudit(2000, auditFile);
  const gone = deletedIds(entries);
  const seen = visibleIds(entries);
  let checked = 0; let nowVisible = 0;
  for (const e of entries) {
    if (e.status !== 'hidden' || !e.rpid || gone.has(e.id) || seen.has(e.id) || now - e.at > 7 * 86400_000) continue;
    checked += 1;
    const state = await client.commentState({ oid: e.target.oid, type: e.target.type ?? 1, rpid: e.rpid, root: e.kind === 'reply' ? e.target.root : 0 }).catch(() => null);
    if (state === 0) { audit({ kind: 'visible', status: 'ok', ref: e.id, target: e.target, text: e.text }, auditFile); nowVisible += 1; }
  }
  return { checked, nowVisible };
}

/** 后来变公开了的审计记录 id 集合。 */
export function visibleIds(entries) {
  return new Set(entries.filter((e) => e.kind === 'visible' && e.status === 'ok').map((e) => e.ref));
}

/** 设置页：已删除的审计记录 id 集合。 */
export function deletedIds(entries) {
  return new Set(entries.filter((e) => e.kind === 'delete' && e.status === 'ok').map((e) => e.ref));
}
