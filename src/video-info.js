// 仅缓存探测结果，不缓存失败。相同文件的并发调用共享一次 ffprobe。
import { probeVideo } from 'dsh-video-storyboard/probe';

export function fileIdentity(stat) {
  return [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
}

export function createProbeCache(probe = probeVideo, capacity = 128) {
  const entries = new Map();
  return function probeCached(file, stat, ffprobePath) {
    const key = JSON.stringify([file, fileIdentity(stat), ffprobePath]);
    let pending = entries.get(key);
    if (pending) entries.delete(key);
    else {
      pending = Promise.resolve().then(() => probe(file, { ffprobePath })).catch((error) => {
        if (entries.get(key) === pending) entries.delete(key);
        throw error;
      });
    }
    entries.set(key, pending);
    if (entries.size > capacity) entries.delete(entries.keys().next().value);
    return pending;
  };
}

export const probeCached = createProbeCache();
