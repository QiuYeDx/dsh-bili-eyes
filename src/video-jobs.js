import { randomUUID } from 'node:crypto';
import { applyEnv, currentConfig } from './config.js';
import { InputError } from './url.js';
import { readResult, writeResult } from './result-cache.js';

const jobs = new Map();
const counts = { watch: [], zoom: [] };
const stats = { hits: 0, merged: 0, rendered: 0, timeouts: 0 };

export class VideoTimeout extends InputError {}

export function videoQueue() {
  return Array.from(jobs.values(), (job) => ({
    id: job.id, title: job.title, kind: job.kind, at: job.at, waiters: job.waiters,
    status: job.controller.signal.aborted ? 'stopping' : job.started ? 'active' : 'waiting',
  }));
}

export function cancelVideo(id) {
  const job = [...jobs.values()].find((j) => j.id === id);
  if (!job || job.controller.signal.aborted) return false;
  abortJob(job, new InputError('主人在设置页取消了视频任务'));
  return true;
}
let tail = Promise.resolve();

// 未开始的任务可以立刻释放名额；已开始的任务必须等 render 真正退出。
// 用对象身份保护同 key 的后继任务，不让旧任务的清理误删新的任务。
function abortJob(job, reason) {
  if (job.controller.signal.aborted) return;
  clearTimeout(job.timer);
  if (!job.started && jobs.get(job.key) === job) jobs.delete(job.key);
  job.controller.abort(reason);
}

function count(kind) {
  const cutoff = Date.now() - 3600000;
  const times = counts[kind];
  while (times.length && times[0] <= cutoff) times.shift();
  return times.length;
}

export function videoUsage(cfg) {
  return { ...stats, running: jobs.size, watched: count('watch'), zoomed: count('zoom'),
    maxPerHour: cfg.maxPerHour, zoomMax: cfg.maxPerHour * 2, capacity: cfg.videoQueueMax };
}

// 只有最后一位等待者取消时才终止共享任务。计时从入队开始，超时立即通知调用方。
// 分镜库内不支持取消的阶段仍占用串行槽位，直到它真正结束，避免多个 ffmpeg 同时抢资源。
function join(job, signal, shared) {
  job.waiters++;
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn, value) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', cancel);
      job.controller.signal.removeEventListener('abort', stop);
      job.waiters--;
      fn(value);
    };
    const stop = () => done(reject, job.controller.signal.reason);
    const cancel = () => {
      done(reject, signal.reason);
      if (!job.waiters) abortJob(job, signal.reason);
    };
    signal?.addEventListener('abort', cancel, { once: true });
    job.controller.signal.addEventListener('abort', stop, { once: true });
    job.promise.then((r) => done(resolve, shared ? { ...r, cached: true, shared: true } : r), (e) => done(reject, e));
  });
}

export async function runVideo({ key, cfg, meta, kind = 'watch', timeout, signal, fileDuration }, render) {
  signal?.throwIfAborted();
  const hit = () => {
    const cached = readResult(key, currentConfig(cfg));
    if (!cached) return null;
    stats.hits++;
    return { ...cached, cached: true, meta: { ...meta, ...cached.meta, sheets: cached.pngs.length },
      ...(fileDuration == null ? {} : { duration: fileDuration }) };
  };
  const existing = hit();
  if (existing) return existing;
  const same = jobs.get(key);
  if (same && !same.controller.signal.aborted) {
    stats.merged++;
    return join(same, signal, true);
  }
  // 已超时或取消的渲染可能还占着唯一的槽位；不要继续堆积新请求。
  // 先查缓存及健康的同 key 请求，避免让已有可用结果或共享任务受影响。
  if ([...jobs.values()].some((j) => j.started && j.controller.signal.aborted))
    throw new VideoTimeout('上一条视频任务仍在收尾，暂时无法开始新分镜，请稍后再试');
  if (same || jobs.size >= (cfg.videoQueueMax ?? 8)) throw new InputError('分镜队列已满，请稍后再试');
  const job = { id: randomUUID(), key, kind, at: Date.now(), waiters: 0,
    title: fileDuration == null ? meta.title : '本机视频', controller: new AbortController(), started: false };
  jobs.set(key, job);
  const deadline = performance.now() + timeout * 1000;
  const active = job.controller.signal;
  const expire = () => {
    if (active.aborted) return;
    stats.timeouts++;
    abortJob(job, new VideoTimeout(job.started
      ? '视频处理超过 ' + timeout + ' 秒（含排队时间），底层任务可能仍在收尾'
      : '视频排队超过 ' + timeout + ' 秒，尚未开始处理，请稍后再试'));
  };
  job.timer = setTimeout(expire, timeout * 1000);
  const checkDeadline = () => {
    if (performance.now() >= deadline) expire();
    active.throwIfAborted();
  };
  job.promise = tail.then(async () => {
    checkDeadline();
    job.started = true;
    const cached = hit();
    if (cached) return cached;
    const live = currentConfig(cfg);
    const limited = count(kind) >= live.maxPerHour * (kind === 'zoom' ? 2 : 1);
    applyEnv(cfg);
    checkDeadline();
    const r = await render({ signal: active, limited, max: live.maxPerHour });
    checkDeadline();
    if (r.pngs.length) {
      counts[kind].push(Date.now());
      stats.rendered++;
      // 临时故障不覆盖接下来的重试机会。仍计入观看次数。
      if (r.meta?.login !== 'unknown' && ![r.meta?.subtitle, r.meta?.transcript].some((s) => s?.endsWith('-failed')))
        writeResult(key, r.text, r.pngs, currentConfig(cfg), r.meta);
    }
    return r;
  }).finally(() => {
    clearTimeout(job.timer);
    if (jobs.get(key) === job) jobs.delete(key);
  });
  tail = job.promise.catch(() => {});
  return join(job, signal, false);
}
