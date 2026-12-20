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
});

test('链接、短链与分 P 严格选择', async () => {
  const multi = { ...client, view: async () => ({ ...video, pages: [{ cid: 1 }, { cid: 2 }] }) };
  const target = (s, requestedPage) => archiveTarget({ sources: [s], requestedPage }, multi);
  assert.equal((await target(url + '?p=2')).cid, 2);
  assert.equal((await target(bvid, 1)).cid, 1);
  assert.equal((await archiveTarget({ sources: ['https://b23.tv/ABC123'] }, multi, async () => ({ page: 2, bvid }))).cid, 2);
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
  fs.unlinkSync(q.snapshot().items[0].file);
  await q.local({ operation: 'save', url });
  await q.idle();
  assert.equal(runs, 2);
  const records = JSON.parse(fs.readFileSync(file));
  records.jobs[0].state = 'merging';
  fs.writeFileSync(file, JSON.stringify(records));
  assert.equal(createArchive(opts).snapshot().items[0].state, 'interrupted');
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /帮我下载这个|https:/);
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
  const make = (name, source, flags) => {
    const file = path.join(tmp, name + '.mp4');
    const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', source, '-t', '2', ...flags, file], { windowsHide: true });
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
  await assert.rejects(saveMedia(job, { ...cfg, archiveMaxMb: 1 }, { ...opts, fetchImpl: async () => new Response(Buffer.alloc(1048577)) }), /单条上限/);
  assert.equal(fs.existsSync(path.join(cfg.archiveDir, '.bili-save-fixture')), false);
});
