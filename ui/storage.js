import { api, useRefreshOnShow, useView } from './api.js';
import { Btn, Card, ConfirmBtn, Entry, Field, Loading } from './components.js';
import { fmtBytes, fmtMs } from './helpers.js';
import { React, h, useEffect, useState } from './host.js';

// 语音识别：读写 ~/.dsh/asr.json（和 dsh-video-storyboard 共用）。key 只能写，不会读回来
function AsrCard({ toast }) {
  const st = useView('asr');
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (st.data) setF({ mode: st.data.mode === 'custom' ? 'custom' : 'siliconflow', baseUrl: st.data.mode === 'custom' ? st.data.baseUrl : '', model: st.data.mode === 'custom' ? st.data.model : '', key: '', start: (st.data.start ?? []).join('\n') }); }, [st.data]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value, ...(k === 'baseUrl' ? { key: '' } : {}) });
  const save = () => { setBusy(true); api.post('asrSave', { ...f, start: f.start.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) }).then(() => { toast('语音识别已保存'); st.reload(); }, (e) => toast(e.message, true)).finally(() => setBusy(false)); };
  const test = () => { setBusy(true); api.post('asrTest').then((r) => toast(`${r.ok ? '✓' : '✗'} ${r.message}${r.ms != null ? `（${fmtMs(r.ms)}）` : ''}`, !r.ok), (e) => toast(e.message, true)).finally(() => setBusy(false)); };
  const clear = () => api.post('asrClear').then(() => { toast('已清除（原文件改名成 asr.json.bak）'); st.reload(); }, (e) => toast(e.message, true));
  return h(Card, { title: '语音识别', desc: '没字幕的视频靠它出台词。登录 B站 后大多数视频有 AI 字幕，用不上它；没配也能看，只是没台词。配置存在 ~/.dsh/asr.json，和 dsh-video-storyboard 共用。' },
    h(Loading, { state: st }, (d) => f && h(React.Fragment, null,
      h('div', { className: d.configured ? 'be-ok' : 'be-faint' }, d.configured ? `✓ 现在用的是：${d.mode === 'siliconflow' ? '硅基流动' : d.baseUrl}（${d.model}）${d.start.length ? '，用到时自动启动' : ''}` : '还没配置'),
      h('div', { className: 'be-seg', role: 'group' }, [['siliconflow', '硅基流动（云端）'], ['custom', '本机或自建服务']].map(([k, l]) => h('button', { key: k, type: 'button', 'aria-pressed': f.mode === k, onClick: () => { if (k !== f.mode) setF({ ...f, mode: k, key: '' }); } }, l))),
      f.mode === 'siliconflow'
        ? h('div', { className: 'be-fields' },
          h(Field, { label: 'API Key', hint: `在 cloud.siliconflow.cn 注册后创建。模型是 FunAudioLLM/SenseVoiceSmall，中文效果好、速度快${d.mode === 'siliconflow' && d.hasKey ? '；已经填过，留空就保持不变' : ''}` },
            h('input', { className: 'be-input mono', type: 'password', autoComplete: 'off', value: f.key, placeholder: d.mode === 'siliconflow' && d.hasKey ? '（已填）' : 'sk-…', onChange: set('key') })))
        : h('div', { className: 'be-fields' },
          h(Field, { label: '服务地址', hint: 'OpenAI 兼容的转写接口，填到 /v1 为止，比如 http://127.0.0.1:8000/v1' }, h('input', { className: 'be-input mono', value: f.baseUrl, placeholder: 'http://127.0.0.1:8000/v1', onChange: set('baseUrl') })),
          h(Field, { label: '模型名', hint: '服务端认的模型名，比如 SenseVoiceSmall、whisper-1' }, h('input', { className: 'be-input mono', value: f.model, onChange: set('model') })),
          h(Field, { label: 'API Key', hint: '本机服务通常无需密钥。只有地址不变时，留空才会保留旧密钥。' }, h('input', { className: 'be-input mono', type: 'password', autoComplete: 'off', value: f.key, placeholder: d.hasKey && f.baseUrl === d.baseUrl ? '（已填）' : '可选', onChange: set('key') })),
          h(Field, { label: '用到时自动启动（可选）', hint: '启动服务的命令，一行一个参数（第一行是程序）。填了的话，有视频需要转写时才拉起，闲置 10 分钟后关掉', wide: true },
            h('textarea', { className: 'be-input mono', rows: 3, value: f.start, spellCheck: false, onChange: set('start'), style: { resize: 'vertical' } }))),
      h('div', { className: 'be-row' },
        h(Btn, { kind: 'primary', disabled: busy, onClick: save }, '保存'),
        d.configured && h(Btn, { disabled: busy, onClick: test }, '测试'),
        d.mode !== 'none' && h(ConfirmBtn, { label: '清除配置', confirmLabel: '确认清除？', onConfirm: clear })))));
}

function QueueCard({ toast, active }) {
  const st = useView('videoQueue');
  const rows = st.data?.items ?? [];
  useRefreshOnShow(active, st.reload);
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(st.reload, rows.length ? 2500 : 10000);
    return () => clearInterval(timer);
  }, [active, rows.length, st.reload]);
  return h(Loading, { state: st }, (d) => h(VideoList, { rows, capacity: d.capacity, toast, reload: st.reload }));
}

function VideoList({ rows, capacity, toast, reload }) {
  const cancel = (id) => api.post('cancelVideo', { id }).then((r) => {
    toast(r.cancelled ? '已请求取消，正在运行的分镜可能需要一些时间才能停止' : '任务已结束或正在停止');
    reload();
  }, (e) => toast(e.message, true));
  return h(Card, { title: '视频任务', aside: `${rows.length} / ${capacity}`,
    desc: '相同请求共享分镜。取消会同时结束这个任务的所有等待请求。' },
    rows.length ? rows.map((r) => h(Entry, {
      key: r.id, kind: [r.kind === 'zoom' ? '放大' : '观看', 'brand'], title: r.title, at: r.at,
      status: [{ waiting: '排队中', active: '处理中', stopping: '正在停止' }[r.status], ''],
      meta: [r.waiters > 1 && `${r.waiters} 个请求共用`],
      actions: r.status !== 'stopping' && h(ConfirmBtn, { label: '取消', confirmLabel: '确认取消？', onConfirm: () => cancel(r.id) }),
    })) : h('div', { className: 'be-faint' }, '当前没有排队或处理中的视频。'));
}

function CacheCard({ toast, active }) {
  const st = useView('cache');
  useRefreshOnShow(active, st.reload);
  const clear = (which, label) => api.post('clearCache', { which }).then((r) => { toast(`${label}：清掉 ${r.cleared.files} 个文件（${fmtBytes(r.cleared.bytes)}）`); st.reload(); }, (e) => toast(e.message, true));
  return h(Card, { title: '缓存和下载的视频' },
    h(Loading, { state: st }, (d) => {
      const c = d.cache;
      const row = (key, label, x, extra) => h(React.Fragment, { key },
        h('div', null, h('div', null, label), h('div', { className: 'be-faint' }, x.dir ? (x.error || `${x.files} 个缓存文件${extra ?? ''} · ${x.dir}`) : '默认位置（在下面「路径」里指定后可以在这里管理）')),
        h('div', { className: 'be-row', style: { justifyContent: 'flex-end' } },
          h('span', { className: 'v' }, x.dir ? fmtBytes(x.bytes) : '—'),
          x.dir && !x.error && x.files > 0 && h(ConfirmBtn, { label: '清理', confirmLabel: `清理 ${x.files} 个文件？`, onConfirm: () => clear(key, label) })));
      return h(React.Fragment, null,
        h('div', { className: 'be-kv' },
          row('results', '看过的结果', c.results, `，${c.cacheHours ? '保留 ' + c.cacheHours + ' 小时' : '已禁用'}，上限 ${c.resultCacheMb} MB`),
          row('storyboard', '分镜缓存', c.storyboard),
          row('media', '下载的视频', c.media, `，上限 ${fmtBytes(c.mediaMaxMb * 1048576)}`)),
        h('div', null, h(Btn, { onClick: () => api.post('openFolder', { which: 'data' }).then(() => toast('已在文件管理器里打开'), (e) => toast(e.message, true)) }, '打开数据文件夹')));
    }));
}

export { AsrCard, CacheCard, QueueCard, VideoList };
