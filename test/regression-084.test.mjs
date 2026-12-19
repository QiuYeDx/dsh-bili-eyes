// 0.8.4 的回归测试只使用临时目录、模拟门卫和本地假客户端。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-eyes-084-'));
process.env.DSH_HOME = tmp;
const { DEFAULTS, loadConfig, saveConfig, applyEnv } = await import('../src/config.js');
const { clearDir, dirStats, prepareCache, cachePath } = await import('../src/cache-dirs.js');
const { mediaDirOf } = await import('../src/media.js');
const { request, confirm, loadDrafts, saveDrafts, setVerifyDelay, readAudit, audit, ownerAsked, ownerUnfav, ownerUnfollow, deleteSent } = await import('../src/act.js');
const { inboxTool, commentTool, confirmTool, handleDraft } = await import('../src/interact.js');
const { loadInbox, saveInbox } = await import('../src/inbox.js');
const { bindHost } = await import('../src/gate.js');
const { autoSurfOnce } = await import('../src/auto-surf.js');
const { BiliClient } = await import('../src/bili-api.js');
const { PRIVATE_TOOLS, READ_TOOLS } = await import('../src/tool-list.js');

setVerifyDelay(0);
function scenario(settings = {}, client = {}) {
  const dir = fs.mkdtempSync(path.join(tmp, 'case-'));
  const cfg = { ...DEFAULTS, permCommentOut: 'approve', permLikeOut: 'approve', ...settings };
  return { cfg, client, via: 'ui', draftsFile: path.join(dir, 'drafts.json'), auditFile: path.join(dir, 'audit.jsonl') };
}
const like = (aid) => ({ kind: 'like', payload: { aid }, target: { oid: String(aid) }, preview: '点赞' });
const comment = (oid, text = '你好') => ({ kind: 'comment', payload: { oid, text, type: 1 }, target: { oid }, preview: text });
async function draft(o, req) {
  const r = await request(req, o);
  assert.equal(r.status, 'draft', r.text);
  return r.draft.id;
}

test('自定义父目录和无法确认归属的文件都保留，只清理可识别的缓存', () => {
  const base = fs.mkdtempSync(path.join(tmp, 'mixed-'));
  const cfg = { cacheDir: base, mediaDir: base };
  const env = {};
  applyEnv(cfg, env);
  const media = mediaDirOf(cfg);
  const board = env.DSH_VIDEO_CACHE_DIR;
  assert.equal(media, env.DSH_VIDEO_MEDIA_DIR);
  assert.notEqual(media, board);
  const video = 'BV1xx411c7mD-p1-480p.mp4';
  const key = '0123456789abcdef0123';
  const folder = path.join(media, key);
  fs.mkdirSync(folder);
  const preserved = [path.join(base, video), path.join(base, 'notes.json'), path.join(media, 'user.mp4'), path.join(folder, 'memo.txt'), path.join(board, 'other.json')];
  for (const file of preserved) fs.writeFileSync(file, 'keep');
  for (const file of [path.join(media, video), path.join(folder, 'video.mp4'), path.join(folder, 'meta.json'), path.join(board, key + '.json')]) fs.writeFileSync(file, 'cache');
  assert.equal(dirStats(media, 'media').files, 3);
  assert.equal(clearDir(media, 'media').files, 3);
  assert.equal(clearDir(board, 'storyboard').files, 1);
  assert.equal(clearDir(media, 'media').files, 0);
  for (const file of preserved) assert.equal(fs.readFileSync(file, 'utf8'), 'keep');
  assert.throws(() => clearDir(base, 'media'), /专用/);
  assert.throws(() => clearDir(base), /类型/);
});

test('同名目录已含用户文件或指向链接时拒绝接管', () => {
  const base = fs.mkdtempSync(path.join(tmp, 'links-'));
  const dir = cachePath(base, 'media');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'user.txt'), 'keep');
  assert.throws(() => prepareCache(base, 'media'), /标记/);
  assert.throws(() => clearDir(dir, 'media'), /标记/);
  const link = cachePath(base, 'storyboard');
  fs.symlinkSync(dir, link, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => prepareCache(base, 'storyboard'), /链接/);
  assert.throws(() => clearDir(link, 'storyboard'), /链接/);
  assert.equal(fs.readFileSync(path.join(dir, 'user.txt'), 'utf8'), 'keep');
});

test('旧桥接放行工具时，群聊、他人私聊、无会话和门卫异常均不能读写收件箱或按编号回复', async () => {
  assert.ok(!READ_TOOLS.includes('bili_inbox') && PRIVATE_TOOLS.includes('bili_inbox'));
  const st = loadInbox();
  st.items = [{ id: 'd1', status: 'new', kind: 'dm', text: '私人内容', user: { name: '主人' } }];
  saveInbox(st);
  const gateOpts = { service: { context({ sessionId }) {
    if (sessionId === 'error') throw new Error('offline');
    return { trusted: sessionId === 'owner' };
  } } };
  const opts = { cfg: DEFAULTS, gateOpts };
  for (const id of ['group', 'other', '', 'error']) {
    const exec = { session: { id } };
    for (const action of ['list', 'done', 'ignore']) {
      const r = await inboxTool({ action, ids: ['d1'] }, exec, opts);
      assert.equal(r.status, 'refused');
      assert.doesNotMatch(r.text, /私人内容/);
    }
    assert.equal((await commentTool({ inbox: 'd1' }, exec, opts)).status, 'refused');
  }
  assert.equal(loadInbox().items[0].status, 'new');
  const owner = { agent: { session: { id: 'owner' } } };
  assert.match((await inboxTool({}, owner, opts)).text, /私人内容/);
  assert.equal((await inboxTool({ action: 'done', ids: ['d1'] }, owner, opts)).status, 'ok');
  assert.equal(loadInbox().items[0].status, 'done');
});

test('内置门卫需要本机明确批准，QQ 群和未知会话不能触发读取', async () => {
  let cards = 0;
  const unbind = bindHost({ get: (k) => k === 'approval' ? { request: async () => { cards++; return 'allowed-once'; } } : null });
  try {
    const call = (agentPreset) => inboxTool({}, { agent: { session: { header: { id: 's', agentPreset } } } });
    assert.equal((await inboxTool({}, {})).status, 'refused');
    assert.equal((await call('qq-chat')).status, 'refused');
    assert.equal((await call('default')).status, 'ok');
    assert.equal(cards, 1);
  } finally { unbind(); }
});

test('同一草稿并发确认只发送一次，发送前已经持久化占用', async () => {
  let calls = 0;
  const o = scenario({}, { likeVideo: async () => {
    assert.equal(loadDrafts(o.draftsFile).list[0].status, 'sending');
    calls++;
    await new Promise((r) => setTimeout(r, 15));
  } });
  const id = await draft(o, like(1));
  const both = await Promise.all([confirm(id, 'send', o), confirm(id, 'send', o)]);
  assert.deepEqual(both.map((r) => r.status), ['sent', 'refused']);
  assert.equal(calls, 1);
  assert.equal(readAudit(20, o.auditFile).filter((e) => e.status === 'ok').length, 1);
});

test('两个不同草稿确认时重查每日额度、同视频顶层评论和间隔', async () => {
  const o = scenario({ likePerDay: 1 }, { likeVideo: async () => {}, addComment: async () => ({ rpid: '8' }) });
  const ids = await Promise.all([draft(o, like(1)), draft(o, like(2)), draft(o, comment('3')), draft(o, comment('3', '另一个文案'))]);
  assert.equal(new Set(ids).size, 4);
  assert.equal((await confirm(ids[2], 'send', o)).status, 'sent');
  assert.match((await confirm(ids[3], 'send', o)).text, /已经评论过/);
  assert.ok((await confirm(ids[0], 'send', o)).wait > 0);
  assert.equal((await confirm(ids[0], 'send', { ...o, now: Date.now() + 10000 })).status, 'sent');
  assert.match((await confirm(ids[1], 'send', { ...o, now: Date.now() + 20000 })).text, /额度用完/);
});

test('草稿发出被隐藏或遭风控时，保存结果不能覆盖暂停', async () => {
  for (const hidden of [true, false]) {
    const o = scenario({}, { addComment: async () => {
      if (!hidden) throw Object.assign(new Error('risk'), { code: -352 });
      return { rpid: '999' };
    }, commentState: async () => 17 });
    const id = await draft(o, comment('100'));
    const next = await draft(o, like(2));
    assert.equal((await confirm(id, 'send', o)).status, hidden ? 'hidden' : 'failed');
    const st = loadDrafts(o.draftsFile);
    assert.ok(st.pausedUntil > Date.now());
    assert.equal(st.list.find((x) => x.id === id).status, hidden ? 'sent' : 'failed');
    assert.match((await confirm(next, 'send', o)).text, /暂停/);
  }
});

test('过期草稿不阻塞重新起草，账号改变不能确认旧账号草稿', async () => {
  const o = scenario({}, { cookies: { DedeUserID: '1' } });
  const id = await draft({ ...o, now: Date.now() - 86400000 }, like(1));
  const fresh = await draft(o, like(1));
  assert.notEqual(id, fresh);
  const r = await confirm(fresh, 'send', { ...o, client: { cookies: { DedeUserID: '2' } } });
  assert.match(r.text, /账号/);
});

test('闲聊里的赞和已经撤回的指令不能替代主人同意', () => {
  assert.equal(ownerAsked([{ at: 1, text: '这个视频真赞' }], 'like'), null);
  assert.equal(ownerAsked([{ at: 1, text: '帮我点赞' }, { at: 2, text: '别点赞了' }], 'like'), null);
});

test('等待审批卡片期间打开全部停下，允许卡片也不发', async () => {
  const o = scenario();
  const file = path.join(tmp, 'card.json');
  let calls = 0;
  const cfg = saveConfig({ permLikeOut: 'approve' }, file);
  const r = await request(like(1), { ...o, cfg, via: 'tool', client: { likeVideo: async () => calls++ },
    approve: async () => { saveConfig({ writePaused: true }, file); return 'allowed-once'; } });
  assert.match(r.text, /全部停下/);
  assert.equal(calls, 0);
});

test('模型生成冲浪决定期间按下全部停下，旧配置不会导致发送', async () => {
  const file = path.join(tmp, 'surf-config.json');
  saveConfig({ permLikeOut: 'auto', autoSurfOn: true }, file);
  let calls = 0;
  const result = await autoSurfOnce({ cfg: loadConfig(file), ask: async () => {
    saveConfig({ writePaused: true }, file);
    return '{"likes":[1]}';
  }, deps: {
    surf: async () => ({ items: [{ title: '测试', bvid: 'BV1xx411c7mD' }], text: '测试' }),
    writeClient: async () => ({ view: async () => ({ aid: 1, owner: { mid: 88 } }), likeVideo: async () => calls++ }),
  } });
  assert.equal(calls, 0);
  assert.equal(result.likes[0].status, 'refused');
});

test('设置页取关、取消收藏、删除评论也遵守全部停下', async () => {
  const o = scenario({ writePaused: true });
  audit({ status: 'ok', kind: 'follow', target: { mid: '44' } }, o.auditFile);
  audit({ status: 'ok', kind: 'fav', target: { oid: '45' } }, o.auditFile);
  const entry = audit({ status: 'ok', kind: 'comment', target: { oid: '46' }, rpid: '200' }, o.auditFile);
  assert.match((await ownerUnfollow(44, o)).text, /全部停下/);
  assert.match((await ownerUnfav(45, o)).text, /全部停下/);
  await assert.rejects(deleteSent(entry.id, o), /全部停下/);
});

test('另一个进程持锁时不发送也不改写它的锁文件', async () => {
  const o = scenario();
  const id = await draft(o, like(10));
  fs.writeFileSync(o.draftsFile + '.lock', 'other');
  const r = await confirm(id, 'send', o);
  assert.equal(r.status, 'refused');
  assert.equal(loadDrafts(o.draftsFile).list[0].status, 'pending');
  assert.equal(fs.readFileSync(o.draftsFile + '.lock', 'utf8'), 'other');
});

test('重新加载配置后权限关闭、跟随风控暂停均能阻止预先起好的草稿', async () => {
  const file = path.join(tmp, 'change.json');
  const o = scenario();
  o.cfg = saveConfig({ permLikeOut: 'approve', permFollowOut: 'approve' }, file);
  const id = await draft(o, like(1));
  const follow = await draft(o, { kind: 'follow', payload: { mid: 22 }, preview: '关注', target: { mid: '22' } });
  saveConfig({ permLikeOut: 'off' }, file);
  assert.match((await confirm(id, 'send', o)).text, /关了/);
  const state = loadDrafts(o.draftsFile);
  state.followPausedUntil = Date.now() + 3600000;
  saveDrafts(state, o.draftsFile);
  assert.match((await confirm(follow, 'send', o)).text, /关注暂停/);
});

test('评论引擎的独立额度和楼层次数在草稿发送时重新计算', async () => {
  for (const rule of [{ engPerDay: 1 }, { engRounds: 1 }, { engPerVideoHour: 1 }]) {
    const o = scenario({ permReplyHome: 'approve', engQuotaShared: false, ...rule });
    const target = { root: '12', parent: '13', oid: '11', engine: 'guard' };
    const id = await draft(o, { kind: 'reply', audience: 'home', target, payload: { ...target, text: '回复' }, preview: '回复' });
    audit({ kind: 'reply', status: 'ok', target: { ...target, parent: '14' } }, o.auditFile);
    const r = await confirm(id, 'send', o);
    assert.match(r.text, /额度用完|已经回过/);
  }
});

test('收藏附带点赞也要占点赞额度，后续收藏失败仍记下已发出的赞', async () => {
  const o = scenario({ likePerDay: 1 }, { likeVideo: async () => {}, favFolders: async () => { throw Error('收藏失败'); } });
  const req = { kind: 'fav', payload: { aid: 33, like: true }, target: { oid: '33' }, preview: '点赞收藏' };
  const id = await draft(o, req);
  assert.equal((await confirm(id, 'send', o)).status, 'failed');
  assert.match((await request(like(1), o)).text, /额度用完/);
  assert.match((await request(req, o)).text, /不能同时点赞/);
});

test('收件箱关联草稿不能在群里确认，设置页发出后标记为已处理', async () => {
  const cfg = { ...DEFAULTS, permReplyOut: 'approve' };
  const st = loadInbox();
  st.items = [{ id: 'r1', kind: 'reply', status: 'notified' }];
  saveInbox(st);
  const client = { addComment: async () => ({ rpid: '77' }) };
  const target = { root: '10', parent: '11', oid: '1', inbox: 'r1' };
  const id = await draft({ cfg, via: 'ui', client }, { kind: 'reply', target, payload: { ...target, text: '内容' }, preview: '内容' });
  const denied = await confirmTool({ draft: id }, { session: { id: 'group' } }, { cfg, gateOpts: { service: { context: () => ({ trusted: false }) } } });
  assert.equal(denied.status, 'refused');
  assert.doesNotMatch(denied.text, /内容/);
  assert.equal((await handleDraft(id, 'send', { cfg, via: 'ui', client })).status, 'sent');
  assert.equal(loadInbox().items[0].status, 'done');
});

test('实际发送 POST 前再检查，不受请求排队影响', async () => {
  let calls = 0;
  const c = new BiliClient({ cookies: { bili_jct: 'test', SESSDATA: 'mock' }, minIntervalMs: 0, fetchImpl: async () => { calls++; throw Error('unexpected'); } });
  c.beforeWrite = () => { throw Error('已暂停'); };
  await assert.rejects(c.likeVideo(1), /已暂停/);
  assert.equal(calls, 0);
});
