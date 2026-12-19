// 任务中心只读本地状态，不触发模型、联网或重新抽取冲浪计划。
import { loadConfig } from './config.js';
import { loadCredential } from './credential.js';
import { loadEngine } from './engine.js';
import { byEngine, byWake, inQuiet, loadInbox } from './inbox.js';
import { loadAuto, savedPlan } from './auto-surf.js';
import { videoQueue } from './video-jobs.js';
import { pausedTasks, taskStatus } from './task-state.js';
import { loadDrafts } from './act.js';
import { gateKind } from './gate.js';

function waitStats(items) {
  const retries = items.filter((x) => x.retry);
  const times = retries.map((x) => x.retry.after).filter(Number.isFinite);
  return {
    pending: items.length,
    waiting: retries.length,
    attempts: retries.reduce((n, x) => n + (x.retry.attempts ?? 0), 0),
    retryAt: times.length ? times.reduce((a, b) => Math.min(a, b)) : null,
  };
}

function nextPoll(at, cfg) {
  if (cfg.inboxQuietMode !== 'skip' || !inQuiet(cfg.inboxQuiet, new Date(at))) return at;
  const [h, m] = cfg.inboxQuiet.split('-')[1].split(':').map(Number);
  const end = new Date(at);
  end.setHours(h, m, 0, 0);
  if (end.getTime() <= at) end.setDate(end.getDate() + 1);
  return end.getTime();
}

export function taskCenter(cfg = loadConfig(), now = Date.now()) {
  const paused = pausedTasks();
  const inbox = loadInbox();
  const engine = loadEngine();
  const guard = engine.guard;
  const auto = savedPlan(loadAuto(), cfg, now);
  const last = auto.runs[0];
  const loggedIn = !!loadCredential();
  const drafts = loadDrafts();
  const quiet = inQuiet(cfg.inboxQuiet, new Date(now));
  const incoming = inbox.items.filter((x) => x.status === 'new');
  const schedule = (task, enabled, prev, next, error, extra) => {
    const state = taskStatus(task);
    const blocked = task === 'auto' ? '' : !loggedIn ? '需要登录 B站' : task === 'guard' && !cfg.ownerMid ? '需要设置主人 UID' : '';
    const hold = task !== 'auto' && quiet && cfg.inboxQuietMode !== 'normal';
    const status = state.active ? (state.active.stopping ? 'stopping' : 'running')
      : !enabled ? 'off' : paused.has(task) ? 'paused' : blocked ? 'blocked' : hold ? 'quiet' : 'ready';
    return { task, enabled, paused: paused.has(task), status, ...state, last: prev || null,
      next: enabled && !paused.has(task) && !blocked && next != null ? next : null,
      error: (enabled && blocked) || error || '', blocked: enabled && !!blocked, ...extra };
  };
  const upcoming = cfg.autoSurfOn ? auto.slots.filter((t) => !auto.done.includes(t)) : [];
  return {
    now, videos: videoQueue(), capacity: cfg.videoQueueMax,
    writePaused: cfg.writePaused, riskUntil: drafts.pausedUntil > now ? drafts.pausedUntil : null,
    approvals: drafts.list.filter((d) => d.status === 'pending' && now - d.createdAt <= cfg.draftMinutes * 60000).length,
    reports: engine.pendingReport.length, quietMode: cfg.inboxQuietMode,
    notifyOn: cfg.inboxNotifyPerHour > 0 && gateKind(cfg) !== 'builtin',
    manual: engine.decisions.filter((x) => x.action === 'manual').length,
    open: inbox.items.filter((x) => x.status === 'new' || x.status === 'notified').length,
    tasks: [
      schedule('inbox', cfg.inboxOn, inbox.lastPoll, nextPoll(Math.max(now, inbox.lastPoll + cfg.inboxPollSeconds * 1000), cfg), inbox.lastError,
        { ...waitStats(incoming.filter((x) => byEngine(x, cfg))), wake: incoming.filter((x) => byWake(x, cfg)).length, scans: Object.keys(inbox.baseline?.scans ?? {}).length }),
      schedule('guard', cfg.guardMode !== 'off', guard.lastPoll, nextPoll(Math.max(now, guard.lastPoll + cfg.guardIntervalMinutes * 60000), cfg), guard.lastError,
        { ...waitStats(guard.pending), scans: Object.keys(guard.scans).length }),
      schedule('auto', cfg.autoSurfOn, last?.at, upcoming[0] == null ? null : Math.max(now, upcoming[0]), last?.cancelled ? '' : last?.error,
        { pending: upcoming.length, planned: Boolean(auto.plan), done: auto.done.length }),
    ],
  };
}
