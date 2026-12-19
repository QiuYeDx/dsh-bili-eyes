import { api, usePaged, useRefreshOnShow } from './api.js';
import { ActBtn, Btn, Card, Ctx, Entry, ListBox, Pick, RANGES, ScrollList, Seg } from './components.js';
import { when } from './helpers.js';
import { React, h, useEffect, useState } from './host.js';
import { ENGINE_ACTION, MODE_TONE } from './labels.js';

const GUARD_MODE = { off: ['没开', ''], notify: ['只告诉主人', 'brand'], on: ['按权限表回', 'ok'] };
const DECISION_SOURCES = [['', '全部来源'], ['guard', '守评论区'], ['inbox', '收件箱']];
const DECISION_ACTIONS = [['', '全部结果'], ['replied', '回了'], ['draft', '起草'], ['notified', '转告主人'], ['skipped', '跳过'], ['failed', '没成功'], ['manual', '待人工处理']];
function GuardPanel({ toast, active, go, jump }) {
  const [f, setF] = useState({ source: '', action: '', days: '7' });
  useEffect(() => {
    if (jump?.group === 'manual') setF({ source: '', action: 'manual', days: '0' });
  }, [jump]);
  const st = usePaged('guard', f);
  useRefreshOnShow(active, st.reload);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null);   // {bvid, text}
  const d = st.data;
  const now = () => {
    setBusy(true);
    api.post('guardNow').then((r) => { toast(r.error ? (r.checked ? `新评论 ${r.fresh} 条，部分未完成：${r.error}` : `没看成：${r.error}`) : `看了 ${r.videos} 个投稿，新评论 ${r.fresh} 条${r.replied || r.draft || r.notified ? `；回了 ${r.replied}，起草 ${r.draft}，转告 ${r.notified}` : ''}${r.pending ? `，还有 ${r.pending} 条等着处理` : ''}`, Boolean(r.error)); st.reload(); }, (e) => toast(e.message, true)).finally(() => setBusy(false));
  };
  const toggle = (bvid, watch) => api.post('guardToggle', { bvid, watch }).then(() => st.reload(), (e) => toast(e.message, true));
  const saveNote = () => api.post('guardNote', { bvid: editing.bvid, text: editing.text }).then(() => { toast('问答备忘存好了'); setEditing(null); st.reload(); }, (e) => toast(e.message, true));
  const set = (k) => (v) => setF({ ...f, [k]: v });
  const [ml, mc] = GUARD_MODE[d?.mode] ?? ['', ''];
  return h(React.Fragment, null,
    h(Card, { title: '守评论区', aside: d ? (d.lastPoll ? `上次看：${when(d.lastPoll)}` : '还没看过') : '', desc: '她用自己的号盯着主人投稿的评论区：能答的问题回答、闲聊偶尔接一句、要主人处理的转告主人、不值得回的跳过。怎么回的规矩在「互动 → 设置」。' },
      d && h('div', { className: 'be-row' },
        h('span', { className: `be-badge ${mc}` }, `守评论区：${ml}`),
        d.mode === 'on' && h('span', { className: `be-badge ${MODE_TONE[d.replyHome.mode]}` }, `${d.replyHome.label}：${d.modeText[d.replyHome.mode]}`),
        h('span', { className: 'be-badge' }, `收件箱评论：${{ wake: '叫醒她处理', notify: '只告诉主人', engine: '插件按权限表回' }[d.inboxMode] ?? d.inboxMode}`),
        h('span', { className: 'be-badge' }, `今天回了 ${d.today} / ${d.perDay}`),
        d.pending > 0 && h('span', { className: 'be-badge brand' }, `${d.pending} 条等着处理`),
        d.reports > 0 && h('span', { className: 'be-badge' }, `${d.reports} 条评论通知待转达`),
        d.scans > 0 && h('span', { className: 'be-badge' }, `${d.scans} 个视频正在续读`),
        !d.ownerMid && h('span', { className: 'be-err' }, '还没设置主人 UID'),
        d.lastError && h('span', { className: 'be-err' }, `上次出错：${d.lastError}`)),
      h('div', { className: 'be-row' },
        h(Btn, { kind: 'primary', disabled: busy, onClick: now }, busy ? '看着呢…' : '现在看一次'),
        h('button', { type: 'button', className: 'be-link', onClick: () => go?.('act', 'settings') }, '去设置'))),
    h(Card, { title: '盯哪些投稿', aside: d ? `盯着 ${d.videos.filter((v) => v.watched).length} 个` : '', desc: '主人最近的投稿（半小时更新一次）。勾上的会被盯着；每个视频可以写一段「问答备忘」（比如安装方法、常见问题），她回答问题时照着它说。' },
      !d ? h('div', { className: 'be-empty' }, '加载中…')
        : !d.videos.length ? h('div', { className: 'be-empty' }, d.ownerMid ? '还没拉到主人的投稿：点「现在看一次」。' : '先在「互动 → 设置」里填主人的 B站 UID。')
          : h(ScrollList, { items: d.videos, empty: '' }, (v) => h(Entry, {
            key: v.bvid,
            title: h('label', { className: 'be-switch', style: { minWidth: 0 } }, h('input', { type: 'checkbox', role: 'switch', checked: v.watched, disabled: !v.owner, onChange: (e) => toggle(v.bvid, e.target.checked) }), h('span', { className: 'be-et' }, v.title || v.bvid)),
            status: v.watched ? ['盯着', 'ok'] : v.owner ? ['没盯', 'dim'] : ['不是主人的投稿', 'bad'],
            meta: [v.bvid, v.pubdate ? new Date(v.pubdate * 1000).toLocaleDateString() : '', v.manual ? '手动加的' : '', v.note ? '有问答备忘' : ''],
            actions: h(ActBtn, { key: 'n', onClick: () => setEditing(editing?.bvid === v.bvid ? null : { bvid: v.bvid, text: v.note }) }, editing?.bvid === v.bvid ? '收起' : '问答备忘'),
          }, editing?.bvid === v.bvid && h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
            h('textarea', { className: 'be-input', rows: 4, value: editing.text, placeholder: '比如：安装方法是 DSH 设置 → 插件 → 添加插件，填 dsh-bili-eyes；只在 Windows 上完整测过…', onChange: (e) => setEditing({ ...editing, text: Array.from(e.target.value).slice(0, 1000).join('') }) }),
            h('div', { className: 'be-row' }, h(Btn, { kind: 'primary', onClick: saveNote }, '保存'), h(Btn, { onClick: () => setEditing(null) }, '取消')))))),
    h(Card, { id: 'be-g-manual', title: '处理记录', desc: '每条评论归到了哪一类、她做了什么、为什么。收件箱里别人回复她的评论交给评论引擎时也记在这里。' },
      h('div', { className: 'be-tools' },
        h(Pick, { options: DECISION_SOURCES, value: f.source, onChange: set('source'), label: '来源' }),
        h(Pick, { options: DECISION_ACTIONS, value: f.action, onChange: set('action'), label: '结果' }),
        h(Seg, { options: RANGES, value: f.days, onChange: set('days'), small: true, label: '时间范围' })),
      h(ListBox, { st, empty: '这段时间没有处理过评论。' }, (x) => {
        const [l, c] = ENGINE_ACTION[x.action] ?? [x.action, ''];
        return h(Entry, {
          key: x.id, kind: [d?.cats?.[x.cat] ?? '—', x.cat === 'owner' ? 'pink' : x.cat === 'question' ? 'brand' : ''],
          title: h('span', { className: 'be-et', style: { fontSize: 13 } }, x.user?.name || `UID ${x.user?.mid ?? '?'}`),
          ctx: h(Ctx, { text: x.title && `《${x.title}》`, url: x.url }),
          status: [l, c], at: x.at,
          meta: [x.source === 'guard' ? '守评论区' : '收件箱', x.why, x.draft ? `草稿 #${x.draft}` : ''],
        }, x.text, (x.reply || x.draftText) && h('div', { className: 'be-q', style: { color: 'var(--t2)', fontSize: 13 } }, `${x.action === 'replied' ? '她回：' : '她想回：'}${x.reply || x.draftText}`));
      })));
}

export { GuardPanel };
