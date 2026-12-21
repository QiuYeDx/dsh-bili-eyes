import { api, useRefreshOnShow, useView } from './api.js';
import { Btn, Card, ConfirmBtn, Loading, Seg } from './components.js';
import { when, fmtBytes, fmtMs } from './helpers.js';
import { h, useEffect, useRef, useState } from './host.js';

export function ArchiveLinks({ go, toast, directory }) {
  const [opening, setOpening] = useState(false);
  const open = async () => {
    setOpening(true);
    try { await api.post('archive', { operation: 'openFolder' }); }
    catch (e) { toast(e.message, true); }
    finally { setOpening(false); }
  };
  return h('div', { className: 'be-row' },
    go && h(Btn, { onClick: () => go('downloads') }, '全部下载记录'),
    directory !== '' && h(Btn, { disabled: opening, onClick: open }, '打开保存目录'));
}

export function Downloads({ toast, active, go }) {
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const st = useView('archive', { filter, query: query.trim(), offset });
  // 提交时解析分享可能要几秒。期间如切换筛选或翻页，只刷新当前的查询。
  const reload = useRef(st.reload);
  useEffect(() => { reload.current = st.reload; }, [st.reload]);
  useRefreshOnShow(active, st.reload);
  // 仅在收到新一页时校正空页。翻页发起时 st.data 还是上一页。
  useEffect(() => {
    if (st.data?.offset != null) setOffset(st.data.offset);
  }, [st.data]);
  useEffect(() => {
    if (!active || st.error || st.loading) return;
    const timer = setTimeout(st.reload, st.data?.busy ? 2000 : 10000);
    return () => clearTimeout(timer);
  }, [active, st.loading, st.error, st.data, st.reload]);
  return h(Loading, { state: st }, (data) => h(ArchiveCard, { data, toast, go, reload: () => reload.current(), active,
    history: { query, filter, setOffset, loading: st.loading,
      search: (q) => { setQuery(q); setOffset(0); }, select: (s) => { setFilter(s); setOffset(0); } } }));
}

function ClearHistory({ count, disabled, onConfirm }) {
  const [armed, setArmed] = useState(false);
  if (!armed) return h('button', { type: 'button', className: 'be-act danger', disabled,
    onClick: () => setArmed(true) }, '清空历史记录');
  return h('div', { className: 'be-clear-history', role: 'group', 'aria-label': '确认清空下载历史' },
    h('strong', null, '清空全部 ' + count + ' 条已结束的记录？'),
    h('div', null, '包括其他页和筛选外的记录。保留视频文件和进行中的任务。清空后无法恢复记录，再次下载可能生成新副本。'),
    h('div', { className: 'be-row' },
      h(Btn, { onClick: () => setArmed(false) }, '取消'),
      h(Btn, { kind: 'danger', disabled, onClick: () => { setArmed(false); onConfirm(); } }, '确认清空')));
}

export function ArchiveCard({ data, toast, go, reload, history, active }) {
  const [url, setUrl] = useState('');
  const [page, setPage] = useState('');
  const [pendingOperation, setPending] = useState('');
  const pending = !!pendingOperation;
  const run = async (operation, id) => {
    setPending(operation);
    try {
      const body = operation === 'save' ? { operation, url, page }
        : operation === 'clearHistory' ? { operation, revision: data.historyRevision } : { operation, id };
      const result = await api.post('archive', body);
      if (operation === 'save') { setUrl(''); setPage(''); }
      if (operation !== 'openFolder') toast(result.message);
      if (history && (operation === 'save' || operation === 'retry')) { history.search(''); history.select(''); }
    } catch (e) { toast(e.message, true); }
    finally { setPending(''); reload(); }
  };
  const copy = async (file) => {
    try { await navigator.clipboard.writeText(file); toast('已复制文件路径'); }
    catch { toast('请选中下方路径手动复制', true); }
  };
  const total = data.total ?? 0;
  const offset = data.offset ?? 0;
  return h(Card, { title: history ? '下载记录' : '保存到电脑',
    aside: h('div', { className: 'be-row' },
      h(ArchiveLinks, { go: history ? null : go, toast, directory: data.directory ?? '' }),
      h(Btn, { onClick: () => go('settings', 'archive') }, '保存设置')),
    desc: data.enabled ? '保存到 ' + data.directory + ' · 按日期归档' : '下载已关闭。可在保存设置里选择目录并启用。' },
    data.error && h('div', { className: 'be-err' }, data.error),
    data.external && h('div', { className: 'be-faint' }, '另一实例正在下载，请在发起下载的任务中心操作。'),
    data.enabled && !data.external && h('div', { className: 'be-row' },
      h('input', { className: 'be-input', style: { flex: '1 1 220px', minWidth: 0 }, placeholder: '粘贴 B 站视频链接、分享文字或 BV 号', 'aria-label': '视频地址',
        value: url, disabled: pending, onChange: (e) => setUrl(e.target.value) }),
      h('input', { className: 'be-input', style: { width: 100 }, type: 'number', min: 1, placeholder: '分 P 可选', 'aria-label': '分 P',
        value: page, disabled: pending, onChange: (e) => setPage(e.target.value) }),
      h(Btn, { kind: 'primary', disabled: pending || !url.trim(), onClick: () => run('save') }, pendingOperation === 'save' ? '处理中…' : '保存视频')),
    history && h('div', { className: 'be-tools' },
      h(Seg, { options: [['', '全部'], ['active', '进行中'], ['done', '已保存'], ['other', '未完成']],
        value: history.filter, onChange: history.select, label: '筛选下载状态', small: true }),
      h('input', { type: 'search', className: 'be-input', style: { flex: '1 1 185px' }, maxLength: 150,
        value: history.query, placeholder: '搜索标题、BV 号或任务号', 'aria-label': '搜索下载记录', onChange: (e) => history.search(e.target.value) }),
      h('button', { type: 'button', className: 'be-link', disabled: history.loading, onClick: reload }, '刷新')),
    history && !data.error && h('div', { className: 'be-task-top' },
      h('div', { className: 'be-faint', role: 'status' },
        total ? '共 ' + total + ' 条' + (total > 20 ? ' · 当前第 ' + (offset + 1) + '–' + (offset + data.items.length) + ' 条' : '')
          : history.query || history.filter ? '没有符合条件的下载记录' : '暂无下载记录，QQ 和本机的下载会显示在这里。'),
      active && data.historyCount > 0 && h(ClearHistory, {
        key: JSON.stringify([data.historyRevision, history.filter, history.query, offset]),
        count: data.historyCount, disabled: pending || data.external || history.loading,
        onConfirm: () => run('clearHistory') })),
    data.items.map((j) => h('section', { key: j.id, className: 'be-task be-download' },
      h('div', { className: 'be-task-top' },
        h('strong', null, j.title + (j.pages > 1 ? ' · P' + j.page + ' ' + j.part : '')),
        h('div', { className: 'be-row' },
          h('span', { className: 'be-badge ' + (j.active ? 'brand' : j.file ? 'ok' : '') }, j.label),
          j.active ? h(ConfirmBtn, { label: '取消', confirmLabel: '确认取消？', disabled: pending || data.external, onConfirm: () => run('cancel', j.id) })
            : j.file ? h('div', { className: 'be-row' },
              h(Btn, { disabled: pending, onClick: () => run('openFolder', j.id) }, '打开所在文件夹'),
              h(Btn, { onClick: () => copy(j.file) }, '复制路径'))
              : data.enabled && h(Btn, { disabled: pending || data.external, onClick: () => run('retry', j.id) }, '重试'),
          !j.active && h(ConfirmBtn, { label: '删除记录', confirmLabel: '只删记录，保留文件？', subtle: true,
            disabled: pending || data.external, onConfirm: () => run('removeHistory', j.id) }))),
      h('div', { className: 'be-faint' }, [when(j.at), j.source, j.height && j.height + 'p',
        j.bytes && fmtBytes(j.bytes), j.finishedAt && '耗时 ' + fmtMs(j.finishedAt - j.at), '#' + j.id.slice(0, 8),
        j.notice === 'requested' && '桥接已接收通知请求', j.notice === 'failed' && '私聊通知未确认'].filter(Boolean).join(' · ')),
      j.file && h('div', { className: 'be-download-path' }, j.file),
      j.error && h('div', { className: 'be-err' }, j.error))),
    history && (offset > 0 || total > 20) && h('div', { className: 'be-row' },
      h(Btn, { disabled: !offset || history.loading, onClick: () => history.setOffset(Math.max(0, offset - 20)) }, '上一页'),
      h(Btn, { disabled: offset + data.items.length >= total || history.loading, onClick: () => history.setOffset(offset + 20) }, '下一页')));
}
