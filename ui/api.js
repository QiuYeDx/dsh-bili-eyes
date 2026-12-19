import { useCallback, useEffect, useRef, useState } from './host.js';

// ── 接口 ─────────────────────────────────────────────────────────────────
const ROUTE = '/api/bili-eyes';
async function unwrap(r) {
  let j;
  try { j = await r.json(); } catch { throw new Error(`接口没有返回 JSON（HTTP ${r.status}）：插件可能还没加载，彻底重启 DSH 试试`); }
  if (!j.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
const api = {
  get: (view) => fetch(`${ROUTE}?${new URLSearchParams({ view })}`, { credentials: 'same-origin' }).then(unwrap),
  post: (action, body = {}) => fetch(ROUTE, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...body }) }).then(unwrap),
};

function useView(view, params = null) {
  const qs = new URLSearchParams({ view, ...Object.fromEntries(Object.entries(params ?? {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, String(v)])) }).toString();
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const seq = useRef(0);
  const load = useCallback(() => {
    const n = (seq.current += 1);
    setState((s) => ({ ...s, loading: true }));
    fetch(`${ROUTE}?${qs}`, { credentials: 'same-origin' }).then(unwrap).then(
      (data) => { if (n === seq.current) setState({ loading: false, data, error: null }); },
      (e) => { if (n === seq.current) setState((s) => ({ loading: false, data: s.data, error: e.message })); });
  }, [qs]);
  useEffect(load, [load]);
  return { ...state, reload: load };
}
// 切回来时刷新一次（第一次显示时 useView 自己会读，不重复）
function useRefreshOnShow(active, reload) {
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } if (active) reload(); }, [active]);
}
// 分页列表：筛选变了从第一页读；「加载更多」把 limit 加大
function usePaged(view, params, step = 50) {
  const key = JSON.stringify(params);
  const [page, setPage] = useState({ key, limit: step });
  const limit = page.key === key ? page.limit : step;
  const st = useView(view, { ...params, limit });
  return { ...st, more: () => setPage({ key, limit: limit + step }) };
}

export { ROUTE, api, unwrap, usePaged, useRefreshOnShow, useView };
