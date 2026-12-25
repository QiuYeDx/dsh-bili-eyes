// 主人已经知道的视频：她推荐给主人过的、主人发给她或叫她看过的、主人在 B站那条视频下找过她的。
// 逛的时候从候选里去掉这些，别把主人看过的又当新发现推给他。拿不到主人的 B站观看记录，所以只记这些确定的。
// $DSH_HOME/bili-eyes/owner-seen.json：{BV号: {at, how}}，不按时间过期（看过就是看过），最多 3000 条。
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';
import { readHistory } from './history.js';

export const OWNER_SEEN_FILE = path.join(DATA_DIR, 'owner-seen.json');
const KEEP_MAX = 3000;
const isBvid = (x) => /^BV[0-9A-Za-z]{10}$/.test(String(x ?? ''));

/** 推荐的某一种送达方式算不算主人看到了：发出去了、转达成功了，或者起了草稿等主人点头。 */
export const reached = (status) => ['sent', 'ok', 'draft'].includes(status);

/** 还没有记录文件时（刚升级），从已有的观看记录和自己逛的结果里补出来。 */
function seed(dir) {
  const all = {};
  const put = (bvid, at, how) => { if (isBvid(bvid) && !(all[bvid]?.at >= at)) all[bvid] = { at: Number(at) || 0, how }; };
  for (const e of readHistory(400, path.join(dir, 'history.jsonl'))) {
    if (['look', 'zoom'].includes(e.kind) && (e.source === 'ui' || e.ask?.asker === 'owner')) put(e.bvid, e.at, 'look');
  }
  try {
    for (const r of JSON.parse(fs.readFileSync(path.join(dir, 'auto-surf.json'), 'utf8')).runs ?? []) {
      if (Object.values(r?.recommend?.ways ?? {}).some(reached)) put(r.recommend.bvid, r.at, 'recommend');
    }
  } catch { /* 还没自己逛过 */ }
  return all;
}

export function loadOwnerSeen(file = OWNER_SEEN_FILE) {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (j && typeof j === 'object' && !Array.isArray(j)) return j;
  } catch { /* 没有或坏了，重新补 */ }
  return seed(path.dirname(file));
}

/** 记下主人已经知道的视频。how：recommend 推荐过 / look 叫她看的 / surf 叫她逛时交回的 / inbox 在 B站找她的。 */
export function rememberOwnerSeen(bvids, how, { file = OWNER_SEEN_FILE, now = Date.now() } = {}) {
  if (process.env.NODE_TEST_CONTEXT && file === OWNER_SEEN_FILE) return;
  const ids = [bvids].flat().filter(isBvid);
  if (!ids.length) return;
  const all = loadOwnerSeen(file);
  for (const id of ids) all[id] = { at: now, how };
  const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP_MAX);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(keep)));
    fs.renameSync(tmp, file);
  } catch { /* 记不下来只是以后可能重复推荐 */ }
}
