// 工具输出和看视频记录只用这些状态。底层报错可能含签名链接、密钥、服务响应或本机路径。
const TRANSCRIPT = {
  'no-key': '没有台词：转写服务需要密钥，未配置，未尝试转写',
  'asr-empty': '转写已完成，这一段未识别出语音',
  'file-empty': '台词文件中没有可用台词',
  'asr-failed': '语音转写失败',
  'file-failed': '台词文件读取失败',
  'subtitle-failed': '字幕获取失败',
  'subtitle-mismatch': '字幕与当前视频不匹配，已弃用',
  off: '此次未启用转写',
  'no-audio': '当前取得的视频没有音轨',
  none: '本次未取得台词',
};

export function failureReason(error) {
  const message = String(error?.message ?? error ?? '');
  const code = message.match(/\b(?:HTTP\s*[45]\d\d|ECONNREFUSED|ETIMEDOUT|ECONNRESET|ENOTFOUND|EACCES|ENOENT|ENOSPC|EPERM|exited with code \d{1,3})\b/i);
  if (code) return code[0];
  if (/timeout|timed out|超时/i.test(message)) return '请求超时';
  if (/连不上|连接失败|fetch failed|network/i.test(message)) return '服务连接失败';
  if (/JSON|parse|解析|格式/i.test(message)) return '数据格式异常';
  return '';
}

export function transcriptNote(result) {
  const { source, error } = result.transcript ?? {};
  if (Object.hasOwn(TRANSCRIPT, source)) {
    const why = source.endsWith('-failed') && failureReason(error);
    const title = source === 'no-audio' && result.source?.audioMissing ? '下载时未取得音轨' : TRANSCRIPT[source];
    return why ? title + '（' + why + '）' : title;
  }
  if (!['file', 'asr', 'subtitle'].includes(source)) return '本次未取得台词状态，无法判断是否有人说话';
  return result.transcript.chars === 0 || result.plan?.inputs?.speechRate === 0 ? '这一段未取得台词' : '';
}

const SUBTITLES = {
  brief: '只看简介，未查询字幕',
  disabled: '未启用登录信息，未查询字幕',
  none: '未登录，未查询字幕',
  expired: '登录已过期，未查询字幕',
  unknown: '登录状态查询失败，未查询字幕',
  'login-required': '字幕接口要求登录',
  'query-failed': '字幕列表请求失败',
  absent: '未查到字幕轨',
  'missing-url': '字幕轨缺少下载地址',
  'download-failed': '字幕下载失败',
  'save-failed': '字幕文件保存失败',
  empty: '字幕正文为空',
  ready: '已取得字幕',
};

export function subtitleNote({ state, reason }) {
  return SUBTITLES[state] + (reason ? '（' + reason + '）' : '');
}

export async function getSubtitles(client, bvid, cid, login, brief) {
  if (brief) return { state: 'brief' };
  if (login !== 'ok') return { state: login };
  let tracks;
  try { tracks = await client.subtitles(bvid, cid); }
  catch (e) { return { state: 'query-failed', reason: failureReason(e) }; }
  if (!Array.isArray(tracks?.list)) return { state: 'query-failed' };
  if (!tracks.list.length) return { state: tracks.needLogin ? 'login-required' : 'absent' };
  const usable = tracks.list.filter((s) => typeof s?.subtitle_url === 'string' && s.subtitle_url.trim());
  const sub = usable.find((s) => /^(ai-)?zh/.test(s.lan)) ?? usable[0];
  if (!sub) return { state: 'missing-url' };
  try {
    const body = await client.subtitleBody(sub.subtitle_url);
    if (!body.length) return { state: 'empty' };
    return { state: 'ready', body, name: /^ai-/.test(sub.lan) ? 'B站 AI 字幕' : 'B站字幕' };
  } catch (e) { return { state: 'download-failed', reason: failureReason(e) }; }
}

export function sheetNote(result, zoom = false) {
  const sheets = result.sheets ?? [];
  const count = sheets.reduce((n, s) => n + (s.cells?.length ?? 0), 0);
  // 可变排版时 sheet.cellW/H 是最小尺寸，实际尺寸在每格上。
  const sizes = new Set();
  for (const sheet of sheets) {
    for (const c of sheet.cells ?? []) {
      const w = c?.cell?.w ?? sheet.cellW;
      const h = c?.cell?.h ?? sheet.cellH;
      if (w > 0 && h > 0) sizes.add(w + '×' + h);
    }
  }
  const widths = [...sizes].map((dim) => parseInt(dim, 10));
  const size = sizes.size > 4 ? `，单格宽度从 ${Math.min(...widths)} 到 ${Math.max(...widths)} 像素`
    : sizes.size ? '，单格 ' + [...sizes].join(' / ') + ' 像素' : '';
  const hint = zoom ? '仍看不清的字不要猜，可缩短时间段并减小 cells' :
    '分镜用于看场景，引用画面中的字前请用 bili_look_zoom 指定 from/to 放大核对，看不清不要猜';
  return '实际 ' + count + ' 格' + size + '。' + hint + '。';
}

export function mediaStatus(result, requested, download, fallback) {
  const { width, height } = result.info ?? {};
  const actual = width > 0 && height > 0 ? Math.min(width, height) : download?.height || null;
  const reasons = [];
  if (fallback) reasons.push(fallback);
  if (actual && actual < requested) reasons.push(download?.sizeLimited ? 'size-limit' : 'lower-resolution');
  if (result.source?.audioMissing) reasons.push('audio-missing');
  for (const reason of result.source?.degraded ?? []) {
    if (/^source-max-(?:\d+|\?)p$/.test(reason)) reasons.push(reason);
  }
  if (result.frameFallbacks) reasons.push('frame-fallback');
  const cached = !!(download?.cached ?? result.source?.cached);
  const source = download ? 'direct' : 'ytdlp';
  const resolution = actual ? actual + 'P' : '实际清晰度未知';
  const via = (download ? 'B站直链' : 'yt-dlp') + ' ' + resolution + (cached ? '（媒体缓存）' : '');
  return { via, media: { source, requested, actual, cached, reasons } };
}
