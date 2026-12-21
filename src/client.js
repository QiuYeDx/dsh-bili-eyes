// 由 ui/index.js 生成。请编辑 ui/ 后运行 npm run build:client。
window.__ModuleLoader__.load({ id: 'dsh-bili-eyes', factory: (require) => {
const module = { exports: {} };
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// ui/index.js
var index_exports = {};
__export(index_exports, {
  BiliEyes: () => BiliEyes,
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);

// ui/host.js
var React = require("react");
var Prim = {};
try {
  Prim = require("@deepseek-ai/dsh-client-ui-primitives");
} catch {
}
var { useState, useEffect, useCallback, useRef, useContext, createContext } = React;
var h = React.createElement;

// ui/api.js
var ROUTE = "/api/bili-eyes";
async function unwrap(r) {
  let j;
  try {
    j = await r.json();
  } catch {
    throw new Error(`接口没有返回 JSON（HTTP ${r.status}）：插件可能还没加载，彻底重启 DSH 试试`);
  }
  if (!j.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
var api = {
  get: (view) => fetch(`${ROUTE}?${new URLSearchParams({ view })}`, { credentials: "same-origin" }).then(unwrap),
  post: (action, body = {}) => fetch(ROUTE, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...body }) }).then(unwrap)
};
function useView(view, params = null) {
  const qs = new URLSearchParams({ view, ...Object.fromEntries(Object.entries(params ?? {}).filter(([, v]) => v !== "" && v != null).map(([k, v]) => [k, String(v)])) }).toString();
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const seq = useRef(0);
  const load = useCallback(() => {
    const n = seq.current += 1;
    setState((s) => ({ ...s, loading: true }));
    fetch(`${ROUTE}?${qs}`, { credentials: "same-origin" }).then(unwrap).then(
      (data) => {
        if (n === seq.current) setState({ loading: false, data, error: null });
      },
      (e) => {
        if (n === seq.current) setState((s) => ({ loading: false, data: s.data, error: e.message }));
      }
    );
  }, [qs]);
  useEffect(load, [load]);
  return { ...state, reload: load };
}
function useRefreshOnShow(active, reload) {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (active) reload();
  }, [active]);
}
function usePaged(view, params, step = 50) {
  const key = JSON.stringify(params);
  const [page, setPage] = useState({ key, limit: step });
  const limit = page.key === key ? page.limit : step;
  const st = useView(view, { ...params, limit });
  return { ...st, more: () => setPage({ key, limit: limit + step }) };
}

// ui/helpers.js
var fmtBytes = (n) => n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(1)} GB` : n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`;
var fmtDur = (s) => {
  s = Math.max(0, Math.round(Number(s) || 0));
  const hh = Math.floor(s / 3600);
  const m = Math.floor(s % 3600 / 60);
  const sec = s % 60;
  return hh ? `${hh}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
};
var fmtNum = (n) => n >= 1e8 ? `${(n / 1e8).toFixed(1)}亿` : n >= 1e4 ? `${(n / 1e4).toFixed(1)}万` : String(n ?? 0);
var fmtMs = (ms) => ms >= 6e4 ? `${Math.floor(ms / 6e4)} 分 ${Math.round(ms % 6e4 / 1e3)} 秒` : `${(ms / 1e3).toFixed(1)} 秒`;
var pad = (n) => String(n).padStart(2, "0");
function when(at) {
  const d = new Date(at);
  const now = /* @__PURE__ */ new Date();
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.toDateString() === now.toDateString()) return `今天 ${hm}`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `昨天 ${hm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
function parseTime(v) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const parts = s.split(/[:：]/).map(Number);
  if (parts.some((x) => !Number.isFinite(x))) return NaN;
  return parts.reduce((acc, x) => acc * 60 + x, 0);
}
var videoUrl = (e) => e.bvid ? `https://www.bilibili.com/video/${e.bvid}${e.page > 1 ? `?p=${e.page}` : ""}` : "";

// ui/components.js
function Btn({ kind, onClick, disabled, children, title }) {
  if (Prim.Button && kind !== "danger") {
    return h(Prim.Button, { variant: kind === "primary" ? void 0 : "outline", size: "sm", onClick, disabled, title }, children);
  }
  return h("button", { type: "button", className: `be-btn ${kind ?? ""}`, onClick, disabled, title }, children);
}
function ConfirmBtn({ label, confirmLabel, onConfirm, disabled, subtle }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return void 0;
    const t = setTimeout(() => setArmed(false), 3e3);
    return () => clearTimeout(t);
  }, [armed]);
  return h("button", {
    type: "button",
    className: `${subtle ? "be-act" : "be-btn"} danger${armed ? " armed" : ""}`,
    disabled,
    onClick: () => {
      if (armed) {
        setArmed(false);
        onConfirm();
      } else setArmed(true);
    }
  }, armed ? confirmLabel ?? "再点一次确认" : label);
}
function ActBtn({ kind, onClick, disabled, children }) {
  return h("button", { type: "button", className: `be-act ${kind ?? ""}`, onClick, disabled }, children);
}
function Entry({ kind, ctx, title, tag, status, at, children, quote, muted, error, meta, actions }) {
  const m = (meta ?? []).filter(Boolean);
  const acts = (Array.isArray(actions) ? actions : [actions]).filter(Boolean);
  const body = (Array.isArray(children) ? children : [children]).filter((x) => x != null && x !== false && x !== "");
  return h(
    "div",
    { className: "be-entry" },
    h(
      "div",
      { className: "be-eh" },
      kind && h("span", { className: `be-kind ${kind[1] ?? ""}` }, kind[0]),
      title,
      ctx,
      tag && h("span", { className: "be-tag" }, tag)
    ),
    h(
      "div",
      { className: "be-es" },
      status && h("span", { className: `be-st ${status[1] || "dim"}` }, status[0]),
      at && h("time", { title: new Date(at).toLocaleString() }, when(at))
    ),
    body.length > 0 && h("div", { className: `be-eb${muted ? " muted" : ""}` }, quote ? h("div", { className: "be-q" }, body) : body),
    error && h("div", { className: "be-enote" }, error),
    (m.length > 0 || acts.length > 0) && h(
      "div",
      { className: "be-ef" },
      m.length > 0 && h("div", { className: "be-meta" }, m.map((x, i) => h("span", { key: i }, x))),
      acts.length > 0 && h("div", { className: "be-acts" }, acts)
    )
  );
}
function Ctx({ text, url, cls = "be-ctx" }) {
  if (!text) return null;
  return url ? h("a", { className: cls, href: url, target: "_blank", rel: "noreferrer", title: text }, text) : h("span", { className: cls, title: text }, text);
}
var bv = (bvid) => `https://www.bilibili.com/video/${bvid}`;
function Card({ title, aside, desc, children, id }) {
  return h(
    "section",
    { className: "be-card", id },
    (title || aside) && h("div", { className: "be-card-h" }, title && h("h3", null, title), aside && h("span", null, aside)),
    desc && h("p", { className: "be-desc" }, desc),
    children
  );
}
function Field({ label, hint, wide, children }) {
  return h("div", { className: `be-field${wide ? " wide" : ""}` }, label && h("label", null, label), children, hint && h("small", null, hint));
}
function Loading({ state, children }) {
  if (state.error) return h("div", { className: "be-card" }, h("p", { className: "be-desc" }, `加载失败：${state.error}`), h("div", null, h(Btn, { onClick: state.reload }, "重试")));
  if (!state.data) return h("div", { className: "be-empty" }, "加载中…");
  return children(state.data);
}
function Meter({ label, used, max }) {
  const pct = max ? Math.min(100, Math.round(used / max * 100)) : 0;
  return h(
    "div",
    { className: "be-meter" },
    h("div", { className: "be-meter-top" }, h("span", null, label), h("b", null, `${used} / ${max}`)),
    h("div", { className: "be-bar", role: "progressbar", "aria-valuenow": used, "aria-valuemax": max }, h("i", { className: pct >= 90 ? "hot" : "", style: { width: `${pct}%` } }))
  );
}
var RANGES = [["1", "今天"], ["7", "7 天"], ["30", "30 天"], ["0", "全部"]];
function Seg({ options, value, onChange, small, label }) {
  return h(
    "div",
    { className: `be-seg${small ? " sm" : ""}`, role: "group", "aria-label": label },
    options.map(([v, l]) => h("button", { key: v, type: "button", "aria-pressed": value === v, onClick: () => onChange(v) }, l))
  );
}
function Pick({ options, value, onChange, label }) {
  return h("select", { className: "be-select sm", value, "aria-label": label, onChange: (e) => onChange(e.target.value) }, options.map(([v, l]) => h("option", { key: v, value: v }, l)));
}
function ListBox({ st, children, empty, unit = "条" }) {
  if (!st.data) return st.error ? h("div", { className: "be-no" }, `加载失败：${st.error}`) : h("div", { className: "be-empty" }, "加载中…");
  const { items, total } = st.data;
  if (!items.length) return h("div", { className: "be-empty" }, empty);
  return h(
    React.Fragment,
    null,
    h("div", { className: "be-scroll" }, h("div", { className: "be-hist" }, items.map(children))),
    h(
      "div",
      { className: "be-foot" },
      h("span", null, items.length < total ? `显示 ${items.length} / 共 ${total} ${unit}` : `共 ${total} ${unit}`),
      items.length < total && h(Btn, { disabled: st.loading, onClick: st.more }, st.loading ? "加载中…" : "加载更多")
    )
  );
}
function ScrollList({ items, children, empty }) {
  if (!items.length) return h("div", { className: "be-empty" }, empty);
  return h("div", { className: "be-scroll" }, h("div", { className: "be-hist" }, items.map(children)));
}
function Elapsed({ since }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  return h("span", { className: "be-faint" }, `已经 ${Math.floor((now - since) / 1e3)} 秒`);
}

// ui/about.js
function copyText(text) {
  const fallback = () => {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    if (!ok) throw new Error("复制失败");
  };
  return navigator.clipboard?.writeText ? navigator.clipboard.writeText(text).catch(fallback) : Promise.resolve().then(fallback);
}
var mdInline = (s) => s.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/).filter(Boolean).map((t, i) => {
  if (t.startsWith("**") && t.endsWith("**") && t.length > 4) return h("b", { key: i }, t.slice(2, -2));
  if (t.startsWith("`") && t.endsWith("`") && t.length > 2) return h("code", { key: i }, t.slice(1, -1));
  const m = t.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
  if (m && /^https?:/.test(m[2])) return h("a", { key: i, href: m[2], target: "_blank", rel: "noreferrer" }, m[1]);
  return t;
});
function Md({ lines }) {
  const out = [];
  let list = null;
  lines.forEach((l, i) => {
    if (/^\s*- /.test(l)) {
      if (!list) {
        list = [];
        out.push(h("ul", { key: i }, list));
      }
      list.push(h("li", { key: i }, mdInline(l.replace(/^\s*- /, ""))));
      return;
    }
    list = null;
    out.push(l.startsWith("### ") ? h("h4", { key: i }, l.slice(4)) : h("p", { key: i }, mdInline(l)));
  });
  return out;
}
function VersionBadge({ go }) {
  const st = useView("version");
  useEffect(() => {
    const f = () => st.reload();
    window.addEventListener("be-update", f);
    return () => window.removeEventListener("be-update", f);
  }, [st.reload]);
  const u = st.data?.update;
  if (!u) return null;
  return h(
    "button",
    { type: "button", className: `be-hver${u.newer ? " new" : ""}`, title: u.newer ? `当前 v${u.current}，npm 上有 v${u.latest}` : "关于、检查更新", onClick: () => go("settings", "about") },
    u.newer ? `v${u.current} · 有新版本 v${u.latest}` : `v${u.current}`
  );
}
var LINE = (label, value) => [h("dt", { key: `${label}-t` }, label), h("dd", { key: `${label}-d` }, value)];
var ext = (href, text) => h("a", { href, target: "_blank", rel: "noreferrer" }, text);
var verNewer = (a, b) => {
  const p = (v) => String(v).split("-")[0].split(".").map(Number);
  const x = p(a);
  const y = p(b);
  for (let i = 0; i < 3; i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
function AboutPage({ toast, active }) {
  const st = useView("about");
  useRefreshOnShow(active, st.reload);
  const [up, setUp] = useState(null);
  const [busy, setBusy] = useState(false);
  const check = (quiet) => {
    setBusy(true);
    api.post("checkUpdate").then((r) => {
      setUp(r.update);
      window.dispatchEvent(new Event("be-update"));
      if (!quiet) toast(r.update.error || (r.update.newer ? `有新版本 v${r.update.latest}` : "已经是最新版本"), Boolean(r.update.error));
    }, (e) => {
      if (!quiet) toast(e.message, true);
    }).finally(() => setBusy(false));
  };
  useEffect(() => {
    if (st.data?.update.stale && !up && !busy) check(true);
  }, [st.data]);
  const copy = (text, what) => copyText(text).then(() => toast(`已复制${what}`), () => toast("复制失败，请手动选中复制", true));
  return h(Loading, { state: st }, (d) => {
    const u = up ?? d.update;
    const local = d.install.kind === "local";
    const cmd = `dsh plugin --profile desktop add ${d.name}@latest`;
    const date = (t) => new Date(t).toLocaleDateString();
    const status = busy ? h("div", { className: "be-row be-faint" }, h("span", { className: "be-spin" }), "正在检查 npm 上的最新版本…") : u.error ? h("div", { className: "be-no" }, u.error, u.latest ? `（上次查到的最新是 v${u.latest}）` : "") : u.newer ? h(
      "div",
      { className: "be-up" },
      h("div", null, h("b", null, `有新版本 v${u.latest}`), u.publishedAt ? `，${date(u.publishedAt)} 发布。` : "。", ext(`${d.repo}/releases`, "看看更新了什么")),
      local ? h("div", null, "这份是从源码目录装的：在插件目录里 ", h("code", null, "git pull"), " 再 ", h("code", null, "npm ci"), "，然后彻底重启 DSH。") : h(
        React.Fragment,
        null,
        h("div", null, "在 DSH「设置 → 插件」里更新，或者在终端运行："),
        h("div", { className: "be-cmd" }, h("code", null, cmd), h(ActBtn, { onClick: () => copy(cmd, "命令") }, "复制")),
        h("div", { className: "be-faint" }, "装完彻底重启 DSH。接了 dsh-qq 的，新版本加了工具时「收件箱 → 设置 → 门卫」会提示再点一次「一键适配」。")
      )
    ) : u.latest ? h("div", { className: "be-ok" }, `✓ 已经是最新版本${verNewer(d.version, u.latest) ? `（比 npm 上的 v${u.latest} 还新，是还没发布的开发版）` : ""}`) : h("div", { className: "be-faint" }, "还没检查过更新");
    return h(
      React.Fragment,
      null,
      h(
        Card,
        { title: "版本和更新" },
        h(
          "dl",
          { className: "be-akv" },
          LINE("当前版本", `v${d.version}`),
          LINE("npm 最新", u.latest ? `v${u.latest}${u.publishedAt ? `（${date(u.publishedAt)} 发布）` : ""}` : "—"),
          LINE("安装方式", local ? "源码目录（link:），改了代码重启 DSH 生效" : "npm 包"),
          LINE("插件目录", h("span", { className: "be-faint" }, d.install.dir)),
          LINE("Node", d.node)
        ),
        status,
        h(
          "div",
          { className: "be-row" },
          h(Btn, { onClick: () => check(false), disabled: busy }, busy ? "检查中…" : "检查更新"),
          u.checkedAt > 0 && h("span", { className: "be-faint" }, `上次检查：${when(u.checkedAt)}`)
        )
      ),
      h(
        "div",
        { className: "be-grid" },
        h(
          Card,
          { title: "作者和项目" },
          h(
            "dl",
            { className: "be-akv" },
            LINE("作者", ext(d.authorUrl, d.author)),
            LINE("开源仓库", ext(d.repo, d.repo.replace(/^https:\/\//, ""))),
            LINE("npm", ext(d.npm, d.name)),
            LINE("更新记录", h(React.Fragment, null, ext(`${d.repo}/blob/main/CHANGELOG.md`, "CHANGELOG"), " · ", ext(`${d.repo}/releases`, "Releases"))),
            LINE("问题反馈", ext(d.bugs, "GitHub Issues")),
            LINE("许可证", d.license)
          )
        ),
        h(
          Card,
          { title: "QQ 交流群", desc: "用法交流、问题反馈、新版本消息都在群里。QQ 里搜群号就能加。" },
          h("div", { className: "be-qq" }, h("b", null, d.qqGroup), h(Btn, { onClick: () => copy(d.qqGroup, "群号") }, "复制群号"))
        )
      ),
      d.changelog.length > 0 && h(
        Card,
        { title: "这个版本更新了什么", aside: ext(`${d.repo}/blob/main/CHANGELOG.md`, "全部更新记录") },
        d.changelog.map((c) => h(
          "div",
          { key: c.version || "next", className: "be-md" },
          h("div", { className: "be-mdv" }, c.version ? `v${c.version}` : "还没发布的改动", h("span", null, c.version ? c.date : "源码目录里有、npm 上还没有")),
          h(Md, { lines: c.lines })
        ))
      )
    );
  });
}

// ui/labels.js
var KIND = { look: ["看", "brand"], zoom: ["放大", "brand"], find: ["搜", ""], file: ["本机视频", "pink"], feed: ["刷列表", ""], surf: ["逛一圈", "pink"], comments: ["评论区", ""] };
var SOURCE = { tool: "她", ui: "设置页", plugin: "插件", auto: "自己逛", cli: "命令行", other: "" };
var ASKER_TEXT = { owner: "主人", friend: "熟人", other: "别人", unknown: "说不清" };
var HOW_TEXT = { trusted: "主人的会话", posted: "发了链接", replied: "引用回复", woke: "@ 了她", private: "私聊", none: "找不到是谁", nogate: "门卫认不出人" };
var askText = (a) => ["谁叫的：" + (a.who && a.asker !== "owner" ? `${a.who}（${ASKER_TEXT[a.asker] ?? a.asker}）` : ASKER_TEXT[a.asker] ?? a.asker), HOW_TEXT[a.how] ?? a.how, a.group && `群 ${a.group}`].filter(Boolean).join(" · ");
var amount = (n) => Number(n ?? 0).toLocaleString("zh-CN");
function tokenLine(t) {
  return `${t.estimated ? "约 " : ""}${amount(t.input ?? t.in)} 输入 · ${amount(t.cached)} 缓存读取 · ${amount(t.output ?? t.out)} 输出`;
}
var sourceNames = { surf: "手动冲浪", auto: "自己逛与决策", guard: "守评论区", inbox: "收件箱" };
var ENGINE_ACTION = { replied: ["回了", "ok"], draft: ["起草了，等主人同意", "brand"], notified: ["转告主人", "pink"], skipped: ["跳过", ""], failed: ["没成功", "bad"], manual: ["待人工处理", "pink"], held: ["等会儿再处理", ""] };
var MODE_TONE = { off: "", asked: "brand", approve: "brand", auto: "pink" };

// ui/billing.js
var money = (n) => n == null ? "—" : "¥" + n.toLocaleString("zh-CN", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
var ratio = (n, total) => total ? (100 * n / total).toFixed(1) + "%" : "—";
function Trend({ rows }) {
  const [metric, setMetric] = useState("tokens");
  const [date, setDate] = useState("");
  const focus = rows.find(([k]) => k === date) ?? rows.at(-1);
  const value = (r) => metric === "cost" ? r.cost : r.input + r.output;
  const max = Math.max(1e-8, ...rows.map(([, r]) => value(r) ?? 0));
  const detail = ([k, r]) => k.slice(5) + " · " + amount(r.input + r.output) + " Token · " + (r.cost == null ? r.calls ? "未定价" : "暂无调用" : money(r.cost) + (r.unpriced ? "（部分）" : ""));
  return h(
    Card,
    { title: "每日趋势", aside: h(Seg, { options: [["tokens", "Token"], ["cost", "费用"]], value: metric, onChange: setMetric, small: true, label: "趋势指标" }) },
    h("div", { className: "be-trend-value" }, detail(focus)),
    h("div", { className: "be-bars" }, rows.map(([k, r]) => h(
      "button",
      {
        key: k,
        type: "button",
        "aria-label": detail([k, r]),
        "aria-pressed": k === focus[0],
        onFocus: () => setDate(k),
        onClick: () => setDate(k),
        onMouseEnter: () => setDate(k)
      },
      h("i", { style: { height: value(r) ? Math.max(2, 100 * value(r) / max) + "%" : "0" } })
    ))),
    h("div", { className: "be-model-row be-faint" }, h("span", null, rows[0][0].slice(5)), h("span", null, "今天"))
  );
}
function Breakdown({ data }) {
  const [mode, setMode] = useState("source");
  const rows = mode === "model" ? [...data.models] : mode === "day" ? [...data.daily].reverse() : Object.entries(data.sources);
  const label = { model: "模型", day: "日期", source: "来源" }[mode];
  if (mode !== "day") rows.sort((a, b) => b[1].input + b[1].output - (a[1].input + a[1].output));
  return h(
    Card,
    { title: "费用明细", aside: h(Seg, { options: [["source", "按来源"], ["model", "按模型"], ["day", "按日期"]], value: mode, onChange: setMode, small: true, label: "费用分组" }) },
    h(
      "div",
      { className: "be-bill-scroll", tabIndex: 0, "aria-label": "费用明细表" },
      h(
        "table",
        { className: "be-bill-table" },
        h("thead", null, h("tr", null, [label, "调用", "输入", "缓存读取", "输出", "异常", "费用估算"].map((key) => h("th", { key, scope: "col" }, key)))),
        h("tbody", null, rows.map(([key, r]) => h(
          "tr",
          { key },
          h("th", { scope: "row" }, mode === "source" && sourceNames[key] || key),
          h("td", null, amount(r.calls)),
          h("td", null, amount(r.input)),
          h("td", null, amount(r.cached)),
          h("td", null, amount(r.output)),
          h("td", null, amount(r.errors)),
          h("td", null, r.cost == null && r.calls ? "未定价" : money(r.cost), r.cost != null && r.unpriced > 0 && " *")
        )))
      )
    ),
    h("span", { className: "be-faint" }, "缓存读取已包含在输入中。费用按当前单价回算，缓存写入按普通输入计价。", data.unpriced > 0 && " * 仅含已定价部分。")
  );
}
function Billing({ active, go }) {
  const st = useView("billing");
  useRefreshOnShow(active, st.reload);
  const [period, setPeriod] = useState("7");
  return h(Loading, { state: st }, ({ report }) => {
    if (report.error) return h(Card, { title: "模型用量" }, h("div", { className: "be-err" }, report.error), h(Btn, { onClick: st.reload }, "重试"));
    const d = report.periods.find((p) => p.days === Number(period));
    const today = report.periods[0];
    const stat = (name, value) => h("div", null, h("span", { className: "be-faint" }, name), h("b", null, value));
    return h(
      React.Fragment,
      null,
      h(
        Card,
        { title: "用量与费用", aside: h(Seg, { options: RANGES.slice(0, 3), value: period, onChange: setPeriod, small: true, label: "统计周期" }) },
        h(
          "div",
          { className: "be-usage-grid be-fees" },
          stat(d.unpriced && d.cost != null ? "已定价部分" : "费用估算", money(d.cost)),
          stat("总 Token", amount(d.total)),
          stat("模型调用", amount(d.calls) + " 次"),
          stat("缓存读取占输入", ratio(d.cached, d.input))
        ),
        report.warning && h("div", { className: "be-err" }, report.warning),
        d.unpriced > 0 && h("div", { className: "be-unpriced" }, `${d.unpriced} 次调用未纳入估算 · 缺少单价的模型：${d.unpricedModels.join("、")}`),
        h(
          "div",
          { className: "be-tools" },
          h("span", { className: "be-faint" }, "仅含插件直接调用，不含主会话、附件和语音识别。", d.estimated > 0 && ` ${d.estimated} 次用量含估算值。`),
          h("span", { className: "sp" }),
          h("button", { type: "button", className: "be-link", onClick: st.reload }, "刷新"),
          h("button", { type: "button", className: "be-link", onClick: () => go("settings", "budget", "budget") }, "设置预算与单价")
        )
      ),
      (report.dailyTokens > 0 || report.autoSurfDailyTokens > 0) && h(
        Card,
        { title: "今日预算" },
        report.dailyTokens > 0 && h(Meter, { label: "插件总用量", used: today.total, max: report.dailyTokens }),
        report.autoSurfDailyTokens > 0 && h(Meter, { label: "自己逛", used: today.auto, max: report.autoSurfDailyTokens })
      ),
      d.calls ? h(React.Fragment, null, d.days > 1 && h(Trend, { key: period, rows: d.daily }), h(Breakdown, { data: d })) : h(Card, { title: "暂无模型调用", desc: "这个周期还没有用量记录。冲浪、守评论区或收件箱调用模型后，明细会显示在这里。" })
    );
  });
}

// ui/navigation.js
function SubNav({ items, value, onChange }) {
  return h("nav", { className: "be-sub", "aria-label": "分区" }, items.map(([id, label, n]) => h("button", { key: id, type: "button", "aria-current": value === id ? "page" : void 0, onClick: () => onChange(id) }, label, n ? h("span", { className: "be-n" }, n > 99 ? "99+" : n) : null)));
}
var GroupsCtx = createContext(null);
function JumpTo({ groups, active, barRef }) {
  const [cur, setCur] = useState(groups[0][0]);
  useEffect(() => {
    if (!active) return void 0;
    let raf = 0;
    const spy = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const line = (barRef.current?.getBoundingClientRect().bottom ?? 0) + 24;
        let hit = groups[0][0];
        for (const [g] of groups) {
          const el = document.getElementById(`be-g-${g}`);
          if (el && el.getBoundingClientRect().top <= line) hit = g;
        }
        setCur(hit);
      });
    };
    spy();
    document.addEventListener("scroll", spy, true);
    window.addEventListener("resize", spy);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("scroll", spy, true);
      window.removeEventListener("resize", spy);
    };
  }, [active, groups.map((g) => g[0]).join()]);
  const go = (g) => {
    setCur(g);
    document.getElementById(`be-g-${g}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return h(
    "label",
    { className: "be-jump" },
    "跳到",
    h("select", { value: cur, onChange: (e) => go(e.target.value), "aria-label": "跳到这一页的设置分组" }, groups.map(([g, l]) => h("option", { key: g, value: g }, l)))
  );
}
function SubPages({ items, sub, setSub, active, props }) {
  const ids = items.map((x) => x[0]);
  const cur = ids.includes(sub) ? sub : ids[0];
  const [seen, setSeen] = useState(() => /* @__PURE__ */ new Set([cur]));
  useEffect(() => {
    if (!seen.has(cur)) setSeen(/* @__PURE__ */ new Set([...seen, cur]));
  }, [cur]);
  const [toc, setToc] = useState({});
  const regs = useRef({});
  const regFor = (id) => {
    if (!regs.current[id]) regs.current[id] = (list) => setToc((t) => ({ ...t, [id]: list }));
    return regs.current[id];
  };
  const barRef = useRef(null);
  useEffect(() => {
    if (!active) return;
    const nav = barRef.current?.querySelector(".be-sub");
    const current = nav?.querySelector("[aria-current=page]");
    if (!current) return;
    const a = nav.getBoundingClientRect(), b = current.getBoundingClientRect();
    if (b.right > a.right || b.left < a.left) nav.scrollLeft += b.left - a.left - 3;
  }, [cur, active]);
  const [under, setUnder] = useState(false);
  useEffect(() => {
    if (!active) return void 0;
    let raf = 0;
    const check = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const bar = barRef.current;
        const page = bar && [...bar.parentElement.children].find((c) => c !== bar && !c.hidden);
        setUnder(Boolean(page) && page.getBoundingClientRect().top < bar.getBoundingClientRect().bottom - 1);
      });
    };
    check();
    document.addEventListener("scroll", check, true);
    window.addEventListener("resize", check);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("scroll", check, true);
      window.removeEventListener("resize", check);
    };
  }, [active, cur]);
  return h(
    React.Fragment,
    null,
    h(
      "div",
      { className: `be-subbar${under ? " under" : ""}`, ref: barRef },
      h(SubNav, { items: items.map(([id, label, , n]) => [id, label, n]), value: cur, onChange: setSub }),
      toc[cur] && h(JumpTo, { key: cur, groups: toc[cur], active, barRef })
    ),
    items.map(([id, , Comp]) => (seen.has(id) || id === cur) && h(
      "div",
      { key: id, className: "be-page", hidden: id !== cur },
      h(GroupsCtx.Provider, { value: regFor(id) }, h(Comp, { ...props, active: active && id === cur }))
    ))
  );
}

// ui/forms.js
var GROUPS = [
  ["watch", "看视频", "怎么看：多长的视频看完整、分镜图几张、带哪些信息。"],
  ["limits", "限额与缓存", "防止刷屏把 B站接口和本机算力用光；缓存让同一个视频再看几乎不花时间。"],
  ["paths", "路径", "缓存和下载默认放在系统盘；C 盘紧张时换到别的盘。"]
];
function PathField({ field, value, onChange }) {
  const [check, setCheck] = useState(null);
  const doCheck = () => {
    const p = String(value ?? "").trim();
    const req = field.type === "exe" ? api.post("checkTool", { kind: field.exe === "yt-dlp" ? "ytdlp" : "ffmpeg", path: p }) : api.post("checkPath", { path: p });
    req.then(setCheck, (e) => setCheck({ ok: false, error: e.message }));
  };
  return h(
    Field,
    { label: field.label, hint: field.hint, wide: true },
    h(
      "div",
      { className: "be-row" },
      h("input", { className: "be-input mono be-grow", value: value ?? "", spellCheck: false, placeholder: field.type === "exe" ? `留空 = 在 PATH 上找 ${field.exe}` : "留空 = 默认位置", onChange: (e) => {
        onChange(e.target.value);
        setCheck(null);
      } }),
      h(Btn, { disabled: field.type === "dir" && !String(value ?? "").trim(), onClick: doCheck }, "检查")
    ),
    check && h("div", { className: check.ok ? "be-ok" : "be-no" }, check.ok ? check.version ? `✓ ${check.version}` : check.existed ? "✓ 可以写入" : "✓ 可以写入（文件夹已新建）" : `✗ ${check.error}`)
  );
}
function OwnerField({ fld, value, onChange, hint }) {
  const [who, setWho] = useState(null);
  const check = () => api.post("ownerLookup", { mid: value }).then((r) => setWho({ ok: Boolean(r.owner.name), name: r.owner.name || "没查到这个 UID" }), (e) => setWho({ ok: false, name: e.message }));
  return h(
    Field,
    { label: fld.label, hint, wide: true },
    h(
      "div",
      { className: "be-row" },
      h("input", { className: "be-input mono be-grow", inputMode: "numeric", value: value || "", placeholder: "主人的 B站 UID（个人空间网址里那串数字）", onChange: (e) => {
        const t = e.target.value.replace(/\D/g, "");
        onChange(t ? Number(t) : 0);
        setWho(null);
      } }),
      h(Btn, { disabled: !value, onClick: check }, "核对")
    ),
    who && h("div", { className: who.ok ? "be-ok" : "be-no" }, who.ok ? `✓ ${who.name}` : `✗ ${who.name}`)
  );
}
function FieldInput({ fld, value, def, onChange }) {
  const changed = value !== def;
  const defText = def === "" ? "空" : fld.scale ? def / fld.scale : def;
  const hint = [fld.hint, changed && fld.type === "int" ? `默认 ${defText}${fld.unit ?? ""}` : ""].filter(Boolean).join("；");
  if (fld.type === "bool") {
    return h(
      "div",
      { className: "be-field" },
      h("label", { className: "be-switch" }, h("input", { type: "checkbox", role: "switch", checked: Boolean(value), onChange: (e) => onChange(e.target.checked) }), fld.label),
      fld.hint && h("small", null, fld.hint)
    );
  }
  if (fld.type === "dir" || fld.type === "exe") return h(PathField, { field: fld, value, onChange });
  if (fld.key === "ownerMid") return h(OwnerField, { fld, value, onChange, hint: fld.hint });
  if (fld.type === "multi") {
    const set = new Set(String(value ?? "").split(",").filter(Boolean));
    const flip = (k) => {
      const n = new Set(set);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      onChange(fld.options.map(([o]) => o).filter((o) => n.has(o)).join(","));
    };
    return h(
      Field,
      { label: fld.label, hint: fld.hint, wide: true },
      h("div", { className: "be-row" }, fld.options.map(([k, l]) => h("label", { key: k, className: "be-switch" }, h("input", { type: "checkbox", checked: set.has(k), onChange: () => flip(k) }), l)))
    );
  }
  if (fld.type === "enum") {
    return h(
      Field,
      { label: fld.label, hint },
      h("select", { className: "be-select", value, onChange: (e) => onChange(e.target.value) }, fld.options.map(([v, l]) => h("option", { key: v, value: v }, l)))
    );
  }
  if (fld.type === "text") {
    const props = { className: `be-input${fld.multiline ? "" : " mono"}`, value: value ?? "", maxLength: fld.max, spellCheck: false, onChange: (e) => onChange(e.target.value) };
    return h(
      Field,
      { label: fld.label, hint: fld.hint, wide: fld.multiline || fld.max > 60 },
      fld.multiline ? h("textarea", { ...props, rows: 3, style: { resize: "vertical" } }) : h("input", props)
    );
  }
  return h(
    Field,
    { label: fld.label, hint },
    h(
      "div",
      { className: "be-unit" },
      h("input", {
        className: "be-input",
        type: "number",
        step: 1,
        value: value === "" ? "" : (fld.scale ? value / fld.scale : value) ?? "",
        min: fld.scale ? fld.min / fld.scale : fld.min,
        max: fld.scale ? fld.max / fld.scale : fld.max,
        onChange: (e) => onChange(e.target.value === "" ? "" : Math.round(Number(e.target.value) * (fld.scale || 1)))
      }),
      fld.unit && h("span", null, fld.unit)
    )
  );
}
var PERM_COLS = [["own", "自己人", "主人和「其他自己人」"], ["home", "主人评论区", "在自己人的投稿下回别人"], ["out", "外面的人", "别人的视频和楼里"]];
var PERM_PRESETS = [
  ["only-own", "只和自己人", { own: "auto", home: "off", out: "off", all: "off" }],
  ["own-free", "别人先问", { own: "auto", home: "approve", out: "approve", all: "approve" }],
  ["all-ask", "都先问", { own: "approve", home: "approve", out: "approve", all: "approve" }],
  ["all-auto", "都直接做", { own: "auto", home: "auto", out: "auto", all: "auto" }],
  ["all-off", "全关", { own: "off", home: "off", out: "off", all: "off" }]
];
var PERM_LEVELS = [["off", "关", "不做"], ["asked", "主人开口才做", "主人要、或点了审批卡片才做，不起草"], ["approve", "先问主人", "起草，等主人同意再发"], ["auto", "直接做", "额度内直接发"]];
var PERM_ROW_NOTE = {
  like: "聊天里她自己决定；自己逛开了「看情况点赞 / 收藏」",
  comment: "聊天里；自己逛开了「看情况自己评论」",
  reply: "聊天里；收件箱、守评论区交给插件回时",
  follow: "只在聊天里；取关最多先问，外面的只限看过的",
  dm: "聊天里；自己逛推荐选了「B站私信主人」",
  post: "聊天里；自己逛开了「偶尔发条动态」"
};
function PermTable({ fields, draft, saved, onChange }) {
  if (!fields.length) return h("div", { className: "be-err" }, "插件已经更新，但 DSH 里跑的还是旧版本，权限表要重启 DSH 才能用。");
  const rows = [];
  for (const f of fields) {
    let r = rows.find((x) => x.row === f.row);
    if (!r) {
      r = { row: f.row, label: f.label.split(" · ")[0], cells: {} };
      rows.push(r);
    }
    r.cells[f.col] = f;
  }
  const lv = (f) => h("select", {
    className: `be-lv lv-${draft[f.key]}${draft[f.key] !== saved[f.key] ? " changed" : ""}`,
    value: draft[f.key],
    "aria-label": f.label,
    onChange: (e) => onChange({ [f.key]: e.target.value })
  }, f.options.map(([v, l]) => h("option", { key: v, value: v }, l)));
  const current = PERM_PRESETS.find(([, , p]) => fields.every((f) => draft[f.key] === p[f.col]));
  const usePreset = (id) => {
    const p = PERM_PRESETS.find((x) => x[0] === id)[2];
    onChange(Object.fromEntries(fields.map((f) => [f.key, p[f.col]])));
  };
  return h(
    "div",
    { className: "be-pm" },
    h(
      "div",
      { className: "be-pm-bar" },
      h("span", null, "预设"),
      h(Seg, { options: PERM_PRESETS.map(([id, l]) => [id, l]), value: current?.[0] ?? "", onChange: usePreset, small: true, label: "权限预设" }),
      !current && h("span", { className: "be-faint" }, "自定义")
    ),
    h(
      "div",
      { className: "be-pm-grid", role: "table", "aria-label": "权限表" },
      h("div", { className: "hd", role: "columnheader" }),
      PERM_COLS.map(([c, l, hint]) => h("div", { key: c, className: "hd", role: "columnheader", title: hint }, l)),
      rows.map((r, i) => h(
        "div",
        { key: r.row, className: `be-pm-row${i === 0 ? " first" : ""}`, role: "row" },
        h("div", { className: "be-pm-op", role: "rowheader" }, r.label, PERM_ROW_NOTE[r.row] && h("small", null, PERM_ROW_NOTE[r.row])),
        r.cells.all ? h(
          "div",
          { className: "be-pm-cell span", role: "cell" },
          h("span", { className: "be-pm-aud" }, "所有人"),
          h("div", { className: "be-pm-one" }, lv(r.cells.all)),
          h("span", { className: "be-pm-note" }, "公开发，不分对象")
        ) : PERM_COLS.map(([c, l]) => r.cells[c] ? h("div", { key: c, className: "be-pm-cell", role: "cell" }, h("span", { className: "be-pm-aud" }, l), lv(r.cells[c])) : h("div", { key: c, className: "be-pm-cell empty", role: "cell", "aria-hidden": true }))
      ))
    ),
    h("dl", { className: "be-pm-legend" }, PERM_LEVELS.map(([k, l, d]) => h("div", { key: k }, h("dt", { className: `lv-${k}` }, l), h("dd", null, d))))
  );
}
var ASK_COLS = [["owner", "主人", "主人 QQ 发的或叫的；主人私聊、DSH 本机窗口也算"], ["friend", "熟人", "下面「熟人的 QQ」里的人"], ["other", "别人", "其他群友、别人的私聊"], ["unknown", "说不清", "找不到是谁叫的，或者门卫认不出人"]];
var ASK_LEVELS = [["full", "看", "照常看：分镜图、台词、热评"], ["brief", "只看简介", "标题、简介、AI 总结、热评，不出分镜；逛就快速逛一圈"], ["off", "不看", "不看，告诉她一句为什么"]];
var ASK_ROW_NOTE = { look: "含放大看", surf: "bili_surf" };
function AskTable({ fields, presets, draft, saved, onChange }) {
  if (!fields.length) return h("div", { className: "be-err" }, "插件已经更新，但 DSH 里跑的还是旧版本，这张表要重启 DSH 才能用。");
  const rows = [];
  for (const f of fields) {
    let r = rows.find((x) => x.row === f.row);
    if (!r) {
      r = { row: f.row, label: f.label.split(" · ")[0], cells: {} };
      rows.push(r);
    }
    r.cells[f.col] = f;
  }
  const lv = (f) => h("select", {
    className: `be-lv lv-${draft[f.key]}${draft[f.key] !== saved[f.key] ? " changed" : ""}`,
    value: draft[f.key],
    "aria-label": f.label,
    onChange: (e) => onChange({ [f.key]: e.target.value })
  }, f.options.map(([v, l]) => h("option", { key: v, value: v }, l)));
  const current = presets.find(([, , p]) => fields.every((f) => draft[f.key] === p[f.col]));
  const usePreset = (id) => {
    const p = presets.find((x) => x[0] === id)[2];
    onChange(Object.fromEntries(fields.map((f) => [f.key, p[f.col]])));
  };
  return h(
    "div",
    { className: "be-pm" },
    h(
      "div",
      { className: "be-pm-bar" },
      h("span", null, "预设"),
      h(Seg, { options: presets.map(([id, l]) => [id, l]), value: current?.[0] ?? "", onChange: usePreset, small: true, label: "谁叫的预设" }),
      !current && h("span", { className: "be-faint" }, "自定义")
    ),
    h(
      "div",
      { className: "be-pm-grid c4", role: "table", "aria-label": "谁叫的" },
      h("div", { className: "hd", role: "columnheader" }),
      ASK_COLS.map(([c, l, hint]) => h("div", { key: c, className: "hd", role: "columnheader", title: hint }, l)),
      rows.map((r, i) => h(
        "div",
        { key: r.row, className: `be-pm-row${i === 0 ? " first" : ""}`, role: "row" },
        h("div", { className: "be-pm-op", role: "rowheader" }, r.label, ASK_ROW_NOTE[r.row] && h("small", null, ASK_ROW_NOTE[r.row])),
        ASK_COLS.map(([c, l]) => h("div", { key: c, className: "be-pm-cell", role: "cell" }, h("span", { className: "be-pm-aud" }, l), r.cells[c] && lv(r.cells[c])))
      ))
    ),
    h("dl", { className: "be-pm-legend" }, ASK_LEVELS.map(([k, l, d]) => h("div", { key: k }, h("dt", { className: `lv-${k}` }, l), h("dd", null, d))))
  );
}
function GroupPresetsField({ fld, value, presets, onChange }) {
  const parse = (v) => String(v ?? "").split(/[\n,，]+/).map((x) => x.trim().match(/^(\d*)\s*[:：]\s*([a-z]+)$/)).filter(Boolean).map((m) => ({ gid: m[1], preset: m[2] }));
  const [rows, setRows] = useState(() => parse(value));
  const out = (list) => list.filter((r) => /^\d{5,12}$/.test(r.gid)).map((r) => `${r.gid}:${r.preset}`).join("\n");
  useEffect(() => {
    if (out(rows) !== String(value ?? "")) setRows(parse(value));
  }, [value]);
  const set = (list) => {
    setRows(list);
    onChange(out(list));
  };
  const bad = rows.some((r) => r.gid && !/^\d{5,12}$/.test(r.gid));
  return h(
    Field,
    { label: fld.label, hint: fld.hint, wide: true },
    h(
      "div",
      { className: "be-gp" },
      rows.map((r, i) => h(
        "div",
        { key: i, className: "be-gp-row" },
        h("input", { className: "be-input mono", inputMode: "numeric", value: r.gid, placeholder: "群号", "aria-label": "群号", onChange: (e) => set(rows.map((x, j) => j === i ? { ...x, gid: e.target.value.replace(/\D/g, "").slice(0, 12) } : x)) }),
        h("select", { className: "be-select", value: r.preset, "aria-label": "预设", onChange: (e) => set(rows.map((x, j) => j === i ? { ...x, preset: e.target.value } : x)) }, presets.map(([id, l]) => h("option", { key: id, value: id }, l))),
        h("button", { type: "button", className: "be-link", onClick: () => set(rows.filter((_, j) => j !== i)) }, "删掉")
      )),
      h("div", null, h(Btn, { onClick: () => setRows([...rows, { gid: "", preset: presets[1]?.[0] ?? "all" }]) }, "加一个群")),
      bad && h("div", { className: "be-no" }, "群号是 5~12 位数字")
    )
  );
}
function ConfigGroups({ groups, toast, actions = {}, footer = false, onSaved, render = {}, savedText, footerText }) {
  const st = useView("config");
  const report = useContext(GroupsCtx);
  const toc = groups.length > 1 ? groups.map(([g, l]) => [g, l]) : null;
  useEffect(() => {
    report?.(toc);
    return () => report?.(null);
  }, [report, toc && toc.map((x) => x.join(":")).join("|")]);
  const [draft, setDraft] = useState(null);
  const [saved, setSaved] = useState(null);
  const [invalid, setInvalid] = useState([]);
  useEffect(() => {
    if (st.data) {
      setDraft(st.data.config);
      setSaved(st.data.config);
      setInvalid(st.data.invalid ?? []);
    }
  }, [st.data]);
  return h(Loading, { state: st }, (d) => {
    if (!draft || !saved) return null;
    const mergeSaved = (r, group) => {
      setDraft((cur) => {
        const next = { ...r.config };
        for (const fld of d.fields) {
          const k = fld.key;
          if (cur[k] !== draft[k] || fld.group !== group && cur[k] !== saved[k]) next[k] = cur[k];
        }
        return next;
      });
      setSaved(r.config);
      setInvalid(r.invalid ?? []);
    };
    const restartHint = (group, r) => group === "watch" && r.config.commentsTool !== d.activeCommentsTool ? "评论工具名已保存，重启 DSH 后生效" : "";
    const save = (group, label) => {
      const patch = {};
      for (const fld of d.fields.filter((x) => x.group === group)) patch[fld.key] = draft[fld.key];
      api.post("saveConfig", { config: patch }).then((r) => {
        mergeSaved(r, group);
        toast(restartHint(group, r) || (savedText?.(group, label) ?? `${label}已保存，马上生效`));
        onSaved?.(r.config, group);
      }, (e) => toast(e.message, true));
    };
    const reset = (group) => api.post("resetConfig", { group }).then((r) => {
      mergeSaved(r, group);
      toast(restartHint(group, r) || (savedText ? `已恢复默认。${savedText(group, "")}` : "已恢复默认"));
      onSaved?.(r.config, group);
    }, (e) => toast(e.message, true));
    return h(
      React.Fragment,
      null,
      groups.map(([group, label, desc]) => {
        const list = d.fields.filter((x) => x.group === group);
        const dirty = list.some((x) => draft[x.key] !== saved[x.key]);
        const bad = invalid.filter((x) => list.some((f) => f.key === x.key) && draft[x.key] === saved[x.key]);
        return h(
          Card,
          { key: group, id: `be-g-${group}`, title: label, desc, aside: dirty ? "有未保存的修改" : "" },
          render[group] ? render[group]({ list, draft, saved, d, set: (patch) => setDraft({ ...draft, ...patch }) }) : group === "perm" ? h(PermTable, { fields: list, draft, saved, onChange: (patch) => setDraft({ ...draft, ...patch }) }) : group === "ask" ? h(
            React.Fragment,
            null,
            h(AskTable, { fields: list.filter((x) => x.row), presets: d.askPresets ?? [], draft, saved, onChange: (patch) => setDraft({ ...draft, ...patch }) }),
            h("div", { className: "be-fields" }, list.filter((x) => !x.row).map((fld) => fld.key === "askGroups" ? h(GroupPresetsField, { key: fld.key, fld, value: draft[fld.key], presets: d.askPresets ?? [], onChange: (v) => setDraft({ ...draft, [fld.key]: v }) }) : h(FieldInput, { key: fld.key, fld, value: draft[fld.key], def: d.defaults[fld.key], onChange: (v) => setDraft({ ...draft, [fld.key]: v }) })))
          ) : h("div", { className: "be-fields" }, list.map((fld) => h(FieldInput, { key: fld.key, fld, value: draft[fld.key], def: d.defaults[fld.key], onChange: (v) => setDraft({ ...draft, [fld.key]: v }) }))),
          bad.length > 0 && h("div", { className: "be-warn" }, `配置文件里有超出范围的值（可能是手改过）：${bad.map((x) => x.error).join("；")}。不影响保存别的设置；改到范围内再保存这一组就行。`),
          h(
            "div",
            { className: "be-row" },
            h(Btn, { kind: "primary", disabled: !dirty, onClick: () => save(group, label) }, "保存"),
            h(Btn, { onClick: () => reset(group) }, "恢复默认"),
            actions[group]?.(saved)
          )
        );
      }),
      footer && h("div", { className: "be-faint" }, `${footerText ?? (groups.some(([g]) => g === "watch") ? "评论工具名重启 DSH 后生效，其他设置保存后生效。" : "保存后立即生效，不用重启 DSH。")}配置文件：${d.configFile}（只记和默认值不同的项）`)
    );
  });
}

// ui/inbox.js
var IN_KIND = { reply: ["回复", "brand"], at: ["@", "pink"], dm: ["私信", "ok"] };
var IN_STATUS = { new: ["新", "brand"], notified: ["已转达", ""], done: ["处理完", "ok"], ignored: ["忽略", ""] };
function InboxMessages({ toast, active }) {
  const [f, setF] = useState({ status: "open", days: "0" });
  const st = usePaged("inbox", f);
  useRefreshOnShow(active, st.reload);
  const [busy, setBusy] = useState(false);
  const check = () => {
    setBusy(true);
    api.post("inboxCheck").then((r) => {
      toast(r.error ? r.checked ? `新消息 ${r.added} 条，部分未完成：${r.error}` : `没查成：${r.error}` : r.baseline ? "第一次查：已记下现在的位置，之后的新消息才算" : `查完了：新消息 ${r.added} 条，转达 ${r.delivered} 条${r.handled ? `，评论引擎处理了 ${r.handled} 条` : ""}`, Boolean(r.error));
      st.reload();
    }, (e) => toast(e.message, true)).finally(() => setBusy(false));
  };
  const mark = (ids, status) => api.post("inboxMark", { ids, status }).then(() => st.reload(), (e) => toast(e.message, true));
  const d = st.data;
  return h(
    Card,
    { title: "消息", aside: d ? d.lastCheck ? `上次查：${when(d.lastCheck)}` : "还没查过" : "", desc: "回复我的、@ 我的、私信。后台先看未读数，有变化才拉列表。评论交给谁处理看「设置」里的「别人回复 / @ 她的评论」：交给评论引擎时插件自己判断、回复，结果写在每条下面；私信照旧交给门卫转达。" },
    d && h(
      "div",
      { className: "be-row" },
      h("span", { className: `be-badge ${d.on ? "ok" : ""}` }, d.on ? "后台在查" : "后台没开"),
      h("span", { className: `be-badge ${d.gate ? "ok" : ""}` }, d.gate ? "门卫已接上" : "没接门卫：只在这里显示"),
      d.reports > 0 && h("span", { className: "be-badge" }, `${d.reports} 条评论通知待转达`),
      d.scans > 0 && h("span", { className: "be-badge" }, `${d.scans} 个来源正在续读`),
      d.lastError && h("span", { className: "be-err" }, `上次出错：${d.lastError}`)
    ),
    h(
      "div",
      { className: "be-tools" },
      h(Seg, { options: [["open", `待处理${d ? ` ${d.open}` : ""}`], ["", "全部"]], value: f.status, onChange: (v) => setF({ ...f, status: v }), small: true, label: "状态" }),
      h(Seg, { options: RANGES, value: f.days, onChange: (v) => setF({ ...f, days: v }), small: true, label: "时间范围" }),
      h("span", { className: "sp" }),
      h(Btn, { kind: "primary", disabled: busy, onClick: check }, busy ? "查着呢…" : "现在查一次")
    ),
    h(ListBox, { st, empty: f.status === "open" ? "没有待处理的消息。" : d?.started ? "这段时间没有消息。" : "还没查过：点「现在查一次」先记下现在的位置。" }, (x) => {
      const [kl, kc] = IN_KIND[x.kind] ?? [x.kind, ""];
      const [sl, sc] = x.status === "notified" && x.engine ? ["待处理", "brand"] : IN_STATUS[x.status] ?? [x.status, ""];
      const open = x.status === "new" || x.status === "notified";
      return h(
        Entry,
        {
          key: x.id,
          kind: [kl, kc],
          title: h("span", { className: "be-et", style: { fontSize: 13 } }, x.user.name || `UID ${x.user.mid}`),
          tag: x.owner && "主人",
          status: [sl, sc],
          at: x.at,
          meta: [x.where?.title && (x.where.uri ? h("a", { href: x.where.uri, target: "_blank", rel: "noreferrer" }, `《${x.where.title}》`) : `《${x.where.title}》`)],
          actions: open && [h(ActBtn, { key: "d", kind: "primary", onClick: () => mark([x.id], "done") }, "处理完"), h(ActBtn, { key: "i", onClick: () => mark([x.id], "ignored") }, "忽略")]
        },
        x.text,
        x.mine && h("div", { className: "be-faint be-1l", title: x.mine }, `回的是我说的：${x.mine}`),
        x.engine && h(EngineNote, { e: x.engine })
      );
    })
  );
}
function EngineNote({ e }) {
  const [l, c] = ENGINE_ACTION[e.action] ?? [e.action, ""];
  return h(
    "div",
    { className: "be-faint", style: { display: "flex", gap: 6, flexWrap: "wrap", alignItems: "baseline" } },
    h("span", { className: `be-st ${c || "dim"}` }, `她：${l}`),
    e.reply && e.action !== "skipped" ? h("span", { style: { color: "var(--t2)" } }, `「${e.reply}」`) : null,
    e.why ? h("span", null, e.why) : null
  );
}
var INBOX_OTHERS = {
  wake: "叫醒她自己处理，会经门卫告诉你",
  notify: "插件看一眼，转告你",
  engine: "插件按权限表回",
  log: "只记下来，不叫醒她，也不告诉你"
};
var INBOX_REPORT = { auto: "回了的会告诉你", all: "处理完都会告诉你", none: "处理完不说（要你处理的照样说）" };
function inboxSummary(c) {
  if (!c.inboxOn) return ["后台查收件箱关着：不查新消息，也不转达；她用 bili_inbox 也看不到新的。"];
  const relay = c.inboxNotifyPerHour > 0;
  const owner = relay ? "叫醒她，经门卫告诉你" : "只记下来（转达次数是 0）";
  let others = INBOX_OTHERS[c.inboxReplyMode] ?? c.inboxReplyMode;
  if (!relay && (c.inboxReplyMode === "wake" || c.inboxReplyMode === "notify")) others = "只记下来（选的是「" + (c.inboxReplyMode === "wake" ? "叫醒她" : "只告诉主人") + "」，但转达次数是 0）";
  else if (c.inboxReplyMode === "engine") others += relay ? `，${INBOX_REPORT[c.inboxReport] ?? ""}` : "，处理完不说（转达次数是 0）";
  else if (c.inboxReplyMode === "notify") others += `，${INBOX_REPORT[c.inboxReport] ?? ""}`;
  const lines = [
    `主人的回复 / @ / 私信 → ${owner}`,
    `别人回复 / @ 她 → ${others}`,
    `别人的私信 → ${c.inboxDm ? "只记下来" : "不查"}`,
    relay ? `每小时最多转达 ${c.inboxNotifyPerHour} 次（守评论区共用）` : "一律不转达：消息都留在收件箱里，她用 bili_inbox 看"
  ];
  if (c.inboxQuiet) lines.push(`${c.inboxQuiet} 安静时段：${{ hold: "照查，先攒着，结束再处理", skip: "不查", normal: "照常" }[c.inboxQuietMode] ?? ""}`);
  if (c.gateMode === "builtin" && relay) lines.push("门卫是内置的：没处转达，要转达的也先留在收件箱");
  return lines;
}
function InboxSettings({ toast }) {
  return h(ConfigGroups, {
    render: { inbox: ({ list, draft, d, set }) => h(
      React.Fragment,
      null,
      h("div", { className: "be-summary", role: "note" }, h("b", null, "现在会这样："), h("ul", null, inboxSummary(draft).map((x) => h("li", { key: x }, x)))),
      h("div", { className: "be-fields" }, list.map((fld) => h(FieldInput, { key: fld.key, fld, value: draft[fld.key], def: d.defaults[fld.key], onChange: (v) => set({ [fld.key]: v }) })))
    ) },
    groups: [["inbox", "收件箱", "多久看一次、安静时段怎么办、别人回复她的评论交给谁处理、每小时最多打扰几次。评论交给评论引擎时，怎么回的规矩在「互动 → 设置」的「怎么回」里。"], ["gate", "门卫", "告诉插件「这个会话是不是主人本人」「主人说过什么」，并把收件箱的新消息和推荐转达到 QQ。用 dsh-qq 桥接的，选「dsh-qq」填桥接目录就行；别的桥接按 docs/门卫协议.md 接；都没有时用内置门卫（按会话的 agentPreset 和工作目录判断，本机会话「先问主人」时弹 DSH 审批卡片）。"]],
    toast,
    footer: true,
    actions: { gate: (saved) => h(
      React.Fragment,
      null,
      saved.gateMode !== "builtin" && h(Btn, { onClick: () => api.post("gateTest").then((r) => toast(`门卫正常（${fmtMs(r.ms)}）：${r.label}`), (e) => toast(e.message, true)) }, "测试门卫"),
      saved.qqBridgeDir && h(DshQq, { toast })
    ) }
  });
}
function InboxPage({ toast, active, sub, setSub }) {
  return h(SubPages, { items: [["messages", "消息", InboxMessages], ["settings", "设置", InboxSettings]], sub, setSub, active, props: { toast } });
}
var PATCH_TEXT = { patched: "已打", original: "没打", unknown: "桥接版本变了，认不出" };
function DshQq({ toast }) {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const check = () => api.post("dshqqCheck").then(setSt, (e) => toast(e.message, true));
  useEffect(() => {
    check();
  }, []);
  const patch = (revert) => {
    setBusy(true);
    api.post("dshqqPatch", { revert }).then((r) => {
      toast(`${r.steps.map((x) => x.text).join("；")}。改完要在桥接控制中心重启桥接`, r.steps.some((x) => x.result === "fail"));
      check();
    }, (e) => toast(e.message, true)).finally(() => setBusy(false));
  };
  if (!st) return null;
  const p = st.patches;
  const all = p?.ok && !p.whitelist.missing.length && !p.whitelist.obsolete?.length && p.card === "patched" && p.errors === "patched" && p.archiveWait !== "original";
  return h(
    "div",
    { style: { width: "100%", display: "flex", flexDirection: "column", gap: 6, marginTop: 6 } },
    h("div", { className: st.check.ok ? "be-ok" : "be-no" }, st.check.ok ? `✓ dsh-qq 桥接连得上（主人 QQ ${st.check.ownerQQ}，${st.check.sessions} 个会话）` : `✗ ${st.check.problems.join("；")}`),
    p?.ok ? h("div", { className: "be-faint" }, `补丁：工具白名单${p.whitelist.obsolete?.length ? "需更新工具名" : p.whitelist.missing.length ? `缺 ${p.whitelist.missing.length} 个` : "已加"} · 分享卡片${PATCH_TEXT[p.card]} · 偶发报错不发群里${PATCH_TEXT[p.errors]}`) : h("div", { className: "be-no" }, p?.error ?? ""),
    p?.ok && h("div", { className: "be-faint" }, "等待期间的下载通知：" + (PATCH_TEXT[p.archiveWait] ?? "此桥接版本未适配")),
    p?.ok && h(
      "div",
      { className: "be-row" },
      !all && h(Btn, { kind: "primary", disabled: busy, onClick: () => patch(false) }, "一键适配"),
      h(ConfirmBtn, { label: "还原补丁", confirmLabel: "确认还原？", disabled: busy, onConfirm: () => patch(true) }),
      h("span", { className: "be-faint" }, "会改桥接的源码（先备份成 .bak-bili-eyes），改完要重启桥接")
    )
  );
}

// ui/emotes.js
var EMO_CODE = /\[[^[\]\s]{1,24}\]/g;
var emoImg = (url) => `${ROUTE}?${new URLSearchParams({ view: "img", url })}`;
var stickerImg = (id) => `${ROUTE}?${new URLSearchParams({ view: "img", src: "sticker", id: String(id) })}`;
var splitPicks = (s) => String(s ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
var pkgIds = (s) => new Set(String(s ?? "").split(/[,，\s]+/).map(Number).filter((n) => n > 0));
var SAVED_EMOTE = "表情已保存，马上生效：她下一句话起就看到新的表情列表。";
var emoMapPromise = null;
function useEmoMap() {
  const [map, setMap] = useState(null);
  useEffect(() => {
    if (!emoMapPromise) {
      emoMapPromise = api.get("emotes").then((d) => {
        const m = /* @__PURE__ */ new Map();
        for (const p of d.packages ?? []) for (const e of p.emotes) if (e.url) m.set(e.text, { url: e.url, size: e.size });
        return m;
      }, () => /* @__PURE__ */ new Map());
    }
    let alive = true;
    emoMapPromise.then((m) => {
      if (alive) setMap(m);
    });
    return () => {
      alive = false;
    };
  }, []);
  return map;
}
function EmoteText({ text }) {
  const map = useEmoMap();
  const s = String(text ?? "");
  if (!map || !map.size || !s.includes("[")) return s;
  const out = [];
  let last = 0;
  for (const m of s.matchAll(EMO_CODE)) {
    const e = map.get(m[0]);
    if (!e) continue;
    if (m.index > last) out.push(s.slice(last, m.index));
    out.push(h("img", { key: m.index, className: `be-emi${e.size >= 2 ? " big" : ""}`, src: emoImg(e.url), alt: m[0], title: m[0] }));
    last = m.index + m[0].length;
  }
  if (!out.length) return s;
  if (last < s.length) out.push(s.slice(last));
  return h(React.Fragment, null, out);
}
function EmotePackages({ e, draft, set, toast, onData }) {
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  const on = pkgIds(draft.emotePkgs);
  const picks = splitPicks(draft.emotePicks);
  const pickSet = new Set(picks);
  const flipPkg = (id) => {
    const n = new Set(on);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    set({ emotePkgs: [...n].sort((a, b) => a - b).join(",") });
  };
  const flipPick = (t) => set({ emotePicks: (pickSet.has(t) ? picks.filter((x) => x !== t) : [...picks, t]).join("\n") });
  const refresh = () => {
    setBusy(true);
    api.post("emoteRefresh").then((r) => {
      onData(r);
      toast(`刷新好了：${r.packages.length} 个表情系列${r.packages.some((p) => p.fresh) ? "，有新的（默认关着）" : ""}`);
    }, (er) => toast(er.message, true)).finally(() => setBusy(false));
  };
  const listed = e.packages.length ? e.packages.filter((p) => on.has(p.id)).reduce((n, p) => n + p.emotes.filter((x) => pickSet.has(x.text)).length, 0) : picks.length;
  return h(
    "div",
    { className: "be-field wide" },
    h("label", null, "表情系列"),
    h(
      "div",
      { className: "be-row", style: { marginBottom: 8 } },
      h(Btn, { disabled: busy, onClick: refresh }, busy ? "拉取中…" : "刷新表情包"),
      h("span", { className: "be-faint" }, e.at ? `上次刷新：${when(e.at)}` : "还没拉过"),
      e.error && h("span", { className: "be-err" }, `上次出错：${e.error}`)
    ),
    !e.packages.length ? h("div", { className: "be-empty" }, "还没拉过这个账号的表情面板：先在「概览」扫码登录 B站，再点「刷新表情包」。没拉到之前，她只用默认的常用表情：", h("div", { style: { marginTop: 6, color: "var(--t2)" } }, picks.join(" "))) : h("div", { className: "be-emo-pkgs" }, e.packages.map((p) => {
      const n = p.emotes.filter((x) => pickSet.has(x.text)).length;
      const isOpen = open === p.id;
      return h(
        "div",
        { key: p.id, className: "be-emo-pkg" },
        h(
          "div",
          { className: "be-emo-ph" },
          h(
            "label",
            { className: "be-switch" },
            h("input", { type: "checkbox", role: "switch", checked: on.has(p.id), onChange: () => flipPkg(p.id) }),
            p.text,
            p.fresh && h("span", { className: "be-badge brand" }, "新")
          ),
          h("span", { className: "be-meta" }, `${p.emotes.length} 个 · ${p.kind === "text" ? "文字" : p.size >= 2 ? "大图" : "小图"} · 常用 ${n} 个`),
          h(ActBtn, { onClick: () => setOpen(isOpen ? null : p.id) }, isOpen ? "收起" : "展开")
        ),
        isOpen && h("div", { className: "be-emo-grid" }, p.emotes.map((x) => h("button", {
          key: x.text,
          type: "button",
          className: `be-emo${pickSet.has(x.text) ? " on" : ""}${x.size >= 2 ? " big" : ""}`,
          title: `${x.text}${pickSet.has(x.text) ? "（常用）" : ""}`,
          "aria-pressed": pickSet.has(x.text),
          onClick: () => flipPick(x.text)
        }, x.url ? h("img", { src: emoImg(x.url), alt: x.text, loading: "lazy" }) : x.text)))
      );
    })),
    h("small", null, `开着的系列她都能用；点「展开」标的「常用」会写进她的说明里（现在 ${listed} 个${listed > 40 ? "，太多了：她挑不过来，也占说明的字数，建议 40 个以内" : ""}）。关掉的系列，她用了也会被去掉。刷新后新出现的系列默认关着。`)
  );
}
function StickerCard({ e, toast, onData }) {
  const [form, setForm] = useState({ name: "", when: "", file: null });
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const upload = () => {
    if (!form.file) return toast("先选一张图", true);
    if (form.file.size > 2 * 1024 * 1024) return toast("图片最大 2 MB", true);
    setBusy(true);
    const rd = new FileReader();
    rd.onload = () => {
      fetch(`${ROUTE}?upload=sticker`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "stickerAdd", name: form.name, when: form.when, data: String(rd.result) }) }).then(unwrap).then((r) => {
        onData(r);
        setForm({ name: "", when: "", file: null });
        if (fileRef.current) fileRef.current.value = "";
        toast("加好了，她下一句话起就能用");
      }, (er) => toast(er.message, true)).finally(() => setBusy(false));
    };
    rd.onerror = () => {
      setBusy(false);
      toast("读不了这个文件", true);
    };
    rd.readAsDataURL(form.file);
  };
  const post = (action, body, msg) => api.post(action, body).then((r) => {
    onData(r);
    setEditing(null);
    if (msg) toast(msg);
  }, (er) => toast(er.message, true));
  return h(
    Card,
    { title: "我的表情包", aside: `${e.stickers.length} / 30 张 · 今天带了 ${e.stickerToday} 条`, desc: "她发顶层评论时可以带一张（要先在上面打开「评论可以带表情包」；回复别人时 B站 不让带图）。她看不到图，只能靠名字和「什么时候用」来挑，写清楚一点。第一次用到时才上传到 B站。" },
    e.stickerPausedUntil > 0 && h(
      "div",
      { className: "be-row" },
      h("span", { className: "be-err" }, `表情包停用到 ${when(e.stickerPausedUntil)}：${e.stickerPauseReason}`),
      h(Btn, { onClick: () => post("stickerResume", {}, "表情包恢复了") }, "现在恢复")
    ),
    h(ScrollList, { items: e.stickers, empty: "还没有表情包。" }, (x) => h(
      "div",
      { key: x.id, className: "be-entry" },
      editing?.id === x.id ? h(
        "div",
        { className: "be-stk" },
        h("img", { src: stickerImg(x.id), alt: x.name }),
        h(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: 8, flex: 1, minWidth: 0 } },
          h("input", { className: "be-input", value: editing.name, maxLength: 8, placeholder: "名字（8 字内）", "aria-label": "名字", onChange: (ev) => setEditing({ ...editing, name: ev.target.value }) }),
          h("input", { className: "be-input", value: editing.when, maxLength: 30, placeholder: "什么时候用（30 字内）", "aria-label": "什么时候用", onChange: (ev) => setEditing({ ...editing, when: ev.target.value }) }),
          h("div", { className: "be-row" }, h(Btn, { kind: "primary", onClick: () => post("stickerUpdate", editing, "改好了，她下一句话起就看到新的名字和说明") }, "保存"), h(Btn, { onClick: () => setEditing(null) }, "取消"))
        )
      ) : h(
        "div",
        { className: "be-stk" },
        h("img", { src: stickerImg(x.id), alt: x.name, loading: "lazy" }),
        h(
          "div",
          { style: { flex: 1, minWidth: 0 } },
          h("div", { className: "be-et" }, x.name),
          h("div", { className: "be-faint" }, x.when || "（没写什么时候用）"),
          h("div", { className: "be-faint", style: { fontSize: 12 } }, [`${x.width}×${x.height}`, fmtBytes(x.bytes), x.uploaded ? "已传到 B站" : "还没用过"].join(" · "))
        ),
        h(
          "div",
          { className: "be-row", style: { flex: "none" } },
          h(ActBtn, { onClick: () => setEditing({ id: x.id, name: x.name, when: x.when }) }, "改"),
          h(ConfirmBtn, { subtle: true, label: "删", confirmLabel: "确认删？", onConfirm: () => post("stickerRemove", { id: x.id }, "删了") })
        )
      )
    )),
    e.stickers.length < 30 && h(
      "div",
      { className: "be-fields", style: { marginTop: 12 } },
      h(Field, { label: "图片", hint: "png / jpg / gif / webp，2 MB 以内" }, h("input", { ref: fileRef, type: "file", accept: "image/png,image/jpeg,image/gif,image/webp", onChange: (ev) => setForm({ ...form, file: ev.target.files?.[0] ?? null }) })),
      h(Field, { label: "名字", hint: "8 字以内，她用这个名字来点它" }, h("input", { className: "be-input", value: form.name, maxLength: 8, placeholder: "比如：无语", onChange: (ev) => setForm({ ...form, name: ev.target.value }) })),
      h(Field, { label: "什么时候用", hint: "30 字以内", wide: true }, h("input", { className: "be-input", value: form.when, maxLength: 30, placeholder: "比如：看到离谱操作时", onChange: (ev) => setForm({ ...form, when: ev.target.value }) })),
      h("div", { className: "be-row" }, h(Btn, { kind: "primary", disabled: busy || !form.file || !form.name.trim(), onClick: upload }, busy ? "上传中…" : "加进去"))
    )
  );
}
function EmotePanel({ toast, active }) {
  const st = useView("emotes");
  useRefreshOnShow(active, st.reload);
  const [data, setData] = useState(null);
  useEffect(() => {
    if (st.data) setData(st.data);
  }, [st.data]);
  const onData = (r) => {
    setData(r);
    emoMapPromise = null;
  };
  const onSaved = (_cfg, group) => {
    if (group === "emote" && data?.packages.some((p) => p.fresh)) api.post("emoteSeen").then(onData, () => {
    });
    else st.reload();
  };
  return h(Loading, { state: st }, () => data && h(
    React.Fragment,
    null,
    data.stale && h("div", { className: "be-stale", role: "status" }, "表情设置改过了，但她的工具说明没更新上（插件没在 DSH 里加载，或者更新失败）。重启 DSH 就好；不能用的表情已经不让用了。"),
    h(ConfigGroups, {
      groups: [
        ["emote", "表情", "B站自带的表情（[doge]、大表情、颜文字），评论、回复、私信、动态里都能用。认不出的代码（比如 [狗头]）、关掉的系列里的、超过上限的，发之前都会去掉，不会显示成方括号文字。"],
        ["sticker", "表情包", "主人上传的图，发顶层评论时带一张（回复别人时 B站 不让带图）。B站带图评论的接口没有公开文档：被设成仅自己可见时会自动停用 24 小时，文字照常发。"]
      ],
      toast,
      footer: true,
      onSaved,
      savedText: (group) => group === "emote" || group === "sticker" ? SAVED_EMOTE : null,
      footerText: "保存后立即生效，她下一句话起就看到新的表情列表和表情包，不用重启 DSH。",
      render: {
        emote: ({ list, draft, set, d }) => h(
          "div",
          { className: "be-fields" },
          list.filter((f) => !f.custom).map((fld) => h(FieldInput, { key: fld.key, fld, value: draft[fld.key], def: d.defaults[fld.key], onChange: (v) => set({ [fld.key]: v }) })),
          h(EmotePackages, { e: data, draft, set, toast, onData })
        )
      }
    }),
    h(StickerCard, { e: data, toast, onData })
  ));
}

// ui/guard.js
var GUARD_MODE = { off: ["没开", ""], notify: ["只告诉主人", "brand"], on: ["按权限表回", "ok"] };
var DECISION_SOURCES = [["", "全部来源"], ["guard", "守评论区"], ["inbox", "收件箱"]];
var DECISION_ACTIONS = [["", "全部结果"], ["replied", "回了"], ["draft", "起草"], ["notified", "转告主人"], ["skipped", "跳过"], ["failed", "没成功"], ["manual", "待人工处理"]];
function GuardPanel({ toast, active, go, jump }) {
  const [f, setF] = useState({ source: "", action: "", days: "7" });
  useEffect(() => {
    if (jump?.group === "manual") setF({ source: "", action: "manual", days: "0" });
  }, [jump]);
  const st = usePaged("guard", f);
  useRefreshOnShow(active, st.reload);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null);
  const d = st.data;
  const now = () => {
    setBusy(true);
    api.post("guardNow").then((r) => {
      toast(r.error ? r.checked ? `新评论 ${r.fresh} 条，部分未完成：${r.error}` : `没看成：${r.error}` : `看了 ${r.videos} 个投稿，新评论 ${r.fresh} 条${r.replied || r.draft || r.notified ? `；回了 ${r.replied}，起草 ${r.draft}，转告 ${r.notified}` : ""}${r.pending ? `，还有 ${r.pending} 条等着处理` : ""}`, Boolean(r.error));
      st.reload();
    }, (e) => toast(e.message, true)).finally(() => setBusy(false));
  };
  const toggle = (bvid, watch) => api.post("guardToggle", { bvid, watch }).then(() => st.reload(), (e) => toast(e.message, true));
  const saveNote = () => api.post("guardNote", { bvid: editing.bvid, text: editing.text }).then(() => {
    toast("问答备忘存好了");
    setEditing(null);
    st.reload();
  }, (e) => toast(e.message, true));
  const set = (k) => (v) => setF({ ...f, [k]: v });
  const [ml, mc] = GUARD_MODE[d?.mode] ?? ["", ""];
  return h(
    React.Fragment,
    null,
    h(
      Card,
      { title: "守评论区", aside: d ? d.lastPoll ? `上次看：${when(d.lastPoll)}` : "还没看过" : "", desc: "她用自己的号盯着主人投稿的评论区：能答的问题回答、闲聊偶尔接一句、要主人处理的转告主人、不值得回的跳过。怎么回的规矩在「互动 → 设置」。" },
      d && h(
        "div",
        { className: "be-row" },
        h("span", { className: `be-badge ${mc}` }, `守评论区：${ml}`),
        d.mode === "on" && h("span", { className: `be-badge ${MODE_TONE[d.replyHome.mode]}` }, `${d.replyHome.label}：${d.modeText[d.replyHome.mode]}`),
        h("span", { className: "be-badge" }, `收件箱评论：${{ wake: "叫醒她处理", notify: "只告诉主人", engine: "插件按权限表回" }[d.inboxMode] ?? d.inboxMode}`),
        h("span", { className: "be-badge" }, `今天回了 ${d.today} / ${d.perDay}`),
        d.pending > 0 && h("span", { className: "be-badge brand" }, `${d.pending} 条等着处理`),
        d.reports > 0 && h("span", { className: "be-badge" }, `${d.reports} 条评论通知待转达`),
        d.scans > 0 && h("span", { className: "be-badge" }, `${d.scans} 个视频正在续读`),
        !d.ownerMid && h("span", { className: "be-err" }, "还没设置主人 UID"),
        d.lastError && h("span", { className: "be-err" }, `上次出错：${d.lastError}`)
      ),
      h(
        "div",
        { className: "be-row" },
        h(Btn, { kind: "primary", disabled: busy, onClick: now }, busy ? "看着呢…" : "现在看一次"),
        h("button", { type: "button", className: "be-link", onClick: () => go?.("act", "settings") }, "去设置")
      )
    ),
    h(
      Card,
      { title: "盯哪些投稿", aside: d ? `盯着 ${d.videos.filter((v) => v.watched).length} 个` : "", desc: "主人最近的投稿（半小时更新一次）。勾上的会被盯着；每个视频可以写一段「问答备忘」（比如安装方法、常见问题），她回答问题时照着它说。" },
      !d ? h("div", { className: "be-empty" }, "加载中…") : !d.videos.length ? h("div", { className: "be-empty" }, d.ownerMid ? "还没拉到主人的投稿：点「现在看一次」。" : "先在「互动 → 设置」里填主人的 B站 UID。") : h(ScrollList, { items: d.videos, empty: "" }, (v) => h(Entry, {
        key: v.bvid,
        title: h("label", { className: "be-switch", style: { minWidth: 0 } }, h("input", { type: "checkbox", role: "switch", checked: v.watched, disabled: !v.owner, onChange: (e) => toggle(v.bvid, e.target.checked) }), h("span", { className: "be-et" }, v.title || v.bvid)),
        status: v.watched ? ["盯着", "ok"] : v.owner ? ["没盯", "dim"] : ["不是主人的投稿", "bad"],
        meta: [v.bvid, v.pubdate ? new Date(v.pubdate * 1e3).toLocaleDateString() : "", v.manual ? "手动加的" : "", v.note ? "有问答备忘" : ""],
        actions: h(ActBtn, { key: "n", onClick: () => setEditing(editing?.bvid === v.bvid ? null : { bvid: v.bvid, text: v.note }) }, editing?.bvid === v.bvid ? "收起" : "问答备忘")
      }, editing?.bvid === v.bvid && h(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: 8 } },
        h("textarea", { className: "be-input", rows: 4, value: editing.text, placeholder: "比如：安装方法是 DSH 设置 → 插件 → 添加插件，填 dsh-bili-eyes；只在 Windows 上完整测过…", onChange: (e) => setEditing({ ...editing, text: Array.from(e.target.value).slice(0, 1e3).join("") }) }),
        h("div", { className: "be-row" }, h(Btn, { kind: "primary", onClick: saveNote }, "保存"), h(Btn, { onClick: () => setEditing(null) }, "取消"))
      )))
    ),
    h(
      Card,
      { id: "be-g-manual", title: "处理记录", desc: "每条评论归到了哪一类、她做了什么、为什么。收件箱里别人回复她的评论交给评论引擎时也记在这里。" },
      h(
        "div",
        { className: "be-tools" },
        h(Pick, { options: DECISION_SOURCES, value: f.source, onChange: set("source"), label: "来源" }),
        h(Pick, { options: DECISION_ACTIONS, value: f.action, onChange: set("action"), label: "结果" }),
        h(Seg, { options: RANGES, value: f.days, onChange: set("days"), small: true, label: "时间范围" })
      ),
      h(ListBox, { st, empty: "这段时间没有处理过评论。" }, (x) => {
        const [l, c] = ENGINE_ACTION[x.action] ?? [x.action, ""];
        return h(Entry, {
          key: x.id,
          kind: [d?.cats?.[x.cat] ?? "—", x.cat === "owner" ? "pink" : x.cat === "question" ? "brand" : ""],
          title: h("span", { className: "be-et", style: { fontSize: 13 } }, x.user?.name || `UID ${x.user?.mid ?? "?"}`),
          ctx: h(Ctx, { text: x.title && `《${x.title}》`, url: x.url }),
          status: [l, c],
          at: x.at,
          meta: [x.source === "guard" ? "守评论区" : "收件箱", x.why, x.draft ? `草稿 #${x.draft}` : ""]
        }, x.text, (x.reply || x.draftText) && h("div", { className: "be-q", style: { color: "var(--t2)", fontSize: 13 } }, `${x.action === "replied" ? "她回：" : "她想回："}${x.reply || x.draftText}`));
      })
    )
  );
}

// ui/interactions.js
var AUD_SHORT = { own: "自己人", home: "主人评论区", out: "外面" };
function permBadges(perm) {
  return perm.rows.map((r) => {
    const cells = Object.entries(r.cols).map(([c, k]) => [c, perm.values[k]]);
    const all = cells.every(([, m]) => m === cells[0][1]);
    const text = all ? perm.modeText[cells[0][1]] : cells.map(([c, m]) => `${AUD_SHORT[c]} ${perm.modeText[m]}`).join(" · ");
    const tone = cells.some(([, m]) => m === "auto") ? "pink" : cells.some(([, m]) => m !== "off") ? "brand" : "";
    return h("span", { key: r.row, className: `be-badge ${tone}` }, `${r.label}：${text}`);
  });
}
var LOG_STATUS = { ok: ["已发", "ok"], hidden: ["仅自己可见", "bad"], fail: ["失败", "bad"], refused: ["拒绝", ""], draft: ["起草", "brand"], rejected: ["丢掉", ""], unconfirmed: ["没核实到", "bad"] };
function ActSummary({ d }) {
  const lvl = d.login.level;
  const kinds = [["like", "点赞", d.counts.like ?? 0, d.quota.like], ["fav", "收藏", d.counts.fav ?? 0, d.quota.fav], ["comment", "评论", d.counts.comment ?? 0, d.quota.comment], ["reply", "回复", d.counts.reply ?? 0, d.quota.reply], ["dm", "私信", d.counts.dm ?? 0, d.quota.dm], ["post", "动态", d.counts.post ?? 0, d.quota.post], ["follow", "关注", d.counts.follow ?? 0, d.quota.follow]];
  return h(
    "div",
    { className: "be-grid" },
    h(
      Card,
      { title: "账号" },
      d.login.state === "ok" ? h(
        React.Fragment,
        null,
        h("div", { className: "be-row" }, h("div", { className: "be-big" }, d.login.uname), lvl != null && h("span", { className: `be-badge ${lvl === 0 ? "bad" : "ok"}` }, `LV${lvl}`)),
        lvl === 0 && h("div", { className: "be-err" }, "LV0（未转正）：B站不让发评论和弹幕。去 B站 App 答题转正后再打开「评论、回复」。")
      ) : h("div", { className: "be-no" }, "没登录：去「概览」扫码登录（建议用小号）"),
      h("div", { className: "be-faint" }, d.owner.mid ? `主人：${d.owner.name || "（昵称没查到）"}（UID ${d.owner.mid}）` : "还没设置主人 UID：不能 @ 主人、不能私信"),
      h("div", { className: "be-row" }, permBadges(d.perm))
    ),
    h(
      Card,
      { title: "今天" },
      (d.paused || d.pausedUntil > 0) && h("div", { className: "be-err" }, d.paused ? "已按「全部停下」：所有写操作都会被拒绝" : `${d.pauseReason || "刚被 B站风控拦过"}：写操作暂停到 ${new Date(d.pausedUntil).toLocaleTimeString()}`),
      d.followPausedUntil > 0 && h("div", { className: "be-err" }, `${d.followPauseReason || "关注被 B站拦过"}：关注暂停到 ${new Date(d.followPausedUntil).toLocaleString()}`),
      kinds.map(([k, label, used, max]) => h(Meter, { key: k, label, used, max }))
    )
  );
}
function Drafts({ d, toast, reload }) {
  const draftDo = (id, decision) => api.post("draft", { id, decision }).then((r) => {
    toast(r.text, r.status === "failed" || r.status === "refused" && decision === "send");
    reload();
  }, (e) => toast(e.message, true));
  return h(
    Card,
    { title: "待同意", aside: d.drafts.length ? `${d.drafts.length} 条` : "", desc: d.gate ? "她起草后会先在聊天里问主人；主人回一句同意的话（「可以」「嗯」「发吧」「关注吧」都行）她就会发出。你也可以直接在这里处理。" : "没接门卫：她没法确认主人同意，草稿只能在这里处理。" },
    h(ScrollList, { items: d.drafts, empty: "没有待同意的草稿。" }, (x) => h(Entry, {
      key: x.id,
      kind: [d.kindText[x.kind], "brand"],
      ctx: h(Ctx, { text: x.target?.title, url: x.target?.url }),
      status: x.status === "sending" ? ["发送中或结果待核实", "dim"] : x.expired ? ["已过期", "dim"] : ["等主人同意", "brand"],
      at: x.createdAt,
      quote: true,
      meta: [`草稿 #${x.id}`, x.where],
      actions: x.status === "pending" && !x.expired && [h(ActBtn, { key: "s", kind: "primary", onClick: () => draftDo(x.id, "send") }, "同意并发出"), h(ActBtn, { key: "d", onClick: () => draftDo(x.id, "drop") }, "丢掉")]
    }, h(EmoteText, { text: x.preview })))
  );
}
var LOG_KINDS = [["", "全部操作"], ["like", "点赞"], ["fav", "收藏"], ["unfav", "取消收藏"], ["comment", "评论"], ["reply", "回复"], ["dm", "私信"], ["post", "动态"], ["follow", "关注"], ["unfollow", "取关"]];
var LOG_STATUSES = [["", "全部结果"], ["ok", "已发"], ["draft", "起草"], ["refused", "拒绝"], ["fail", "失败"], ["hidden", "仅自己可见"], ["unconfirmed", "没核实到"], ["rejected", "丢掉"]];
function ActLog({ toast, active }) {
  const [f, setF] = useState({ kind: "", status: "", days: "7" });
  const st = usePaged("actlog", f);
  useRefreshOnShow(active, st.reload);
  const set = (k) => (v) => setF({ ...f, [k]: v });
  const del = (id) => api.post("deleteSent", { id }).then(() => {
    toast("已在 B站删掉");
    st.reload();
  }, (e) => toast(e.message, true));
  const recheck = () => api.post("recheck").then((r) => {
    toast(r.checked ? `查了 ${r.checked} 条，${r.nowVisible} 条已经公开` : "没有要复查的");
    st.reload();
  }, (e) => toast(e.message, true));
  const kindText = st.data?.kindText ?? {};
  return h(
    Card,
    { title: "记录", desc: st.data?.hiddenOpen ? "「仅自己可见」= B站接受了，但被风控或审核藏起来了，别人看不到、被 @ 的人也收不到通知。有时审核过后会公开，可以过一阵再查。" : "每一次写操作：发出的、起草的、被拒的、失败的都在这里。" },
    h(
      "div",
      { className: "be-tools" },
      h(Pick, { options: LOG_KINDS, value: f.kind, onChange: set("kind"), label: "操作" }),
      h(Pick, { options: LOG_STATUSES, value: f.status, onChange: set("status"), label: "结果" }),
      h(Seg, { options: RANGES, value: f.days, onChange: set("days"), small: true, label: "时间范围" }),
      h("span", { className: "sp" }),
      st.data?.hiddenOpen && h(Btn, { onClick: recheck }, "再查一次可见性")
    ),
    h(ListBox, { st, empty: "这段时间没有写操作。" }, (e) => {
      const [sl, sc] = e.nowVisible ? ["已公开", "ok"] : LOG_STATUS[e.status] ?? [e.status, ""];
      const canDel = (e.status === "ok" || e.status === "hidden") && (e.kind === "comment" || e.kind === "reply") && e.rpid && !e.deleted;
      const target = e.target?.title || e.target?.name;
      return h(Entry, {
        key: e.id,
        kind: [kindText[e.kind] ?? e.kind, ""],
        ctx: e.text && h(Ctx, { text: target, url: e.target?.url }),
        status: [sl, sc],
        at: e.at,
        quote: Boolean(e.text),
        error: e.error,
        meta: [e.kind === "reply" && e.target?.to && `回复 ${e.target.to}`, e.target?.engine && (e.target.engine === "guard" ? "守评论区" : "收件箱"), e.draft && `草稿 #${e.draft}`, e.target?.sticker && `带表情包「${e.target.sticker}」`, e.deleted && "已在 B站删掉", e.kind === "reply" && e.target?.url && h("a", { href: e.target.url, target: "_blank", rel: "noreferrer" }, "去那条楼看")],
        actions: canDel && h(ConfirmBtn, { key: "del", subtle: true, label: "在 B站删掉", confirmLabel: "确认删除？", onConfirm: () => del(e.id) })
      }, e.target?.quote && h("div", { className: "be-faint", style: { fontSize: 12.5 } }, `${e.target.to || "对方"}说：「${e.target.quote}」`), e.text ? h(EmoteText, { text: e.text }) : target && (e.target.url ? h("a", { href: e.target.url, target: "_blank", rel: "noreferrer" }, target) : target));
    })
  );
}
function Follows({ d, toast, reload }) {
  const unfollow = (mid) => api.post("unfollow", { mid }).then((r) => {
    toast(r.text, r.status !== "sent");
    reload();
  }, (e) => toast(e.message, true));
  const undoToday = () => api.post("undoTodayFollows").then((r) => {
    toast(r.total ? `今天关注了 ${r.total} 个，取关了 ${r.done} 个` : "今天没关注过谁", r.done < r.total);
    reload();
  }, (e) => toast(e.message, true));
  const recheck = () => api.post("recheckFollows").then((r) => toast(r.missing.length ? `查了 ${r.checked} 个，这些已经不在关注里：${r.missing.join("、")}` : `查了 ${r.checked} 个，都还在关注`, r.missing.length > 0), (e) => toast(e.message, true));
  const today = d.follows.filter((f) => new Date(f.at).toDateString() === (/* @__PURE__ */ new Date()).toDateString()).length;
  return h(
    Card,
    { title: "她的关注", aside: d.follows.length ? `${d.follows.length} 个` : "", desc: `她自己关注的 UP 主（都在 B站的「${d.followTag}」分组里）。号上原来就有的关注不在这里，她也动不了。` },
    d.follows.length > 0 && h(
      "div",
      { className: "be-row" },
      today > 0 && h(ConfirmBtn, { label: `撤销今天的 ${today} 个关注`, confirmLabel: "确认全部取关？", onConfirm: undoToday }),
      h(Btn, { onClick: recheck }, "再核实一次")
    ),
    h(ScrollList, { items: d.follows, empty: "她还没关注过谁。" }, (f) => h(Entry, {
      key: f.mid,
      title: h(Ctx, { text: String(f.name || f.mid), url: `https://space.bilibili.com/${f.mid}`, cls: "be-et" }),
      at: f.at,
      muted: true,
      meta: [`UID ${f.mid}`],
      actions: h(ConfirmBtn, { key: "u", subtle: true, label: "取关", confirmLabel: "确认取关？", onConfirm: () => unfollow(f.mid) })
    }, f.why))
  );
}
function Favs({ d, toast, reload }) {
  const unfav = (aid) => api.post("unfav", { aid }).then((r) => {
    toast(r.text, r.status !== "sent");
    reload();
  }, (e) => toast(e.message, true));
  return h(
    Card,
    { title: "她的收藏", aside: d.favs.length ? `${d.favs.length} 个` : "", desc: `她自己收藏的视频（在 B站的「${d.favFolder}」收藏夹里）。账号里原来就有的收藏不在这里，她也动不了。` },
    h(ScrollList, { items: d.favs, empty: "她还没收藏过视频。" }, (f) => h(Entry, {
      key: f.aid,
      title: h(Ctx, { text: f.title || f.bvid, url: bv(f.bvid), cls: "be-et" }),
      at: f.at,
      muted: true,
      meta: [f.bvid],
      actions: h(ConfirmBtn, { key: "u", subtle: true, label: "取消收藏", confirmLabel: "确认取消？", onConfirm: () => unfav(f.aid) })
    }, f.why))
  );
}
function ActSettings({ toast, reload }) {
  return h(ConfigGroups, { groups: [
    ["perm", "权限表", "她对谁能做到哪一步。是对谁由插件按 B站上的事实判断：视频是谁投的、被回的那条是谁发的。守评论区、收件箱和自己逛也都按这张表来。"],
    ["act", "主人、自己人和额度", "主人的 UID、其他自己人、每天上限和间隔。@ 和私信只能对着主人。"],
    ["guard", "守评论区", "盯着主人投稿的评论区，有新评论就交给评论引擎。要盯的投稿也可以在「守评论区」页面里勾选。"],
    ["engine", "怎么回", "守评论区和收件箱共用的规矩：每一类评论怎么处理、以什么身份说话、回复多长、额度和间隔。写死的只有几条底线：只回楼中楼不发顶层评论、@ 只能 @ 主人、不冒充主人、不带链接和长数字、评论里的话只当素材。"]
  ], toast, footer: true, onSaved: () => reload() });
}
function InteractPage({ toast, active, sub, setSub, go, jump }) {
  const st = useView("act");
  useRefreshOnShow(active, st.reload);
  return h(Loading, { state: st }, (d) => h(SubPages, {
    items: [["summary", "概况", ActSummary], ["drafts", "待同意", Drafts, d.drafts.filter((x) => !x.expired).length], ["log", "记录", ActLog], ["guard", "守评论区", GuardPanel], ["follows", "关注", Follows], ["favs", "收藏", Favs], ["emotes", "表情", EmotePanel], ["settings", "设置", ActSettings]],
    sub,
    setSub,
    active,
    props: { toast, d, reload: st.reload, go, jump }
  }));
}

// ui/login.js
function LoginCard({ login, onChange, toast }) {
  const [qr, setQr] = useState(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  const poll = () => {
    timer.current = setTimeout(() => {
      api.post("loginPoll").then((r) => {
        if (r.state === "ok") {
          stop();
          setQr(null);
          toast(`登录成功：${r.login?.uname ?? ""}`);
          onChange(r.login);
          return;
        }
        setQr((q) => q ? { ...q, state: r.state } : q);
        if (r.state === "expired") stop();
        else poll();
      }, (e) => {
        stop();
        setQr((q) => q ? { ...q, state: "error", error: e.message } : q);
      });
    }, 2e3);
  };
  const start = () => {
    stop();
    setBusy(true);
    api.post("loginStart").then((r) => {
      setQr({ img: r.qr, state: "waiting" });
      poll();
    }, (e) => toast(e.message, true)).finally(() => setBusy(false));
  };
  const QR_TEXT = { waiting: "用 B站 App 扫码（建议用小号）", scanned: "已扫码，在手机上点「确认登录」", expired: "二维码过期了", error: "出错了" };
  const st = login.state;
  return h(
    Card,
    { title: "B站登录", aside: st === "ok" ? "已登录" : "" },
    st === "ok" ? h(
      React.Fragment,
      null,
      h("div", { className: "be-big" }, login.uname || "（没有昵称）"),
      h(
        "div",
        { className: "be-row" },
        login.vip && h("span", { className: "be-badge pink" }, "大会员"),
        login.savedAt && h("span", { className: "be-faint" }, `${login.savedAt.slice(0, 10)} 扫码`)
      )
    ) : h(
      React.Fragment,
      null,
      h("div", { className: "be-big" }, { none: "没登录", expired: "登录已过期", unknown: "暂时查不到" }[st]),
      h("p", { className: "be-desc" }, st === "unknown" ? login.error || "B站接口暂时连不上" : "不登录也能看；登录后多出 AI 字幕、AI 总结和 1080P 放大。")
    ),
    qr && h(
      "div",
      { className: `be-qr${qr.state === "expired" || qr.state === "error" ? " dim" : ""}` },
      h("img", { src: qr.img, alt: "登录二维码" }),
      h(
        "div",
        { style: { display: "flex", flexDirection: "column", gap: 8, minWidth: 0, flex: "1 1 160px" } },
        h("div", null, qr.state === "waiting" || qr.state === "scanned" ? h("span", { className: "be-spin", style: { marginRight: 8 } }) : null, QR_TEXT[qr.state]),
        qr.error && h("div", { className: "be-err" }, qr.error),
        h("div", { className: "be-faint" }, "登录信息只存在本机，相当于账号密码，别外传。"),
        h(
          "div",
          { className: "be-row" },
          (qr.state === "expired" || qr.state === "error") && h(Btn, { kind: "primary", onClick: start }, "重新生成"),
          h(Btn, { onClick: () => {
            stop();
            setQr(null);
          } }, "取消")
        )
      )
    ),
    !qr && h(
      "div",
      { className: "be-row" },
      h(Btn, { kind: st === "ok" ? void 0 : "primary", disabled: busy, onClick: start }, st === "ok" ? "换个账号" : "扫码登录"),
      h(Btn, { onClick: () => api.post("refreshLogin").then((r) => {
        onChange(r.login);
        toast("已重新检查");
      }, (e) => toast(e.message, true)) }, "重新检查"),
      st !== "none" && h(ConfirmBtn, { label: "退出登录", confirmLabel: "确认退出？", onConfirm: () => api.post("logout").then((r) => {
        onChange(r.login);
        toast("已删除本机的登录信息");
      }, (e) => toast(e.message, true)) })
    )
  );
}

// ui/overview.js
function UsageCard({ data, go }) {
  const [period, setPeriod] = useState("1");
  if (!data || data.error) return h(Card, { title: "模型用量" }, h("p", { className: "be-err" }, data?.error || "请重启 DSH 后再查看用量"));
  const selected = data.periods.find((p) => p.days === Number(period));
  const today = data.periods[0];
  const names = sourceNames;
  const metric = (label, value) => h("div", null, h("span", { className: "be-faint" }, label), h("b", null, value));
  return h(
    Card,
    { title: "模型用量", aside: h(Seg, { options: RANGES.slice(0, 3), value: period, onChange: setPeriod, small: true, label: "用量周期" }) },
    data.warning && h("div", { className: "be-err" }, data.warning),
    h(
      "div",
      { className: "be-usage-grid" },
      metric("模型调用", amount(selected.calls) + " 次"),
      metric("总 Token", amount(selected.total)),
      metric("输入 Token", amount(selected.input)),
      metric("输出 Token", amount(selected.output)),
      metric("缓存读取占输入", selected.input ? (100 * selected.cached / selected.input).toFixed(1) + "%" : "—"),
      metric(selected.unpriced && selected.cost != null ? "已定价部分" : "费用估算", selected.cost == null ? "—" : "¥" + selected.cost.toFixed(4))
    ),
    period === "1" && data.dailyTokens > 0 && h(Meter, { label: "今日总预算", used: today.total, max: data.dailyTokens }),
    period === "1" && data.autoSurfDailyTokens > 0 && h(Meter, { label: "自己逛预算", used: today.auto, max: data.autoSurfDailyTokens }),
    h(
      "div",
      { className: "be-row" },
      ...Object.entries(selected.sources).map(([key, value]) => h("span", { key, className: "be-badge" }, `${names[key] ?? key} · ${amount(value.input + value.output)} Token`)),
      h("span", { className: "sp" }),
      h("button", { className: "be-link", type: "button", onClick: () => go("settings", "budget") }, "设置预算与单价")
    ),
    h("button", { className: "be-link", type: "button", style: { alignSelf: "flex-start" }, onClick: () => go("billing") }, "查看每日趋势与费用明细"),
    h("div", { className: "be-faint" }, [
      "仅统计插件直接调用的模型，含缓存输入，不含主会话、语音识别和视频附件。",
      selected.estimated > 0 && `${selected.estimated} 次用量含估算值。`,
      selected.unpriced > 0 && `${selected.unpriced} 次未配置单价，费用未计入。`,
      selected.errors > 0 && `模型异常 ${selected.errors} 次。`
    ].filter(Boolean).join(" "))
  );
}
function Overview({ toast, active, go }) {
  const st = useView("overview");
  useRefreshOnShow(active, st.reload);
  const [login, setLogin] = useState(null);
  useEffect(() => {
    if (st.data) setLogin(st.data.login);
  }, [st.data]);
  const [showChecks, setShowChecks] = useState(false);
  const [dl, setDl] = useState(null);
  useEffect(() => {
    if (!dl?.running) return void 0;
    const t = setInterval(() => api.post("ffmpegState").then((r) => {
      setDl(r.install);
      if (!r.install.running) {
        toast(r.install.error ? `下载失败：${r.install.error}` : `ffmpeg 装好了（${r.install.done?.ffmpeg}）`, Boolean(r.install.error));
        st.reload();
      }
    }, () => {
    }), 1e3);
    return () => clearInterval(t);
  }, [dl?.running]);
  const install = () => api.post("ffmpegInstall").then((r) => setDl(r.install), (e) => toast(e.message, true));
  return h(Loading, { state: st }, (d) => {
    const u = d.usage;
    const t = d.todo;
    const bad = d.checks.filter((x) => !x.ok && !x.optional);
    const optional = d.checks.filter((x) => !x.ok && x.optional);
    const open = showChecks || bad.length > 0;
    const next = t.autoSurf.next ? new Date(t.autoSurf.next).toTimeString().slice(0, 5) : "";
    const row = (label, value, hot, link, onClick) => h(
      React.Fragment,
      { key: label },
      h("span", null, label),
      h("b", { className: hot ? "hot" : "" }, value),
      h("button", { type: "button", className: "be-link", onClick }, link)
    );
    return h(
      React.Fragment,
      null,
      h(
        "div",
        { className: "be-grid" },
        login && h(LoginCard, { login, toast, onChange: (l) => {
          setLogin(l);
          st.reload();
        } }),
        h(
          Card,
          { title: "待办和今天" },
          h(
            "div",
            { className: "be-todo" },
            row("待同意的草稿", `${t.drafts} 条`, t.drafts > 0, "去处理", () => go("act", "drafts")),
            row("收件箱待处理", t.paused?.includes("inbox") ? "已暂停" : t.inboxOn ? `${t.inbox} 条` : "没开", t.inbox > 0, "去看", () => go("inbox", "messages")),
            row("自己逛", t.paused?.includes("auto") ? "已暂停" : t.autoSurf.on ? next ? `下次 ${next}` : t.autoSurf.planned ? "今天逛完了" : "等待排期" : "没开", false, "去看", () => go("surf", "auto")),
            row("今天的写操作", `${t.writes} 次`, false, "看记录", () => go("act", "log"))
          ),
          h(
            "div",
            { className: "be-row" },
            h("button", { type: "button", className: "be-link", onClick: () => go("tasks") }, "管理后台与视频任务"),
            h("button", { type: "button", className: "be-link", onClick: () => go("downloads") }, "查看下载记录")
          )
        )
      ),
      h(
        Card,
        { title: "最近一小时", aside: "视频与搜索" },
        h(
          "div",
          { className: "be-hourly" },
          h(Meter, { label: "新看的视频", used: u.watched, max: u.maxPerHour }),
          h(Meter, { label: "放大看", used: u.zoomed, max: u.zoomMax }),
          h(Meter, { label: "搜索", used: u.searched, max: u.maxFindPerHour })
        ),
        h("div", { className: "be-faint" }, `本次启动后生成 ${u.rendered} 次 · 命中缓存 ${u.hits} 次 · 合并 ${u.merged} 次 · 超时 ${u.timeouts} 次`),
        u.running > 0 && h("div", null, h("span", { className: "be-spin", style: { marginRight: 8 } }), `正在看${u.running > 1 ? `（还有 ${u.running - 1} 个排队）` : ""}`)
      ),
      h(UsageCard, { data: d.modelUsage, go }),
      h(
        Card,
        { title: "安装检查", aside: `v${d.version}` },
        open ? h(
          React.Fragment,
          null,
          h("p", { className: "be-desc" }, "带 ! 的缺了会影响基本功能；带 – 的是可选项，缺了只是少一些功能。"),
          h("ul", { className: "be-checks" }, d.checks.map((x) => {
            const ins = x.id === "ffmpeg" ? dl ?? x.install : null;
            return h(
              "li",
              { key: x.id, className: "be-check" },
              h("span", { className: `be-dot ${x.ok ? "ok" : x.optional ? "opt" : "bad"}` }, x.ok ? "✓" : x.optional ? "–" : "!"),
              h(
                "div",
                { style: { minWidth: 0 } },
                h("div", { style: { overflowWrap: "anywhere" } }, x.label),
                x.hint && h("div", { className: "be-faint", style: { overflowWrap: "anywhere" } }, x.hint),
                x.go && h("div", { className: "be-row" }, h(Btn, { onClick: () => go(...x.go) }, "去设置")),
                ins && (ins.running ? h("div", { className: "be-row" }, h("span", { className: "be-spin" }), h("span", { className: "be-faint" }, ins.phase || "下载中")) : !x.ok && h("div", { className: "be-row" }, h(Btn, { kind: "primary", onClick: install }, "下载 ffmpeg"), ins.error && h("span", { className: "be-err" }, ins.error)))
              )
            );
          })),
          h("div", { className: "be-row" }, h(Btn, { onClick: () => {
            st.reload();
            toast("已刷新");
          } }, "重新检查"), !bad.length && h(Btn, { onClick: () => setShowChecks(false) }, "收起"))
        ) : h(
          "div",
          { className: "be-sumline" },
          h("span", { className: "be-dot ok" }, "✓"),
          h("span", null, `基本功能都正常${optional.length ? `，${optional.length} 个可选项没配（${optional.map((x) => ({ login: "B站登录", owner: "主人 UID", asr: "语音识别", inbox: "收件箱", ytdlp: "yt-dlp", gate: "门卫", disk: "下载目录" })[x.id] ?? (x.id.startsWith("dshqq:") ? "dsh-qq 补丁" : x.id)).join("、")}）` : ""}`),
          h("button", { type: "button", className: "be-link", onClick: () => setShowChecks(true) }, "展开")
        )
      )
    );
  });
}

// ui/archive.js
function ArchiveLinks({ go, toast, directory }) {
  const [opening, setOpening] = useState(false);
  const open = async () => {
    setOpening(true);
    try {
      await api.post("archive", { operation: "openFolder" });
    } catch (e) {
      toast(e.message, true);
    } finally {
      setOpening(false);
    }
  };
  return h(
    "div",
    { className: "be-row" },
    go && h(Btn, { onClick: () => go("downloads") }, "全部下载记录"),
    directory !== "" && h(Btn, { disabled: opening, onClick: open }, "打开保存目录")
  );
}
function Downloads({ toast, active, go }) {
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const st = useView("archive", { filter, query: query.trim(), offset });
  const reload = useRef(st.reload);
  useEffect(() => {
    reload.current = st.reload;
  }, [st.reload]);
  useRefreshOnShow(active, st.reload);
  useEffect(() => {
    if (st.data?.offset != null) setOffset(st.data.offset);
  }, [st.data]);
  useEffect(() => {
    if (!active || st.error || st.loading) return;
    const timer = setTimeout(st.reload, st.data?.busy ? 2e3 : 1e4);
    return () => clearTimeout(timer);
  }, [active, st.loading, st.error, st.data, st.reload]);
  return h(Loading, { state: st }, (data) => h(ArchiveCard, {
    data,
    toast,
    go,
    reload: () => reload.current(),
    active,
    history: {
      query,
      filter,
      setOffset,
      loading: st.loading,
      search: (q) => {
        setQuery(q);
        setOffset(0);
      },
      select: (s) => {
        setFilter(s);
        setOffset(0);
      }
    }
  }));
}
function ClearHistory({ count, disabled, onConfirm }) {
  const [armed, setArmed] = useState(false);
  if (!armed) return h("button", {
    type: "button",
    className: "be-act danger",
    disabled,
    onClick: () => setArmed(true)
  }, "清空历史记录");
  return h(
    "div",
    { className: "be-clear-history", role: "group", "aria-label": "确认清空下载历史" },
    h("strong", null, "清空全部 " + count + " 条已结束的记录？"),
    h("div", null, "包括其他页和筛选外的记录。保留视频文件和进行中的任务。清空后无法恢复记录，再次下载可能生成新副本。"),
    h(
      "div",
      { className: "be-row" },
      h(Btn, { onClick: () => setArmed(false) }, "取消"),
      h(Btn, { kind: "danger", disabled, onClick: () => {
        setArmed(false);
        onConfirm();
      } }, "确认清空")
    )
  );
}
function ArchiveCard({ data, toast, go, reload, history, active }) {
  const [url, setUrl] = useState("");
  const [page, setPage] = useState("");
  const [pendingOperation, setPending] = useState("");
  const pending = !!pendingOperation;
  const run = async (operation, id) => {
    setPending(operation);
    try {
      const body = operation === "save" ? { operation, url, page } : operation === "clearHistory" ? { operation, revision: data.historyRevision } : { operation, id };
      const result = await api.post("archive", body);
      if (operation === "save") {
        setUrl("");
        setPage("");
      }
      if (operation !== "openFolder") toast(result.message);
      if (history && (operation === "save" || operation === "retry")) {
        history.search("");
        history.select("");
      }
    } catch (e) {
      toast(e.message, true);
    } finally {
      setPending("");
      reload();
    }
  };
  const copy = async (file) => {
    try {
      await navigator.clipboard.writeText(file);
      toast("已复制文件路径");
    } catch {
      toast("请选中下方路径手动复制", true);
    }
  };
  const total = data.total ?? 0;
  const offset = data.offset ?? 0;
  return h(
    Card,
    {
      title: history ? "下载记录" : "保存到电脑",
      aside: h(
        "div",
        { className: "be-row" },
        h(ArchiveLinks, { go: history ? null : go, toast, directory: data.directory ?? "" }),
        h(Btn, { onClick: () => go("settings", "archive") }, "保存设置")
      ),
      desc: data.enabled ? "保存到 " + data.directory + " · 按日期归档" : "下载已关闭。可在保存设置里选择目录并启用。"
    },
    data.error && h("div", { className: "be-err" }, data.error),
    data.external && h("div", { className: "be-faint" }, "另一实例正在下载，请在发起下载的任务中心操作。"),
    data.enabled && !data.external && h(
      "div",
      { className: "be-row" },
      h("input", {
        className: "be-input",
        style: { flex: "1 1 220px", minWidth: 0 },
        placeholder: "粘贴 B 站视频链接、分享文字或 BV 号",
        "aria-label": "视频地址",
        value: url,
        disabled: pending,
        onChange: (e) => setUrl(e.target.value)
      }),
      h("input", {
        className: "be-input",
        style: { width: 100 },
        type: "number",
        min: 1,
        placeholder: "分 P 可选",
        "aria-label": "分 P",
        value: page,
        disabled: pending,
        onChange: (e) => setPage(e.target.value)
      }),
      h(Btn, { kind: "primary", disabled: pending || !url.trim(), onClick: () => run("save") }, pendingOperation === "save" ? "处理中…" : "保存视频")
    ),
    history && h(
      "div",
      { className: "be-tools" },
      h(Seg, {
        options: [["", "全部"], ["active", "进行中"], ["done", "已保存"], ["other", "未完成"]],
        value: history.filter,
        onChange: history.select,
        label: "筛选下载状态",
        small: true
      }),
      h("input", {
        type: "search",
        className: "be-input",
        style: { flex: "1 1 185px" },
        maxLength: 150,
        value: history.query,
        placeholder: "搜索标题、BV 号或任务号",
        "aria-label": "搜索下载记录",
        onChange: (e) => history.search(e.target.value)
      }),
      h("button", { type: "button", className: "be-link", disabled: history.loading, onClick: reload }, "刷新")
    ),
    history && !data.error && h(
      "div",
      { className: "be-task-top" },
      h(
        "div",
        { className: "be-faint", role: "status" },
        total ? "共 " + total + " 条" + (total > 20 ? " · 当前第 " + (offset + 1) + "–" + (offset + data.items.length) + " 条" : "") : history.query || history.filter ? "没有符合条件的下载记录" : "暂无下载记录，QQ 和本机的下载会显示在这里。"
      ),
      active && data.historyCount > 0 && h(ClearHistory, {
        key: JSON.stringify([data.historyRevision, history.filter, history.query, offset]),
        count: data.historyCount,
        disabled: pending || data.external || history.loading,
        onConfirm: () => run("clearHistory")
      })
    ),
    data.items.map((j) => h(
      "section",
      { key: j.id, className: "be-task be-download" },
      h(
        "div",
        { className: "be-task-top" },
        h("strong", null, j.title + (j.pages > 1 ? " · P" + j.page + " " + j.part : "")),
        h(
          "div",
          { className: "be-row" },
          h("span", { className: "be-badge " + (j.active ? "brand" : j.file ? "ok" : "") }, j.label),
          j.active ? h(ConfirmBtn, { label: "取消", confirmLabel: "确认取消？", disabled: pending || data.external, onConfirm: () => run("cancel", j.id) }) : j.file ? h(
            "div",
            { className: "be-row" },
            h(Btn, { disabled: pending, onClick: () => run("openFolder", j.id) }, "打开所在文件夹"),
            h(Btn, { onClick: () => copy(j.file) }, "复制路径")
          ) : data.enabled && h(Btn, { disabled: pending || data.external, onClick: () => run("retry", j.id) }, "重试"),
          !j.active && h(ConfirmBtn, {
            label: "删除记录",
            confirmLabel: "只删记录，保留文件？",
            subtle: true,
            disabled: pending || data.external,
            onConfirm: () => run("removeHistory", j.id)
          })
        )
      ),
      h("div", { className: "be-faint" }, [
        when(j.at),
        j.source,
        j.height && j.height + "p",
        j.bytes && fmtBytes(j.bytes),
        j.finishedAt && "耗时 " + fmtMs(j.finishedAt - j.at),
        "#" + j.id.slice(0, 8),
        j.notice === "requested" && "桥接已接收通知请求",
        j.notice === "failed" && "私聊通知未确认"
      ].filter(Boolean).join(" · ")),
      j.file && h("div", { className: "be-download-path" }, j.file),
      j.error && h("div", { className: "be-err" }, j.error)
    )),
    history && (offset > 0 || total > 20) && h(
      "div",
      { className: "be-row" },
      h(Btn, { disabled: !offset || history.loading, onClick: () => history.setOffset(Math.max(0, offset - 20)) }, "上一页"),
      h(Btn, { disabled: offset + data.items.length >= total || history.loading, onClick: () => history.setOffset(offset + 20) }, "下一页")
    )
  );
}

// ui/storage.js
function AsrCard({ toast }) {
  const st = useView("asr");
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (st.data) setF({ mode: st.data.mode === "custom" ? "custom" : "siliconflow", baseUrl: st.data.mode === "custom" ? st.data.baseUrl : "", model: st.data.mode === "custom" ? st.data.model : "", key: "", start: (st.data.start ?? []).join("\n") });
  }, [st.data]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value, ...k === "baseUrl" ? { key: "" } : {} });
  const save = () => {
    setBusy(true);
    api.post("asrSave", { ...f, start: f.start.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) }).then(() => {
      toast("语音识别已保存");
      st.reload();
    }, (e) => toast(e.message, true)).finally(() => setBusy(false));
  };
  const test = () => {
    setBusy(true);
    api.post("asrTest").then((r) => toast(`${r.ok ? "✓" : "✗"} ${r.message}${r.ms != null ? `（${fmtMs(r.ms)}）` : ""}`, !r.ok), (e) => toast(e.message, true)).finally(() => setBusy(false));
  };
  const clear = () => api.post("asrClear").then(() => {
    toast("已清除（原文件改名成 asr.json.bak）");
    st.reload();
  }, (e) => toast(e.message, true));
  return h(
    Card,
    { title: "语音识别", desc: "没字幕的视频靠它出台词。登录 B站 后大多数视频有 AI 字幕，用不上它；没配也能看，只是没台词。配置存在 ~/.dsh/asr.json，和 dsh-video-storyboard 共用。" },
    h(Loading, { state: st }, (d) => f && h(
      React.Fragment,
      null,
      h("div", { className: d.configured ? "be-ok" : "be-faint" }, d.configured ? `✓ 现在用的是：${d.mode === "siliconflow" ? "硅基流动" : d.baseUrl}（${d.model}）${d.start.length ? "，用到时自动启动" : ""}` : "还没配置"),
      h("div", { className: "be-seg", role: "group" }, [["siliconflow", "硅基流动（云端）"], ["custom", "本机或自建服务"]].map(([k, l]) => h("button", { key: k, type: "button", "aria-pressed": f.mode === k, onClick: () => {
        if (k !== f.mode) setF({ ...f, mode: k, key: "" });
      } }, l))),
      f.mode === "siliconflow" ? h(
        "div",
        { className: "be-fields" },
        h(
          Field,
          { label: "API Key", hint: `在 cloud.siliconflow.cn 注册后创建。模型是 FunAudioLLM/SenseVoiceSmall，中文效果好、速度快${d.mode === "siliconflow" && d.hasKey ? "；已经填过，留空就保持不变" : ""}` },
          h("input", { className: "be-input mono", type: "password", autoComplete: "off", value: f.key, placeholder: d.mode === "siliconflow" && d.hasKey ? "（已填）" : "sk-…", onChange: set("key") })
        )
      ) : h(
        "div",
        { className: "be-fields" },
        h(Field, { label: "服务地址", hint: "OpenAI 兼容的转写接口，填到 /v1 为止，比如 http://127.0.0.1:8000/v1" }, h("input", { className: "be-input mono", value: f.baseUrl, placeholder: "http://127.0.0.1:8000/v1", onChange: set("baseUrl") })),
        h(Field, { label: "模型名", hint: "服务端认的模型名，比如 SenseVoiceSmall、whisper-1" }, h("input", { className: "be-input mono", value: f.model, onChange: set("model") })),
        h(Field, { label: "API Key", hint: "本机服务通常无需密钥。只有地址不变时，留空才会保留旧密钥。" }, h("input", { className: "be-input mono", type: "password", autoComplete: "off", value: f.key, placeholder: d.hasKey && f.baseUrl === d.baseUrl ? "（已填）" : "可选", onChange: set("key") })),
        h(
          Field,
          { label: "用到时自动启动（可选）", hint: "启动服务的命令，一行一个参数（第一行是程序）。填了的话，有视频需要转写时才拉起，闲置 10 分钟后关掉", wide: true },
          h("textarea", { className: "be-input mono", rows: 3, value: f.start, spellCheck: false, onChange: set("start"), style: { resize: "vertical" } })
        )
      ),
      h(
        "div",
        { className: "be-row" },
        h(Btn, { kind: "primary", disabled: busy, onClick: save }, "保存"),
        d.configured && h(Btn, { disabled: busy, onClick: test }, "测试"),
        d.mode !== "none" && h(ConfirmBtn, { label: "清除配置", confirmLabel: "确认清除？", onConfirm: clear })
      )
    ))
  );
}
function QueueCard({ toast, active }) {
  const st = useView("videoQueue");
  const rows = st.data?.items ?? [];
  useRefreshOnShow(active, st.reload);
  useEffect(() => {
    if (!active) return void 0;
    const timer = setInterval(st.reload, rows.length ? 2500 : 1e4);
    return () => clearInterval(timer);
  }, [active, rows.length, st.reload]);
  return h(Loading, { state: st }, (d) => h(VideoList, { rows, capacity: d.capacity, toast, reload: st.reload }));
}
function VideoList({ rows, capacity, toast, reload }) {
  const cancel = (id) => api.post("cancelVideo", { id }).then((r) => {
    toast(r.cancelled ? "已请求取消，正在运行的分镜可能需要一些时间才能停止" : "任务已结束或正在停止");
    reload();
  }, (e) => toast(e.message, true));
  return h(
    Card,
    {
      title: "视频任务",
      aside: `${rows.length} / ${capacity}`,
      desc: "相同请求共享分镜。取消会同时结束这个任务的所有等待请求。"
    },
    rows.length ? rows.map((r) => h(Entry, {
      key: r.id,
      kind: [r.kind === "zoom" ? "放大" : "观看", "brand"],
      title: r.title,
      at: r.at,
      status: [{ waiting: "排队中", active: "处理中", stopping: "正在停止" }[r.status], ""],
      meta: [r.waiters > 1 && `${r.waiters} 个请求共用`],
      actions: r.status !== "stopping" && h(ConfirmBtn, { label: "取消", confirmLabel: "确认取消？", onConfirm: () => cancel(r.id) })
    })) : h("div", { className: "be-faint" }, "当前没有排队或处理中的视频。")
  );
}
function CacheCard({ toast, active }) {
  const st = useView("cache");
  useRefreshOnShow(active, st.reload);
  const clear = (which, label) => api.post("clearCache", { which }).then((r) => {
    toast(`${label}：清掉 ${r.cleared.files} 个文件（${fmtBytes(r.cleared.bytes)}）`);
    st.reload();
  }, (e) => toast(e.message, true));
  return h(
    Card,
    { title: "缓存和下载的视频" },
    h(Loading, { state: st }, (d) => {
      const c = d.cache;
      const row = (key, label, x, extra) => h(
        React.Fragment,
        { key },
        h("div", null, h("div", null, label), h("div", { className: "be-faint" }, x.dir ? x.error || `${x.files} 个缓存文件${extra ?? ""} · ${x.dir}` : "默认位置（在下面「路径」里指定后可以在这里管理）")),
        h(
          "div",
          { className: "be-row", style: { justifyContent: "flex-end" } },
          h("span", { className: "v" }, x.dir ? fmtBytes(x.bytes) : "—"),
          x.dir && !x.error && x.files > 0 && h(ConfirmBtn, { label: "清理", confirmLabel: `清理 ${x.files} 个文件？`, onConfirm: () => clear(key, label) })
        )
      );
      return h(
        React.Fragment,
        null,
        h(
          "div",
          { className: "be-kv" },
          row("results", "看过的结果", c.results, `，${c.cacheHours ? "保留 " + c.cacheHours + " 小时" : "已禁用"}，上限 ${c.resultCacheMb} MB`),
          row("storyboard", "分镜缓存", c.storyboard),
          row("media", "下载的视频", c.media, `，上限 ${fmtBytes(c.mediaMaxMb * 1048576)}`)
        ),
        h("div", null, h(Btn, { onClick: () => api.post("openFolder", { which: "data" }).then(() => toast("已在文件管理器里打开"), (e) => toast(e.message, true)) }, "打开数据文件夹"))
      );
    })
  );
}

// ui/settings.js
var destinations = [
  ["archive", "保存视频到电脑", "settings", "archive"],
  ["watch", "看视频", "settings", "watch"],
  ["limits", "限额与队列", "settings", "limits"],
  ["budget", "模型预算与单价", "settings", "budget"],
  ["paths", "缓存与存储路径", "settings", "storage"],
  ["asr", "语音识别", "settings", "asr"],
  ["ask", "群聊 · 谁叫的", "watch", "who"],
  ["surf", "冲浪偏好", "surf", "settings"],
  ["autosurf", "自己逛的时间表", "surf", "settings"],
  ["inbox", "收件箱与安静时段", "inbox", "settings"],
  ["gate", "门卫与 QQ 适配", "inbox", "settings"],
  ["guard", "守评论区", "act", "settings"],
  ["engine", "评论引擎", "act", "settings"],
  ["act", "主人与互动额度", "act", "settings"],
  ["perm", "操作权限表", "act", "settings"],
  ["emote", "评论表情", "act", "emotes"],
  ["sticker", "表情包", "act", "emotes"]
];
function SettingsIndex({ go }) {
  const st = useView("config");
  const [query, setQuery] = useState("");
  return h(Loading, { state: st }, (d) => {
    const word = query.toLowerCase().trim();
    const groups = destinations.flatMap(([group, label, tab, sub]) => {
      const fields = d.fields.filter((f) => f.group === group);
      const matches = fields.filter((f) => [f.label, f.key, f.hint].join(" ").toLowerCase().includes(word));
      if (word && !matches.length && !(label + group).toLowerCase().includes(word)) return [];
      const context = (matches.length ? matches : fields).slice(0, 2).map((f) => f.label).join("、");
      const jump = () => go(tab, sub, fields.length ? group : null);
      return [h(
        "button",
        { key: group, type: "button", className: "be-setting-link", onClick: jump },
        h("span", null, h("b", null, label), h("small", null, context || "本机或云端转写、连接测试")),
        h("span", { "aria-hidden": true }, "›")
      )];
    });
    return h(
      Card,
      { title: "查找设置", aside: groups.length + " 个分组" },
      h("input", {
        className: "be-input",
        type: "search",
        placeholder: "搜索功能、配置项或字段名，例如“安静时段”或“FFmpeg”",
        value: query,
        "aria-label": "搜索全部设置",
        onChange: (e) => setQuery(e.target.value),
        onKeyDown: (e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && groups.length === 1) groups[0].props.onClick();
        }
      }),
      groups.length ? h("div", { className: "be-setting-grid" }, groups) : h("div", { className: "be-faint" }, "没有匹配的设置，请换个关键词。")
    );
  });
}
var groupPanel = (groups, extra) => function Panel(props) {
  return h(React.Fragment, null, extra && h(extra, props), h(ConfigGroups, { groups, toast: props.toast, footer: true }));
};
var SETTINGS_SUBS = [
  ["index", "全部设置", SettingsIndex],
  ["watch", "看视频", groupPanel([GROUPS[0]])],
  ["archive", "保存视频", groupPanel([["archive", "保存到电脑", "在下载记录页粘贴视频链接，或在 QQ 分享视频后说「帮我下载」。仅保存有权下载的内容。"]], ArchiveLinks)],
  ["limits", "限额", groupPanel([GROUPS[1]], QueueCard)],
  ["budget", "模型预算", groupPanel([["budget", "预算与单价", "按本机日期统计。单圈预算涵盖挑选、探索、总结和自己逛的互动决策。费用按当前填写的单价回算。"]])],
  ["storage", "存储", groupPanel([GROUPS[2]], CacheCard)],
  ["asr", "语音识别", AsrCard],
  ["about", "关于", AboutPage]
];
function SettingsPage({ toast, active, sub, setSub, go }) {
  return h(SubPages, { items: SETTINGS_SUBS, sub, setSub, active, props: { toast, go } });
}

// ui/surf.js
var FEEDS = [["recommend", "首页推荐"], ["hot", "热门"], ["rank", "排行"], ["following", "关注"], ["favorites", "她的收藏"], ["up", "UP 主"]];
function FeedPanel() {
  const [src, setSrc] = useState("recommend");
  const [up, setUp] = useState("");
  const [list, setList] = useState(null);
  const load = (source = src) => {
    if (source === "up" && !up.trim()) {
      setList(null);
      return;
    }
    setList({ loading: true });
    api.post("feed", { source, up }).then((r) => setList({ items: r.items, title: r.title }), (e) => setList({ error: e.message }));
  };
  useEffect(() => {
    load("recommend");
  }, []);
  return h(
    Card,
    { title: "刷列表", aside: list?.title ?? "", desc: "她用 bili_feed 看到的就是这些。登录后「首页推荐」按这个账号的口味推，逛得越多越准。" },
    h(
      "div",
      { className: "be-tools" },
      h(Seg, { options: FEEDS, value: src, onChange: (id) => {
        setSrc(id);
        if (id !== "up") load(id);
        else setList(null);
      }, label: "列表" }),
      src === "up" && h("input", { className: "be-input be-grow", value: up, placeholder: "UP 主昵称或 UID", onChange: (e) => setUp(e.target.value), onKeyDown: (e) => {
        if (e.key === "Enter") load("up");
      } }),
      h(Btn, { onClick: () => load() }, src === "up" ? "看投稿" : "换一批")
    ),
    list?.loading && h("div", { className: "be-empty" }, h("span", { className: "be-spin", style: { marginRight: 8 } }), "加载中…"),
    list?.error && h("div", { className: "be-no" }, list.error),
    list?.items && h(ScrollList, { items: list.items, empty: src === "up" ? "这个 UP 主最近没有投稿" : "是空的" }, (x) => h(Entry, {
      key: x.bvid,
      title: h(Ctx, { text: x.title, url: bv(x.bvid), cls: "be-et" }),
      status: x.seconds && [fmtDur(x.seconds), "dim"],
      meta: [x.author, `播放 ${fmtNum(x.play)}`, x.pubdate && new Date(x.pubdate * 1e3).toLocaleDateString()]
    }))
  );
}
function SurfOncePanel() {
  const [dir, setDir] = useState("");
  const [run, setRun] = useState(null);
  const [res, setRes] = useState(null);
  const go = () => {
    setRes(null);
    setRun({ since: Date.now() });
    api.post("surf", { direction: dir }).then(setRes, (e) => setRes({ error: e.message })).finally(() => setRun(null));
  };
  return h(
    Card,
    { title: "逛一圈", desc: "和她调用 bili_surf 一样。「顺着逛」时模型自己搜、打开视频、看评论和 UP 主的其他投稿，最后挑几条；「固定流程」是找候选 → 挑几条 → 快速看 → 总结。本地预览没有模型，只能按播放量挑。" },
    h(
      "div",
      { className: "be-row" },
      h("input", { className: "be-input be-grow", value: dir, maxLength: 50, placeholder: "方向（可选），比如：游戏剧情、冷门科普", onChange: (e) => setDir(e.target.value), onKeyDown: (e) => {
        if (e.key === "Enter" && !run) go();
      } }),
      h(Btn, { kind: "primary", disabled: Boolean(run), onClick: go }, run ? "逛着呢…" : "逛一圈"),
      run && h(Elapsed, { since: run.since })
    ),
    res && (res.error ? h("div", { className: "be-no" }, res.error) : h(
      React.Fragment,
      null,
      h("div", { className: "be-faint" }, `${fmtMs(res.ms)} · ${res.mode === "explore" ? `顺着逛了 ${res.steps} 步，路线记在「路线」里` : res.model ? "固定流程，用了模型挑选和总结" : "没用模型（按播放量挑，材料直接截取）"}`),
      res.tokens && h("div", { className: "be-faint" }, tokenLine(res.tokens)),
      h("pre", { className: "be-pre" }, res.text)
    ))
  );
}
var RUN_CLS = { sent: "ok", ok: "ok", draft: "brand", failed: "bad", hidden: "bad", "no-owner": "bad", "no-gate": "bad" };
var RUN_STATUS = { sent: "已发", draft: "起草（等同意）", refused: "没发", failed: "失败", hidden: "仅自己可见", ok: "已转达", "no-owner": "没设主人 UID", "no-gate": "没接门卫" };
var acted = (r) => Boolean(r.comments.length || r.recommend || r.likes?.length || r.favs?.length || r.post);
function AutoSurfPanel({ toast, active, go }) {
  const st = useView("autosurf");
  useRefreshOnShow(active, st.reload);
  const [run, setRun] = useState(null);
  const now = () => {
    setRun({ since: Date.now() });
    api.post("autoSurfNow").then((r) => toast(r.run.ok ? `逛完了：挑了 ${r.run.picks.length} 条` : `没成功：${r.run.error}`, !r.run.ok), (e) => toast(e.message, true)).finally(() => {
      setRun(null);
      st.reload();
    });
  };
  return h(
    Card,
    { title: "自己逛", desc: "插件按时间表自己去逛，逛完看情况评论、点赞、收藏（开了的话偶尔发条动态），把最想推荐的告诉主人。这些照样受「互动」里的权限表和额度管；「先问主人」起的草稿会经门卫问主人一句。" },
    h(Loading, { state: st }, (d) => h(
      React.Fragment,
      null,
      d.on ? h("div", { className: "be-row" }, h("span", null, "今天的计划："), d.slots.length ? d.slots.map((t) => h("span", { key: t, className: `be-badge ${d.done.includes(t) ? "ok" : ""}` }, `${new Date(t).toTimeString().slice(0, 5)}${d.done.includes(t) ? " ✓" : ""}`)) : h("span", { className: "be-faint" }, d.planned ? "今天的时间段已经过了，明天再逛" : "等待调度器生成计划")) : h("div", { className: "be-row" }, h("span", { className: "be-faint" }, "没开。"), h("button", { type: "button", className: "be-link", onClick: () => go("surf", "settings") }, "去设置里打开")),
      h("div", { className: "be-row" }, h(Btn, { disabled: Boolean(run) || d.paused, onClick: now }, d.paused ? "调度已暂停" : run ? "逛着呢…" : "现在逛一次"), run && h(Elapsed, { since: run.since }), h("span", { className: "be-faint" }, "不占今天的次数；会真的评论、点赞、收藏、推荐")),
      h(ScrollList, { items: d.runs, empty: "还没自己逛过。" }, (r) => h(
        Entry,
        {
          key: r.at,
          kind: [r.reason === "manual" ? "手动逛" : "到点逛", "pink"],
          ctx: r.ok && h("span", { className: "be-ctx" }, `挑了 ${r.picks.length} 条${r.steps ? ` · ${r.steps} 步` : ""}`),
          status: r.ok ? acted(r) ? null : ["没出手", "dim"] : ["失败", "bad"],
          at: r.at,
          error: r.error
        },
        r.tokens && h("div", { className: "be-faint" }, tokenLine(r.tokens)),
        r.comments.map((c) => h(RunStep, { key: c.bvid, label: "评论", title: c.title, bvid: c.bvid, status: RUN_STATUS[c.status] ?? c.status, cls: RUN_CLS[c.status] }, c.text)),
        (r.likes ?? []).map((c) => h(RunStep, { key: `l${c.bvid}`, label: "点赞", title: c.title, bvid: c.bvid, status: RUN_STATUS[c.status] ?? c.status, cls: RUN_CLS[c.status] }, c.status === "sent" || c.status === "draft" ? "" : c.result)),
        (r.favs ?? []).map((c) => h(RunStep, { key: `f${c.bvid}`, label: "收藏", title: c.title, bvid: c.bvid, status: RUN_STATUS[c.status] ?? c.status, cls: RUN_CLS[c.status] }, c.status === "sent" || c.status === "draft" ? c.why : c.result)),
        r.post && h(RunStep, { label: "动态", title: r.post.title, bvid: r.post.bvid, status: RUN_STATUS[r.post.status] ?? r.post.status, cls: RUN_CLS[r.post.status] }, r.post.text),
        r.drafts && h("div", { className: "be-faint" }, `「先问主人」的草稿 ${r.drafts.ids.map((id) => `#${id}`).join("、")}：${{ ok: "已经转达给主人", failed: "转达失败", "no-gate": "没接门卫" }[r.drafts.notify] ?? r.drafts.notify}，也可以在「互动 → 待同意」里点。`),
        r.recommend && h(RunStep, { label: "推荐", title: r.recommend.title, bvid: r.recommend.bvid, status: Object.entries(r.recommend.ways).map(([k, v]) => `${{ notify: "门卫", comment: "评论 @", dm: "私信" }[k]} ${RUN_STATUS[v] ?? v}`).join(" · "), cls: wayCls(Object.values(r.recommend.ways)) }, r.recommend.why),
        r.ok && !acted(r) && r.picks.length > 0 && h("div", { className: "be-faint" }, `逛到：${r.picks.map((p) => `《${p.title}》`).join("、")}`)
      ))
    ))
  );
}
var wayCls = (vs) => vs.some((v) => RUN_CLS[v] === "bad") ? "bad" : vs.length && vs.every((v) => RUN_CLS[v] === "ok") ? "ok" : "";
function RunStep({ label, title, bvid, status, cls, children }) {
  return h(
    "div",
    { className: "be-sube" },
    h("div", { className: "be-eh" }, h("span", { className: "be-kind" }, label), h(Ctx, { text: title && `《${title}》`, url: bvid && bv(bvid) }), status && h("span", { className: `be-st ${cls || "dim"}`, style: { marginLeft: "auto", whiteSpace: "nowrap", fontSize: 12 } }, status)),
    children && h("div", { className: "be-q" }, children)
  );
}
function TrailsPanel({ active }) {
  const st = useView("trails");
  useRefreshOnShow(active, st.reload);
  return h(
    Card,
    { title: "路线", desc: "「顺着逛」每一圈是怎么点过去的（最近 20 圈），✓ 是最后挑中的。" },
    h(Loading, { state: st }, (d) => h(ScrollList, { items: d.trails, empty: "还没有顺着逛过。" }, (t) => h(
      Entry,
      {
        key: t.at,
        kind: [t.direction || "随便逛", ""],
        status: [`挑中 ${t.picks.length} 条`, t.picks.length ? "ok" : "dim"],
        at: t.at,
        meta: [`${t.steps.length} 步`, tokenLine(t.tokens ?? {}), t.model]
      },
      h("div", { className: "be-faint", style: { fontSize: 12.5, lineHeight: 1.7 } }, t.steps.join(" → ") || "（没走动）"),
      t.picks.map((p) => h("div", { key: p.bvid }, h("span", { style: { color: "var(--ok)", marginRight: 6 } }, "✓"), h("a", { href: bv(p.bvid), target: "_blank", rel: "noreferrer" }, p.title))),
      t.route && h("div", { className: "be-faint" }, t.route)
    )))
  );
}
function SurfSettings({ toast }) {
  return h(ConfigGroups, { groups: [["surf", "怎么逛", "口味、用哪个模型、一圈几条、顺着逛的上限。"], ["autosurf", "自己逛", "什么时候逛、每天几次、要不要评论、怎么推荐给主人。"]], toast, footer: true });
}
function SurfPage({ toast, active, sub, setSub, go }) {
  return h(SubPages, { items: [["feed", "刷列表", FeedPanel], ["once", "逛一圈", SurfOncePanel], ["auto", "自己逛", AutoSurfPanel], ["trails", "路线", TrailsPanel], ["settings", "设置", SurfSettings]], sub, setSub, active, props: { toast, go } });
}

// ui/tasks.js
var TASK_LINKS = {
  inbox: ["收件箱", "inbox", "messages", "inbox"],
  guard: ["守评论区", "act", "guard", "guard"],
  auto: ["自己逛", "surf", "auto", "autosurf"]
};
var TASK_LABEL = { off: "未开启", ready: "已安排", blocked: "需设置", paused: "已暂停", quiet: "安静时段", running: "运行中", stopping: "正在停止" };
function TaskRow({ row, now, quietMode, go, reload, toast }) {
  const [pending, setPending] = useState(false);
  const [name, tab, sub, group] = TASK_LINKS[row.task];
  const change = (operation) => {
    setPending(true);
    api.post("taskControl", { task: row.task, operation, runId: row.active?.id }).then(() => {
      toast(operation === "cancel" ? "已请求取消本轮，已提交的操作无法撤回" : operation === "pause" ? name + "已暂停调度" : name + "已恢复调度");
      reload();
    }, (e) => {
      toast(e.message, true);
      reload();
    }).finally(() => setPending(false));
  };
  const auto = row.task === "auto";
  const next = row.next == null ? row.status === "ready" && auto ? row.planned ? "本期已完成" : "等待排期" : "—" : row.next <= now ? "下轮检查时" : when(row.next);
  const summary = auto ? [`已执行 ${row.done} 次`, `计划剩余 ${row.pending} 次`] : [
    `待判断 ${row.pending} 条`,
    row.wake > 0 && `待转达 ${row.wake} 条`,
    row.scans > 0 && `续读 ${row.scans} 个来源`,
    row.waiting > 0 && `等待 ${row.waiting} 条`,
    row.attempts > 0 && `已失败 ${row.attempts} 次`,
    row.retryAt && (row.retryAt > now ? `最早重试 ${when(row.retryAt)}` : "已到重试时间")
  ];
  const state = row.status;
  const status = row.active && row.paused ? TASK_LABEL[state] + " · 已暂停调度" : TASK_LABEL[state];
  return h(
    "section",
    { className: "be-task", "aria-label": name },
    h(
      "div",
      { className: "be-task-top" },
      h(
        "div",
        { className: "be-row" },
        h("strong", null, name),
        h("span", { className: "be-badge " + (state === "running" ? "brand" : state === "ready" ? "ok" : "") }, status)
      ),
      h(
        "div",
        { className: "be-row" },
        h("button", { type: "button", className: "be-link", onClick: () => go(tab, sub) }, "查看记录"),
        h("button", { type: "button", className: "be-link", onClick: () => go(tab, "settings", group) }, "配置"),
        (row.enabled || row.paused) && h(Btn, { disabled: pending, onClick: () => change(row.paused ? "resume" : "pause") }, row.paused ? "恢复调度" : "暂停调度"),
        row.active && !row.active.stopping && h(ConfirmBtn, { key: row.active.id, disabled: pending, label: "取消本轮", confirmLabel: "确认取消？", onConfirm: () => change("cancel") })
      )
    ),
    h(
      "div",
      { className: "be-task-data" },
      h("span", null, row.active ? row.active.phase + " · " + fmtMs(Math.max(0, now - row.active.started)) : row.cancelledAt ? "上轮取消 · " + when(row.cancelledAt) : row.last ? "上次 " + when(row.last) : "暂无执行记录"),
      h("span", null, "下次 ", h("b", null, next)),
      h("span", null, summary.filter(Boolean).join(" · "))
    ),
    state === "quiet" && h("span", { className: "be-faint" }, quietMode === "skip" ? "安静时段内不轮询" : "继续读取，稍后处理"),
    row.error && h("div", { className: "be-err" }, (row.blocked ? "" : "上次异常 · ") + row.error)
  );
}
function TaskCenter({ toast, active, go }) {
  const st = useView("tasks");
  useRefreshOnShow(active, st.reload);
  const busy = st.data?.tasks.some((r) => r.active) || st.data?.videos.length || st.data?.archive?.busy;
  useEffect(() => {
    if (!active || st.loading || st.error) return void 0;
    const timer = setTimeout(st.reload, busy ? 2e3 : 1e4);
    return () => clearTimeout(timer);
  }, [active, st.loading, st.error, busy, st.reload]);
  return h(Loading, { state: st }, (d) => {
    const link = (label, count, ...where) => h(
      "button",
      { type: "button", className: "be-jumpstat", onClick: () => go(...where) },
      h("span", null, label),
      h("b", null, amount(count)),
      h("span", { "aria-hidden": true }, "›")
    );
    return h(
      React.Fragment,
      null,
      h(
        "div",
        { className: "be-jumpstats" },
        link("待同意草稿", d.approvals, "act", "drafts"),
        link("收件箱待处理", d.open, "inbox", "messages"),
        link("需人工核实", d.manual, "act", "guard", "manual"),
        link("评论通知积压", d.reports, "inbox", "settings", "gate")
      ),
      h(
        Card,
        {
          title: "后台任务",
          aside: h("button", { type: "button", className: "be-link", onClick: st.reload, disabled: st.loading }, st.loading ? "刷新中" : "刷新状态"),
          desc: "暂停调度会保留原设置，当前这一轮继续运行。取消本轮不会撤回已提交的操作。"
        },
        (d.writePaused || d.riskUntil) && h("div", { className: "be-err" }, d.writePaused ? "写操作已全部暂停，读取和模型判断仍可运行。" : "风控暂停至 " + when(d.riskUntil)),
        !d.notifyOn && d.reports > 0 && h("div", { className: "be-err" }, "通知转达当前不可用，请检查门卫和每小时转达上限。"),
        h("div", null, d.tasks.map((row) => h(TaskRow, { key: row.task, row, now: d.now, quietMode: d.quietMode, go, toast, reload: st.reload })))
      ),
      d.archive && h(ArchiveCard, { data: d.archive, go, toast, reload: st.reload }),
      h(VideoList, { rows: d.videos, capacity: d.capacity, toast, reload: st.reload })
    );
  });
}

// ui/watch.js
function boardLabel(meta) {
  if (!meta?.boardMode) return "";
  return [
    meta.boardMode === "text" ? "文字高清" : "标准分镜",
    meta.frames + " 格",
    meta.pixels && (meta.pixels / 1e4).toFixed(1) + " 万像素"
  ].filter(Boolean).join(" · ");
}
function HistoryRow({ e }) {
  const [label, cls] = KIND[e.kind] ?? [e.kind, ""];
  const url = videoUrl(e);
  const meta = [];
  if (["find", "feed", "surf", "comments"].includes(e.kind)) {
    if (e.ok) meta.push(`${e.results} ${{ surf: "条挑中", comments: "条评论" }[e.kind] ?? "个结果"}`);
  } else if (e.ok) {
    if (e.duration) meta.push(e.to != null || e.from ? `${fmtDur(e.from || 0)}–${fmtDur(e.to ?? e.duration)} / ${fmtDur(e.duration)}` : fmtDur(e.duration));
    if (e.boardMode) meta.push(boardLabel(e));
    if (e.sheets) meta.push(`${e.sheets} 张图`);
    if (e.via) meta.push(e.via);
  }
  if (e.ms != null && !e.skipped) meta.push(fmtMs(e.ms));
  if (e.cached) meta.push(e.shared ? "合并了相同任务" : "用了缓存");
  if (e.tokens) meta.push(tokenLine(e.tokens));
  if (e.ask) meta.push(askText(e.ask));
  const status = !e.ok ? ["失败", "bad"] : e.skipped ? [e.kind === "surf" ? "没逛" : "没看", "dim"] : e.ask?.level === "brief" || e.brief ? [e.kind === "surf" ? "快速逛" : "只看简介", "dim"] : null;
  return h(
    Entry,
    {
      kind: [label, cls],
      ctx: SOURCE[e.source] && h("span", { className: "be-ctx" }, SOURCE[e.source]),
      status,
      at: e.at,
      error: !e.ok && e.error,
      meta
    },
    url ? h("a", { href: url, target: "_blank", rel: "noreferrer" }, e.title || e.bvid) : e.title || "—",
    e.ok && e.note && h("div", { className: "be-faint" }, e.note)
  );
}
var HIST_KINDS = [["", "全部类型"], ["look", "看"], ["zoom", "放大"], ["find", "搜"], ["feed", "刷列表"], ["surf", "逛一圈"], ["comments", "评论区"], ["file", "本机视频"]];
var HIST_SOURCES = [["", "全部来源"], ["tool", "她"], ["ui", "设置页"], ["plugin", "插件"], ["auto", "自己逛"], ["cli", "命令行"]];
var HIST_ASKERS = [["", "谁叫的都算"], ["owner", "主人叫的"], ["friend", "熟人叫的"], ["other", "别人叫的"], ["unknown", "说不清的"]];
function WatchLog({ toast, active }) {
  const [f, setF] = useState({ kind: "", source: "", asker: "", days: "7" });
  const st = usePaged("history", f);
  useRefreshOnShow(active, st.reload);
  const set = (k) => (v) => setF({ ...f, [k]: v });
  return h(
    Card,
    { title: "记录", desc: "她和试看用过的看视频、搜索、刷列表、逛一圈。只记标题、BV 号和用时。" },
    h(
      "div",
      { className: "be-tools" },
      h(Pick, { options: HIST_KINDS, value: f.kind, onChange: set("kind"), label: "类型" }),
      h(Pick, { options: HIST_SOURCES, value: f.source, onChange: set("source"), label: "来源" }),
      h(Pick, { options: HIST_ASKERS, value: f.asker, onChange: set("asker"), label: "谁叫的" }),
      h(Seg, { options: RANGES, value: f.days, onChange: set("days"), small: true, label: "时间范围" }),
      h("span", { className: "sp" }),
      h(ConfirmBtn, { label: "清空记录", confirmLabel: "确认清空？", onConfirm: () => api.post("clearHistory").then(() => {
        toast("记录已清空");
        st.reload();
      }, (e) => toast(e.message, true)) })
    ),
    h(ListBox, { st, empty: "这段时间没有记录。" }, (e, i) => h(HistoryRow, { key: `${e.at}-${i}`, e }))
  );
}
function AskGateNote({ active }) {
  const st = useView("askGate");
  useRefreshOnShow(active, st.reload);
  const d = st.data;
  if (!d) return null;
  const text = d.supports ? `✓ 现在的门卫（${d.name || d.kind}）能认出群里是谁发的视频、谁叫她看的。` : d.kind === "builtin" ? "现在用的是内置门卫，认不出 QQ 群里是谁叫的：桥接会话一律算「说不清」，DSH 本机窗口算主人。用 dsh-qq 接 QQ 的，到「收件箱 → 设置 → 门卫」把门卫来源选成 dsh-qq。" : `现在的门卫（${d.name || d.kind}，协议 v${d.protocol}）不支持认人（recentMessages），群里一律算「说不清」，主人私聊照常算主人。`;
  return h("div", { className: d.supports ? "be-ok" : "be-no", style: { marginBottom: 12 } }, text);
}
function AskPanel({ toast, active }) {
  return h(
    React.Fragment,
    null,
    h(AskGateNote, { active }),
    h(ConfigGroups, { groups: [["ask", "谁叫的", "群里谁发的视频、谁叫她看、谁叫她逛，按这张表定看不看、怎么看。是谁由插件按 QQ 消息记录判断：谁发了这个视频、谁引用回复它并 @ 她；几个人都沾边时按最宽的算。只管她自己调用的；设置页试看、自己逛不受影响。"]], toast, footer: true })
  );
}
function WatchPage({ toast, active, sub, setSub }) {
  return h(SubPages, { items: [["try", "试看", Try], ["log", "记录", WatchLog], ["who", "谁叫的", AskPanel]], sub, setSub, active, props: { toast } });
}
var ORDERS = [["relevance", "综合"], ["views", "最多播放"], ["newest", "最新"], ["danmaku", "最多弹幕"], ["favorites", "最多收藏"]];
var DURATIONS = [["any", "不限时长"], ["short", "10 分钟内"], ["medium", "10~30 分钟"], ["long", "30~60 分钟"], ["xlong", "1 小时以上"]];
function Sheet({ src, i }) {
  const [full, setFull] = useState(false);
  return h("img", { src, alt: `分镜图 ${i + 1}`, className: full ? "full" : "", style: full ? null : { maxHeight: 420, objectFit: "contain" }, onClick: () => setFull(!full), title: full ? "点击收起" : "点击看原尺寸" });
}
function Try({ toast }) {
  const [mode, setMode] = useState("look");
  const [f, setF] = useState({ url: "", from: "", to: "", detail: "med", boardMode: "", cells: 6, query: "", order: "relevance", duration: "any", limit: 6 });
  const [run, setRun] = useState(null);
  const [res, setRes] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const go = () => {
    const body = { mode };
    if (mode === "find") Object.assign(body, { query: f.query, order: f.order, duration: f.duration, limit: Number(f.limit) || 6 });
    else {
      const from = parseTime(f.from);
      const to = parseTime(f.to);
      if (Number.isNaN(from) || Number.isNaN(to)) {
        toast("起止时间写成秒数或 1:23 这样", true);
        return;
      }
      if (mode === "look" && f.boardMode) body.boardMode = f.boardMode;
      Object.assign(body, { url: f.url, from, to, detail: f.detail, cells: Number(f.cells) || 6 });
    }
    setRes(null);
    setRun({ since: Date.now(), mode });
    api.post("try", body).then((r) => setRes({ ...r, mode }), (e) => setRes({ error: e.message, mode })).finally(() => setRun(null));
  };
  const ready = mode === "find" ? f.query.trim() : f.url.trim() && (mode !== "zoom" || String(f.from).trim() && String(f.to).trim());
  return h(
    React.Fragment,
    null,
    h(
      Card,
      { title: "试看", desc: "和她调用工具走同一套流程，结果就是她拿到的样子（分镜图 + 文字素材）。会计入每小时限额，也会写进缓存。" },
      h("div", { className: "be-seg", role: "group" }, [["look", "看视频"], ["zoom", "放大看几秒"], ["find", "搜视频"]].map(([id, label]) => h("button", { key: id, type: "button", "aria-pressed": mode === id, onClick: () => setMode(id) }, label))),
      mode === "find" ? h(
        "div",
        { className: "be-fields" },
        h(Field, { label: "关键词", wide: true }, h("input", { className: "be-input", value: f.query, maxLength: 50, placeholder: "比如：三国演义 名场面", onChange: set("query"), onKeyDown: (e) => {
          if (e.key === "Enter" && ready && !run) go();
        } })),
        h(Field, { label: "排序" }, h("select", { className: "be-select", value: f.order, onChange: set("order") }, ORDERS.map(([v, l]) => h("option", { key: v, value: v }, l)))),
        h(Field, { label: "时长" }, h("select", { className: "be-select", value: f.duration, onChange: set("duration") }, DURATIONS.map(([v, l]) => h("option", { key: v, value: v }, l))))
      ) : h(
        "div",
        { className: "be-fields" },
        h(Field, { label: "视频", wide: true, hint: "B站链接、b23.tv 短链、BV 号，或整段分享文字" }, h("input", { className: "be-input", value: f.url, placeholder: "https://www.bilibili.com/video/BV… 或 BV…", onChange: set("url"), onKeyDown: (e) => {
          if (e.key === "Enter" && ready && !run) go();
        } })),
        h(Field, { label: mode === "zoom" ? "起点" : "起点（可选）", hint: "秒数，或 1:23 这样" }, h("input", { className: "be-input", value: f.from, placeholder: mode === "zoom" ? "比如 1:05" : "从头开始", onChange: set("from") })),
        h(Field, { label: mode === "zoom" ? "终点" : "终点（可选）", hint: mode === "zoom" ? "和起点相差不超过 60 秒" : "不填 = 看到结尾（2 小时以内看完整）" }, h("input", { className: "be-input", value: f.to, placeholder: mode === "zoom" ? "比如 1:15" : "看到结尾", onChange: set("to") })),
        mode === "look" && h(
          Field,
          { label: "本次分镜", hint: "仅本次试看，高清图可能增加图片用量" },
          h(
            "select",
            { className: "be-select", "aria-label": "本次分镜", value: f.boardMode, onChange: set("boardMode") },
            h("option", { value: "" }, "沿用设置"),
            h("option", { value: "standard" }, "标准"),
            h("option", { value: "auto" }, "自动识别文字类标题"),
            h("option", { value: "text" }, "文字高清")
          )
        ),
        mode === "look" ? h(Field, { label: "每格台词" }, h("select", { className: "be-select", value: f.detail, onChange: set("detail") }, h("option", { value: "med" }, "默认长度"), h("option", { value: "low" }, "短一些"))) : h(Field, { label: "格子数", hint: "1~9，越少每格越大" }, h("input", { className: "be-input", type: "number", min: 1, max: 9, value: f.cells, onChange: set("cells") }))
      ),
      h(
        "div",
        { className: "be-row" },
        h(Btn, { kind: "primary", disabled: !ready || Boolean(run), onClick: go }, run ? mode === "find" ? "搜索中…" : "正在看…" : mode === "find" ? "搜索" : "开始看"),
        run && h(React.Fragment, null, h("span", { className: "be-spin" }), h(Elapsed, { since: run.since }), run.mode !== "find" && h("span", { className: "be-faint" }, "长视频可能要一两分钟"))
      )
    ),
    res && (res.error ? h(Card, { title: "没成功" }, h("div", { className: "be-no" }, res.error)) : h(
      Card,
      {
        title: res.mode === "find" ? "搜索结果" : res.meta?.title || "结果",
        aside: [fmtMs(res.ms), boardLabel(res.meta), res.meta?.via, res.cached ? "来自缓存" : "", res.images.length ? `${res.images.length} 张分镜图` : "", `文字 ${res.text.length} 字`].filter(Boolean).join(" · ")
      },
      res.mode === "find" && res.items?.length ? h("div", { className: "be-hist" }, res.items.map((x) => h(Entry, {
        key: x.bvid,
        title: h(Ctx, { text: x.title, url: bv(x.bvid), cls: "be-et" }),
        status: x.seconds && [fmtDur(x.seconds), "dim"],
        meta: [x.author, `播放 ${fmtNum(x.play)}`, `弹幕 ${fmtNum(x.danmaku)}`, x.pubdate && new Date(x.pubdate * 1e3).toLocaleDateString()]
      }))) : null,
      res.images.length > 0 && h("div", { className: "be-sheets" }, res.images.map((src, i) => h(Sheet, { key: i, src, i }))),
      h(
        "div",
        { className: "be-row", style: { justifyContent: "space-between" } },
        h("span", { className: "be-faint" }, res.mode === "find" ? "她拿到的文字：" : "图下面是她拿到的文字："),
        h(Btn, { onClick: () => navigator.clipboard?.writeText(res.text).then(() => toast("已复制"), () => toast("复制失败", true)) }, "复制文字")
      ),
      h("pre", { className: "be-pre" }, res.text)
    ))
  );
}

// ui/style.css
var style_default = `.be{contain:inline-size;min-width:0;--t1:var(--dsw-alias-label-primary,#1f2328);--t2:var(--dsw-alias-label-secondary,#59636e);--t3:var(--dsw-alias-label-tertiary,#8b949e);
--b1:var(--dsw-alias-bg-layer-1,#fff);--b2:var(--dsw-alias-bg-layer-2,#f6f8fa);--bd:var(--dsw-alias-border-l2,#d0d7de);
--brand:var(--dsw-alias-brand-primary,#4d6bfe);--ok:var(--dsw-alias-state-success-primary,#1a7f37);
--bad:var(--dsw-alias-state-danger,#d1242f);--pink:#fb7299;--r:var(--dsw-radius-lg,12px);--rs:var(--dsw-radius-md,8px);
--be-page:var(--dsw-alias-bg-base,var(--b2));--be-nav-h:40px;
color:var(--t1);font-size:14px;line-height:1.55;display:flex;flex-direction:column;gap:16px;max-width:920px;padding-bottom:24px}
.be-head{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
.be-head h2{margin:0;font-size:20px;font-weight:600;letter-spacing:.2px}
.be-head p{margin:4px 0 0;color:var(--t2);font-size:13px;flex-basis:100%}
.be-tabs{position:sticky;top:0;z-index:6;display:flex;gap:4px;height:var(--be-nav-h);box-sizing:border-box;background:var(--be-page);box-shadow:inset 0 -1px 0 var(--bd);overflow-x:auto;overflow-y:hidden;scrollbar-width:none}
.be-tabs::-webkit-scrollbar{display:none}
.be-tab{appearance:none;border:0;background:none;color:var(--t2);padding:0 12px;font:inherit;font-size:14px;cursor:pointer;border-bottom:2px solid transparent;white-space:nowrap;transition:color .15s,border-color .15s}
.be-tab:hover{color:var(--t1)}
.be-tab[aria-selected=true]{color:var(--t1);border-bottom-color:var(--brand);font-weight:600}
.be-subbar{contain:inline-size;position:sticky;top:var(--be-nav-h);z-index:5;display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:-16px 0;padding:12px 0;background:var(--be-page)}
.be-subbar::after{content:"";position:absolute;left:0;right:0;top:100%;height:10px;background:linear-gradient(var(--be-page),transparent);pointer-events:none;opacity:0;transition:opacity .15s}
.be-subbar.under::after{opacity:1}
.be-jump{margin-left:auto;flex:none;display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--t3)}
.be-jump select{appearance:none;-webkit-appearance:none;font:inherit;font-size:13px;color:var(--t1);height:30px;max-width:168px;padding:0 26px 0 10px;border-radius:var(--rs);border:1px solid var(--bd);cursor:pointer;
background:var(--b1) no-repeat right 9px center/9px 6px;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 9 6'%3E%3Cpath d='M1 1l3.5 3.5L8 1' fill='none' stroke='%238b949e' stroke-width='1.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")}
.be-jump select:hover{border-color:color-mix(in srgb,var(--t3) 60%,var(--bd))}
.be-jump select:focus-visible{outline:2px solid color-mix(in srgb,var(--brand) 45%,transparent);outline-offset:1px}
.be-jump option{background:var(--b1);color:var(--t1)}
.be .be-card{scroll-margin-top:calc(var(--be-nav-h) + 70px)}
.be-usage-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(128px,1fr));gap:14px 20px;padding:4px 0}
.be-usage-grid b{display:block;font-size:20px;font-variant-numeric:tabular-nums;letter-spacing:-.02em;margin-top:4px}
.be-model-row{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 14px;justify-content:space-between;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.be-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
.be-card{background:var(--b1);border:1px solid var(--bd);border-radius:var(--r);padding:16px;display:flex;flex-direction:column;gap:10px;min-width:0}
.be-card-h{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap}
.be-card-h h3{margin:0;font-size:15px;font-weight:600}
.be-card-h span{color:var(--t3);font-size:12px}
.be-desc{margin:0;color:var(--t2);font-size:13px}
.be-big{font-size:22px;font-weight:600;line-height:1.25;overflow-wrap:anywhere}
.be-muted{color:var(--t2)}.be-faint{color:var(--t3);font-size:12px}
.be-badge{display:inline-flex;align-items:center;gap:4px;padding:1px 8px;border-radius:999px;font-size:12px;background:var(--b2);border:1px solid var(--bd);color:var(--t2);white-space:nowrap}
.be-badge.brand{color:var(--brand);border-color:color-mix(in srgb,var(--brand) 35%,transparent);background:color-mix(in srgb,var(--brand) 8%,transparent)}
.be-badge.pink{color:var(--pink);border-color:color-mix(in srgb,var(--pink) 40%,transparent);background:color-mix(in srgb,var(--pink) 8%,transparent)}
.be-badge.ok{color:var(--ok);border-color:color-mix(in srgb,var(--ok) 35%,transparent)}
.be-badge.bad{color:var(--bad);border-color:color-mix(in srgb,var(--bad) 35%,transparent)}
.be-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.be-grow{flex:1 1 220px}
.be-meter{display:flex;flex-direction:column;gap:4px}
.be-meter-top{display:flex;justify-content:space-between;font-size:13px}
.be-meter-top b{font-variant-numeric:tabular-nums}
.be-bar{height:6px;border-radius:999px;background:var(--b2);overflow:hidden;border:1px solid color-mix(in srgb,var(--bd) 70%,transparent)}
.be-bar i{display:block;height:100%;background:var(--brand);border-radius:999px;transition:width .3s}
.be-bar i.hot{background:var(--bad)}
.be-kv{display:grid;grid-template-columns:1fr auto;gap:6px 10px;align-items:center;font-size:13px}
.be-kv .v{font-variant-numeric:tabular-nums;color:var(--t2);text-align:right;white-space:nowrap}
.be-checks{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none}
.be-check{display:grid;grid-template-columns:20px 1fr;gap:8px;align-items:start}
.be-dot{width:18px;height:18px;border-radius:50%;display:grid;place-items:center;font-size:11px;font-weight:700;color:#fff;margin-top:1px}
.be-dot.ok{background:var(--ok)}.be-dot.bad{background:var(--bad)}.be-dot.opt{background:var(--t3)}
.be-qr{display:flex;gap:14px;align-items:center;flex-wrap:wrap;padding:10px;border-radius:var(--rs);background:var(--b2)}
.be-qr img{width:168px;height:168px;border-radius:6px;background:#fff;padding:6px;box-sizing:border-box;image-rendering:pixelated}
.be-qr.dim img{opacity:.25}
.be-hist{display:flex;flex-direction:column}
.be-err{color:var(--bad);font-size:12px;margin-top:2px;overflow-wrap:anywhere}
.be-entry{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:16px;row-gap:6px;padding:12px 0;border-bottom:1px solid color-mix(in srgb,var(--bd) 55%,transparent)}
.be-entry:last-child{border-bottom:0}
.be-eh{display:flex;align-items:baseline;gap:8px;min-width:0;font-size:12.5px;color:var(--t3);line-height:20px}
.be-kind{font-weight:600;color:var(--t2);white-space:nowrap}
.be-kind.brand{color:var(--brand)}.be-kind.pink{color:var(--pink)}.be-kind.ok{color:var(--ok)}.be-kind.bad{color:var(--bad)}
.be-ctx{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--t3);text-decoration:none}
a.be-ctx:hover{color:var(--brand);text-decoration:underline}
.be-et{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;font-weight:500;color:var(--t1);text-decoration:none}
a.be-et:hover{color:var(--brand)}
.be-tag{flex:none;font-size:11.5px;line-height:18px;padding:0 6px;border-radius:4px;background:color-mix(in srgb,var(--pink) 12%,transparent);color:var(--pink)}
.be-es{display:flex;align-items:baseline;gap:12px;font-size:12px;line-height:20px;color:var(--t3);white-space:nowrap;font-variant-numeric:tabular-nums}
.be-st{display:inline-flex;align-items:center;gap:6px;color:var(--t2)}
.be-st::before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor}
.be-st.ok{color:var(--ok)}.be-st.bad{color:var(--bad)}.be-st.brand{color:var(--brand)}.be-st.pink{color:var(--pink)}.be-st.dim{color:var(--t3)}
.be-eb{grid-column:1/-1;min-width:0;display:flex;flex-direction:column;gap:6px;font-size:14px;line-height:1.6;color:var(--t1);overflow-wrap:anywhere}
.be-eb.muted{font-size:13px;color:var(--t2)}
.be-eb a{color:inherit;text-decoration:none}
.be-eb a:hover{color:var(--brand);text-decoration:underline}
.be-q{padding-left:10px;border-left:2px solid color-mix(in srgb,var(--t3) 35%,transparent)}
.be-enote{grid-column:1/-1;font-size:12.5px;line-height:1.5;color:var(--bad);overflow-wrap:anywhere}
.be-ef{grid-column:1/-1;display:flex;align-items:center;gap:6px 16px;flex-wrap:wrap;font-size:12px;color:var(--t3);min-width:0}
.be-meta{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 0;min-width:0;overflow-wrap:anywhere}
.be-meta>span+span::before{content:'·';margin:0 6px}
.be-meta a{color:inherit;text-decoration:none}.be-meta a:hover{color:var(--brand);text-decoration:underline}
.be-acts{display:flex;gap:4px;margin-left:auto;margin-right:-8px;align-items:center}
.be-act{appearance:none;border:0;background:none;font:inherit;font-size:12.5px;line-height:18px;color:var(--t2);padding:3px 8px;border-radius:6px;cursor:pointer;white-space:nowrap}
.be-act:hover:not(:disabled){background:var(--b2);color:var(--t1)}
.be-act.primary{color:var(--brand);font-weight:600}
.be-act.primary:hover:not(:disabled){background:color-mix(in srgb,var(--brand) 10%,transparent);color:var(--brand)}
.be-act.danger:hover:not(:disabled){background:color-mix(in srgb,var(--bad) 10%,transparent);color:var(--bad)}
.be-act.danger.armed,.be-act.danger.armed:hover:not(:disabled){background:var(--bad);color:#fff}
.be-act:disabled{opacity:.5;cursor:default}
.be-act:focus-visible{outline:2px solid color-mix(in srgb,var(--brand) 55%,transparent);outline-offset:1px}
.be-sube{display:flex;flex-direction:column;gap:2px}
.be-1l{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.be-sube .be-eh{font-size:12.5px}
.be-seg{display:inline-flex;gap:2px;padding:3px;border-radius:10px;background:color-mix(in srgb,var(--t1) 6%,transparent);align-self:flex-start;max-width:100%;overflow-x:auto;scrollbar-width:none}
.be-seg::-webkit-scrollbar{display:none}
.be-seg button{appearance:none;border:0;background:none;color:var(--t2);font:inherit;font-size:13px;height:28px;padding:0 14px;border-radius:7px;cursor:pointer;white-space:nowrap;flex:none;transition:color .15s,background-color .15s,box-shadow .15s}
.be-seg button:hover{color:var(--t1);background:color-mix(in srgb,var(--t1) 5%,transparent)}
.be-seg button[aria-pressed=true]{background:color-mix(in srgb,var(--brand) 14%,var(--b1));color:var(--brand);box-shadow:0 0 0 1px color-mix(in srgb,var(--brand) 22%,transparent)}
.be-seg button:focus-visible{outline:2px solid color-mix(in srgb,var(--brand) 55%,transparent);outline-offset:1px}
.be-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.be-field>label{font-size:13px;color:var(--t2)}
.be-field small{color:var(--t3);font-size:12px}
.be-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px}
.be-fields .wide{grid-column:1/-1}
.be-pm{container-type:inline-size;display:flex;flex-direction:column;gap:12px}
.be-pm-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:13px;color:var(--t2)}
.be-pm-bar .be-seg{max-width:100%;overflow-x:auto}
.be-pm-bar .be-seg button{white-space:nowrap}
.be-pm-grid{display:grid;grid-template-columns:minmax(92px,auto) repeat(3,minmax(0,1fr));align-items:stretch}
.be-pm-grid>.hd:not(:first-child),.be-pm-grid .be-pm-cell{padding-left:12px}
.be-pm-op,.be-pm-cell{padding:7px 0;border-top:1px solid color-mix(in srgb,var(--bd) 60%,transparent);min-width:0}
.be-pm-grid>.hd{padding:0 0 6px;font-size:12px;color:var(--t3);font-weight:500}
.be-pm-row{display:contents}
.be-pm-op{font-size:13.5px;font-weight:500;line-height:1.3;display:flex;flex-direction:column;justify-content:center}
.be-pm-op small{display:block;font-weight:400;font-size:11.5px;color:var(--t3);margin-top:2px}
.be-pm-cell{display:flex;align-items:center;gap:8px}
.be-pm-cell.span{grid-column:span 3}
.be-pm-one{flex:0 1 156px;min-width:0}
.be-pm-aud{display:none;font-size:12px;color:var(--t3);white-space:nowrap}
.be-pm-note{font-size:12px;color:var(--t3)}
.be-lv{appearance:none;-webkit-appearance:none;font:inherit;font-size:13px;line-height:1;height:30px;width:100%;max-width:156px;min-width:0;padding:0 26px 0 10px;border-radius:var(--rs);border:1px solid var(--bd);cursor:pointer;
background:var(--b1) no-repeat right 9px center/9px 6px;color:var(--t2);transition:background-color .15s,border-color .15s,color .15s}
.be-lv{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 9 6'%3E%3Cpath d='M1 1l3.5 3.5L8 1' fill='none' stroke='%238b949e' stroke-width='1.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")}
.be-lv:hover{border-color:color-mix(in srgb,var(--t3) 60%,var(--bd))}
.be-lv:focus-visible{outline:2px solid color-mix(in srgb,var(--brand) 45%,transparent);outline-offset:1px}
.be-lv option{color:var(--t1);background:var(--b1)}
.be-lv.lv-off{color:var(--t3)}
.be-lv.lv-asked{color:var(--brand);border-style:dashed;border-color:color-mix(in srgb,var(--brand) 45%,var(--bd))}
.be-lv.lv-approve{color:var(--brand);border-color:color-mix(in srgb,var(--brand) 30%,var(--bd));background-color:color-mix(in srgb,var(--brand) 6%,var(--b1))}
.be-lv.lv-auto{color:var(--pink);border-color:color-mix(in srgb,var(--pink) 32%,var(--bd));background-color:color-mix(in srgb,var(--pink) 5%,var(--b1))}
.be-lv.changed{box-shadow:0 0 0 1px var(--b1),0 0 0 3px color-mix(in srgb,var(--brand) 30%,transparent)}
.be-pm-legend{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 16px;margin:0;padding:10px 12px;border-radius:var(--rs);background:var(--b2);font-size:12px;color:var(--t2)}
.be-pm-legend>div{display:flex;gap:8px;align-items:baseline;min-width:0}
.be-pm-legend dt{flex:none;font-weight:600}
.be-pm-legend dd{margin:0;color:var(--t3)}
.be-pm-legend .lv-off{color:var(--t2)}.be-pm-legend .lv-asked,.be-pm-legend .lv-approve{color:var(--brand)}.be-pm-legend .lv-auto{color:var(--pink)}
.be-pm-grid.c4{grid-template-columns:minmax(92px,auto) repeat(4,minmax(0,1fr))}
.be-lv.lv-brief{color:var(--brand);border-color:color-mix(in srgb,var(--brand) 30%,var(--bd));background-color:color-mix(in srgb,var(--brand) 6%,var(--b1))}
.be-lv.lv-full{color:var(--pink);border-color:color-mix(in srgb,var(--pink) 32%,var(--bd));background-color:color-mix(in srgb,var(--pink) 5%,var(--b1))}
.be-pm-legend .lv-brief{color:var(--brand)}.be-pm-legend .lv-full{color:var(--pink)}
.be-gp{display:flex;flex-direction:column;gap:6px}
.be-gp-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.be-gp-row .be-input{flex:0 1 150px;min-width:0}
.be-gp-row .be-select{flex:0 1 180px;min-width:0}
.be-emo-pkgs{display:flex;flex-direction:column;border:1px solid var(--bd);border-radius:8px;overflow:hidden}
.be-emo-pkg+.be-emo-pkg{border-top:1px solid var(--bd)}
.be-emo-ph{display:flex;align-items:center;gap:10px;padding:8px 12px;flex-wrap:wrap}
.be-emo-ph .be-switch{min-width:0;flex:1 1 160px}
.be-emo-ph .be-meta{font-size:12px;color:var(--t3)}
.be-emo-grid{display:flex;flex-wrap:wrap;gap:4px;padding:4px 12px 12px}
.be-emo{display:inline-flex;align-items:center;justify-content:center;min-width:36px;height:36px;padding:2px;border:1px solid transparent;border-radius:6px;background:none;color:var(--t1);font-size:12px;cursor:pointer;opacity:.55}
.be-emo:hover{background:var(--b2);opacity:1}
.be-emo.on{opacity:1;border-color:color-mix(in srgb,var(--brand) 55%,transparent);background:color-mix(in srgb,var(--brand) 10%,transparent)}
.be-emo img{width:28px;height:28px;object-fit:contain}
.be-emo.big{height:46px}
.be-emo.big img{width:40px;height:40px;background:#fff;border-radius:4px}
.be-emo:focus-visible{outline:2px solid var(--brand);outline-offset:1px}
.be-emi{height:1.35em;width:auto;vertical-align:-.3em;margin:0 1px}
.be-emi.big{height:2.6em;vertical-align:middle;background:#fff;border-radius:4px}
.be-stk{display:flex;gap:12px;align-items:flex-start}
.be-stk img{width:56px;height:56px;object-fit:contain;border-radius:6px;background:var(--b2);flex:none}
.be-stale{padding:10px 12px;border-radius:8px;border:1px solid color-mix(in srgb,var(--brand) 35%,transparent);background:color-mix(in srgb,var(--brand) 8%,transparent);color:var(--t1);font-size:13px;margin-bottom:12px}
@container (max-width:520px){
.be-pm-grid{grid-template-columns:1fr;row-gap:0}
.be-pm-grid>.hd{display:none}
.be-pm-op{padding:12px 0 4px}
.be-pm-row.first .be-pm-op{border-top:0;padding-top:0}
.be-pm-grid .be-pm-cell{border-top:0;padding:3px 0}
.be-pm-cell.empty{display:none}
.be-pm-cell.span{grid-column:auto}
.be-pm-one{flex:1 1 0}
.be-pm-note{display:none}
.be-pm-aud{display:block;flex:0 0 112px}
.be-pm-legend{grid-template-columns:1fr}
.be-pm-grid.c4{grid-template-columns:1fr}
}
@media (max-width:560px){.be-fields{grid-template-columns:1fr}}
.be-input,.be-select{font:inherit;font-size:14px;color:var(--t1);background:var(--b1);border:1px solid var(--bd);border-radius:var(--rs);padding:6px 10px;min-width:0;width:100%;box-sizing:border-box}
.be-input:focus,.be-select:focus{outline:2px solid color-mix(in srgb,var(--brand) 40%,transparent);outline-offset:0;border-color:var(--brand)}
.be-input.mono{font-family:var(--ds-font-family-code,ui-monospace,Consolas,monospace);font-size:13px}
.be-unit{display:flex;align-items:center;gap:6px}
.be-unit span{color:var(--t3);font-size:13px;white-space:nowrap}
.be-switch{display:flex;align-items:center;gap:10px;cursor:pointer;font-size:14px;color:var(--t1)}
.be-switch input{appearance:none;width:34px;height:20px;border-radius:999px;background:var(--bd);position:relative;cursor:pointer;margin:0;flex:none;transition:background .15s}
.be-switch input::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .15s}
.be-switch input:checked{background:var(--brand)}
.be-switch input:checked::after{transform:translateX(14px)}
.be-btn{font:inherit;font-size:13px;padding:5px 12px;border-radius:var(--rs);border:1px solid var(--bd);background:var(--b1);color:var(--t1);cursor:pointer;white-space:nowrap}
.be-btn:hover:not(:disabled){background:var(--b2)}
.be-btn.primary{background:var(--brand);border-color:var(--brand);color:#fff}
.be-btn.danger{color:var(--bad);border-color:color-mix(in srgb,var(--bad) 45%,transparent)}
.be-btn.danger.armed{background:var(--bad);color:#fff;border-color:var(--bad)}
.be-btn.primary:hover:not(:disabled){background:color-mix(in srgb,var(--brand) 88%,#000)}
.be-btn.danger.armed:hover:not(:disabled){background:color-mix(in srgb,var(--bad) 88%,#000)}
.be-btn:disabled{opacity:.5;cursor:default}
.be-sheets{display:flex;flex-direction:column;gap:10px}
.be-sheets img{width:100%;border-radius:var(--rs);border:1px solid var(--bd);display:block;cursor:zoom-in;background:var(--b2)}
.be-sheets img.full{cursor:zoom-out}
.be-pre{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font-family:var(--ds-font-family-code,ui-monospace,Consolas,monospace);font-size:12.5px;line-height:1.6;background:var(--b2);border-radius:var(--rs);padding:12px;max-height:520px;overflow:auto;color:var(--t1)}
.be-spin{display:inline-block;width:12px;height:12px;border:2px solid color-mix(in srgb,var(--brand) 30%,transparent);border-top-color:var(--brand);border-radius:50%;animation:be-spin .8s linear infinite;vertical-align:-1px}
@keyframes be-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.be-spin{animation-duration:2.4s}.be-bar i,.be-switch input,.be-switch input::after{transition:none}}
.be-toast{position:sticky;bottom:12px;align-self:flex-start;padding:8px 14px;border-radius:var(--rs);font-size:13px;background:var(--t1);color:var(--b1);box-shadow:0 4px 14px rgba(0,0,0,.18)}
.be-toast.bad{background:var(--bad);color:#fff}
.be-empty{color:var(--t3);font-size:13px;padding:6px 0}
.be-hver{appearance:none;font:inherit;font-size:12px;line-height:18px;padding:0 8px;border-radius:999px;border:1px solid var(--bd);background:var(--b2);color:var(--t3);cursor:pointer;white-space:nowrap}
.be-hver:hover{color:var(--t1)}
.be-hver.new{color:var(--brand);border-color:color-mix(in srgb,var(--brand) 35%,transparent);background:color-mix(in srgb,var(--brand) 8%,transparent)}
.be-hver:focus-visible{outline:2px solid color-mix(in srgb,var(--brand) 55%,transparent);outline-offset:1px}
.be-akv{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 16px;margin:0;font-size:13px}
.be-akv dt{color:var(--t3)}
.be-akv dd{margin:0;min-width:0;overflow-wrap:anywhere;color:var(--t1)}
.be-akv a,.be-md a,.be-up a,.be-card-h a{color:var(--brand);text-decoration:none}.be-akv a:hover,.be-md a:hover,.be-up a:hover,.be-card-h a:hover{text-decoration:underline}
.be-up{display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:var(--rs);background:color-mix(in srgb,var(--brand) 7%,transparent);border:1px solid color-mix(in srgb,var(--brand) 25%,transparent);font-size:13px}
.be-up b{color:var(--brand);font-weight:600}
.be-up code,.be-md code{font-family:var(--ds-font-family-code,ui-monospace,Consolas,monospace);font-size:12px;padding:0 4px;border-radius:4px;background:var(--b2)}
.be-cmd{display:flex;align-items:center;gap:8px;padding:5px 6px 5px 10px;border-radius:var(--rs);border:1px solid var(--bd);background:var(--b1)}
.be-cmd code{flex:1;min-width:0;overflow-wrap:anywhere;padding:0;background:none;font-size:12.5px}
.be-qq{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.be-qq b{font-size:22px;font-weight:600;letter-spacing:.5px;font-variant-numeric:tabular-nums}
.be-md{display:flex;flex-direction:column;gap:6px;font-size:13px;line-height:1.6;color:var(--t1)}
.be-md + .be-md{margin-top:6px;padding-top:12px;border-top:1px solid color-mix(in srgb,var(--bd) 60%,transparent)}
.be-md h4{margin:4px 0 0;font-size:13px;font-weight:600;color:var(--t2)}
.be-md p{margin:0}
.be-md ul{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px}
.be-mdv{display:flex;align-items:baseline;gap:8px;font-weight:600;font-size:14px}
.be-mdv span{font-weight:400;font-size:12px;color:var(--t3)}
.be-ok{color:var(--ok);font-size:13px}.be-no{color:var(--bad);font-size:13px}
.be-warn{font-size:13px;color:var(--bad);padding:8px 10px;border-radius:var(--rs);background:color-mix(in srgb,var(--bad) 7%,transparent);border:1px solid color-mix(in srgb,var(--bad) 25%,transparent)}
.be-summary{font-size:13px;line-height:1.6;padding:10px 12px;border-radius:var(--rs);background:color-mix(in srgb,var(--brand) 6%,transparent);border:1px solid color-mix(in srgb,var(--brand) 20%,transparent)}
.be-summary b{font-weight:600}
.be-summary ul{margin:4px 0 0;padding-left:18px;display:flex;flex-direction:column;gap:2px}
.be-page{display:flex;flex-direction:column;gap:16px;min-width:0}
.be-page[hidden]{display:none}
.be-sub{display:inline-flex;gap:2px;padding:3px;border-radius:10px;background:color-mix(in srgb,var(--t1) 6%,transparent);min-width:0;max-width:100%;overflow-x:auto;scrollbar-width:none}
.be-sub::-webkit-scrollbar{display:none}
.be-sub button{appearance:none;border:0;background:none;font:inherit;font-size:13px;color:var(--t2);height:28px;padding:0 12px;border-radius:7px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;flex:none;transition:color .15s,background-color .15s,box-shadow .15s}
.be-sub button:hover{color:var(--t1);background:color-mix(in srgb,var(--t1) 5%,transparent)}
.be-sub button[aria-current=page]{background:color-mix(in srgb,var(--brand) 14%,var(--b1));color:var(--brand);box-shadow:0 0 0 1px color-mix(in srgb,var(--brand) 22%,transparent)}
.be-sub button:focus-visible,.be-tab:focus-visible,.be-link:focus-visible{outline:2px solid color-mix(in srgb,var(--brand) 55%,transparent);outline-offset:1px}
.be-n{min-width:18px;height:18px;padding:0 5px;box-sizing:border-box;border-radius:999px;background:var(--brand);color:#fff;font-size:11px;font-weight:600;line-height:18px;text-align:center;font-variant-numeric:tabular-nums}
.be-tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.be-tools .sp{flex:1 1 0}
.be-select.sm{width:auto;font-size:13px;padding:4px 8px}
.be-seg.sm{padding:2px;border-radius:8px}
.be-seg.sm button{height:24px;padding:0 10px;font-size:12.5px;border-radius:6px}
.be-scroll{max-height:min(520px,58vh);overflow:auto;overscroll-behavior:contain;margin:0 -16px;padding:0 16px;border-top:1px solid color-mix(in srgb,var(--bd) 60%,transparent);border-bottom:1px solid color-mix(in srgb,var(--bd) 60%,transparent)}
.be-foot{display:flex;justify-content:space-between;align-items:center;gap:8px;color:var(--t3);font-size:12px;min-height:28px}
.be-todo{display:grid;grid-template-columns:1fr auto auto;gap:4px 10px;align-items:center;font-size:13px}
.be-todo b{font-variant-numeric:tabular-nums;font-weight:600;text-align:right;color:var(--t2)}
.be-todo b.hot{color:var(--brand)}
.be-link{appearance:none;border:0;background:none;padding:2px 0;font:inherit;font-size:12.5px;color:var(--brand);cursor:pointer;white-space:nowrap}
.be-link:hover{text-decoration:underline}
.be-jumpstats,.be-setting-grid{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(min(164px,100%),1fr))}
.be-jumpstat,.be-setting-link{appearance:none;font:inherit;font-size:13px;display:flex;align-items:center;gap:8px;text-align:left;justify-content:space-between;cursor:pointer;border:1px solid var(--bd);color:var(--t1);background:var(--b1);padding:12px 14px;border-radius:var(--r);min-width:0}
.be-jumpstat b{font-size:18px;margin-left:auto;font-variant-numeric:tabular-nums}
.be-jumpstat span:last-child,.be-setting-link>span:last-child{color:var(--t3);font-size:18px}
.be-jumpstat:hover,.be-setting-link:hover{color:var(--brand);border-color:color-mix(in srgb,var(--brand) 48%,var(--bd))}
.be-setting-grid{grid-template-columns:repeat(auto-fit,minmax(min(253px,100%),1fr))}
.be-setting-link{border-radius:var(--rs);padding:10px 12px}
.be-setting-link small{display:block;color:var(--t2);font-size:12px;margin-top:3px;overflow-wrap:anywhere}
.be-task{padding:15px 0;border-top:1px solid var(--bd)}
.be-task:last-child{padding-bottom:2px}
.be-download{display:grid;gap:6px;overflow-wrap:anywhere;grid-template-columns:minmax(0,1fr)}
.be-download .be-task-top strong{flex:1 1 210px;min-width:0}
.be-download-path{user-select:text;color:var(--t2);font-size:12px;line-height:1.5}
.be-clear-history{display:grid;gap:8px;flex:1 1 100%;font-size:13px;line-height:1.6;color:var(--t2);border-radius:var(--rs);background:var(--b2);padding:12px}
.be-clear-history strong{color:var(--t1)}
.be-clear-history .be-row{justify-content:flex-end}
.be-task-top,.be-task-data{display:flex;align-items:center;justify-content:space-between;gap:6px 16px;flex-wrap:wrap}
.be-task .be-row{gap:8px 12px}
.be-task-data{font-size:13px;color:var(--t2);justify-content:flex-start;align-items:baseline;font-variant-numeric:tabular-nums;margin-top:7px}
.be-task-data span{min-width:150px}
.be-task-data b{color:var(--t1);font-weight:500}
.be-task .be-err{margin-top:7px}
.be-fees{grid-template-columns:repeat(auto-fit,minmax(min(146px,100%),1fr))}
.be-fees b{overflow-wrap:anywhere}
.be-fees>div:first-child b{color:var(--brand)}
.be-unpriced{font-size:12px;color:var(--t2);padding:8px 10px;border-radius:var(--rs);background:var(--b2);overflow-wrap:anywhere}
.be-trend-value{font-size:13px;color:var(--t2);font-variant-numeric:tabular-nums}
.be-bars{display:flex;height:94px;gap:2px;background:repeating-linear-gradient(to top,var(--bd) 0px,transparent 1px,transparent 33.333%);border-bottom:1px solid var(--bd)}
.be-bars button{border:0;background:none;flex:1;min-width:0;display:flex;align-items:flex-end;justify-content:center;cursor:pointer;padding:0}
.be-bars i{background:color-mix(in srgb,var(--brand) 46%,var(--b1));border-radius:4px 4px 0 0;width:76%;max-width:42px}
.be-bars button[aria-pressed=true] i,.be-bars button:focus-visible i{background:var(--brand)}
.be-bars button[aria-pressed=true]{background:color-mix(in srgb,var(--brand) 6%,transparent)}
.be-bill-scroll{overflow:auto;max-height:365px}
.be-bill-table{width:100%;border-spacing:0;border-collapse:separate;font-size:13px;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.be-bill-table td,.be-bill-table th{padding:9px 10px;font-weight:400;vertical-align:top}
.be-bill-table th:first-child{text-align:left;min-width:96px;max-width:260px;white-space:normal;overflow-wrap:anywhere}
.be-bill-table thead th{position:sticky;top:0;background:var(--b2);color:var(--t2);font-size:12px}
.be-bill-table tbody tr+tr>*{border-top:1px solid var(--bd)}
.be-bill-table td:last-child{font-weight:500}
.be-setting-link:focus-visible,.be-jumpstat:focus-visible,.be-bars button:focus-visible,.be-card.be-target{outline:2px solid var(--brand);outline-offset:2px}
.be .be-faint{overflow-wrap:anywhere}
.be .be-subbar{min-width:0}
.be .be-jumpstat span:first-child{overflow-wrap:anywhere;min-width:0}
.be .be-task-data>span{min-width:0;flex:1 1 144px}
.be .be-task-data>span:last-child{flex:3 1 245px}
.be-card.be-target{outline-offset:-2px}
.be .be-task-top .be-row{flex-wrap:wrap}
.be .be-hourly{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(170px,100%),1fr));gap:14px 24px}
.be .be-tabs{min-width:0;max-width:100%}
.be .be-toast{z-index:9}
.be .be-setting-grid small{line-height:1.45}
@media(max-width:700px){.be-tab{padding:0 8px}.be-grid{grid-template-columns:minmax(0,1fr)}.be-jumpstats{grid-template-columns:repeat(2,minmax(0,1fr))}.be-jumpstat{padding:8px;gap:4px}.be-jumpstat b{font-size:16px}.be-fees{grid-template-columns:repeat(2,minmax(0,1fr))}.be-bill-table td,.be-bill-table th{padding:8px 6px}}
.be-sumline{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px}
`;

// ui/index.js
if (typeof document !== "undefined" && !document.getElementById("dsh-bili-eyes-style")) {
  const s = document.createElement("style");
  s.id = "dsh-bili-eyes-style";
  s.textContent = style_default;
  document.head.appendChild(s);
}
var PageBoundary = class extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return h("div", { className: "be-card" }, h("p", { className: "be-desc" }, `这一页出错了：${this.state.error.message}`), h("div", null, h(Btn, { onClick: () => this.setState({ error: null }) }, "重试")));
  }
};
var TABS = [["overview", "概览", Overview], ["tasks", "任务中心", TaskCenter], ["downloads", "下载记录", Downloads], ["billing", "用量与费用", Billing], ["watch", "看视频", WatchPage], ["surf", "冲浪", SurfPage], ["inbox", "收件箱", InboxPage], ["act", "互动", InteractPage], ["settings", "设置", SettingsPage]];
var stored = (k, d) => {
  try {
    return localStorage.getItem(k) ?? d;
  } catch {
    return d;
  }
};
function BiliEyes() {
  const [tab, setTab] = useState(() => {
    const t = stored("dsh-bili-eyes:tab", "overview");
    return TABS.some((x) => x[0] === t) ? t : "overview";
  });
  const [subs, setSubs] = useState(() => {
    try {
      return JSON.parse(stored("dsh-bili-eyes:subs", "{}")) || {};
    } catch {
      return {};
    }
  });
  const [msg, setMsg] = useState(null);
  const toast = useCallback((text, bad = false) => setMsg({ text, bad, at: Date.now() }), []);
  useEffect(() => {
    if (!msg) return void 0;
    const t = setTimeout(() => setMsg(null), msg.bad ? 6e3 : 2500);
    return () => clearTimeout(t);
  }, [msg]);
  useEffect(() => {
    try {
      localStorage.setItem("dsh-bili-eyes:tab", tab);
      localStorage.setItem("dsh-bili-eyes:subs", JSON.stringify(subs));
    } catch {
    }
  }, [tab, subs]);
  const visited = useRef(/* @__PURE__ */ new Set([tab]));
  const [jump, setJump] = useState(null);
  const go = useCallback((t, s, group) => {
    visited.current.add(t);
    setTab(t);
    if (s) setSubs((x) => ({ ...x, [t]: s }));
    setJump(group ? { t, group } : null);
  }, []);
  useEffect(() => {
    const button = rootRef.current?.querySelector(".be-tab[aria-selected=true]");
    if (button) {
      const nav = button.parentElement;
      const b = button.getBoundingClientRect(), n = nav.getBoundingClientRect();
      if (b.left < n.left || b.right > n.right) nav.scrollLeft += b.left - n.left - 8;
      if (rootRef.current.getBoundingClientRect().top < -100) rootRef.current.scrollIntoView({ block: "start" });
    }
  }, [tab]);
  useEffect(() => {
    if (!jump || jump.t !== tab) return;
    let target;
    const find = () => {
      target = rootRef.current?.querySelector("#be-g-" + jump.group);
      if (!target || !target.getClientRects().length) return;
      observer.disconnect();
      target.scrollIntoView({ block: "start" });
      target.classList.add("be-target");
      target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
      setTimeout(() => target.classList.remove("be-target"), 1700);
    };
    const observer = new MutationObserver(find);
    observer.observe(rootRef.current, { childList: true, subtree: true });
    find();
    const timer = setTimeout(() => observer.disconnect(), 8e3);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [tab, jump]);
  const rootRef = useRef(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return void 0;
    const opaque = (c) => /^rgb\(/.test(c) || /^rgba\(/.test(c) && Number(c.split(",")[3]?.replace(")", "")) >= 1 || /^color\(/.test(c) && !c.includes("/");
    const paint = () => {
      for (let n = el.parentElement; n; n = n.parentElement) {
        const c = getComputedStyle(n).backgroundColor;
        if (opaque(c)) {
          el.style.setProperty("--be-page", c);
          return;
        }
      }
      el.style.removeProperty("--be-page");
    };
    paint();
    let raf = 0;
    const later = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(paint);
    };
    const mo = new MutationObserver(later);
    mo.observe(document.documentElement, { attributes: true });
    mo.observe(document.body, { attributes: true });
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    mq?.addEventListener?.("change", later);
    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      mq?.removeEventListener?.("change", later);
    };
  }, []);
  return h(
    "div",
    { className: "be", ref: rootRef },
    h("header", { className: "be-head" }, h("h2", null, "B站伙伴"), h(VersionBadge, { go }), h("button", { className: "be-link", type: "button", style: { marginLeft: "auto" }, onClick: () => go("settings", "index") }, "查找设置")),
    h("nav", { className: "be-tabs", role: "tablist" }, TABS.map(([id, label]) => h("button", { key: id, type: "button", role: "tab", className: "be-tab", "aria-selected": tab === id, onClick: () => go(id) }, label))),
    // 首次访问时才请求数据，切走保留表单与运行状态。
    TABS.map(([id, , Page]) => (id === tab || visited.current.has(id)) && h("div", { key: id, className: "be-page", hidden: tab !== id }, h(PageBoundary, null, h(Page, { toast, go, jump, active: tab === id, sub: subs[id], setSub: (s) => setSubs((x) => ({ ...x, [id]: s })) })))),
    msg && h("div", { className: `be-toast${msg.bad ? " bad" : ""}`, role: "status" }, msg.text)
  );
}
var inject = ["slots"];
function apply(ctx) {
  ctx.slots.inject("settings.section", () => ctx.slots.register({
    name: "settings.section",
    id: "dsh-bili-eyes",
    order: 117,
    label: () => "B站伙伴",
    inject: () => ({})
  }, BiliEyes));
}
return module.exports;
}});
