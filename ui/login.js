import { api } from './api.js';
import { Btn, Card, ConfirmBtn } from './components.js';
import { React, h, useEffect, useRef, useState } from './host.js';

// ── 登录 ─────────────────────────────────────────────────────────────────
function LoginCard({ login, onChange, toast }) {
  const [qr, setQr] = useState(null);         // {img, state}
  const [busy, setBusy] = useState(false);
  const timer = useRef(null);
  const stop = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  useEffect(() => stop, []);
  const poll = () => {
    timer.current = setTimeout(() => {
      api.post('loginPoll').then((r) => {
        if (r.state === 'ok') { stop(); setQr(null); toast(`登录成功：${r.login?.uname ?? ''}`); onChange(r.login); return; }
        setQr((q) => (q ? { ...q, state: r.state } : q));
        if (r.state === 'expired') stop(); else poll();
      }, (e) => { stop(); setQr((q) => (q ? { ...q, state: 'error', error: e.message } : q)); });
    }, 2000);
  };
  const start = () => {
    stop(); setBusy(true);
    api.post('loginStart').then((r) => { setQr({ img: r.qr, state: 'waiting' }); poll(); }, (e) => toast(e.message, true)).finally(() => setBusy(false));
  };
  const QR_TEXT = { waiting: '用 B站 App 扫码（建议用小号）', scanned: '已扫码，在手机上点「确认登录」', expired: '二维码过期了', error: '出错了' };
  const st = login.state;
  return h(Card, { title: 'B站登录', aside: st === 'ok' ? '已登录' : '' },
    st === 'ok'
      ? h(React.Fragment, null,
        h('div', { className: 'be-big' }, login.uname || '（没有昵称）'),
        h('div', { className: 'be-row' },
          login.vip && h('span', { className: 'be-badge pink' }, '大会员'),
          login.savedAt && h('span', { className: 'be-faint' }, `${login.savedAt.slice(0, 10)} 扫码`)))
      : h(React.Fragment, null,
        h('div', { className: 'be-big' }, { none: '没登录', expired: '登录已过期', unknown: '暂时查不到' }[st]),
        h('p', { className: 'be-desc' }, st === 'unknown' ? (login.error || 'B站接口暂时连不上') : '不登录也能看；登录后多出 AI 字幕、AI 总结和 1080P 放大。')),
    qr && h('div', { className: `be-qr${qr.state === 'expired' || qr.state === 'error' ? ' dim' : ''}` },
      h('img', { src: qr.img, alt: '登录二维码' }),
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0, flex: '1 1 160px' } },
        h('div', null, qr.state === 'waiting' || qr.state === 'scanned' ? h('span', { className: 'be-spin', style: { marginRight: 8 } }) : null, QR_TEXT[qr.state]),
        qr.error && h('div', { className: 'be-err' }, qr.error),
        h('div', { className: 'be-faint' }, '登录信息只存在本机，相当于账号密码，别外传。'),
        h('div', { className: 'be-row' },
          (qr.state === 'expired' || qr.state === 'error') && h(Btn, { kind: 'primary', onClick: start }, '重新生成'),
          h(Btn, { onClick: () => { stop(); setQr(null); } }, '取消')))),
    !qr && h('div', { className: 'be-row' },
      h(Btn, { kind: st === 'ok' ? undefined : 'primary', disabled: busy, onClick: start }, st === 'ok' ? '换个账号' : '扫码登录'),
      h(Btn, { onClick: () => api.post('refreshLogin').then((r) => { onChange(r.login); toast('已重新检查'); }, (e) => toast(e.message, true)) }, '重新检查'),
      st !== 'none' && h(ConfirmBtn, { label: '退出登录', confirmLabel: '确认退出？', onConfirm: () => api.post('logout').then((r) => { onChange(r.login); toast('已删除本机的登录信息'); }, (e) => toast(e.message, true)) })));
}

export { LoginCard };
