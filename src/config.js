// 配置：$DSH_HOME/bili-eyes.json（没有就用默认值）。登录信息和缓存在 $DSH_HOME/bili-eyes/ 下。
import fs from 'node:fs';
import os from 'node:os';
import { COMMENT_NAMES } from './tool-list.js';
import { prepareCache } from './cache-dirs.js';
import path from 'node:path';

export const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
export const DATA_DIR = path.join(DSH_HOME, 'bili-eyes');
export const CONFIG_FILE = path.join(DSH_HOME, 'bili-eyes.json');

// 默认的「常用」表情（都在小黄脸、tv_小电视、热词系列一、颜文字里）
export const DEFAULT_PICKS = [
  '[星星眼]', '[打call]', '[妙啊]', '[给心心]', '[笑哭]', '[doge]', '[吃瓜]', '[无语]', '[大哭]', '[害羞]', '[疑惑]', '[脸红]', '[捂脸]', '[委屈]', '[OK]',
  '[tv_doge]', '[tv_白眼]', '[tv_委屈]', '[tv_斜眼笑]',
  '[热词系列_再给一集]', '[热词系列_啊?]', '[热词系列_谢谢老师]',
  '_(:з」∠)_', '(=・ω・=)',
].join('\n');

export const DEFAULTS = Object.freeze({
  maxFindPerHour: 60,      // 每小时最多搜几次（bili_find）
  maxPerHour: 30,          // 每小时最多新看几个视频（缓存命中不算；放大看另算，上限是它的 2 倍）
  maxFullSeconds: 7200,    // 这个时长以内看完整；更长且没给 from/to：只看开头 longWindowSeconds
  longWindowSeconds: 7200,
  secondsPerCell: 60,      // 按每张 16 格估算张数上限，实际按镜头排版
  boardMode: 'standard',
  textMaxSheets: 2,
  maxSheets: 4,            // 一次最多几张分镜图
  timeoutSeconds: 150,     // 分镜的最短超时；长视频会按时长自动放宽（最多 10 分钟），超时就只返回文字信息
  resultCacheMb: 512,
  videoQueueMax: 8,
  archiveOn: false,
  archiveGroup: false,
  archiveDir: '',
  archiveQuality: '1080',
  archiveMaxMb: 2048,
  archiveReserveGb: 10,
  archiveNotify: true,
  dailyTokens: 0,
  autoSurfDailyTokens: 0,
  surfInputLimit: 60000,
  surfOutputLimit: 6000,
  engineModel: '',
  tokenRates: '',
  cacheHours: 24,          // 同一视频同一窗口的结果缓存多久
  comments: 5,             // 带几条热评（0 = 不带）
  danmaku: true,           // 带弹幕热词与高能时段
  textBudget: 2600,        // 返回文字的大致字数上限（一张图时；每多一张图再加 1000）
  commentsTool: COMMENT_NAMES[0],
  useLogin: true,          // 有登录信息时用（AI 字幕、AI 总结、高画质）
  cacheDir: '',            // 分镜缓存目录（空 = dsh-video-storyboard 默认，在 C 盘）
  mediaDir: '',            // 下载的视频放哪（空 = 系统临时目录）
  mediaMaxMb: 2048,        // mediaDir 的容量上限
  videoSource: 'auto',     // 视频从哪下：auto 插件自己下、失败再用 yt-dlp / ytdlp 先用 yt-dlp、失败再自己下
  scanQuality: '480',      // 整片分镜用的清晰度（短边）；放大看另取高清直链
  ytdlpPath: '',           // yt-dlp 可执行文件（空 = PATH 上找）
  ffmpegPath: '',          // ffmpeg（空 = PATH 上找）
  // 谁叫的（origin.js）：群里谁叫她看的视频、谁叫她逛，按这张表定看不看、怎么看。见 docs/群聊省额度-设计.md
  //   full 看 / brief 只看简介（不出分镜，逛就快速逛）/ off 不看
  askLookOwner: 'full',    // 看视频 · 主人叫的
  askLookFriend: 'full',   //        · 熟人叫的
  askLookOther: 'full',    //        · 别人叫的
  askLookUnknown: 'full',  //        · 说不清是谁叫的
  askSurfOwner: 'full',    // 逛 · 同上四类
  askSurfFriend: 'full',
  askSurfOther: 'full',
  askSurfUnknown: 'full',
  askFriendQQ: '',         // 熟人的 QQ 号（主人的小号、信得过的群友）
  askFriendPerDay: 0,      // 熟人每人每天最多让她新看几个（0 = 不限；超了「看」降成「只看简介」）
  askOtherPerDay: 0,       // 别人每人每天最多让她新看几个（同上）
  askGroups: '',           // 个别群换一个预设：「群号:预设」，逗号或换行分开；预设见 ASK_PRESETS
  // 冲浪（bili_surf）
  surfModel: '',           // 挑选和总结用的模型「provider/model」（空 = 跟随 DSH 默认模型）
  surfTaste: '',           // 口味：喜欢看什么、不想看什么（给挑选那一步看）
  surfPicks: 3,            // 一圈挑几条
  surfCandidates: 24,      // 一圈先找多少候选
  surfMaxSeconds: 3600,    // 比这更长的视频不进候选
  surfPerHour: 6,          // 每小时最多逛几圈
  surfMode: 'explore',     // explore 顺着逛（模型自己决定往哪点）/ quick 固定流程（更省）
  surfSteps: 12,           // 顺着逛最多几步
  surfOpenMax: 6,          // 顺着逛最多打开几条视频
  surfSeconds: 120,        // 顺着逛一圈最多多久
  // 自己逛（auto-surf.js）：插件按时间表自己逛，逛完看情况评论、推荐给主人
  autoSurfOn: false,
  autoSurfWindow: '14:00-22:30',
  autoSurfMin: 1,          // 每天至少逛几次
  autoSurfMax: 2,          // 最多几次（每天在两者之间随机）
  autoSurfGapMinutes: 60,  // 两次之间至少隔多久
  autoSurfComment: true,   // 看情况自己评论（还要「评论」档位开着）
  autoSurfLike: true,      // 看情况点赞（还要权限表「点赞、收藏」能在后台做：先问主人或直接做）
  autoSurfFav: true,       // 看情况收藏（同上，每圈最多 1 个）
  autoSurfPost: false,     // 特别喜欢的偶尔发条动态分享（还要「发动态」档位开着；每天最多 1 条）
  autoSurfRecommend: 'notify', // 想推荐给主人时怎么说：notify 门卫转达 / comment 评论里 @ 主人 / dm B站私信，可多选（逗号分隔）
  autoSurfVoice: '',       // 她说话的样子（自己写评论和推荐语时用）
  // 收件箱
  inboxOn: false,          // 后台查「回复我的 / @ 我的 / 私信」
  inboxPollSeconds: 60,    // 多久看一次未读数（很轻的请求；数字变了才拉完整列表）
  inboxIntervalSeconds: 600, // 未读数没变时，多久也完整查一次（兜底）
  inboxQuiet: '00:30-07:30', // 安静时段（空 = 没有）
  inboxQuietMode: 'hold',  // 安静时段里：hold 照查但先攒着、时段结束再处理 / skip 不查 / normal 照常
  inboxDm: true,           // 也查私信
  inboxNotifyPerHour: 6,   // 每小时最多转达几次（0 = 一律不转达）
  inboxReplyMode: 'wake',  // 别人回复 / @ 她的评论：wake 叫醒她自己处理（老办法）/ notify 只告诉主人 / engine 插件按权限表回 / log 只记下来
  inboxChatChance: 80,     // 别人接她的话（闲聊）时回的概率（%）
  inboxReport: 'auto',     // 回完要不要告诉主人：all 都说 / auto 只说直接回了的 / none 不说
  // 守评论区（guard.js）：盯着主人投稿的评论区，有新评论就判断、回复或转告主人
  guardMode: 'off',        // off 关 / notify 只告诉主人 / on 按权限表回（「回复 · 主人评论区里的别人」那格）
  guardAutoNew: true,      // 主人新发的投稿自动加入
  guardDays: 30,           // 只盯最近多少天的投稿（0 = 不限）
  guardVideos: '',         // 另外要盯的 BV 号（老视频），逗号或换行分隔
  guardExclude: '',        // 不盯的 BV 号
  guardIntervalMinutes: 5, // 多久拉一次新评论
  guardChatChance: 30,     // 闲聊、夸奖接话的概率（%）
  guardReport: 'auto',     // 回完要不要告诉主人：all / auto / none
  // 评论引擎（收件箱和守评论区共用，engine.js）：每一类评论怎么处理、回复的规矩和额度
  engAnswer: 'reply',      // 能答的问题：reply 回 / notify 转告主人 / skip 跳过
  engChat: 'reply',        // 闲聊、夸奖、接她的话：reply（按概率）/ skip
  engOwner: 'notify',      // 要主人自己处理的（bug、合作、投诉、问主人本人）：notify / skip
  engOwnerName: '我家主人', // 回复里怎么称呼主人
  engIdentity: '主人家的 AI 女仆', // 她以什么身份回复（拼进提示词）
  engMaxLen: 120,          // 回复最长几个字
  engMaxAgeHours: 72,      // 评论超过多久就不回了
  engRespectOwner: true,   // 主人自己回过的楼不插嘴
  engRounds: 2,            // 同一条楼里她最多回几次
  engQuotaShared: false,   // 额度和「每天最多回复」共用（关 = 单独一份）
  engPerDay: 15,           // 单独一份时：每天最多回几条
  engPerVideoHour: 3,      // 每个视频每小时最多回几条
  engGapSeconds: 60,       // 两次回复至少隔多久
  // 评论带表情（emote.js / sticker.js）：见 docs/评论表情-设计.md
  emoteMode: 'few',        // off 不用 / few 少用 / many 常用（只改说明里的语气，数量看 emoteMax）
  emoteMax: 3,             // 一条最多几个表情代码
  emotePkgs: '1,2,4,53',   // 启用的表情系列 id（小黄脸、tv_小电视、颜文字、热词系列一）
  emotePicks: DEFAULT_PICKS, // 「常用」：写进她的说明里的表情，一行一个
  stickerOn: false,        // 表情包图片（主人上传的），评论时可以带一张
  stickerPerDay: 3,        // 每天最多几条带表情包的评论
  // 互动（写操作）的权限表：每一格是「这类操作 × 对谁」的档位，见 PERM_ROWS
  //   off 关 / asked 主人开口才做（她自己不主动，也不起草）/ approve 先问主人 / auto 在额度内直接做
  ownerMid: 0,             // 主人的 B站 UID：@ 和私信只能对着他
  friendMids: '',          // 其他自己人（主人的小号、朋友）的 UID：只影响权限表按「自己人」算，@ 和私信仍然只对主人
  permLikeOwn: 'off',      // 点赞、收藏 · 自己人的视频
  permLikeOut: 'off',      //            · 别的视频
  permCommentOwn: 'off',   // 顶层评论 · 在自己人的投稿下
  permCommentOut: 'off',   //          · 在别的视频下
  permReplyOwn: 'off',     // 回复 · 被回的是自己人
  permReplyHome: 'off',    //      · 在自己人的投稿下回别人（守评论区）
  permReplyOut: 'off',     //      · 在别处回别人
  permFollowOwn: 'off',    // 关注 · 自己人
  permFollowOut: 'off',    //      · 别的 UP 主（取关最高只到「先问主人」）
  permDm: 'off',           // 私信主人
  permPost: 'off',         // 发动态（公开，不分对象）
  followTag: 'AI 的关注',
  favFolder: 'AI 的收藏',   // 她收藏的视频放进这个收藏夹（没有就建，公开）；空 = 默认收藏夹   // 她关注的人放进 B站的这个分组（没有就建）；也是她能取关的范围
  likePerDay: 30,
  favPerDay: 10,           // 收藏 + 取消收藏各自每天几个
  commentPerDay: 5,        // 顶层评论
  replyPerDay: 10,         // 楼中楼回复
  dmPerDay: 10,
  postPerDay: 2,
  followPerDay: 3,         // 关注 + 取关各自每天几个（代码里硬上限 10）
  writeGapSeconds: 60,     // 两次写操作之间至少隔多久
  draftMinutes: 60,        // 草稿多久没同意就作废
  writePaused: false,      // 全部停下
  // 门卫：回答「这个会话是不是主人本人」「主人说过什么」，并转达收件箱。
  // 没接外部门卫时用内置的：按会话的 agentPreset / 工作目录判断是不是桥接会话
  gateMode: 'auto',        // 门卫来源：auto（桥接服务 > 门卫地址 > 内置）/ dsh-qq（插件自己当 dsh-qq 桥接的门卫）/ builtin
  qqBridgeDir: '',         // gateMode=dsh-qq 时：dsh-qq 桥接的目录
  gateUrl: '',
  gateHeader: '',          // 请求门卫时带的头，写成「名字: 值」
  untrustedPresets: '',    // 内置门卫：agentPreset 符合这个正则就当桥接会话（空 = 默认规则）
  untrustedCwd: '',        // 内置门卫：工作目录在这些目录下就当桥接会话（一行一个）
});

// 档位从严到松
export const MODES = Object.freeze(['off', 'asked', 'approve', 'auto']);
export const MODE_TEXT = Object.freeze({ off: '关', asked: '主人开口才做', approve: '先问主人', auto: '直接做' });
const PERM_OPTIONS = MODES.map((m) => [m, MODE_TEXT[m]]);
/** 两个档位里更严的那个。 */
export const stricter = (a, b) => (MODES.indexOf(a) <= MODES.indexOf(b) ? a : b);

// 对象：自己人（主人和其他自己人）/ 主人评论区里的别人（在自己人的投稿下）/ 外面的人
export const AUDIENCES = Object.freeze([['own', '自己人'], ['home', '主人评论区里的别人'], ['out', '外面的人']]);
const AUD_TEXT = Object.fromEntries(AUDIENCES);
// 权限表：每行一类操作，cols 是这一行有哪几格（all = 不分对象）
export const PERM_ROWS = Object.freeze([
  { row: 'like', label: '点赞、收藏', kinds: ['like', 'fav', 'unfav'], cols: { own: 'permLikeOwn', out: 'permLikeOut' } },
  { row: 'comment', label: '顶层评论', kinds: ['comment'], cols: { own: 'permCommentOwn', out: 'permCommentOut' } },
  { row: 'reply', label: '回复', kinds: ['reply'], cols: { own: 'permReplyOwn', home: 'permReplyHome', out: 'permReplyOut' } },
  { row: 'follow', label: '关注', kinds: ['follow', 'unfollow'], cols: { own: 'permFollowOwn', out: 'permFollowOut' } },
  { row: 'dm', label: '私信主人', kinds: ['dm'], cols: { own: 'permDm' } },
  { row: 'post', label: '发动态', kinds: ['post'], cols: { all: 'permPost' } },
]);

/** 这类操作对这类对象用哪一格。这一行没有这一列时按「外面的人」算。 */
export function permKey(kind, audience) {
  const r = PERM_ROWS.find((x) => x.kinds.includes(kind));
  if (!r) return null;
  return r.cols.all ?? r.cols[audience] ?? r.cols.out ?? r.cols.own;
}

/** 「回复 · 外面的人」这样的名字。 */
export function permLabel(key) {
  for (const r of PERM_ROWS) for (const [col, k] of Object.entries(r.cols)) if (k === key) return col === 'all' ? r.label : `${r.label} · ${AUD_TEXT[col]}`;
  return key;
}

/**
 * 一次写操作的档位。audience 是一个对象，或者判断不出是哪个时给几个，取里面最严的那格。
 * 返回 {key, mode, label}。
 */
export function permFor(cfg, kind, audience) {
  const keys = [...new Set([].concat(audience ?? 'out').map((a) => permKey(kind, a)).filter(Boolean))];
  if (!keys.length) return { key: null, mode: 'off', label: kind };
  const modeOf = (k) => (MODES.includes(cfg[k]) ? cfg[k] : 'off');
  const key = keys.reduce((a, b) => (MODES.indexOf(modeOf(b)) < MODES.indexOf(modeOf(a)) ? b : a));
  return { key, mode: modeOf(key), label: permLabel(key) };
}

// 谁叫的：行 = 做什么，列 = 谁叫的，每格一个档位（从严到松）
export const ASK_LEVELS = Object.freeze(['off', 'brief', 'full']);
export const ASK_LEVEL_TEXT = Object.freeze({ off: '不看', brief: '只看简介', full: '看' });
export const ASKERS = Object.freeze([['owner', '主人'], ['friend', '熟人'], ['other', '别人'], ['unknown', '说不清']]);
const ASKER_TEXT = Object.fromEntries(ASKERS);
export const ASK_ROWS = Object.freeze([
  { row: 'look', label: '看视频', cols: { owner: 'askLookOwner', friend: 'askLookFriend', other: 'askLookOther', unknown: 'askLookUnknown' } },
  { row: 'surf', label: '逛', cols: { owner: 'askSurfOwner', friend: 'askSurfFriend', other: 'askSurfOther', unknown: 'askSurfUnknown' } },
]);
// 预设：两行用同一套。设置页一点就填好整张表；「个别群换预设」也用这几个 id
export const ASK_PRESETS = Object.freeze([
  ['all', '谁叫都看', { owner: 'full', friend: 'full', other: 'full', unknown: 'full' }],
  ['brief', '群友只看简介', { owner: 'full', friend: 'full', other: 'brief', unknown: 'brief' }],
  ['friends', '只看主人和熟人的', { owner: 'full', friend: 'full', other: 'off', unknown: 'off' }],
  ['owner', '只看主人的', { owner: 'full', friend: 'off', other: 'off', unknown: 'off' }],
]);
const ASK_OPTIONS = ASK_LEVELS.map((m) => [m, ASK_LEVEL_TEXT[m]]).reverse();
const askLabel = (r, col) => `${r.label} · ${ASKER_TEXT[col]}叫的`;

/** 熟人的 QQ 号。 */
export const friendQQs = (cfg) => new Set(String(cfg.askFriendQQ ?? '').split(/[\s,，]+/).filter((x) => /^\d{5,12}$/.test(x)));

/** 个别群的预设：群号 → 预设 id。 */
export function askGroupPresets(cfg) {
  const out = new Map();
  for (const part of String(cfg.askGroups ?? '').split(/[\n,，]+/)) {
    const m = part.trim().match(/^(\d{5,12})\s*[:：]\s*([a-z]+)$/);
    if (m && ASK_PRESETS.some(([id]) => id === m[2])) out.set(m[1], m[2]);
  }
  return out;
}

/**
 * 这一行（look / surf）对这类来源（owner / friend / other / unknown）是什么档位。
 * groupId：在哪个群里（个别群换了预设时用那个预设）。
 */
export function askLevelFor(cfg, row, asker, groupId = '') {
  const preset = groupId ? askGroupPresets(cfg).get(String(groupId)) : null;
  if (preset) return ASK_PRESETS.find(([id]) => id === preset)[2][asker] ?? 'off';
  const key = ASK_ROWS.find((r) => r.row === row)?.cols[asker];
  return ASK_LEVELS.includes(cfg[key]) ? cfg[key] : 'off';
}

/** 自己人：主人 + 其他自己人。 */
export function friendSet(cfg) {
  const s = new Set(String(cfg.friendMids ?? '').split(/[\s,，]+/).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0));
  if (cfg.ownerMid > 0) s.add(Number(cfg.ownerMid));
  return s;
}
export const isFriend = (cfg, mid) => Number(mid) > 0 && friendSet(cfg).has(Number(mid));

/**
 * 0.6.0 的配置：每类操作一个档位（likeMode…followMode），守评论区、收件箱各有自己的「先问 / 直接回」。
 * 换成权限表，行为不变（见 docs/权限-设计.md「迁移」）。已经有权限表的不再推；返回新对象。
 */
export function migrateLegacy(user) {
  const u = { ...user };
  const LEGACY = ['likeMode', 'commentMode', 'dmMode', 'postMode', 'followMode'];
  const engineMode = (v) => (v === 'approve' || v === 'auto' ? v : null);
  const g = engineMode(u.guardMode); const ib = engineMode(u.inboxReplyMode);
  const hasPerm = Object.keys(u).some((k) => k.startsWith('perm'));
  if (!hasPerm && (LEGACY.some((k) => k in u) || g || ib)) {
    const m = (k) => (MODES.includes(u[k]) ? u[k] : 'off');
    const comment = m('commentMode');
    Object.assign(u, {
      permLikeOwn: m('likeMode'), permLikeOut: m('likeMode'),
      permCommentOwn: comment, permCommentOut: comment,
      permReplyOwn: comment, permReplyHome: g ?? ib ?? comment, permReplyOut: ib ?? comment,
      permFollowOwn: m('followMode'), permFollowOut: m('followMode'),
      permDm: m('dmMode'), permPost: m('postMode'),
    });
  }
  if (g) u.guardMode = 'on';
  if (ib) u.inboxReplyMode = 'engine';
  for (const k of LEGACY) delete u[k];
  return u;
}

// 文件配置在等待模型、门卫、操作间隔后要重新读取；调用者显式传入的独立配置仍按原值使用。
const sources = new WeakMap();
export function currentConfig(cfg) {
  const file = sources.get(cfg);
  return file ? loadConfig(file) : cfg ?? loadConfig();
}

export function loadConfig(file = CONFIG_FILE) {
  let user = {};
  try { user = migrateLegacy(JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''))); } catch { /* 没有配置文件就用默认 */ }
  const cfg = { ...DEFAULTS };
  sources.set(cfg, file);
  for (const [k, v] of Object.entries(user)) if (k in DEFAULTS && typeof v === typeof DEFAULTS[k]) cfg[k] = v;
  return cfg;
}

// 设置页用的字段说明（界面按它渲染，保存时也按它校验）。scale：界面上显示的单位 = 存的值 / scale
export const FIELDS = Object.freeze([
  { key: 'maxFullSeconds', group: 'watch', type: 'int', min: 60, max: 36000, scale: 60, unit: '分钟', label: '这个时长以内看完整', hint: '更长的视频没指定 from/to 时只看开头一段' },
  { key: 'longWindowSeconds', group: 'watch', type: 'int', min: 60, max: 36000, scale: 60, unit: '分钟', label: '超长视频看开头多久' },
  { key: 'boardMode', group: 'watch', type: 'enum', label: '分镜模式', options: [['standard', '标准'], ['auto', '自动识别文字类标题'], ['text', '文字高清']], hint: '文字高清放大单格、减少采样，适合课件、代码与投屏。单张图片可能消耗更多 Token，视频下载档位不变。' },
  { key: 'textMaxSheets', group: 'watch', type: 'int', min: 1, max: 8, unit: '张', label: '文字高清最多几张', hint: '同时受分镜图总张数上限约束。需要细看局部时用放大看。' },
  { key: 'secondsPerCell', group: 'watch', type: 'int', min: 10, max: 600, unit: '秒', label: '每格大约覆盖多久', hint: '按时长估算张数上限，每张按 16 格计算，实际格数由画面变化决定' },
  { key: 'maxSheets', group: 'watch', type: 'int', min: 1, max: 8, unit: '张', label: '一次最多几张分镜图', hint: '实际张数和图片用量随视频内容和模型而变' },
  { key: 'timeoutSeconds', group: 'watch', type: 'int', min: 30, max: 600, unit: '秒', label: '分镜最短超时', hint: '长视频按时长自动放宽（最多 10 分钟）；超时只给文字' },
  { key: 'textBudget', group: 'watch', type: 'int', min: 500, max: 20000, unit: '字', label: '返回文字的字数上限', hint: '一张图时；每多一张图再加 1000' },
  { key: 'comments', group: 'watch', type: 'int', min: 0, max: 20, unit: '条', label: '带几条热评', hint: '0 = 不带' },
  { key: 'danmaku', group: 'watch', type: 'bool', label: '带弹幕热词和最密集时段' },
  { key: 'videoSource', group: 'watch', type: 'enum', options: [['auto', '插件自己下（失败再用 yt-dlp）'], ['ytdlp', 'yt-dlp（失败再自己下）']], label: '视频从哪下', hint: '插件自己下不需要装 yt-dlp；两种都会在失败时换另一种' },
  { key: 'scanQuality', group: 'watch', type: 'enum', options: [['360', '360P（最快）'], ['480', '480P'], ['720', '720P（要登录）']], label: '整片分镜的清晰度', hint: '一格只有几百像素宽，480P 已经够用；看小字靠放大看（登录后 1080P）' },
  { key: 'commentsTool', group: 'watch', type: 'enum', label: '读取评论的工具名', options: COMMENT_NAMES.map((name) => [name, name]), hint: '与 dsh-bili-scroll 同装时选 bili_eyes_comments。保存后重启 DSH 生效。用 dsh-qq 的还要重新一键适配并重启桥接。' },
  { key: 'useLogin', group: 'watch', type: 'bool', label: '有登录信息时使用', hint: 'AI 字幕、AI 总结、1080P 放大' },
  ...ASK_ROWS.flatMap((r) => Object.entries(r.cols).map(([col, key]) => ({ key, group: 'ask', type: 'enum', options: ASK_OPTIONS, row: r.row, col, label: askLabel(r, col) }))),
  { key: 'askFriendQQ', group: 'ask', type: 'text', max: 600, multiline: true, pattern: /^[\d\s,，]*$/, patternHint: '只写 QQ 号，用逗号或换行分开', label: '熟人的 QQ', hint: '主人的小号、信得过的群友。表里「熟人」那一列管他们' },
  { key: 'askFriendPerDay', group: 'ask', type: 'int', min: 0, max: 1000, unit: '个', label: '熟人每人每天最多让她看', hint: '只算新看的（看过的再看不算）；超了「看」降成「只看简介」。0 = 不限' },
  { key: 'askOtherPerDay', group: 'ask', type: 'int', min: 0, max: 1000, unit: '个', label: '别人每人每天最多让她看', hint: '同上。群里人多、怕费 token 的，可以设成 3' },
  { key: 'askGroups', group: 'ask', type: 'text', max: 1000, multiline: true, pattern: /^(\s*\d{5,12}\s*[:：]\s*(all|brief|friends|owner)\s*([,，\n]|$))*\s*$/, patternHint: '每项写成「群号:预设」', label: '个别群换预设', hint: '这些群不看上面的表，用指定的预设（两行都按它）' },
  { key: 'maxPerHour', group: 'limits', type: 'int', min: 1, max: 1000, unit: '个', label: '每小时最多新看几个视频', hint: '缓存命中不算；放大看的上限是它的 2 倍' },
  { key: 'maxFindPerHour', group: 'limits', type: 'int', min: 1, max: 1000, unit: '次', label: '每小时最多搜几次' },
  { key: 'videoQueueMax', group: 'limits', type: 'int', min: 1, max: 100, unit: '个', label: '同时接受的分镜任务', hint: '含正在处理的 1 个。相同请求合并，超出上限请稍后再试。' },
  { key: 'resultCacheMb', group: 'limits', type: 'int', min: 1, max: 102400, unit: 'MB', label: '分镜结果缓存容量', hint: '包含文字和分镜图。先清理过期结果，再按最近使用时间回收。' },
  { key: 'dailyTokens', group: 'budget', type: 'int', min: 0, max: 1000000000, unit: 'Token', label: '插件每日模型预算', hint: '冲浪和评论引擎合计，含缓存输入。0 表示不限。请求前估算，实际用量可能略超。' },
  { key: 'autoSurfDailyTokens', group: 'budget', type: 'int', min: 0, max: 1000000000, unit: 'Token', label: '自己逛每日预算', hint: '同时受插件总预算限制，包括手动点「现在逛一次」和互动决策。0 表示不限。' },
  { key: 'surfInputLimit', group: 'budget', type: 'int', min: 1000, max: 1000000, unit: 'Token', label: '每圈累计输入上限' },
  { key: 'surfOutputLimit', group: 'budget', type: 'int', min: 100, max: 100000, unit: 'Token', label: '每圈累计输出上限' },
  { key: 'engineModel', group: 'budget', type: 'text', max: 120, pattern: /^(?:follow|[^\s/]+\/\S+)$/, patternHint: '写成 provider/model 或 follow', label: '评论引擎模型', hint: '留空沿用冲浪选择。填 follow 始终跟随 DSH，或填 provider/model 固定评论模型。' },
  { key: 'tokenRates', group: 'budget', type: 'text', max: 4000, multiline: true, label: '每百万 Token 单价（元）', hint: '每行填 provider/model 普通输入 缓存读取 输出，空格分隔。缓存写入按普通输入估算，留空不估价。' },
  { key: 'cacheHours', group: 'limits', type: 'int', min: 0, max: 720, unit: '小时', label: '结果缓存多久', hint: '同一视频同一段再看直接用缓存；0 = 不用缓存' },
  { key: 'archiveOn', group: 'archive', type: 'bool', label: '允许保存到电脑', hint: '可在任务中心粘贴链接，也支持 dsh-qq 主人私聊。关闭后不再接单。' },
  { key: 'archiveGroup', group: 'archive', type: 'bool', label: '允许主人在 QQ 群里下令', hint: '只接受主人本人发出的指令。群内只查进度、取消本群任务，完整结果私聊通知。' },
  { key: 'archiveDir', group: 'archive', type: 'dir', label: '视频保存目录', hint: '使用专用目录，按日期保存 MP4。不会随观看缓存清理。' },
  { key: 'archiveQuality', group: 'archive', type: 'enum', options: [['480', '480p'], ['720', '720p'], ['1080', '1080p'], ['2160', '4K']], label: '最高画质', hint: '自动选择不超过上限的最佳可用画质，具体以当前账号为准。' },
  { key: 'archiveMaxMb', group: 'archive', type: 'int', min: 1, max: 32768, unit: 'MiB', label: '单个视频上限' },
  { key: 'archiveReserveGb', group: 'archive', type: 'int', min: 1, max: 1024, unit: 'GiB', label: '磁盘保留空间' },
  { key: 'archiveNotify', group: 'archive', type: 'bool', label: '私聊通知保存结果', hint: '群里发起或后台完成时，唤醒主人私聊的模型组织通知，可能增加模型用量。私聊当场完成只回复一次。' },
  { key: 'mediaMaxMb', group: 'limits', type: 'int', min: 100, max: 102400, unit: 'MB', label: '观看缓存容量上限', hint: '超了先删最旧的' },
  { key: 'cacheDir', group: 'paths', type: 'dir', label: '分镜缓存目录', hint: '留空 = dsh-video-storyboard 的默认位置（系统盘）' },
  { key: 'mediaDir', group: 'paths', type: 'dir', label: '观看缓存目录', hint: '留空 = 系统临时目录' },
  { key: 'ytdlpPath', group: 'paths', type: 'exe', exe: 'yt-dlp', label: 'yt-dlp 路径', hint: '留空 = 在 PATH 上找' },
  { key: 'ffmpegPath', group: 'paths', type: 'exe', exe: 'ffmpeg', label: 'ffmpeg 路径', hint: '留空 = 在 PATH 上找' },
  { key: 'surfTaste', group: 'surf', type: 'text', max: 500, multiline: true, label: '口味', hint: '喜欢看什么、不想看什么，挑视频时参考。比如「爱看游戏剧情、冷门科普；不看带货和低俗」' },
  { key: 'surfModel', group: 'surf', type: 'text', max: 120, pattern: /^(?:follow|[^\s/]+\/\S+)$/, patternHint: '写成 provider/model 或 follow', label: '挑选和总结用的模型', hint: '留空跟随 DSH 默认模型，填写 provider/model 可固定。' },
  { key: 'surfPicks', group: 'surf', type: 'int', min: 1, max: 5, unit: '条', label: '一圈挑几条' },
  { key: 'surfCandidates', group: 'surf', type: 'int', min: 6, max: 60, unit: '条', label: '一圈先找多少候选' },
  { key: 'surfMaxSeconds', group: 'surf', type: 'int', min: 60, max: 36000, scale: 60, unit: '分钟', label: '候选视频最长', hint: '更长的不进候选' },
  { key: 'surfPerHour', group: 'surf', type: 'int', min: 1, max: 60, unit: '圈', label: '每小时最多逛几圈' },
  { key: 'surfMode', group: 'surf', type: 'enum', options: [['explore', '顺着逛（模型自己决定往哪点）'], ['quick', '固定流程（更省）']], label: '怎么逛', hint: '顺着逛会看评论、点 UP 主、看相关视频，花的 token 大约是固定流程的 3~5 倍；模型不支持工具调用时自动用固定流程' },
  { key: 'surfSteps', group: 'surf', type: 'int', min: 3, max: 30, unit: '步', label: '顺着逛最多几步' },
  { key: 'surfOpenMax', group: 'surf', type: 'int', min: 1, max: 12, unit: '条', label: '顺着逛最多打开几条视频' },
  { key: 'surfSeconds', group: 'surf', type: 'int', min: 30, max: 180, unit: '秒', label: '顺着逛一圈最多多久' },
  { key: 'autoSurfOn', group: 'autosurf', type: 'bool', label: '自己逛', hint: '插件按下面的时间表自己去逛，不需要别的定时任务。逛完看情况评论、把想推荐的告诉主人' },
  { key: 'autoSurfWindow', group: 'autosurf', type: 'text', max: 11, pattern: /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/, patternHint: '写成 14:00-22:30', label: '时间段', hint: '在这段时间里随机挑时刻去逛（可跨午夜）' },
  { key: 'autoSurfMin', group: 'autosurf', type: 'int', min: 0, max: 12, unit: '次', label: '每天至少逛几次' },
  { key: 'autoSurfMax', group: 'autosurf', type: 'int', min: 1, max: 12, unit: '次', label: '每天最多逛几次', hint: '每天在「至少」和「最多」之间随机' },
  { key: 'autoSurfGapMinutes', group: 'autosurf', type: 'int', min: 10, max: 720, unit: '分钟', label: '两次之间至少隔' },
  { key: 'autoSurfComment', group: 'autosurf', type: 'bool', label: '看情况自己评论', hint: '每次最多一条；还要「互动」里的「评论」档位开着，额度照算' },
  { key: 'autoSurfLike', group: 'autosurf', type: 'bool', label: '看情况点赞', hint: '逛到真喜欢的顺手点个赞；还要「互动 → 设置」权限表里「点赞、收藏」是「先问主人」或「直接做」，额度照算' },
  { key: 'autoSurfFav', group: 'autosurf', type: 'bool', label: '看情况收藏', hint: '值得以后再看、或想留给主人看的收藏起来，每圈最多 1 个；权限看「点赞、收藏」那一行' },
  { key: 'autoSurfPost', group: 'autosurf', type: 'bool', label: '特别喜欢的偶尔发条动态', hint: '默认关。发动态是公开的；每天最多 1 条，还要权限表「发动态」开着、每日额度没用完' },
  { key: 'autoSurfRecommend', group: 'autosurf', type: 'multi', options: [['notify', '门卫转达（比如 QQ 私聊）'], ['comment', 'B站评论里 @ 主人'], ['dm', 'B站私信主人']], label: '想推荐给主人时', hint: '可多选；都不选 = 不推荐。评论 @ 和私信要设置主人 UID、开着对应档位；门卫转达要接了门卫（没接就跳过）' },
  { key: 'autoSurfVoice', group: 'autosurf', type: 'text', max: 300, multiline: true, label: '她说话的样子', hint: '自己写评论、推荐语，以及守评论区、收件箱里回复别人时，都照着这个口吻。比如「叫小鲸鱼，说话短、爱用颜文字、有点傲娇」' },
  { key: 'inboxOn', group: 'inbox', type: 'bool', label: '后台查收件箱', hint: '回复我的、@ 我的、私信' },
  { key: 'inboxDm', group: 'inbox', type: 'bool', label: '也查私信', hint: '只转达主人的私信；别人的只记下来' },
  { key: 'inboxPollSeconds', group: 'inbox', type: 'int', min: 20, max: 600, unit: '秒', label: '多久看一次未读数', hint: '只是一个很轻的请求；数字变了才去拉完整列表，所以可以设得勤一点' },
  { key: 'inboxIntervalSeconds', group: 'inbox', type: 'int', min: 60, max: 3600, unit: '秒', label: '未读数没变时也完整查一次', hint: '兜底：万一未读数没反映出来，最晚隔这么久也会查到' },
  { key: 'inboxQuiet', group: 'inbox', type: 'text', max: 11, pattern: /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/, patternHint: '写成 00:30-07:30', label: '安静时段', hint: '比如 00:30-07:30（可跨午夜）；留空 = 没有安静时段' },
  { key: 'inboxQuietMode', group: 'inbox', type: 'enum', options: [['hold', '照查，但先攒着，时段结束再处理'], ['skip', '不查'], ['normal', '照常（照样回复、转达）']], label: '安静时段里', hint: '守评论区也按这个来' },
  { key: 'inboxReplyMode', group: 'inbox', type: 'enum', options: [['wake', '叫醒她自己处理（交给门卫转达）'], ['notify', '只告诉主人'], ['engine', '插件按权限表回'], ['log', '只记下来（不叫醒她，也不告诉主人）']], label: '别人回复 / @ 她的评论', hint: '「只记下来」：消息照样进收件箱，她用 bili_inbox 看得到，但不叫醒她、不转达，适合只管主人视频、不理别人的。「只告诉主人」和「插件按权限表回」交给评论引擎：插件自己判断要不要回、怎么回（规矩在「互动 → 设置 → 怎么回」），不用等她被叫醒。回不回、要不要先问，看「互动 → 设置」权限表的「回复」那一行：在自己人的投稿下算「主人评论区里的别人」，别处算「外面的人」。主人的回复、@ 和私信照旧叫醒她' },
  { key: 'inboxChatChance', group: 'inbox', type: 'int', min: 0, max: 100, unit: '%', label: '别人接她的话时回的概率', hint: '闲聊、夸奖这类；问题和要主人处理的不受它影响' },
  { key: 'inboxReport', group: 'inbox', type: 'enum', options: [['auto', '只说直接回了的'], ['all', '都说（含起草、跳过）'], ['none', '不说']], label: '处理完要不要告诉主人', hint: '只在上面选「只告诉主人」或「插件按权限表回」时有用：插件处理完别人的评论后，经门卫转达（比如 QQ 私聊）说一声；要主人处理的那些总会说。选「叫醒她」时收到就会转达，不看这一项' },
  { key: 'inboxNotifyPerHour', group: 'inbox', type: 'int', min: 0, max: 60, unit: '次', label: '每小时最多转达几次', hint: '收件箱和守评论区共用。0 = 一律不转达：连主人自己在 B站回复、@、私信她，和要主人处理的转告也不会说（消息都留在收件箱里）。只是不想被别人的消息打扰，用上面的「只记下来」' },
  { key: 'guardMode', group: 'guard', type: 'enum', options: [['off', '关'], ['notify', '只告诉主人'], ['on', '按权限表回']], label: '守评论区', hint: '盯着主人投稿的评论区：能答的答、闲聊的偶尔接一句、要主人处理的转告主人、不值得回的跳过。回不回、要不要先问，看权限表里「回复 · 主人评论区里的别人」那一格。要先设置主人 UID' },
  { key: 'guardAutoNew', group: 'guard', type: 'bool', label: '新投稿自动加入' },
  { key: 'guardDays', group: 'guard', type: 'int', min: 0, max: 3650, unit: '天', label: '只盯最近多少天的投稿', hint: '0 = 不限（主人最近的几十条投稿都算）；手动加的不受它限制' },
  { key: 'guardVideos', group: 'guard', type: 'text', max: 2000, multiline: true, pattern: /^[\sBV0-9A-Za-z,，]*$/, patternHint: '只写 BV 号，用逗号或换行分开', label: '另外要盯的投稿', hint: '老视频也想盯着的，填 BV 号' },
  { key: 'guardExclude', group: 'guard', type: 'text', max: 2000, multiline: true, pattern: /^[\sBV0-9A-Za-z,，]*$/, patternHint: '只写 BV 号，用逗号或换行分开', label: '不盯的投稿', hint: '投稿列表里取消勾选的会写到这里' },
  { key: 'guardIntervalMinutes', group: 'guard', type: 'int', min: 1, max: 60, unit: '分钟', label: '多久拉一次新评论', hint: '主人投稿下的新评论通知发给主人的号，她收不到，只能定时去看' },
  { key: 'guardChatChance', group: 'guard', type: 'int', min: 0, max: 100, unit: '%', label: '闲聊、夸奖接话的概率', hint: '0 = 只回问题；100 = 值得回的闲聊都回' },
  { key: 'guardReport', group: 'guard', type: 'enum', options: [['auto', '只说直接回了的'], ['all', '都说（含起草、跳过）'], ['none', '不说']], label: '处理完要不要告诉主人', hint: '要主人处理的那些总会说' },
  { key: 'engAnswer', group: 'engine', type: 'enum', options: [['reply', '回答'], ['notify', '转告主人'], ['skip', '跳过']], label: '能答的问题', hint: '只按视频信息和问答备忘回答；没把握时说去问问主人，并转告主人' },
  { key: 'engChat', group: 'engine', type: 'enum', options: [['reply', '按概率接一句'], ['skip', '不回']], label: '闲聊、夸奖、接她的话' },
  { key: 'engOwner', group: 'engine', type: 'enum', options: [['notify', '转告主人'], ['skip', '跳过']], label: '要主人处理的', hint: 'bug 反馈、合作邀约、投诉、问主人本人的事' },
  { key: 'engOwnerName', group: 'engine', type: 'text', max: 12, label: '回复里怎么称呼主人', hint: '比如「我家主人」「UP 主」' },
  { key: 'engIdentity', group: 'engine', type: 'text', max: 60, label: '她以什么身份回复', hint: '比如「主人家的 AI 女仆」。说话的口吻用「冲浪 → 设置」里的「她说话的样子」' },
  { key: 'engMaxLen', group: 'engine', type: 'int', min: 20, max: 300, unit: '字', label: '回复最长' },
  { key: 'engMaxAgeHours', group: 'engine', type: 'int', min: 1, max: 720, unit: '小时', label: '评论超过多久就不回了', hint: '太久以前的评论再去接话很怪' },
  { key: 'engRespectOwner', group: 'engine', type: 'bool', label: '主人回过的楼不插嘴' },
  { key: 'engRounds', group: 'engine', type: 'int', min: 1, max: 10, unit: '次', label: '同一条楼里最多回几次' },
  { key: 'engQuotaShared', group: 'engine', type: 'bool', label: '和「每天最多回复」共用额度', hint: '关 = 单独一份，用下面的数' },
  { key: 'engPerDay', group: 'engine', type: 'int', min: 1, max: 100, unit: '条', label: '每天最多回' },
  { key: 'engPerVideoHour', group: 'engine', type: 'int', min: 1, max: 30, unit: '条', label: '每个视频每小时最多回' },
  { key: 'engGapSeconds', group: 'engine', type: 'int', min: 10, max: 3600, unit: '秒', label: '两次回复至少隔' },
  { key: 'emoteMode', group: 'emote', type: 'enum', options: [['few', '少用（偶尔点缀）'], ['many', '常用'], ['off', '不用']], label: '表情', hint: '评论、回复、私信、动态里用不用 B站表情。只改说明里的语气，数量看下一项' },
  { key: 'emoteMax', group: 'emote', type: 'int', min: 1, max: 10, unit: '个', label: '一条最多几个表情', hint: '多出来的发之前去掉' },
  { key: 'emotePkgs', group: 'emote', type: 'text', max: 400, pattern: /^[\d\s,，]*$/, patternHint: '只写系列编号', label: '启用的表情系列', custom: true },
  { key: 'emotePicks', group: 'emote', type: 'text', max: 4000, multiline: true, label: '常用表情', custom: true },
  { key: 'stickerOn', group: 'sticker', type: 'bool', label: '评论可以带表情包', hint: '用下面「我的表情包」里的图，只有顶层评论能带（回复别人时 B站 不让带图），一条最多一张' },
  { key: 'stickerPerDay', group: 'sticker', type: 'int', min: 1, max: 20, unit: '条', label: '每天最多几条带表情包' },
  { key: 'ownerMid', group: 'act', type: 'int', min: 0, max: Number.MAX_SAFE_INTEGER, label: '主人的 B站 UID', hint: '@ 和私信只能对着这个账号；0 = 没设置（不能 @、不能私信）' },
  { key: 'friendMids', group: 'act', type: 'text', max: 400, multiline: true, pattern: /^[\d\s,，]*$/, patternHint: '只写 UID 数字，用逗号或换行分开', label: '其他自己人', hint: '主人的小号、一起玩的朋友的 UID。权限表里对他们按「自己人」算；@ 和私信仍然只能对着主人' },
  { key: 'likePerDay', group: 'act', type: 'int', min: 0, max: 200, unit: '次', label: '每天最多点赞/收藏' },
  { key: 'commentPerDay', group: 'act', type: 'int', min: 0, max: 50, unit: '条', label: '每天最多评论' },
  { key: 'replyPerDay', group: 'act', type: 'int', min: 0, max: 100, unit: '条', label: '每天最多回复' },
  { key: 'dmPerDay', group: 'act', type: 'int', min: 0, max: 50, unit: '条', label: '每天最多私信' },
  { key: 'postPerDay', group: 'act', type: 'int', min: 0, max: 10, unit: '条', label: '每天最多动态' },
  { key: 'favFolder', group: 'act', type: 'text', max: 20, label: '收藏夹名', hint: '她收藏的视频放进这个收藏夹（没有就建一个公开的），也只能取消她自己收藏的。留空 = 账号的默认收藏夹' },
  { key: 'favPerDay', group: 'act', type: 'int', min: 0, max: 50, unit: '个', label: '每天最多收藏', hint: '取消收藏另算同样的数；和点赞共用「点赞、收藏」这一档' },
  { key: 'followTag', group: 'act', type: 'text', max: 16, label: '关注分组名', hint: '她关注的人会放进 B站的这个分组（没有就建），也只能取关这个分组里的人。改名后，旧分组里的人不会自动搬过来' },
  { key: 'followPerDay', group: 'act', type: 'int', min: 0, max: 10, unit: '个', label: '每天最多关注', hint: '取关另算同样的数；两次关注至少隔 10 分钟' },
  { key: 'writeGapSeconds', group: 'act', type: 'int', min: 10, max: 3600, unit: '秒', label: '两次之间至少隔' },
  { key: 'draftMinutes', group: 'act', type: 'int', min: 5, max: 1440, unit: '分钟', label: '草稿有效期', hint: '这么久没同意就作废' },
  { key: 'writePaused', group: 'act', type: 'bool', label: '全部停下', hint: '打开后一切写操作都拒绝（草稿也发不出去）' },
  ...PERM_ROWS.flatMap((r) => Object.entries(r.cols).map(([col, key]) => ({ key, group: 'perm', type: 'enum', options: PERM_OPTIONS, row: r.row, col, label: permLabel(key) }))),
  { key: 'gateMode', group: 'gate', type: 'enum', options: [['auto', '自动（桥接提供的门卫 > 门卫地址 > 内置）'], ['dsh-qq', 'dsh-qq 桥接（插件自己当门卫）'], ['builtin', '只用内置门卫']], label: '门卫来源', hint: '用 dsh-qq（h-D-ACE/dsh-qq）接 QQ 的，选 dsh-qq 并填下面的桥接目录，不用另外跑门卫服务' },
  { key: 'qqBridgeDir', group: 'gate', type: 'dir', label: 'dsh-qq 桥接目录', hint: '有 config.json 和 src/bridge.js 的那个目录；门卫来源选 dsh-qq 时用' },
  { key: 'gateUrl', group: 'gate', type: 'text', max: 200, pattern: /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/\S*)?$/, patternHint: '只能是本机地址 http://127.0.0.1:端口/路径', label: '门卫地址', hint: '本机 HTTP 接口，回答「这个会话是不是主人本人」「主人说过什么」并转达收件箱；留空 = 只能在这里点同意' },
  { key: 'gateHeader', group: 'gate', type: 'text', max: 200, pattern: /^[A-Za-z0-9-]+:\s*\S.*$/, patternHint: '写成「名字: 值」', label: '请求头', hint: '请求门卫时带上，比如 x-fish: 1' },
  { key: 'untrustedPresets', group: 'gate', type: 'text', max: 200, regex: true, label: '内置门卫：桥接会话的 agentPreset', hint: '没接门卫时用。会话（或它的父会话）的 agentPreset 符合这个正则就当桥接会话：只能起草，不弹审批卡片。留空 = qq|wechat|weixin|wx|onebot|napcat|bot|group' },
  { key: 'untrustedCwd', group: 'gate', type: 'text', max: 1000, multiline: true, label: '内置门卫：桥接会话的工作目录', hint: '一行一个。会话的工作目录在这些目录下也当桥接会话' },
]);

export function parseRates(text = '') {
  const rates = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [name, ...values] = line.trim().split(/\s+/);
    if (!/^[^/]+\/.+$/.test(name) || rates.has(name) || values.length !== 3 ||
        !values.every((v) => /^\d+(\.\d+)?$/.test(v) && Number(v) <= 1e9)) {
      throw new Error('模型单价每行填写一个不重复的 provider/model 和三个非负数字（普通输入、缓存读取、输出）');
    }
    rates.set(name, values.map(Number));
  }
  return rates;
}

/** 校验一份完整配置，返回错误列表（空 = 合法）。 */
export function validateConfig(c, keys = null) {
  const errors = [];
  const only = keys ? new Set(keys) : null;
  for (const f of FIELDS) {
    if (only && !only.has(f.key)) continue;
    const v = c[f.key];
    const show = (n) => (f.scale ? n / f.scale : n);
    if (f.type === 'int') {
      if (!Number.isInteger(v) || v < f.min || v > f.max) errors.push(`${f.label}要是 ${show(f.min)}~${show(f.max)}${f.unit ? ` ${f.unit}` : ''} 之间的整数`);
    } else if (f.type === 'bool') {
      if (typeof v !== 'boolean') errors.push(`${f.label}要是开或关`);
    } else if (f.type === 'enum') {
      if (!f.options.some(([o]) => o === v)) errors.push(`${f.label}的选项不对`);
    } else if (f.type === 'multi') {
      if (typeof v !== 'string' || v.split(',').filter(Boolean).some((x) => !f.options.some(([o]) => o === x))) errors.push(`${f.label}的选项不对`);
    } else if (f.type === 'text') {
      if (typeof v !== 'string' || v.length > f.max) errors.push(`${f.label}最多 ${f.max} 个字`);
      else if (v && f.pattern && !f.pattern.test(v)) errors.push(`${f.label}：${f.patternHint}`);
      else if (f.key === 'tokenRates') { try { parseRates(v); } catch (e) { errors.push(e.message); } }
      else if (v && f.regex) { try { new RegExp(v, 'i'); } catch { errors.push(`${f.label}不是合法的正则`); } }
    } else if (typeof v !== 'string' || (v !== '' && !path.isAbsolute(v))) {
      errors.push(`${f.label}要是绝对路径（或留空）`);
    } else if (f.type === 'exe' && v && !new RegExp(`^${f.exe}(\\.exe)?$`, 'i').test(path.basename(v))) {
      errors.push(`${f.label}要指向 ${f.exe} 可执行文件`);
    }
  }
  return errors;
}

/** 每个不合法的项单独列出来 [{key, error}]（设置页标在对应的组里）。 */
export function invalidFields(c) {
  return FIELDS.flatMap((f) => validateConfig(c, [f.key]).map((error) => ({ key: f.key, error })));
}

/**
 * 合并一份局部修改并保存（文件里只留和默认值不同的项）；这次改了的项不合法就抛错，文件不动。
 * 只校验真的改了的项：文件里已有的旧值哪怕超出范围（比如手改过、或旧版本允许的值），也不挡住别的设置——
 * 设置页按组保存，一组里没动的项也会一起发过来，所以按「值变了没有」而不是「在不在补丁里」判断。
 */
export function saveConfig(patch, file = CONFIG_FILE) {
  const before = loadConfig(file);
  const next = { ...before };
  for (const [k, v] of Object.entries(patch ?? {})) {
    if (!(k in DEFAULTS)) continue;
    const type = FIELDS.find((f) => f.key === k)?.type;
    if (type === 'dir' || type === 'exe') next[k] = String(v ?? '').trim().replace(/\\/g, '/');
    else if (typeof DEFAULTS[k] === 'string') next[k] = String(v ?? '').trim();
    else next[k] = v;
  }
  const changed = Object.keys(DEFAULTS).filter((k) => next[k] !== before[k]);
  const errors = validateConfig(next, changed);
  if (changed.some((k) => k.startsWith('archive')) && next.archiveOn && !next.archiveDir) errors.push('请先选择视频保存目录');
  if (errors.length) { const err = new Error(errors.join('；')); err.errors = errors; throw err; }
  const out = {};
  for (const k of Object.keys(DEFAULTS)) if (next[k] !== DEFAULTS[k]) out[k] = next[k];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(out, null, 1));
  fs.renameSync(tmp, file);
  sources.set(next, file);
  return next;
}

// dsh-video-storyboard 通过环境变量找 yt-dlp / ffmpeg、决定缓存位置；在调用前设好
// 设置页里清空某项时，撤掉之前由这里设的值（外部本来就有的环境变量不动）
const ENV_KEYS = { cacheDir: 'DSH_VIDEO_CACHE_DIR', mediaDir: 'DSH_VIDEO_MEDIA_DIR', mediaMaxMb: 'DSH_VIDEO_MEDIA_MAX_MB', ytdlpPath: 'DSH_YTDLP_PATH', ffmpegPath: 'DSH_FFMPEG_PATH' };
const ownEnv = new Map();
export function applyEnv(cfg, env = process.env) {
  cfg = { ...cfg,
    cacheDir: cfg.cacheDir && prepareCache(cfg.cacheDir, 'storyboard'),
    mediaDir: cfg.mediaDir && prepareCache(cfg.mediaDir, 'media'),
  };
  for (const [k, name] of Object.entries(ENV_KEYS)) {
    if (cfg[k]) { env[name] = String(cfg[k]); ownEnv.set(name, env[name]); }
    else if (ownEnv.has(name) && env[name] === ownEnv.get(name)) { delete env[name]; ownEnv.delete(name); }
  }
}
