import { React, createContext, h, useEffect, useRef, useState } from './host.js';

function SubNav({ items, value, onChange }) {
  return h('nav', { className: 'be-sub', 'aria-label': '分区' }, items.map(([id, label, n]) => h('button', { key: id, type: 'button', 'aria-current': value === id ? 'page' : undefined, onClick: () => onChange(id) }, label, n ? h('span', { className: 'be-n' }, n > 99 ? '99+' : n) : null)));
}
// 子页面里有好几组设置时，把分组报给导航条，导航条右边出「跳到」
const GroupsCtx = createContext(null);

// 「跳到」：选了就滚到那一组；滚动时跟着显示现在看到的是哪一组
function JumpTo({ groups, active, barRef }) {
  const [cur, setCur] = useState(groups[0][0]);
  useEffect(() => {
    if (!active) return undefined;
    let raf = 0;
    const spy = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const line = (barRef.current?.getBoundingClientRect().bottom ?? 0) + 24;
        let hit = groups[0][0];
        for (const [g] of groups) { const el = document.getElementById(`be-g-${g}`); if (el && el.getBoundingClientRect().top <= line) hit = g; }
        setCur(hit);
      });
    };
    spy();
    document.addEventListener('scroll', spy, true);
    window.addEventListener('resize', spy);
    return () => { cancelAnimationFrame(raf); document.removeEventListener('scroll', spy, true); window.removeEventListener('resize', spy); };
  }, [active, groups.map((g) => g[0]).join()]);
  const go = (g) => { setCur(g); document.getElementById(`be-g-${g}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  return h('label', { className: 'be-jump' }, '跳到',
    h('select', { value: cur, onChange: (e) => go(e.target.value), 'aria-label': '跳到这一页的设置分组' }, groups.map(([g, l]) => h('option', { key: g, value: g }, l))));
}

// 子页面：去过的留着（隐藏），跑到一半的试看、逛一圈切走再回来，结果还在
function SubPages({ items, sub, setSub, active, props }) {
  const ids = items.map((x) => x[0]);
  const cur = ids.includes(sub) ? sub : ids[0];
  const [seen, setSeen] = useState(() => new Set([cur]));
  useEffect(() => { if (!seen.has(cur)) setSeen(new Set([...seen, cur])); }, [cur]);
  const [toc, setToc] = useState({});   // 子页面 → [[分组, 标题]]
  const regs = useRef({});
  const regFor = (id) => { if (!regs.current[id]) regs.current[id] = (list) => setToc((t) => ({ ...t, [id]: list })); return regs.current[id]; };
  const barRef = useRef(null);
  useEffect(() => {
    if (!active) return;
    const nav = barRef.current?.querySelector('.be-sub');
    const current = nav?.querySelector('[aria-current=page]');
    if (!current) return;
    const a = nav.getBoundingClientRect(), b = current.getBoundingClientRect();
    if (b.right > a.right || b.left < a.left) nav.scrollLeft += b.left - a.left - 3;
  }, [cur, active]);
  // 内容滚到导航条底下时才显示下沿的渐隐；没滚动时它会压在卡片上沿
  const [under, setUnder] = useState(false);
  useEffect(() => {
    if (!active) return undefined;
    let raf = 0;
    const check = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const bar = barRef.current;
        const page = bar && [...bar.parentElement.children].find((c) => c !== bar && !c.hidden);
        setUnder(Boolean(page) && page.getBoundingClientRect().top < bar.getBoundingClientRect().bottom - 1);
      });
    };
    check();
    document.addEventListener('scroll', check, true);
    window.addEventListener('resize', check);
    return () => { cancelAnimationFrame(raf); document.removeEventListener('scroll', check, true); window.removeEventListener('resize', check); };
  }, [active, cur]);
  return h(React.Fragment, null,
    h('div', { className: `be-subbar${under ? ' under' : ''}`, ref: barRef },
      h(SubNav, { items: items.map(([id, label, , n]) => [id, label, n]), value: cur, onChange: setSub }),
      toc[cur] && h(JumpTo, { key: cur, groups: toc[cur], active, barRef })),
    items.map(([id, , Comp]) => (seen.has(id) || id === cur) && h('div', { key: id, className: 'be-page', hidden: id !== cur },
      h(GroupsCtx.Provider, { value: regFor(id) }, h(Comp, { ...props, active: active && id === cur })))));
}

export { GroupsCtx, SubPages };
