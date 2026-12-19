// 收件箱和评论引擎共用一个滚动小时额度。检查、调用门卫、记账串行，避免两个定时器抢最后一次。
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';
import { gateKind } from './gate.js';

const FILE = path.join(DATA_DIR, 'notification-times.json');
let queue = Promise.resolve();

function history() {
  if (fs.existsSync(FILE)) return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  // 首次升级合并两个旧计数器。
  return ['inbox.json', 'engine.json'].flatMap((name) => {
    const file = path.join(DATA_DIR, name);
    if (!fs.existsSync(file)) return [];
    return JSON.parse(fs.readFileSync(file, 'utf8')).notifiedAt ?? [];
  });
}

export function sendLimited(cfg, now, send) {
  const job = queue.then(async () => {
    if (!cfg.inboxNotifyPerHour || gateKind(cfg) === 'builtin') return false;
    const times = history().filter((t) => now - t < 3600_000);
    if (times.length >= cfg.inboxNotifyPerHour) return false;
    try { if (!await send()) return false; } catch { return false; }
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = FILE + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify([...times, now]));
    fs.renameSync(tmp, FILE);
    return true;
  });
  queue = job.catch(() => {});
  return job;
}

// QQ 任务指令有总长度限制。按整条分组，留出任务头和说明的位置。
export function notificationBatch(items, limit, render, cfg) {
  const batch = [];
  let size = 0;
  for (const x of items.slice(0, limit)) {
    const length = Array.from(render(x)).length + 1;
    if (batch.length && gateKind(cfg) === 'dsh-qq' && size + length > 520) break;
    size += length;
    batch.push(x);
  }
  return batch;
}
