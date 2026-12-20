import { api, useRefreshOnShow, useView } from './api.js';
import { Btn, Card, ConfirmBtn, Loading } from './components.js';
import { fmtMs, when } from './helpers.js';
import { React, h, useEffect, useState } from './host.js';
import { amount } from './labels.js';
import { VideoList } from './storage.js';
import { ArchiveCard } from './archive.js';

// 任务中心只读本地快照。暂停保留配置，取消只作用于按钮所在的那次运行。
const TASK_LINKS = {
  inbox: ['收件箱', 'inbox', 'messages', 'inbox'],
  guard: ['守评论区', 'act', 'guard', 'guard'],
  auto: ['自己逛', 'surf', 'auto', 'autosurf'],
};
const TASK_LABEL = { off: '未开启', ready: '已安排', blocked: '需设置', paused: '已暂停', quiet: '安静时段', running: '运行中', stopping: '正在停止' };
function TaskRow({ row, now, quietMode, go, reload, toast }) {
  const [pending, setPending] = useState(false);
  const [name, tab, sub, group] = TASK_LINKS[row.task];
  const change = (operation) => {
    setPending(true);
    api.post('taskControl', { task: row.task, operation, runId: row.active?.id }).then(() => {
      toast(operation === 'cancel' ? '已请求取消本轮，已提交的操作无法撤回' : operation === 'pause' ? name + '已暂停调度' : name + '已恢复调度');
      reload();
    }, (e) => { toast(e.message, true); reload(); }).finally(() => setPending(false));
  };
  const auto = row.task === 'auto';
  const next = row.next == null ? (row.status === 'ready' && auto ? row.planned ? '本期已完成' : '等待排期' : '—')
    : row.next <= now ? '下轮检查时' : when(row.next);
  const summary = auto ? [`已执行 ${row.done} 次`, `计划剩余 ${row.pending} 次`] :
    [`待判断 ${row.pending} 条`, row.wake > 0 && `待转达 ${row.wake} 条`, row.scans > 0 && `续读 ${row.scans} 个来源`,
      row.waiting > 0 && `等待 ${row.waiting} 条`, row.attempts > 0 && `已失败 ${row.attempts} 次`,
      row.retryAt && (row.retryAt > now ? `最早重试 ${when(row.retryAt)}` : '已到重试时间')];
  const state = row.status;
  const status = row.active && row.paused ? TASK_LABEL[state] + ' · 已暂停调度' : TASK_LABEL[state];
  return h('section', { className: 'be-task', 'aria-label': name },
    h('div', { className: 'be-task-top' },
      h('div', { className: 'be-row' }, h('strong', null, name),
        h('span', { className: 'be-badge ' + (state === 'running' ? 'brand' : state === 'ready' ? 'ok' : '') }, status)),
      h('div', { className: 'be-row' },
        h('button', { type: 'button', className: 'be-link', onClick: () => go(tab, sub) }, '查看记录'),
        h('button', { type: 'button', className: 'be-link', onClick: () => go(tab, 'settings', group) }, '配置'),
        (row.enabled || row.paused) && h(Btn, { disabled: pending, onClick: () => change(row.paused ? 'resume' : 'pause') }, row.paused ? '恢复调度' : '暂停调度'),
        row.active && !row.active.stopping && h(ConfirmBtn, { key: row.active.id, disabled: pending, label: '取消本轮', confirmLabel: '确认取消？', onConfirm: () => change('cancel') }))),
    h('div', { className: 'be-task-data' },
      h('span', null, row.active ? row.active.phase + ' · ' + fmtMs(Math.max(0, now - row.active.started)) : row.cancelledAt ? '上轮取消 · ' + when(row.cancelledAt) : row.last ? '上次 ' + when(row.last) : '暂无执行记录'),
      h('span', null, '下次 ', h('b', null, next)),
      h('span', null, summary.filter(Boolean).join(' · '))),
    state === 'quiet' && h('span', { className: 'be-faint' }, quietMode === 'skip' ? '安静时段内不轮询' : '继续读取，稍后处理'),
    row.error && h('div', { className: 'be-err' }, (row.blocked ? '' : '上次异常 · ') + row.error));
}

function TaskCenter({ toast, active, go }) {
  const st = useView('tasks');
  useRefreshOnShow(active, st.reload);
  const busy = st.data?.tasks.some((r) => r.active) || st.data?.videos.length || st.data?.archive?.busy;
  useEffect(() => {
    if (!active || st.loading || st.error) return undefined;
    const timer = setTimeout(st.reload, busy ? 2000 : 10000);
    return () => clearTimeout(timer);
  }, [active, st.loading, st.error, busy, st.reload]);
  return h(Loading, { state: st }, (d) => {
    const link = (label, count, ...where) => h('button', { type: 'button', className: 'be-jumpstat', onClick: () => go(...where) },
      h('span', null, label), h('b', null, amount(count)), h('span', { 'aria-hidden': true }, '›'));
    return h(React.Fragment, null,
      h('div', { className: 'be-jumpstats' },
        link('待同意草稿', d.approvals, 'act', 'drafts'), link('收件箱待处理', d.open, 'inbox', 'messages'),
        link('需人工核实', d.manual, 'act', 'guard', 'manual'), link('评论通知积压', d.reports, 'inbox', 'settings', 'gate')),
      h(Card, { title: '后台任务', aside: h('button', { type: 'button', className: 'be-link', onClick: st.reload, disabled: st.loading }, st.loading ? '刷新中' : '刷新状态'),
        desc: '暂停调度会保留原设置，当前这一轮继续运行。取消本轮不会撤回已提交的操作。' },
        (d.writePaused || d.riskUntil) && h('div', { className: 'be-err' }, d.writePaused ? '写操作已全部暂停，读取和模型判断仍可运行。' : '风控暂停至 ' + when(d.riskUntil)),
        !d.notifyOn && d.reports > 0 && h('div', { className: 'be-err' }, '通知转达当前不可用，请检查门卫和每小时转达上限。'),
        h('div', null, d.tasks.map((row) => h(TaskRow, { key: row.task, row, now: d.now, quietMode: d.quietMode, go, toast, reload: st.reload })))),
      d.archive && h(ArchiveCard, { data: d.archive, go, toast, reload: st.reload }),
      h(VideoList, { rows: d.videos, capacity: d.capacity, toast, reload: st.reload }));
  });
}

export { TaskCenter };
