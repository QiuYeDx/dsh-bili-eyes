import { InputError, parseInput, resolveShort } from './url.js';

const links = /https?:\/\/[^\s<>"'，。】）)！？、\u4e00-\u9fff]+/gi;
const ids = /BV[0-9A-Za-z]{10}|\bav\d+/g;

export function videoSources(text, cards = []) {
  const candidates = [...(text.match(links) ?? []), ...cards, ...(text.replace(links, ' ').match(ids) ?? [])];
  return [...new Set(candidates.filter((s) => {
    try { parseInput(s); return true; } catch { return false; }
  }))];
}

// 模型根据对话选择操作、视频、分 P 和画质。这里只验证来源、会话与参数。
// 不解析用户的自然语言，不让模型提供的 URL 直接进入下载器。
const compact = (text) => String(text ?? '').normalize('NFKC').replace(/\s+/g, '');
const take = (m) => m ? videoSources(m.text, m.cards) : [];

// 未提供原话时使用最新消息。显式定位失败时不能改用另一条消息授权。
export function requestIndex(messages, groupId, ownerText, now = Date.now()) {
  const last = messages.length - 1;
  const original = compact(ownerText);
  if (!original || last < 0) return last;
  const i = messages.findLastIndex((m) => (!groupId || m.isOwner) && compact(m.text) === original);
  if (i === last) return last;
  const req = messages[i];
  if (!req || (groupId && !req.atSelf) || now - req.at > 30000 || messages.slice(i + 1).some((m) =>
        m.mentions || m.reply || m.hasCard || m.otherMedia || /https?:\/\//i.test(m.text) || take(m).length)) return -1;
  return i;
}

function sourceInfo(raw) {
  const parsed = parseInput(raw, { strict: true });
  const ref = parsed.kind === 'short' ? parsed.url : parsed.bvid ?? 'av' + parsed.aid;
  if (parsed.aid != null && (!Number.isSafeInteger(parsed.aid) || parsed.aid <= 0)) throw new InputError('av 号无效');
  const page = /^https?:/i.test(raw) ? parsed.page : undefined;
  return { ref, page, raw };
}

function candidatesText(choices) {
  return choices.slice(-8).map((c) => c.ref + (c.page ? ' P' + c.page : '')).join('、');
}

function selectSource(sources, selection, requestedPage, includesPeer) {
  if (selection && !/^(?:BV[a-z0-9]{10}|av\d+|https?:\/\/[^\s<>"']+)$/i.test(selection))
    throw new InputError('url 只填一个分享链接、BV 或 av 号');
  const selected = selection ? sourceInfo(selection) : null;
  if (selected?.page && requestedPage && selected.page !== requestedPage) throw new InputError('选中的链接与分 P 参数冲突');
  const page = requestedPage ?? selected?.page;
  const choices = [];
  let invalid;
  for (const raw of new Set(sources)) {
    try { choices.push(sourceInfo(raw)); }
    catch (e) { invalid ??= e; }
  }
  if (!choices.length && invalid) throw invalid;
  if (!selected && (includesPeer || invalid)) {
    const hint = includesPeer ? '候选包含群友分享的视频' : '部分分享无法解析';
    throw new InputError(hint + '。请按主人意图用 url 选择，候选从早到晚为 ' + candidatesText(choices));
  }
  // 分 P 可以由模型单独指定。落到同一视频、同一分 P 的不同分享只算一次。
  const refs = new Set(choices.map((c) => c.ref));
  const matches = choices.filter((c) => (!selected || selected.ref === c.ref) &&
    (!page || !c.page || c.page === page));
  if (selected && !matches.length) throw new InputError('选中的视频或分 P 与当前会话的分享不符。请按原始标识用 url 重试：' + candidatesText(choices));
  if (!selected && page && refs.size > 1) throw new InputError('有多个候选，请用 url 选择视频：' + candidatesText(choices));
  if (!matches.length && choices.length) throw new InputError('指定的分 P 与链接不一致');
  const unique = new Map(matches.map((c) => [c.ref + ':' + (c.page ?? page ?? ''), c]));
  if (unique.size > 1) {
    throw new InputError('有多个候选（从早到晚）' + candidatesText([...unique.values()]) + '。按对话选中一个，用 url 和 page 重试。确实无法区分时才问主人。');
  }
  if (!matches.length) throw new InputError('没有找到当前会话里的视频分享，请确认链接或卡片是否可读。');
  return { sources: [(matches.find((c) => c.page === page) ?? matches[0]).raw], requestedPage: page };
}

export function ownerRequest(history, action, now = Date.now(), args = {}) {
  const messages = history?.messages ?? [];
  const group = history?.groupId;
  const index = requestIndex(messages, group, args.ownerText, now);
  const req = messages[index];
  if (index < 0 && args.ownerText) throw new InputError('未定位到主人本人对应的消息，或之后出现新的分享、引用或 @。请核对原话和当前上下文，不要代用其他消息。');
  if (group && !req?.isOwner) throw new InputError('群里只有主人本人能下令。如果被闲聊打断，请用 ownerText 定位主人刚才 @ 你的原话。');
  if (group && req.mentions && !req.atSelf && !req.reply) throw new InputError('这条消息没有 @ 我，请主人直接叫我');
  if (!req?.id || !Number.isFinite(req.at) || now - req.at > 300000 || req.at > now + 5000)
    throw new InputError('不能用旧请求代替，请主人再说一次');
  if (!req.text.trim()) throw new InputError('没有找到主人本人的明确请求，卡片标题不能作为指令');
  const key = [history.owner, ...(group ? ['group', group] : []), req.id, req.at].join('/');
  if (action !== 'save') return { key, text: req.text };

  const requestedPage = args.page ?? undefined;
  const exact = args.quality ?? null;
  if (requestedPage != null && (!Number.isSafeInteger(requestedPage) || requestedPage < 1)) throw new InputError('分 P 需要正整数');
  if (exact != null && (!Number.isSafeInteger(exact) || exact < 1)) throw new InputError('清晰度需要正整数');
  const prior = messages.slice(0, index).filter((m) => m.at <= req.at);
  const recent = prior.filter((m) => req.at - m.at <= 300000);
  const selection = String(args.url ?? '').trim();
  const direct = take(req);
  const target = req.reply && prior.find((m) => m.id === req.reply && m.id !== req.id);
  if (req.reply && !target && !direct.length) throw new InputError('无法核实这条引用来自同会话，不能改用其他视频');
  const quoted = take(target);
  if (req.reply && !quoted.length && !direct.length && !selection)
    throw new InputError('引用中没有可核实的同会话视频，请从当前会话选择实际分享的链接');
  let sources = [...direct, ...quoted];
  let includesPeer = false;
  if (!sources.length && (req.hasCard || req.otherMedia || /https?:\/\//i.test(req.text)))
    throw new InputError('没有找到这条消息中的 B 站视频，请确认链接或卡片是否可读');
  if (!sources.length) {
    for (const m of recent) {
      const links = take(m);
      if (group && !m.isOwner && links.length) includesPeer = true;
      sources.push(...links);
    }
  }
  return { key, ...selectSource(sources, selection, requestedPage, includesPeer), exact };
}

// 网络解析可能跨过主人改口、撤回分享。入队前只核对原来的消息，不用后来出现的分享替换。
export async function recheckRequest(history, args, input) {
  if (!history.refresh) return;
  const fresh = await history.refresh();
  const latest = h => h.messages.findLast(m => !h.groupId || m.isOwner);
  if (!fresh || fresh.owner !== history.owner || fresh.groupId !== history.groupId ||
      JSON.stringify(latest(fresh)) !== JSON.stringify(latest(history)))
    throw new InputError('主人消息或会话已变化，未新增下载。请查看最新请求。');
  const prior = new Set(history.messages.map(m => m.id));
  const messages = fresh.messages.filter(m => prior.has(m.id));
  const checked = ownerRequest({ ...fresh, messages }, 'save', Date.now(), args);
  if (checked.key !== input.key || checked.sources[0] !== input.sources[0])
    throw new InputError('原请求或视频分享已变化，请重新确认。');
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
  if (videos.some((v) => v.bvid !== videos[0].bvid || v.cid !== videos[0].cid)) throw new InputError('有多个不同视频，请用 url 选中一个');
  return videos[0];
}
