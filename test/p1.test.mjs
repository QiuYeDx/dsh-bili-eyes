import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-eyes-p1-'));
process.env.DSH_HOME = tmp;
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const { DEFAULTS, saveConfig, loadConfig, applyEnv } = await import('../src/config.js');
const { toolsFor, readToolsFor, ALL_TOOLS, PRIVATE_TOOLS, WRITE_TOOLS } = await import('../src/tool-list.js');
const { apply, toolSpecs } = await import('../src/index.js');
const { boardLimits, compactCells, storyboardFetchOptions } = await import('../src/look.js');
const { sheetNote } = await import('../src/view-status.js');
const { runStoryboard } = await import('dsh-video-storyboard/pipeline');

const alias = 'bili_eyes_comments';
const compat = { ...DEFAULTS, commentsTool: alias };

test('评论工具别名默认不变，只替换读取工具，不能借配置注册写操作或任意名字', () => {
  assert.equal(toolSpecs(DEFAULTS, []).comments.name, 'bili_comments');
  assert.equal(toolsFor(DEFAULTS), ALL_TOOLS);
  assert.ok(readToolsFor(compat).includes(alias));
  assert.ok(!readToolsFor(compat).some((name) => [...PRIVATE_TOOLS, ...WRITE_TOOLS].includes(name)));
  assert.deepEqual(toolsFor(compat).slice(-PRIVATE_TOOLS.length - WRITE_TOOLS.length), [...PRIVATE_TOOLS, ...WRITE_TOOLS]);
  assert.equal(new Set(toolsFor(compat)).size, ALL_TOOLS.length);
  const normal = toolSpecs(DEFAULTS, []);
  const alt = toolSpecs(compat, []);
  assert.equal(alt.comments.name, alias);
  assert.equal(alt.comment.name, 'bili_comment');
  assert.match(alt.comment.parameters.rpid.description, /bili_eyes_comments/);
  assert.deepEqual(alt.comments.parameters, normal.comments.parameters);
  assert.doesNotMatch(JSON.stringify(alt), /\bbili_comments\b/);
  for (const commentsTool of ['bili_inbox', 'bili_post', 'bad', "a', 'b", '']) {
    assert.throws(() => saveConfig({ commentsTool }), /工具名/);
    assert.equal(toolsFor({ commentsTool }), ALL_TOOLS);
  }
});

test('别名模式，两种加载顺序都能完整注册和卸载，重启前保留原名', async (t) => {
  if (!process.env.DSH_TOOLS_PATH) {
    const stub = path.join(tmp, 'tools.mjs');
    fs.writeFileSync(stub, 'export const defineTool = (s) => s;');
    process.env.DSH_TOOLS_PATH = stub;
    t.after(() => { delete process.env.DSH_TOOLS_PATH; });
  }
  for (const otherFirst of [true, false]) {
    saveConfig({ commentsTool: alias });
    assert.equal(loadConfig().commentsTool, alias);
    const tools = new Map();
    const other = { name: 'bili_comments', parameters: { bvid: {} } };
    function register(spec) {
      if (tools.has(spec.name)) throw Error('already registered');
      tools.set(spec.name, spec);
      return () => tools.delete(spec.name);
    }
    if (otherFirst) register(other);
    const dispose = await apply({ tools: { register }, inject() {} });
    try {
      if (!otherFirst) register(other);
      assert.deepEqual([...tools.keys()].sort(), [...toolsFor(compat), other.name].sort());
      assert.equal(tools.get(other.name), other);
      saveConfig({ commentsTool: 'bili_comments' });
      assert.ok(tools.has(alias));
    } finally { dispose(); }
    assert.deepEqual([...tools.keys()], [other.name]);
  }
});

test('分镜 0.9 的格数和张数均有上限，放大看单独使用等大格', () => {
  for (const [span, limit] of [[40, 6], [200, 9], [600, 12], [920, 16]]) {
    const opts = boardLimits(span, 1);
    assert.equal(opts.maxSheets, 1);
    assert.equal(opts.maxFrames, limit);
  }
  assert.equal(boardLimits(7200, 4).maxFrames, 64);
  assert.deepEqual(boardLimits(25, 1, 3), { maxFrames: 3, minFrames: 3, maxSheets: 1, uniformTier: 'auto' });
});

test('yt-dlp 不重复请求站内字幕，匿名模式不继承宿主其他账号的 cookies', async () => {
  const { resolveAuth } = await import('dsh-video-storyboard/ytdlp');
  const cookies = path.join(tmp, 'other.txt');
  fs.writeFileSync(cookies, 'fixture');
  fs.writeFileSync(path.join(tmp, 'video.json'), JSON.stringify({ cookies }));
  const env = { DSH_HOME: tmp, DSH_VIDEO_COOKIES: cookies, DSH_VIDEO_MEDIA_DIR: 'preserved' };
  const anon = storyboardFetchOptions(480, undefined, env);
  assert.equal((await resolveAuth(anon)).kind, 'anonymous');
  assert.equal(anon.siteSubtitles, false);
  assert.equal(anon.env.DSH_VIDEO_MEDIA_DIR, 'preserved');
  assert.equal(env.DSH_VIDEO_COOKIES, cookies);
  const login = storyboardFetchOptions(720, cookies, env);
  assert.equal((await resolveAuth(login)).cookiesPath, cookies);
  assert.equal(login.siteSubtitles, false);
});

test('混排尺寸按实际单格显示，标记未编号补帧和不匹配字幕', () => {
  const result = { sheets: [{ cellW: 100, cellH: 50, cells: [
    { i: 1, t_start: 0, t_end: 1, cell: { w: 399, h: 220 } },
    { i: 2, t_start: 1, t_end: 2, via: 'mark', cell: { w: 201, h: 110 } },
  ] }], transcript: { source: 'subtitle-mismatch' } };
  assert.match(sheetNote(result), /399×220.*201×110/);
  assert.match(compactCells(result, 50), /不匹配[\s\S]*格2.*未编号/);
  assert.match(compactCells({ transcript: { source: 'off' } }, 40), /未启用/);
});

const ffmpeg = ['ffmpeg', 'ffprobe'].every((bin) => spawnSync(bin, ['-version'], { windowsHide: true }).status === 0);
test('新版分镜实测快切视频、窗口绝对时间、字幕对齐、高清放大上限与独立缓存', { skip: !ffmpeg && '需安装 FFmpeg' }, async () => {
  const input = path.join(tmp, 'cuts.mp4');
  const transcriptFile = path.join(tmp, 'lines.json');
  fs.writeFileSync(transcriptFile, JSON.stringify([{ start: 0, end: 1, text: '片头' }, { start: 7, end: 8, text: '窗口字幕' }]));
  const made = spawnSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i',
    'testsrc2=size=320x180:rate=12:duration=15', '-vf', "negate=enable='lt(mod(t,0.5),0.25)'", '-an', '-c:v', 'mpeg4', input], { windowsHide: true });
  assert.equal(made.status, 0, String(made.stderr));
  applyEnv({ ...DEFAULTS, mediaDir: tmp, cacheDir: tmp });
  for (const cells of [undefined, 1, 4, 9]) {
    const opts = boardLimits(9, 1, cells);
    const r = await runStoryboard({ input, from: 4, to: 13, transcriptFile, ...opts, pick: 'sharp' });
    assert.equal(r.sheets.length, 1);
    assert.equal(r.sheets[0].png.subarray(1, 4).toString(), 'PNG');
    const frames = r.sheets[0].cells;
    assert.ok(frames.length > 0 && frames.length <= opts.maxFrames, String(frames.length));
    assert.equal(frames[0].t_start, 4);
    assert.equal(frames.at(-1).t_end, 13);
    assert.equal(r.transcript.source, 'file');
    const text = compactCells(r, 100);
    assert.match(text, /窗口字幕/);
    assert.doesNotMatch(text, /片头/);
  }
  assert.ok(fs.readdirSync(path.join(tmp, '.dsh-bili-eyes-storyboard')).some((file) => /^[a-f0-9]{20}\.json$/.test(file)));
});
