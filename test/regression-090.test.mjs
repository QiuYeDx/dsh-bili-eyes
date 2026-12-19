// 0.9.0：使用独立数据目录、模拟模型与本地无声测试片，不读取真实凭据。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { spawnSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-eyes-090-'));
process.env.DSH_HOME = tmp;
const { DEFAULTS, DATA_DIR, saveConfig, parseRates } = await import('../src/config.js');
const { meter, normalizeUsage, usageReport, estimateInput, BudgetError } = await import('../src/model-usage.js');
const { makeAsk } = await import('../src/interact.js');
const { processBatch, loadEngine } = await import('../src/engine.js');
const { explore } = await import('../src/surf-agent.js');
const { summarize, surf } = await import('../src/surf.js');
const { autoSurfOnce } = await import('../src/auto-surf.js');
const { resultKey, readResult, writeResult, pruneResults } = await import('../src/result-cache.js');
const { runVideo, videoUsage } = await import('../src/video-jobs.js');
const { lookFile, look, lookZoom } = await import('../src/look.js');
const { prepareCache } = await import('../src/cache-dirs.js');
const { BiliClient } = await import('../src/bili-api.js');
const { makeApiHandler } = await import('../src/api.js');
const cfg = { ...DEFAULTS, surfModel: 'demo/surf', engineModel: 'demo/comment', tokenRates: 'demo/surf 2 1 3' };
const target = { provider: 'demo', model: 'surf' };
const invocation = { ...target, system: 'test', messages: [{ role: 'user', content: [{ type: 'text', text: 'secret-prompt' }] }], maxTokens: 100 };
const bits = { inputTokens: 100, cacheReadTokens: 40, cacheWriteTokens: 10, outputTokens: 30 };
function mock(usage = bits) {
  const calls = [];
  return { calls, async *stream(options) {
    calls.push(options);
    yield { type: 'text-delta', text: 'secret-reply' };
    if (usage) yield { type: 'usage', usage };
    yield { type: 'finish', reason: { kind: 'stop' } };
  } };
}
async function run(session, opts = invocation) {
  for await (const _ of session.stream(opts)) { /* drain */ }
}
const today = () => usageReport(cfg).periods[0];
const later = () => new Promise((r) => setImmediate(r));

test('单价和模型校验，不限额兼容已有配置', () => {
  const file = path.join(tmp, 'rates.json');
  assert.deepEqual(parseRates('demo/chat 0.5 0 3').get('demo/chat'), [0.5, 0, 3]);
  assert.throws(() => saveConfig({ tokenRates: 'demo/chat 0 1 -4' }, file), /单价/);
  assert.throws(() => saveConfig({ tokenRates: 'demo/chat 1 1 1\ndemo/chat 2 2 2' }, file), /单价/);
  assert.throws(() => saveConfig({ engineModel: 'oops' }, file), /provider/);
  assert.throws(() => saveConfig({ dailyTokens: -1 }, file), /预算/);
  assert.equal(DEFAULTS.dailyTokens, 0);
  assert.equal(DEFAULTS.autoSurfDailyTokens, 0);
});

test('DSH 分列缓存读写；兼容接口的总输入不重复计缓存', () => {
  assert.deepEqual(normalizeUsage(bits), { input: 150, output: 30, cached: 40, written: 10, estimated: 0 });
  const compatible = { prompt_tokens: 150, prompt_tokens_details: { cached_tokens: 40 }, completion_tokens: 30 };
  assert.equal(normalizeUsage(compatible).input, 150);
  assert.equal(normalizeUsage(compatible).cached, 40);
});

test('用量按来源与模型累计，费用只估算已配置部分，日志无提示词和回答', async () => {
  const model = mock();
  const a = makeAsk(model, null, cfg, null, 'surf');
  const b = makeAsk(model, null, cfg, null, 'guard');
  for (const ask of [a, b]) assert.equal(await ask({ system: 'test', user: 'secret-prompt' }), 'secret-reply');
  assert.deepEqual(model.calls.map((c) => c.model), ['surf', 'comment']);
  assert.equal(a.usage.calls, 1);
  assert.equal(today().calls, 2);
  assert.equal(today().cost, (110 * 2 + 40 + 30 * 3) / 1000000);
  assert.equal(today().unpriced, 1);
  assert.equal(today().sources.guard.cached, 40);
  assert.equal(today().total, 360);
  assert.doesNotMatch(fs.readFileSync(path.join(DATA_DIR, 'model-usage.json'), 'utf8'), /secret-/);
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  assert.deepEqual(usageReport(cfg, tomorrow).periods.map((p) => p.calls), [0, 2, 2]);
  tomorrow.setDate(tomorrow.getDate() + 7);
  assert.deepEqual(usageReport(cfg, tomorrow).periods.map((p) => p.calls), [0, 0, 2]);
});

test('缺用量时做估算，流失败仍记账并释放预留', async () => {
  const a = meter(mock(null), cfg, 'inbox');
  await run(a);
  assert.equal(a.stats.estimated, 1);
  assert.ok(a.stats.input > 0 && a.stats.output > 0);
  const b = meter({ async *stream() { throw new Error('offline'); } }, cfg, 'guard');
  await assert.rejects(run(b), /offline/);
  assert.equal(b.stats.errors, 1);
  const c = meter(mock(), { ...cfg, dailyTokens: today().total + estimateInput(invocation) + 100 }, 'guard');
  await run(c);
  assert.equal(c.stats.calls, 1);
});

test('每日总预算拦截、自己逛独立预算、动态缩短输出上限', async () => {
  const llm = mock();
  await assert.rejects(run(meter(llm, { ...cfg, dailyTokens: 1 }, 'surf')), BudgetError);
  await assert.rejects(run(meter(llm, { ...cfg, autoSurfDailyTokens: 1 }, 'auto')), BudgetError);
  assert.equal(llm.calls.length, 0);
  const remaining = { ...cfg, autoSurfDailyTokens: 1, dailyTokens: today().total + estimateInput(invocation) + 23 };
  await assert.rejects(run(meter(llm, remaining, 'inbox')), BudgetError, '评论输出空间过小时整批等待，避免截断 JSON');
  await run(meter(llm, remaining, 'surf'));
  assert.equal(llm.calls[0].maxTokens, 23);
});

test('同进程并发只能有一个请求使用最后的预算', async () => {
  const limit = today().total + estimateInput(invocation) + invocation.maxTokens;
  const options = { ...cfg, dailyTokens: limit };
  let release;
  const wait = new Promise((r) => { release = r; });
  const a = run(meter({ async *stream() { await wait; yield { type: 'usage', usage: bits }; } }, options, 'guard'));
  await later();
  try { await assert.rejects(run(meter(mock(), options, 'surf')), BudgetError); }
  finally { release(); await a; }
});

test('快速挑选、总结和最后一次决策共用单圈上限，不能借回退继续请求', async () => {
  const llm = mock();
  const limited = { ...cfg, surfOutputLimit: 30 };
  const ask = makeAsk(llm, null, limited, null, 'auto');
  await ask({ system: 's', user: 'u' });
  await assert.rejects(ask({ system: 's', user: 'u' }), BudgetError);
  assert.equal(llm.calls.length, 1);
  const a = makeAsk(llm, null, { ...cfg, dailyTokens: 1 });
  let fallback = false;
  await assert.rejects(surf({}, { ask: a, cfg, clientOverride: { cookies: {}, recommend() { fallback = true; } } }), BudgetError);
  assert.equal(fallback, false);
});

test('探索超过剩余输入预算时不调用额外总结，保留已打开视频', async () => {
  let calls = 0;
  const llm = { async *stream() {
    const i = ++calls;
    yield { type: 'block-end', block: { type: 'tool-call', name: i === 1 ? 'feed' : 'open_video', arguments: i === 1 ? '{}' : '{"ref":"V1"}', id: 'c' + i } };
    yield { type: 'usage', usage: { inputTokens: i === 1 ? 100 : 60000, outputTokens: 20, cacheReadTokens: 10 } };
  } };
  const client = { recommend: async () => [{ bvid: 'BV1xx411c7mD', title: 'test', seconds: 45 }],
    view: async () => ({ aid: 1, title: 'test', owner: { mid: 1 } }), tags: async () => [], comments: async () => ({ list: [] }) };
  const r = await explore({ picks: 1 }, { llm, target, client, cfg });
  assert.equal(calls, 2);
  assert.equal(r.picks.length, 1);
  assert.equal(r.usage.in, 60120);
});

test('评论遇到预算限制只等待，不占用三次模型失败重试', async () => {
  const st = loadEngine();
  const x = { key: 'test', text: '问题', source: 'guard', user: { mid: 3 }, oid: 7 };
  const ask = makeAsk(mock(), null, { ...cfg, dailyTokens: 1 }, null, 'guard');
  for (let i = 0; i < 4; i++) {
    const r = await processBatch([x], { ask, st, cfg: { ...cfg, guardMode: 'notify' } });
    assert.equal(r.results[0].action, 'held');
    assert.ok(x.retry.after > 0);
  }
  assert.equal(ask.usage.calls, 0);
  assert.equal(st.decisions.length, 0);
});

test('同一用户同一视频的重复评论合并判断，其他用户保留独立判断', async () => {
  const st = loadEngine();
  const items = [1, 1, 2].map((mid, i) => ({ key: String(i), oid: 7, text: '问题', source: 'guard', user: { mid } }));
  let prompt;
  const r = await processBatch(items, { st, cfg, ask: async ({ user }) => {
    prompt = user;
    return '[{"k":1,"cat":"skip"},{"k":2,"cat":"owner"}]';
  } });
  assert.doesNotMatch(prompt, /\[3\]/);
  assert.deepEqual(r.results.map((x) => x.action), ['skipped', 'skipped', 'notified']);
});

test('同一模型可复用快速摘要，只提交有变化的视频', async () => {
  const materials = ['video A', 'video B'].map((title) => ({ title, author: 'up', desc: '说明', tags: [], comments: [], seconds: 120 }));
  const prompts = [];
  const ask = Object.assign(async ({ user }) => {
    prompts.push(user);
    return '[{"i":1,"note":"有趣"},{"i":2,"note":"喜欢"}]';
  }, { target });
  await summarize(materials, { ask });
  assert.deepEqual(await summarize(materials, { ask }), ['有趣', '喜欢']);
  materials[1].comments.push('新');
  await summarize(materials, { ask });
  assert.equal(prompts.length, 2);
  assert.doesNotMatch(prompts[1], /video A/);
  assert.match(prompts[1], /video B/);
});

test('禁止互动且没有可用的推荐渠道时跳过自己逛的决策调用', async () => {
  const ask = makeAsk(mock(), null, cfg, null, 'auto');
  const r = await autoSurfOnce({ cfg, ask, deps: { surf: async () => ({ items: [{ title: 'test' }] }) } });
  assert.equal(r.ok, true);
  assert.equal(r.tokens.calls, 0);
});

const keyOf = (id) => resultKey(['test', id], cfg);
const artifact = (text = 'ok') => ({ text, pngs: [Buffer.from('frame')], cached: false, meta: { sheets: 1 } });
const job = (id, extra = {}) => ({ key: keyOf(id), meta: {}, timeout: 5, cfg: { ...cfg, cacheHours: 0, maxPerHour: 1000 }, ...extra });
const cache = path.join(DATA_DIR, 'cache');

test('分镜配置、热评、弹幕和文字预算变化都会让缓存失效', () => {
  const base = resultKey(['video'], cfg);
  for (const [k, v] of Object.entries({ maxSheets: 2, comments: 0, danmaku: false, textBudget: 1500, scanQuality: '720' })) {
    assert.notEqual(resultKey(['video'], { ...cfg, [k]: v }), base, k);
  }
  assert.equal(resultKey(['video'], { ...cfg, dailyTokens: 12 }), base);
});

test('结果缓存容量上限按最近使用顺序逐组淘汰，普通文件不受影响', async () => {
  const c = { ...cfg, resultCacheMb: 1 };
  const image = Buffer.alloc(440000);
  const [a, b, d] = [1, 2, 3].map(keyOf);
  writeResult(a, 'first', [image], c);
  writeResult(b, 'second', [image], c);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(readResult(a, c).text, 'first');
  fs.writeFileSync(path.join(cache, 'personal.png'), image);
  writeResult(d, 'third', [image], c);
  assert.equal(readResult(b, c), null);
  assert.equal(fs.existsSync(path.join(cache, b + '-1.png')), false);
  assert.equal(readResult(a, c).text, 'first');
  assert.equal(readResult(d, c).text, 'third');
  assert.equal(fs.statSync(path.join(cache, 'personal.png')).size, image.length);
});

test('到期扫描清理图片和文字，关闭缓存时不读不写', () => {
  const key = keyOf('expire');
  const disabled = { ...cfg, cacheHours: 0 };
  writeResult(key, 'one', artifact().pngs, disabled);
  assert.equal(readResult(key, cfg), null);
  writeResult(key, 'one', artifact().pngs, cfg);
  assert.equal(readResult(key, disabled), null);
  pruneResults(cfg, Date.now() + 25 * 3600000);
  assert.equal(fs.existsSync(path.join(cache, key + '.json')), false);
  assert.equal(fs.existsSync(path.join(cache, key + '-1.png')), false);
  assert.equal(fs.existsSync(path.join(cache, 'personal.png')), true);
});

test('多个相同请求共用一次渲染，取消一个等待者不影响其余调用', async () => {
  let renders = 0;
  const ctl = new AbortController();
  const render = async ({ signal }) => {
    renders++;
    await later();
    assert.equal(signal.aborted, false);
    return artifact();
  };
  const a = runVideo(job('same', { signal: ctl.signal }), render);
  const b = runVideo(job('same'), render);
  const c = runVideo(job('same'), render);
  ctl.abort();
  await assert.rejects(a, /abort/i);
  assert.equal((await b).text, 'ok');
  assert.equal((await c).shared, true);
  assert.equal(renders, 1);
  assert.equal(videoUsage(cfg).running, 0);
});

test('队列达到容量时拒绝新的不同任务，取消未开始的任务立即释放名额', async () => {
  let release;
  const p = new Promise((r) => { release = r; });
  const small = { ...cfg, videoQueueMax: 2 };
  const ctl = new AbortController();
  const a = runVideo(job('active', { cfg: small }), async () => { await p; return artifact(); });
  let cancelledCalls = 0;
  const b = runVideo(job('cancelled', { cfg: small, signal: ctl.signal }), async () => { cancelledCalls++; return artifact(); });
  try {
    await assert.rejects(runVideo(job('overflow', { cfg: small }), async () => artifact()), /队列/);
    ctl.abort();
    await assert.rejects(b, /abort/i);
    assert.equal(videoUsage(cfg).running, 1);
  } finally { release(); await a; }
  assert.equal(cancelledCalls, 0);
});

test('等待时缓存填充、小时额度变化按出队时状态计算，高清和普通独立', async () => {
  const limit = videoUsage(cfg).watched + 1;
  const capped = { ...cfg, maxPerHour: limit };
  const a = runVideo(job('first', { cfg: capped }), async () => {
    writeResult(keyOf('filled'), 'existing', artifact().pngs, capped);
    return artifact();
  });
  const b = runVideo(job('filled', { cfg: capped }), () => assert.fail('应命中缓存'));
  const c = runVideo(job('new', { cfg: capped }), async ({ limited }) => ({ text: String(limited), pngs: [] }));
  const z = runVideo(job('zoom', { cfg: capped, kind: 'zoom' }), async ({ limited }) => {
    assert.equal(limited, false);
    return artifact();
  });
  await a;
  assert.equal((await b).text, 'existing');
  assert.equal((await c).text, 'true');
  await z;
  assert.equal(videoUsage(cfg).watched, limit);
  assert.equal(videoUsage(cfg).zoomed, 1);
});

test('超时触发 abort，底层没有退出前不抢跑下一项，超时结果不写缓存', async () => {
  const events = [];
  const a = runVideo(job('timed', { timeout: 0.02, cfg }), async ({ signal }) => {
    signal.addEventListener('abort', () => events.push('abort'));
    await new Promise((r) => setTimeout(r, 70));
    events.push('exit');
    return artifact();
  });
  const b = runVideo(job('next'), async () => { events.push('next'); return artifact(); });
  await assert.rejects(a, /超过/);
  await b;
  assert.deepEqual(events, ['abort', 'exit', 'next']);
  assert.equal(readResult(keyOf('timed'), cfg), null);
});

test('设置页取消共用任务时所有订阅者均收到通知，本机路径不发给队列接口', async () => {
  const handler = makeApiHandler();
  const call = async (body) => {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    Object.assign(req, { method: body ? 'POST' : 'GET', headers: {}, url: '/api/bili-eyes?view=videoQueue' });
    let result;
    await handler(req, { writeHead() {}, end(s) { result = JSON.parse(s); } });
    return result;
  };
  const params = job('admin-cancel', { fileDuration: 6, meta: { title: 'private-local-name' } });
  const render = ({ signal }) => new Promise((resolve) => signal.addEventListener('abort', () => resolve(artifact())));
  const finished = Promise.allSettled([runVideo(params, render), runVideo(params, render)]);
  await later();
  const q = await call();
  assert.equal(q.items[0].waiters, 2);
  assert.doesNotMatch(JSON.stringify(q), /private-local-name/);
  const action = { action: 'cancelVideo', id: q.items[0].id };
  assert.equal((await call(action)).cancelled, true);
  for (const r of await finished) assert.match(r.reason.message, /取消/);
  assert.equal((await call(action)).cancelled, false);
  assert.deepEqual((await call()).items, []);
});

test('计量文件异常时启用预算的请求不能继续消费，也不覆盖原文件', async () => {
  const file = path.join(DATA_DIR, 'model-usage.json');
  const saved = fs.readFileSync(file);
  const llm = mock();
  try {
    fs.writeFileSync(file, '[{}]');
    await assert.rejects(run(meter(llm, { ...cfg, dailyTokens: 5000 }, 'guard')), BudgetError);
    assert.equal(llm.calls.length, 0);
    assert.equal(fs.readFileSync(file, 'utf8'), '[{}]');
  } finally { fs.writeFileSync(file, saved); }
});

test('设置页概览接口按周期返回实际用量与预算，限额项可被设置页读取', async () => {
  const handler = makeApiHandler();
  const query = async (view) => {
    let data;
    await handler({ method: 'GET', url: '/api/bili-eyes?view=' + view, headers: {} }, {
      writeHead() {}, end(text) { data = JSON.parse(text); },
    });
    assert.equal(data.ok, true, data.error);
    return data;
  };
  saveConfig({ dailyTokens: 100000, tokenRates: cfg.tokenRates });
  const overview = await query('overview');
  assert.equal(overview.modelUsage.dailyTokens, 100000);
  assert.equal(overview.modelUsage.periods[0].calls, today().calls);
  assert.equal(overview.usage.capacity, DEFAULTS.videoQueueMax);
  assert.equal(overview.cache.resultCacheMb, 512);
  assert.ok((await query('config')).fields.some((x) => x.key === 'engineModel' && x.group === 'budget'));
});

const ffmpeg = ['ffmpeg', 'ffprobe'].every((bin) => spawnSync(bin, ['-version'], { windowsHide: true }).status === 0);
test('真实 FFmpeg 无声短片：并发合并、PNG 分镜、二次命中、修改备注后刷新', { skip: !ffmpeg && '本机未装 FFmpeg' }, async () => {
  const file = path.join(tmp, 'fixture.mp4');
  const made = spawnSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=12:duration=6', '-an', '-c:v', 'mpeg4', file], { windowsHide: true });
  assert.equal(made.status, 0, String(made.stderr));
  const local = { ...cfg, cacheDir: tmp, mediaDir: tmp, maxPerHour: 1000 };
  const before = videoUsage(local).rendered;
  const watch = (note) => lookFile({ file, title: '测试片', note }, { cfg: local });
  const [a, b] = await Promise.all([watch('备注 A'), watch('备注 A')]);
  assert.equal(videoUsage(local).rendered - before, 1);
  assert.equal([a, b].filter((x) => x.cached).length, 1);
  assert.equal(a.pngs[0].subarray(1, 4).toString(), 'PNG');
  assert.deepEqual(a.pngs, b.pngs);
  assert.equal((await watch('备注 A')).cached, true);
  const changed = await watch('备注 B');
  assert.equal(changed.cached, false);
  assert.match(changed.text, /备注 B/);
  assert.doesNotMatch(changed.text, /备注 A/);
});

test('模拟 B站接口与真实 FFmpeg 配合，普通观看、只看简介、放大看分别取数', { skip: !ffmpeg && '本机未装 FFmpeg' }, async (t) => {
  const bvid = 'BV1xx411c7mD';
  const dir = prepareCache(tmp, 'media');
  const made = spawnSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=12:duration=6', '-an', '-c:v', 'mpeg4', path.join(dir, bvid + '-p1-480p.mp4')], { windowsHide: true });
  assert.equal(made.status, 0, String(made.stderr));
  t.mock.method(BiliClient.prototype, 'request', async (url) => {
    if (url.includes('/view?')) return { bvid, pubdate: 123, title: '视频标题', cid: 2, duration: 6, aid: 1 };
    if (url.includes('/tags?')) return [{ tag_name: '标签' }];
    if (url.includes('/spi')) return {};
    throw new Error('没有高清流');
  });
  const options = { cfg: { ...cfg, useLogin: false, cacheDir: tmp, mediaDir: tmp, danmaku: false, comments: 0, maxPerHour: 1000 } };
  const a = await look({ url: bvid }, options);
  assert.ok(a.pngs.length, a.text);
  assert.equal((await look({ url: bvid }, options)).cached, true);
  const short = await look({ url: bvid, brief: true }, options);
  assert.equal(short.pngs.length, 0);
  assert.equal(short.cached, false);
  const zoom = await lookZoom({ url: bvid, from: 0, to: 4 }, options);
  assert.equal(zoom.cached, false);
  assert.ok(zoom.pngs.length);
  assert.match(zoom.text, /放大看/);
  assert.equal((await lookZoom({ url: bvid, from: 0, to: 4 }, options)).cached, true);
});
