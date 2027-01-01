import { createHash, randomUUID } from 'node:crypto';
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

// The decoder keeps its existing capacity, hourly limit and user cancellation.
// A QQ arrival can release the foreground tool without starting a second
// download, extra model turn or unsolicited notification when the job finishes.
export function groupVideoWindows(open, {ttl=120000,maxJobs=12,maxBytes=24*1024*1024}={}) {
  const active=new Set();
  const inbound=Symbol('group delivery');
  let held=0;
  function remove(job,cancel=false) {
    if (!active.delete(job)) return;
    clearTimeout(job.timer);
    held-=job.bytes;
    if (cancel && !job.done) job.controller.abort(new InputError('本次分镜已取消'));
  }
  function expire(job,ms) {
    clearTimeout(job.timer);
    job.timer=setTimeout(()=>remove(job,true),ms);
    job.timer.unref?.();
  }
  function start(session,digest,run) {
    const controller=new AbortController();
    const job={session,digest,controller,clients:0,bytes:0,done:false};
    active.add(job);
    expire(job,660000);
    job.promise=Promise.resolve().then(()=>{controller.signal.throwIfAborted();return run(controller.signal);})
      .then(value=>({value}),error=>({error})).then(out=>{
        job.done=true;
        if (!active.has(job)) return out;
        const r=out.value;
        job.bytes=(r?.pngs??[]).reduce((n,png)=>n+(png?.length??0),Buffer.byteLength(r?.text??''));
        held+=job.bytes;
        for(const old of active) {
          if (held<=maxBytes) break;
          if (old.done && !old.clients) remove(old);
        }
        if (held>maxBytes) remove(job);
        else expire(job,ttl);
        return out;
      });
    job.promise.catch(()=>remove(job));
    return job;
  }
  async function view({row,args,exec,origin,bvid,cfg,settings},run) {
    const session=exec?.agent?.session;
    const signal=exec?.signal;
    signal?.throwIfAborted();
    if (!session?.id || !signal || exec.parent || !['look','zoom'].includes(row) || origin?.level!=='full') return run(signal);
    let scope;
    try {scope=open(exec);} catch { /* a host without the bridge keeps normal tool semantics */ }
    if (!scope?.valid?.() || !scope.watch) return run(signal);
    // Matching the same parameters alone is insufficient. Recheck the caller,
    // permissions, account/settings and the live session on each pickup.
    const keyOf=config=>createHash('sha256').update(JSON.stringify([row,bvid,
      Object.keys(args).sort().map(k=>[k,args[k]]),origin.asker,origin.who?.id,origin.chat?.id,config])).digest('hex');
    const digest=keyOf(cfg);
    let job=Array.from(active).find(j=>j.session===session && j.digest===digest);
    if (!job && active.size>=maxJobs) throw new InputError('待取的分镜较多，先处理现有的吧');
    job??=start(session,digest,run);
    job.clients++;
    const stop=new AbortController();
    const cancelled=AbortSignal.any([signal,job.controller.signal]);
    let onAbort,deferred=false;
    try {
      const cancel=new Promise((_,reject)=>{
        onAbort=()=>reject(cancelled.reason);
        if(cancelled.aborted) onAbort();else cancelled.addEventListener('abort',onAbort,{once:true});
      });
      const watch=job.done?job.promise:Promise.resolve().then(()=>scope.watch(stop.signal))
        .then(ready=>ready?inbound:job.promise,()=>job.promise);
      const out=await Promise.race([job.promise,watch,cancel]);
      cancelled.throwIfAborted();
      if (session!==exec.agent?.session || !scope.valid() || (settings && keyOf(settings())!==digest)) throw new InputError('会话已经变化，不交付旧的分镜');
      if (out===inbound) {
        deferred=true;
        return {text:JSON.stringify({state:'pending',reason:'incoming',tool:exec.name,
          note:'先处理随附的群消息，没有附上时再查未读。分镜还在处理，不能说已看过。需要时用同一工具和原参数取回，不要循环查询。'}),
          pngs:[],pending:true};
      }
      if (out.error) throw out.error;
      return out.value;
    } finally {
      cancelled.removeEventListener('abort',onAbort);
      stop.abort();
      job.clients--;
      if (!job.clients && !deferred) remove(job,true);
    }
  }
  function dispose(session) {
    for(const job of active) if(!session || job.session===session) remove(job,true);
  }
  return {view,dispose};
}
