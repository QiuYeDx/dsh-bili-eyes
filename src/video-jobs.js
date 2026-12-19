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
  job.controller.abort(new InputError('主人在设置页取消了视频任务'));
  if (!job.started) jobs.delete(job.key);
  return true;
}
let tail = Promise.resolve();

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

// 只有最后一位等待者取消时才终止共享任务。计时从出队开始，超时立即通知调用方。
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
      if (!job.waiters) {
        job.controller.abort(signal.reason);
        if (!job.started) jobs.delete(job.key);
      }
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
  if (same || jobs.size >= (cfg.videoQueueMax ?? 8)) throw new InputError('分镜队列已满或正在结束上一次任务，请稍后再试');
  const job = { id: randomUUID(), key, kind, at: Date.now(), waiters: 0,
    title: fileDuration == null ? meta.title : '本机视频', controller: new AbortController(), started: false };
  jobs.set(key, job);
  job.promise = tail.then(async () => {
    job.started = true;
    const active = job.controller.signal;
    active.throwIfAborted();
    const cached = hit();
    if (cached) return cached;
    const live = currentConfig(cfg);
    const limited = count(kind) >= live.maxPerHour * (kind === 'zoom' ? 2 : 1);
    applyEnv(cfg);
    const timer = setTimeout(() => {
      stats.timeouts++;
      job.controller.abort(new VideoTimeout('视频处理超过 ' + timeout + ' 秒'));
    }, timeout * 1000);
    try {
      const r = await render({ signal: active, limited, max: live.maxPerHour });
      active.throwIfAborted();
      if (r.pngs.length) {
        counts[kind].push(Date.now());
        stats.rendered++;
        // 临时故障不覆盖接下来的重试机会。仍计入观看次数。
        if (r.meta?.login !== 'unknown' && ![r.meta?.subtitle, r.meta?.transcript].some((s) => s?.endsWith('-failed')))
          writeResult(key, r.text, r.pngs, currentConfig(cfg), r.meta);
      }
      return r;
    } finally { clearTimeout(timer); }
  }).finally(() => { if (jobs.get(key) === job) jobs.delete(key); });
  tail = job.promise.catch(() => {});
  return join(job, signal, false);
}
