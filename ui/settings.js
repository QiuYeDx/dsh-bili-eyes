import { AboutPage } from './about.js';
import { ArchiveLinks } from './archive.js';
import { useView } from './api.js';
import { Card, Loading } from './components.js';
import { ConfigGroups, GROUPS } from './forms.js';
import { React, h, useState } from './host.js';
import { SubPages } from './navigation.js';
import { AsrCard, CacheCard, QueueCard } from './storage.js';

// 分组只维护一个编辑入口。索引由服务端的字段描述生成，不展示配置值。
const destinations = [
  ['archive', '保存视频到电脑', 'settings', 'archive'],
  ['watch', '看视频', 'settings', 'watch'], ['limits', '限额与队列', 'settings', 'limits'],
  ['budget', '模型预算与单价', 'settings', 'budget'], ['paths', '缓存与存储路径', 'settings', 'storage'],
  ['asr', '语音识别', 'settings', 'asr'], ['ask', '群聊 · 谁叫的', 'watch', 'who'],
  ['surf', '冲浪偏好', 'surf', 'settings'], ['autosurf', '自己逛的时间表', 'surf', 'settings'],
  ['inbox', '收件箱与安静时段', 'inbox', 'settings'], ['gate', '门卫与 QQ 适配', 'inbox', 'settings'],
  ['guard', '守评论区', 'act', 'settings'], ['engine', '评论引擎', 'act', 'settings'],
  ['act', '主人与互动额度', 'act', 'settings'], ['perm', '操作权限表', 'act', 'settings'],
  ['emote', '评论表情', 'act', 'emotes'], ['sticker', '表情包', 'act', 'emotes'],
];

function SettingsIndex({ go }) {
  const st = useView('config');
  const [query, setQuery] = useState('');
  return h(Loading, { state: st }, (d) => {
    const word = query.toLowerCase().trim();
    const groups = destinations.flatMap(([group, label, tab, sub]) => {
      const fields = d.fields.filter((f) => f.group === group);
      const matches = fields.filter((f) => [f.label, f.key, f.hint].join(' ').toLowerCase().includes(word));
      if (word && !matches.length && !(label + group).toLowerCase().includes(word)) return [];
      const context = (matches.length ? matches : fields).slice(0, 2).map((f) => f.label).join('、');
      const jump = () => go(tab, sub, fields.length ? group : null);
      return [h('button', { key: group, type: 'button', className: 'be-setting-link', onClick: jump },
        h('span', null, h('b', null, label), h('small', null, context || '本机或云端转写、连接测试')), h('span', { 'aria-hidden': true }, '›'))];
    });
    return h(Card, { title: '查找设置', aside: groups.length + ' 个分组' },
      h('input', { className: 'be-input', type: 'search', placeholder: '搜索功能、配置项或字段名，例如“安静时段”或“FFmpeg”', value: query,
        'aria-label': '搜索全部设置', onChange: (e) => setQuery(e.target.value),
        onKeyDown: (e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && groups.length === 1) groups[0].props.onClick(); } }),
      groups.length ? h('div', { className: 'be-setting-grid' }, groups) : h('div', { className: 'be-faint' }, '没有匹配的设置，请换个关键词。'));
  });
}

const groupPanel = (groups, extra) => function Panel(props) { return h(React.Fragment, null, extra && h(extra, props), h(ConfigGroups, { groups, toast: props.toast, footer: true })); };
const SETTINGS_SUBS = [
  ['index', '全部设置', SettingsIndex],
  ['watch', '看视频', groupPanel([GROUPS[0]])],
  ['archive', '保存视频', groupPanel([['archive', '保存到电脑', '在下载记录页粘贴视频链接，或在 QQ 分享视频后说「帮我下载」。仅保存有权下载的内容。']], ArchiveLinks)],
  ['limits', '限额', groupPanel([GROUPS[1]], QueueCard)],
  ['budget', '模型预算', groupPanel([['budget', '预算与单价', '按本机日期统计。单圈预算涵盖挑选、探索、总结和自己逛的互动决策。费用按当前填写的单价回算。']])],
  ['storage', '存储', groupPanel([GROUPS[2]], CacheCard)],
  ['asr', '语音识别', AsrCard],
  ['about', '关于', AboutPage],
];
function SettingsPage({ toast, active, sub, setSub, go }) {
  return h(SubPages, { items: SETTINGS_SUBS, sub, setSub, active, props: { toast, go } });
}

export { SettingsPage };
