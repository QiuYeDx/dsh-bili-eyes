import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { DATA_DIR, loadConfig } from './config.js';
import { makeClient } from './look.js';
import { InputError } from './url.js';
import { dshQqGate } from './adapters/dsh-qq.js';
import { archiveTarget, ownerRequest, videoSources } from './archive-request.js';
import { checkArchive, saveMedia, cleanWork } from './archive-media.js';
import { fileIdentity } from './video-info.js';

const busy = (j) => ['waiting', 'starting', 'downloading', 'merging'].includes(j.state);
const label = { waiting: '排队中', starting: '正在获取视频', downloading: '下载中', merging: '合并校验中',
  done: '已保存', failed: '下载失败', cancelled: '已取消', interrupted: '下载中断' };
const digest = (s) => createHash('sha256').update(s).digest('hex');
const publicError = (e) => e instanceof InputError ? e.message : '无法获取或保存视频，请检查网络、账号权限和磁盘目录';
const size = (n) => (n / 1048576).toFixed(1) + ' MiB';
const matching = (a, b) => a.bvid === b.bvid && a.cid === b.cid;
// 复用已有文件不代表有权读取原任务。私聊只看本人的 QQ 任务，群里还要同群。
const visibleTo = (job, owner, groupRef) => !!owner && job.owner === owner && (!groupRef || job.groupRef === groupRef);
const taskId = /^[a-f\d]{8}$/;
// 群内结果不包含标题、目录、真实文件名、错误详情或其他会话信息。
const groupSummary = (j) => ['#' + j.id.slice(0, 8), label[j.state], j.height && j.height + 'p', j.bytes && size(j.bytes)].filter(Boolean).join(' · ');
// 给模型的是某一时刻的事实。未完成时不预测发出消息时的状态。
function saveResult(j, group, duplicate = false) {
  return JSON.stringify({
    id: j.id.slice(0, 8), state: j.state, phase: label[j.state], final: !busy(j),
    observedAt: new Date().toISOString(), duplicate, height: j.height, bytes: j.bytes,
    ...(group ? {} : { title: j.title, page: j.page, file: j.state === 'done' ? j.file : undefined, error: j.error }),
  });
}
const summary = (j) => [
  '#' + j.id.slice(0, 8), '《' + j.title + '》' + (j.pages > 1 ? ' P' + j.page : ''), label[j.state],
  j.height && j.height + 'p', j.bytes && size(j.bytes), j.error, j.state === 'done' && j.file,
].filter(Boolean).join(' · ');

function present(j) {
  try {
    const st = fs.lstatSync(j.file);
    return st.isFile() && st.size === j.bytes && (!j.identity || j.identity === fileIdentity(st));
  } catch { return false; }
}

// DSH 与本机预览可能共用同一目录。只允许持锁者恢复临时文件、写索引、执行下载。
function queueLock(file) {
  const lock = file + '.lock';
  const token = process.pid + ':' + randomUUID();
  let held = false;
  function state() {
    let value;
    try { value = fs.readFileSync(lock, 'utf8'); }
    catch (e) { if (e.code === 'ENOENT') return 'free'; throw e; }
    const pid = Number(value.split(':')[0]);
    if (Number.isSafeInteger(pid) && pid > 0) {
      try { process.kill(pid, 0); } // 只检查进程是否存在
      catch (e) { if (e.code === 'ESRCH') return 'stale'; }
    }
    return 'busy';
  }
  return {
    get held() { return held; },
    occupied: () => !held && state() === 'busy',
    acquire() {
      if (held) return;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (state() === 'stale') fs.unlinkSync(lock);
      try { fs.writeFileSync(lock, token, { flag: 'wx', mode: 0o600 }); }
      catch (e) {
        if (e.code === 'EEXIST') throw new InputError('另一实例正在下载，请在原来的任务中心操作');
        throw e;
      }
      held = true;
    },
    release() {
      if (!held) return;
      held = false;
      try { if (fs.readFileSync(lock, 'utf8') === token) fs.unlinkSync(lock); }
      catch { /* 锁仍存在时，后续写入会被拒绝 */ }
    },
  };
}

export function createArchive({ file = path.join(DATA_DIR, 'archive.json'), config = loadConfig, replyWindowMs = 2500,
  client = (cfg) => makeClient(cfg).client, gate = dshQqGate, transfer = saveMedia, resolve = archiveTarget } = {}) {
  let data, running, controller, notifying;
  const lock = queueLock(file);
  let generation = 0;
  // 只等本次 QQ 请求。等待超时、聊天取消都不影响已经受理的下载。
  const replies = new Map();
  function waitForResult(j, signal) {
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', finish);
        replies.delete(j);
        resolve(saveResult(j, !!j.groupRef));
      };
      const timer = setTimeout(finish, replyWindowMs);
      replies.set(j, finish);
      signal?.addEventListener('abort', finish, { once: true });
      if (signal?.aborted) finish();
    });
  }
  const persist = () => {
    if (!lock.held) throw new InputError('此任务由另一实例管理');
    const tmp = file + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600, flag: 'wx' });
      fs.renameSync(tmp, file);
    } finally { fs.rmSync(tmp, { force: true }); }
  };
  function load(recover = false) {
    if (lock.held && !recover) return;
    const next = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { jobs: [], used: {} };
    if (!Array.isArray(next.jobs) || next.jobs.some((j) => !j || typeof j.id !== 'string' || !Object.hasOwn(label, j.state)) ||
        !next.used || typeof next.used !== 'object' || Array.isArray(next.used)) throw new InputError('下载任务索引损坏，请检查本机存储');
    const interrupted = lock.occupied() ? [] : next.jobs.filter(busy);
    const root = recover && interrupted.length ? checkArchive(config()) : null;
    for (const j of interrupted) {
      j.state = 'interrupted';
      j.error = '上次未完成，可手动重试';
      if (recover && /^[\da-f-]{36}$/.test(j.id) && j.root === root) {
        try { cleanWork(path.join(j.root, '.bili-save-' + j.id)); } catch { /* 下次重试用新任务号 */ }
      }
    }
    data = next;
    if (recover && interrupted.length) persist();
  }

  function snapshot() {
    const cfg = config();
    try { load(); } catch { return { enabled: false, error: '下载任务索引读取失败', items: [] }; }
    return { enabled: cfg.archiveOn, directory: cfg.archiveDir, busy: data.jobs.some(busy), external: !lock.held && data.jobs.some(busy),
      items: data.jobs.slice(0, 50).map(({ owner, root, identity, groupRef, ...job }) => ({ ...job, label: label[job.state], active: busy(job) })) };
  }

  async function notify(j) {
    const cfg = config();
    if (!j.owner || !cfg.archiveNotify || cfg.gateMode !== 'dsh-qq' || j.state === 'cancelled') return;
    try {
      const ok = await gate(cfg).archiveNotice(j.owner, j.id.slice(0, 8));
      j.notice = ok ? 'requested' : 'failed';
    } catch { j.notice = 'failed'; }
    persist();
  }

  function releaseIfIdle() {
    if (!running && !notifying) lock.release();
  }

  // 私聊唤醒复用一个桥接任务，必须串行，但不能卡住下一条视频下载。
  function queueNotice(j) {
    const current = generation;
    const next = (notifying ?? Promise.resolve()).then(() => {
      if (generation === current) return notify(j);
    }).catch(() => { j.notice = 'failed'; }).finally(() => {
      if (notifying === next) notifying = null;
      releaseIfIdle();
    });
    notifying = next;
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
        if (j.groupRef && (!cfg.archiveGroup || cfg.gateMode !== 'dsh-qq')) throw new InputError('群聊下载已关闭');
        const result = await transfer(j, cfg, { client: client(cfg), signal: AbortSignal.any([stop.signal, AbortSignal.timeout(3600000)]),
          update: (fields) => { Object.assign(j, fields); if (fields.state) persist(); } });
        const st = fs.lstatSync(result.file);
        if (!st.isFile() || st.size !== result.bytes) throw new InputError('成品已移走或大小不符，请重试');
        Object.assign(j, result, { identity: fileIdentity(st), state: 'done' });
      } catch (e) {
        j.state = stop.signal.aborted ? 'cancelled' : 'failed';
        j.error = stop.signal.aborted ? '' : publicError(e);
      }
      controller = null;
      persist();
      const reply = replies.get(j);
      reply?.();
      // 私聊中已向当前对话交回最终结果，不再发第二份通知。
      if (j.owner && (!reply || j.groupRef)) queueNotice(j);
    }
  }

  function start() {
    if (!running) running = Promise.resolve().then(drain).catch(() => {
      for (const j of data.jobs.filter(busy)) Object.assign(j, { state: 'failed', error: '无法更新任务记录，请检查磁盘空间与权限' });
      for (const finish of replies.values()) finish();
    }).finally(() => {
      running = null;
      if (data.jobs.some(busy)) start();
      else releaseIfIdle();
    });
  }

  function cancel(id) {
    load();
    if (!lock.held) throw new InputError('当前实例没有可取消的任务');
    const j = data.jobs.find((x) => x.id === id && busy(x));
    if (!j) throw new InputError('没有找到可取消的任务');
    if (j.state === 'waiting') { j.state = 'cancelled'; persist(); replies.get(j)?.(); }
    else controller?.abort();
    return '已请求取消 #' + j.id.slice(0, 8);
  }

  async function enqueue(input, owner = '', groupRef = '', stillCurrent, signal) {
    load();
    const current = generation;
    const cfg = config();
    const root = checkArchive(cfg);
    if (input.exact > Number(cfg.archiveQuality)) throw new InputError('指定画质超过设置上限，请调整画质');
    const key = input.key && digest(input.key);
    if (key && data.used[key]) return '此请求已处理，请查进度或重新发起';
    if (lock.occupied()) throw new InputError('另一实例正在下载，请在原来的任务中心操作');
    let video;
    try { video = await resolve(input, client(cfg)); }
    catch (e) { throw new InputError(publicError(e)); }
    // 只在交给后台之前跟随本轮工具取消。成功入队后聊天结束不影响下载。
    if (signal?.aborted) throw new InputError('本轮调用已取消，没有新增下载任务');
    if (current !== generation) throw new InputError('插件已停止，请重新提交');
    if (stillCurrent && !stillCurrent()) throw new InputError('QQ 会话已改变，请重新提交');
    if (input.expectedCid && video.cid !== input.expectedCid) throw new InputError('这个分 P 的内容已变，请重新确认链接');
    const live = config();
    if (checkArchive(live) !== root || live.archiveQuality !== cfg.archiveQuality || (groupRef && !live.archiveGroup) ||
        (owner && (live.gateMode !== 'dsh-qq' || live.qqBridgeDir !== cfg.qqBridgeDir))) throw new InputError('保存配置已改变，请重新提交');
    const fresh = !lock.held;
    lock.acquire();
    try {
      if (fresh) load(true);
      return submit(video, owner, root, cfg, key, groupRef, signal);
    } finally {
      releaseIfIdle();
    }
  }

  function submit(video, owner, root, cfg, key, groupRef, signal) {
    if (key && data.used[key]) return '此请求已处理，请查进度或重新发起';
    const existing = data.jobs.find((j) => {
      if (j.root !== root || !matching(j, video)) return false;
      if (busy(j)) return j.exact === video.exact && j.ceiling === cfg.archiveQuality;
      const suitable = video.exact ? j.height === video.exact :
        j.height >= Number(cfg.archiveQuality) || (j.ceiling === cfg.archiveQuality && !j.exact);
      return j.state === 'done' && suitable && present(j);
    });
    if (!existing && data.jobs.filter(busy).length >= 6) throw new InputError('下载队列已满，请稍后再试');
    const j = existing ?? { ...video, id: randomUUID(), owner, groupRef, root, ceiling: cfg.archiveQuality, state: 'waiting', at: Date.now() };
    if (!existing) data.jobs.unshift(j);
    for (const [k, at] of Object.entries(data.used)) if (Date.now() - at > 86400000) delete data.used[k];
    if (key) data.used[key] = Date.now();
    try { persist(); } catch {
      if (!existing) data.jobs.shift();
      if (key) delete data.used[key];
      throw new InputError('无法写入下载任务记录');
    }
    const wait = owner && !existing && !running && replyWindowMs > 0;
    if (!existing) start();
    if (owner && !visibleTo(j, owner, groupRef)) return JSON.stringify({ duplicate: true, submitted: false });
    if (wait) return waitForResult(j, signal);
    if (owner) return saveResult(j, !!groupRef, !!existing);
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

  async function qq(args, sessionId, signal) {
    try {
      const current = generation;
      const cfg = config();
      if (!sessionId || cfg.gateMode !== 'dsh-qq' || !cfg.qqBridgeDir) throw new InputError('需要通过 dsh-qq 核实主人身份');
      if (signal?.aborted) throw new InputError('本轮调用已取消');
      const history = await gate(cfg).archiveMessages(sessionId, args.ownerText);
      if (signal?.aborted) throw new InputError('本轮调用已取消');
      if (current !== generation) throw new InputError('插件已停止，请重新提交');
      if (!history) throw new InputError(cfg.archiveGroup ? '无法核实当前 QQ 会话或主人身份' : '当前仅支持主人私聊，可在保存视频设置里开启主人群聊指令');
      const groupRef = history.groupId ? digest('group:' + history.groupId) : '';
      const live = config();
      if (live.gateMode !== 'dsh-qq' || live.qqBridgeDir !== cfg.qqBridgeDir) throw new InputError('QQ 会话已改变，请重新提交');
      if (groupRef && (!cfg.archiveGroup || !live.archiveGroup)) throw new InputError('群聊下载已关闭');
      const action = args.action;
      if (action === 'save') return await enqueue(ownerRequest(history, 'save', Date.now(), args), history.owner, groupRef, history.stillCurrent, signal);
      if (action !== 'status' && action !== 'cancel') throw new InputError('请选择保存、查询或取消');
      const req = groupRef || action === 'cancel' ? ownerRequest(history, action, Date.now(), args) : null;
      load();
      const scoped = data.jobs.filter((j) => visibleTo(j, history.owner, groupRef));
      // 明写了 #编号 却不完整时，不能回退成「取消唯一活动任务」。忽略链接自己的片段。
      const text = req?.text.normalize('NFKC').replace(/https?:\/\/\S+/gi, ' ') ?? '';
      const refs = new Set();
      for (const [, ref] of text.matchAll(/#\s*([a-z\d_]+)/gi)) {
        const value = ref.toLowerCase();
        if (taskId.test(value)) refs.add(value);
        else if (action === 'cancel') throw new InputError('请用 status 查询并填入完整的 8 位任务号');
      }
      const [named] = refs;
      const id = String(args.id ?? '').trim().replace(/^#/, '').toLowerCase();
      if (args.id != null && !taskId.test(id)) throw new InputError('请用 status 查询并填入完整的 8 位任务号');
      if (refs.size > 1 || (named && id && named !== id)) throw new InputError('任务号不一致，请核对主人指定的任务');
      const jobs = scoped.filter((j) => (!named || j.id.startsWith(named)) && (!id || j.id.startsWith(id)));
      if (action === 'status') {
        if (groupRef) {
          const active = jobs.filter(busy);
          const visible = active.length ? active : jobs.slice(0, 1);
          return visible.map(groupSummary).join('\n') || '本群没有找到对应下载任务';
        }
        return jobs.sort((a, b) => Number(busy(b)) - Number(busy(a))).slice(0, 6).map(summary).join('\n') || '没有找到下载任务';
      }
      const targets = jobs.filter(busy);
      if (groupRef && !targets.length) throw new InputError('本群没有可取消的对应任务');
      const hasVideoRef = args.url || videoSources(req.text).length;
      if (targets.length !== 1 || (!named && !id && hasVideoRef)) throw new InputError('请先用 status 查询，再根据主人意图用 id 选择要取消的任务');
      const key = digest(req.key);
      if (data.used[key]) throw new InputError('已处理过这条取消请求');
      data.used[key] = Date.now();
      const result = cancel(targets[0].id);
      persist();
      return result;
    } catch (e) { return publicError(e); }
  }

  function stop() {
    generation++;
    if (!lock.held) return;
    for (const j of data.jobs) {
      if (j.state === 'waiting') Object.assign(j, { state: 'interrupted', error: '插件已停止，可手动重试' });
    }
    controller?.abort();
    for (const finish of replies.values()) finish();
    persist();
  }

  async function idle() {
    while (running || notifying) await Promise.all([running, notifying]);
  }
  return { snapshot, local, qq, idle, stop };
}

export const archive = createArchive();
