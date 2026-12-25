// 视频的发布时间 → 给模型看的文字。模型不知道今天几号，光给日期它算不出新旧，所以连「多久以前」一起给。
const HOUR = 3600; const DAY = 86400;
const NEW_DAYS = 7;     // 这么多天内的才算「新出的」
const OLD_DAYS = 180;   // 超过这么多天就明说是老视频

function ago(sec) {
  if (sec < HOUR) return '刚刚';
  if (sec < DAY) return `${Math.floor(sec / HOUR)} 小时前`;
  const days = Math.floor(sec / DAY);
  if (days < 30) return `${days} 天前`;
  if (days < 365) return `约 ${Math.floor(days / 30)} 个月前`;
  const years = Math.floor(days / 365);
  return days % 365 < 60 ? `约 ${years} 年前` : `${years} 年多前`;
}

/** 清单里用的短写法：「2023-05-01 发布，2 年多前」；没有发布时间返回 ''。pubdate 是秒，now 是毫秒。 */
export function pubText(pubdate, now = Date.now()) {
  const sec = Number(pubdate);
  if (!(sec > 0)) return '';
  const d = new Date(sec * 1000);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${date} 发布，${ago(Math.max(0, now / 1000 - sec))}`;
}

/** 推荐、评论前用的：再点明算不算新视频。这行也可能原样发给主人（桥接不通时），所以只写事实，不写指令。 */
export function pubNote(pubdate, now = Date.now()) {
  const text = pubText(pubdate, now);
  if (!text) return '发布时间：没拿到';
  const days = (now / 1000 - Number(pubdate)) / DAY;
  const kind = days <= NEW_DAYS ? '新视频' : days < OLD_DAYS ? '不是新出的' : '老视频，不是新出的，主人可能早就看过';
  return `发布时间：${text}（${kind}）`;
}

/** 写推荐语、评论、动态和跟主人聊的时候都要守的一条。 */
export const PUB_RULE = `说话要对得上发布时间：只有 ${NEW_DAYS} 天内发布的才能说「刚出」「新出」「出了」「更新了」；更早的是她今天才翻到的，照「刷到一个以前的视频」「考古到」这样的意思说，不用每次都报日期；老视频主人可能早就看过，别说得像主人肯定没看过。没有发布时间的别猜新旧。`;
