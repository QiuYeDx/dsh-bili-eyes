import { api, useView } from './api.js';
import { Btn, Card, Field, Loading, Seg } from './components.js';
import { React, h, useContext, useEffect, useState } from './host.js';
import { GroupsCtx } from './navigation.js';

// ── 设置 ─────────────────────────────────────────────────────────────────
const GROUPS = [
  ['watch', '看视频', '怎么看：多长的视频看完整、分镜图几张、带哪些信息。'],
  ['limits', '限额与缓存', '防止刷屏把 B站接口和本机算力用光；缓存让同一个视频再看几乎不花时间。'],
  ['paths', '路径', '缓存和下载默认放在系统盘；C 盘紧张时换到别的盘。'],
];

function PathField({ field, value, onChange }) {
  const [check, setCheck] = useState(null);
  const doCheck = () => {
    const p = String(value ?? '').trim();
    const req = field.type === 'exe' ? api.post('checkTool', { kind: field.exe === 'yt-dlp' ? 'ytdlp' : 'ffmpeg', path: p }) : api.post('checkPath', { path: p });
    req.then(setCheck, (e) => setCheck({ ok: false, error: e.message }));
  };
  return h(Field, { label: field.label, hint: field.hint, wide: true },
    h('div', { className: 'be-row' },
      h('input', { className: 'be-input mono be-grow', value: value ?? '', spellCheck: false, placeholder: field.type === 'exe' ? `留空 = 在 PATH 上找 ${field.exe}` : '留空 = 默认位置', onChange: (e) => { onChange(e.target.value); setCheck(null); } }),
      h(Btn, { disabled: field.type === 'dir' && !String(value ?? '').trim(), onClick: doCheck }, '检查')),
    check && h('div', { className: check.ok ? 'be-ok' : 'be-no' }, check.ok ? (check.version ? `✓ ${check.version}` : check.existed ? '✓ 可以写入' : '✓ 可以写入（文件夹已新建）') : `✗ ${check.error}`));
}

// 主人 UID：填完点「核对」看昵称对不对
function OwnerField({ fld, value, onChange, hint }) {
  const [who, setWho] = useState(null);
  const check = () => api.post('ownerLookup', { mid: value }).then((r) => setWho({ ok: Boolean(r.owner.name), name: r.owner.name || '没查到这个 UID' }), (e) => setWho({ ok: false, name: e.message }));
  return h(Field, { label: fld.label, hint, wide: true },
    h('div', { className: 'be-row' },
      h('input', { className: 'be-input mono be-grow', inputMode: 'numeric', value: value || '', placeholder: '主人的 B站 UID（个人空间网址里那串数字）', onChange: (e) => { const t = e.target.value.replace(/\D/g, ''); onChange(t ? Number(t) : 0); setWho(null); } }),
      h(Btn, { disabled: !value, onClick: check }, '核对')),
    who && h('div', { className: who.ok ? 'be-ok' : 'be-no' }, who.ok ? `✓ ${who.name}` : `✗ ${who.name}`));
}

// 一个设置项。设置页和冲浪 / 收件箱 / 互动页共用
function FieldInput({ fld, value, def, onChange }) {
  const changed = value !== def;
  const defText = def === '' ? '空' : (fld.scale ? def / fld.scale : def);
  const hint = [fld.hint, changed && fld.type === 'int' ? `默认 ${defText}${fld.unit ?? ''}` : ''].filter(Boolean).join('；');
  if (fld.type === 'bool') {
    return h('div', { className: 'be-field' },
      h('label', { className: 'be-switch' }, h('input', { type: 'checkbox', role: 'switch', checked: Boolean(value), onChange: (e) => onChange(e.target.checked) }), fld.label),
      fld.hint && h('small', null, fld.hint));
  }
  if (fld.type === 'dir' || fld.type === 'exe') return h(PathField, { field: fld, value, onChange });
  if (fld.key === 'ownerMid') return h(OwnerField, { fld, value, onChange, hint: fld.hint });
  if (fld.type === 'multi') {
    const set = new Set(String(value ?? '').split(',').filter(Boolean));
    const flip = (k) => { const n = new Set(set); if (n.has(k)) n.delete(k); else n.add(k); onChange(fld.options.map(([o]) => o).filter((o) => n.has(o)).join(',')); };
    return h(Field, { label: fld.label, hint: fld.hint, wide: true },
      h('div', { className: 'be-row' }, fld.options.map(([k, l]) => h('label', { key: k, className: 'be-switch' }, h('input', { type: 'checkbox', checked: set.has(k), onChange: () => flip(k) }), l))));
  }
  if (fld.type === 'enum') {
    return h(Field, { label: fld.label, hint },
      h('select', { className: 'be-select', value, onChange: (e) => onChange(e.target.value) }, fld.options.map(([v, l]) => h('option', { key: v, value: v }, l))));
  }
  if (fld.type === 'text') {
    const props = { className: `be-input${fld.multiline ? '' : ' mono'}`, value: value ?? '', maxLength: fld.max, spellCheck: false, onChange: (e) => onChange(e.target.value) };
    return h(Field, { label: fld.label, hint: fld.hint, wide: fld.multiline || fld.max > 60 },
      fld.multiline ? h('textarea', { ...props, rows: 3, style: { resize: 'vertical' } }) : h('input', props));
  }
  return h(Field, { label: fld.label, hint },
    h('div', { className: 'be-unit' },
      h('input', {
        className: 'be-input', type: 'number', step: 1, value: value === '' ? '' : (fld.scale ? value / fld.scale : value) ?? '',
        min: fld.scale ? fld.min / fld.scale : fld.min, max: fld.scale ? fld.max / fld.scale : fld.max,
        onChange: (e) => onChange(e.target.value === '' ? '' : Math.round(Number(e.target.value) * (fld.scale || 1))),
      }),
      fld.unit && h('span', null, fld.unit)));
}

// 权限表：行 = 哪类操作，列 = 对谁，每格一个档位（见 docs/权限-设计.md）。上面是预设，下面是档位图例
const PERM_COLS = [['own', '自己人', '主人和「其他自己人」'], ['home', '主人评论区', '在自己人的投稿下回别人'], ['out', '外面的人', '别人的视频和楼里']];
const PERM_PRESETS = [
  ['only-own', '只和自己人', { own: 'auto', home: 'off', out: 'off', all: 'off' }],
  ['own-free', '别人先问', { own: 'auto', home: 'approve', out: 'approve', all: 'approve' }],
  ['all-ask', '都先问', { own: 'approve', home: 'approve', out: 'approve', all: 'approve' }],
  ['all-auto', '都直接做', { own: 'auto', home: 'auto', out: 'auto', all: 'auto' }],
  ['all-off', '全关', { own: 'off', home: 'off', out: 'off', all: 'off' }],
];
const PERM_LEVELS = [['off', '关', '不做'], ['asked', '主人开口才做', '主人要、或点了审批卡片才做，不起草'], ['approve', '先问主人', '起草，等主人同意再发'], ['auto', '直接做', '额度内直接发']];
// 每一行会被谁用到：设成「直接做」也要有人去做（聊天里她自己调工具，或后台的自己逛 / 收件箱 / 守评论区）
const PERM_ROW_NOTE = {
  like: '聊天里她自己决定；自己逛开了「看情况点赞 / 收藏」',
  comment: '聊天里；自己逛开了「看情况自己评论」',
  reply: '聊天里；收件箱、守评论区交给插件回时',
  follow: '只在聊天里；取关最多先问，外面的只限看过的',
  dm: '聊天里；自己逛推荐选了「B站私信主人」',
  post: '聊天里；自己逛开了「偶尔发条动态」',
};
function PermTable({ fields, draft, saved, onChange }) {
  if (!fields.length) return h('div', { className: 'be-err' }, '插件已经更新，但 DSH 里跑的还是旧版本，权限表要重启 DSH 才能用。');
  const rows = [];
  for (const f of fields) {
    let r = rows.find((x) => x.row === f.row);
    if (!r) { r = { row: f.row, label: f.label.split(' · ')[0], cells: {} }; rows.push(r); }
    r.cells[f.col] = f;
  }
  const lv = (f) => h('select', {
    className: `be-lv lv-${draft[f.key]}${draft[f.key] !== saved[f.key] ? ' changed' : ''}`, value: draft[f.key], 'aria-label': f.label,
    onChange: (e) => onChange({ [f.key]: e.target.value }),
  }, f.options.map(([v, l]) => h('option', { key: v, value: v }, l)));
  const current = PERM_PRESETS.find(([, , p]) => fields.every((f) => draft[f.key] === p[f.col]));
  const usePreset = (id) => { const p = PERM_PRESETS.find((x) => x[0] === id)[2]; onChange(Object.fromEntries(fields.map((f) => [f.key, p[f.col]]))); };
  return h('div', { className: 'be-pm' },
    h('div', { className: 'be-pm-bar' }, h('span', null, '预设'),
      h(Seg, { options: PERM_PRESETS.map(([id, l]) => [id, l]), value: current?.[0] ?? '', onChange: usePreset, small: true, label: '权限预设' }),
      !current && h('span', { className: 'be-faint' }, '自定义')),
    h('div', { className: 'be-pm-grid', role: 'table', 'aria-label': '权限表' },
      h('div', { className: 'hd', role: 'columnheader' }),
      PERM_COLS.map(([c, l, hint]) => h('div', { key: c, className: 'hd', role: 'columnheader', title: hint }, l)),
      rows.map((r, i) => h('div', { key: r.row, className: `be-pm-row${i === 0 ? ' first' : ''}`, role: 'row' },
        h('div', { className: 'be-pm-op', role: 'rowheader' }, r.label, PERM_ROW_NOTE[r.row] && h('small', null, PERM_ROW_NOTE[r.row])),
        r.cells.all
          ? h('div', { className: 'be-pm-cell span', role: 'cell' },
            h('span', { className: 'be-pm-aud' }, '所有人'), h('div', { className: 'be-pm-one' }, lv(r.cells.all)), h('span', { className: 'be-pm-note' }, '公开发，不分对象'))
          : PERM_COLS.map(([c, l]) => (r.cells[c]
            ? h('div', { key: c, className: 'be-pm-cell', role: 'cell' }, h('span', { className: 'be-pm-aud' }, l), lv(r.cells[c]))
            : h('div', { key: c, className: 'be-pm-cell empty', role: 'cell', 'aria-hidden': true })))))),
    h('dl', { className: 'be-pm-legend' }, PERM_LEVELS.map(([k, l, d]) => h('div', { key: k }, h('dt', { className: `lv-${k}` }, l), h('dd', null, d)))));
}

// 谁叫的：行 = 看视频 / 逛，列 = 谁叫的，每格一个档位（见 docs/群聊省额度-设计.md）。预设来自服务端（config.js 的 ASK_PRESETS）
const ASK_COLS = [['owner', '主人', '主人 QQ 发的或叫的；主人私聊、DSH 本机窗口也算'], ['friend', '熟人', '下面「熟人的 QQ」里的人'], ['other', '别人', '其他群友、别人的私聊'], ['unknown', '说不清', '找不到是谁叫的，或者门卫认不出人']];
const ASK_LEVELS = [['full', '看', '照常看：分镜图、台词、热评'], ['brief', '只看简介', '标题、简介、AI 总结、热评，不出分镜；逛就快速逛一圈'], ['off', '不看', '不看，告诉她一句为什么']];
const ASK_ROW_NOTE = { look: '含放大看', surf: 'bili_surf' };
function AskTable({ fields, presets, draft, saved, onChange }) {
  if (!fields.length) return h('div', { className: 'be-err' }, '插件已经更新，但 DSH 里跑的还是旧版本，这张表要重启 DSH 才能用。');
  const rows = [];
  for (const f of fields) {
    let r = rows.find((x) => x.row === f.row);
    if (!r) { r = { row: f.row, label: f.label.split(' · ')[0], cells: {} }; rows.push(r); }
    r.cells[f.col] = f;
  }
  const lv = (f) => h('select', {
    className: `be-lv lv-${draft[f.key]}${draft[f.key] !== saved[f.key] ? ' changed' : ''}`, value: draft[f.key], 'aria-label': f.label,
    onChange: (e) => onChange({ [f.key]: e.target.value }),
  }, f.options.map(([v, l]) => h('option', { key: v, value: v }, l)));
  const current = presets.find(([, , p]) => fields.every((f) => draft[f.key] === p[f.col]));
  const usePreset = (id) => { const p = presets.find((x) => x[0] === id)[2]; onChange(Object.fromEntries(fields.map((f) => [f.key, p[f.col]]))); };
  return h('div', { className: 'be-pm' },
    h('div', { className: 'be-pm-bar' }, h('span', null, '预设'),
      h(Seg, { options: presets.map(([id, l]) => [id, l]), value: current?.[0] ?? '', onChange: usePreset, small: true, label: '谁叫的预设' }),
      !current && h('span', { className: 'be-faint' }, '自定义')),
    h('div', { className: 'be-pm-grid c4', role: 'table', 'aria-label': '谁叫的' },
      h('div', { className: 'hd', role: 'columnheader' }),
      ASK_COLS.map(([c, l, hint]) => h('div', { key: c, className: 'hd', role: 'columnheader', title: hint }, l)),
      rows.map((r, i) => h('div', { key: r.row, className: `be-pm-row${i === 0 ? ' first' : ''}`, role: 'row' },
        h('div', { className: 'be-pm-op', role: 'rowheader' }, r.label, ASK_ROW_NOTE[r.row] && h('small', null, ASK_ROW_NOTE[r.row])),
        ASK_COLS.map(([c, l]) => h('div', { key: c, className: 'be-pm-cell', role: 'cell' }, h('span', { className: 'be-pm-aud' }, l), r.cells[c] && lv(r.cells[c])))))),
    h('dl', { className: 'be-pm-legend' }, ASK_LEVELS.map(([k, l, d]) => h('div', { key: k }, h('dt', { className: `lv-${k}` }, l), h('dd', null, d)))));
}

// 个别群换预设：一行一个群。存成「群号:预设」，一行一个
function GroupPresetsField({ fld, value, presets, onChange }) {
  const parse = (v) => String(v ?? '').split(/[\n,，]+/).map((x) => x.trim().match(/^(\d*)\s*[:：]\s*([a-z]+)$/)).filter(Boolean).map((m) => ({ gid: m[1], preset: m[2] }));
  const [rows, setRows] = useState(() => parse(value));
  const out = (list) => list.filter((r) => /^\d{5,12}$/.test(r.gid)).map((r) => `${r.gid}:${r.preset}`).join('\n');
  // 保存、恢复默认后外面的值变了：跟着变（自己正在编辑的半截行不丢）
  useEffect(() => { if (out(rows) !== String(value ?? '')) setRows(parse(value)); }, [value]);
  const set = (list) => { setRows(list); onChange(out(list)); };
  const bad = rows.some((r) => r.gid && !/^\d{5,12}$/.test(r.gid));
  return h(Field, { label: fld.label, hint: fld.hint, wide: true },
    h('div', { className: 'be-gp' },
      rows.map((r, i) => h('div', { key: i, className: 'be-gp-row' },
        h('input', { className: 'be-input mono', inputMode: 'numeric', value: r.gid, placeholder: '群号', 'aria-label': '群号', onChange: (e) => set(rows.map((x, j) => (j === i ? { ...x, gid: e.target.value.replace(/\D/g, '').slice(0, 12) } : x))) }),
        h('select', { className: 'be-select', value: r.preset, 'aria-label': '预设', onChange: (e) => set(rows.map((x, j) => (j === i ? { ...x, preset: e.target.value } : x))) }, presets.map(([id, l]) => h('option', { key: id, value: id }, l))),
        h('button', { type: 'button', className: 'be-link', onClick: () => set(rows.filter((_, j) => j !== i)) }, '删掉'))),
      h('div', null, h(Btn, { onClick: () => setRows([...rows, { gid: '', preset: presets[1]?.[0] ?? 'all' }]) }, '加一个群')),
      bad && h('div', { className: 'be-no' }, '群号是 5~12 位数字')));
}

/**
 * 几组设置项。groups: [[分组, 标题, 说明]]；actions: {分组: (保存后的配置) => 额外按钮}
 * render: {分组: ({list, draft, saved, set, d}) => 自己画这一组的字段}；savedText(分组, 标题) 改保存后的提示；footerText 改页脚
 */
function ConfigGroups({ groups, toast, actions = {}, footer = false, onSaved, render = {}, savedText, footerText }) {
  const st = useView('config');
  const report = useContext(GroupsCtx);
  const toc = groups.length > 1 ? groups.map(([g, l]) => [g, l]) : null;
  useEffect(() => { report?.(toc); return () => report?.(null); }, [report, toc && toc.map((x) => x.join(':')).join('|')]);
  const [draft, setDraft] = useState(null);
  const [saved, setSaved] = useState(null);
  const [invalid, setInvalid] = useState([]);   // 文件里现有的值超出范围的项：不挡保存，标在对应的组里
  useEffect(() => { if (st.data) { setDraft(st.data.config); setSaved(st.data.config); setInvalid(st.data.invalid ?? []); } }, [st.data]);
  return h(Loading, { state: st }, (d) => {
    if (!draft || !saved) return null;
    // 保存或重置一组时，不覆盖别组尚未保存的草稿，也保留等待响应期间的新输入。
    const mergeSaved = (r, group) => {
      setDraft((cur) => {
        const next = { ...r.config };
        for (const fld of d.fields) {
          const k = fld.key;
          if (cur[k] !== draft[k] || (fld.group !== group && cur[k] !== saved[k])) next[k] = cur[k];
        }
        return next;
      });
      setSaved(r.config);
      setInvalid(r.invalid ?? []);
    };
    const restartHint = (group, r) => group === 'watch' && r.config.commentsTool !== d.activeCommentsTool
      ? '评论工具名已保存，重启 DSH 后生效' : '';
    const save = (group, label) => {
      const patch = {};
      for (const fld of d.fields.filter((x) => x.group === group)) patch[fld.key] = draft[fld.key];
      api.post('saveConfig', { config: patch }).then((r) => { mergeSaved(r, group); toast(restartHint(group, r) || (savedText?.(group, label) ?? `${label}已保存，马上生效`)); onSaved?.(r.config, group); }, (e) => toast(e.message, true));
    };
    const reset = (group) => api.post('resetConfig', { group }).then((r) => { mergeSaved(r, group); toast(restartHint(group, r) || (savedText ? `已恢复默认。${savedText(group, '')}` : '已恢复默认')); onSaved?.(r.config, group); }, (e) => toast(e.message, true));
    return h(React.Fragment, null,
      groups.map(([group, label, desc]) => {
        const list = d.fields.filter((x) => x.group === group);
        const dirty = list.some((x) => draft[x.key] !== saved[x.key]);
        const bad = invalid.filter((x) => list.some((f) => f.key === x.key) && draft[x.key] === saved[x.key]);
        return h(Card, { key: group, id: `be-g-${group}`, title: label, desc, aside: dirty ? '有未保存的修改' : '' },
          render[group] ? render[group]({ list, draft, saved, d, set: (patch) => setDraft({ ...draft, ...patch }) })
          : group === 'perm'
            ? h(PermTable, { fields: list, draft, saved, onChange: (patch) => setDraft({ ...draft, ...patch }) })
            : group === 'ask'
              ? h(React.Fragment, null,
                h(AskTable, { fields: list.filter((x) => x.row), presets: d.askPresets ?? [], draft, saved, onChange: (patch) => setDraft({ ...draft, ...patch }) }),
                h('div', { className: 'be-fields' }, list.filter((x) => !x.row).map((fld) => (fld.key === 'askGroups'
                  ? h(GroupPresetsField, { key: fld.key, fld, value: draft[fld.key], presets: d.askPresets ?? [], onChange: (v) => setDraft({ ...draft, [fld.key]: v }) })
                  : h(FieldInput, { key: fld.key, fld, value: draft[fld.key], def: d.defaults[fld.key], onChange: (v) => setDraft({ ...draft, [fld.key]: v }) })))))
              : h('div', { className: 'be-fields' }, list.map((fld) => h(FieldInput, { key: fld.key, fld, value: draft[fld.key], def: d.defaults[fld.key], onChange: (v) => setDraft({ ...draft, [fld.key]: v }) }))),
          bad.length > 0 && h('div', { className: 'be-warn' }, `配置文件里有超出范围的值（可能是手改过）：${bad.map((x) => x.error).join('；')}。不影响保存别的设置；改到范围内再保存这一组就行。`),
          h('div', { className: 'be-row' },
            h(Btn, { kind: 'primary', disabled: !dirty, onClick: () => save(group, label) }, '保存'),
            h(Btn, { onClick: () => reset(group) }, '恢复默认'),
            actions[group]?.(saved)));
      }),
      footer && h('div', { className: 'be-faint' }, `${footerText ?? (groups.some(([g]) => g === 'watch') ? '评论工具名重启 DSH 后生效，其他设置保存后生效。' : '保存后立即生效，不用重启 DSH。')}配置文件：${d.configFile}（只记和默认值不同的项）`));
  });
}

export { ConfigGroups, FieldInput, GROUPS };
