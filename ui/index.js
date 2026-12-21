import { VersionBadge } from './about.js';
import { Billing } from './billing.js';
import { Btn } from './components.js';
import { React, h, useCallback, useEffect, useRef, useState } from './host.js';
import { InboxPage } from './inbox.js';
import { InteractPage } from './interactions.js';
import { Overview } from './overview.js';
import { SettingsPage } from './settings.js';
import { SurfPage } from './surf.js';
import { TaskCenter } from './tasks.js';
import { Downloads } from './archive.js';
import { WatchPage } from './watch.js';

import CSS from './style.css';
if (typeof document !== 'undefined' && !document.getElementById('dsh-bili-eyes-style')) {
  const s = document.createElement('style');
  s.id = 'dsh-bili-eyes-style';
  s.textContent = CSS;
  document.head.appendChild(s);
}

// ── 页面 ─────────────────────────────────────────────────────────────────
// 一个页签出错只坏这一页，别的页签照常能用
class PageBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return h('div', { className: 'be-card' }, h('p', { className: 'be-desc' }, `这一页出错了：${this.state.error.message}`), h('div', null, h(Btn, { onClick: () => this.setState({ error: null }) }, '重试')));
  }
}
const TABS = [['overview', '概览', Overview], ['tasks', '任务中心', TaskCenter], ['downloads', '下载记录', Downloads], ['billing', '用量与费用', Billing], ['watch', '看视频', WatchPage], ['surf', '冲浪', SurfPage], ['inbox', '收件箱', InboxPage], ['act', '互动', InteractPage], ['settings', '设置', SettingsPage]];
const stored = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
function BiliEyes() {
  const [tab, setTab] = useState(() => { const t = stored('dsh-bili-eyes:tab', 'overview'); return TABS.some((x) => x[0] === t) ? t : 'overview'; });
  const [subs, setSubs] = useState(() => { try { return JSON.parse(stored('dsh-bili-eyes:subs', '{}')) || {}; } catch { return {}; } });
  const [msg, setMsg] = useState(null);
  const toast = useCallback((text, bad = false) => setMsg({ text, bad, at: Date.now() }), []);
  useEffect(() => { if (!msg) return undefined; const t = setTimeout(() => setMsg(null), msg.bad ? 6000 : 2500); return () => clearTimeout(t); }, [msg]);
  useEffect(() => { try { localStorage.setItem('dsh-bili-eyes:tab', tab); localStorage.setItem('dsh-bili-eyes:subs', JSON.stringify(subs)); } catch { /* 忽略 */ } }, [tab, subs]);
  const visited = useRef(new Set([tab]));
  const [jump, setJump] = useState(null);
  const go = useCallback((t, s, group) => {
    visited.current.add(t);
    setTab(t);
    if (s) setSubs((x) => ({ ...x, [t]: s }));
    setJump(group ? { t, group } : null);
  }, []);
  useEffect(() => {
    const button = rootRef.current?.querySelector('.be-tab[aria-selected=true]');
    if (button) {
      const nav = button.parentElement;
      const b = button.getBoundingClientRect(), n = nav.getBoundingClientRect();
      if (b.left < n.left || b.right > n.right) nav.scrollLeft += b.left - n.left - 8;
      if (rootRef.current.getBoundingClientRect().top < -100) rootRef.current.scrollIntoView({ block: 'start' });
    }
  }, [tab]);
  useEffect(() => {
    if (!jump || jump.t !== tab) return;
    let target;
    const find = () => {
      target = rootRef.current?.querySelector('#be-g-' + jump.group);
      if (!target || !target.getClientRects().length) return;
      observer.disconnect();
      target.scrollIntoView({ block: 'start' });
      target.classList.add('be-target');
      target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
      setTimeout(() => target.classList.remove('be-target'), 1700);
    };
    const observer = new MutationObserver(find);
    observer.observe(rootRef.current, { childList: true, subtree: true });
    find();
    const timer = setTimeout(() => observer.disconnect(), 8000);
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, [tab, jump]);
  const rootRef = useRef(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return undefined;
    const opaque = (c) => /^rgb\(/.test(c) || (/^rgba\(/.test(c) && Number(c.split(',')[3]?.replace(')', '')) >= 1) || (/^color\(/.test(c) && !c.includes('/'));
    const paint = () => {
      for (let n = el.parentElement; n; n = n.parentElement) {
        const c = getComputedStyle(n).backgroundColor;
        if (opaque(c)) { el.style.setProperty('--be-page', c); return; }
      }
      el.style.removeProperty('--be-page');
    };
    paint();
    let raf = 0;
    const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(paint); };
    const mo = new MutationObserver(later);
    mo.observe(document.documentElement, { attributes: true });
    mo.observe(document.body, { attributes: true });
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener?.('change', later);
    return () => { cancelAnimationFrame(raf); mo.disconnect(); mq?.removeEventListener?.('change', later); };
  }, []);
  return h('div', { className: 'be', ref: rootRef },
    h('header', { className: 'be-head' }, h('h2', null, 'B站伙伴'), h(VersionBadge, { go }), h('button', { className: 'be-link', type: 'button', style: { marginLeft: 'auto' }, onClick: () => go('settings', 'index') }, '查找设置')),
    h('nav', { className: 'be-tabs', role: 'tablist' }, TABS.map(([id, label]) => h('button', { key: id, type: 'button', role: 'tab', className: 'be-tab', 'aria-selected': tab === id, onClick: () => go(id) }, label))),
    // 首次访问时才请求数据，切走保留表单与运行状态。
    TABS.map(([id, , Page]) => (id === tab || visited.current.has(id)) && h('div', { key: id, className: 'be-page', hidden: tab !== id }, h(PageBoundary, null, h(Page, { toast, go, jump, active: tab === id, sub: subs[id], setSub: (s) => setSubs((x) => ({ ...x, [id]: s })) })))),
    msg && h('div', { className: `be-toast${msg.bad ? ' bad' : ''}`, role: 'status' }, msg.text));
}

const inject = ['slots'];
function apply(ctx) {
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'dsh-bili-eyes',
    order: 117,
    label: () => 'B站伙伴',
    inject: () => ({}),
  }, BiliEyes));
}

export { BiliEyes, apply, inject };
