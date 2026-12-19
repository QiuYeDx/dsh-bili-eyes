import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-eyes-test-'));
process.env.DSH_HOME = tmp;
const { DEFAULTS, FIELDS, validateConfig, saveConfig, loadConfig, applyEnv } = await import('../src/config.js');
const { record, readHistory, clearHistory } = await import('../src/history.js');
const { sameOrigin, clearDir, dirStats, toolVersion } = await import('../src/api.js');

test('设置字段覆盖全部配置项，默认值合法', () => {
  assert.deepEqual(FIELDS.map((f) => f.key).sort(), Object.keys(DEFAULTS).sort());
  assert.deepEqual(validateConfig({ ...DEFAULTS }), []);
});

test('保存配置：校验、只写非默认值、路径统一成正斜杠', () => {
  const file = path.join(tmp, 'cfg.json');
  assert.throws(() => saveConfig({ maxPerHour: 0 }, file), /每小时最多新看几个视频/);
  assert.throws(() => saveConfig({ cacheDir: 'relative/dir' }, file), /绝对路径/);
  assert.throws(() => saveConfig({ ffmpegPath: 'C:/Windows/notepad.exe' }, file), /ffmpeg/);
  assert.equal(fs.existsSync(file), false);
  const next = saveConfig({ maxPerHour: 40, danmaku: false, cacheDir: 'E:\\cache\\bili', bogus: 1 }, file);
  assert.equal(next.cacheDir, 'E:/cache/bili');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { maxPerHour: 40, danmaku: false, cacheDir: 'E:/cache/bili' });
  saveConfig({ maxPerHour: DEFAULTS.maxPerHour }, file);
  assert.equal(loadConfig(file).maxPerHour, DEFAULTS.maxPerHour);
  assert.equal('maxPerHour' in JSON.parse(fs.readFileSync(file, 'utf8')), false);
});

test('保存只校验改了的项：文件里已有的超范围旧值不挡别的设置，设置页会单独列出来', async () => {
  const { invalidFields } = await import('../src/config.js');
  const file = path.join(tmp, 'cfg-legacy.json');
  fs.writeFileSync(file, JSON.stringify({ maxFindPerHour: 0 }));   // 手改过、超出范围
  const bad = FIELDS.find((f) => f.key === 'maxFindPerHour');
  assert.ok(bad.min > 0, '用一个下限大于 0 的项来测');
  assert.equal(invalidFields(loadConfig(file)).map((x) => x.key).join(), 'maxFindPerHour');
  const next = saveConfig({ maxPerHour: 40 }, file);
  assert.equal(next.maxPerHour, 40);
  assert.equal(next.maxFindPerHour, 0, '没动的旧值原样留着');
  saveConfig({ maxFindPerHour: 0, danmaku: false }, file);   // 设置页按组保存，没变的项也会一起发过来
  assert.equal(loadConfig(file).danmaku, false);
  assert.throws(() => saveConfig({ maxFindPerHour: -1 }, file), new RegExp(bad.label), '真改成不合法的值照样拦');
  assert.deepEqual(invalidFields({ ...DEFAULTS }), []);
});

test('每小时最多转达几次可以是 0（一律不转达）', () => {
  const file = path.join(tmp, 'cfg-relay.json');
  assert.equal(saveConfig({ inboxNotifyPerHour: 0, inboxReplyMode: 'log' }, file).inboxNotifyPerHour, 0);
  assert.equal(loadConfig(file).inboxReplyMode, 'log');
  assert.throws(() => saveConfig({ inboxNotifyPerHour: -1 }, file), /每小时最多转达几次/);
});

test('清空路径后撤掉自己设过的环境变量，不动外部的', () => {
  const env = { DSH_FFMPEG_PATH: 'C:/outside/ffmpeg.exe' };
  applyEnv({ ...DEFAULTS, cacheDir: tmp }, env);
  assert.equal(env.DSH_VIDEO_CACHE_DIR, path.join(tmp, '.dsh-bili-eyes-storyboard'));
  applyEnv({ ...DEFAULTS }, env);
  assert.equal(env.DSH_VIDEO_CACHE_DIR, undefined);
  assert.equal(env.DSH_FFMPEG_PATH, 'C:/outside/ffmpeg.exe');
});

test('最近看过：新的在前，超过上限截断', () => {
  const file = path.join(tmp, 'h.jsonl');
  for (let i = 0; i < 405; i += 1) record({ kind: 'look', title: `v${i}` }, file);
  const list = readHistory(1000, file);
  assert.ok(list.length <= 400 && list.length >= 300);
  assert.equal(list[0].title, 'v404');
  clearHistory(file);
  assert.deepEqual(readHistory(10, file), []);
});

test('接口：只接受同源，清理拒绝过短路径', async () => {
  assert.equal(sameOrigin({ headers: { host: '127.0.0.1:1', origin: 'http://127.0.0.1:1' } }), true);
  assert.equal(sameOrigin({ headers: { host: '127.0.0.1:1', origin: 'http://evil.example' } }), false);
  assert.equal(sameOrigin({ headers: { 'sec-fetch-site': 'cross-site' } }), false);
  assert.throws(() => clearDir(path.parse(tmp).root), /路径太短/);
  const dir = path.join(tmp, 'cache-x');
  fs.mkdirSync(path.join(dir, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sub', 'a.bin'), Buffer.alloc(10));
  fs.writeFileSync(path.join(dir, '1234567890abcdef-1.png'), Buffer.alloc(5));
  assert.equal(dirStats(dir, 'results').bytes, 5);
  assert.equal(clearDir(dir, 'results').files, 1);
  assert.equal(dirStats(dir, 'results').files, 0);
  assert.equal(fs.statSync(path.join(dir, 'sub', 'a.bin')).size, 10);
  assert.deepEqual(await toolVersion('ffmpeg', 'C:/Windows/notepad.exe'), { ok: false, error: '不是 ffmpeg' });
});

test('设置页脚本能解析（client.js 是直接下发给浏览器的，语法错了整页白屏）', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/client.js', import.meta.url), 'utf8');
  assert.doesNotThrow(() => new Function(src));
});
