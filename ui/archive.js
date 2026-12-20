import { api } from './api.js';
import { Btn, Card, ConfirmBtn } from './components.js';
import { when } from './helpers.js';
import { h, useState } from './host.js';

export function ArchiveCard({ data, toast, go, reload }) {
  const [url, setUrl] = useState('');
  const [page, setPage] = useState('');
  const [pending, setPending] = useState(false);
  const [more, setMore] = useState(false);
  const run = async (operation, id) => {
    setPending(true);
    try {
      const result = await api.post('archive', operation === 'save' ? { operation, url, page } : { operation, id });
      if (operation === 'save') { setUrl(''); setPage(''); }
      toast(result.message);
    } catch (e) { toast(e.message, true); }
    finally { setPending(false); reload(); }
  };
  const copy = async (file) => {
    try { await navigator.clipboard.writeText(file); toast('已复制文件路径'); }
    catch { toast('请选中下方路径手动复制', true); }
  };
  return h(Card, { title: '保存到电脑', aside: h(Btn, { onClick: () => go('settings', 'archive') }, '保存设置'),
    desc: data.enabled ? '保存到 ' + data.directory + ' · 按日期归档，清缓存不会删除成品。' : '打开保存设置，选择目录并启用。支持本机链接和 QQ 主人指令。' },
    data.error && h('div', { className: 'be-err' }, data.error),
    data.external && h('div', { className: 'be-faint' }, '另一实例正在下载，请在发起下载的任务中心操作。'),
    data.enabled && !data.external && h('div', { className: 'be-row' },
      h('input', { className: 'be-input', style: { flex: '1 1 220px', minWidth: 0 }, placeholder: '粘贴 B 站视频链接、分享文字或 BV 号', 'aria-label': '视频地址',
        value: url, disabled: pending, onChange: (e) => setUrl(e.target.value) }),
      h('input', { className: 'be-input', style: { width: 100 }, type: 'number', min: 1, placeholder: '分 P 可选', 'aria-label': '分 P',
        value: page, disabled: pending, onChange: (e) => setPage(e.target.value) }),
      h(Btn, { kind: 'primary', disabled: pending || !url.trim(), onClick: () => run('save') }, pending ? '处理中…' : '保存视频')),
    data.items.slice(0, more ? 50 : 6).map((j) => h('section', { key: j.id, className: 'be-task', style: { overflowWrap: 'anywhere' } },
      h('div', { className: 'be-task-top' },
        h('strong', null, j.title + (j.pages > 1 ? ' · P' + j.page + ' ' + j.part : '')),
        h('div', { className: 'be-row' },
          h('span', { className: 'be-badge ' + (j.active ? 'brand' : j.file ? 'ok' : '') }, j.label),
          j.active ? h(ConfirmBtn, { label: '取消', confirmLabel: '确认取消？', disabled: pending || data.external, onConfirm: () => run('cancel', j.id) })
            : j.file ? h(Btn, { onClick: () => copy(j.file) }, '复制路径')
              : data.enabled && h(Btn, { disabled: pending || data.external, onClick: () => run('retry', j.id) }, '重试'))),
      h('div', { className: 'be-faint' }, ['#' + j.id.slice(0, 8), when(j.at), j.height && j.height + 'p',
        j.bytes && (j.bytes / 1048576).toFixed(1) + ' MiB', j.notice === 'requested' && '已交给私聊模型',
        j.notice === 'failed' && '未确认私聊通知已交接'].filter(Boolean).join(' · ')),
      j.file && h('div', { style: { userSelect: 'text' } }, j.file),
      j.error && h('div', { className: 'be-err' }, j.error))),
    data.items.length > 6 && h(Btn, { onClick: () => setMore(!more) }, more ? '收起' : '展开最近 ' + data.items.length + ' 条'));
}
