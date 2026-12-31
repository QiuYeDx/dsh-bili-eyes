// #10：使用可控的、不响应 abort 的渲染器复现排队级联超时，不访问 B站或 ASR。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-queue-'));
process.env.DSH_HOME = home;
test.after(() => fs.rmSync(home, { recursive: true, force: true }));
const { DEFAULTS } = await import('../src/config.js');
const { runVideo, VideoTimeout, videoQueue, videoUsage, cancelVideo } = await import('../src/video-jobs.js');
const { resultKey, readResult, writeResult } = await import('../src/result-cache.js');
const cfg = { ...DEFAULTS, cacheDir: home, maxPerHour: 1000 };
const keyOf = (id) => resultKey(['queue-test', id], cfg);
const job = (id, timeout = 5, extra = {}) => ({ key: keyOf(id), cfg, meta: { title: id }, timeout, ...extra });
const artifact = () => ({ text: 'ok', pngs: [Buffer.from('image')], meta: {} });
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
const later = () => new Promise((r) => setImmediate(r));

async function within(promise, ms = 1000) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('调用仍在队列中等待')), ms);
    })]);
  } finally { clearTimeout(timer); }
}

test('排队超时在前序渲染退出之前返回，过期任务不执行且可重新入队', async () => {
  const entered = deferred(), release = deferred();
  let expiredCalls = 0;
  const active = runVideo(job('active'), async () => {
    entered.resolve(); await release.promise; return artifact();
  });
  await entered.promise;
  const old = runVideo(job('short', 0.05), async () => { expiredCalls++; return artifact(); });
  // 立即绑定拒绝处理，失败时也释放前序渲染器，避免测试挂死。
  try {
    await within(assert.rejects(old, (e) => e instanceof VideoTimeout && /排队/.test(e.message)));
    assert.equal(videoQueue().length, 1);
    assert.equal(readResult(keyOf('short'), cfg), null);
    const fresh = runVideo(job('short'), async () => artifact());
    release.resolve();
    await active;
    assert.equal((await fresh).text, 'ok');
    assert.equal(expiredCalls, 0);
    assert.equal(videoQueue().length, 0);
  } finally { release.resolve(); await Promise.allSettled([active, old]); }
});

test('前序超时仍在收尾时新请求快速返回，但缓存命中仍可用，退出后恢复', async () => {
  const entered = deferred(), release = deferred();
  let activeSignal, nextCalls = 0;
  const before = videoUsage(cfg);
  const a = runVideo(job('long', 0.05), async ({ signal }) => {
    activeSignal = signal; entered.resolve(); await release.promise; return artifact();
  });
  const rejected = assert.rejects(a, (e) => e instanceof VideoTimeout && /超过/.test(e.message));
  await entered.promise;
  try {
    await within(rejected);
    assert.equal(activeSignal.aborted, true);
    assert.equal(videoQueue()[0].status, 'stopping');
    assert.equal(videoUsage(cfg).timeouts, before.timeouts + 1);
    const render = async () => { nextCalls++; return artifact(); };
    const next = runVideo(job('next'), render);
    const same = runVideo(job('long'), render);
    await within(Promise.all([
      assert.rejects(next, (e) => e instanceof VideoTimeout && /收尾/.test(e.message)),
      assert.rejects(same, (e) => e instanceof VideoTimeout && /收尾/.test(e.message)),
    ]));
    writeResult(keyOf('cache'), 'cache', artifact().pngs, cfg, {});
    assert.equal((await runVideo(job('cache'), render)).text, 'cache');
    assert.equal(nextCalls, 0);
    release.resolve();
    await later();
    assert.equal(readResult(keyOf('long'), cfg), null);
    assert.equal((await runVideo(job('next'), render)).text, 'ok');
    assert.equal(nextCalls, 1);
  } finally { release.resolve(); await Promise.allSettled([a]); await later(); }
});

test('取消排队任务释放名额并清掉计时器，不影响正在运行的任务或同 key 的新任务', async () => {
  const entered = deferred(), release = deferred();
  const a = runVideo(job('cancel-holder'), async () => { entered.resolve(); await release.promise; return artifact(); });
  await entered.promise;
  const before = videoUsage(cfg).timeouts;
  const b = runVideo(job('cancelled', 0.05), async () => assert.fail('已取消任务不得运行'));
  const rejection = assert.rejects(b, /取消/);
  try {
    assert.equal(cancelVideo(videoQueue().find((j) => j.title === 'cancelled').id), true);
    await rejection;
    const c = runVideo(job('cancelled'), async () => artifact());
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(videoUsage(cfg).timeouts, before);
    assert.equal(videoQueue().find((j) => j.title === 'cancelled').status, 'waiting');
    release.resolve();
    await a;
    assert.equal((await c).text, 'ok');
  } finally { release.resolve(); await Promise.allSettled([a, b]); }
});

test('bili_look 入口在收尾期间只返回基本信息，bili_look_zoom 明确报忙，不触发分镜', async (t) => {
  const { look, lookZoom } = await import('../src/look.js');
  const { BiliClient } = await import('../src/bili-api.js');
  const entered = deferred(), release = deferred();
  const a = runVideo(job('entry-holder', 0.05), async () => {
    entered.resolve(); await release.promise; return artifact();
  });
  const rejection = assert.rejects(a, VideoTimeout);
  await entered.promise;
  const bvid = 'BV1xx411c7mD';
  const calls = [];
  t.mock.method(BiliClient.prototype, 'request', async (url) => {
    calls.push(url);
    if (url.includes('/view?')) return { bvid, pubdate: 123, title: '短片', desc: '视频简介', cid: 2, duration: 6, aid: 1 };
    if (url.includes('/spi')) return {};
    throw new Error('不应请求分镜素材：' + url);
  });
  const options = { cfg: { ...cfg, useLogin: false, danmaku: false, comments: 0 } };
  try {
    await within(rejection);
    const r = await within(look({ url: bvid }, options));
    assert.equal(r.pngs.length, 0);
    assert.equal(r.meta.sheets, 0);
    assert.equal(r.cached, false);
    assert.match(r.text, /短片/);
    assert.match(r.text, /收尾.*只有基本信息，没看到画面/);
    assert.match(r.text, /from\/to/);
    await within(assert.rejects(lookZoom({ url: bvid, from: 0, to: 2 }, options),
      (e) => e instanceof VideoTimeout && /收尾/.test(e.message)));
    assert.ok(calls.every((url) => url.includes('/view?') || url.includes('/spi')), calls.join('\n'));
    assert.equal(videoQueue().length, 1);
  } finally { release.resolve(); await Promise.allSettled([a]); await later(); }
});
