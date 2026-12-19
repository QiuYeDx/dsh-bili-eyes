// 只读写隔离的临时目录。所有网络、门卫、模型和写操作都用模拟实现。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-eyes-085-'));
process.env.DSH_HOME = tmp;
const { DEFAULTS } = await import('../src/config.js');
const { saveCredential } = await import('../src/credential.js');
const { BiliClient } = await import('../src/bili-api.js');
const { loadInbox, saveInbox, deliver, markStored, checkInbox } = await import('../src/inbox.js');
const { loadEngine, saveEngine, processBatch, sendReport } = await import('../src/engine.js');
const { pollGuard } = await import('../src/guard.js');
const { pollInbox } = await import('../src/interact.js');
saveCredential({ cookies: { SESSDATA: 'mock', DedeUserID: '7' } });
const NOW = Date.UTC(2026, 11, 18, 4);
const H = 3600000;
const cfg = { ...DEFAULTS, guardMode: 'on', inboxOn: true, inboxQuiet: '', ownerMid: 42,
  inboxDm: false, guardDays: 0, inboxReplyMode: 'log', permReplyHome: 'auto', permReplyOut: 'auto' };
const withGate = { ...cfg, gateUrl: 'http://127.0.0.1:1/mock', inboxNotifyPerHour: 1 };
const empty = () => loadEngine(path.join(tmp, 'missing'));
const inbox = () => ({ ...loadInbox(path.join(tmp, 'missing')), baseline: { reply: 1, at: 1, dmSince: 0, dm: {} } });
const video = (aid) => ({ aid, bvid: 'BV' + String(aid).padStart(10, '0'), title: '测试' + aid, owner: true, pubdate: NOW / 1000 });
const message = (id) => ({ id, reply_time: NOW / 1000, user: { mid: 8 }, item: {
  source_content: '问题' + id, source_id: 900 + id, subject_id: 101, business_id: 1 } });
const row = (id, at = NOW) => ({ rpid: String(id), at, user: '路人', mid: 9, text: '评论' + id });
const item = (id) => ({ key: String(id), source: 'guard', oid: 101, root: String(id), parent: String(id),
  at: NOW, text: '问题' + id, user: { mid: 9 }, bvid: video(101).bvid });
const client = (overrides = {}) => ({
  unread: async () => ({ reply: 1, at: 1 }), atFeed: async () => ({ items: [] }),
  replyFeed: async () => ({ items: [] }), upVideos: async () => [],
  comments: async () => ({ list: [] }), card: async () => ({ name: '主人' }), ...overrides,
});
function startGuard(ids, cursor = NOW - 1000) {
  const st = empty();
  for (const id of ids) {
    const v = video(id);
    st.guard.videos[v.bvid] = v;
    if (cursor != null) st.guard.cursors[id] = cursor;
  }
  saveEngine(st);
}
function guard(c, options = {}) {
  return pollGuard({ cfg, now: NOW, force: true, deps: { writeClient: async () => c }, ...options });
}
const skip = async ({ user }) => JSON.stringify([...user.matchAll(/^\[(\d+)\]/gm)].map((m) => ({ k: Number(m[1]), cat: 'skip' })));

test('分页请求透传不透明 offset，保留大编号，缺少下一页参数要报错', async () => {
  const c = new BiliClient();
  const offset = '{"cursor":"abc+1"}';
  c.signed = async (url, params) => {
    assert.match(url, /reply\/wbi\/main$/);
    assert.equal(JSON.parse(params.pagination_str).offset, offset);
    return { cursor: { is_end: false, pagination_reply: { next_offset: 'next' } },
      replies: [{ rpid_str: '1234567890123456789', ctime: 99 }] };
  };
  const page = await c.comments(12, { offset });
  assert.equal(page.list[0].rpid, '1234567890123456789');
  assert.equal(page.next, 'next');
  c.signed = async () => ({ cursor: { is_end: false }, replies: [] });
  await assert.rejects(c.comments(12, { offset }), /分页/);
  c.request = async (url) => new URL(url).searchParams;
  assert.equal((await c.replyFeed({ id: 4, time: 7 })).get('reply_time'), '7');
  assert.equal((await c.atFeed({ id: 8, time: 9 })).get('at_time'), '9');
  assert.equal((await c.dmMessages(8, 20, 22)).get('end_seqno'), '22');
});

test('首次只记位置。同一秒新增的不同编号只处理一次', async () => {
  startGuard([1], null);
  let list = [row(1), row(2)];
  const c = client({ comments: async () => ({ list }) });
  assert.equal((await guard(c)).fresh, 0);
  list = [row(3), row(2), row(1), row(3)];
  assert.equal((await guard(c, { getAsk: () => skip })).fresh, 1);
  assert.equal((await guard(c)).fresh, 0);
  assert.deepEqual(loadEngine().decisions.map((d) => d.key), ['3']);
});

test('中间视频失败不影响两侧，重载落盘数据后补读失败视频', async () => {
  startGuard([1, 2, 3]);
  let bad = true;
  const c = client({ comments: async (id) => {
    if (bad && id === 2) throw Error('读不到');
    return { list: [row(id)] };
  } });
  const first = await guard(c);
  assert.match(first.error, /读不到/);
  const st = loadEngine();
  assert.deepEqual(st.guard.pending.map((x) => x.key), ['1', '3']);
  assert.equal(st.guard.cursors[2], NOW - 1000);
  bad = false;
  assert.equal((await guard(c, { now: NOW + 60000, getAsk: () => skip })).fresh, 1);
  assert.equal(loadEngine().decisions.length, 3);
  assert.equal(loadEngine().guard.pending.length, 0);
});

test('突发 83 条，跨页重复编号去重，排队超过 60 也不丢失', async () => {
  startGuard([1]);
  const rows = Array.from({ length: 83 }, (_, i) => row(i + 1));
  const c = client({ comments: async (_, { offset }) => {
    const i = Number(offset);
    return { list: rows.slice(i, i + 20), next: i + 20 < rows.length ? String(i + 19) : null };
  } });
  const result = await guard(c, { getAsk: () => skip });
  assert.equal(result.fresh, 83);
  assert.equal(result.pending, 71);
  for (let n = 0; n < 6; n++) assert.equal((await guard(c, { getAsk: () => skip })).fresh, 0);
  assert.equal(new Set(loadEngine().decisions.map((x) => x.key)).size, 83);
  assert.equal(loadEngine().guard.pending.length, 0);
});

test('翻页中断或游标循环时不越过缺口，超过单轮预算从断点继续', async () => {
  startGuard([1]);
  let fail = true;
  const offsets = [];
  const c = client({ comments: async (_, { offset }) => {
    const i = Number(offset);
    offsets.push(i);
    if (i === 2 && fail) throw Error('中断');
    return { list: [row(100 - i)], next: i < 11 ? String(i + 1) : null };
  } });
  assert.match((await guard(c)).error, /中断/);
  assert.equal(loadEngine().guard.cursors[1], NOW - 1000);
  const loop = client({ comments: async () => ({ list: [row(42)], next: 'abc' }) });
  assert.match((await guard(loop)).error, /分页/);
  fail = false;
  assert.equal((await guard(c)).fresh, 0);
  assert.equal(loadEngine().guard.scans[1].offset, '10');
  assert.equal(loadEngine().guard.cursors[1], NOW - 1000);
  offsets.length = 0;
  assert.equal((await guard(c, { getAsk: () => skip })).fresh, 12);
  assert.deepEqual(offsets, [10, 11]);
  assert.deepEqual(loadEngine().guard.scans, {});
});

test('收件箱部分失败先保存成功来源，下一轮未读数未变也会补查', async () => {
  saveEngine(empty());
  saveInbox(inbox());
  const c = client({ replyFeed: async () => ({ items: [message(2)] }), atFeed: async () => { throw Error('断网'); } });
  const first = await pollInbox({ cfg, deps: { client: c }, now: NOW });
  assert.match(first.error, /断网/);
  assert.equal(loadInbox().baseline.reply, 2);
  assert.equal(loadInbox().baseline.at, 1);
  assert.deepEqual(loadInbox().items.map((x) => x.id), ['r2']);
  c.atFeed = async () => ({ items: [message(3)] });
  const r = await pollInbox({ cfg, deps: { client: c }, now: NOW + 60000 });
  assert.equal(r.full, true);
  assert.deepEqual(loadInbox().items.map((x) => x.id), ['r2', 'a3']);
  assert.equal(loadInbox().lastError, '');
});

test('回复和私信跨页读取，失败的私信会话不带走其他来源的进度', async () => {
  const state = inbox();
  const dm = (n) => ({ msg_type: 1, sender_uid: 42, timestamp: 123, msg_seqno: n, content: '{"content":"私信"}' });
  const c = client({
    replyFeed: async (cur) => cur ? { items: [message(2), message(1)] }
      : { cursor: { is_end: false, id: 3, time: 123 }, items: [message(3)] },
    dmSessions: async () => ({ session_list: [{ talker_id: 42, unread_count: 2 }, { talker_id: 44, unread_count: 1 }] }),
    dmMessages: async (id, size, end) => {
      if (id === '44') throw Error('私信失败');
      return end ? { messages: [dm(1)] } : { has_more: 1, messages: [dm(2)] };
    },
  });
  const r = await checkInbox(c, { cfg: { ...cfg, inboxDm: true }, state, now: NOW });
  assert.match(r.error, /私信失败/);
  assert.deepEqual(r.added.map((x) => x.id).sort(), ['d42-1', 'd42-2', 'r2', 'r3']);
  assert.equal(state.baseline.dm['42'], 2);
  assert.equal(state.baseline.dm['44'], undefined);
});

test('收件箱保留全部待办，历史上限只影响已处理的记录', () => {
  const state = inbox();
  state.items = Array.from({ length: 510 }, (_, i) => ({ id: String(i), status: i < 210 ? 'new' : 'done' }));
  saveInbox(state);
  assert.equal(loadInbox().items.length, 410);
  assert.equal(loadInbox().items[0].id, '0');
});

test('收件箱检查中途人工标记不会被后保存的旧快照覆盖', async () => {
  const st = inbox();
  st.items.push({ id: 'r1', kind: 'reply', status: 'new', target: { oid: '1' } });
  saveInbox(st);
  let mark;
  const c = client({ replyFeed: async () => { mark = markStored(['r1'], 'done'); return { items: [message(2)] }; } });
  await pollInbox({ cfg, deps: { client: c }, force: true });
  assert.equal(await mark, 1);
  assert.deepEqual(loadInbox().items.map((x) => x.status), ['done', 'new']);
});

test('模型输出缺项只重试缺项，显式 skip 不重试，重载后按 1、2 分钟退避，第三次转人工', async () => {
  startGuard([1]);
  const c = client({ comments: async () => ({ list: [row(1), row(2)] }) });
  const prompts = [];
  const getAsk = () => async ({ user }) => {
    prompts.push(user);
    if (prompts.length === 1) return '[{"k":1,"cat":"skip"},{"k":2,"cat":"不认识"}]';
    if (prompts.length === 2) return '[{"k":1,';
    throw Error('模型超时');
  };
  for (const elapsed of [0, 30000, 60000, 120000, 180000, 240000]) await guard(c, { getAsk, now: NOW + elapsed });
  assert.equal(prompts.length, 3);
  assert.doesNotMatch(prompts[1], /评论1/);
  assert.match(prompts[1], /评论2/);
  assert.deepEqual(loadEngine().decisions.map((d) => d.action), ['skipped', 'manual']);
  assert.equal(loadEngine().guard.pending.length, 0);
});

test('收件箱重试不会误标忽略，等候时允许新消息先处理', async () => {
  saveInbox(inbox());
  saveEngine(empty());
  const c = client({ replyFeed: async () => ({ items: Array.from({ length: 13 }, (_, i) => message(i + 2)) }) });
  let asks = 0;
  const poll = (elapsed) => pollInbox({ cfg: { ...cfg, inboxReplyMode: 'notify' }, force: true, now: NOW + elapsed,
    getAsk: () => async (p) => ++asks === 1 ? 'oops' : skip(p), deps: { client: c, writeClient: async () => c } });
  assert.equal((await poll(0)).handled, 0);
  assert.equal(loadInbox().items[0].retry.attempts, 1);
  assert.equal((await poll(5000)).handled, 1);
  assert.equal((await poll(61000)).handled, 12);
  assert.ok(loadInbox().items.every((x) => x.status === 'ignored' && !x.retry));
});

test('间隔到期复用已生成的回复，改动问答备忘则重新判断', async () => {
  let calls = 0;
  const st = empty();
  const x = item(1);
  const ask = async () => { calls++; return '[{"k":1,"cat":"question","reply":"答案"}]'; };
  const run = (now) => processBatch([x], { cfg, ask, st, now, deps: { request: async () => ({ status: 'refused', wait: 20 }) } });
  await run(NOW);
  await run(NOW + 21000);
  assert.equal(calls, 1);
  st.notes[x.bvid] = '改了';
  await run(NOW + 42000);
  assert.equal(calls, 2);
});

test('小时额度耗尽后跳过等待项，重启后继续复用上一次判断，到期按最新权限执行', async () => {
  startGuard([1]);
  const st = loadEngine();
  st.decisions.push({ id: 'guard-0', action: 'replied', oid: '1', at: NOW });
  saveEngine(st);
  const c = client({ comments: async () => ({ list: [row(4)] }) });
  let asks = 0, writes = 0;
  const getAsk = () => async () => { asks++; return '[{"k":1,"cat":"question","reply":"好的"}]'; };
  const deps = { writeClient: async () => c, request: async () => { writes++; return { status: 'sent' }; } };
  for (const elapsed of [0, 300000, 600000, H + 1]) {
    await guard(c, { now: NOW + elapsed, cfg: { ...cfg, engPerVideoHour: 1 }, getAsk, deps });
  }
  assert.equal(asks, 1);
  assert.equal(writes, 1);
  assert.equal(loadEngine().guard.pending.length, 0);
});

test('发送期间中断，守评论区与收件箱按当时落盘状态恢复，均不二次回复', async () => {
  const c = client({ comments: async () => ({ list: [row(91)] }), replyFeed: async () => ({ items: [message(11)] }) });
  const getAsk = () => async () => '[{"k":1,"cat":"question","reply":"好的"}]';
  let snapshot, writes = 0;
  const deps = { client: c, writeClient: async () => c, request: async (req) => {
    writes++;
    snapshot = req.target.engine === 'guard' ? loadEngine() : loadInbox();
    return { status: 'sent', text: 'ok' };
  } };
  startGuard([1]);
  await guard(c, { deps, getAsk });
  assert.equal(snapshot.guard.pending[0].sending, true);
  saveEngine(snapshot);
  await guard(c, { deps, getAsk });
  assert.equal(loadEngine().decisions[0].action, 'manual');
  assert.equal(writes, 1);
  saveInbox(inbox());
  const poll = () => pollInbox({ cfg: { ...cfg, inboxReplyMode: 'engine' }, deps, getAsk, now: NOW, force: true });
  await poll();
  assert.equal(snapshot.items[0].sending, true);
  saveInbox(snapshot);
  await poll();
  assert.equal(loadInbox().items[0].engine.action, 'manual');
  assert.equal(writes, 2);
});

test('首次同秒跨页不补发旧评论，兼容只有时间戳的旧游标', async () => {
  startGuard([1], null);
  const c = client({ comments: async (_, { offset }) => offset
    ? { list: [row(1), row(9, NOW - 1000)] } : { list: [row(2)], next: 'second' } });
  await guard(c);
  assert.equal((await guard(c)).fresh, 0);
  assert.deepEqual(loadEngine().guard.cursorIds[1].sort(), ['1', '2']);
  startGuard([1], NOW);
  assert.equal((await guard(c)).fresh, 0);
});

test('发出结果未知不自动重发，保留失败原因', async () => {
  startGuard([1]);
  const c = client({ comments: async () => ({ list: [row(5)] }) });
  let writes = 0;
  const opts = { getAsk: () => async () => '[{"k":1,"cat":"question","reply":"好的"}]',
    deps: { writeClient: async () => c, request: async () => { writes++; throw Error('中断'); } } };
  await guard(c, opts);
  await guard(c, opts);
  assert.equal(writes, 1);
  assert.equal(loadEngine().decisions[0].action, 'failed');
  assert.match(loadEngine().decisions[0].why, /待核实/);
});

test('门卫异常保留全部积压，后续没有新内容也能按先后顺序多轮转达', async () => {
  const st = empty();
  st.pendingReport = ['旧一', '旧二'];
  const lines = Array.from({ length: 25 }, (_, i) => '消息' + i);
  assert.equal(await sendReport(lines, { cfg: withGate, st, now: NOW, persist: saveEngine,
    notifyImpl: async () => { throw Error('offline'); } }), false);
  assert.equal(loadEngine().pendingReport.length, 27);
  const texts = [];
  const deps = { client: client(), notify: async (_, text) => { texts.push(text); return true; } };
  saveInbox(inbox());
  for (const [hour, count] of [[0, 15], [0.5, 15], [1, 3], [2, 0]]) {
    await pollInbox({ cfg: withGate, now: NOW + hour * H, force: true, deps });
    assert.equal(loadEngine().pendingReport.length, count);
  }
  assert.equal(texts.length, 3);
  assert.match(texts[0], /旧一\n旧二\n消息0/);
  assert.match(texts[2], /消息24/);
});

test('收件箱与守评论区同时触发只占一个共享名额，失败不扣，下一小时恢复', async () => {
  const state = inbox();
  state.items = [{ id: 'd1', user: { mid: 42 }, status: 'new', kind: 'dm', text: '新消息' }];
  const st = empty();
  let sent = 0;
  const notifyImpl = async () => { sent++; return true; };
  const now = NOW + 4 * H;
  await Promise.all([deliver(state, withGate, { now, notifyImpl }),
    sendReport(['等一会儿'], { cfg: withGate, st, now, notifyImpl })]);
  assert.equal(sent, 1);
  assert.deepEqual(st.pendingReport, ['等一会儿']);
  assert.equal(await sendReport([], { cfg: withGate, st, now: now + H, notifyImpl }), true);
  assert.equal(sent, 2);
});

test('QQ 长消息按整条分组，安静时段不排空通知，守评论区空轮次也会重试', async () => {
  startGuard([1]);
  const st = loadEngine();
  st.pendingReport = ['甲'.repeat(300), '乙'.repeat(300)];
  saveEngine(st);
  const c = client();
  const texts = [];
  const deps = { writeClient: async () => c, notify: async (_cfg, text) => { texts.push(text); return true; } };
  const quiet = { ...cfg, gateMode: 'dsh-qq', qqBridgeDir: 'mock', inboxQuiet: '00:00-23:59' };
  await guard(c, { cfg: quiet, deps, force: false, now: NOW + 7 * H });
  assert.equal(texts.length, 0);
  await guard(c, { cfg: quiet, deps, now: NOW + 8 * H });
  assert.equal(texts.length, 1);
  assert.doesNotMatch(texts[0], /乙/);
  assert.equal(loadEngine().pendingReport.length, 1);
});
