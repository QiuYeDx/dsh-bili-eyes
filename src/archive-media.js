import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { UA } from './bili-api.js';
import { mediaBins, mediaDirOf, muxMp4, urlsOf } from './media.js';
import { DATA_DIR, validateConfig } from './config.js';
import { InputError } from './url.js';

const MiB = 1024 ** 2;
const exec = promisify(execFile);
const side = (v) => Math.min(v.width, v.height);
const tag = (v) => /^avc/i.test(v.codecs) ? 2 : /^hev|^hvc/i.test(v.codecs) ? 1 : 0;
const hasUrl = (v) => urlsOf(v).length > 0;

export function archiveTracks(dash, ceiling, exact) {
  const video = dash.video.filter(hasUrl).filter((v) => side(v) > 0 && side(v) <= ceiling && (!exact || side(v) === exact))
    .sort((a, b) => side(b) - side(a) || tag(b) - tag(a) || b.bandwidth - a.bandwidth)[0];
  if (!video) throw new InputError('没有符合要求的画质，可用短边分辨率为 ' + [...new Set(dash.video.filter(hasUrl).map(side))].join('、') + '。请检查登录或调整画质。');
  const audio = (dash.audio ?? []).filter(hasUrl).sort((a, b) =>
    Number(/^mp4a/i.test(b.codecs)) - Number(/^mp4a/i.test(a.codecs)) || b.bandwidth - a.bandwidth)[0];
  if (dash.audio?.length && !audio) throw new InputError('无法获取音轨，请重试');
  return { video, audio };
}

function clean(s) {
  return String(s ?? '').replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '_').replace(/\s+/g, ' ').trim().replace(/[ .]+$/, '');
}

export function archiveName(job) {
  let title = clean(job.title) || '视频';
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(title)) title = '_' + title;
  const part = job.pages > 1 ? ' P' + String(job.page).padStart(2, '0') + ' ' + Array.from(clean(job.part)).slice(0, 15).join('') : '';
  return (Array.from(title).slice(0, 42).join('') + ' [' + job.bvid + ']' + part).trim() + '.mp4';
}

// 目录可能还未建立。检查已有的祖先，不能通过联接点进入缓存目录。
function physicalPath(dir) {
  let p = path.resolve(dir);
  while (!fs.existsSync(p) && p !== path.dirname(p)) p = path.dirname(p);
  return path.resolve(fs.realpathSync(p), path.relative(p, dir));
}

export function checkArchive(cfg) {
  if (!cfg.archiveOn || !cfg.archiveDir) throw new InputError('请先在 B站伙伴 → 设置 → 保存视频 中开启功能并指定目录');
  const errors = validateConfig(cfg, Object.keys(cfg).filter((k) => k.startsWith('archive')));
  if (errors.length) throw new InputError(errors[0]);
  const root = path.resolve(cfg.archiveDir);
  if (root === path.parse(root).root || /^[/\\]{2}/.test(cfg.archiveDir)) throw new InputError('请指定本机专用子目录');
  const real = physicalPath(root);
  if (real === path.parse(real).root || /^[/\\]{2}/.test(real)) throw new InputError('请指定本机专用子目录');
  for (const dir of [cfg.mediaDir || mediaDirOf(cfg), cfg.cacheDir, DATA_DIR].filter(Boolean)) {
    const rel = path.relative(physicalPath(dir), real);
    if (!rel || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep))) throw new InputError('保存目录不能位于缓存或插件数据目录内');
  }
  return real;
}

function free(dir, reserve, need) {
  const { bavail, bsize } = fs.statfsSync(dir);
  if (bavail * bsize < reserve + need) throw new InputError('磁盘可用空间不足，请清理空间后重试');
}

async function fetchTrack(track, file, signal, count, fetchImpl) {
  for (const raw of urlsOf(track)) {
    signal.throwIfAborted();
    try {
      const u = new URL(raw);
      if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port ||
          !/(^|\.)(bilivideo\.(com|cn)|bilibili\.com|akamaized\.net)$/i.test(u.hostname)) continue;
      u.protocol = 'https:';
      const r = await fetchImpl(u, { signal, redirect: 'error', headers: { 'user-agent': UA, referer: 'https://www.bilibili.com/' } });
      if (!r.ok || !r.body) { await r.body?.cancel(); continue; }
      let n = 0;
      count(0);
      // pipeline 在失败时可能早于文件句柄关闭就返回，尤其在 Windows 上。
      const output = fs.createWriteStream(file, { flags: 'wx' });
      const closed = new Promise((done) => output.once('close', done));
      try {
        await pipeline(r.body, async function* (source) {
          for await (const chunk of source) {
            n += chunk.length;
            count(n);
            yield chunk;
          }
        }, output, { signal });
      } finally {
        output.destroy();
        await closed;
      }
      const length = Number(r.headers.get('content-length'));
      if (n && (!length || n === length)) return n;
    } catch (e) {
      signal.throwIfAborted();
      if (e instanceof InputError) throw e;
      if (['ENOSPC', 'EACCES', 'EPERM'].includes(e.code)) throw new InputError('写入失败，请检查磁盘空间和目录权限');
      if (e.code === 'EEXIST') throw new InputError('临时文件冲突，请重试');
    }
    fs.rmSync(file, { force: true });
  }
  throw new InputError('媒体下载失败，请检查网络、账号权限后重试');
}

async function verify(file, cfg, signal, video, audio, duration) {
  const { stdout } = await exec(mediaBins(cfg).ffprobePath, ['-v', 'error', '-protocol_whitelist', 'file',
    '-show_entries', 'stream=codec_type,width,height,duration:format=duration', '-of', 'json', file], { signal, timeout: 30000, windowsHide: true });
  const { streams, format } = JSON.parse(stdout);
  const v = streams.find((s) => s.codec_type === 'video');
  const a = streams.find((s) => s.codec_type === 'audio');
  const expected = duration || Number(format.duration);
  const matches = (s) => Number(s?.duration) > 0 && Math.abs(s.duration - expected) <= Math.min(3, Math.max(0.5, expected * 0.1));
  if (!matches(format) || !matches(v) || side(v) !== side(video) || (audio && !matches(a)))
    throw new InputError('成品校验失败，画面、音轨或时长不符');
  return side(v);
}

function publish(tmp, folder, name) {
  for (let i = 0; i < 100; i++) {
    const dest = path.join(folder, i ? name.slice(0, -4) + ' (' + i + ').mp4' : name);
    try {
      // 同卷硬链接使成品一次可见，遇到已有文件绝不覆盖。
      fs.linkSync(tmp, dest);
      return dest;
    } catch (e) {
      if (e.code !== 'EEXIST') throw new InputError('无法保存成品，请检查目录写入权限与文件系统硬链接支持');
    }
  }
  throw new InputError('同名文件过多，请整理保存目录');
}

export function cleanWork(folder) {
  // 只清理本任务的三个固定文件，绝不递归删除。
  if (!fs.lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) return;
  for (const leaf of ['out.v', 'out.a', 'out']) {
    const file = path.join(folder, leaf);
    if (fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) fs.unlinkSync(file);
  }
  fs.rmdirSync(folder);
}

export async function saveMedia(job, cfg, { client, signal, update, fetchImpl = fetch }) {
  const root = checkArchive(cfg);
  if (job.root && job.root !== root) throw new InputError('实际保存位置已改变，请重新提交');
  signal.throwIfAborted();
  await client.ensureBuvid?.();
  signal.throwIfAborted();
  const dash = await client.playurl(job.bvid, job.cid);
  signal.throwIfAborted();
  const { video, audio } = archiveTracks(dash, Number(cfg.archiveQuality), job.exact);
  const duration = Number(dash.duration || job.duration);
  const estimate = Math.ceil(duration * (Number(video.bandwidth || 0) + Number(audio?.bandwidth || 0)) / 8) || 0;
  const limit = cfg.archiveMaxMb * MiB;
  if (estimate > limit) throw new InputError('预计超过单条上限，请调整画质或大小上限');
  fs.mkdirSync(root, { recursive: true });
  const reserve = cfg.archiveReserveGb * 1024 * MiB;
  free(root, reserve, estimate * 2 + 16 * MiB);
  const day = new Date().toLocaleDateString('sv-SE');
  const folder = path.join(root, day);
  fs.mkdirSync(folder, { recursive: true });
  const checkFolder = () => {
    if (!fs.lstatSync(folder).isDirectory() || path.dirname(fs.realpathSync(folder)) !== root) throw new InputError('日期目录异常');
  };
  checkFolder();
  const work = path.join(root, '.bili-save-' + job.id);
  fs.mkdirSync(work);
  const tmp = path.join(work, 'out');
  try {
    update({ state: 'downloading', height: side(video), estimate });
    let written = 0, lastCheck = 0;
    for (const [track, ext] of [[video, '.v'], [audio, '.a']]) {
      if (!track) continue;
      written += await fetchTrack(track, tmp + ext, signal, (n) => {
        const bytes = written + n;
        if (bytes > limit) throw new InputError('实际大小超过单条上限');
        if (bytes - lastCheck >= 4 * MiB) { free(root, reserve, bytes + 16 * MiB); lastCheck = bytes; }
        update({ bytes });
      }, fetchImpl);
    }
    free(root, reserve, written + 16 * MiB);
    signal.throwIfAborted();
    update({ state: 'merging' });
    try {
      await muxMp4(cfg, tmp, !!audio, signal);
      await verify(tmp, cfg, signal, video, audio, duration);
    } catch (e) {
      if (e instanceof InputError) throw e;
      throw new InputError('合并或校验失败，请检查 FFmpeg 和 ffprobe');
    }
    const bytes = fs.statSync(tmp).size;
    if (!bytes || bytes > limit) throw new InputError('成品为空或超过单条上限');
    signal.throwIfAborted();
    checkFolder();
    return { file: publish(tmp, folder, archiveName(job)), bytes, height: side(video) };
  } finally {
    try { cleanWork(work); } catch { /* 已发布的成品不受临时文件清理失败影响 */ }
  }
}
