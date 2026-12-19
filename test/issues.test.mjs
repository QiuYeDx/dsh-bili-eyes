// GitHub #2、#4–#8。只用隔离目录、假接口和本机生成的测试视频。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-eyes-issues-'));
process.env.DSH_HOME = tmp;
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const { DEFAULTS } = await import('../src/config.js');
const { compactCells, look, resetLoginCache } = await import('../src/look.js');
const { BiliClient } = await import('../src/bili-api.js');
const { getSubtitles, mediaStatus, sheetNote, subtitleNote } = await import('../src/view-status.js');
const { downloadVideo, pickVideo } = await import('../src/media.js');
const { prepareCache } = await import('../src/cache-dirs.js');
const { makeAsk } = await import('../src/interact.js');
const { surf } = await import('../src/surf.js');
const { saveCredential } = await import('../src/credential.js');
const cfg = { ...DEFAULTS, cacheDir: tmp, mediaDir: tmp, comments: 0, danmaku: false, surfModel: 'opencode-go/demo' };
const bvid = 'BV1xx411c7mD';

test('#2 实际出图格数和格子尺寸取自排版，不按请求格数或带音量条的整图估算', () => {
  const result = { sheets: [1, 2].map(() => ({ width: 900, height: 700, cellW: 218, cellH: 163, cells: Array(6) })) };
  assert.match(sheetNote(result), /实际 12 格.*218×163.*bili_look_zoom.*from\/to/);
  assert.doesNotMatch(sheetNote(result, true), /bili_look_zoom/);
});

test('#4 #7 失败、没音轨和没有状态都不能根据 speechRate 推断视频内容', () => {
  for (const speechRate of [0, 7, undefined]) {
    for (const [source, expected] of [['asr-failed', /转写失败/], ['file-failed', /文件读取失败/],
      ['subtitle-failed', /字幕获取失败/], ['no-audio', /没有音轨/], ['no-key', /未尝试/],
      ['asr-empty', /未识别/], ['file-empty', /文件中没有/], ['other', /未取得台词状态/], [null, /未取得台词状态/]]) {
      const out = compactCells({ transcript: source ? { source } : null, plan: { inputs: { speechRate } } }, 40);
      assert.match(out, expected);
      assert.doesNotMatch(out, /没人说话|音乐|本机转写/);
    }
  }
});

test('#4 可识别的错误码能显示，凭据、本机路径和原始响应不进入模型', () => {
  for (const why of ['HTTP 401', 'ECONNREFUSED', 'exited with code 1', 'ENOENT']) {
    const error = why + ' https://private/token?a=secret C:\\Users\\name Bearer abcdef 回复原始消息';
    const out = compactCells({ transcript: { source: 'asr-failed', error } }, 60);
    assert.ok(out.includes(why));
    assert.doesNotMatch(out, /private|secret|Users|abcdef|回复/);
  }
});

test('#5 不查询、无轨、缺地址、需登录、空正文和失败各自有独立状态', async () => {
  const get = (client) => getSubtitles(client, bvid, 1, 'ok', false);
  for (const login of ['none', 'expired', 'unknown', 'disabled']) {
    const r = await getSubtitles({}, bvid, 1, login, false);
    assert.equal(r.state, login);
    assert.match(subtitleNote(r), /未查询/);
  }
  assert.equal((await getSubtitles({}, bvid, 1, 'ok', true)).state, 'brief');
  const tracks = (list, needLogin) => ({ subtitles: async () => ({ list, needLogin }) });
  assert.equal((await get(tracks([]))).state, 'absent');
  assert.equal((await get(tracks([], true))).state, 'login-required');
  assert.equal((await get(tracks([{}]))).state, 'missing-url');
  assert.equal((await get({ subtitles: async () => { throw Error('timeout'); } })).state, 'query-failed');
  const client = tracks([{ lan: 'zh' }, { subtitle_url: 'url' }]);
  client.subtitleBody = async () => [];
  assert.equal((await get(client)).state, 'empty');
  client.subtitleBody = async () => [{ text: 'hi' }];
  assert.equal((await get(client)).state, 'ready');
  client.subtitleBody = async () => { throw Error('HTTP 403 secret'); };
  const failed = await get(client);
  assert.equal(failed.state, 'download-failed');
  assert.match(subtitleNote(failed), /下载失败.*403/);
  assert.doesNotMatch(JSON.stringify(failed), /secret/);
});

test('#5 nav 保留未登录时的 WBI 数据，接口异常不能当成登录过期', async () => {
  const nav = (code, data) => new BiliClient({ fetchImpl: async () => ({ ok: true, json: async () => ({ code, data }) }) }).nav();
  assert.deepEqual(await nav(-101, { wbi_img: {} }), { isLogin: false, wbi_img: {} });
  await assert.rejects(nav(-503, {}), /查询失败/);
  await assert.rejects(nav(0), /查询失败/);
});

test('#6 缺地址和空轨列表分别报错，兼容蛇形字段与备用地址', () => {
  assert.equal(pickVideo([], 480), null);
  assert.throws(() => pickVideo([null, { height: 480, baseUrl: ' ' }], 480), /缺少可用下载地址/);
  const t = { width: 640, height: 360, base_url: 'url' };
  assert.equal(pickVideo([{}, t], 480), t);
  assert.ok(pickVideo([{ backup_url: ['backup'] }], 480));
});

test('#5 #6 机器可读的降级信息保留来源、档位和原因，未知画质不冒充请求档位', () => {
  const r = mediaStatus({ info: { height: 640, width: 360 }, source: { degraded: ['source-max-360p'], audioMissing: true } }, 480, null, 'missing-video-url');
  assert.equal(r.media.actual, 360);
  assert.deepEqual(r.media.reasons, ['missing-video-url', 'lower-resolution', 'audio-missing', 'source-max-360p']);
  assert.match(mediaStatus({}, 480, { cached: true }).via, /未知/);
  assert.deepEqual(mediaStatus({}, 480, { height: 360, sizeLimited: true }).media.reasons, ['size-limit']);
});

test('#8 工具沿用会话，三项后台任务按轮隔离，每轮内复用', async () => {
  const ids = [];
  const llm = { async *stream(opts) { ids.push(opts.sessionId); yield { type: 'text-delta', text: 'ok' }; } };
  const call = async (ask) => ask({ system: 's', user: 'u' });
  await call(makeAsk(llm, { agent: { session: { id: 'existing' } } }, cfg));
  await call(makeAsk(llm, { agent: { session: { header: { id: 'header' } } } }, cfg));
  assert.deepEqual(ids.splice(0), ['existing', 'header']);
  for (const scope of ['auto', 'guard', 'inbox', 'auto']) {
    const ask = makeAsk(llm, null, cfg, null, scope);
    await call(ask);
    await call(ask);
    assert.match(ask.sessionId, /^bili-eyes-/);
    assert.deepEqual(ids.slice(-2), [ask.sessionId, ask.sessionId]);
  }
  assert.equal(new Set(ids).size, 4);
});

test('#8 顺着逛从 surf 到各轮 stream 都传同一会话', async () => {
  const ids = [];
  const llm = { async *stream(opts) {
    const i = ids.push(opts.sessionId);
    const [name, args] = [['feed', {}], ['open_video', { ref: 'V1' }], ['finish', { picks: [{ ref: 'V1' }] }]][i - 1];
    yield { type: 'block-end', block: { type: 'tool-call', name, arguments: JSON.stringify(args), id: 'c' + i } };
  } };
  const clientOverride = { recommend: async () => [{ bvid, title: 'test', seconds: 45 }],
    view: async () => ({ aid: 1, title: 'test', owner: { mid: 1 } }), tags: async () => [], comments: async () => [] };
  const ask = makeAsk(llm, { session: { id: 'orig' } }, cfg);
  const result = await surf({ mode: 'explore' }, { cfg, ask, clientOverride, commentsTool: 'bili_eyes_comments' });
  assert.match(result.text, /bili_eyes_comments/);
  assert.doesNotMatch(result.text, /\bbili_comments\b/);
  assert.equal(result.meta.mode, 'explore');
  assert.deepEqual(ids, ['orig', 'orig', 'orig']);
});

const bins = ['ffmpeg', 'ffprobe'].every((bin) => spawnSync(bin, ['-version'], { windowsHide: true }).status === 0);
test('#2 #4 #5 #6 真实无声视频、旧缓存、字幕重试和结果缓存端到端', { skip: !bins && '需要 FFmpeg' }, async (t) => {
  const file = path.join(prepareCache(tmp, 'media'), bvid + '-p1-480p.mp4');
  const made = spawnSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i',
    'testsrc2=size=320x180:rate=12:duration=6', '-an', '-c:v', 'mpeg4', file], { windowsHide: true });
  assert.equal(made.status, 0, String(made.stderr));
  fs.utimesSync(file, 1, 1);
  const cached = await downloadVideo({}, { bvid, cid: 2, maxShort: 480, cfg });
  assert.equal(cached.height, 180);
  assert.equal(cached.codec, 'mpeg4');
  assert.equal(fs.statSync(file).mtimeMs, 1000, '媒体内容的修改时间不随命中改变');
  assert.ok(fs.statSync(file).atimeMs > 1000);
  const proto = BiliClient.prototype;
  t.mock.method(proto, 'ensureBuvid', async () => {});
  t.mock.method(proto, 'view', async () => ({ bvid, pubdate: 123, title: 'fixture', cid: 2, duration: 6, aid: 1 }));
  t.mock.method(proto, 'tags', async () => []);
  t.mock.method(proto, 'aiSummary', async () => ({ summary: '简介模式保留总结' }));
  const watch = (brief = false) => look({ url: bvid, brief }, { cfg });
  await assert.rejects(look({ url: bvid, from: 6 }, { cfg }), /from 要小于视频时长/);
  const first = await watch();
  assert.equal(first.meta.login, 'none');
  assert.equal(first.meta.transcript, 'no-audio');
  assert.match(first.text, /没有音轨/);
  assert.match(first.text, /单格 \d+×\d+(?: \/ \d+×\d+)* 像素.*bili_look_zoom/);
  assert.match(first.meta.via, /180P/);
  const second = await watch();
  assert.equal(second.cached, true);
  assert.deepEqual(second.meta.media, first.meta.media);
  assert.equal(second.meta.transcript, 'no-audio');
  saveCredential({ cookies: { SESSDATA: 'fake', DedeUserID: '1' } });
  let login = {};
  t.mock.method(proto, 'nav', async () => login);
  assert.equal((await watch()).meta.subtitle, 'unknown');
  resetLoginCache();
  login = { isLogin: false };
  assert.equal((await watch()).meta.subtitle, 'expired');
  resetLoginCache();
  login = { isLogin: true };
  let attempts = 0;
  t.mock.method(proto, 'subtitles', async () => { attempts++; return { list: [{ subtitle_url: 'mock', lan: 'ai-zh' }] }; });
  t.mock.method(proto, 'subtitleBody', async () => {
    if (attempts === 1) throw Error('HTTP 403 secret');
    return [{ start: 0, end: 4, text: '测试字幕' }];
  });
  const brief = await watch(true);
  assert.equal(attempts, 0);
  assert.match(brief.text, /简介模式保留总结/);
  assert.match(brief.text, /未查询字幕/);
  const failed = await watch();
  assert.equal(failed.meta.subtitle, 'download-failed');
  assert.doesNotMatch(failed.text, /secret/);
  const success = await watch();
  assert.equal(success.meta.subtitle, 'ready');
  assert.match(success.text, /测试字幕/);
  assert.equal((await watch()).cached, true);
  assert.equal(attempts, 2);
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'bili-eyes', 'transcripts')), []);
  const full = await look({ url: bvid }, { cfg: { ...cfg, maxFullSeconds: 5, longWindowSeconds: 10 } });
  assert.doesNotMatch(full.text, /只看了开头/);
});

test('#1 激活中途工具重名时只撤回本插件的工具，不启动后台轮询', async (t) => {
  const { apply } = await import('../src/index.js');
  const stub = path.join(tmp, 'define-tool.mjs');
  fs.writeFileSync(stub, 'export const defineTool = (d) => d;');
  const previous = process.env.DSH_TOOLS_PATH;
  process.env.DSH_TOOLS_PATH = stub;
  t.after(() => {
    if (previous == null) delete process.env.DSH_TOOLS_PATH;
    else process.env.DSH_TOOLS_PATH = previous;
  });
  const timers = t.mock.method(globalThis, 'setInterval', () => ({ unref() {} }));
  for (const name of ['bili_comments', 'bili_confirm']) {
    const tools = new Set([name]);
    let error = '';
    const dispose = await apply({
      inject() {},
      logger: { error(m) { error = m; } },
      tools: { register(d) {
        if (tools.has(d.name)) throw Error('tool "' + d.name + '" is already registered');
        tools.add(d.name);
        return () => tools.delete(d.name);
      } },
    });
    assert.deepEqual([...tools], [name]);
    dispose();
    assert.match(error, /already registered/);
    assert.deepEqual([...tools], [name]);
  }
  assert.equal(timers.mock.callCount(), 0);
});
