// 任务中心与费用汇总：所有检查均在临时 DSH_HOME 下运行，无需登录或联网。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-0100-'));
process.env.DSH_HOME = home;
const { DEFAULTS, DATA_DIR, loadConfig, saveConfig } = await import('../src/config.js');
const { taskCenter } = await import('../src/task-center.js');
const { taskControl, taskStatus, beginTask, pausedTasks } = await import('../src/task-state.js');
const { autoSurfOnce, pollAutoSurf, ensurePlan, savedPlan, AUTO_FILE } = await import('../src/auto-surf.js');
const { pollGuard } = await import('../src/guard.js');
const { pollInbox } = await import('../src/interact.js');
const { loadEngine, saveEngine } = await import('../src/engine.js');
const { saveCredential } = await import('../src/credential.js');
const { loadInbox, saveInbox } = await import('../src/inbox.js');
const { makeApiHandler } = await import('../src/api.js');
const { usageReport, meter } = await import('../src/model-usage.js');
const { runVideo } = await import('../src/video-jobs.js');
const { request } = await import('../src/act.js');

const cfg = { ...DEFAULTS, ownerMid: 11, guardMode: 'on', inboxOn: true, inboxDm: false,
  inboxQuiet: '', inboxReplyMode: 'engine', permReplyHome: 'auto', permReplyOut: 'auto',
  autoSurfOn: true, autoSurfWindow: '08:00-21:00', autoSurfMin: 1, autoSurfMax: 1 };
const now = new Date(2026, 11, 18, 12).getTime();
const handler = makeApiHandler();
async function api(view, body, crossSite = false) {
  const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []),
    { headers: crossSite ? { 'sec-fetch-site': 'cross-site' } : {}, method: body ? 'POST' : 'GET', url: '/api/bili-eyes?view=' + view });
  let status, result;
  await handler(req, { writeHead(s) { status = s; }, end(text) { result = JSON.parse(text); } });
  return { status, ...result };
}
const task = (kind, options = cfg, at = now) => taskCenter(options, at).tasks.find((r) => r.task === kind);
const control = (task, operation, runId) => taskControl({ task, operation, runId });
const cancel = (name) => control(name, 'cancel', taskStatus(name).active.id);
const fake = { card: async () => ({ name: '测试' }), upVideos: async () => [], comments: async () => ({ list: [] }),
  unread: async () => ({}), replyFeed: async () => ({ items: [] }), atFeed: async () => ({ items: [] }) };

test('未开启、未登录、缺主人 UID 三种状态明确，面板不自动生成随机计划', () => {
  assert.ok(taskCenter(DEFAULTS, now).tasks.every((x) => x.status === 'off' && !x.next));
  assert.equal(task('inbox').status, 'blocked');
  assert.equal(task('auto').next, null);
  assert.ok(!fs.existsSync(AUTO_FILE));
  saveCredential({ cookies: { SESSDATA: 'test-cookie', DedeUserID: '77' } });
  assert.match(task('guard', { ...cfg, ownerMid: 0 }).error, /UID/);
  assert.equal(task('guard').status, 'ready');
});

test('暂停调度跨模块重载生效，恢复保留用户开关和权限', async () => {
  saveConfig({ guardMode: 'on', permReplyHome: 'approve' });
  const initial = loadConfig();
  for (const name of ['inbox', 'guard', 'auto']) control(name, 'pause');
  try {
    const fresh = await import('../src/task-state.js?reload');
    assert.deepEqual([...fresh.pausedTasks()].sort(), ['auto', 'guard', 'inbox']);
    assert.ok(taskCenter(cfg, now).tasks.every((r) => r.status === 'paused' && !r.next));
    assert.match((await pollInbox({ cfg, force: true })).error, /暂停/);
    assert.match((await pollGuard({ cfg, force: true })).error, /暂停/);
    assert.equal(await pollAutoSurf({ cfg, now }), null);
    assert.equal((await autoSurfOnce({ cfg })).paused, true);
  } finally {
    for (const name of ['inbox', 'guard', 'auto']) control(name, 'resume');
  }
  assert.deepEqual(loadConfig(), initial);
  assert.equal(task('guard').status, 'ready');
});

test('任务控制接口只接受已知任务和动作，拒绝跨站修改，不改变写权限', async () => {
  const body = { action: 'taskControl', operation: 'pause', task: 'guard' };
  assert.equal((await api('', body, true)).status, 403);
  assert.equal((await api('', { ...body, task: '__proto__' })).status, 400);
  assert.equal((await api('', { ...body, operation: 'start' })).status, 400);
  assert.equal(pausedTasks().size, 0);
  assert.equal((await api('', body)).paused, true);
  assert.equal((await api('tasks')).tasks.find((x) => x.task === 'guard').status, 'paused');
  assert.equal((await api('', { ...body, operation: 'resume' })).paused, false);
});

test('旧运行编号和重复取消不会影响下一轮，暂停后本轮仍运行', async () => {
  const prior = beginTask('auto', '准备');
  prior.finish();
  const current = beginTask('auto', '浏览');
  try {
    control('auto', 'pause');
    assert.equal(task('auto').status, 'running');
    assert.equal(current.signal.aborted, false);
    assert.throws(() => control('auto', 'cancel', prior.id));
    assert.equal(current.signal.aborted, false);
    const r = await api('', { action: 'taskControl', task: 'auto', operation: 'cancel', runId: current.id });
    assert.equal(r.stopping, true);
    assert.equal(task('auto').status, 'stopping');
    assert.throws(() => cancel('auto'));
  } finally { current.finish(); control('auto', 'resume'); }
  assert.equal(task('auto').active, null);
});

test('守评论区、收件箱在跨午夜安静时段内区分停查和先攒着', () => {
  const at = new Date(2026, 11, 18, 23, 40).getTime();
  const quiet = { ...cfg, inboxQuiet: '23:00-06:00', inboxQuietMode: 'skip' };
  for (const id of ['inbox', 'guard']) {
    const state = task(id, quiet, at);
    assert.equal(state.status, 'quiet');
    assert.equal(state.next, new Date(2026, 11, 19, 6).getTime());
    assert.equal(task(id, { ...quiet, inboxQuietMode: 'hold' }, at).next, at);
    assert.equal(task(id, { ...quiet, inboxQuietMode: 'normal' }, at).status, 'ready');
  }
});

test('只展示已经生成的计划，多次查看不会改变下次时间，忽略过期的时间窗', () => {
  const plan = ensurePlan({ day: '', slots: [], runs: [], done: [] }, cfg, now, () => 0.4);
  fs.writeFileSync(AUTO_FILE, JSON.stringify(plan));
  assert.equal(task('auto').next, plan.slots[0]);
  assert.equal(task('auto').next, plan.slots[0]);
  assert.deepEqual(savedPlan(plan, cfg, now + 10 * 3600000).slots, []);
  assert.deepEqual(savedPlan(plan, { ...cfg, autoSurfMin: 0 }, now).slots, []);
  assert.deepEqual(JSON.parse(fs.readFileSync(AUTO_FILE)), plan);
});

test('显示积压、分页、重试次数与最近错误，不把私信、凭据、通知原文带到面板', () => {
  const state = loadInbox();
  state.items = [{ kind: 'dm', status: 'new', text: '秘密私信' }, { kind: 'reply', status: 'new', target: { oid: '100' }, retry: { after: now + 2000, attempts: 2 } }];
  state.lastPoll = now - 1000;
  saveInbox(state);
  const engine = loadEngine();
  engine.guard = { ...engine.guard, lastPoll: now - 2000, pending: [{ retry: { after: now + 7, attempts: 1 } }, {}], lastError: '超时', scans: { 1: {} } };
  engine.pendingReport = ['通知原文'];
  engine.decisions = [{ action: 'manual' }];
  saveEngine(engine);
  const snapshot = taskCenter(cfg, now);
  assert.equal(snapshot.reports, 1);
  assert.equal(snapshot.manual, 1);
  assert.equal(snapshot.open, 2);
  assert.equal(task('inbox').attempts, 2);
  assert.equal(task('inbox').wake, 1);
  assert.equal(task('inbox').next, now - 1000 + cfg.inboxPollSeconds * 1000);
  assert.equal(task('guard').scans, 1);
  assert.equal(task('guard').retryAt, now + 7);
  assert.equal(task('guard').error, '超时');
  assert.doesNotMatch(JSON.stringify(snapshot), /秘密私信|通知原文|test-cookie/);
  saveInbox({ ...state, items: [] });
  saveEngine(loadEngine(path.join(home, 'empty')));
});

test('视频排队可通过同一个任务中心查看和取消，显式取消不影响调度状态', async () => {
  const p = runVideo({ key: 'test', cfg, fileDuration: 2, timeout: 5, meta: { title: 'private-file' } },
    ({ signal }) => new Promise((resolve) => signal.addEventListener('abort', () => resolve({ pngs: [] }))));
  const result = assert.rejects(p, /取消/);
  const { videos } = await api('tasks');
  assert.equal(videos.length, 1);
  assert.equal(videos[0].title, '本机视频');
  assert.equal((await api('', { action: 'cancelVideo', id: videos[0].id })).cancelled, true);
  await result;
  assert.equal(pausedTasks().size, 0);
});

test('守评论区在模型判断时取消，未发的回复保留到下一轮', async () => {
  const st = loadEngine();
  st.guard.pending = [{ source: 'guard', key: 'a', oid: 1, parent: 2, root: 2, text: '你好', user: { mid: 3 } }];
  saveEngine(st);
  let sent = 0;
  const deps = { writeClient: async () => fake, request: async () => { sent++; return { status: 'sent' }; } };
  const answer = '[{"k":1,"cat":"question","reply":"你好"}]';
  const r = await pollGuard({ cfg, force: true, deps, getAsk: () => async () => { cancel('guard'); return answer; } });
  assert.equal(r.cancelled, true);
  assert.equal(sent, 0);
  assert.equal(loadEngine().guard.pending.length, 1);
  assert.equal(taskStatus('guard').active, null);
  await pollGuard({ cfg, force: true, deps, getAsk: () => async () => answer });
  assert.equal(sent, 1);
  assert.equal(loadEngine().guard.pending.length, 0);
});

test('收件箱在分类中取消不会丢失消息或消耗失败重试次数', async () => {
  const st = loadInbox();
  st.items = [{ id: 'r1', status: 'new', kind: 'reply', text: '问题', user: { mid: 8 }, target: { oid: 2, type: 1, parent: 4, root: 4 } }];
  saveInbox(st);
  const deps = { client: fake, writeClient: async () => fake };
  const r = await pollInbox({ cfg, force: true, deps, getAsk: () => async () => { cancel('inbox'); throw Error('cancel'); } });
  assert.equal(r.cancelled, true);
  assert.equal(loadInbox().items[0].status, 'new');
  assert.equal(loadInbox().items[0].retry, undefined);
  assert.equal(taskStatus('inbox').active, null);
});

test('自动冲浪在决策前取消，模型和互动均不执行', async () => {
  let decisions = 0;
  const r = await autoSurfOnce({ cfg: { ...cfg, permLikeOut: 'auto' }, ask: async () => { decisions++; }, deps: {
    surf: async () => { cancel('auto'); return { items: [{ title: '测试' }] }; },
  } });
  assert.equal(decisions, 0);
  assert.equal(r.cancelled, true);
  assert.equal(taskStatus('auto').active, null);
});

test('自动互动等待间隔中取消，不会发送第二个操作', async () => {
  let calls = 0;
  const r = await autoSurfOnce({ cfg: { ...cfg, permLikeOut: 'auto' }, ask: async () => '{"likes":[1]}', deps: {
    surf: async () => ({ items: [{ title: '测试', bvid: 'BV1xx411c7mD' }] }),
    ownerName: async () => '用户', writeClient: async () => ({ view: async () => ({ aid: 1 }) }),
    request: async () => { calls++; return { status: 'refused', wait: 5 }; },
    sleep: async () => cancel('auto'),
  } });
  assert.equal(calls, 1);
  assert.equal(r.cancelled, true);
});

test('取消信号传到模型流，不影响手动冲浪的独立模型请求', async () => {
  const run = beginTask('auto', '浏览');
  try {
    let stopped = false;
    const llm = { async *stream({ signal }) {
      cancel('auto');
      stopped = signal.aborted;
      yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } };
    } };
    const opts = { messages: [], system: '', maxTokens: 20, provider: 'demo', model: 'test' };
    for await (const _ of meter(llm, cfg, 'auto').stream(opts)) { /* drain */ }
    assert.equal(stopped, true);
    const other = { async *stream({ signal }) {
      assert.ok(!signal?.aborted);
      yield { type: 'usage', usage: { inputTokens: 2, outputTokens: 2 } };
    } };
    for await (const _ of meter(other, cfg, 'surf').stream(opts)) { /* drain */ }
  } finally { run.finish(); }
});

test('已取消的后台请求在提交锁中被拦截，不产生实际写入', async () => {
  const ctl = new AbortController();
  ctl.abort();
  let writes = 0;
  const r = await request({ kind: 'like', payload: { aid: 21 }, target: { oid: '21' } },
    { cfg: { ...cfg, permLikeOut: 'auto' }, via: 'background', client: { likeVideo: async () => { writes++; } }, signal: ctl.signal });
  assert.equal(r.cancelled, true);
  assert.equal(writes, 0);
});

const usageRow = (date, scope, model) => ({
  date, scope, model, calls: 1, input: 1000, output: 350, cached: 400, written: 100, estimated: 0, errors: 0,
});
const ledger = path.join(DATA_DIR, 'model-usage.json');
const feeCfg = { ...cfg, tokenRates: 'p/m 2 0.5 6' };

test('费用面板按来源、模型、日期汇总相同，跨月补齐零用量日期', () => {
  fs.writeFileSync(ledger, JSON.stringify([usageRow('2026-11-29', 'auto', 'p/m'), usageRow('2026-12-01', 'inbox', 'p/m'), usageRow('2026-12-01', 'auto', 'p/unknown')]));
  const p = usageReport(feeCfg, new Date(2026, 11, 1), true).periods;
  assert.deepEqual(p.map((x) => x.daily.length), [1, 7, 30]);
  assert.deepEqual(p[1].daily.slice(-3).map(([k, x]) => [k, x.calls]), [['2026-11-29', 1], ['2026-11-30', 0], ['2026-12-01', 2]]);
  const fee = (600 * 2 + 400 * 0.5 + 350 * 6) / 1e6;
  assert.equal(p[1].cost, fee * 2);
  assert.equal(p[1].sources.auto.cost, fee);
  assert.equal(p[1].sources.auto.unpriced, 1);
  assert.equal(p[1].models.find(([k]) => k === 'p/unknown')[1].cost, null);
  assert.equal(p[1].daily[5][1].cost, null);
  assert.deepEqual(p[1].unpricedModels, ['p/unknown']);
  assert.equal(p[1].total, 4050);
  assert.equal(p[1].auto, 2700);
});

test('零单价与未定价有区别，费率更新后回算历史，不改动原始记录', () => {
  const date = new Date(2026, 11, 1);
  const before = fs.readFileSync(ledger, 'utf8');
  const zero = usageReport({ ...cfg, tokenRates: 'p/m 0 0 0' }, date, true).periods[0];
  assert.equal(zero.cost, 0);
  assert.equal(zero.unpriced, 1);
  const unpriced = usageReport(cfg, date, true).periods[0];
  assert.equal(unpriced.cost, null);
  assert.equal(unpriced.unpriced, 2);
  assert.equal(fs.readFileSync(ledger, 'utf8'), before);
});

test('账本异常可见，不用零费用冒充成功；概览仍能读取轻量报告', async () => {
  fs.writeFileSync(ledger, 'bad');
  const broken = await api('billing');
  assert.match(broken.report.error, /无法读取/);
  fs.writeFileSync(ledger, '[]');
  const empty = await api('billing');
  assert.ok(empty.report.periods.every((p) => p.calls === 0 && p.cost === null && p.daily.length === p.days));
  assert.equal(usageReport(cfg).periods[0].daily, undefined);
});
