import { useRefreshOnShow, useView } from './api.js';
import { Btn, Card, Loading, Meter, RANGES, Seg } from './components.js';
import { React, h, useState } from './host.js';
import { amount, sourceNames } from './labels.js';

// 费用明细与概览采用同一口径。未配置价格的部分不作为零费用展示。

const money = (n) => n == null ? '—' : '¥' + n.toLocaleString('zh-CN', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const ratio = (n, total) => total ? (100 * n / total).toFixed(1) + '%' : '—';
function Trend({ rows }) {
  const [metric, setMetric] = useState('tokens');
  const [date, setDate] = useState('');
  const focus = rows.find(([k]) => k === date) ?? rows.at(-1);
  const value = (r) => metric === 'cost' ? r.cost : r.input + r.output;
  const max = Math.max(1e-8, ...rows.map(([, r]) => value(r) ?? 0));
  const detail = ([k, r]) => k.slice(5) + ' · ' + amount(r.input + r.output) + ' Token · ' + (r.cost == null ? (r.calls ? '未定价' : '暂无调用') : money(r.cost) + (r.unpriced ? '（部分）' : ''));
  return h(Card, { title: '每日趋势', aside: h(Seg, { options: [['tokens', 'Token'], ['cost', '费用']], value: metric, onChange: setMetric, small: true, label: '趋势指标' }) },
    h('div', { className: 'be-trend-value' }, detail(focus)),
    h('div', { className: 'be-bars' }, rows.map(([k, r]) => h('button', { key: k, type: 'button', 'aria-label': detail([k, r]),
      'aria-pressed': k === focus[0], onFocus: () => setDate(k), onClick: () => setDate(k), onMouseEnter: () => setDate(k) },
      h('i', { style: { height: value(r) ? Math.max(2, 100 * value(r) / max) + '%' : '0' } })))),
    h('div', { className: 'be-model-row be-faint' }, h('span', null, rows[0][0].slice(5)), h('span', null, '今天')));
}

function Breakdown({ data }) {
  const [mode, setMode] = useState('source');
  const rows = mode === 'model' ? [...data.models] : mode === 'day' ? [...data.daily].reverse() : Object.entries(data.sources);
  const label = { model: '模型', day: '日期', source: '来源' }[mode];
  if (mode !== 'day') rows.sort((a, b) => (b[1].input + b[1].output) - (a[1].input + a[1].output));
  return h(Card, { title: '费用明细', aside: h(Seg, { options: [['source', '按来源'], ['model', '按模型'], ['day', '按日期']], value: mode, onChange: setMode, small: true, label: '费用分组' }) },
    h('div', { className: 'be-bill-scroll', tabIndex: 0, 'aria-label': '费用明细表' },
      h('table', { className: 'be-bill-table' },
        h('thead', null, h('tr', null, [label, '调用', '输入', '缓存读取', '输出', '异常', '费用估算'].map((key) => h('th', { key, scope: 'col' }, key)))),
        h('tbody', null, rows.map(([key, r]) => h('tr', { key },
          h('th', { scope: 'row' }, (mode === 'source' && sourceNames[key]) || key),
          h('td', null, amount(r.calls)), h('td', null, amount(r.input)), h('td', null, amount(r.cached)),
          h('td', null, amount(r.output)), h('td', null, amount(r.errors)),
          h('td', null, r.cost == null && r.calls ? '未定价' : money(r.cost), r.cost != null && r.unpriced > 0 && ' *')))))),
    h('span', { className: 'be-faint' }, '缓存读取已包含在输入中。费用按当前单价回算，缓存写入按普通输入计价。', data.unpriced > 0 && ' * 仅含已定价部分。'));
}

function Billing({ active, go }) {
  const st = useView('billing');
  useRefreshOnShow(active, st.reload);
  const [period, setPeriod] = useState('7');
  return h(Loading, { state: st }, ({ report }) => {
    if (report.error) return h(Card, { title: '模型用量' }, h('div', { className: 'be-err' }, report.error), h(Btn, { onClick: st.reload }, '重试'));
    const d = report.periods.find((p) => p.days === Number(period));
    const today = report.periods[0];
    const stat = (name, value) => h('div', null, h('span', { className: 'be-faint' }, name), h('b', null, value));
    return h(React.Fragment, null,
      h(Card, { title: '用量与费用', aside: h(Seg, { options: RANGES.slice(0, 3), value: period, onChange: setPeriod, small: true, label: '统计周期' }) },
        h('div', { className: 'be-usage-grid be-fees' },
          stat(d.unpriced && d.cost != null ? '已定价部分' : '费用估算', money(d.cost)),
          stat('总 Token', amount(d.total)), stat('模型调用', amount(d.calls) + ' 次'), stat('缓存读取占输入', ratio(d.cached, d.input))),
        report.warning && h('div', { className: 'be-err' }, report.warning),
        d.unpriced > 0 && h('div', { className: 'be-unpriced' }, `${d.unpriced} 次调用未纳入估算 · 缺少单价的模型：${d.unpricedModels.join('、')}`),
        h('div', { className: 'be-tools' },
          h('span', { className: 'be-faint' }, '仅含插件直接调用，不含主会话、附件和语音识别。', d.estimated > 0 && ` ${d.estimated} 次用量含估算值。`),
          h('span', { className: 'sp' }), h('button', { type: 'button', className: 'be-link', onClick: st.reload }, '刷新'),
          h('button', { type: 'button', className: 'be-link', onClick: () => go('settings', 'budget', 'budget') }, '设置预算与单价'))),
      (report.dailyTokens > 0 || report.autoSurfDailyTokens > 0) && h(Card, { title: '今日预算' },
        report.dailyTokens > 0 && h(Meter, { label: '插件总用量', used: today.total, max: report.dailyTokens }),
        report.autoSurfDailyTokens > 0 && h(Meter, { label: '自己逛', used: today.auto, max: report.autoSurfDailyTokens })),
      d.calls ? h(React.Fragment, null, d.days > 1 && h(Trend, { key: period, rows: d.daily }), h(Breakdown, { data: d }))
        : h(Card, { title: '暂无模型调用', desc: '这个周期还没有用量记录。冲浪、守评论区或收件箱调用模型后，明细会显示在这里。' }));
  });
}

export { Billing };
