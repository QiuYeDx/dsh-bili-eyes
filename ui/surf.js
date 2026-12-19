import { api, useRefreshOnShow, useView } from './api.js';
import { Btn, Card, Ctx, Elapsed, Entry, Loading, ScrollList, Seg, bv } from './components.js';
import { ConfigGroups } from './forms.js';
import { fmtDur, fmtMs, fmtNum } from './helpers.js';
import { React, h, useEffect, useState } from './host.js';
import { tokenLine } from './labels.js';
import { SubPages } from './navigation.js';

// ── 冲浪 ─────────────────────────────────────────────────────────────────
const FEEDS = [['recommend', '首页推荐'], ['hot', '热门'], ['rank', '排行'], ['following', '关注'], ['favorites', '她的收藏'], ['up', 'UP 主']];

function FeedPanel() {
  const [src, setSrc] = useState('recommend');
  const [up, setUp] = useState('');
  const [list, setList] = useState(null);       // {loading, items, title, error}
  const load = (source = src) => {
    if (source === 'up' && !up.trim()) { setList(null); return; }
    setList({ loading: true });
    api.post('feed', { source, up }).then((r) => setList({ items: r.items, title: r.title }), (e) => setList({ error: e.message }));
  };
  useEffect(() => { load('recommend'); }, []);
  return h(Card, { title: '刷列表', aside: list?.title ?? '', desc: '她用 bili_feed 看到的就是这些。登录后「首页推荐」按这个账号的口味推，逛得越多越准。' },
    h('div', { className: 'be-tools' },
      h(Seg, { options: FEEDS, value: src, onChange: (id) => { setSrc(id); if (id !== 'up') load(id); else setList(null); }, label: '列表' }),
      src === 'up' && h('input', { className: 'be-input be-grow', value: up, placeholder: 'UP 主昵称或 UID', onChange: (e) => setUp(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') load('up'); } }),
      h(Btn, { onClick: () => load() }, src === 'up' ? '看投稿' : '换一批')),
    list?.loading && h('div', { className: 'be-empty' }, h('span', { className: 'be-spin', style: { marginRight: 8 } }), '加载中…'),
    list?.error && h('div', { className: 'be-no' }, list.error),
    list?.items && h(ScrollList, { items: list.items, empty: src === 'up' ? '这个 UP 主最近没有投稿' : '是空的' }, (x) => h(Entry, {
      key: x.bvid, title: h(Ctx, { text: x.title, url: bv(x.bvid), cls: 'be-et' }), status: x.seconds && [fmtDur(x.seconds), 'dim'],
      meta: [x.author, `播放 ${fmtNum(x.play)}`, x.pubdate && new Date(x.pubdate * 1000).toLocaleDateString()],
    })));
}

function SurfOncePanel() {
  const [dir, setDir] = useState('');
  const [run, setRun] = useState(null);
  const [res, setRes] = useState(null);
  const go = () => {
    setRes(null); setRun({ since: Date.now() });
    api.post('surf', { direction: dir }).then(setRes, (e) => setRes({ error: e.message })).finally(() => setRun(null));
  };
  return h(Card, { title: '逛一圈', desc: '和她调用 bili_surf 一样。「顺着逛」时模型自己搜、打开视频、看评论和 UP 主的其他投稿，最后挑几条；「固定流程」是找候选 → 挑几条 → 快速看 → 总结。本地预览没有模型，只能按播放量挑。' },
    h('div', { className: 'be-row' },
      h('input', { className: 'be-input be-grow', value: dir, maxLength: 50, placeholder: '方向（可选），比如：游戏剧情、冷门科普', onChange: (e) => setDir(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter' && !run) go(); } }),
      h(Btn, { kind: 'primary', disabled: Boolean(run), onClick: go }, run ? '逛着呢…' : '逛一圈'),
      run && h(Elapsed, { since: run.since })),
    res && (res.error
      ? h('div', { className: 'be-no' }, res.error)
      : h(React.Fragment, null,
        h('div', { className: 'be-faint' }, `${fmtMs(res.ms)} · ${res.mode === 'explore' ? `顺着逛了 ${res.steps} 步，路线记在「路线」里` : res.model ? '固定流程，用了模型挑选和总结' : '没用模型（按播放量挑，材料直接截取）'}`),
        res.tokens && h('div', { className: 'be-faint' }, tokenLine(res.tokens)),
        h('pre', { className: 'be-pre' }, res.text))));
}

const RUN_CLS = { sent: 'ok', ok: 'ok', draft: 'brand', failed: 'bad', hidden: 'bad', 'no-owner': 'bad', 'no-gate': 'bad' };
const RUN_STATUS = { sent: '已发', draft: '起草（等同意）', refused: '没发', failed: '失败', hidden: '仅自己可见', ok: '已转达', 'no-owner': '没设主人 UID', 'no-gate': '没接门卫' };
const acted = (r) => Boolean(r.comments.length || r.recommend || r.likes?.length || r.favs?.length || r.post);
function AutoSurfPanel({ toast, active, go }) {
  const st = useView('autosurf');
  useRefreshOnShow(active, st.reload);
  const [run, setRun] = useState(null);
  const now = () => {
    setRun({ since: Date.now() });
    api.post('autoSurfNow').then((r) => toast(r.run.ok ? `逛完了：挑了 ${r.run.picks.length} 条` : `没成功：${r.run.error}`, !r.run.ok), (e) => toast(e.message, true)).finally(() => { setRun(null); st.reload(); });
  };
  return h(Card, { title: '自己逛', desc: '插件按时间表自己去逛，逛完看情况评论、点赞、收藏（开了的话偶尔发条动态），把最想推荐的告诉主人。这些照样受「互动」里的权限表和额度管；「先问主人」起的草稿会经门卫问主人一句。' },
    h(Loading, { state: st }, (d) => h(React.Fragment, null,
      d.on
        ? h('div', { className: 'be-row' }, h('span', null, '今天的计划：'), d.slots.length ? d.slots.map((t) => h('span', { key: t, className: `be-badge ${d.done.includes(t) ? 'ok' : ''}` }, `${new Date(t).toTimeString().slice(0, 5)}${d.done.includes(t) ? ' ✓' : ''}`)) : h('span', { className: 'be-faint' }, d.planned ? '今天的时间段已经过了，明天再逛' : '等待调度器生成计划'))
        : h('div', { className: 'be-row' }, h('span', { className: 'be-faint' }, '没开。'), h('button', { type: 'button', className: 'be-link', onClick: () => go('surf', 'settings') }, '去设置里打开')),
      h('div', { className: 'be-row' }, h(Btn, { disabled: Boolean(run) || d.paused, onClick: now }, d.paused ? '调度已暂停' : run ? '逛着呢…' : '现在逛一次'), run && h(Elapsed, { since: run.since }), h('span', { className: 'be-faint' }, '不占今天的次数；会真的评论、点赞、收藏、推荐')),
      h(ScrollList, { items: d.runs, empty: '还没自己逛过。' }, (r) => h(Entry, {
        key: r.at, kind: [r.reason === 'manual' ? '手动逛' : '到点逛', 'pink'],
        ctx: r.ok && h('span', { className: 'be-ctx' }, `挑了 ${r.picks.length} 条${r.steps ? ` · ${r.steps} 步` : ''}`),
        status: r.ok ? (acted(r) ? null : ['没出手', 'dim']) : ['失败', 'bad'], at: r.at, error: r.error,
      },
      r.tokens && h('div', { className: 'be-faint' }, tokenLine(r.tokens)),
      r.comments.map((c) => h(RunStep, { key: c.bvid, label: '评论', title: c.title, bvid: c.bvid, status: RUN_STATUS[c.status] ?? c.status, cls: RUN_CLS[c.status] }, c.text)),
      (r.likes ?? []).map((c) => h(RunStep, { key: `l${c.bvid}`, label: '点赞', title: c.title, bvid: c.bvid, status: RUN_STATUS[c.status] ?? c.status, cls: RUN_CLS[c.status] }, c.status === 'sent' || c.status === 'draft' ? '' : c.result)),
      (r.favs ?? []).map((c) => h(RunStep, { key: `f${c.bvid}`, label: '收藏', title: c.title, bvid: c.bvid, status: RUN_STATUS[c.status] ?? c.status, cls: RUN_CLS[c.status] }, c.status === 'sent' || c.status === 'draft' ? c.why : c.result)),
      r.post && h(RunStep, { label: '动态', title: r.post.title, bvid: r.post.bvid, status: RUN_STATUS[r.post.status] ?? r.post.status, cls: RUN_CLS[r.post.status] }, r.post.text),
      r.drafts && h('div', { className: 'be-faint' }, `「先问主人」的草稿 ${r.drafts.ids.map((id) => `#${id}`).join('、')}：${{ ok: '已经转达给主人', failed: '转达失败', 'no-gate': '没接门卫' }[r.drafts.notify] ?? r.drafts.notify}，也可以在「互动 → 待同意」里点。`),
      r.recommend && h(RunStep, { label: '推荐', title: r.recommend.title, bvid: r.recommend.bvid, status: Object.entries(r.recommend.ways).map(([k, v]) => `${{ notify: '门卫', comment: '评论 @', dm: '私信' }[k]} ${RUN_STATUS[v] ?? v}`).join(' · '), cls: wayCls(Object.values(r.recommend.ways)) }, r.recommend.why),
      r.ok && !acted(r) && r.picks.length > 0 && h('div', { className: 'be-faint' }, `逛到：${r.picks.map((p) => `《${p.title}》`).join('、')}`))))));
}
// 推荐有几种方式：全成了绿，有失败红，其余（比如没开的方式没发）灰
const wayCls = (vs) => (vs.some((v) => RUN_CLS[v] === 'bad') ? 'bad' : vs.length && vs.every((v) => RUN_CLS[v] === 'ok') ? 'ok' : '');
// 自己逛一次里的一步：评论了什么 / 推荐了什么
function RunStep({ label, title, bvid, status, cls, children }) {
  return h('div', { className: 'be-sube' },
    h('div', { className: 'be-eh' }, h('span', { className: 'be-kind' }, label), h(Ctx, { text: title && `《${title}》`, url: bvid && bv(bvid) }), status && h('span', { className: `be-st ${cls || 'dim'}`, style: { marginLeft: 'auto', whiteSpace: 'nowrap', fontSize: 12 } }, status)),
    children && h('div', { className: 'be-q' }, children));
}

function TrailsPanel({ active }) {
  const st = useView('trails');
  useRefreshOnShow(active, st.reload);
  return h(Card, { title: '路线', desc: '「顺着逛」每一圈是怎么点过去的（最近 20 圈），✓ 是最后挑中的。' },
    h(Loading, { state: st }, (d) => h(ScrollList, { items: d.trails, empty: '还没有顺着逛过。' }, (t) => h(Entry, {
      key: t.at, kind: [t.direction || '随便逛', ''], status: [`挑中 ${t.picks.length} 条`, t.picks.length ? 'ok' : 'dim'], at: t.at,
      meta: [`${t.steps.length} 步`, tokenLine(t.tokens ?? {}), t.model],
    },
    h('div', { className: 'be-faint', style: { fontSize: 12.5, lineHeight: 1.7 } }, t.steps.join(' → ') || '（没走动）'),
    t.picks.map((p) => h('div', { key: p.bvid }, h('span', { style: { color: 'var(--ok)', marginRight: 6 } }, '✓'), h('a', { href: bv(p.bvid), target: '_blank', rel: 'noreferrer' }, p.title))),
    t.route && h('div', { className: 'be-faint' }, t.route)))));
}

function SurfSettings({ toast }) {
  return h(ConfigGroups, { groups: [['surf', '怎么逛', '口味、用哪个模型、一圈几条、顺着逛的上限。'], ['autosurf', '自己逛', '什么时候逛、每天几次、要不要评论、怎么推荐给主人。']], toast, footer: true });
}

function SurfPage({ toast, active, sub, setSub, go }) {
  return h(SubPages, { items: [['feed', '刷列表', FeedPanel], ['once', '逛一圈', SurfOncePanel], ['auto', '自己逛', AutoSurfPanel], ['trails', '路线', TrailsPanel], ['settings', '设置', SurfSettings]], sub, setSub, active, props: { toast, go } });
}

export { SurfPage };
