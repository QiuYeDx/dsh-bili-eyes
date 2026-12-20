import { InputError, parseInput, resolveShort } from './url.js';

const links = /https?:\/\/[^\s<>"'，。】）)！？、\u4e00-\u9fff]+/gi;
const ids = /BV[0-9A-Za-z]{10}|\bav\d+/g;
const plain = (text) => text.replace(links, ' ').replace(ids, ' ').replace(/【[^】]*】/g, '').normalize('NFKC').trim();
const pagePattern = /第\s*([0-9零一二两三四五六七八九十百]+)\s*p|(?<!\d)p\s*(\d+)|([零一二两三四五六七八九十百]+)\s*p/gi;
const qualityPattern = /(?<!\d)(360|480|720|1080|1440|2160)\s*p?(?!\d)|4k/gi;

function pageNumber(s) {
  if (/^\d+$/.test(s)) return Number(s);
  const m = s.replace('两', '二').match(/^([一二三四五六七八九])?(十)?([一二三四五六七八九])?$/);
  if (!m || (!m[2] && m[3])) throw new InputError('请用数字指定分 P，例如「下载第 12 P」');
  const digit = (ch) => '零一二三四五六七八九'.indexOf(ch);
  return m[2] ? 10 * (m[1] ? digit(m[1]) : 1) + (m[3] ? digit(m[3]) : 0) : digit(m[1]);
}

export function archiveIntent(text) {
  const t = plain(text).replace(/^(?:大肥鱼|小鲸鱼)[,\s]*/, '').replace(/(?:下载|保存|下|存)(?:好了|完了?)(?:就|再)?(?:告诉我|通知我|叫我)(?:一声)?[!。~]*$/, '');
  if (/^(?:请|帮我|麻烦|把|先|这个|刚才的|刚才那个|视频|\s)*(?:取消下载|停止下载|取消保存|别下了|不(?:要|用)下了|别存了|不用存了|取消任务)(?:\s*#?[a-f\d]{8})?\s*[吧啊呀啦。!]*$/i.test(t)) return 'cancel';
  const query = t.replace(/#?[a-f\d]{8}\b/gi, '').replace(/[\s,。!？?~]+/g, '')
    .replace(/^(?:请|帮我|给我|麻烦|查一下|查询|查|看看|看下|看一下|刚才|这个|那个|本群|视频|的|现在)*/, '');
  if (/^(?:进度|任务状态|下载(?:的)?(?:进度|状态|任务|到哪|多少|怎么样|得怎么样)|下(?:载)?(?:好|完|到哪)|保存好|存好|下得怎么样|下的怎么样)(?:了|没|有|吗|么|呢|啦|啊|呀|怎么样|如何)*$/.test(query)) return 'status';
  // 只接受明确的动作和修饰语。咨询、引用他人说法、未知宾语不能凭一个「下载」授权。
  const command = t.replace(/(?:不用|不要|别|无需)(?:先)?看(?:视频)?了?/g, '')
    .replace(pagePattern, '').replace(qualityPattern, '').replace(/\d+\s*p/gi, '').replace(/[\s,。!、~]+/g, '');
  if (/下载链接|保存链接|存到B站|保存到B站/i.test(command)) return '';
  if (!/下载|帮我下|下到|下下来|保存|存电脑|存到|存一下|存下来|存个|存这|存档|帮我存|备份|直接存/.test(command)) return '';
  const rest = command.replace(/大肥鱼|小鲸鱼|麻烦|请|帮我|给我|替我|一下|顺便|先|接着|然后|直接|再|把|也|就|只要|只|你|我|刚才|刚刚|上面|上一|这个|这条|这部|这段|这一个|那个|那条|链接|分享|发给|给你|卡片|视频|哔哩哔哩|B站|看完|看看|看一看|下载|保存|备份|存档|存|下来|下|到|电脑|本地|里|上|高清|原画|最高画质|画质|个|的|吧|啊|呀|哦|啦/gi, '');
  return rest ? '' : 'save';
}

export function videoSources(text, cards = []) {
  const candidates = [...(text.match(links) ?? []), ...cards, ...(text.replace(links, ' ').match(ids) ?? [])];
  return [...new Set(candidates.filter((s) => {
    try { parseInput(s); return true; } catch { return false; }
  }))];
}

function options(text) {
  const t = plain(text);
  const pages = [];
  const rest = t.replace(pagePattern, (_, first, second, third) => {
    pages.push(pageNumber(first ?? second ?? third));
    return ' ';
  });
  const qualities = [...rest.matchAll(qualityPattern)].map((m) => Number(m[1] ?? 2160));
  for (const m of rest.replace(qualityPattern, '').matchAll(/(\d+)\s*p/gi)) pages.push(Number(m[1]));
  if (new Set(qualities).size > 1) throw new InputError('请指定一个画质');
  if (new Set(pages).size > 1 || /全部|整套|整部|都下|都存|所有|全集|批量/.test(t)) throw new InputError('一次只能保存一个分 P，请指定一条视频和分 P');
  return { requestedPage: pages[0], exact: qualities[0] ?? null };
}

export function ownerRequest(history, action, now = Date.now()) {
  const messages = history?.messages ?? [];
  const req = messages.at(-1);
  if (history.groupId && !req?.isOwner) throw new InputError('群里只有主人本人能下令，请主人再说一次');
  if (history.groupId && req.mentions && !req.atSelf && !req.reply)
    throw new InputError('这条消息没有 @ 我，请主人直接叫我');
  if (!req?.id || !Number.isFinite(req.at) || now - req.at > 300000 || req.at > now + 5000 || archiveIntent(req.text) !== action)
    throw new InputError('请主人在当前会话明确说要下载、查询或取消。不能用旧请求代替。');
  const key = [history.owner, ...(history.groupId ? ['group', history.groupId] : []), req.id, req.at].join('/');
  if (action !== 'save') {
    if (req.hasCard || req.otherMedia || /https?:\/\//i.test(req.text) || videoSources(req.text, req.cards).length ||
        (req.reply && !/#[a-f\d]{8}\b/i.test(req.text))) {
      throw new InputError('请直接说下载进度或取消下载，指定任务时带上 #任务号');
    }
    return { key, text: req.text };
  }
  const take = (m) => m ? videoSources(m.text, m.cards) : [];
  const sources = take(req);
  if (req.reply) {
    const target = messages.find((m) => m.id === req.reply && m.at <= req.at && m.id !== req.id);
    const replied = take(target);
    if (!replied.length) throw new InputError('引用中没有可核实的同会话视频，请补发视频链接和下载要求');
    sources.push(...replied);
  } else if (!sources.length && !req.hasCard && !req.otherMedia && !/https?:\/\//i.test(req.text)) {
    const recent = messages.slice(0, -1).filter((m) => m.at >= req.at - 300000 && m.at <= req.at);
    const choices = recent.filter((m) => history.groupId && !m.isOwner ? take(m).length :
      m.hasCard || m.otherMedia || /https?:\/\//i.test(m.text) || take(m).length);
    if (choices.length > 1) throw new InputError('最近有多个候选，请引用要下载的那条视频再说「下载这个」');
    if (history.groupId && choices.length && !choices[0].isOwner) throw new InputError('请主人直接引用群友分享的视频说「下载这个」');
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
    if (target.kind === 'short') {
      const linked = await follow(target.url, { strict: true });
      if (target.page != null && linked.page != null && target.page !== linked.page) throw new InputError('短链和跳转后的分 P 不一致，请提供完整链接');
      target = { ...linked, page: target.page ?? linked.page };
    } else if (!/^https?:/i.test(raw)) target.page = undefined;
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
