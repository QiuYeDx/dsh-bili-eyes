import { api, useRefreshOnShow, useView } from './api.js';
import { Btn, Card, Loading, Meter, RANGES, Seg } from './components.js';
import { React, h, useEffect, useState } from './host.js';
import { amount, sourceNames } from './labels.js';
import { LoginCard } from './login.js';

// ── 概览 ─────────────────────────────────────────────────────────────────

function UsageCard({ data, go }) {
  const [period, setPeriod] = useState('1');
  if (!data || data.error) return h(Card, { title: '模型用量' }, h('p', { className: 'be-err' }, data?.error || '请重启 DSH 后再查看用量'));
  const selected = data.periods.find((p) => p.days === Number(period));
  const today = data.periods[0];
  const names = sourceNames;
  const metric = (label, value) => h('div', null, h('span', { className: 'be-faint' }, label), h('b', null, value));
  return h(Card, { title: '模型用量', aside: h(Seg, { options: RANGES.slice(0, 3), value: period, onChange: setPeriod, small: true, label: '用量周期' }) },
    data.warning && h('div', { className: 'be-err' }, data.warning),
    h('div', { className: 'be-usage-grid' },
      metric('模型调用', amount(selected.calls) + ' 次'),
      metric('总 Token', amount(selected.total)),
      metric('输入 Token', amount(selected.input)),
      metric('输出 Token', amount(selected.output)),
      metric('缓存读取占输入', selected.input ? (100 * selected.cached / selected.input).toFixed(1) + '%' : '—'),
      metric(selected.unpriced && selected.cost != null ? '已定价部分' : '费用估算', selected.cost == null ? '—' : '¥' + selected.cost.toFixed(4))),
    period === '1' && data.dailyTokens > 0 && h(Meter, { label: '今日总预算', used: today.total, max: data.dailyTokens }),
    period === '1' && data.autoSurfDailyTokens > 0 && h(Meter, { label: '自己逛预算', used: today.auto, max: data.autoSurfDailyTokens }),
    h('div', { className: 'be-row' },
      ...Object.entries(selected.sources).map(([key, value]) => h('span', { key, className: 'be-badge' }, `${names[key] ?? key} · ${amount(value.input + value.output)} Token`)),
      h('span', { className: 'sp' }),
      h('button', { className: 'be-link', type: 'button', onClick: () => go('settings', 'budget') }, '设置预算与单价')),
    h('button', { className: 'be-link', type: 'button', style: { alignSelf: 'flex-start' }, onClick: () => go('billing') }, '查看每日趋势与费用明细'),
    h('div', { className: 'be-faint' }, [
      '仅统计插件直接调用的模型，含缓存输入，不含主会话、语音识别和视频附件。',
      selected.estimated > 0 && `${selected.estimated} 次用量含估算值。`,
      selected.unpriced > 0 && `${selected.unpriced} 次未配置单价，费用未计入。`,
      selected.errors > 0 && `模型异常 ${selected.errors} 次。`,
    ].filter(Boolean).join(' ')));
}

function Overview({ toast, active, go }) {
  const st = useView('overview');
  useRefreshOnShow(active, st.reload);   // 切回概览时刷新（她调用、试看都会改用量和待办）
  const [login, setLogin] = useState(null);
  useEffect(() => { if (st.data) setLogin(st.data.login); }, [st.data]);
  const [showChecks, setShowChecks] = useState(false);
  // 一键下载 ffmpeg：点了之后每秒问一次进度，下完刷新检查
  const [dl, setDl] = useState(null);
  useEffect(() => {
    if (!dl?.running) return undefined;
    const t = setInterval(() => api.post('ffmpegState').then((r) => {
      setDl(r.install);
      if (!r.install.running) { toast(r.install.error ? `下载失败：${r.install.error}` : `ffmpeg 装好了（${r.install.done?.ffmpeg}）`, Boolean(r.install.error)); st.reload(); }
    }, () => {}), 1000);
    return () => clearInterval(t);
  }, [dl?.running]);
  const install = () => api.post('ffmpegInstall').then((r) => setDl(r.install), (e) => toast(e.message, true));
  return h(Loading, { state: st }, (d) => {
    const u = d.usage; const t = d.todo;
    const bad = d.checks.filter((x) => !x.ok && !x.optional);
    const optional = d.checks.filter((x) => !x.ok && x.optional);
    const open = showChecks || bad.length > 0;
    const next = t.autoSurf.next ? new Date(t.autoSurf.next).toTimeString().slice(0, 5) : '';
    const row = (label, value, hot, link, onClick) => h(React.Fragment, { key: label },
      h('span', null, label), h('b', { className: hot ? 'hot' : '' }, value),
      h('button', { type: 'button', className: 'be-link', onClick }, link));
    return h(React.Fragment, null,
      h('div', { className: 'be-grid' },
        login && h(LoginCard, { login, toast, onChange: (l) => { setLogin(l); st.reload(); } }),
        h(Card, { title: '待办和今天' },
          h('div', { className: 'be-todo' },
            row('待同意的草稿', `${t.drafts} 条`, t.drafts > 0, '去处理', () => go('act', 'drafts')),
            row('收件箱待处理', t.paused?.includes('inbox') ? '已暂停' : t.inboxOn ? `${t.inbox} 条` : '没开', t.inbox > 0, '去看', () => go('inbox', 'messages')),
            row('自己逛', t.paused?.includes('auto') ? '已暂停' : t.autoSurf.on ? (next ? `下次 ${next}` : t.autoSurf.planned ? '今天逛完了' : '等待排期') : '没开', false, '去看', () => go('surf', 'auto')),
            row('今天的写操作', `${t.writes} 次`, false, '看记录', () => go('act', 'log'))),
          h('div', { className: 'be-row' },
            h('button', { type: 'button', className: 'be-link', onClick: () => go('tasks') }, '管理后台与视频任务'),
            h('button', { type: 'button', className: 'be-link', onClick: () => go('downloads') }, '查看下载记录')))),
      h(Card, { title: '最近一小时', aside: '视频与搜索' },
        h('div', { className: 'be-hourly' },
          h(Meter, { label: '新看的视频', used: u.watched, max: u.maxPerHour }),
          h(Meter, { label: '放大看', used: u.zoomed, max: u.zoomMax }),
          h(Meter, { label: '搜索', used: u.searched, max: u.maxFindPerHour })),
        h('div', { className: 'be-faint' }, `本次启动后生成 ${u.rendered} 次 · 命中缓存 ${u.hits} 次 · 合并 ${u.merged} 次 · 超时 ${u.timeouts} 次`),
          u.running > 0 && h('div', null, h('span', { className: 'be-spin', style: { marginRight: 8 } }), `正在看${u.running > 1 ? `（还有 ${u.running - 1} 个排队）` : ''}`)),
      h(UsageCard, { data: d.modelUsage, go }),
      h(Card, { title: '安装检查', aside: `v${d.version}` },
        open
          ? h(React.Fragment, null,
            h('p', { className: 'be-desc' }, '带 ! 的缺了会影响基本功能；带 – 的是可选项，缺了只是少一些功能。'),
            h('ul', { className: 'be-checks' }, d.checks.map((x) => {
              const ins = x.id === 'ffmpeg' ? (dl ?? x.install) : null;
              return h('li', { key: x.id, className: 'be-check' },
                h('span', { className: `be-dot ${x.ok ? 'ok' : x.optional ? 'opt' : 'bad'}` }, x.ok ? '✓' : x.optional ? '–' : '!'),
                h('div', { style: { minWidth: 0 } }, h('div', { style: { overflowWrap: 'anywhere' } }, x.label), x.hint && h('div', { className: 'be-faint', style: { overflowWrap: 'anywhere' } }, x.hint),
                  x.go && h('div', { className: 'be-row' }, h(Btn, { onClick: () => go(...x.go) }, '去设置')),
                  ins && (ins.running
                    ? h('div', { className: 'be-row' }, h('span', { className: 'be-spin' }), h('span', { className: 'be-faint' }, ins.phase || '下载中'))
                    : !x.ok && h('div', { className: 'be-row' }, h(Btn, { kind: 'primary', onClick: install }, '下载 ffmpeg'), ins.error && h('span', { className: 'be-err' }, ins.error)))));
            })),
            h('div', { className: 'be-row' }, h(Btn, { onClick: () => { st.reload(); toast('已刷新'); } }, '重新检查'), !bad.length && h(Btn, { onClick: () => setShowChecks(false) }, '收起')))
          : h('div', { className: 'be-sumline' },
            h('span', { className: 'be-dot ok' }, '✓'),
            h('span', null, `基本功能都正常${optional.length ? `，${optional.length} 个可选项没配（${optional.map((x) => ({ login: 'B站登录', owner: '主人 UID', asr: '语音识别', inbox: '收件箱', ytdlp: 'yt-dlp', gate: '门卫', disk: '下载目录' }[x.id] ?? (x.id.startsWith('dshqq:') ? 'dsh-qq 补丁' : x.id))).join('、')}）` : ''}`),
            h('button', { type: 'button', className: 'be-link', onClick: () => setShowChecks(true) }, '展开'))));
  });
}

export { Overview };
