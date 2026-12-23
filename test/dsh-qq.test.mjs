// dsh-qq 适配：门卫（会话对照、主人原话、叫醒她）和三个桥接补丁。桥接目录、OneBot、桥接控制台都是假的。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-eyes-dshqq-'));
process.env.DSH_HOME = tmp;
const { dshQqGate, bridgeSettings } = await import('../src/adapters/dsh-qq.js');
const { patchStatus, applyPatches, findBridgeDirs, bridgeDirOf, patchCheck } = await import('../src/adapters/dsh-qq-patch.js');
const { gateKind, sessionContext } = await import('../src/gate.js');
const { DEFAULTS } = await import('../src/config.js');
const { createArchiveDelivery, archiveWaitPatch } = await import('../src/adapters/archive-wait.js');

test('桥接在主人私聊等待时交接多个保存结果；别人的会话、预回复和无令牌请求不能取走', () => {
  const store = () => {
    const list = new Map();
    return { add: (_, note) => list.set(note.taskId, note), peek: () => [...list.values()],
      take() { const items = this.peek(); list.clear(); return items; } };
  };
  const key = 'private:12345';
  let owner = key;
  const delivery = createArchiveDelivery(store, () => owner);
  const note = (id) => ({ taskId: 18, name: 'B站视频保存结果', instruction: '核实结果\n【保存任务号】\n' + id });
  assert.equal(delivery.add('group:1', note('12345678')), false);
  assert.equal(delivery.add(key, note('xx')), false);
  assert.equal(delivery.add(key, { ...note('12345678'), name: '其他提醒' }), false);
  for (const id of ['aabbcc11', 'aabbcc11', '22aabbcc']) assert.equal(delivery.add(key, note(id)), true);
  assert.equal(delivery.pending(key, 'valid', true), false);
  assert.equal(delivery.pending(key, '', false), false);
  assert.equal(delivery.pending('group:1', 'valid', false), false);
  assert.equal(delivery.pending(key, 'valid', false), true);
  owner = 'private:54321';
  assert.equal(delivery.pending(key, 'valid', false), false);
  owner = key;
  const st = { pendingWakeReasons: [{ reason: 'scheduled' }, { reason: 'private' }] };
  assert.deepEqual(delivery.collect(key, st, 0).ids, ['aabbcc11', '22aabbcc']);
  assert.deepEqual(st.pendingWakeReasons, [{ reason: 'private' }]);
  assert.equal(delivery.collect(key, st, 0), null);
  assert.deepEqual(delivery.peek(key), []);
  delivery.add(key, note('aabbccdd'));
  assert.equal(delivery.take(key).length, 1);
  assert.equal(delivery.collect(key, st, 0), null);
  assert.equal(archiveWaitPatch('scheduledNotes.add(target, note);').state, 'unsupported');
});

function bridgeDir() {
  const dir = fs.mkdtempSync(path.join(tmp, 'bridge-'));
  fs.mkdirSync(path.join(dir, 'state'));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ ownerQQ: '10001', consolePort: 3300, snowluma: { httpUrl: 'http://ob/', accessToken: 'k' } }));
  fs.writeFileSync(path.join(dir, 'state', 'console-token'), 'ct\n');
  fs.writeFileSync(path.join(dir, 'state', 'sessions.json'), JSON.stringify({ sessions: { 'private:10001': 's-owner', 'private:20002': 's-other', 'group:555': 's-grp' } }));
  return dir;
}
/** 假的 OneBot + 桥接控制台：按路径回答，记下所有请求。 */
function fakeNet({ schedulerDown = false } = {}) {
  const calls = []; const tasks = [];
  const ok = (data) => ({ ok: true, status: 200, json: async () => data });
  const fetchImpl = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ url, method: init.method ?? 'GET', body, headers: init.headers });
    const u = new URL(url);
    if (u.host === 'ob') {
      if (u.pathname === '/get_friend_msg_history') return ok({ status: 'ok', data: { messages: [
        { time: 100, sender: { user_id: 10001 }, message: [{ type: 'text', data: { text: '旧的' } }] },
        { time: 200, sender: { user_id: 10001 }, message: [{ type: 'text', data: { text: '可以' } }] },
        { time: 210, sender: { user_id: 3606805829 }, message: [{ type: 'text', data: { text: '她自己说的' } }] },
      ] } });
      if (u.pathname === '/get_group_msg_history') return ok({ status: 'ok', data: { messages: [
        { time: 220, sender: { user_id: 20002 }, message: [{ type: 'text', data: { text: '群友：发' } }] },
        { time: 230, sender: { user_id: 10001 }, message: [{ type: 'text', data: { text: '关注吧' } }] },
      ] } });
      if (u.pathname === '/send_private_msg') return ok({ status: 'ok', data: { message_id: 1 } });
    }
    if (schedulerDown) throw new Error('ECONNREFUSED');
    if (u.pathname === '/api/scheduler') return ok({ tasks });
    if (u.pathname === '/api/scheduler/tasks' && init.method === 'POST') { const t = { id: tasks.length + 1, enabled: false, ...body }; tasks.push(t); return ok({ task: t }); }
    const m = /\/api\/scheduler\/tasks\/(\d+)(\/run)?$/.exec(u.pathname);
    if (m && !m[2]) { const task = tasks[Number(m[1]) - 1]; Object.assign(task, body); return ok({ ok: true, task }); }
    if (m && m[2]) return ok({ ok: true, taskId: Number(m[1]), outcomes: [{ target: 'private:10001', status: 'sent' }] });
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { calls, tasks, fetchImpl };
}

test('dsh-qq：读桥接设置；缺主人 QQ 或令牌时说清楚', () => {
  const dir = bridgeDir();
  const s = bridgeSettings(dir);
  assert.deepEqual([s.ok, s.ownerQQ, s.consoleToken, s.oneBotHttp], [true, '10001', 'ct', 'http://ob']);
  fs.writeFileSync(path.join(dir, 'config.json'), '{}');
  fs.rmSync(path.join(dir, 'state', 'console-token'));
  assert.equal(bridgeSettings(dir).problems.length, 2);
  assert.equal(bridgeSettings(path.join(tmp, 'nope')).ok, false);
});

test('dsh-qq 门卫：只有主人私聊可信；只取主人的原话（群友和她自己说的不算）', async () => {
  const dir = bridgeDir(); const net = fakeNet();
  const g = dshQqGate({ qqBridgeDir: dir }, { fetchImpl: net.fetchImpl });
  assert.deepEqual(await g.context({ sessionId: 's-owner' }), { trusted: true, label: '主人私聊' });
  assert.equal((await g.context({ sessionId: 's-grp' })).trusted, false);
  assert.equal((await g.context({ sessionId: 's-other' })).label, '别人的私聊');
  assert.equal((await g.context({ sessionId: 'whatever' })).trusted, false);
  const priv = await g.ownerMessages({ sessionId: 's-owner', since: 150_000 });
  assert.deepEqual(priv.messages.map((m) => m.text), ['可以']);
  const grp = await g.ownerMessages({ sessionId: 's-grp', since: 0 });
  assert.deepEqual(grp.messages.map((m) => m.text).sort(), ['关注吧', '可以', '旧的'].sort());
  assert.equal(net.calls.find((c) => c.url.includes('get_friend')).headers.authorization, 'Bearer k');
});

test('撤回同意和批准发生在同一秒时使用实际消息顺序，换绑及陌生会话不提供主人消息', async () => {
  const {judge} = await import('../src/act.js');
  const dir = bridgeDir();
  const messages = ['可以','不要'].map((text,i)=>({time:200,message_seq:i+1,user_id:10001,
    message:[{type:'text',data:{text}}]}));
  const g = dshQqGate({qqBridgeDir:dir},{fetchImpl:async()=>Response.json({status:'ok',data:{messages}})});
  for (const sessionId of ['unknown','s-other']) assert.deepEqual((await g.ownerMessages({sessionId})).messages,[]);
  for (let i=0;i<2;i++) {
    const history = await g.ownerMessages({sessionId:'s-owner'});
    assert.equal(judge(history.messages,1),'no');
    messages.reverse();
  }
  const moved = dshQqGate({qqBridgeDir:dir},{fetchImpl:async()=>{
    fs.writeFileSync(path.join(dir,'state/sessions.json'),JSON.stringify({sessions:{'private:10001':'other'}}));
    return Response.json({status:'ok',data:{messages}});
  }});
  assert.deepEqual((await moved.ownerMessages({sessionId:'s-owner'})).messages,[]);
});

test('下载通知只唤醒主人私聊，复用停用的 AI 任务，不直接发送固定文字', async () => {
  const dir = bridgeDir(); const net = fakeNet();
  const g = dshQqGate({ qqBridgeDir: dir }, net);
  assert.equal(await g.archiveNotice('10001', '1234abcd'), true);
  assert.equal(await g.archiveNotice('10001', 'abcd5678'), true);
  assert.equal(net.tasks.length, 1);
  const [task] = net.tasks;
  assert.deepEqual([task.enabled, task.kind, task.targets], [false, 'ai', ['private:10001']]);
  assert.match(task.instruction, /bili_save_video.*status/);
  assert.match(task.instruction, /abcd5678$/);
  assert.doesNotMatch(task.instruction, /1234abcd/);
  assert.equal(net.calls.filter((c) => c.url.endsWith('/run')).length, 2);
  task.targets = ['group:555'];
  assert.equal(await g.archiveNotice('10001', '11111111'), false);
  assert.equal(await g.archiveNotice('20002', '11111111'), false);
  assert.equal(await g.archiveNotice('10001', 'untrusted input'), false);
  assert.equal(net.calls.filter((c) => c.url.endsWith('/run')).length, 2);
  assert.equal(net.calls.some((c) => c.url.includes('send_private_msg')), false);
});

test('已经请求执行但响应丢失时不立即直发第二份通知', async () => {
  const net = fakeNet();
  const g = dshQqGate({qqBridgeDir:bridgeDir()}, {fetchImpl:async(url,init)=>{
    const response = await net.fetchImpl(url,init);
    if (url.endsWith('/run')) throw Error('timeout');
    return response;
  }});
  assert.equal((await g.notify({kind:'inbox',text:'模拟通知'})).ok,false);
  assert.equal(net.calls.filter(c=>c.url.endsWith('/run')).length,1);
  assert.equal(net.calls.some(c=>c.url.includes('send_private_msg')),false);
});

test('普通通知也核实实际结果，不能改写同名群任务或在跳过时声称成功', async () => {
  for (const kind of ['inbox', 'comments', 'recommend', 'drafts']) {
    const net = fakeNet();
    const g = dshQqGate({ qqBridgeDir: bridgeDir() }, { fetchImpl: (url, init) => url.endsWith('/run')
      ? Response.json({ok:true, taskId:1, outcomes:[{target:'private:10001',status:'skipped'}]})
      : net.fetchImpl(url, init) });
    assert.equal((await g.notify({kind, text:'模拟通知'})).ok, false);
    net.tasks[0].targets = ['group:555'];
    net.calls.length = 0;
    assert.equal((await g.notify({kind, text:'仅给主人'})).ok, false);
    assert.ok(net.calls.every(x => x.method === 'GET'));
  }
});

test('桥接同一会话号映射到多个位置时不能误认主人', async () => {
  const dir = bridgeDir();
  fs.writeFileSync(path.join(dir,'state/sessions.json'), JSON.stringify({sessions:{'private:10001':'s','group:555':'s'}}));
  assert.equal((await dshQqGate({qqBridgeDir:dir}).context({sessionId:'s'})).trusted, false);
});

test('下载通知被桥接跳过或超时时，不记为送达，不走固定消息兜底', async () => {
  const dir = bridgeDir();
  for (const down of [true, false]) {
    const net = fakeNet({ schedulerDown: down });
    const g = dshQqGate({ qqBridgeDir: dir }, { fetchImpl: (url, init) => url.endsWith('/run')
      ? Response.json({ ok: true, taskId: 1, outcomes: [{ target: 'private:10001', status: 'skipped' }] })
      : net.fetchImpl(url, init) });
    assert.equal(await g.archiveNotice('10001', '1234abcd').catch(() => false), false);
    assert.equal(net.calls.some((c) => c.url.includes('send_private_msg')), false);
  }
});

test('dsh-qq 转达：没有唤醒任务就建一个停用的，改写指令再运行；桥接不通就直接私聊主人', async () => {
  const dir = bridgeDir(); const net = fakeNet();
  const g = dshQqGate({ qqBridgeDir: dir }, { fetchImpl: net.fetchImpl });
  assert.deepEqual(await g.notify({ kind: 'recommend', text: '《x》https://www.bilibili.com/video/BV1', items: [{ title: 'x' }] }), { ok: true });
  assert.equal(net.tasks.length, 1);
  assert.deepEqual([net.tasks[0].name, net.tasks[0].enabled, net.tasks[0].targets[0]], ['B站推荐', false, 'private:10001']);
  assert.match(net.tasks[0].instruction, /【推荐】\n《x》/);
  assert.ok(net.calls.some((c) => c.url.endsWith('/tasks/1/run')));
  // 第二次复用同一个任务，旧的推荐内容被换掉
  await g.notify({ kind: 'recommend', text: '第二条' });
  assert.equal(net.tasks.length, 1);
  assert.doesNotMatch(net.tasks[0].instruction, /《x》/);
  // 收件箱用另一个任务
  await g.notify({ kind: 'inbox', text: '新消息', items: [1, 2] });
  assert.deepEqual(net.tasks.map((t) => t.name), ['B站推荐', 'B站收件箱']);
  // 桥接不通：直接私聊主人
  const down = fakeNet({ schedulerDown: true });
  const g2 = dshQqGate({ qqBridgeDir: dir }, { fetchImpl: down.fetchImpl });
  assert.deepEqual(await g2.notify({ kind: 'inbox', text: '新消息' }), { ok: true });
  assert.equal(down.calls.at(-1).body.message, '【B站收件箱】\n新消息');
});

test('门卫来源：dsh-qq 要填了目录才生效；builtin 不问任何人', async () => {
  assert.equal(gateKind({ ...DEFAULTS, gateMode: 'dsh-qq', qqBridgeDir: '' }), 'builtin');
  assert.equal(gateKind({ ...DEFAULTS, gateMode: 'dsh-qq', qqBridgeDir: 'x' }), 'dsh-qq');
  assert.equal(gateKind({ ...DEFAULTS, gateMode: 'builtin', gateUrl: 'http://127.0.0.1:1/g' }), 'builtin');
  assert.equal(gateKind({ ...DEFAULTS, gateUrl: 'http://127.0.0.1:1/g' }), 'http');
  const dir = bridgeDir();
  const r = await sessionContext({ ...DEFAULTS, gateMode: 'dsh-qq', qqBridgeDir: dir }, 's-owner');
  assert.deepEqual([r.trusted, r.gate], [true, 'dsh-qq']);
});

function fakeBridgeSrc() {
  const dir = fs.mkdtempSync(path.join(tmp, 'src-'));
  fs.mkdirSync(path.join(dir, 'src')); fs.mkdirSync(path.join(dir, 'plugins', 'qq-agent-presets'), { recursive: true });
  const bridge = ['function segmentsToText(segs) {', '    switch (d.type) {', "      case 'json': out.push('[卡片消息]'); break;", '    }', '}', 'async function reportAgentError(key, error, label, { silent = false } = {}) {', '    if (!silent) await sendToQQ(key, agentErrorUserText(d, { audited: shouldAuditKey(key) }));', '}', ''].join('\r\n');
  const restrict = ['const SAFE_EXACT = new Set([', "  'read_file',", "  'todo_write',", ']);', ''].join('\r\n');
  fs.writeFileSync(path.join(dir, 'src', 'bridge.js'), bridge);
  fs.writeFileSync(path.join(dir, 'plugins', 'qq-agent-presets', 'qq-tool-restrict.mjs'), restrict);
  return { dir, bridge, restrict };
}

test('评论工具别名双向迁移，只移除插件写入的白名单行，保留已有桥接项', async () => {
  const { dir, restrict } = fakeBridgeSrc();
  const { toolsFor } = await import('../src/tool-list.js');
  const file = path.join(dir, 'plugins', 'qq-agent-presets', 'qq-tool-restrict.mjs');
  const manual = restrict.replace("  'read_file',", "  'read_file',\r\n  'bili_comments', // 其他插件");
  fs.writeFileSync(file, manual);
  const tools = toolsFor({ commentsTool: 'bili_eyes_comments' });
  applyPatches(dir);
  assert.deepEqual(patchStatus(dir, tools).whitelist.obsolete, ['bili_comments']);
  applyPatches(dir, { tools });
  assert.equal(patchStatus(dir, tools).whitelist.missing.length, 0);
  assert.deepEqual(patchStatus(dir, tools).whitelist.obsolete, []);
  assert.ok(applyPatches(dir, { tools }).every((s) => s.result === 'skip'));
  assert.match(fs.readFileSync(file, 'utf8'), /'bili_comments', \/\/ 其他插件/);
  assert.deepEqual(patchStatus(dir).whitelist.obsolete, ['bili_eyes_comments']);
  applyPatches(dir);
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /bili_eyes_comments/);
  applyPatches(dir, { revert: true });
  assert.equal(fs.readFileSync(file, 'utf8'), manual);
});

test('桥接补丁：打上、重复打不变、还原后和原文件一字不差；不像桥接的目录直接报错', async () => {
  const { dir, bridge, restrict } = fakeBridgeSrc();
  const { ALL_TOOLS } = await import('../src/tool-list.js');
  assert.deepEqual([patchStatus(dir).card, patchStatus(dir).errors, patchStatus(dir).whitelist.missing.length], ['original', 'original', ALL_TOOLS.length]);
  assert.ok(applyPatches(dir).every((s) => s.result === 'done'));
  const st = patchStatus(dir);
  assert.deepEqual([st.card, st.errors, st.whitelist.missing.length], ['patched', 'patched', 0]);
  assert.ok(applyPatches(dir).every((s) => s.result === 'skip'));
  const patched = fs.readFileSync(path.join(dir, 'src', 'bridge.js'), 'utf8');
  assert.ok(!/[^\r]\n/.test(patched), '保留原文件的换行（CRLF）');
  applyPatches(dir, { revert: true });
  assert.equal(fs.readFileSync(path.join(dir, 'src', 'bridge.js'), 'utf8'), bridge);
  assert.equal(fs.readFileSync(path.join(dir, 'plugins', 'qq-agent-presets', 'qq-tool-restrict.mjs'), 'utf8'), restrict);
  assert.ok(fs.existsSync(path.join(dir, 'src', 'bridge.js.bak-bili-eyes')));
  assert.throws(() => applyPatches(path.join(tmp, 'empty')), /不像 dsh-qq 桥接/);
});

test('等待补丁可重复安装、完整还原，等待流程变化或替换点落在其他接口时不写入', () => {
  const fixture = [
    '  const scheduledNotes = createScheduledNoteStore();',
    '  const schedulerOwnerKey = () => "private:12345";',
    '      scheduledNotes.add(target, note);',
    '    const notes = scheduledNotes.peek(key);',
    '      scheduledNotes.take(key);',
    '    const server = http.createServer(async (req, res) => {',
    "        if (url.pathname === '/api/socialV2/wait') {",
    '          const baseline = 0;',
    '          let aborted = false;',
    '          if (replyWait) {',
    '          } else while (Date.now() - start < timeoutMs && !aborted) {',
    '              while (Date.now() - lastNewAt < quietMs && !aborted) break;',
    '          }',
    "          if (socialV2.conversations.get(canonicalV2Key(key)) !== st || !agentTokenOk(key, req.headers['x-agent-token']) || !v2ToolEnabled('waitMessages')) return;",
    '          finishWait();',
    '          sendJson({',
    '            ok: true,',
    '            key,',
    "            purpose: replyWait ? 'reply' : 'messages',",
    '            timeout: replyWait ? !quiet : !arrived || false,',
    '          });',
    '        }',
    "        if (url.pathname === '/api/socialV2/check-send') return;",
    '    });',
  ];
  for (const eol of ['\n', '\r\n']) {
    const raw = fixture.join(eol);
    const patched = archiveWaitPatch(raw);
    assert.equal(patched.state, 'original');
    assert.match(patched.source, /biliDelivery.collect/);
    assert.equal(archiveWaitPatch(patched.source).source, patched.source);
    assert.equal(archiveWaitPatch(patched.source, true).source, raw);
    if (eol === '\r\n') assert.doesNotMatch(patched.source, /[^\r]\n/);
    const wrongScope = raw.replace('          let aborted = false;', '') + eol + '          let aborted = false;';
    for (const changed of [wrongScope, raw.replace('/check-send', '/new-route'), raw.replace('!agentTokenOk', '!newCheck'),
      raw + eol + '      scheduledNotes.take(key);', patched.source.replace('biliDelivery.collect', 'edited.collect')]) {
      assert.equal(archiveWaitPatch(changed).source, changed);
      assert.equal(archiveWaitPatch(changed, true).source, changed);
    }
  }
});

test('桥接补丁：桥接版本变了（找不到要改的行）就跳过并报出来，不硬改', () => {
  const { dir } = fakeBridgeSrc();
  fs.writeFileSync(path.join(dir, 'src', 'bridge.js'), '// 新版本，代码全变了\n');
  const steps = applyPatches(dir);
  assert.deepEqual(steps.filter((s) => s.result === 'fail').map((s) => s.item), ['card', 'errors']);
  assert.equal(fs.readFileSync(path.join(dir, 'src', 'bridge.js'), 'utf8'), '// 新版本，代码全变了\n');
});

test('找桥接：从 DSH 会话的工作目录往上找；.jsonl 和 .zstd 会话头都认', async () => {
  const zlib = await import('node:zlib');
  const { dir } = fakeBridgeSrc();
  fs.mkdirSync(path.join(dir, 'state', 'agents'), { recursive: true });
  const sessions = fs.mkdtempSync(path.join(tmp, 'sessions-'));
  const head = (cwd) => `${JSON.stringify({ type: 'session', version: 4, id: 'session-x', cwd })}\n`;
  const put = (proj, file, data) => { const d = path.join(sessions, proj, 'session-1'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, file), data); };
  put('--bridge--', 'session.v3.jsonl', head(path.join(dir, 'state', 'agents')));
  put('--home--', 'session.v3.jsonl', head(os.homedir()));
  put('--broken--', 'session.v4.jsonl.zstd', 'not zstd');
  assert.equal(bridgeDirOf(path.join(dir, 'state', 'agents')), dir);
  assert.equal(bridgeDirOf(tmp), '');
  assert.deepEqual(findBridgeDirs(sessions), [dir]);
  assert.deepEqual(findBridgeDirs(path.join(tmp, 'no-such-dir'), [path.join(dir, 'state')]), [dir], '没有会话目录时用另外给的工作目录');
  if (typeof zlib.zstdCompressSync === 'function') {
    const other = fakeBridgeSrc().dir;
    const frame = (s) => zlib.zstdCompressSync(Buffer.from(s));
    put('--zstd--', 'session.v4.jsonl.zstd', Buffer.concat([frame(head(other)), frame('{"type":"x"}\n')]));
    assert.deepEqual(findBridgeDirs(sessions).sort(), [dir, other].sort());
  }
});

test('安装检查：卡片补丁没打要说清后果；没填门卫的告诉他怎么填；打了没重启也提醒', () => {
  const { dir } = fakeBridgeSrc();
  const raw = patchCheck(dir, '');
  assert.equal(raw.ok, false);
  assert.equal(raw.optional, false);
  assert.match(raw.label, /「\[卡片消息\]」/);
  assert.match(raw.label, /工具白名单缺 \d+ 个/);
  assert.match(raw.hint, /门卫来源选「dsh-qq」、桥接目录填 /);
  assert.deepEqual(raw.go, ['inbox', 'settings']);
  assert.match(patchCheck(dir, `${dir}${path.sep}`).hint, /^去「收件箱 → 设置 → 门卫」点「一键适配」/, '门卫里填的就是这个桥接');

  applyPatches(dir);
  fs.mkdirSync(path.join(dir, 'state'), { recursive: true });
  const lock = path.join(dir, 'state', 'bridge.lock');
  fs.writeFileSync(lock, '1');
  const old = new Date(Date.now() - 60_000); fs.utimesSync(lock, old, old);
  const stale = patchCheck(dir, dir);
  assert.equal(stale.ok, false);
  assert.match(stale.label, /还是改之前启动的/);
  assert.equal(stale.hint, '在桥接的控制中心重启一次桥接');
  fs.utimesSync(lock, new Date(), new Date(Date.now() + 1000));
  assert.deepEqual([patchCheck(dir, dir).ok, patchCheck(dir, dir).label.endsWith('补丁都打上了')], [true, true]);

  // 只差「偶发报错」算可选
  const { dir: d2 } = fakeBridgeSrc();
  applyPatches(d2);
  const src = fs.readFileSync(path.join(d2, 'src', 'bridge.js'), 'utf8');
  fs.writeFileSync(path.join(d2, 'src', 'bridge.js'), src.replace(/if \(!silent && d\.code !== 'MALFORMED_RESPONSE'\)[^\r\n]*/, "if (!silent) await sendToQQ(key, agentErrorUserText(d, { audited: shouldAuditKey(key) }));"));
  const minor = patchCheck(d2, d2);
  assert.deepEqual([minor.ok, minor.optional], [false, true]);
  assert.match(minor.label, /偶发报错补丁没打/);
});
