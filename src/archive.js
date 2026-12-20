import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { DATA_DIR, loadConfig } from './config.js';
import { makeClient } from './look.js';
import { InputError } from './url.js';
import { dshQqGate } from './adapters/dsh-qq.js';
import { archiveTarget, ownerRequest, videoSources } from './archive-request.js';
import { checkArchive, saveMedia, cleanWork } from './archive-media.js';

const busy = (j) => ['waiting', 'starting', 'downloading', 'merging'].includes(j.state);
const label = { waiting: '排队中', starting: '正在获取视频', downloading: '下载中', merging: '合并校验中',
  done: '已保存', failed: '下载失败', cancelled: '已取消', interrupted: '下载中断' };
const digest = (s) => createHash('sha256').update(s).digest('hex');
const publicError = (e) => e instanceof InputError ? e.message : '无法获取或保存视频，请检查网络、账号权限和磁盘目录';
const size = (n) => (n / 1048576).toFixed(1) + ' MiB';
const matching = (a, b) => a.bvid === b.bvid && a.cid === b.cid;
const summary = (j) => [
  '#' + j.id.slice(0, 8), '《' + j.title + '》' + (j.pages > 1 ? ' P' + j.page : ''), label[j.state],
  j.height && j.height + 'p', j.bytes && size(j.bytes), j.error, j.state === 'done' && j.file,
].filter(Boolean).join(' · ');

function present(j) {
  try {
    const st = fs.lstatSync(j.file);
    return st.isFile() && st.size === j.bytes;
  } catch { return false; }
}

export function createArchive({ file = path.join(DATA_DIR, 'archive.json'), config = loadConfig,
  client = (cfg) => makeClient(cfg).client, gate = dshQqGate, transfer = saveMedia, resolve = archiveTarget } = {}) {
  let data, running, controller;
  const persist = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  function load() {
    if (data) return;
    const next = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { jobs: [], used: {} };
    if (!Array.isArray(next.jobs) || !next.used) throw new InputError('下载任务索引损坏，请检查本机存储');
    const interrupted = next.jobs.filter(busy);
    for (const j of interrupted) {
      j.state = 'interrupted';
      j.error = '上次未完成，可手动重试';
      if (/^[\da-f-]{36}$/.test(j.id) && j.root === path.resolve(config().archiveDir || '.')) {
        try { cleanWork(path.join(j.root, '.bili-save-' + j.id)); } catch { /* 下次重试用新任务号 */ }
      }
    }
    data = next;
    if (interrupted.length) persist();
  }

  function snapshot() {
    const cfg = config();
    try { load(); } catch { return { enabled: false, error: '下载任务索引读取失败', items: [] }; }
    return { enabled: cfg.archiveOn, directory: cfg.archiveDir, busy: data.jobs.some(busy),
      items: data.jobs.slice(0, 50).map(({ owner, root, ...job }) => ({ ...job, label: label[job.state], active: busy(job) })) };
  }

  async function notify(j) {
    const cfg = config();
    if (!j.owner || !cfg.archiveNotify || cfg.gateMode !== 'dsh-qq' || j.state === 'cancelled') return;
    try {
      const ok = await gate(cfg).archiveNotice(j.owner, '【B站视频】' + summary(j));
      j.notice = ok ? 'sent' : 'failed';
    } catch { j.notice = 'failed'; }
    persist();
  }

  async function drain() {
    for (;;) {
      const j = data.jobs.findLast((x) => x.state === 'waiting');
      if (!j) return;
      const stop = controller = new AbortController();
      const cfg = config();
      j.state = 'starting';
      persist();
      try {
        if (checkArchive(cfg) !== j.root || cfg.archiveQuality !== j.ceiling) throw new InputError('保存目录或画质已更改，请重新提交');
        const result = await transfer(j, cfg, { client: client(cfg), signal: AbortSignal.any([stop.signal, AbortSignal.timeout(3600000)]),
          update: (fields) => { Object.assign(j, fields); if (fields.state) persist(); } });
        Object.assign(j, result, { state: 'done' });
      } catch (e) {
        j.state = stop.signal.aborted ? 'cancelled' : 'failed';
        j.error = stop.signal.aborted ? '' : publicError(e);
      }
      controller = null;
      persist();
      await notify(j);
    }
  }

  function start() {
    if (!running) running = Promise.resolve().then(drain).catch(() => {
      for (const j of data.jobs.filter(busy)) Object.assign(j, { state: 'failed', error: '无法更新任务记录，请检查磁盘空间与权限' });
    }).finally(() => { running = null; if (data.jobs.some(busy)) start(); });
  }

  function cancel(id) {
    load();
    const j = data.jobs.find((x) => x.id === id && busy(x));
    if (!j) throw new InputError('没有找到可取消的任务');
    if (j.state === 'waiting') { j.state = 'cancelled'; persist(); }
    else controller?.abort();
    return '已请求取消 #' + j.id.slice(0, 8);
  }

  async function enqueue(input, owner = '') {
    load();
    const cfg = config();
    const root = checkArchive(cfg);
    if (input.exact > Number(cfg.archiveQuality)) throw new InputError('指定画质超过设置上限，请调整画质');
    const key = input.key && digest(input.key);
    const seen = () => key && data.used[key];
    if (seen()) return '此请求已处理，请查进度或重新发起';
    let video;
    try { video = await resolve(input, client(cfg)); }
    catch (e) { throw new InputError(publicError(e)); }
    if (input.expectedCid && video.cid !== input.expectedCid) throw new InputError('这个分 P 的内容已变，请重新确认链接');
    if (seen()) return '此请求已处理，请查进度或重新发起';
    const existing = data.jobs.find((j) => j.root === root && matching(j, video) &&
      (busy(j) ? j.exact === video.exact && j.ceiling === cfg.archiveQuality :
        j.state === 'done' && (video.exact ? j.height === video.exact : j.height >= Number(cfg.archiveQuality) || j.ceiling === cfg.archiveQuality && !j.exact) && present(j)));
    if (!existing && data.jobs.filter(busy).length >= 6) throw new InputError('下载队列已满，请稍后再试');
    const j = existing ?? { ...video, id: randomUUID(), owner, root, ceiling: cfg.archiveQuality, state: 'waiting', at: Date.now() };
    if (!existing) data.jobs.unshift(j);
    for (const [k, at] of Object.entries(data.used)) if (Date.now() - at > 86400000) delete data.used[k];
    if (key) data.used[key] = Date.now();
    try { persist(); } catch {
      if (!existing) data.jobs.shift();
      if (key) delete data.used[key];
      throw new InputError('无法写入下载任务记录');
    }
    if (!existing) start();
    return (existing ? '没有重复下载。' : '') + summary(j);
  }

  async function local(body) {
    load();
    if (body.operation === 'cancel') return cancel(body.id);
    if (body.operation === 'retry') {
      const j = data.jobs.find((x) => x.id === body.id && ['failed', 'cancelled', 'interrupted'].includes(x.state));
      if (!j) throw new InputError('没有可重试的任务');
      return enqueue({ sources: [j.bvid], requestedPage: j.page, exact: j.exact, expectedCid: j.cid });
    }
    if (body.operation !== 'save') throw new InputError('未知操作');
    const sources = videoSources(String(body.url ?? '').trim());
    return enqueue({ sources, requestedPage: body.page ? Number(body.page) : undefined, exact: null });
  }

  async function qq(args, sessionId) {
    try {
      const cfg = config();
      if (!sessionId || cfg.gateMode !== 'dsh-qq' || !cfg.qqBridgeDir) throw new InputError('仅支持 dsh-qq 主人私聊');
      const history = await gate(cfg).archiveMessages(sessionId);
      if (!history) throw new InputError('仅支持主人私聊，无法核实当前会话');
      const action = args.action;
      if (action === 'save') return await enqueue(ownerRequest(history, 'save'), history.owner);
      load();
      const jobs = data.jobs.filter((x) => x.owner === history.owner && (!args.id || x.id.startsWith(args.id)));
      if (action === 'status') return jobs.slice(0, 5).map(summary).join('\n') || '没有找到下载任务';
      if (action !== 'cancel') throw new InputError('请选择保存、查询或取消');
      const req = ownerRequest(history, 'cancel');
      const named = req.text.match(/#?([a-f\d]{8})\b/i)?.[1]?.toLowerCase();
      const candidates = data.jobs.filter((j) => j.owner === history.owner && busy(j));
      const targets = candidates.filter((j) => (!named || j.id.startsWith(named)) && (!args.id || j.id.startsWith(args.id)));
      if (targets.length !== 1 || (candidates.length > 1 && !named)) throw new InputError('请先查询进度，再说「取消下载 #任务号」');
      const key = digest(req.key);
      if (data.used[key]) throw new InputError('已处理过这条取消请求');
      data.used[key] = Date.now();
      const result = cancel(targets[0].id);
      persist();
      return result;
    } catch (e) { return publicError(e); }
  }

  return { snapshot, local, qq, idle: () => running, stop: () => controller?.abort() };
}

export const archive = createArchive();
