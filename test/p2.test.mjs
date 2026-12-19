// 文字分镜、探测与结果缓存均在独立目录中验证，不读取真实凭据。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ChildProcess, spawnSync } from 'node:child_process';
import { cacheKey } from 'dsh-video-storyboard/cache';
import { createProbeCache } from '../src/video-info.js';
import { resolveBoardMode, textLimits } from '../src/board-mode.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eyes-p2-'));
process.env.DSH_HOME = tmp;
process.env.DSH_HWACCEL = 'off';
test.after(() => fs.rmSync(tmp, { force: true, recursive: true }));
const { DEFAULTS, DATA_DIR, saveConfig, loadConfig } = await import('../src/config.js');
const { prepareCache } = await import('../src/cache-dirs.js');
const { look, lookFile } = await import('../src/look.js');
const { writeResult, readResult, resetResultIndex, pruneResults } = await import('../src/result-cache.js');
const { BiliClient } = await import('../src/bili-api.js');
const cfg = { ...DEFAULTS, cacheDir: tmp, mediaDir: tmp, useLogin: false, comments: 0, danmaku: false };
const results = path.join(DATA_DIR, 'cache');

test('分镜配置保留标准默认，非法模式及越界张数不能保存', () => {
  const file = path.join(tmp, 'config.json');
  assert.equal(cfg.boardMode, 'standard');
  for (const patch of [{ boardMode: 'other' }, { textMaxSheets: 0 }, { textMaxSheets: 9 }, { textMaxSheets: 1.5 }])
    assert.throws(() => saveConfig(patch, file));
  saveConfig({ boardMode: 'auto', textMaxSheets: 1 }, file);
  assert.equal(loadConfig(file).boardMode, 'auto');
  assert.equal(loadConfig(file).textMaxSheets, 1);
});

test('按标题或分 P 自动选择，支持手动覆盖并遵守主人设置', () => {
  const auto = { boardMode: 'auto' };
  assert.equal(resolveBoardMode(cfg, { title: '录屏' }), 'standard');
  assert.equal(resolveBoardMode(auto, { title: '旅行日记' }), 'standard');
  assert.equal(resolveBoardMode(auto, { title: '第一节', part: 'PPT 演示' }), 'text');
  assert.equal(resolveBoardMode(auto, { title: '代码讲解' }), 'text');
  assert.equal(resolveBoardMode(auto, { title: '网课', mode: 'standard' }), 'standard');
  assert.equal(resolveBoardMode(cfg, { mode: 'text', source: 'tool' }), 'standard');
  assert.equal(resolveBoardMode(cfg, { mode: 'text', source: 'ui' }), 'text');
  assert.equal(resolveBoardMode({ boardMode: 'text' }), 'text');
});

test('高清模式同时遵守总张数和独立张数上限，控制画布与格数', () => {
  const short = textLimits(20, 1, cfg);
  assert.equal(short.maxFrames, 4);
  assert.equal(short.maxSheets, 1);
  const long = textLimits(7200, 4, cfg);
  assert.equal(long.maxSheets, 2);
  assert.equal(long.maxFrames, 18);
  assert.equal(long.maxCanvasSide, 1280);
  assert.ok(long.budget <= 1048576);
  assert.equal(textLimits(7200, 8, { textMaxSheets: 1 }).maxSheets, 1);
});

test('探测并发合并，文件变化、探测器路径和容量淘汰能让旧结果失效', async () => {
  let calls = 0;
  const probe = createProbeCache(async () => ++calls, 2);
  const v = { dev: 1, ino: 2, size: 6, mtimeMs: 1, ctimeMs: 1 };
  assert.deepEqual(await Promise.all([probe('a', v, 'p'), probe('a', v, 'p')]), [1, 1]);
  assert.equal(await probe('a', { ...v, atimeMs: 12 }, 'p'), 1);
  assert.equal(await probe('a', { ...v, size: 7 }, 'p'), 2);
  assert.equal(await probe('a', v, 'new'), 3);
  assert.equal(await probe('a', v, 'p'), 4);
  assert.equal(await probe('a', { ...v, ctimeMs: 2 }, 'p'), 5);
  assert.equal(await probe('a', { ...v, ino: 3 }, 'p'), 6);
});

test('探测失败后重试，不保留失败的 Promise', async () => {
  let n = 0;
  const probe = createProbeCache(async () => { if (++n === 1) throw Error('bad file'); return 42; });
  await assert.rejects(probe('file', {}), /bad file/);
  assert.equal(await probe('file', {}), 42);
});

test('热缓存复用 PNG 与 JSON，不复用调用方修改过的 Buffer 和元数据', (t) => {
  const key = '0000000000000001';
  writeResult(key, 'a', [Buffer.from('image')], cfg, { boardMode: 'text', media: { actual: 480 } });
  const a = readResult(key, cfg);
  a.pngs[0][0] = 65;
  a.meta.media.actual = 999;
  const reader = t.mock.method(fs, 'readFileSync');
  const touch = t.mock.method(fs, 'utimesSync');
  const b = readResult(key, cfg);
  assert.equal(b.pngs[0].toString(), 'image');
  assert.equal(b.meta.media.actual, 480);
  assert.equal(b.meta.boardMode, 'text');
  assert.equal(reader.mock.callCount(), 0);
  assert.equal(touch.mock.callCount(), 0);
  resetResultIndex();
  assert.equal(readResult(key, cfg).text, 'a');
  assert.equal(reader.mock.callCount(), 2);
});

test('外部替换或移除缓存文件，不能返回内存中的旧图', () => {
  const key = '0000000000000002';
  const png = path.join(results, key + '-1.png');
  writeResult(key, 'x', [Buffer.from('aaa')], cfg);
  assert.equal(readResult(key, cfg).text, 'x');
  fs.writeFileSync(png, 'bbb');
  fs.utimesSync(png, 1, 1);
  assert.equal(readResult(key, cfg).pngs[0].toString(), 'bbb');
  fs.unlinkSync(png);
  assert.equal(readResult(key, cfg), null);
});

test('禁用、过期、磁盘淘汰均优先于内存缓存', () => {
  const key = '0000000000000003';
  writeResult(key, 'x', [Buffer.from('a')], cfg);
  assert.ok(readResult(key, cfg));
  assert.equal(readResult(key, { ...cfg, cacheHours: 0 }), null);
  assert.ok(readResult(key, cfg));
  pruneResults(cfg, Date.now() + 25 * 3600000);
  assert.equal(readResult(key, cfg), null);
  writeResult(key, 'y', [Buffer.from('b')], cfg);
  assert.equal(readResult(key, cfg).text, 'y');
  pruneResults({ ...cfg, resultCacheMb: 0 });
  assert.equal(readResult(key, cfg), null);
});

test('热缓存条数有界，超出后按最近访问顺序保留', (t) => {
  resetResultIndex();
  const key = (n) => n.toString(16).padStart(16, '0');
  for (let i = 16; i < 33; i++) {
    if (i === 32) readResult(key(16), cfg);
    writeResult(key(i), String(i), [Buffer.from([i])], cfg);
    readResult(key(i), cfg);
  }
  const reader = t.mock.method(fs, 'readFileSync');
  assert.equal(readResult(key(16), cfg).text, '16');
  assert.equal(reader.mock.callCount(), 0);
  assert.equal(readResult(key(17), cfg).text, '17');
  assert.equal(reader.mock.callCount(), 2);
});

const haveBins = ['ffmpeg', 'ffprobe'].every((bin) => spawnSync(bin, ['-version'], { windowsHide: true }).status === 0);
function fixture(out) {
  const r = spawnSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i',
    'testsrc2=size=1280x720:rate=6:duration=8', '-an', '-c:v', 'mpeg4', out], { windowsHide: true });
  assert.equal(r.status, 0, String(r.stderr));
}
function countProbes(t) {
  const original = ChildProcess.prototype.spawn;
  let calls = 0;
  t.mock.method(ChildProcess.prototype, 'spawn', function (opts) {
    if (/ffprobe/i.test(opts.file) && opts.args.includes('-show_streams')) calls++;
    return original.call(this, opts);
  });
  return () => calls;
}
test('本机视频切换模式不串图，高清更大，连续命中不再调用 ffprobe', { skip: !haveBins && '需安装 FFmpeg' }, async (t) => {
  const file = path.join(tmp, 'lesson.mp4');
  fixture(file);
  const probes = countProbes(t);
  const watch = (boardMode) => lookFile({ file, title: '课件', boardMode }, { cfg });
  const standard = await watch('standard');
  assert.equal(standard.meta.boardMode, 'standard');
  const hd = await watch('text');
  assert.ok(!hd.cached && hd.meta.pixels > standard.meta.pixels);
  assert.equal(hd.meta.sheets, 1);
  assert.ok(hd.meta.frames <= 4);
  assert.match(hd.text, /文字高清/);
  const before = probes();
  assert.ok(before > 0);
  assert.equal((await watch('auto')).cached, true);
  assert.equal((await watch('text')).cached, true);
  assert.equal(probes(), before);
  fs.utimesSync(file, 1000, 1000);
  assert.equal((await watch('text')).cached, false);
  assert.ok(probes() > before);
});

test('直链媒体命中只探测一次，保留实际画质和分镜扫描键，只看简介不提取画面', { skip: !haveBins && '需安装 FFmpeg' }, async (t) => {
  const bvid = 'BV1xx411c7mD';
  const file = path.join(prepareCache(tmp, 'media'), bvid + '-p1-480p.mp4');
  fixture(file);
  fs.utimesSync(file, 2, 3);
  const key = await cacheKey({ input: file });
  const proto = BiliClient.prototype;
  t.mock.method(proto, 'ensureBuvid', async () => {});
  t.mock.method(proto, 'view', async () => ({ bvid, pubdate: 123, title: '网课', cid: 2, duration: 8, aid: 1 }));
  t.mock.method(proto, 'tags', async () => []);
  t.mock.method(proto, 'playurl', async () => assert.fail('不应重新获取播放链接'));
  const probes = countProbes(t);
  const options = { cfg: { ...cfg, boardMode: 'auto' }, source: 'tool' };
  const brief = await look({ url: bvid, brief: true }, options);
  assert.equal(brief.pngs.length, 0);
  assert.equal(probes(), 0);
  const r = await look({ url: bvid }, options);
  assert.equal(r.meta.boardMode, 'text');
  assert.equal(r.meta.media.actual, 720);
  assert.equal(r.meta.media.cached, true);
  assert.equal(probes(), 1);
  assert.equal(await cacheKey({ input: file }), key);
  const second = await look({ url: bvid }, options);
  assert.equal(second.cached, true);
  assert.equal(second.meta.pixels, r.meta.pixels);
  assert.equal(probes(), 1);
});
