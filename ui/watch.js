import { api, usePaged, useRefreshOnShow, useView } from './api.js';
import { Btn, Card, ConfirmBtn, Ctx, Elapsed, Entry, Field, ListBox, Pick, RANGES, Seg, bv } from './components.js';
import { ConfigGroups } from './forms.js';
import { fmtDur, fmtMs, fmtNum, parseTime, videoUrl } from './helpers.js';
import { React, h, useState } from './host.js';
import { KIND, SOURCE, askText, tokenLine } from './labels.js';
import { SubPages } from './navigation.js';

function boardLabel(meta) {
  if (!meta?.boardMode) return '';
  return [meta.boardMode === 'text' ? '文字高清' : '标准分镜', meta.frames + ' 格',
    meta.pixels && (meta.pixels / 10000).toFixed(1) + ' 万像素'].filter(Boolean).join(' · ');
}

function HistoryRow({ e }) {
  const [label, cls] = KIND[e.kind] ?? [e.kind, ''];
  const url = videoUrl(e);
  const meta = [];
  if (['find', 'feed', 'surf', 'comments'].includes(e.kind)) { if (e.ok) meta.push(`${e.results} ${{ surf: '条挑中', comments: '条评论' }[e.kind] ?? '个结果'}`); }
  else if (e.ok) {
    if (e.duration) meta.push(e.to != null || e.from ? `${fmtDur(e.from || 0)}–${fmtDur(e.to ?? e.duration)} / ${fmtDur(e.duration)}` : fmtDur(e.duration));
    if (e.boardMode) meta.push(boardLabel(e));
    if (e.sheets) meta.push(`${e.sheets} 张图`);
    if (e.via) meta.push(e.via);
  }
  if (e.ms != null && !e.skipped) meta.push(fmtMs(e.ms));
  if (e.cached) meta.push(e.shared ? '合并了相同任务' : '用了缓存');
  if (e.tokens) meta.push(tokenLine(e.tokens));
  if (e.ask) meta.push(askText(e.ask));
  const status = !e.ok ? ['失败', 'bad'] : e.skipped ? [e.kind === 'surf' ? '没逛' : '没看', 'dim'] : e.ask?.level === 'brief' || e.brief ? [e.kind === 'surf' ? '快速逛' : '只看简介', 'dim'] : null;
  return h(Entry, {
    kind: [label, cls], ctx: SOURCE[e.source] && h('span', { className: 'be-ctx' }, SOURCE[e.source]),
    status, at: e.at, error: !e.ok && e.error, meta,
  },
  url ? h('a', { href: url, target: '_blank', rel: 'noreferrer' }, e.title || e.bvid) : (e.title || '—'),
  e.ok && e.note && h('div', { className: 'be-faint' }, e.note));
}

const HIST_KINDS = [['', '全部类型'], ['look', '看'], ['zoom', '放大'], ['find', '搜'], ['feed', '刷列表'], ['surf', '逛一圈'], ['comments', '评论区'], ['file', '本机视频']];
const HIST_SOURCES = [['', '全部来源'], ['tool', '她'], ['ui', '设置页'], ['plugin', '插件'], ['auto', '自己逛'], ['cli', '命令行']];
const HIST_ASKERS = [['', '谁叫的都算'], ['owner', '主人叫的'], ['friend', '熟人叫的'], ['other', '别人叫的'], ['unknown', '说不清的']];
function WatchLog({ toast, active }) {
  const [f, setF] = useState({ kind: '', source: '', asker: '', days: '7' });
  const st = usePaged('history', f);
  useRefreshOnShow(active, st.reload);
  const set = (k) => (v) => setF({ ...f, [k]: v });
  return h(Card, { title: '记录', desc: '她和试看用过的看视频、搜索、刷列表、逛一圈。只记标题、BV 号和用时。' },
    h('div', { className: 'be-tools' },
      h(Pick, { options: HIST_KINDS, value: f.kind, onChange: set('kind'), label: '类型' }),
      h(Pick, { options: HIST_SOURCES, value: f.source, onChange: set('source'), label: '来源' }),
      h(Pick, { options: HIST_ASKERS, value: f.asker, onChange: set('asker'), label: '谁叫的' }),
      h(Seg, { options: RANGES, value: f.days, onChange: set('days'), small: true, label: '时间范围' }),
      h('span', { className: 'sp' }),
      h(ConfirmBtn, { label: '清空记录', confirmLabel: '确认清空？', onConfirm: () => api.post('clearHistory').then(() => { toast('记录已清空'); st.reload(); }, (e) => toast(e.message, true)) })),
    h(ListBox, { st, empty: '这段时间没有记录。' }, (e, i) => h(HistoryRow, { key: `${e.at}-${i}`, e })));
}

// 谁叫的：认人靠门卫给的消息记录，先说清现在的门卫能不能认
function AskGateNote({ active }) {
  const st = useView('askGate');
  useRefreshOnShow(active, st.reload);
  const d = st.data;
  if (!d) return null;
  const text = d.supports
    ? `✓ 现在的门卫（${d.name || d.kind}）能认出群里是谁发的视频、谁叫她看的。`
    : d.kind === 'builtin'
      ? '现在用的是内置门卫，认不出 QQ 群里是谁叫的：桥接会话一律算「说不清」，DSH 本机窗口算主人。用 dsh-qq 接 QQ 的，到「收件箱 → 设置 → 门卫」把门卫来源选成 dsh-qq。'
      : `现在的门卫（${d.name || d.kind}，协议 v${d.protocol}）不支持认人（recentMessages），群里一律算「说不清」，主人私聊照常算主人。`;
  return h('div', { className: d.supports ? 'be-ok' : 'be-no', style: { marginBottom: 12 } }, text);
}
function AskPanel({ toast, active }) {
  return h(React.Fragment, null,
    h(AskGateNote, { active }),
    h(ConfigGroups, { groups: [['ask', '谁叫的', '群里谁发的视频、谁叫她看、谁叫她逛，按这张表定看不看、怎么看。是谁由插件按 QQ 消息记录判断：谁发了这个视频、谁引用回复它并 @ 她；几个人都沾边时按最宽的算。只管她自己调用的；设置页试看、自己逛不受影响。']], toast, footer: true }));
}

function WatchPage({ toast, active, sub, setSub }) {
  return h(SubPages, { items: [['try', '试看', Try], ['log', '记录', WatchLog], ['who', '谁叫的', AskPanel]], sub, setSub, active, props: { toast } });
}

// ── 试看 ─────────────────────────────────────────────────────────────────
const ORDERS = [['relevance', '综合'], ['views', '最多播放'], ['newest', '最新'], ['danmaku', '最多弹幕'], ['favorites', '最多收藏']];
const DURATIONS = [['any', '不限时长'], ['short', '10 分钟内'], ['medium', '10~30 分钟'], ['long', '30~60 分钟'], ['xlong', '1 小时以上']];

function Sheet({ src, i }) {
  const [full, setFull] = useState(false);
  return h('img', { src, alt: `分镜图 ${i + 1}`, className: full ? 'full' : '', style: full ? null : { maxHeight: 420, objectFit: 'contain' }, onClick: () => setFull(!full), title: full ? '点击收起' : '点击看原尺寸' });
}

function Try({ toast }) {
  const [mode, setMode] = useState('look');
  const [f, setF] = useState({ url: '', from: '', to: '', detail: 'med', boardMode: '', cells: 6, query: '', order: 'relevance', duration: 'any', limit: 6 });
  const [run, setRun] = useState(null);   // {since}
  const [res, setRes] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const go = () => {
    const body = { mode };
    if (mode === 'find') Object.assign(body, { query: f.query, order: f.order, duration: f.duration, limit: Number(f.limit) || 6 });
    else {
      const from = parseTime(f.from); const to = parseTime(f.to);
      if (Number.isNaN(from) || Number.isNaN(to)) { toast('起止时间写成秒数或 1:23 这样', true); return; }
      if (mode === 'look' && f.boardMode) body.boardMode = f.boardMode;
      Object.assign(body, { url: f.url, from, to, detail: f.detail, cells: Number(f.cells) || 6 });
    }
    setRes(null); setRun({ since: Date.now(), mode });
    api.post('try', body).then((r) => setRes({ ...r, mode }), (e) => setRes({ error: e.message, mode })).finally(() => setRun(null));
  };
  const ready = mode === 'find' ? f.query.trim() : f.url.trim() && (mode !== 'zoom' || (String(f.from).trim() && String(f.to).trim()));
  return h(React.Fragment, null,
    h(Card, { title: '试看', desc: '和她调用工具走同一套流程，结果就是她拿到的样子（分镜图 + 文字素材）。会计入每小时限额，也会写进缓存。' },
      h('div', { className: 'be-seg', role: 'group' }, [['look', '看视频'], ['zoom', '放大看几秒'], ['find', '搜视频']].map(([id, label]) => h('button', { key: id, type: 'button', 'aria-pressed': mode === id, onClick: () => setMode(id) }, label))),
      mode === 'find'
        ? h('div', { className: 'be-fields' },
          h(Field, { label: '关键词', wide: true }, h('input', { className: 'be-input', value: f.query, maxLength: 50, placeholder: '比如：三国演义 名场面', onChange: set('query'), onKeyDown: (e) => { if (e.key === 'Enter' && ready && !run) go(); } })),
          h(Field, { label: '排序' }, h('select', { className: 'be-select', value: f.order, onChange: set('order') }, ORDERS.map(([v, l]) => h('option', { key: v, value: v }, l)))),
          h(Field, { label: '时长' }, h('select', { className: 'be-select', value: f.duration, onChange: set('duration') }, DURATIONS.map(([v, l]) => h('option', { key: v, value: v }, l)))))
        : h('div', { className: 'be-fields' },
          h(Field, { label: '视频', wide: true, hint: 'B站链接、b23.tv 短链、BV 号，或整段分享文字' }, h('input', { className: 'be-input', value: f.url, placeholder: 'https://www.bilibili.com/video/BV… 或 BV…', onChange: set('url'), onKeyDown: (e) => { if (e.key === 'Enter' && ready && !run) go(); } })),
          h(Field, { label: mode === 'zoom' ? '起点' : '起点（可选）', hint: '秒数，或 1:23 这样' }, h('input', { className: 'be-input', value: f.from, placeholder: mode === 'zoom' ? '比如 1:05' : '从头开始', onChange: set('from') })),
          h(Field, { label: mode === 'zoom' ? '终点' : '终点（可选）', hint: mode === 'zoom' ? '和起点相差不超过 60 秒' : '不填 = 看到结尾（2 小时以内看完整）' }, h('input', { className: 'be-input', value: f.to, placeholder: mode === 'zoom' ? '比如 1:15' : '看到结尾', onChange: set('to') })),
          mode === 'look' && h(Field, { label: '本次分镜', hint: '仅本次试看，高清图可能增加图片用量' },
            h('select', { className: 'be-select', 'aria-label': '本次分镜', value: f.boardMode, onChange: set('boardMode') },
              h('option', { value: '' }, '沿用设置'), h('option', { value: 'standard' }, '标准'),
              h('option', { value: 'auto' }, '自动识别文字类标题'), h('option', { value: 'text' }, '文字高清'))),
          mode === 'look'
            ? h(Field, { label: '每格台词' }, h('select', { className: 'be-select', value: f.detail, onChange: set('detail') }, h('option', { value: 'med' }, '默认长度'), h('option', { value: 'low' }, '短一些')))
            : h(Field, { label: '格子数', hint: '1~9，越少每格越大' }, h('input', { className: 'be-input', type: 'number', min: 1, max: 9, value: f.cells, onChange: set('cells') }))),
      h('div', { className: 'be-row' },
        h(Btn, { kind: 'primary', disabled: !ready || Boolean(run), onClick: go }, run ? (mode === 'find' ? '搜索中…' : '正在看…') : (mode === 'find' ? '搜索' : '开始看')),
        run && h(React.Fragment, null, h('span', { className: 'be-spin' }), h(Elapsed, { since: run.since }), run.mode !== 'find' && h('span', { className: 'be-faint' }, '长视频可能要一两分钟')))),
    res && (res.error
      ? h(Card, { title: '没成功' }, h('div', { className: 'be-no' }, res.error))
      : h(Card, {
        title: res.mode === 'find' ? '搜索结果' : (res.meta?.title || '结果'),
        aside: [fmtMs(res.ms), boardLabel(res.meta), res.meta?.via, res.cached ? '来自缓存' : '', res.images.length ? `${res.images.length} 张分镜图` : '', `文字 ${res.text.length} 字`].filter(Boolean).join(' · '),
      },
      res.mode === 'find' && res.items?.length
        ? h('div', { className: 'be-hist' }, res.items.map((x) => h(Entry, {
          key: x.bvid, title: h(Ctx, { text: x.title, url: bv(x.bvid), cls: 'be-et' }), status: x.seconds && [fmtDur(x.seconds), 'dim'],
          meta: [x.author, `播放 ${fmtNum(x.play)}`, `弹幕 ${fmtNum(x.danmaku)}`, x.pubdate && new Date(x.pubdate * 1000).toLocaleDateString()],
        })))
        : null,
      res.images.length > 0 && h('div', { className: 'be-sheets' }, res.images.map((src, i) => h(Sheet, { key: i, src, i }))),
      h('div', { className: 'be-row', style: { justifyContent: 'space-between' } },
        h('span', { className: 'be-faint' }, res.mode === 'find' ? '她拿到的文字：' : '图下面是她拿到的文字：'),
        h(Btn, { onClick: () => navigator.clipboard?.writeText(res.text).then(() => toast('已复制'), () => toast('复制失败', true)) }, '复制文字')),
      h('pre', { className: 'be-pre' }, res.text))));
}

export { WatchPage };
