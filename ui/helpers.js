// ── 小工具 ───────────────────────────────────────────────────────────────
const fmtBytes = (n) => (n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(1)} GB` : n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
const fmtDur = (s) => {
  s = Math.max(0, Math.round(Number(s) || 0));
  const hh = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = s % 60;
  return hh ? `${hh}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};
const fmtNum = (n) => (n >= 1e8 ? `${(n / 1e8).toFixed(1)}亿` : n >= 1e4 ? `${(n / 1e4).toFixed(1)}万` : String(n ?? 0));
const fmtMs = (ms) => (ms >= 60000 ? `${Math.floor(ms / 60000)} 分 ${Math.round((ms % 60000) / 1000)} 秒` : `${(ms / 1000).toFixed(1)} 秒`);
const pad = (n) => String(n).padStart(2, '0');
function when(at) {
  const d = new Date(at); const now = new Date();
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.toDateString() === now.toDateString()) return `今天 ${hm}`;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `昨天 ${hm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
// 「1:23」「01:02:03」或纯秒数 → 秒；空 = 不填
function parseTime(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const parts = s.split(/[:：]/).map(Number);
  if (parts.some((x) => !Number.isFinite(x))) return NaN;
  return parts.reduce((acc, x) => acc * 60 + x, 0);
}
const videoUrl = (e) => (e.bvid ? `https://www.bilibili.com/video/${e.bvid}${e.page > 1 ? `?p=${e.page}` : ''}` : '');

// 读一个 view；params 变了就重新读（列表的筛选、分页）。重新读时先留着旧数据，不闪

export { fmtBytes, fmtDur, fmtMs, fmtNum, parseTime, videoUrl, when };
