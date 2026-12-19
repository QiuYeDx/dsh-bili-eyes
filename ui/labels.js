const KIND = { look: ['看', 'brand'], zoom: ['放大', 'brand'], find: ['搜', ''], file: ['本机视频', 'pink'], feed: ['刷列表', ''], surf: ['逛一圈', 'pink'], comments: ['评论区', ''] };
const SOURCE = { tool: '她', ui: '设置页', plugin: '插件', auto: '自己逛', cli: '命令行', other: '' };

// 「谁叫的 · 依据」：小明 · 别人 · 发了链接
const ASKER_TEXT = { owner: '主人', friend: '熟人', other: '别人', unknown: '说不清' };
const HOW_TEXT = { trusted: '主人的会话', posted: '发了链接', replied: '引用回复', woke: '@ 了她', private: '私聊', none: '找不到是谁', nogate: '门卫认不出人' };
const askText = (a) => ['谁叫的：' + (a.who && a.asker !== 'owner' ? `${a.who}（${ASKER_TEXT[a.asker] ?? a.asker}）` : ASKER_TEXT[a.asker] ?? a.asker), HOW_TEXT[a.how] ?? a.how, a.group && `群 ${a.group}`].filter(Boolean).join(' · ');

const amount = (n) => Number(n ?? 0).toLocaleString('zh-CN');
function tokenLine(t) {
  return `${t.estimated ? '约 ' : ''}${amount(t.input ?? t.in)} 输入 · ${amount(t.cached)} 缓存读取 · ${amount(t.output ?? t.out)} 输出`;
}

const sourceNames = { surf: '手动冲浪', auto: '自己逛与决策', guard: '守评论区', inbox: '收件箱' };

const ENGINE_ACTION = { replied: ['回了', 'ok'], draft: ['起草了，等主人同意', 'brand'], notified: ['转告主人', 'pink'], skipped: ['跳过', ''], failed: ['没成功', 'bad'], manual: ['待人工处理', 'pink'], held: ['等会儿再处理', ''] };

const MODE_TONE = { off: '', asked: 'brand', approve: 'brand', auto: 'pink' };

export { ENGINE_ACTION, KIND, MODE_TONE, SOURCE, amount, askText, sourceNames, tokenLine };
