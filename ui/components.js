import { when } from './helpers.js';
import { Prim, React, h, useEffect, useState } from './host.js';

function Btn({ kind, onClick, disabled, children, title }) {
  if (Prim.Button && kind !== 'danger') {
    return h(Prim.Button, { variant: kind === 'primary' ? undefined : 'outline', size: 'sm', onClick, disabled, title }, children);
  }
  return h('button', { type: 'button', className: `be-btn ${kind ?? ''}`, onClick, disabled, title }, children);
}

// 危险操作：点一下变成「确认？」，3 秒内再点一次才执行
function ConfirmBtn({ label, confirmLabel, onConfirm, disabled, subtle }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return undefined; const t = setTimeout(() => setArmed(false), 3000); return () => clearTimeout(t); }, [armed]);
  return h('button', {
    type: 'button', className: `${subtle ? 'be-act' : 'be-btn'} danger${armed ? ' armed' : ''}`, disabled,
    onClick: () => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); },
  }, armed ? (confirmLabel ?? '再点一次确认') : label);
}

// 列表行里的小按钮（文字样式，不抢正文）
function ActBtn({ kind, onClick, disabled, children }) {
  return h('button', { type: 'button', className: `be-act ${kind ?? ''}`, onClick, disabled }, children);
}

// 列表里的一条，固定三层：
//   头：类型 · 对象（或者一个主标题）……右边：状态 时间
//   正文：她说的话 / 视频标题（quote = 她写的字，左边一道竖线）
//   脚：附加信息 · 用 · 点隔开……右边：操作
function Entry({ kind, ctx, title, tag, status, at, children, quote, muted, error, meta, actions }) {
  const m = (meta ?? []).filter(Boolean);
  const acts = (Array.isArray(actions) ? actions : [actions]).filter(Boolean);
  const body = (Array.isArray(children) ? children : [children]).filter((x) => x != null && x !== false && x !== '');
  return h('div', { className: 'be-entry' },
    h('div', { className: 'be-eh' },
      kind && h('span', { className: `be-kind ${kind[1] ?? ''}` }, kind[0]),
      title, ctx, tag && h('span', { className: 'be-tag' }, tag)),
    h('div', { className: 'be-es' },
      status && h('span', { className: `be-st ${status[1] || 'dim'}` }, status[0]),
      at && h('time', { title: new Date(at).toLocaleString() }, when(at))),
    body.length > 0 && h('div', { className: `be-eb${muted ? ' muted' : ''}` }, quote ? h('div', { className: 'be-q' }, body) : body),
    error && h('div', { className: 'be-enote' }, error),
    (m.length > 0 || acts.length > 0) && h('div', { className: 'be-ef' },
      m.length > 0 && h('div', { className: 'be-meta' }, m.map((x, i) => h('span', { key: i }, x))),
      acts.length > 0 && h('div', { className: 'be-acts' }, acts)));
}
// 头里的对象：有链接就是链接
function Ctx({ text, url, cls = 'be-ctx' }) {
  if (!text) return null;
  return url ? h('a', { className: cls, href: url, target: '_blank', rel: 'noreferrer', title: text }, text) : h('span', { className: cls, title: text }, text);
}
const bv = (bvid) => `https://www.bilibili.com/video/${bvid}`;

function Card({ title, aside, desc, children, id }) {
  return h('section', { className: 'be-card', id },
    (title || aside) && h('div', { className: 'be-card-h' }, title && h('h3', null, title), aside && h('span', null, aside)),
    desc && h('p', { className: 'be-desc' }, desc),
    children);
}

function Field({ label, hint, wide, children }) {
  return h('div', { className: `be-field${wide ? ' wide' : ''}` }, label && h('label', null, label), children, hint && h('small', null, hint));
}

function Loading({ state, children }) {
  if (state.error) return h('div', { className: 'be-card' }, h('p', { className: 'be-desc' }, `加载失败：${state.error}`), h('div', null, h(Btn, { onClick: state.reload }, '重试')));
  if (!state.data) return h('div', { className: 'be-empty' }, '加载中…');
  return children(state.data);
}

function Meter({ label, used, max }) {
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return h('div', { className: 'be-meter' },
    h('div', { className: 'be-meter-top' }, h('span', null, label), h('b', null, `${used} / ${max}`)),
    h('div', { className: 'be-bar', role: 'progressbar', 'aria-valuenow': used, 'aria-valuemax': max }, h('i', { className: pct >= 90 ? 'hot' : '', style: { width: `${pct}%` } })));
}

// ── 筛选、列表、子导航 ───────────────────────────────────────────────────
const RANGES = [['1', '今天'], ['7', '7 天'], ['30', '30 天'], ['0', '全部']];
function Seg({ options, value, onChange, small, label }) {
  return h('div', { className: `be-seg${small ? ' sm' : ''}`, role: 'group', 'aria-label': label },
    options.map(([v, l]) => h('button', { key: v, type: 'button', 'aria-pressed': value === v, onClick: () => onChange(v) }, l)));
}
function Pick({ options, value, onChange, label }) {
  return h('select', { className: 'be-select sm', value, 'aria-label': label, onChange: (e) => onChange(e.target.value) }, options.map(([v, l]) => h('option', { key: v, value: v }, l)));
}
// 固定高度、内部滚动的列表；底下写「显示 n / 共 t 条」，没显示完就能加载更多
function ListBox({ st, children, empty, unit = '条' }) {
  if (!st.data) return st.error ? h('div', { className: 'be-no' }, `加载失败：${st.error}`) : h('div', { className: 'be-empty' }, '加载中…');
  const { items, total } = st.data;
  if (!items.length) return h('div', { className: 'be-empty' }, empty);
  return h(React.Fragment, null,
    h('div', { className: 'be-scroll' }, h('div', { className: 'be-hist' }, items.map(children))),
    h('div', { className: 'be-foot' },
      h('span', null, items.length < total ? `显示 ${items.length} / 共 ${total} ${unit}` : `共 ${total} ${unit}`),
      items.length < total && h(Btn, { disabled: st.loading, onClick: st.more }, st.loading ? '加载中…' : '加载更多')));
}
// 不分页的短列表（几十条以内），也放进固定高度的框里
function ScrollList({ items, children, empty }) {
  if (!items.length) return h('div', { className: 'be-empty' }, empty);
  return h('div', { className: 'be-scroll' }, h('div', { className: 'be-hist' }, items.map(children)));
}

function Elapsed({ since }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  return h('span', { className: 'be-faint' }, `已经 ${Math.floor((now - since) / 1000)} 秒`);
}

export { ActBtn, Btn, Card, ConfirmBtn, Ctx, Elapsed, Entry, Field, ListBox, Loading, Meter, Pick, RANGES, ScrollList, Seg, bv };
