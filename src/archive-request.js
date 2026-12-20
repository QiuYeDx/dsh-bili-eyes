import { InputError, parseInput, resolveShort } from './url.js';

const links = /https?:\/\/[^\s<>"'，。】）)！？、\u4e00-\u9fff]+/gi;
const ids = /BV[0-9A-Za-z]{10}|\bav\d+/g;
const plain = (text) => text.replace(links, ' ').replace(ids, ' ').replace(/【[^】]*】/g, '').trim();

export function archiveIntent(text) {
  const t = plain(text);
  if (/取消下载|停止下载|取消保存|别下了|不(?:要|用)下了|别存了|不用存了|取消任务/.test(t) &&
      !/[?？]|怎么|能否|如何|吗|不(?:要|用)取消/.test(t)) return 'cancel';
  if (/进度|下(?:载)?好了|下载完|保存好|存好了|下完|到哪了|下好没|任务状态/.test(t)) return 'status';
  const command = t.replace(/(?:不用|不要|别|无需)(?:先)?看(?:视频)?/g, '');
  if (/[不别没未否]|已经|已下|过了|过吗|正在|暂缓|取消|停止|可以|能下|怎么|如何|是否|如果|[?？吗]|下载器|下载链接|教程|我自己|存图|图片|封面|表情|音频|字幕|[“”「」"]|下载过|下载了|保存了|失败|速度|历史|目录|路径|收藏夹|存到[Bb]站/.test(command)) return '';
  return /下载|帮我下(?:个|一下|这|到|来|第|[吧啊呀哦]|$)|下到电脑|下下来|保存|存到|存一下|存下来|存个|存这|存档|帮我存|备份|直接存/.test(command) ? 'save' : '';
}

export function videoSources(text, cards = []) {
  const candidates = [...(text.match(links) ?? []), ...cards, ...(text.replace(links, ' ').match(ids) ?? [])];
  return [...new Set(candidates.filter((s) => {
    try { parseInput(s); return true; } catch { return false; }
  }))];
}

function options(text) {
  const t = plain(text);
  const num = (s) => /^\d+$/.test(s) ? Number(s) : '零一二三四五六七八九十'.indexOf(s);
  const withoutQuality = t.replace(/(?<![第\dPp])(360|480|720|1080|1440|2160)\s*[pP]?(?!\d)|4[kK]/g, ' ');
  const pages = [...withoutQuality.matchAll(/第?\s*(\d+|[一二三四五六七八九十])\s*[pP](?![a-z])|[pP]\s*(\d+)/g)]
    .map((m) => num(m[1] ?? m[2]));
  const exact = t.match(/(?<![第\dPp])(360|480|720|1080|1440|2160)\s*[pP]?(?!\d)|4[kK]/);
  if (new Set(pages).size > 1 || /全部|整套|整部|都下|都存|所有|全集|批量/.test(t)) throw new InputError('一次只能保存一个分 P，请指定一条视频和分 P');
  return { requestedPage: pages[0], exact: exact ? Number(exact[1] ?? 2160) : null };
}

export function ownerRequest(history, action, now = Date.now()) {
  const messages = history?.messages ?? [];
  const req = messages.at(-1);
  if (!req?.id || !Number.isFinite(req.at) || now - req.at > 300000 || req.at > now + 5000 || archiveIntent(req.text) !== action)
    throw new InputError('请主人在私聊中明确说要下载、查询或取消。不能用旧请求代替。');
  const key = [history.owner, req.id, req.at].join('/');
  if (action !== 'save') return { key, text: req.text };
  const take = (m) => m ? videoSources(m.text, m.cards) : [];
  const sources = take(req);
  if (req.reply) {
    const target = messages.find((m) => m.id === req.reply && m.at <= req.at && m.id !== req.id);
    const replied = take(target);
    if (!replied.length) throw new InputError('引用中没有可核实的主人分享，请补发视频链接和下载要求');
    sources.push(...replied);
  } else if (!sources.length && !req.hasCard && !req.otherMedia && !/https?:\/\//i.test(req.text)) {
    const recent = messages.slice(0, -1).filter((m) => m.at >= req.at - 300000 && m.at <= req.at);
    const choices = recent.filter((m) => m.hasCard || m.otherMedia || /https?:\/\//i.test(m.text) || take(m).length);
    if (choices.length > 1) throw new InputError('最近有多个候选，请引用要下载的那条视频再说「下载这个」');
    sources.push(...take(choices[0]));
  }
  if (!sources.length) throw new InputError('没有找到你分享的 B 站视频，请附上链接再说「下载这个」');
  return { key, sources: [...new Set(sources)], ...options(req.text) };
}

export async function archiveTarget({ sources, requestedPage, exact }, client, follow = resolveShort) {
  if (!sources.length || sources.length > 4) throw new InputError('请一次提供一条 B 站普通视频链接');
  const videos = [];
  await client.ensureBuvid();
  for (const raw of sources) {
    let target = parseInput(raw, { strict: true });
    if (target.kind === 'short') target = await follow(target.url, { strict: true });
    else if (!/^https?:/i.test(raw)) target.page = undefined;
    const v = await client.view(target);
    if (!/^BV[0-9A-Za-z]{10}$/.test(v?.bvid)) throw new InputError('视频编号无效');
    if (target.page != null && requestedPage != null && requestedPage !== target.page) throw new InputError('文字和链接的分 P 不一致，请确认');
    const pages = v.pages?.length || 1;
    if (pages > 1 && target.page == null && requestedPage == null) throw new InputError('这个视频共 ' + pages + ' P，请带上分 P 再说一次，例如「下载第 2 P」');
    const page = requestedPage ?? target.page ?? 1;
    if (!Number.isInteger(page) || page < 1 || page > pages) throw new InputError('分 P 超出范围，请选 1 到 ' + pages);
    const p = v.pages?.[page - 1] ?? v;
    if (!Number.isSafeInteger(p.cid) || p.cid < 1) throw new InputError('找不到这个分 P 的视频');
    videos.push({ bvid: v.bvid, title: String(v.title ?? '').slice(0, 180), cid: p.cid, page, pages, exact,
      part: pages > 1 ? String(p.part ?? '').slice(0, 100) : '', duration: p.duration ?? v.duration });
  }
  if (videos.some((v) => v.bvid !== videos[0].bvid || v.cid !== videos[0].cid)) throw new InputError('有多个不同视频，请只引用要保存的那一个');
  return videos[0];
}
