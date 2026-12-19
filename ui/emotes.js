import { ROUTE, api, unwrap, useRefreshOnShow, useView } from './api.js';
import { ActBtn, Btn, Card, ConfirmBtn, Field, Loading, ScrollList } from './components.js';
import { ConfigGroups, FieldInput } from './forms.js';
import { fmtBytes, when } from './helpers.js';
import { React, h, useEffect, useRef, useState } from './host.js';

// ── 表情 ─────────────────────────────────────────────────────────────────
const EMO_CODE = /\[[^[\]\s]{1,24}\]/g;
const emoImg = (url) => `${ROUTE}?${new URLSearchParams({ view: 'img', url })}`;
const stickerImg = (id) => `${ROUTE}?${new URLSearchParams({ view: 'img', src: 'sticker', id: String(id) })}`;
const splitPicks = (s) => String(s ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
const pkgIds = (s) => new Set(String(s ?? '').split(/[,，\s]+/).map(Number).filter((n) => n > 0));
const SAVED_EMOTE = '表情已保存，马上生效：她下一句话起就看到新的表情列表。';

// 记录、草稿里把表情代码显示成图：代码 → {url, size}，整个页面只读一次
let emoMapPromise = null;
function useEmoMap() {
  const [map, setMap] = useState(null);
  useEffect(() => {
    if (!emoMapPromise) {
      emoMapPromise = api.get('emotes').then((d) => {
        const m = new Map();
        for (const p of d.packages ?? []) for (const e of p.emotes) if (e.url) m.set(e.text, { url: e.url, size: e.size });
        return m;
      }, () => new Map());
    }
    let alive = true;
    emoMapPromise.then((m) => { if (alive) setMap(m); });
    return () => { alive = false; };
  }, []);
  return map;
}
function EmoteText({ text }) {
  const map = useEmoMap();
  const s = String(text ?? '');
  if (!map || !map.size || !s.includes('[')) return s;
  const out = []; let last = 0;
  for (const m of s.matchAll(EMO_CODE)) {
    const e = map.get(m[0]);
    if (!e) continue;
    if (m.index > last) out.push(s.slice(last, m.index));
    out.push(h('img', { key: m.index, className: `be-emi${e.size >= 2 ? ' big' : ''}`, src: emoImg(e.url), alt: m[0], title: m[0] }));
    last = m.index + m[0].length;
  }
  if (!out.length) return s;
  if (last < s.length) out.push(s.slice(last));
  return h(React.Fragment, null, out);
}

/** 账号里的表情系列：开关、展开挑「常用」、刷新。改的是草稿里的 emotePkgs / emotePicks，和别的设置一起保存。 */
function EmotePackages({ e, draft, set, toast, onData }) {
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  const on = pkgIds(draft.emotePkgs);
  const picks = splitPicks(draft.emotePicks);
  const pickSet = new Set(picks);
  const flipPkg = (id) => { const n = new Set(on); if (n.has(id)) n.delete(id); else n.add(id); set({ emotePkgs: [...n].sort((a, b) => a - b).join(',') }); };
  const flipPick = (t) => set({ emotePicks: (pickSet.has(t) ? picks.filter((x) => x !== t) : [...picks, t]).join('\n') });
  const refresh = () => { setBusy(true); api.post('emoteRefresh').then((r) => { onData(r); toast(`刷新好了：${r.packages.length} 个表情系列${r.packages.some((p) => p.fresh) ? '，有新的（默认关着）' : ''}`); }, (er) => toast(er.message, true)).finally(() => setBusy(false)); };
  const listed = e.packages.length ? e.packages.filter((p) => on.has(p.id)).reduce((n, p) => n + p.emotes.filter((x) => pickSet.has(x.text)).length, 0) : picks.length;
  return h('div', { className: 'be-field wide' },
    h('label', null, '表情系列'),
    h('div', { className: 'be-row', style: { marginBottom: 8 } },
      h(Btn, { disabled: busy, onClick: refresh }, busy ? '拉取中…' : '刷新表情包'),
      h('span', { className: 'be-faint' }, e.at ? `上次刷新：${when(e.at)}` : '还没拉过'),
      e.error && h('span', { className: 'be-err' }, `上次出错：${e.error}`)),
    !e.packages.length
      ? h('div', { className: 'be-empty' }, '还没拉过这个账号的表情面板：先在「概览」扫码登录 B站，再点「刷新表情包」。没拉到之前，她只用默认的常用表情：', h('div', { style: { marginTop: 6, color: 'var(--t2)' } }, picks.join(' ')))
      : h('div', { className: 'be-emo-pkgs' }, e.packages.map((p) => {
        const n = p.emotes.filter((x) => pickSet.has(x.text)).length;
        const isOpen = open === p.id;
        return h('div', { key: p.id, className: 'be-emo-pkg' },
          h('div', { className: 'be-emo-ph' },
            h('label', { className: 'be-switch' }, h('input', { type: 'checkbox', role: 'switch', checked: on.has(p.id), onChange: () => flipPkg(p.id) }), p.text,
              p.fresh && h('span', { className: 'be-badge brand' }, '新')),
            h('span', { className: 'be-meta' }, `${p.emotes.length} 个 · ${p.kind === 'text' ? '文字' : p.size >= 2 ? '大图' : '小图'} · 常用 ${n} 个`),
            h(ActBtn, { onClick: () => setOpen(isOpen ? null : p.id) }, isOpen ? '收起' : '展开')),
          isOpen && h('div', { className: 'be-emo-grid' }, p.emotes.map((x) => h('button', {
            key: x.text, type: 'button', className: `be-emo${pickSet.has(x.text) ? ' on' : ''}${x.size >= 2 ? ' big' : ''}`,
            title: `${x.text}${pickSet.has(x.text) ? '（常用）' : ''}`, 'aria-pressed': pickSet.has(x.text), onClick: () => flipPick(x.text),
          }, x.url ? h('img', { src: emoImg(x.url), alt: x.text, loading: 'lazy' }) : x.text))));
      })),
    h('small', null, `开着的系列她都能用；点「展开」标的「常用」会写进她的说明里（现在 ${listed} 个${listed > 40 ? '，太多了：她挑不过来，也占说明的字数，建议 40 个以内' : ''}）。关掉的系列，她用了也会被去掉。刷新后新出现的系列默认关着。`));
}

/** 表情包：上传、改名字和说明、删。 */
function StickerCard({ e, toast, onData }) {
  const [form, setForm] = useState({ name: '', when: '', file: null });
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const upload = () => {
    if (!form.file) return toast('先选一张图', true);
    if (form.file.size > 2 * 1024 * 1024) return toast('图片最大 2 MB', true);
    setBusy(true);
    const rd = new FileReader();
    rd.onload = () => {
      fetch(`${ROUTE}?upload=sticker`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'stickerAdd', name: form.name, when: form.when, data: String(rd.result) }) })
        .then(unwrap).then((r) => { onData(r); setForm({ name: '', when: '', file: null }); if (fileRef.current) fileRef.current.value = ''; toast('加好了，她下一句话起就能用'); }, (er) => toast(er.message, true)).finally(() => setBusy(false));
    };
    rd.onerror = () => { setBusy(false); toast('读不了这个文件', true); };
    rd.readAsDataURL(form.file);
  };
  const post = (action, body, msg) => api.post(action, body).then((r) => { onData(r); setEditing(null); if (msg) toast(msg); }, (er) => toast(er.message, true));
  return h(Card, { title: '我的表情包', aside: `${e.stickers.length} / 30 张 · 今天带了 ${e.stickerToday} 条`, desc: '她发顶层评论时可以带一张（要先在上面打开「评论可以带表情包」；回复别人时 B站 不让带图）。她看不到图，只能靠名字和「什么时候用」来挑，写清楚一点。第一次用到时才上传到 B站。' },
    e.stickerPausedUntil > 0 && h('div', { className: 'be-row' },
      h('span', { className: 'be-err' }, `表情包停用到 ${when(e.stickerPausedUntil)}：${e.stickerPauseReason}`),
      h(Btn, { onClick: () => post('stickerResume', {}, '表情包恢复了') }, '现在恢复')),
    h(ScrollList, { items: e.stickers, empty: '还没有表情包。' }, (x) => h('div', { key: x.id, className: 'be-entry' },
      editing?.id === x.id
        ? h('div', { className: 'be-stk' }, h('img', { src: stickerImg(x.id), alt: x.name }),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8, flex: 1, minWidth: 0 } },
            h('input', { className: 'be-input', value: editing.name, maxLength: 8, placeholder: '名字（8 字内）', 'aria-label': '名字', onChange: (ev) => setEditing({ ...editing, name: ev.target.value }) }),
            h('input', { className: 'be-input', value: editing.when, maxLength: 30, placeholder: '什么时候用（30 字内）', 'aria-label': '什么时候用', onChange: (ev) => setEditing({ ...editing, when: ev.target.value }) }),
            h('div', { className: 'be-row' }, h(Btn, { kind: 'primary', onClick: () => post('stickerUpdate', editing, '改好了，她下一句话起就看到新的名字和说明') }, '保存'), h(Btn, { onClick: () => setEditing(null) }, '取消'))))
        : h('div', { className: 'be-stk' }, h('img', { src: stickerImg(x.id), alt: x.name, loading: 'lazy' }),
          h('div', { style: { flex: 1, minWidth: 0 } },
            h('div', { className: 'be-et' }, x.name),
            h('div', { className: 'be-faint' }, x.when || '（没写什么时候用）'),
            h('div', { className: 'be-faint', style: { fontSize: 12 } }, [`${x.width}×${x.height}`, fmtBytes(x.bytes), x.uploaded ? '已传到 B站' : '还没用过'].join(' · '))),
          h('div', { className: 'be-row', style: { flex: 'none' } },
            h(ActBtn, { onClick: () => setEditing({ id: x.id, name: x.name, when: x.when }) }, '改'),
            h(ConfirmBtn, { subtle: true, label: '删', confirmLabel: '确认删？', onConfirm: () => post('stickerRemove', { id: x.id }, '删了') }))))),
    e.stickers.length < 30 && h('div', { className: 'be-fields', style: { marginTop: 12 } },
      h(Field, { label: '图片', hint: 'png / jpg / gif / webp，2 MB 以内' }, h('input', { ref: fileRef, type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', onChange: (ev) => setForm({ ...form, file: ev.target.files?.[0] ?? null }) })),
      h(Field, { label: '名字', hint: '8 字以内，她用这个名字来点它' }, h('input', { className: 'be-input', value: form.name, maxLength: 8, placeholder: '比如：无语', onChange: (ev) => setForm({ ...form, name: ev.target.value }) })),
      h(Field, { label: '什么时候用', hint: '30 字以内', wide: true }, h('input', { className: 'be-input', value: form.when, maxLength: 30, placeholder: '比如：看到离谱操作时', onChange: (ev) => setForm({ ...form, when: ev.target.value }) })),
      h('div', { className: 'be-row' }, h(Btn, { kind: 'primary', disabled: busy || !form.file || !form.name.trim(), onClick: upload }, busy ? '上传中…' : '加进去'))));
}

function EmotePanel({ toast, active }) {
  const st = useView('emotes');
  useRefreshOnShow(active, st.reload);
  const [data, setData] = useState(null);
  useEffect(() => { if (st.data) setData(st.data); }, [st.data]);
  const onData = (r) => { setData(r); emoMapPromise = null; };
  const onSaved = (_cfg, group) => {
    if (group === 'emote' && data?.packages.some((p) => p.fresh)) api.post('emoteSeen').then(onData, () => {});
    else st.reload();
  };
  return h(Loading, { state: st }, () => data && h(React.Fragment, null,
    data.stale && h('div', { className: 'be-stale', role: 'status' }, '表情设置改过了，但她的工具说明没更新上（插件没在 DSH 里加载，或者更新失败）。重启 DSH 就好；不能用的表情已经不让用了。'),
    h(ConfigGroups, {
      groups: [
        ['emote', '表情', 'B站自带的表情（[doge]、大表情、颜文字），评论、回复、私信、动态里都能用。认不出的代码（比如 [狗头]）、关掉的系列里的、超过上限的，发之前都会去掉，不会显示成方括号文字。'],
        ['sticker', '表情包', '主人上传的图，发顶层评论时带一张（回复别人时 B站 不让带图）。B站带图评论的接口没有公开文档：被设成仅自己可见时会自动停用 24 小时，文字照常发。'],
      ],
      toast, footer: true, onSaved,
      savedText: (group) => (group === 'emote' || group === 'sticker' ? SAVED_EMOTE : null),
      footerText: '保存后立即生效，她下一句话起就看到新的表情列表和表情包，不用重启 DSH。',
      render: {
        emote: ({ list, draft, set, d }) => h('div', { className: 'be-fields' },
          list.filter((f) => !f.custom).map((fld) => h(FieldInput, { key: fld.key, fld, value: draft[fld.key], def: d.defaults[fld.key], onChange: (v) => set({ [fld.key]: v }) })),
          h(EmotePackages, { e: data, draft, set, toast, onData })),
      },
    }),
    h(StickerCard, { e: data, toast, onData })));
}

export { EmotePanel, EmoteText };
