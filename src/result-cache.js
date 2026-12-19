// 结果缓存只管理插件自己的 JSON 和同名图片。生成时间用于过期，文件修改时间表示最近使用。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { DATA_DIR } from './config.js';
import { fileIdentity } from './video-info.js';
import { ASR_FILE } from './asr-config.js';

const DIR = path.join(DATA_DIR, 'cache');
const keyPattern = /^[0-9a-f]{16}$/;
const plain = (file) => fs.lstatSync(file, { throwIfNoEntry: false })?.isFile();
const ready = () => fs.lstatSync(DIR, { throwIfNoEntry: false })?.isDirectory();
const fileOf = (key) => path.join(DIR, key + '.json');
const imageOf = (key, i) => key + '-' + (i + 1) + '.png';
let index;
let scanned = 0;

export function resultKey(parts, cfg) {
  const { maxSheets, secondsPerCell, scanQuality, videoSource, comments, danmaku, textBudget,
    maxFullSeconds, longWindowSeconds, ffmpegPath, ytdlpPath } = cfg;
  const asr = fs.statSync(ASR_FILE, { throwIfNoEntry: false });
  return createHash('sha256').update(JSON.stringify([4, parts, maxSheets, secondsPerCell, scanQuality,
    videoSource, comments, danmaku, textBudget, maxFullSeconds, longWindowSeconds, ffmpegPath, ytdlpPath,
    asr?.mtimeMs, asr?.size])).digest('hex').slice(0, 16);
}

// 热点结果仅缓存在本进程中。文件删除、替换或变成链接后，不再返回旧图片。
const hot = new Map();
const hotLimit = 16 * 1048576;
export function resetResultIndex() {
  hot.clear();
  index = null;
}

function stamp(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  return stat?.isFile() ? fileIdentity(stat) : null;
}

function remember(key, entry, cfg) {
  const limit = Math.min(hotLimit, (cfg.resultCacheMb ?? 512) * 1048576);
  hot.delete(key);
  if (entry.bytes <= limit) hot.set(key, entry);
  let bytes = 0;
  for (const e of hot.values()) bytes += e.bytes;
  for (const [k, e] of hot) {
    if (bytes <= limit && hot.size <= 16) break;
    hot.delete(k);
    bytes -= e.bytes;
  }
}

function metadata(key) {
  const file = fileOf(key);
  if (!plain(file)) return null;
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Number.isFinite(m.at) || typeof m.text !== 'string' || !Array.isArray(m.pngs) || !m.pngs.length ||
      m.pngs.some((name, i) => name !== imageOf(key, i))) return null;
  return m;
}

function inspect(key, m) {
  const file = fileOf(key);
  const st = fs.statSync(file);
  const files = [file, ...m.pngs.map((name) => path.join(DIR, name))];
  return { key, at: m.at, used: st.mtimeMs, files,
    bytes: files.reduce((n, p) => n + (plain(p) ? fs.statSync(p).size : 0), 0) };
}

function remove(entry) {
  hot.delete(entry.key);
  for (const file of entry.files.slice().reverse()) if (plain(file)) fs.unlinkSync(file);
  index?.delete(entry.key);
}

export function pruneResults(cfg, now = Date.now(), rescan = true) {
  if (!ready()) { resetResultIndex(); return; }
  if (rescan || !index || now - scanned >= 900000) {
    const previous = index;
    index = new Map();
    for (const name of fs.readdirSync(DIR)) {
      if (!/^[0-9a-f]{16}\.json$/.test(name)) continue;
      const key = name.slice(0, -5);
      try {
        const m = metadata(key);
        if (m) {
          const e = inspect(key, m);
          const last = previous?.get(key);
          if (last?.at === e.at) e.used = Math.max(e.used, last.used);
          index.set(key, e);
        }
      } catch { /* 无法识别的文件不自动删除 */ }
    }
    scanned = now;
  }
  let bytes = 0;
  for (const entry of index.values()) {
    if (cfg.cacheHours > 0 && now - entry.at >= cfg.cacheHours * 3600000) remove(entry);
    else bytes += entry.bytes;
  }
  const max = (cfg.resultCacheMb ?? 512) * 1048576;
  if (bytes <= max) return;
  for (const entry of [...index.values()].sort((a, b) => a.used - b.used)) {
    remove(entry);
    bytes -= entry.bytes;
    if (bytes <= max) break;
  }
}

export function readResult(key, cfg) {
  if (!cfg.cacheHours) { hot.clear(); return null; }
  if (!keyPattern.test(key)) return null;
  try {
    if (!ready()) { resetResultIndex(); return null; }
    const now = Date.now();
    let entry = hot.get(key);
    if (entry && !entry.files.every((f, i) => stamp(f) === entry.stamps[i])) {
      hot.delete(key);
      entry = null;
    }
    const m = entry?.metadata ?? metadata(key);
    if (!m) return null;
    if (now - m.at >= cfg.cacheHours * 3600000) {
      remove(inspect(key, m));
      return null;
    }
    if (!entry) {
      const files = [fileOf(key), ...m.pngs.map((name) => path.join(DIR, name))];
      const stamps = files.map(stamp);
      if (stamps.some((s) => !s)) return null;
      const pngs = files.slice(1).map((file) => fs.readFileSync(file));
      const bytes = pngs.reduce((n, p) => n + p.length, Buffer.byteLength(m.text));
      entry = { files, stamps, pngs, bytes, metadata: m, touched: 0 };
    }
    // 内存里每次命中都更新淘汰顺序，磁盘标记每分钟最多写一次。
    if (now - entry.touched >= 60_000) {
      const date = new Date(now);
      fs.utimesSync(entry.files[0], date, date);
      entry.stamps[0] = stamp(entry.files[0]);
      entry.touched = now;
    }
    if (index?.has(key)) index.get(key).used = now;
    remember(key, entry, cfg);
    return { text: m.text, pngs: entry.pngs.map((p) => Buffer.from(p)), meta: structuredClone(displayMeta(m.meta)) };
  } catch { hot.delete(key); return null; }
}

// 只保留展示需要的诊断信息。标题、调用者、请求和文件路径不从旧任务中继承。
function displayMeta(meta = {}) {
  return Object.fromEntries(['via', 'media', 'login', 'subtitle', 'transcript', 'boardMode', 'pixels', 'frames']
    .filter((key) => Object.hasOwn(meta, key)).map((key) => [key, meta[key]]));
}

export function writeResult(key, text, pngs, cfg, meta) {
  if (!cfg.cacheHours || !keyPattern.test(key) || !pngs.length) return;
  try {
    fs.mkdirSync(DIR, { recursive: true });
    if (!ready()) return;
    const m = { at: Date.now(), text, meta: displayMeta(meta), pngs: pngs.map((_, i) => imageOf(key, i)) };
    const files = [...m.pngs.map((name) => path.join(DIR, name)), fileOf(key)];
    if (files.some((file) => fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink())) return;
    const old = metadata(key);
    if (old) remove(inspect(key, old));
    for (const [i, file] of files.entries()) {
      const tmp = file + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, pngs[i] ?? JSON.stringify(m), { flag: 'wx' });
      fs.renameSync(tmp, file);
    }
    index?.set(key, inspect(key, m));
    pruneResults(cfg, Date.now(), false);
  } catch { /* 缓存写入失败不影响本次观看 */ }
}
