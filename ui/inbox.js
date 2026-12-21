import { api, usePaged, useRefreshOnShow } from './api.js';
import { ActBtn, Btn, Card, ConfirmBtn, Entry, ListBox, RANGES, Seg } from './components.js';
import { ConfigGroups, FieldInput } from './forms.js';
import { fmtMs, when } from './helpers.js';
import { React, h, useEffect, useState } from './host.js';
import { ENGINE_ACTION } from './labels.js';
import { SubPages } from './navigation.js';

// ── 收件箱 ───────────────────────────────────────────────────────────────
const IN_KIND = { reply: ['回复', 'brand'], at: ['@', 'pink'], dm: ['私信', 'ok'] };
const IN_STATUS = { new: ['新', 'brand'], notified: ['已转达', ''], done: ['处理完', 'ok'], ignored: ['忽略', ''] };

function InboxMessages({ toast, active }) {
  const [f, setF] = useState({ status: 'open', days: '0' });
  const st = usePaged('inbox', f);
  useRefreshOnShow(active, st.reload);
  const [busy, setBusy] = useState(false);
  const check = () => {
    setBusy(true);
    api.post('inboxCheck').then((r) => { toast(r.error ? (r.checked ? `新消息 ${r.added} 条，部分未完成：${r.error}` : `没查成：${r.error}`) : r.baseline ? '第一次查：已记下现在的位置，之后的新消息才算' : `查完了：新消息 ${r.added} 条，转达 ${r.delivered} 条${r.handled ? `，评论引擎处理了 ${r.handled} 条` : ''}`, Boolean(r.error)); st.reload(); }, (e) => toast(e.message, true)).finally(() => setBusy(false));
  };
  const mark = (ids, status) => api.post('inboxMark', { ids, status }).then(() => st.reload(), (e) => toast(e.message, true));
  const d = st.data;
  return h(Card, { title: '消息', aside: d ? (d.lastCheck ? `上次查：${when(d.lastCheck)}` : '还没查过') : '', desc: '回复我的、@ 我的、私信。后台先看未读数，有变化才拉列表。评论交给谁处理看「设置」里的「别人回复 / @ 她的评论」：交给评论引擎时插件自己判断、回复，结果写在每条下面；私信照旧交给门卫转达。' },
    d && h('div', { className: 'be-row' },
      h('span', { className: `be-badge ${d.on ? 'ok' : ''}` }, d.on ? '后台在查' : '后台没开'),
      h('span', { className: `be-badge ${d.gate ? 'ok' : ''}` }, d.gate ? '门卫已接上' : '没接门卫：只在这里显示'),
      d.reports > 0 && h('span', { className: 'be-badge' }, `${d.reports} 条评论通知待转达`),
      d.scans > 0 && h('span', { className: 'be-badge' }, `${d.scans} 个来源正在续读`),
      d.lastError && h('span', { className: 'be-err' }, `上次出错：${d.lastError}`)),
    h('div', { className: 'be-tools' },
      h(Seg, { options: [['open', `待处理${d ? ` ${d.open}` : ''}`], ['', '全部']], value: f.status, onChange: (v) => setF({ ...f, status: v }), small: true, label: '状态' }),
      h(Seg, { options: RANGES, value: f.days, onChange: (v) => setF({ ...f, days: v }), small: true, label: '时间范围' }),
      h('span', { className: 'sp' }),
      h(Btn, { kind: 'primary', disabled: busy, onClick: check }, busy ? '查着呢…' : '现在查一次')),
    h(ListBox, { st, empty: f.status === 'open' ? '没有待处理的消息。' : (d?.started ? '这段时间没有消息。' : '还没查过：点「现在查一次」先记下现在的位置。') }, (x) => {
      const [kl, kc] = IN_KIND[x.kind] ?? [x.kind, ''];
      const [sl, sc] = x.status === 'notified' && x.engine ? ['待处理', 'brand'] : (IN_STATUS[x.status] ?? [x.status, '']);
      const open = x.status === 'new' || x.status === 'notified';
      return h(Entry, {
        key: x.id, kind: [kl, kc], title: h('span', { className: 'be-et', style: { fontSize: 13 } }, x.user.name || `UID ${x.user.mid}`), tag: x.owner && '主人',
        status: [sl, sc], at: x.at,
        meta: [x.where?.title && (x.where.uri ? h('a', { href: x.where.uri, target: '_blank', rel: 'noreferrer' }, `《${x.where.title}》`) : `《${x.where.title}》`)],
        actions: open && [h(ActBtn, { key: 'd', kind: 'primary', onClick: () => mark([x.id], 'done') }, '处理完'), h(ActBtn, { key: 'i', onClick: () => mark([x.id], 'ignored') }, '忽略')],
      }, x.text, x.mine && h('div', { className: 'be-faint be-1l', title: x.mine }, `回的是我说的：${x.mine}`),
      x.engine && h(EngineNote, { e: x.engine }));
    }));
}

// 评论引擎对这条做了什么（收件箱、守评论区共用）

function EngineNote({ e }) {
  const [l, c] = ENGINE_ACTION[e.action] ?? [e.action, ''];
  return h('div', { className: 'be-faint', style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'baseline' } },
    h('span', { className: `be-st ${c || 'dim'}` }, `她：${l}`),
    e.reply && e.action !== 'skipped' ? h('span', { style: { color: 'var(--t2)' } }, `「${e.reply}」`) : null,
    e.why ? h('span', null, e.why) : null);
}

// 收件箱现在会怎么做：按（还没保存的）草稿实时说一遍，免得几个选项互相牵扯看不明白
const INBOX_OTHERS = {
  wake: '叫醒她自己处理，会经门卫告诉你',
  notify: '插件看一眼，转告你',
  engine: '插件按权限表回',
  log: '只记下来，不叫醒她，也不告诉你',
};
const INBOX_REPORT = { auto: '回了的会告诉你', all: '处理完都会告诉你', none: '处理完不说（要你处理的照样说）' };
function inboxSummary(c) {
  if (!c.inboxOn) return ['后台查收件箱关着：不查新消息，也不转达；她用 bili_inbox 也看不到新的。'];
  const relay = c.inboxNotifyPerHour > 0;
  const owner = relay ? '叫醒她，经门卫告诉你' : '只记下来（转达次数是 0）';
  let others = INBOX_OTHERS[c.inboxReplyMode] ?? c.inboxReplyMode;
  if (!relay && (c.inboxReplyMode === 'wake' || c.inboxReplyMode === 'notify')) others = '只记下来（选的是「' + (c.inboxReplyMode === 'wake' ? '叫醒她' : '只告诉主人') + '」，但转达次数是 0）';
  else if (c.inboxReplyMode === 'engine') others += relay ? `，${INBOX_REPORT[c.inboxReport] ?? ''}` : '，处理完不说（转达次数是 0）';
  else if (c.inboxReplyMode === 'notify') others += `，${INBOX_REPORT[c.inboxReport] ?? ''}`;
  const lines = [
    `主人的回复 / @ / 私信 → ${owner}`,
    `别人回复 / @ 她 → ${others}`,
    `别人的私信 → ${c.inboxDm ? '只记下来' : '不查'}`,
    relay ? `每小时最多转达 ${c.inboxNotifyPerHour} 次（守评论区共用）` : '一律不转达：消息都留在收件箱里，她用 bili_inbox 看',
  ];
  if (c.inboxQuiet) lines.push(`${c.inboxQuiet} 安静时段：${{ hold: '照查，先攒着，结束再处理', skip: '不查', normal: '照常' }[c.inboxQuietMode] ?? ''}`);
  if (c.gateMode === 'builtin' && relay) lines.push('门卫是内置的：没处转达，要转达的也先留在收件箱');
  return lines;
}

function InboxSettings({ toast }) {
  return h(ConfigGroups, {
    render: { inbox: ({ list, draft, d, set }) => h(React.Fragment, null,
      h('div', { className: 'be-summary', role: 'note' }, h('b', null, '现在会这样：'), h('ul', null, inboxSummary(draft).map((x) => h('li', { key: x }, x)))),
      h('div', { className: 'be-fields' }, list.map((fld) => h(FieldInput, { key: fld.key, fld, value: draft[fld.key], def: d.defaults[fld.key], onChange: (v) => set({ [fld.key]: v }) })))) },
    groups: [['inbox', '收件箱', '多久看一次、安静时段怎么办、别人回复她的评论交给谁处理、每小时最多打扰几次。评论交给评论引擎时，怎么回的规矩在「互动 → 设置」的「怎么回」里。'], ['gate', '门卫', '告诉插件「这个会话是不是主人本人」「主人说过什么」，并把收件箱的新消息和推荐转达到 QQ。用 dsh-qq 桥接的，选「dsh-qq」填桥接目录就行；别的桥接按 docs/门卫协议.md 接；都没有时用内置门卫（按会话的 agentPreset 和工作目录判断，本机会话「先问主人」时弹 DSH 审批卡片）。']],
    toast,
    footer: true,
    actions: { gate: (saved) => h(React.Fragment, null,
      (saved.gateMode !== 'builtin') && h(Btn, { onClick: () => api.post('gateTest').then((r) => toast(`门卫正常（${fmtMs(r.ms)}）：${r.label}`), (e) => toast(e.message, true)) }, '测试门卫'),
      saved.qqBridgeDir && h(DshQq, { toast })) },
  });
}

function InboxPage({ toast, active, sub, setSub }) {
  return h(SubPages, { items: [['messages', '消息', InboxMessages], ['settings', '设置', InboxSettings]], sub, setSub, active, props: { toast } });
}

// dsh-qq 桥接：检查连接与适配状态，一键适配 / 还原
const PATCH_TEXT = { patched: '已打', original: '没打', unknown: '桥接版本变了，认不出' };
function DshQq({ toast }) {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const check = () => api.post('dshqqCheck').then(setSt, (e) => toast(e.message, true));
  useEffect(() => { check(); }, []);
  const patch = (revert) => { setBusy(true); api.post('dshqqPatch', { revert }).then((r) => { toast(`${r.steps.map((x) => x.text).join('；')}。改完要在桥接控制中心重启桥接`, r.steps.some((x) => x.result === 'fail')); check(); }, (e) => toast(e.message, true)).finally(() => setBusy(false)); };
  if (!st) return null;
  const p = st.patches;
  const all = p?.ok && !p.whitelist.missing.length && !p.whitelist.obsolete?.length && p.card === 'patched' && p.errors === 'patched' && p.archiveWait !== 'original';
  return h('div', { style: { width: '100%', display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 } },
    h('div', { className: st.check.ok ? 'be-ok' : 'be-no' }, st.check.ok ? `✓ dsh-qq 桥接连得上（主人 QQ ${st.check.ownerQQ}，${st.check.sessions} 个会话）` : `✗ ${st.check.problems.join('；')}`),
    p?.ok
      ? h('div', { className: 'be-faint' }, `补丁：工具白名单${p.whitelist.obsolete?.length ? '需更新工具名' : p.whitelist.missing.length ? `缺 ${p.whitelist.missing.length} 个` : '已加'} · 分享卡片${PATCH_TEXT[p.card]} · 偶发报错不发群里${PATCH_TEXT[p.errors]}`)
      : h('div', { className: 'be-no' }, p?.error ?? ''),
    p?.ok && h('div', { className: 'be-faint' }, '等待期间的下载通知：' + (PATCH_TEXT[p.archiveWait] ?? '此桥接版本未适配')),
    p?.ok && h('div', { className: 'be-row' },
      !all && h(Btn, { kind: 'primary', disabled: busy, onClick: () => patch(false) }, '一键适配'),
      h(ConfirmBtn, { label: '还原补丁', confirmLabel: '确认还原？', disabled: busy, onConfirm: () => patch(true) }),
      h('span', { className: 'be-faint' }, '会改桥接的源码（先备份成 .bak-bili-eyes），改完要重启桥接')));
}

export { InboxPage };
