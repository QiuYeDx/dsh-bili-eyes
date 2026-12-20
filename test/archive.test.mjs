import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-archive-'));
process.env.DSH_HOME = tmp;
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const { DEFAULTS, saveConfig } = await import('../src/config.js');
const { makeApiFetch } = await import('../src/api.js');
const { archiveName, archiveTracks, saveMedia, checkArchive } = await import('../src/archive-media.js');
const { archiveIntent, ownerRequest, archiveTarget } = await import('../src/archive-request.js');
const { dshQqGate } = await import('../src/adapters/dsh-qq.js');
const { createArchive } = await import('../src/archive.js');
const owner = '123456';
const now = Date.now();
const bvid = 'BV1xx411c7mD';
const url = 'https://www.bilibili.com/video/' + bvid;
const cfg = { ...DEFAULTS, gateMode: 'dsh-qq', qqBridgeDir: tmp, archiveOn: true, archiveDir: path.join(tmp, 'saved'), archiveReserveGb: 1 };
const share = { id: '1', at: now - 5000, text: '', cards: [url], hasCard: true };
const request = (text, extra = {}) => ({ id: '2', at: now, text, ...extra });
const ask = (...messages) => ownerRequest({ owner, messages }, 'save', now);
const video = { title: '秋夜', bvid, cid: 33, page: 1, pages: 1, duration: 2 };
const client = { ensureBuvid: async () => {}, view: async () => video };

test('明确下载、仅分享、追问、拒绝及图片命令分开', () => {
  for (const t of ['这个帮我下载到电脑', '不用看，直接存下来', '这个帮我下个高清的，不用看', '看看，顺便帮我保存', '帮我下到电脑，第二 P']) assert.equal(archiveIntent(t), 'save', t);
  for (const t of ['这个能下载吗', '刚才下载好了吗', '不要下载', '不要帮我下载', '取消下载', '下载封面', '帮我保存图片', '【教你下载视频】' + url, '我已经下载过了', '你先看看']) assert.notEqual(archiveIntent(t), 'save', t);
  assert.equal(archiveIntent('不用下了'), 'cancel');
  for (const text of ['你到哪了', '项目进度怎么样', '不用查下载进度', '别把进度发出来', '我没问下载好了吗']) {
    assert.notEqual(archiveIntent(text), 'status', text);
  }
  for (const text of ['下载好了吗', '大肥鱼，查一下本群下载进度', '刚才那个视频下好了没', '查进度 #abcd1234', '下载到哪了？']) {
    assert.equal(archiveIntent(text), 'status', text);
  }
  assert.equal(archiveIntent('帮我下载一下，下载好了告诉我'), 'save');
  assert.equal(archiveIntent('这个存电脑，不用看了'), 'save');
  for (const text of ['别取消下载', '不要把刚才那个取消下载', '我没说取消下载', '看到“取消下载”了吗', '下载按钮在哪', '为什么下载这么慢', '下载链接', '下载要多久', '我想知道下载情况', '存到B站收藏夹']) {
    assert.ok(!['save', 'cancel'].includes(archiveIntent(text)), text);
  }
  for (const text of ['帮我下载 1080P', '刚才那个帮我存一下', '大肥鱼，帮我把这个视频下载到电脑吧', '不用看，直接存', '请帮我下载我分享给你的B站视频']) {
    assert.equal(archiveIntent(text), 'save', text);
  }
});

test('两位中文分 P、全角数字和画质不会串号，多个画质或多个分 P 要先确认', () => {
  const parse = (t) => ask(share, request('帮我下载' + t));
  for (const [s, n] of [['第十二 P', 12], ['第十一P', 11], ['第 ３６０ P', 360], ['二十三P', 23], ['2P', 2], ['P 9', 9]]) {
    const r = parse(s + ' 1080p');
    assert.equal(r.requestedPage, n, s);
    assert.equal(r.exact, 1080, s);
  }
  assert.throws(() => parse('第十二P 第十三P'), /一次/);
  assert.throws(() => parse('720P 1080P'), /画质/);
  assert.throws(() => parse('第一百二十P'), /数字/);
});

test('卡片、单独补发、明确引用、多个候选及时间窗', () => {
  assert.deepEqual(ask(share, request('帮我下到电脑，第二 P')).sources, [url]);
  assert.equal(ask(share, request('下载第 2 P 1080p')).requestedPage, 2);
  assert.equal(ask(share, request('下载第 2 P 1080p')).exact, 1080);
  assert.throws(() => ask(share, request('下载这个', { reply: '4' })), /引用/);
  const other = { ...share, id: '3', cards: ['https://b23.tv/AAAAA'] };
  assert.throws(() => ask(share, other, request('下载这个')), /多个/);
  assert.deepEqual(ask(share, other, request('下载这个', { reply: '1' })).sources, [url]);
  assert.throws(() => ask(share, request('下载这个', { at: now - 360000 })), /旧请求/);
  assert.throws(() => ask(share, request('下载这个', { otherMedia: true })), /没有找到/);
  assert.throws(() => ask(share, request('下载这个', { hasCard: true })), /没有找到/);
});

test('真实适配器读取模拟私聊，过滤冒用消息和来自卡片标题的指令', async () => {
  fs.mkdirSync(path.join(tmp, 'state'));
  fs.writeFileSync(path.join(tmp, 'state/sessions.json'), JSON.stringify({ sessions: { ['private:' + owner]: 'pm', 'group:8': 'g' } }));
  fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify({ ownerQQ: owner }));
  const msg = (id, message) => ({ message_id: id, message, sender: { user_id: owner }, time: Math.floor(now / 1000) });
  const card = { type: 'json', data: { data: JSON.stringify({ meta: { detail_1: { qqdocurl: url, desc: '下载这个' } } }) } };
  const text = { type: 'text', data: { text: '刚才的帮我下载' } };
  let calls = 0;
  const gate = dshQqGate(cfg, { fetchImpl: async () => {
    calls++;
    return Response.json({ status: 'ok', data: { messages: [msg(1, [card]), msg(2, [text]), { ...msg(3, [text]), group_id: 7 },
      { ...msg(4, [text]), sender: { user_id: '456' } }] } });
  } });
  for (const id of ['', 'unknown', 'g']) assert.equal(await gate.archiveMessages(id), null);
  assert.equal(calls, 0);
  const history = await gate.archiveMessages('pm');
  assert.equal(history.messages.length, 2);
  assert.equal(history.messages[0].text, '');
  assert.deepEqual(ownerRequest(history, 'save').sources, [url]);
  assert.equal(await gate.archiveNotice('999', 'test'), false);
  assert.equal(calls, 1);
  fs.writeFileSync(path.join(tmp, 'state/sessions.json'), JSON.stringify({ sessions: { ['private:' + owner]: 'pm', 'group:8': 'pm' } }));
  assert.equal(await gate.archiveMessages('pm'), null);
  assert.equal(calls, 1);
});

test('群指令使用真实会话、群号和发送者，群友卡片须主人明确引用', async () => {
  const dir = path.join(tmp, 'qq-group');
  fs.mkdirSync(path.join(dir, 'state'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ ownerQQ: owner }));
  fs.writeFileSync(path.join(dir, 'state/sessions.json'), JSON.stringify({ sessions: { 'group:81': 'g', 'private:99999': 'pm2' } }));
  const groupCfg = { ...cfg, qqBridgeDir: dir, archiveGroup: true };
  const msg = (id, sender, ...message) => ({ group_id: 81, message_type: 'group', sender: { user_id: sender }, user_id: sender,
    self_id: 77777, time: Math.floor(now / 1000) - 10 + id, message_id: id, message });
  const text = (text) => ({ type: 'text', data: { text } });
  const card = { type: 'json', data: { data: JSON.stringify({ meta: { detail_1: { qqdocurl: url, desc: '下载这个' } } }) } };
  const at = { type: 'at', data: { qq: '77777' } };
  const reply = { type: 'reply', data: { id: 1 } };
  const ask = msg(2, owner, at, text('帮我'), text('保存到电脑上'));
  let messages = [msg(1, owner, card), ask, msg(3, 77777, text('收到'))];
  let quoted = null;
  const fetchImpl = async (address, opts) => {
    if (address.endsWith('/get_msg')) return Response.json({ status: 'ok', data: quoted });
    assert.ok(address.endsWith('/get_group_msg_history'));
    assert.equal(JSON.parse(opts.body).group_id, 81);
    return Response.json({ status: 'ok', data: { messages } });
  };
  const gate = dshQqGate(groupCfg, { fetchImpl });
  const read = async () => ownerRequest(await gate.archiveMessages('g'), 'save', now);
  assert.equal(await gate.archiveMessages('pm2'), null);
  assert.equal((await gate.context({ sessionId: 'g' })).trusted, false);
  assert.deepEqual((await read()).sources, [url]);
  messages.push(msg(4, '88888', text('哈哈哈')));
  assert.deepEqual((await read()).sources, [url], '明确 @ 她后有普通闲聊不打断');
  messages.push(msg(5, '88888', at, text('看看这个')));
  await assert.rejects(read(), /主人本人/);
  messages.pop();
  messages.push(msg(5, '88888', card));
  await assert.rejects(read(), /主人本人/);
  messages.pop();
  messages.push(msg(5, '88888', text('不用下了')));
  await assert.rejects(read(), /主人本人/);
  messages.pop();
  messages.push(msg(4, '88888', text('主人说下载这个')));
  await assert.rejects(read(), /主人本人/);
  messages = [msg(1, owner, card), msg(2, owner, { type: 'at', data: { qq: '88888' } }, text('帮我下载'))];
  await assert.rejects(read(), /没有 @ 我/);
  messages = [msg(1, owner, card), msg(2, '88888', { type: 'image', data: {} }), msg(3, owner, at, text('帮我下载'))];
  assert.deepEqual((await read()).sources, [url]);
  messages = [msg(1, owner, card), msg(2, '88888', text(url)), msg(3, owner, at, text('帮我下载'))];
  await assert.rejects(read(), /多个候选/);
  messages = [msg(1, owner, card), msg(2, owner, text('帮我下载')), msg(3, '88888', text('哈哈哈'))];
  await assert.rejects(read(), /主人本人/);
  messages = [msg(1, owner, card), { ...ask, time: Math.floor(now / 1000) - 90 }, msg(4, '88888', text('哈哈哈'))];
  await assert.rejects(read(), /主人本人/);
  messages = [msg(1, '88888', card), ask];
  await assert.rejects(read(), /引用群友/);
  messages[1] = msg(2, owner, reply, at, text('下载这个'));
  assert.deepEqual((await read()).sources, [url]);
  quoted = { ...messages.shift(), group_id: 82 };
  await assert.rejects(read(), /同会话/);
  quoted.group_id = 81;
  assert.deepEqual((await read()).sources, [url]);
  const snapshot = await gate.archiveMessages('g');
  const sessionFile = path.join(dir, 'state/sessions.json');
  const originalSessions = fs.readFileSync(sessionFile);
  fs.writeFileSync(sessionFile, JSON.stringify({ sessions: { 'group:82': 'g' } }));
  assert.equal(snapshot.stillCurrent(), false);
  fs.writeFileSync(sessionFile, originalSessions);
  messages = [msg(1, owner, card), { ...ask, user_id: '88888' }];
  await assert.rejects(read(), /明确/);
  messages = [msg(1, owner, card), { ...ask, group_id: 82 }];
  await assert.rejects(read(), /明确/);
  assert.equal(await dshQqGate({ ...groupCfg, archiveGroup: false }, { fetchImpl }).archiveMessages('g'), null);
});

test('群内取消和查询不能把链接或引用当成任务号，群主人的新命令不能被旧命令替代', () => {
  const req = (text, action, extra) => ownerRequest({ owner, groupId: '81', messages: [request(text, { isOwner: true, ...extra })] }, action);
  assert.throws(() => req('取消下载 ' + bvid, 'cancel'), /任务号/);
  assert.throws(() => req('取消下载 https://example.invalid/', 'cancel'), /任务号/);
  assert.throws(() => req('不用下了', 'cancel', { reply: '12' }), /任务号/);
  assert.throws(() => req('查进度', 'status', { hasCard: true }), /任务号/);
  assert.equal(req('取消下载 #abcd1234', 'cancel', { reply: '12' }).text, '取消下载 #abcd1234');
});

test('群聊读取期间关闭权限或解析期间会话换绑，拒绝提交', async () => {
  const live = { ...cfg, archiveGroup: true };
  let current = true;
  const history = { owner, groupId: '81', stillCurrent: () => current,
    messages: [{ ...share, isOwner: true }, request('帮我下载', { isOwner: true })] };
  const gate = () => ({ archiveMessages: async () => history });
  const q = createArchive({ config: () => ({ ...live }), gate, client: () => client, file: path.join(tmp, 'binding.json'),
    resolve: async () => { current = false; return video; } });
  const pending = q.qq({ action: 'save' }, 'g');
  live.archiveGroup = false;
  assert.match(await pending, /关闭/);
  live.archiveGroup = true;
  assert.match(await q.qq({ action: 'save' }, 'g'), /会话已改变/);
  assert.equal(q.snapshot().items.length, 0);
});

test('不同群、主人私聊的任务相互隔离，群友不能查进度或取消，停用时不放行', async () => {
  const file = path.join(tmp, 'isolated.json');
  const live = { ...cfg, archiveGroup: true };
  let isOwner = true, text = '下载这个';
  let n = 0;
  const gate = () => ({ archiveMessages: async (groupId) => ({ owner, groupId,
    messages: [{ ...share, isOwner: true }, request(text, { id: String(++n + 2), isOwner })] }) });
  const q = createArchive({ config: () => live, file, gate, client: () => client,
    transfer: async (_, _cfg, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))) });
  const call = (group, action, id) => q.qq({ action, id }, group);
  const first = await call('81', 'save');
  assert.match(first, /排队/);
  assert.doesNotMatch(first, /秋夜|\.mp4/);
  const id = first.match(/#(\w{8})/)[1];
  assert.doesNotMatch(await call('82', 'save'), new RegExp(id));
  text = '大肥鱼，下载好了吗？';
  assert.match(await call('81', 'status'), new RegExp(id));
  assert.doesNotMatch(await call('82', 'status', id), new RegExp(id));
  isOwner = false;
  assert.match(await call('81', 'status'), /主人本人/);
  text = '大肥鱼，取消下载';
  assert.match(await call('81', 'cancel', id), /主人本人/);
  isOwner = true;
  assert.match(await call('82', 'cancel', id), /没有可取消/);
  assert.equal(q.snapshot().busy, true);
  assert.match(await call('81', 'cancel', id), /已请求取消/);
  await q.idle();
  assert.equal(q.snapshot().items[0].state, 'cancelled');
  live.archiveGroup = false;
  assert.match(await call('81', 'status'), /已关闭/);
});

test('群里保存完成只返回简短状态，私聊给出位置，同一原话不重放', async () => {
  const output = path.join(tmp, 'private-video.mp4');
  const notices = [];
  let text = '下载这个';
  const gate = () => ({ archiveMessages: async (id) => ({ owner, groupId: id === 'pm' ? '' : id,
    messages: [{ ...share, isOwner: true }, request(text, { isOwner: true })] }),
    archiveNotice: async (...args) => { notices.push(args); return true; } });
  const q = createArchive({ config: () => ({ ...cfg, archiveGroup: true }), gate, client: () => client,
    file: path.join(tmp, 'group-done.json'), transfer: async () => {
      fs.writeFileSync(output, 'abcd');
      return { file: output, bytes: 4, height: 720 };
    } });
  const save = () => q.qq({ action: 'save' }, '81');
  await save();
  await q.idle();
  assert.equal(notices.length, 1);
  assert.equal(notices[0][0], owner);
  assert.ok(notices[0][1].includes(output));
  assert.match(await save(), /已处理/);
  assert.doesNotMatch(await q.qq({ action: 'save' }, '82'), /private-video|秋夜|\.mp4/);
  text = '查一下本群下载进度';
  const status = await q.qq({ action: 'status' }, '81');
  assert.match(status, /已保存/);
  assert.doesNotMatch(status, /private-video|秋夜|\.mp4/);
  assert.match(await q.qq({ action: 'status' }, 'pm'), /private-video/);
  assert.match(await q.qq({ action: 'status' }, '82'), /没有找到/);
});

test('链接、短链与分 P 严格选择', async () => {
  const multi = { ...client, view: async () => ({ ...video, pages: [{ cid: 1 }, { cid: 2 }] }) };
  const target = (s, requestedPage) => archiveTarget({ sources: [s], requestedPage }, multi);
  assert.equal((await target(url + '?p=2')).cid, 2);
  assert.equal((await target(bvid, 1)).cid, 1);
  assert.equal((await archiveTarget({ sources: ['https://b23.tv/ABC123'] }, multi, async () => ({ page: 2, bvid }))).cid, 2);
  const short = { sources: ['https://b23.tv/ABC123?p=2'] };
  assert.equal((await archiveTarget(short, multi, async () => ({ bvid }))).cid, 2);
  await assert.rejects(archiveTarget(short, multi, async () => ({ bvid, page: 1 })), /不一致/);
  await assert.rejects(target(url), /共 2/);
  await assert.rejects(target(url + '?p=2', 1), /不一致/);
  for (const p of ['0', '3', '-1', 'x', '1.2', '1&p=2']) await assert.rejects(target(url + '?p=' + p), /分 P/);
  assert.equal(ask(request(url + '帮我下载第二P')).requestedPage, 2);
  assert.equal(ask(request('下载 P360 ' + url)).requestedPage, 360);
  await assert.rejects(archiveTarget(ask(request('下载 P2 ' + url + '?p=1')), multi), /不一致/);
  await assert.rejects(archiveTarget(ask(request('下载 ' + url + '?p=2 ' + url + '?p=1')), multi), /多个不同/);
  await assert.rejects(archiveTarget(ask(request('下载 ' + url + '?p=x')), multi), /参数无效/);
});

test('存档画质与缓存策略分离，目录和文件名受限', () => {
  const v = { width: 1080, height: 1920, codecs: 'avc1', baseUrl: '1' };
  const dash = { video: [{ ...v, codecs: 'hev1' }, v, { ...v, width: 1440 }],
    audio: [64000, 192000].map((bandwidth) => ({ baseUrl: '2', bandwidth, codecs: 'mp4a' })) };
  assert.equal(archiveTracks(dash, 1080).video, v);
  assert.equal(archiveTracks(dash, 1080).audio.bandwidth, 192000);
  assert.throws(() => archiveTracks(dash, 1080, 720), /画质/);
  assert.throws(() => checkArchive(DEFAULTS), /开启/);
  assert.throws(() => checkArchive({ ...cfg, mediaDir: tmp }), /缓存/);
  assert.doesNotMatch(archiveName({ ...video, title: 'C:\\../<>?*"|' }), /[\\/:*?"<>|]/);
  assert.match(archiveName({ ...video, title: 'CON' }), /^_CON/);
});

test('不能经目录联接把成品存入缓存，包括尚未创建的子目录', () => {
  const mediaDir = path.join(tmp, 'media');
  const alias = path.join(tmp, 'alias');
  fs.mkdirSync(mediaDir);
  fs.symlinkSync(mediaDir, alias, 'junction');
  assert.throws(() => checkArchive({ ...cfg, mediaDir, archiveDir: path.join(alias, 'videos') }), /缓存/);
});

test('队列串行、请求防重、取消、恢复、查重和通知失败独立', async () => {
  const file = path.join(tmp, 'test-jobs.json');
  let runs = 0, notices = 0;
  const history = { owner, messages: [share, request('帮我下载这个')] };
  const gate = () => ({ archiveMessages: async (sid) => sid === 'pm' ? history : null,
    archiveNotice: async () => { notices++; throw Error('offline'); } });
  const transfer = async (j) => {
    runs++;
    const output = path.join(tmp, j.id + '.mp4');
    fs.writeFileSync(output, 'abcd');
    return { file: output, bytes: 4, height: 1080 };
  };
  const opts = { config: () => cfg, file, gate, client: () => client, transfer };
  const q = createArchive(opts);
  const invoke = (session = 'pm') => q.qq({ action: 'save' }, session);
  assert.match(await invoke('other'), /主人私聊/);
  await Promise.all([invoke(), invoke()]);
  await q.idle();
  assert.equal(runs, 1);
  assert.equal(notices, 1);
  assert.equal(q.snapshot().items[0].state, 'done');
  assert.equal(q.snapshot().items[0].notice, 'failed');
  assert.match(await createArchive(opts).qq({ action: 'save' }, 'pm'), /已处理/);
  assert.match(await q.local({ operation: 'save', url }), /没有重复/);
  const saved = q.snapshot().items[0].file;
  fs.writeFileSync(saved, '1234');
  const old = new Date(1000000000000);
  fs.utimesSync(saved, old, old);
  await q.local({ operation: 'save', url });
  await q.idle();
  assert.equal(runs, 2, '同名同体积的其他文件不能算成功命中');
  fs.unlinkSync(q.snapshot().items[0].file);
  await q.local({ operation: 'save', url });
  await q.idle();
  assert.equal(runs, 3);
  const records = JSON.parse(fs.readFileSync(file));
  records.jobs[0].state = 'merging';
  fs.writeFileSync(file, JSON.stringify(records));
  assert.equal(createArchive(opts).snapshot().items[0].state, 'interrupted');
  assert.equal(JSON.parse(fs.readFileSync(file)).jobs[0].state, 'merging', '读取任务不能改动文件');
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /帮我下载这个|https:/);
});

test('预览和 DSH 共用目录时不清理对方的任务，停止后释放队列再恢复', async () => {
  const file = path.join(tmp, 'shared.json');
  const opts = { config: () => cfg, file, client: () => client,
    transfer: async (_, _cfg, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))) };
  const a = createArchive(opts), b = createArchive(opts);
  await a.local({ operation: 'save', url });
  const job = a.snapshot().items[0];
  const work = path.join(cfg.archiveDir, '.bili-save-' + job.id);
  fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(work, 'out.v'), 'video');
  assert.equal(b.snapshot().external, true);
  assert.equal(b.snapshot().items[0].active, true);
  await assert.rejects(b.local({ operation: 'save', url }), /另一实例/);
  await assert.rejects(b.local({ operation: 'cancel', id: job.id }), /当前实例/);
  assert.equal(fs.readFileSync(path.join(work, 'out.v'), 'utf8'), 'video');
  a.stop();
  await a.idle();
  assert.equal(fs.existsSync(file + '.lock'), false);
  const data = JSON.parse(fs.readFileSync(file));
  data.jobs[0].state = 'downloading';
  fs.writeFileSync(file, JSON.stringify(data));
  assert.equal(b.snapshot().items[0].state, 'interrupted');
  assert.ok(fs.existsSync(work));
  await b.local({ operation: 'retry', id: job.id });
  assert.equal(fs.existsSync(work), false);
  b.stop();
  await b.idle();
});

test('解析期间停用下载、更改路径或卸载插件，不能事后创建任务', async () => {
  let live = cfg;
  let finish;
  const q = createArchive({ config: () => live, client: () => client, file: path.join(tmp, 'pending.json'),
    resolve: () => new Promise((done) => { finish = () => done(video); }) });
  for (const patch of [{ archiveOn: false }, { archiveDir: path.join(tmp, 'other') }, null]) {
    live = cfg;
    const pending = q.local({ operation: 'save', url });
    if (patch) live = { ...cfg, ...patch };
    else q.stop();
    finish();
    await assert.rejects(pending, /开启|改变|停止/);
    assert.equal(q.snapshot().items.length, 0);
  }
});

test('活动任务取消会中止传输，排队任务可取消且不会启动', async () => {
  let runs = 0;
  const q = createArchive({ config: () => cfg, file: path.join(tmp, 'cancel.json'),
    client: () => ({ ...client, view: async ({ bvid }) => ({ ...video, bvid }) }),
    transfer: async (_, _cfg, { signal }) => new Promise((_, reject) => {
      runs++;
      signal.addEventListener('abort', () => reject(signal.reason));
    }) });
  await q.local({ operation: 'save', url });
  await q.local({ operation: 'save', url: 'BV1SPaQ65Esg' });
  const [wait, first] = q.snapshot().items;
  assert.equal(runs, 1);
  for (const j of [wait, first]) await q.local({ operation: 'cancel', id: j.id });
  await q.idle();
  assert.ok(q.snapshot().items.every((j) => j.state === 'cancelled'));
  assert.equal(runs, 1);
});

test('设置页 Fetch 接口支持读取任务和禁用时拒绝提交', async () => {
  const api = makeApiFetch();
  const base = 'http://localhost/api/bili-eyes';
  const response = await api(new Request(base + '?view=tasks'));
  assert.equal((await response.json()).archive.enabled, false);
  const r = await api(new Request(base, { method: 'POST', body: JSON.stringify({ action: 'archive', operation: 'save', url }) }));
  assert.match((await r.json()).error, /开启/);
  const large = await api(new Request(base, { method: 'POST', body: 'x'.repeat(20000) }));
  assert.match((await large.json()).error, /太大/);
  assert.throws(() => saveConfig({ archiveOn: true }), /保存目录/);
});

test('QQ 查询与取消必须匹配私聊任务，不能靠模型指定别的任务', async () => {
  let messages = [share, request('下载这个')];
  const gate = () => ({ archiveMessages: async () => ({ owner, messages }) });
  const q = createArchive({ config: () => cfg, gate, client: () => client, file: path.join(tmp, 'qq.json'),
    transfer: async (_, _cfg, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))) });
  assert.match(await q.qq({ action: 'save' }, 'pm'), /排队/);
  const id = q.snapshot().items[0].id.slice(0, 8);
  messages = [request('下载好了吗', { id: '3' })];
  assert.match(await q.qq({ action: 'status' }, 'pm'), new RegExp(id));
  assert.doesNotMatch(await q.qq({ action: 'cancel' }, 'pm'), /已请求/);
  messages = [request('取消下载 #' + (id === '10000000' ? '20000000' : '10000000'), { id: '4' })];
  assert.doesNotMatch(await q.qq({ action: 'cancel', id }, 'pm'), /已请求/);
  messages = [request('取消下载 #' + id, { id: '5' })];
  assert.match(await q.qq({ action: 'cancel' }, 'pm'), /已请求/);
  await q.idle();
  assert.equal(q.snapshot().items[0].state, 'cancelled');
});

test('非媒体域名、超出预估上限均不开始传输', async () => {
  let calls = 0;
  const job = { ...video, id: 'reserve' };
  const track = { width: 480, height: 720, baseUrl: 'https://example.invalid/abc' };
  const opts = { client: { playurl: async () => ({ video: [track] }) }, signal: new AbortController().signal, update() {},
    fetchImpl: async () => { calls++; } };
  await assert.rejects(saveMedia(job, cfg, opts), /媒体下载失败/);
  track.bandwidth = 100000000;
  await assert.rejects(saveMedia(job, { ...cfg, archiveMaxMb: 1 }, opts), /单条上限/);
  assert.equal(calls, 0);
});

const bins = ['ffmpeg', 'ffprobe'].every((bin) => spawnSync(bin, ['-version'], { windowsHide: true }).status === 0);
test('真实 FFmpeg 合并两条本机轨道、验证音画、无覆盖落盘、超额清理', { skip: !bins && '需要 FFmpeg' }, async () => {
  const make = (name, source, flags, seconds = '2') => {
    const file = path.join(tmp, name + '.mp4');
    const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', source, '-t', seconds, ...flags, file], { windowsHide: true });
    assert.equal(r.status, 0, String(r.stderr));
    return fs.readFileSync(file);
  };
  const v = make('v', 'testsrc2=size=320x180:rate=12', ['-c:v', 'mpeg4']);
  const a = make('a', 'sine=frequency=550', ['-c:a', 'aac']);
  const host = 'https://example.bilivideo.com/';
  const dash = { video: [{ width: 320, height: 180, baseUrl: host + 'v' }], audio: [{ baseUrl: host + 'a' }] };
  const opts = { client: { playurl: async () => dash }, signal: new AbortController().signal, update() {},
    fetchImpl: async (u) => new Response(u.pathname === '/v' ? v : a) };
  const job = { ...video, id: 'fixture' };
  const first = await saveMedia(job, cfg, opts);
  const second = await saveMedia(job, cfg, opts);
  assert.equal(first.height, 180);
  assert.notEqual(first.file, second.file);
  assert.ok(fs.statSync(first.file).size);
  const short = make('short', 'sine=frequency=550', ['-c:a', 'aac'], '0.25');
  await assert.rejects(saveMedia(job, cfg, { ...opts, fetchImpl: async (u) => new Response(u.pathname === '/v' ? v : short) }), /成品校验/);
  await assert.rejects(saveMedia(job, { ...cfg, archiveMaxMb: 1 }, { ...opts, fetchImpl: async () => new Response(Buffer.alloc(1048577)) }), /单条上限/);
  assert.equal(fs.existsSync(path.join(cfg.archiveDir, '.bili-save-fixture')), false);
});
