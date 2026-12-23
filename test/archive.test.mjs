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
const { ownerRequest, archiveTarget } = await import('../src/archive-request.js');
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

test('同秒逆序群历史按 QQ 序号定位，群历史可缺群号，全局查消息不可缺', async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'seq-'));
  fs.mkdirSync(path.join(dir, 'state'));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ownerQQ:owner}));
  fs.writeFileSync(path.join(dir, 'state/sessions.json'), JSON.stringify({sessions:{'group:81':'g'}}));
  const msg = (seq,text) => ({message_id:-seq, message_seq:seq, message_type:'group',time:Math.floor(Date.now()/1000),
    user_id:owner, message:[{type:'text',data:{text}}]});
  const rows = [msg(2,'存到电脑上'),msg(1,url)];
  const g = dshQqGate({...cfg,qqBridgeDir:dir,archiveGroup:true}, {fetchImpl:async u =>
    Response.json({status:'ok',data:u.endsWith('/get_login_info') ? {user_id:98765} :
      u.endsWith('/get_msg') ? msg(1,url) : {messages:rows}})});
  const history = await g.archiveMessages('g');
  assert.deepEqual(history.messages.map(m=>m.id),['-1','-2']);
  assert.deepEqual(ownerRequest(history,'save').sources,[url]);
  rows.pop();
  rows[0].message.unshift({type:'reply',data:{id:'-1'}});
  const lookedUp = await g.archiveMessages('g');
  assert.equal(lookedUp.messages.length,1);
  assert.throws(() => ownerRequest(lookedUp,'save'),/同会话/);
});

test('解析期间主人改口或撤回分享，旧请求不入队', async () => {
  for (const change of ['new','remove']) {
    const dir = fs.mkdtempSync(path.join(tmp,'changed-'));
    fs.mkdirSync(path.join(dir, 'state'));
    fs.writeFileSync(path.join(dir,'config.json'), JSON.stringify({ownerQQ:owner}));
    fs.writeFileSync(path.join(dir,'state/sessions.json'), JSON.stringify({sessions:{['private:'+owner]:'s'}}));
    const rows = [url,'保存到本地'].map((text,i)=>({message_id:i+1,time:Math.floor(Date.now()/1000)-2+i,
      user_id:owner,message_type:'private',message:[{type:'text',data:{text}}]}));
    const q = createArchive({ file:path.join(dir,'index.json'), config:()=>({...cfg,qqBridgeDir:dir}),
      gate:c=>dshQqGate(c,{fetchImpl:async()=>Response.json({status:'ok',data:{messages:rows}})}),
      client:()=>client, resolve:async()=>{
        if (change==='remove') rows.shift();
        else rows.push({...rows[1],message_id:3,time:Math.floor(Date.now()/1000),message:[{type:'text',data:{text:'等一下'}}]});
        return video;
      },transfer:async()=>{throw Error('不应开始下载');} });
    const response=await q.qq({action:'save'},'s');
    await q.idle();
    assert.equal(q.snapshot().total,0);
    assert.match(response,/变化|重新|分享/);
  }
});

test('模型指定动作和目标，插件不按主人说话的关键词重复判意图', () => {
  for (const text of ['把这个下载一些', '替我把前面那段塞电脑里，回家慢慢看', '留个本地副本', 'こっちをパソコンに残して', 'keep this one for me']) {
    assert.deepEqual(ask(share, request(text)).sources, [url]);
  }
  const chosen = ownerRequest({ owner, messages: [share, request('我想要开头那一节，清楚点')] },
    'save', now, { url: bvid, page: 1, quality: 1080 });
  assert.equal(chosen.requestedPage, 1);
  assert.equal(chosen.exact, 1080);
  assert.equal(ownerRequest({ owner, messages: [share, request('第二段留给我')] }, 'save', now, { url: url + '?p=2' }).requestedPage, 2);
  assert.deepEqual(chosen.sources, [url]);
  for (const args of [{ page: -1 }, { page: 1.1 }, { quality: -5 }])
    assert.throws(() => ownerRequest({ owner, messages: [share, request('就它')] }, 'save', now, args), /正整数/);
  assert.throws(() => ask(share), /主人本人/);
  assert.throws(() => ask(share, request('给我留着', { at: now - 360000 })), /旧请求/);
  assert.throws(() => ask(share, request('给我留着', { reply: '4' })), /引用/);
  assert.throws(() => ask(share, request('就它', { otherMedia: true })), /没有找到/);
  assert.throws(() => ask(share, request('就它', { hasCard: true })), /没有找到/);
});

test('多条分享时模型可指定其中一条，拒绝会话外地址，实际使用消息原始链接', () => {
  const before = { ...share, isOwner: true, cards: [url + '?p=2&from=demo'] };
  const other = { ...share, id: '3', isOwner: true, cards: ['https://b23.tv/AAAAA'] };
  const history = { owner, groupId: '81', messages: [before, other, request('还是前面那个更好，留着吧', { isOwner: true })] };
  const pick = (url) => ownerRequest(history, 'save', now, { url }).sources;
  assert.throws(() => pick(), /多个候选/);
  assert.deepEqual(pick(bvid), before.cards);
  assert.deepEqual(pick(url + '?p=2'), before.cards);
  assert.deepEqual(pick('https://b23.tv/AAAAA?share=abc'), other.cards);
  for (const bad of [url + '?p=3', 'BV1SPaQ65Esg', 'https://example.invalid/abc', 'file:///tmp/x']) assert.throws(() => pick(bad));
  history.messages.at(-1).reply = '1';
  assert.deepEqual(pick(), before.cards);
  assert.throws(() => pick(other.cards[0]), /不符/);
  history.messages.at(-1).isOwner = false;
  assert.throws(() => pick(bvid), /主人本人/);
});

test('显式定位不能退回另一条消息，过期或失效的引用不能换成其他分享', () => {
  const cmd = request('第一条我想留一份', { isOwner: true, atSelf: true });
  const next = request('另一条', { id: '3', isOwner: true, at: now + 1000 });
  const get = (messages, args, at = now + 2000) => ownerRequest({ owner, groupId: '81', messages }, 'save', at, args);
  const original = { ownerText: cmd.text, url };
  assert.throws(() => get([share, cmd], { ownerText: '模型自行转述', url }), /未定位/);
  for (const change of [{ mentions: true }, { hasCard: true }, { text: 'https://example.org/' }, { reply: '1' }, { text: 'BV1SPaQ65Esg' }]) {
    assert.throws(() => get([share, cmd, { ...next, ...change }], original), /未定位/);
  }
  assert.throws(() => get([share, cmd, next], original, now + 31000), /未定位/);
  assert.throws(() => get([share, { ...cmd, reply: 'missing' }], original), /引用/);
  assert.equal(get([share, cmd, next], original).key, get([share, cmd], original).key);
});

test('模型选择分 P 时合并相同目标，隔离无关坏链接并拒绝多目标参数', () => {
  const other = 'https://www.bilibili.com/video/BV1SPaQ65Esg';
  const select = (urls, args) => ownerRequest({ owner, messages: [
    ...urls.map((text, i) => ({ id: 's' + i, text, at: now - 5000 + i })), request('想留中间那段'),
  ] }, 'save', now, args);
  const second = url + '?p=2';
  assert.deepEqual(select([url, second], { url: bvid, page: 2 }).sources, [second]);
  assert.deepEqual(select([url + '?p=1', second], { page: 2 }).sources, [second]);
  assert.deepEqual(select([other + '?p=abc', second], { url: bvid }).sources, [second]);
  assert.throws(() => select([other + '?p=abc'], { url: bvid }), /参数无效/);
  assert.throws(() => select([url, other], { url: bvid + ' BV1SPaQ65Esg' }), /一个/);
  assert.throws(() => select([second, other + '?p=1'], { page: 2 }), /多个候选/);
  assert.throws(() => select([second], { page: 3 }), /不一致/);
  assert.throws(() => select([second], { url: second, page: 3 }), /冲突/);
  assert.throws(() => select([url], { page: true }), /正整数/);
});

test('截图场景：连续消息和补字沿用原请求，模型重试只建一个任务', async () => {
  const posted = { ...share, isOwner: true, cards: [], hasCard: false, text: url + '?spm_id_from=333.788&vd_source=demo' };
  const cmd = request('把这个下载一些', { isOwner: true, atSelf: true, mentions: true, at: now - 1000 });
  const fix = request('下', { isOwner: true, id: '3' });
  const history = { groupId: '81', owner, messages: [posted, cmd] };
  const args = { action: 'save', url: bvid, ownerText: cmd.text };
  const original = ownerRequest(history, 'save', now);
  assert.deepEqual(original.sources, [posted.text]);
  assert.deepEqual(ownerRequest({ ...history, messages: [posted, cmd, fix] }, 'save', now, args), original);
  assert.deepEqual(ownerRequest({ ...history, messages: [posted, cmd, fix] }, 'save', now).sources, original.sources);
  let runs = 0;
  const gate = () => ({ archiveMessages: async () => history });
  const q = createArchive({ config: () => ({ ...cfg, archiveGroup: true, archiveNotify: false }), gate,
    client: () => client, file: path.join(tmp, 'correction.json'), transfer: async () => {
      runs++;
      const dest = path.join(tmp, 'correction.mp4');
      fs.writeFileSync(dest, 'abcd');
      return { file: dest, bytes: 4, height: 1080 };
    } });
  assert.equal(JSON.parse(await q.qq(args, 'g')).state, 'done');
  history.messages.push(fix);
  assert.match(await q.qq(args, 'g'), /已处理/);
  await q.idle();
  assert.equal(runs, 1);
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

test('群指令核实会话、群号和发送者，群友卡片可以由模型按主人意图选择', async () => {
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
  const read = async (ownerText, url) => ownerRequest(await gate.archiveMessages('g', ownerText), 'save', now, { ownerText, url });
  assert.equal(await gate.archiveMessages('pm2'), null);
  assert.equal((await gate.context({ sessionId: 'g' })).trusted, false);
  assert.deepEqual((await read()).sources, [url]);
  messages.push(msg(4, '88888', text('哈哈哈')));
  assert.deepEqual((await read('帮我保存到电脑上')).sources, [url], '明确 @ 她后有普通闲聊不打断');
  await assert.rejects(read('不存在的主人原话'), /主人本人/);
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
  await assert.rejects(read(), /候选/);
  messages = [msg(1, owner, card), msg(2, owner, text('帮我下载')), msg(3, '88888', text('哈哈哈'))];
  await assert.rejects(read(), /主人本人/);
  messages = [msg(1, owner, card), { ...ask, time: Math.floor(now / 1000) - 90 }, msg(4, '88888', text('哈哈哈'))];
  await assert.rejects(read(), /主人本人/);
  messages = [msg(1, '88888', card), ask];
  await assert.rejects(read(), /群友分享/);
  assert.deepEqual((await read(undefined, bvid)).sources, [url]);
  messages[1] = msg(2, owner, reply, at, text('下载这个'));
  assert.deepEqual((await read()).sources, [url]);
  quoted = { ...messages.shift(), group_id: 82 };
  await assert.rejects(read(), /同会话/);
  quoted.group_id = 81;
  assert.deepEqual((await read()).sources, [url]);
  messages = [msg(2, owner, reply, at, text('把这个下载一些')), msg(3, owner, text('下')), msg(4, '88888', text('哈哈'))];
  assert.deepEqual((await read('把这个下载一些')).sources, [url], '补字保留原指令的引用，允许后续群友普通闲聊');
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

test('模拟模型先取候选再选定群友分享，整条链路只解析匹配的消息，私密字段不回群', async () => {
  const dir = path.join(tmp, 'model-roundtrip');
  fs.mkdirSync(path.join(dir, 'state'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ ownerQQ: owner, consoleToken: 'test-only' }));
  fs.writeFileSync(path.join(dir, 'state/sessions.json'), JSON.stringify({ sessions: { 'group:81': 'session' } }));
  const command = '第二个留着回家投屏看，给我清晰点';
  const messages = ['https://b23.tv/abc123', url + '?p=2&vd_source=private-token', command, '哈哈'].map((text, i) => ({
    group_id: 81, message_type: 'group', user_id: i === 2 ? owner : '88888', self_id: '77777',
    message_id: i + 1, time: Math.floor(Date.now() / 1000) - 5 + i,
    message: [...(i === 2 ? [{ type: 'at', data: { qq: '77777' } }] : []), { type: 'text', data: { text } }],
  }));
  const notices = [];
  const gate = (cfg) => dshQqGate(cfg, { fetchImpl: async (endpoint, opts) => {
    if (endpoint.endsWith('/get_group_msg_history')) return Response.json({ status: 'ok', data: { messages } });
    const target = 'private:' + owner;
    if (endpoint.endsWith('/api/scheduler')) return Response.json({ tasks: [] });
    if (endpoint.endsWith('/tasks')) return Response.json({ task: { id: 7, ...JSON.parse(opts.body) } });
    if (endpoint.endsWith('/tasks/7')) {
      notices.push(JSON.parse(opts.body));
      return Response.json({ task: { id: 7, kind: 'ai', enabled: false, targets: [target], ...notices[0] } });
    }
    assert.ok(endpoint.endsWith('/tasks/7/run'));
    return Response.json({ ok: true, taskId: 7, outcomes: [{ target, status: 'sent' }] });
  } });
  const seen = [], transfers = [];
  const output = path.join(dir, 'fixture.mp4');
  const q = createArchive({ config: () => ({ ...cfg, archiveGroup: true, qqBridgeDir: dir }), gate,
    file: path.join(dir, 'index.json'), client: () => ({ ...client, view: async (target) => {
      seen.push(target);
      return { ...video, pages: [{ cid: 1 }, { cid: 2 }] };
    } }),
    transfer: async (job) => {
      transfers.push([job.bvid, job.cid, job.exact]);
      fs.writeFileSync(output, 'abcd');
      return { file: output, bytes: 4, height: 1080 };
    } });
  const args = { action: 'save', ownerText: command, quality: 1080 };
  const hint = await q.qq(args, 'session');
  assert.match(hint, /abc123.*BV1xx411c7mD P2/);
  assert.doesNotMatch(hint, /private-token/);
  assert.equal(seen.length, 0);
  const chosen = { ...args, url: bvid, page: 2 };
  const result = await q.qq(chosen, 'session');
  assert.equal(JSON.parse(result).state, 'done');
  assert.doesNotMatch(result, /秋夜|private-token|fixture/);
  await q.idle();
  assert.deepEqual(seen.map((t) => t.bvid), [bvid]);
  assert.deepEqual(transfers, [[bvid, 2, 1080]]);
  assert.equal(notices.length, 1);
  assert.ok(notices[0].instruction.includes(JSON.parse(result).id));
  assert.doesNotMatch(notices[0].instruction, /private-token|fixture\.mp4|秋夜|投屏/);
  assert.equal(q.snapshot().items[0].notice, 'requested');
  assert.match(await q.qq(chosen, 'session'), /已处理/);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'), /private-token|投屏|https:/);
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

test('下载已受理后会话换绑、切换桥接或关闭群聊，等待结果不再暴露给原会话', async () => {
  for (const change of ['owner', 'bridge', 'group']) {
    const live = { ...cfg, archiveGroup: true, archiveNotify: false };
    let bound = true;
    const history = { owner, groupId: change === 'group' ? '81' : '', stillCurrent: () => bound,
      messages: [{ ...share, isOwner: true }, request('下载一下', { isOwner: true })] };
    const q = createArchive({ file: path.join(tmp, 'changed-' + change + '.json'), config: () => ({ ...live }),
      gate: () => ({ archiveMessages: async () => history }), client: () => client, transfer: async (j) => {
        if (change === 'owner') bound = false;
        if (change === 'bridge') live.qqBridgeDir = path.join(tmp, 'new-bridge');
        if (change === 'group') live.archiveGroup = false;
        const file = path.join(tmp, j.id + '.mp4');
        fs.writeFileSync(file, 'done');
        return { file, height: 720, bytes: 4 };
      } });
    const result = await q.qq({ action: 'save' }, 'session');
    await q.idle();
    assert.equal(q.snapshot().items[0].state, 'done');
    assert.doesNotMatch(result, /秋夜|\.mp4|720|done/);
    assert.match(result, /已改变|已关闭/);
  }
});

test('聊天工具取消时，尚在读取消息或解析视频的请求不能再进入后台', async () => {
  const history = { owner, messages: [share, request('我想在电脑上留一份')] };
  for (const phase of ['before', 'history', 'resolve']) {
    const ctrl = new AbortController();
    let runs = 0;
    const gate = () => ({ archiveMessages: async () => { if (phase === 'history') ctrl.abort(); return history; } });
    const q = createArchive({ config: () => cfg, gate, file: path.join(tmp, phase + '-abort.json'),
      client: () => client, resolve: async () => { if (phase === 'resolve') ctrl.abort(); return video; },
      transfer: async () => { runs++; } });
    if (phase === 'before') ctrl.abort();
    assert.match(await q.qq({ action: 'save', url }, 'pm', ctrl.signal), /取消/);
    await q.idle();
    assert.equal(runs, 0);
    assert.equal(q.snapshot().items.length, 0);
  }
});

test('不同群、主人私聊的任务相互隔离，群友不能查进度或取消，停用时不放行', async () => {
  const file = path.join(tmp, 'isolated.json');
  const live = { ...cfg, archiveGroup: true };
  let isOwner = true, text = '下载这个';
  let n = 0;
  const gate = () => ({ archiveMessages: async (groupId) => ({ owner, groupId,
    messages: [{ ...share, isOwner: true }, request(text, { id: String(++n + 2), isOwner })] }) });
  const q = createArchive({ config: () => live, file, gate, client: () => client, replyWindowMs: 15,
    transfer: async (_, _cfg, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))) });
  const call = (group, action, id) => q.qq({ action, id }, group);
  const first = await call('81', 'save');
  assert.equal(JSON.parse(first).state, 'starting');
  assert.doesNotMatch(first, /秋夜|\.mp4/);
  const { id } = JSON.parse(first);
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
  assert.match(await call('81', 'cancel', id.slice(0, 2)), /8 位任务号/);
  text = '停一下 #' + id + ' #' + (id === '12345678' ? '87654321' : '12345678');
  assert.match(await call('81', 'cancel', id), /任务号不一致/);
  text = '把这个停一下 ' + url;
  assert.match(await call('81', 'cancel'), /status/);
  text = '帮我把这份停掉吧';
  assert.equal(q.snapshot().busy, true);
  assert.match(await call('81', 'cancel', id), /已请求取消/);
  await q.idle();
  assert.equal(q.snapshot().items[0].state, 'cancelled');
  live.archiveGroup = false;
  assert.match(await call('81', 'status'), /已关闭/);
});

test('私聊内快速完成或失败，工具直接给最终事实，不另发通知', async () => {
  for (const fail of [false, true]) {
    const notices = [];
    const gate = () => ({ archiveMessages: async () => ({ owner, messages: [share, request('留一下')] }),
      archiveNotice: async (...args) => { notices.push(args); return true; } });
    const output = path.join(tmp, 'fast-private.mp4');
    const q = createArchive({ gate, config: () => cfg, file: path.join(tmp, 'quick-' + fail + '.json'), client: () => client,
      transfer: async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
        if (fail) throw Error('untrusted diagnostic');
        fs.writeFileSync(output, 'test');
        return { file: output, bytes: 4, height: 1080 };
      } });
    const result = JSON.parse(await q.qq({ action: 'save' }, 'pm'));
    assert.equal(result.final, true);
    assert.equal(result.state, fail ? 'failed' : 'done');
    assert.equal(result.file, fail ? undefined : output);
    assert.equal(result.height, fail ? undefined : 1080);
    assert.doesNotMatch(JSON.stringify(result), /untrusted diagnostic/);
    await q.idle();
    assert.equal(notices.length, 0);
  }
});

test('约五秒的私聊下载直接返回保存结果，不再只报告进度或重复唤醒', async () => {
  let notices = 0;
  const q = createArchive({ file: path.join(tmp, 'five-seconds.json'), config: () => cfg,
    gate: () => ({ archiveMessages: async () => ({ owner, messages: [share, request('帮我下载一下')] }),
      archiveNotice: async () => { notices++; } }), client: () => client,
    transfer: async (j, _, { update }) => {
      update({ state: 'downloading', height: 1080 });
      await new Promise((resolve) => setTimeout(resolve, 4800));
      const file = path.join(tmp, j.id + '.mp4');
      fs.writeFileSync(file, 'test');
      return { file, bytes: 4, height: 1080 };
    } });
  const result = JSON.parse(await q.qq({ action: 'save' }, 'pm'));
  await q.idle();
  assert.equal(result.state, 'done');
  assert.equal(result.final, true);
  assert.equal(notices, 0);
  const [saved] = q.snapshot().items;
  assert.ok(saved.finishedAt >= saved.at + 4700);
});

test('超过等待窗口返回实测进度，不等到下载结束，后台完成后仅通知一次', async () => {
  let finish;
  const release = new Promise((r) => { finish = r; });
  const notices = [];
  const gate = () => ({ archiveMessages: async () => ({ owner, messages: [share, request('保存')] }),
    archiveNotice: async (...args) => { notices.push(args); return true; } });
  const q = createArchive({ gate, config: () => cfg, file: path.join(tmp, 'slow.json'), client: () => client, replyWindowMs: 25,
    transfer: async (j, _cfg, { update }) => {
      update({ state: 'downloading', height: 720, bytes: 3 });
      await release;
      const file = path.join(tmp, j.id + '.mp4');
      fs.writeFileSync(file, 'test');
      return { file, bytes: 4, height: 720 };
    } });
  const result = JSON.parse(await q.qq({ action: 'save' }, 'pm'));
  assert.equal(result.final, false);
  assert.equal(result.privateNoticeEnabled, true);
  assert.equal(result.state, 'downloading');
  assert.ok(Number.isFinite(Date.parse(result.observedAt)));
  assert.equal(result.bytes, 3);
  assert.equal(result.file, undefined);
  assert.equal(notices.length, 0);
  finish();
  await q.idle();
  assert.equal(q.snapshot().items[0].state, 'done');
  assert.equal(notices.length, 1);
});

test('群聊快速完成即返回最终状态，慢通知不阻塞下一条下载，通知按顺序处理', async () => {
  let finish;
  const stalled = new Promise((r) => { finish = r; });
  const notices = [];
  let n = 0;
  const gate = () => ({ archiveMessages: async () => ({ owner, groupId: '81',
    messages: [request('保存 ' + [bvid, 'BV1SPaQ65Esg'][n], { id: String(++n), isOwner: true })] }),
    archiveNotice: async (_, id) => { notices.push(id); await stalled; return true; } });
  const q = createArchive({ gate, config: () => ({ ...cfg, archiveGroup: true }), file: path.join(tmp, 'slow-notice.json'),
    client: () => ({ ...client, view: async ({ bvid }) => ({ ...video, bvid }) }),
    transfer: async (j) => {
      const file = path.join(tmp, j.id + '.mp4');
      fs.writeFileSync(file, 'test');
      return { file, bytes: 4, height: 720 };
    } });
  const first = JSON.parse(await q.qq({ action: 'save' }, 'group'));
  const second = JSON.parse(await q.qq({ action: 'save' }, 'group'));
  assert.equal(first.state, 'done');
  assert.equal(second.state, 'done');
  assert.deepEqual(notices, [first.id]);
  finish();
  await q.idle();
  assert.deepEqual(notices, [first.id, second.id]);
});

test('聊天在等待时中止，下载继续，完成后仍然通知主人', async () => {
  const ctrl = new AbortController();
  let notices = 0;
  const gate = () => ({ archiveMessages: async () => ({ owner, messages: [share, request('保存')] }),
    archiveNotice: async () => { notices++; return true; } });
  const q = createArchive({ gate, config: () => cfg, file: path.join(tmp, 'chat-abort.json'), client: () => client,
    transfer: async (j, _cfg, { signal }) => {
      ctrl.abort();
      assert.equal(signal.aborted, false);
      const file = path.join(tmp, j.id + '.mp4');
      fs.writeFileSync(file, 'test');
      return { file, bytes: 4, height: 720 };
    } });
  await q.qq({ action: 'save' }, 'pm', ctrl.signal);
  await q.idle();
  assert.equal(q.snapshot().items[0].state, 'done');
  assert.equal(notices, 1);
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
  assert.equal(notices[0][1], q.snapshot().items[0].id.slice(0, 8));
  assert.match(await save(), /已处理/);
  assert.doesNotMatch(await q.qq({ action: 'save' }, '82'), /private-video|秋夜|\.mp4/);
  text = '查一下本群下载进度';
  const status = await q.qq({ action: 'status' }, '81');
  assert.match(status, /已保存/);
  assert.doesNotMatch(status, /private-video|秋夜|\.mp4/);
  assert.match(await q.qq({ action: 'status' }, 'pm'), /private-video/);
  assert.match(await q.qq({ action: 'status' }, '82'), /没有找到/);
});

test('私聊查重不能拿到本机任务或上一位主人的文件和任务号', async () => {
  for (const origin of ['local', 'previous']) {
    const gate = () => ({ archiveMessages: async (sid) => ({ owner: sid === 'previous' ? '654321' : owner,
      messages: [share, request('保存一下')] }) });
    const q = createArchive({ file: path.join(tmp, origin + '.json'), config: () => cfg, gate, client: () => client,
      transfer: async (j) => {
        const file = path.join(tmp, j.id + '.mp4');
        fs.writeFileSync(file, 'abcd');
        return { file, bytes: 4, height: 720 };
      } });
    if (origin === 'local') await q.local({ operation: 'save', url });
    else await q.qq({ action: 'save' }, origin);
    await q.idle();
    const result = await q.qq({ action: 'save' }, 'pm');
    assert.deepEqual(JSON.parse(result), { duplicate: true, submitted: false });
    assert.equal(q.snapshot().items.length, 1);
    assert.match(await q.qq({ action: 'status' }, 'pm'), /没有找到/);
  }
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
  await assert.rejects(target(url + '?p=1', 2), /不一致/);
  assert.throws(() => ask(request('下载 ' + url + '?p=2 ' + url + '?p=1')), /多个候选/);
  assert.throws(() => ask(request('下载 ' + url + '?p=x')), /参数无效/);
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
  const opts = { config: () => cfg, file, gate, client: () => client, transfer, replyWindowMs: 0 };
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

test('下载历史可翻到第 50 条以外、筛选状态和搜索；不返回 QQ 身份', () => {
  const file = path.join(tmp, 'pages.json');
  const jobs = Array.from({ length: 64 }, (_, i) => ({ ...video, id: i.toString(16).padStart(8, '0'),
    owner, groupRef: 'private-ref', title: '分镜 ' + i, state: i === 62 ? 'cancelled' : 'done', at: now - i }));
  fs.writeFileSync(file, JSON.stringify({ jobs, used: {} }));
  const q = createArchive({ file, config: () => cfg });
  const page = q.snapshot({ limit: 20, offset: 60 });
  assert.equal(page.total, 64);
  assert.equal(page.items.length, 4);
  assert.equal(page.items[0].source, 'QQ 群聊');
  assert.equal(q.snapshot({ filter: 'other' }).total, 1);
  assert.equal(q.snapshot({ filter: 'done', query: bvid.toLowerCase() }).total, 63);
  assert.equal(q.snapshot({ query: '分镜 61' }).items[0].id, jobs[61].id);
  assert.equal(q.snapshot({ query: '#' + jobs[63].id }).total, 1);
  assert.ok(!page.items.some((j) => 'owner' in j || 'groupRef' in j));
});

test('删除记录只按完整任务号，清空跨页且保留成品、请求防重，旧确认不生效', async () => {
  const file = path.join(tmp, 'cleanup-index.json');
  const saved = path.join(tmp, 'retained.mp4');
  fs.writeFileSync(saved, 'video');
  const jobs = Array.from({ length: 61 }, (_, i) => ({
    ...video, id: 'abcd1234-' + i, owner, title: '视频 ' + i, at: now - i,
    state: ['done', 'cancelled', 'failed', 'interrupted'][i % 4], file: i % 4 ? undefined : saved,
  }));
  const used = { previous: now };
  fs.writeFileSync(file, JSON.stringify({ jobs, used }));
  const opts = { file, config: () => ({ ...cfg, archiveOn: false }) };
  const q = createArchive(opts);
  const page = q.snapshot({ offset: 60, limit: 20 });
  const clear = (revision) => q.local({ operation: 'clearHistory', revision });
  const remove = (id) => q.local({ operation: 'removeHistory', id });
  await assert.rejects(remove('abcd1234'), /找不到/);
  await assert.rejects(remove(), /找不到/);
  await assert.rejects(clear(), /重新确认/);
  assert.match(await remove(jobs[60].id), /1 条/);
  assert.equal(q.snapshot({ offset: 60, limit: 20 }).offset, 40);
  assert.equal(fs.readFileSync(saved, 'utf8'), 'video');
  await assert.rejects(clear(page.historyRevision), /重新确认/);
  const filtered = q.snapshot({ filter: 'done', query: '视频 0' });
  assert.equal(filtered.total, 1);
  assert.equal(filtered.historyCount, 60);
  assert.equal(createArchive(opts).snapshot().total, 60);
  assert.match(await clear(filtered.historyRevision), /60 条/);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), { jobs: [], used });
  assert.equal(createArchive(opts).snapshot().total, 0);
  assert.equal(fs.readFileSync(saved, 'utf8'), 'video');
  assert.equal(fs.existsSync(file + '.lock'), false);
});

test('清空崩溃后的历史不碰文件，下次同目录接单仍能回收中断任务的临时轨道', async () => {
  const file = path.join(tmp, 'crashed.json');
  const id = '12345678-1111-4111-8111-111111111111';
  const root = checkArchive(cfg);
  const work = path.join(root, '.bili-save-' + id);
  fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(work, 'out.v'), 'incomplete');
  const job = { id, root, title: '不应留下的标题', state: 'merging' };
  fs.writeFileSync(file, JSON.stringify({ jobs: [job], used: {} }));
  const q = createArchive({ file, config: () => ({ ...cfg, archiveOn: false }) });
  await q.local({ operation: 'clearHistory', revision: q.snapshot().historyRevision });
  assert.ok(fs.existsSync(work));
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /不应留下的标题/);
  const next = createArchive({ file, config: () => cfg, client: () => client, transfer: async () => { throw Error('fixture'); } });
  await next.local({ operation: 'save', url });
  await next.idle();
  assert.equal(fs.existsSync(work), false);
  assert.ok(!fs.readFileSync(file, 'utf8').includes(id));
});

test('清空历史不取消进行中或排队的任务，其他实例不能改，下载结束使旧确认失效', async () => {
  const file = path.join(tmp, 'cleanup-active.json');
  fs.writeFileSync(file, JSON.stringify({ jobs: [{ id: 'old', state: 'cancelled' }], used: {} }));
  let finish;
  const hold = new Promise((resolve) => { finish = resolve; });
  const opts = { file, config: () => cfg,
    client: () => ({ ...client, view: async ({ bvid }) => ({ ...video, bvid }) }),
    transfer: async (j) => {
      await hold;
      const dest = path.join(tmp, j.id + '.mp4');
      fs.writeFileSync(dest, 'test');
      return { file: dest, bytes: 4, height: 1080 };
    } };
  const q = createArchive(opts);
  await q.local({ operation: 'save', url });
  await q.local({ operation: 'save', url: 'BV1SPaQ65Esg' });
  const page = q.snapshot();
  assert.equal(page.historyCount, 1);
  const other = createArchive(opts);
  await assert.rejects(other.local({ operation: 'removeHistory', id: 'old' }), /另一实例/);
  for (const j of page.items.filter((x) => x.active))
    await assert.rejects(q.local({ operation: 'removeHistory', id: j.id }), /进行中/);
  await q.local({ operation: 'clearHistory', revision: page.historyRevision });
  const live = q.snapshot();
  assert.deepEqual(live.items.map((j) => j.state), ['waiting', 'starting']);
  finish();
  await q.idle();
  await assert.rejects(q.local({ operation: 'clearHistory', revision: live.historyRevision }), /重新确认/);
  assert.deepEqual(other.snapshot().items.map((j) => j.state), ['done', 'done']);
});

test('打开保存目录只取设置或记录，不接受客户端路径，拒绝移走或重定向的日期目录', async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'open-'));
  const root = fs.realpathSync(dir);
  const day = path.join(root, '2026-12-21');
  fs.mkdirSync(day);
  const file = path.join(tmp, 'locations.json');
  const j = { ...video, id: '1234abcd', state: 'done', root, file: path.join(day, '秋夜.mp4') };
  fs.writeFileSync(file, JSON.stringify({ jobs: [j, { ...j, id: 'bad', file: path.join(tmp, 'fake.mp4') }], used: {} }));
  const seen = [];
  const q = createArchive({ file, config: () => ({ ...cfg, archiveDir: root, archiveOn: false }), openDir: (p) => seen.push(p) });
  const open = (id) => q.local({ operation: 'openFolder', id });
  await assert.rejects(q.local({ operation: 'openFolder', path: tmp }), /只接受任务号/);
  await open();
  await open(j.id);
  await assert.rejects(open('bad'), /已改变/);
  await assert.rejects(open('missing'), /找不到/);
  fs.rmdirSync(day);
  await assert.rejects(open(j.id), /不存在/);
  const other = fs.mkdtempSync(path.join(tmp, 'outside-'));
  fs.symlinkSync(other, day, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(open(j.id), /不存在/);
  assert.deepEqual(seen, [root, day]);
});

test('宿主服务按任意顺序就绪时，主人历史接口均不被旧路由遮挡', async () => {
  const { apply } = await import('../src/index.js');
  const saved = process.env.DSH_TOOLS_PATH;
  const stub = path.join(tmp, 'define.mjs');
  fs.writeFileSync(stub, 'export const defineTool = spec => spec;');
  process.env.DSH_TOOLS_PATH = stub;
  try {
    for (const order of ['legacy', 'owner', 'concurrent']) {
      const hooks = {};
      let legacy = 0, route;
      const stop = await apply({ tools: { register: () => () => {} }, inject: ([k], fn) => { hooks[k] = fn; } });
      const raw = () => hooks.webServer({ webServer: { register() { legacy++; return () => { legacy--; }; } } });
      const auth = () => hooks.connection({ connection: { fetch: { register(r) { route = r; return () => { route = null; }; } } } });
      try {
        let off, dispose;
        if (order === 'legacy') { off = await raw(); assert.equal(legacy, 1); dispose = await auth(); }
        if (order === 'owner') { dispose = await auth(); off = await raw(); }
        if (order === 'concurrent') [off, dispose] = await Promise.all([raw(), auth()]);
        assert.equal(legacy, 0);
        const response = await route.fetch(new Request('http://localhost/api/bili-eyes?view=archive'));
        assert.equal(response.status, 200);
        assert.ok(Array.isArray((await response.json()).items));
        off?.();
        assert.equal(legacy, 0);
        dispose();
        assert.equal(route, null);
      } finally { stop(); }
    }
  } finally {
    if (saved == null) delete process.env.DSH_TOOLS_PATH;
    else process.env.DSH_TOOLS_PATH = saved;
  }
});

test('旧宿主配置读取和保存其他设置时不返回下载目录，主人接口保持原值', async () => {
  const base = 'http://localhost/api/bili-eyes';
  const legacy = makeApiFetch({ legacy: true });
  const read = async (api) => (await (await api(new Request(base + '?view=config'))).json()).config;
  saveConfig({ archiveDir: cfg.archiveDir });
  try {
    assert.ok(!(await read(legacy)).archiveDir);
    const saved = await legacy(new Request(base, { method: 'POST', body: JSON.stringify({ action: 'saveConfig', config: { writeGapSeconds: 61 } }) }));
    assert.equal(saved.status, 200);
    assert.ok(!(await saved.json()).config.archiveDir);
    assert.equal(path.resolve((await read(makeApiFetch())).archiveDir), path.resolve(cfg.archiveDir));
  } finally { saveConfig({ archiveDir: '', writeGapSeconds: DEFAULTS.writeGapSeconds }); }
});

test('旧宿主不暴露下载历史，也不能打开文件夹', async () => {
  const api = makeApiFetch({ legacy: true });
  const base = 'http://localhost/api/bili-eyes';
  assert.equal((await api(new Request(base + '?view=archive'))).status, 400);
  const result = await api(new Request(base, { method: 'POST', body: JSON.stringify({ action: 'archive', operation: 'openFolder' }) }));
  assert.match((await result.json()).error, /主人认证/);
  for (const operation of ['removeHistory', 'clearHistory']) {
    const res = await api(new Request(base, { method: 'POST', body: JSON.stringify({ action: 'archive', operation }) }));
    assert.match((await res.json()).error, /主人认证/);
  }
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
  const q = createArchive({ config: () => cfg, gate, client: () => client, file: path.join(tmp, 'qq.json'), replyWindowMs: 15,
    transfer: async (_, _cfg, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))) });
  assert.equal(JSON.parse(await q.qq({ action: 'save' }, 'pm')).state, 'starting');
  const id = q.snapshot().items[0].id.slice(0, 8);
  messages = [request('下载好了吗', { id: '3' })];
  assert.match(await q.qq({ action: 'status' }, 'pm'), new RegExp(id));
  assert.ok(q.snapshot().busy, '查询只读，不改变下载状态');
  messages = [request('取消下载 #' + (id === '10000000' ? '20000000' : '10000000'), { id: '4' })];
  assert.doesNotMatch(await q.qq({ action: 'cancel', id }, 'pm'), /已请求/);
  for (const ref of ['#' + id.slice(0, 4), '＃' + id + '0', '#12zz5678', '# ' + id.slice(0, 6)]) {
    messages = [request('取消下载 ' + ref, { id: 'bad-id' })];
    assert.match(await q.qq({ action: 'cancel' }, 'pm'), /8 位任务号/);
    assert.match(await q.qq({ action: 'cancel', id }, 'pm'), /8 位任务号/);
    assert.equal(q.snapshot().busy, true);
  }
  messages = [request('取消下载 ＃' + id.toUpperCase(), { id: '5' })];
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
