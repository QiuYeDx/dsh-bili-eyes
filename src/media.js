// 视频文件从哪来：插件自己从 B站 下（DASH 画面 + 音轨，ffmpeg 合成 mp4），不需要 yt-dlp。
// yt-dlp 仍然可用（设置里的「视频来源」），这里的下载是它的替补，或者反过来。
//
// 清晰度按「短边」挑：竖屏视频的 height 是长边，按 height 比会把 1080×1920 当成 1920P。
// 编码优先 HEVC：同样清晰度体积约为 AVC 的 1/3，而且任何 ffmpeg 都自带解码器（AV1 要看编译选项）。
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { cachePath, prepareCache } from './cache-dirs.js';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { probeCached } from './video-info.js';
import { DEFAULT_FFMPEG, DEFAULT_FFPROBE } from 'dsh-video-storyboard/probe';
import { UA } from './bili-api.js';
import { localBin } from './ffmpeg-fetch.js';
import { errText } from './net.js';

const REFERER = 'https://www.bilibili.com';
const CODEC_RANK = { hev1: 0, hvc1: 0, avc1: 1, av01: 2 };
const shortSide = (t) => Math.min(t.width || t.height || 0, t.height || t.width || 0);

/**
 * 设置里填了 ffmpeg 就用它（ffprobe 取同目录的）；没填用 dsh-video-storyboard 找到的。
 * storyboard 在加载时就找好了：之后才在设置页一键下载的，要在这里补上。
 */
export function mediaBins(cfg) {
  if (!cfg.ffmpegPath) {
    return {
      ffmpegPath: DEFAULT_FFMPEG === 'ffmpeg' ? localBin('ffmpeg') ?? 'ffmpeg' : DEFAULT_FFMPEG,
      ffprobePath: DEFAULT_FFPROBE === 'ffprobe' ? localBin('ffprobe') ?? 'ffprobe' : DEFAULT_FFPROBE,
    };
  }
  const probe = path.join(path.dirname(cfg.ffmpegPath), path.basename(cfg.ffmpegPath).replace(/ffmpeg/i, 'ffprobe'));
  return { ffmpegPath: cfg.ffmpegPath, ffprobePath: fs.existsSync(probe) ? probe : DEFAULT_FFPROBE };
}

/** 从 DASH 画面轨里挑一条：短边不超过 maxShort 的最清楚的；同档按编码排。都超了就取最小的。 */
export function pickVideo(tracks, maxShort) {
  if (!Array.isArray(tracks)) throw new Error('DASH 画面轨列表格式异常');
  const list = tracks.filter((t) => urlsOf(t).length);
  if (tracks.length && !list.length) throw new Error('画面轨缺少可用下载地址', { cause: 'missing-video-url' });
  const fit = list.filter((t) => shortSide(t) <= maxShort);
  const pool = fit.length ? fit : list.filter((t) => shortSide(t) === Math.min(...list.map(shortSide)));
  const best = Math.max(...pool.map(shortSide));
  const rank = (t) => CODEC_RANK[String(t.codecs).split('.')[0]] ?? 9;
  return pool.filter((t) => shortSide(t) === best).sort((a, b) => rank(a) - rank(b) || a.bandwidth - b.bandwidth)[0] ?? null;
}

/** 音轨只用来转写和算音量，挑最小的一条。 */
export function pickAudio(tracks = []) {
  return [...(tracks ?? [])].filter((t) => urlsOf(t).length).sort((a, b) => a.bandwidth - b.bandwidth)[0] ?? null;
}

export function urlsOf(t) {
  const backup = t?.backupUrl ?? t?.backup_url;
  return [t?.baseUrl, t?.base_url, ...(Array.isArray(backup) ? backup : [])]
    .filter((url) => typeof url === 'string' && url.trim());
}

/** 放大看时直接从远程取帧（ffmpeg 按需 seek，不整段下载）。 */
export async function directStream(client, { bvid, cid, maxShort }) {
  const dash = await client.playurl(bvid, cid);
  const v = pickVideo(dash.video, maxShort);
  if (!v) throw new Error('没有可用的画面轨');
  return { uri: urlsOf(v)[0], userAgent: UA, referer: REFERER, height: shortSide(v) };
}

// ffmpeg 能不能跑：缓存 5 分钟（没有 ffmpeg 时看视频直接只给文字，不要慢慢失败）
const ffmpegChecked = new Map();
export function ffmpegReady(cfg) {
  const bin = mediaBins(cfg).ffmpegPath;
  const hit = ffmpegChecked.get(bin);
  if (hit && Date.now() - hit.at < 300_000) return hit.p;
  const p = new Promise((resolve) => {
    execFile(bin, ['-version'], { timeout: 10_000, windowsHide: true }, (err) => resolve(!err));
  });
  ffmpegChecked.set(bin, { at: Date.now(), p });
  return p;
}
/** 设置页下载完 ffmpeg 后清掉缓存。 */
export function resetFfmpegCheck() { ffmpegChecked.clear(); }

export const mediaDirOf = (cfg) => cachePath(cfg.mediaDir, 'media') || path.join(os.tmpdir(), 'dsh-bili-eyes', 'media');

async function download(urls, file, signal) {
  let last; let lastUrl;
  for (const url of urls) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, referer: REFERER }, signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(file), { signal });
      return;
    } catch (e) { last = e; lastUrl = url; if (signal?.aborted) break; }
  }
  throw new Error(`视频下载失败：${errText(last, lastUrl)}`);
}

export function muxMp4(cfg, tmp, audio, signal) {
  const input = (ext) => ['-protocol_whitelist', 'file', '-i', tmp + ext];
  return run(mediaBins(cfg).ffmpegPath, ['-hide_banner', '-v', 'error', '-y', ...input('.v'), ...(audio ? input('.a') : []),
    '-map', '0:v:0', ...(audio ? ['-map', '1:a:0'] : []), '-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', tmp], 120_000, signal);
}

function run(bin, args, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { signal, timeout: timeoutMs, windowsHide: true, maxBuffer: 4 << 20 }, (err, _out, stderr) => {
      if (err) reject(new Error(String(stderr || err.message).trim().split('\n').slice(-2).join(' ').slice(0, 200)));
      else resolve();
    });
  });
}

/** 超过容量上限就从最旧的删起（只动本插件下的文件，同目录里 yt-dlp 的缓存不碰）。 */
function prune(dir, maxBytes, keep) {
  let files;
  try {
    files = fs.readdirSync(dir).filter((f) => /^BV\w+-p\d+-\d+p\.mp4$/.test(f))
      .map((f) => { const p = path.join(dir, f); const st = fs.lstatSync(p); return { p, size: st.size, at: Math.max(st.atimeMs, st.mtimeMs) }; })
      .sort((a, b) => a.at - b.at);
  } catch { return; }
  let total = files.reduce((n, f) => n + f.size, 0);
  for (const f of files) {
    if (total <= maxBytes) break;
    if (f.p === keep) continue;
    try { fs.rmSync(f.p); total -= f.size; } catch { /* 正在被读就下次再删 */ }
  }
}

// 分镜库将 mtime 计入扫描和台词缓存键。最近使用只更新 atime，避免重复扫描。
// Windows 上持久化访问时间可能被关闭，显式触碰时也只精确到一分钟。
function touchMedia(file, st) {
  if (Date.now() - st.atimeMs < 60_000) return st;
  try {
    fs.utimesSync(file, new Date(), st.mtimeMs / 1000);
    return fs.lstatSync(file);
  } catch { return st; }
}

async function awaitableInfo(job, cfg, deferProbe) {
  const media = await job;
  if (deferProbe || !media.cached || media.height) return media;
  const info = await probeCached(media.file, fs.lstatSync(media.file), mediaBins(cfg).ffprobePath);
  return { ...media, height: shortSide(info) || null, codec: info.videoCodec };
}

const inflight = new Map();
/**
 * 下载一个分 P 到本地，返回 mp4 路径。同一视频同一档清晰度只下一次（缓存在 mediaDir）。
 * 文件名是请求档位。给分镜库时由它探测实际短边，单独调用时在这里探测。
 * @returns {Promise<{file:string, height:number|null, codec:string, bytes:number, cached:boolean}>}
 */
export function downloadVideo(client, { bvid, cid, page = 1, maxShort, cfg, deferProbe = false, timeoutMs = 300_000, log = () => {}, signal: parent }) {
  const dir = cfg.mediaDir ? prepareCache(cfg.mediaDir, 'media') : mediaDirOf(cfg);
  const file = path.join(dir, `${bvid}-p${page}-${maxShort}p.mp4`);
  if (inflight.has(file)) return awaitableInfo(inflight.get(file), cfg, deferProbe);
  const job = (async () => {
    const st = fs.lstatSync(file, { throwIfNoEntry: false });
    if (st && !st.isFile()) throw new Error('视频缓存路径不是普通文件');
    if (st?.size) {
      const current = touchMedia(file, st);
      const hit = { file, height: null, codec: '', bytes: current.size, cached: true };
      if (deferProbe) return hit;
      const info = await probeCached(file, current, mediaBins(cfg).ffprobePath).catch(() => null);
      parent?.throwIfAborted();
      if (info) return { ...hit, height: shortSide(info) || null, codec: info.videoCodec };
      log('无法读取视频缓存，重新获取');
    }
    fs.mkdirSync(dir, { recursive: true });
    const dash = await client.playurl(bvid, cid);
    let v = pickVideo(dash.video, maxShort);
    let sizeLimited = false;
    // 老视频只有 AVC，长片体积会很大（40 分钟 480P 约 240 MB）：估算超过 200 MB 就降一档
    while (v && (dash.duration || 0) * v.bandwidth / 8 > 200 * 1048576) {
      const lower = pickVideo(dash.video, shortSide(v) - 1);
      if (!lower || shortSide(lower) >= shortSide(v)) break;
      sizeLimited = true;
      v = lower;
    }
    const a = pickAudio(dash.audio);
    if (dash.audio?.length && !a) throw new Error('音轨缺少可用下载地址', { cause: 'missing-audio-url' });
    if (!v) throw new Error('没有可用的画面轨');
    const tmp = `${file}.${process.pid}`;
    const stop = new AbortController();
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(timeoutMs), ...(parent ? [parent] : [])]);
    const t = Date.now();
    try {
      const tracks = [download(urlsOf(v), `${tmp}.v`, signal)];
      if (a) tracks.push(download(urlsOf(a), `${tmp}.a`, signal));
      try { await Promise.all(tracks); }
      catch (e) { stop.abort(); await Promise.allSettled(tracks); throw e; }
      signal.throwIfAborted();
      await muxMp4(cfg, tmp, !!a, signal);
      fs.renameSync(tmp, file);
    } finally {
      for (const f of [`${tmp}.v`, `${tmp}.a`, tmp]) fs.rmSync(f, { force: true });
    }
    const bytes = fs.statSync(file).size;
    const codec = String(v.codecs).split('.')[0];
    log(`下载了 ${bvid} P${page}：${shortSide(v)}P ${codec}，${(bytes / 1048576).toFixed(1)} MB，${((Date.now() - t) / 1000).toFixed(1)} 秒`);
    prune(dir, cfg.mediaMaxMb * 1048576, file);
    return { file, height: shortSide(v) || null, codec, bytes, cached: false, sizeLimited };
  })().finally(() => inflight.delete(file));
  inflight.set(file, job);
  return job;
}
