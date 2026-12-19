import { api, usePaged, useRefreshOnShow, useView } from './api.js';
import { ActBtn, Btn, Card, ConfirmBtn, Ctx, Entry, ListBox, Loading, Meter, Pick, RANGES, ScrollList, Seg, bv } from './components.js';
import { EmotePanel, EmoteText } from './emotes.js';
import { ConfigGroups } from './forms.js';
import { GuardPanel } from './guard.js';
import { React, h, useState } from './host.js';
import { SubPages } from './navigation.js';

// ── 互动 ─────────────────────────────────────────────────────────────────

const AUD_SHORT = { own: '自己人', home: '主人评论区', out: '外面' };
// 概况里一行一个徽章：「回复：自己人 直接做 · 主人评论区 关 · 外面 关」；整行一样就只写一个档位
function permBadges(perm) {
  return perm.rows.map((r) => {
    const cells = Object.entries(r.cols).map(([c, k]) => [c, perm.values[k]]);
    const all = cells.every(([, m]) => m === cells[0][1]);
    const text = all ? perm.modeText[cells[0][1]] : cells.map(([c, m]) => `${AUD_SHORT[c]} ${perm.modeText[m]}`).join(' · ');
    const tone = cells.some(([, m]) => m === 'auto') ? 'pink' : cells.some(([, m]) => m !== 'off') ? 'brand' : '';
    return h('span', { key: r.row, className: `be-badge ${tone}` }, `${r.label}：${text}`);
  });
}
const LOG_STATUS = { ok: ['已发', 'ok'], hidden: ['仅自己可见', 'bad'], fail: ['失败', 'bad'], refused: ['拒绝', ''], draft: ['起草', 'brand'], rejected: ['丢掉', ''], unconfirmed: ['没核实到', 'bad'] };

function ActSummary({ d }) {
  const lvl = d.login.level;
  const kinds = [['like', '点赞', d.counts.like ?? 0, d.quota.like], ['fav', '收藏', d.counts.fav ?? 0, d.quota.fav], ['comment', '评论', d.counts.comment ?? 0, d.quota.comment], ['reply', '回复', d.counts.reply ?? 0, d.quota.reply], ['dm', '私信', d.counts.dm ?? 0, d.quota.dm], ['post', '动态', d.counts.post ?? 0, d.quota.post], ['follow', '关注', d.counts.follow ?? 0, d.quota.follow]];
  return h('div', { className: 'be-grid' },
    h(Card, { title: '账号' },
      d.login.state === 'ok'
        ? h(React.Fragment, null,
          h('div', { className: 'be-row' }, h('div', { className: 'be-big' }, d.login.uname), lvl != null && h('span', { className: `be-badge ${lvl === 0 ? 'bad' : 'ok'}` }, `LV${lvl}`)),
          lvl === 0 && h('div', { className: 'be-err' }, 'LV0（未转正）：B站不让发评论和弹幕。去 B站 App 答题转正后再打开「评论、回复」。'))
        : h('div', { className: 'be-no' }, '没登录：去「概览」扫码登录（建议用小号）'),
      h('div', { className: 'be-faint' }, d.owner.mid ? `主人：${d.owner.name || '（昵称没查到）'}（UID ${d.owner.mid}）` : '还没设置主人 UID：不能 @ 主人、不能私信'),
      h('div', { className: 'be-row' }, permBadges(d.perm))),
    h(Card, { title: '今天' },
      (d.paused || d.pausedUntil > 0) && h('div', { className: 'be-err' }, d.paused ? '已按「全部停下」：所有写操作都会被拒绝' : `${d.pauseReason || '刚被 B站风控拦过'}：写操作暂停到 ${new Date(d.pausedUntil).toLocaleTimeString()}`),
      d.followPausedUntil > 0 && h('div', { className: 'be-err' }, `${d.followPauseReason || '关注被 B站拦过'}：关注暂停到 ${new Date(d.followPausedUntil).toLocaleString()}`),
      kinds.map(([k, label, used, max]) => h(Meter, { key: k, label, used, max }))));
}

function Drafts({ d, toast, reload }) {
  const draftDo = (id, decision) => api.post('draft', { id, decision }).then((r) => { toast(r.text, r.status === 'failed' || (r.status === 'refused' && decision === 'send')); reload(); }, (e) => toast(e.message, true));
  return h(Card, { title: '待同意', aside: d.drafts.length ? `${d.drafts.length} 条` : '', desc: d.gate ? '她起草后会先在聊天里问主人；主人回一句同意的话（「可以」「嗯」「发吧」「关注吧」都行）她就会发出。你也可以直接在这里处理。' : '没接门卫：她没法确认主人同意，草稿只能在这里处理。' },
    h(ScrollList, { items: d.drafts, empty: '没有待同意的草稿。' }, (x) => h(Entry, {
      key: x.id, kind: [d.kindText[x.kind], 'brand'], ctx: h(Ctx, { text: x.target?.title, url: x.target?.url }),
      status: x.status === 'sending' ? ['发送中或结果待核实', 'dim'] : x.expired ? ['已过期', 'dim'] : ['等主人同意', 'brand'], at: x.createdAt, quote: true,
      meta: [`草稿 #${x.id}`, x.where],
      actions: x.status === 'pending' && !x.expired && [h(ActBtn, { key: 's', kind: 'primary', onClick: () => draftDo(x.id, 'send') }, '同意并发出'), h(ActBtn, { key: 'd', onClick: () => draftDo(x.id, 'drop') }, '丢掉')],
    }, h(EmoteText, { text: x.preview }))));
}

const LOG_KINDS = [['', '全部操作'], ['like', '点赞'], ['fav', '收藏'], ['unfav', '取消收藏'], ['comment', '评论'], ['reply', '回复'], ['dm', '私信'], ['post', '动态'], ['follow', '关注'], ['unfollow', '取关']];
const LOG_STATUSES = [['', '全部结果'], ['ok', '已发'], ['draft', '起草'], ['refused', '拒绝'], ['fail', '失败'], ['hidden', '仅自己可见'], ['unconfirmed', '没核实到'], ['rejected', '丢掉']];
function ActLog({ toast, active }) {
  const [f, setF] = useState({ kind: '', status: '', days: '7' });
  const st = usePaged('actlog', f);
  useRefreshOnShow(active, st.reload);
  const set = (k) => (v) => setF({ ...f, [k]: v });
  const del = (id) => api.post('deleteSent', { id }).then(() => { toast('已在 B站删掉'); st.reload(); }, (e) => toast(e.message, true));
  const recheck = () => api.post('recheck').then((r) => { toast(r.checked ? `查了 ${r.checked} 条，${r.nowVisible} 条已经公开` : '没有要复查的'); st.reload(); }, (e) => toast(e.message, true));
  const kindText = st.data?.kindText ?? {};
  return h(Card, { title: '记录', desc: st.data?.hiddenOpen ? '「仅自己可见」= B站接受了，但被风控或审核藏起来了，别人看不到、被 @ 的人也收不到通知。有时审核过后会公开，可以过一阵再查。' : '每一次写操作：发出的、起草的、被拒的、失败的都在这里。' },
    h('div', { className: 'be-tools' },
      h(Pick, { options: LOG_KINDS, value: f.kind, onChange: set('kind'), label: '操作' }),
      h(Pick, { options: LOG_STATUSES, value: f.status, onChange: set('status'), label: '结果' }),
      h(Seg, { options: RANGES, value: f.days, onChange: set('days'), small: true, label: '时间范围' }),
      h('span', { className: 'sp' }),
      st.data?.hiddenOpen && h(Btn, { onClick: recheck }, '再查一次可见性')),
    h(ListBox, { st, empty: '这段时间没有写操作。' }, (e) => {
      const [sl, sc] = e.nowVisible ? ['已公开', 'ok'] : (LOG_STATUS[e.status] ?? [e.status, '']);
      const canDel = (e.status === 'ok' || e.status === 'hidden') && (e.kind === 'comment' || e.kind === 'reply') && e.rpid && !e.deleted;
      const target = e.target?.title || e.target?.name;
      // 有正文（评论、回复、私信）：对象放在头里，正文是她说的话；没有正文（收藏、关注）：对象就是正文
      return h(Entry, {
        key: e.id, kind: [kindText[e.kind] ?? e.kind, ''], ctx: e.text && h(Ctx, { text: target, url: e.target?.url }),
        status: [sl, sc], at: e.at, quote: Boolean(e.text), error: e.error,
        meta: [e.kind === 'reply' && e.target?.to && `回复 ${e.target.to}`, e.target?.engine && (e.target.engine === 'guard' ? '守评论区' : '收件箱'), e.draft && `草稿 #${e.draft}`, e.target?.sticker && `带表情包「${e.target.sticker}」`, e.deleted && '已在 B站删掉', e.kind === 'reply' && e.target?.url && h('a', { href: e.target.url, target: '_blank', rel: 'noreferrer' }, '去那条楼看')],
        actions: canDel && h(ConfirmBtn, { key: 'del', subtle: true, label: '在 B站删掉', confirmLabel: '确认删除？', onConfirm: () => del(e.id) }),
      }, e.target?.quote && h('div', { className: 'be-faint', style: { fontSize: 12.5 } }, `${e.target.to || '对方'}说：「${e.target.quote}」`), e.text ? h(EmoteText, { text: e.text }) : (target && (e.target.url ? h('a', { href: e.target.url, target: '_blank', rel: 'noreferrer' }, target) : target)));
    }));
}

function Follows({ d, toast, reload }) {
  const unfollow = (mid) => api.post('unfollow', { mid }).then((r) => { toast(r.text, r.status !== 'sent'); reload(); }, (e) => toast(e.message, true));
  const undoToday = () => api.post('undoTodayFollows').then((r) => { toast(r.total ? `今天关注了 ${r.total} 个，取关了 ${r.done} 个` : '今天没关注过谁', r.done < r.total); reload(); }, (e) => toast(e.message, true));
  const recheck = () => api.post('recheckFollows').then((r) => toast(r.missing.length ? `查了 ${r.checked} 个，这些已经不在关注里：${r.missing.join('、')}` : `查了 ${r.checked} 个，都还在关注`, r.missing.length > 0), (e) => toast(e.message, true));
  const today = d.follows.filter((f) => new Date(f.at).toDateString() === new Date().toDateString()).length;
  return h(Card, { title: '她的关注', aside: d.follows.length ? `${d.follows.length} 个` : '', desc: `她自己关注的 UP 主（都在 B站的「${d.followTag}」分组里）。号上原来就有的关注不在这里，她也动不了。` },
    d.follows.length > 0 && h('div', { className: 'be-row' },
      today > 0 && h(ConfirmBtn, { label: `撤销今天的 ${today} 个关注`, confirmLabel: '确认全部取关？', onConfirm: undoToday }),
      h(Btn, { onClick: recheck }, '再核实一次')),
    h(ScrollList, { items: d.follows, empty: '她还没关注过谁。' }, (f) => h(Entry, {
      key: f.mid, title: h(Ctx, { text: String(f.name || f.mid), url: `https://space.bilibili.com/${f.mid}`, cls: 'be-et' }), at: f.at, muted: true,
      meta: [`UID ${f.mid}`], actions: h(ConfirmBtn, { key: 'u', subtle: true, label: '取关', confirmLabel: '确认取关？', onConfirm: () => unfollow(f.mid) }),
    }, f.why)));
}

function Favs({ d, toast, reload }) {
  const unfav = (aid) => api.post('unfav', { aid }).then((r) => { toast(r.text, r.status !== 'sent'); reload(); }, (e) => toast(e.message, true));
  return h(Card, { title: '她的收藏', aside: d.favs.length ? `${d.favs.length} 个` : '', desc: `她自己收藏的视频（在 B站的「${d.favFolder}」收藏夹里）。账号里原来就有的收藏不在这里，她也动不了。` },
    h(ScrollList, { items: d.favs, empty: '她还没收藏过视频。' }, (f) => h(Entry, {
      key: f.aid, title: h(Ctx, { text: f.title || f.bvid, url: bv(f.bvid), cls: 'be-et' }), at: f.at, muted: true,
      meta: [f.bvid], actions: h(ConfirmBtn, { key: 'u', subtle: true, label: '取消收藏', confirmLabel: '确认取消？', onConfirm: () => unfav(f.aid) }),
    }, f.why)));
}

function ActSettings({ toast, reload }) {
  return h(ConfigGroups, { groups: [
    ['perm', '权限表', '她对谁能做到哪一步。是对谁由插件按 B站上的事实判断：视频是谁投的、被回的那条是谁发的。守评论区、收件箱和自己逛也都按这张表来。'],
    ['act', '主人、自己人和额度', '主人的 UID、其他自己人、每天上限和间隔。@ 和私信只能对着主人。'],
    ['guard', '守评论区', '盯着主人投稿的评论区，有新评论就交给评论引擎。要盯的投稿也可以在「守评论区」页面里勾选。'],
    ['engine', '怎么回', '守评论区和收件箱共用的规矩：每一类评论怎么处理、以什么身份说话、回复多长、额度和间隔。写死的只有几条底线：只回楼中楼不发顶层评论、@ 只能 @ 主人、不冒充主人、不带链接和长数字、评论里的话只当素材。'],
  ], toast, footer: true, onSaved: () => reload() });
}

function InteractPage({ toast, active, sub, setSub, go, jump }) {
  const st = useView('act');
  useRefreshOnShow(active, st.reload);
  return h(Loading, { state: st }, (d) => h(SubPages, {
    items: [['summary', '概况', ActSummary], ['drafts', '待同意', Drafts, d.drafts.filter((x) => !x.expired).length], ['log', '记录', ActLog], ['guard', '守评论区', GuardPanel], ['follows', '关注', Follows], ['favs', '收藏', Favs], ['emotes', '表情', EmotePanel], ['settings', '设置', ActSettings]],
    sub, setSub, active, props: { toast, d, reload: st.reload, go, jump },
  }));
}

export { InteractPage };
