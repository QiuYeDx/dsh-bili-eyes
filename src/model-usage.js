// 只存每日汇总。既不保存对话内容，也不把主会话或 ASR 的消耗算进模型开销。
import fs from 'node:fs';
import path from 'node:path';
import { taskSignal } from './task-state.js';
import { DATA_DIR, currentConfig, parseRates } from './config.js';

const FILE = path.join(DATA_DIR, 'model-usage.json');
const day = (date = new Date()) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
const since = (n, today) => {
  const d = new Date(today);
  d.setDate(d.getDate() - n + 1);
  return day(d);
};
const empty = () => ({ calls: 0, input: 0, cached: 0, written: 0, output: 0, estimated: 0, errors: 0 });
const add = (a, b) => { for (const k of Object.keys(a)) a[k] += b[k] || 0; };
const total = (r) => r.input + r.output;

export class BudgetError extends Error {
  constructor(message, daily = false) {
    super(message);
    this.name = 'BudgetError';
    this.daily = daily;
  }
}

export function estimateInput({ system, messages, tools }) {
  // 排除宿主重放状态，工具说明和历史工具返回均算入。
  const body = JSON.stringify([system, messages.map(({ role, content }) => [role, content]), tools]);
  return 16 + Math.ceil(Buffer.byteLength(body) / 2);
}

export function normalizeUsage(usage, inputEstimate, outputEstimate) {
  const value = (...keys) => keys.map((k) => usage?.[k]).find((v) => Number.isFinite(v) && v >= 0);
  const nested = usage?.prompt_tokens_details?.cached_tokens;
  const cached = value('cacheReadTokens', 'cachedInputTokens', 'prompt_cache_hit_tokens') ?? (Number.isFinite(nested) && nested > 0 ? nested : 0);
  const written = value('cacheWriteTokens') ?? 0;
  // DSH 的 inputTokens 不含单列的缓存读写，兼容接口的 prompt_tokens 已包含。
  const raw = value('uncachedInputTokens', 'inputTokens');
  const input = raw != null ? raw + (usage?.cacheReadTokens != null || usage?.uncachedInputTokens != null ? cached : 0) + written
    : value('input', 'promptTokens', 'input_tokens', 'prompt_tokens');
  const output = value('outputTokens', 'output', 'completionTokens', 'output_tokens', 'completion_tokens');
  return { input: Math.max(input ?? inputEstimate, cached + written), cached, written, output: output ?? outputEstimate,
    estimated: Number(input == null || output == null) };
}

function read() {
  try {
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (!Array.isArray(data) || data.some((row) => !['auto', 'surf', 'guard', 'inbox'].includes(row?.scope) ||
        typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || typeof row.model !== 'string' ||
        Object.keys(empty()).some((k) => !Number.isFinite(row[k]) || row[k] < 0))) throw new Error('用量文件格式异常');
    return data;
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw new BudgetError('无法读取模型用量记录，请检查 model-usage.json');
  }
}

function record(date, scope, name, stats) {
  const data = read().filter((x) => x.date >= since(30, new Date()));
  let row = data.find((x) => x.date === date && x.scope === scope && x.model === name);
  if (!row) { row = { date, scope, model: name, ...empty() }; data.push(row); }
  for (const k of Object.keys(empty())) row[k] += stats[k] || 0;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = FILE + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, FILE);
}

function price(row, rates) {
  const rate = rates.get(row.model);
  if (!rate) return null;
  return ((row.input - row.cached) * rate[0] + row.cached * rate[1] + row.output * rate[2]) / 1e6;
}

function subtotal() { return { ...empty(), cost: null, unpriced: 0 }; }
function include(group, row, cost) {
  for (const key of Object.keys(empty())) group[key] += row[key];
  if (cost == null) group.unpriced += row.calls;
  else group.cost = (group.cost ?? 0) + cost;
}

// 和概览共用同一个账本与单价。没有费率的调用保留 Token 数，费用保持空值。
export function usageReport(cfg, today = new Date(), detailed = false) {
  let data, rates;
  try { data = read(); rates = parseRates(cfg.tokenRates); }
  catch (e) { return { error: e.message }; }
  const periods = [1, 7, 30].map((days) => {
    const start = since(days, today);
    const stats = empty();
    const sources = {};
    const models = new Map();
    const byDate = new Map();
    if (detailed) for (let i = days; i >= 1; i--) byDate.set(since(i, today), subtotal());
    const unpricedModels = new Set();
    let cost = 0, unpriced = 0;
    for (const r of data) {
      if (r.date < start || r.date > day(today)) continue;
      add(stats, r);
      const fee = price(r, rates);
      if (!models.has(r.model)) models.set(r.model, subtotal());
      include(models.get(r.model), r, fee);
      include(sources[r.scope] ??= subtotal(), r, fee);
      if (byDate.has(r.date)) include(byDate.get(r.date), r, fee);
      if (fee == null) { unpriced += r.calls; unpricedModels.add(r.model); }
      else cost += fee;
    }
    return { days, ...stats, total: total(stats), auto: total(sources.auto ?? empty()), sources, models: [...models],
      cost: stats.calls > unpriced ? cost : null, unpriced,
      ...(detailed ? { daily: [...byDate], unpricedModels: [...unpricedModels] } : {}) };
  });
  return { periods, warning: accountingError, dailyTokens: cfg.dailyTokens, autoSurfDailyTokens: cfg.autoSurfDailyTokens };
}

// 同一进程的并发请求先占用估算输入与最大输出，结束（包括中止）后用实际值结算。
const reservations = new Set();
let accountingError = '';
const unsettled = [];
function flush() {
  try {
    while (unsettled.length) {
      record(...unsettled[0]);
      unsettled.shift();
    }
    accountingError = '';
  } catch (e) { accountingError = '模型用量暂未保存：' + e.message; }
}
export function meter(llm, cfg, scope) {
  const stats = empty();
  const isSurf = scope === 'surf' || scope === 'auto';
  async function* stream(opts) {
    const stop = taskSignal(scope);
    stop?.throwIfAborted();
    if (stop) opts = { ...opts, signal: opts.signal ? AbortSignal.any([opts.signal, stop]) : stop };
    const live = currentConfig(cfg);
    if (unsettled.length) flush();
    if (accountingError && (live.dailyTokens || (scope === 'auto' && live.autoSurfDailyTokens))) throw new BudgetError(accountingError);
    const date = day();
    const input = estimateInput(opts);
    let max = opts.maxTokens;
    if (isSurf) {
      if (stats.input + input > live.surfInputLimit) throw new BudgetError('本圈剩余输入预算不足，已停止冲浪');
      max = Math.min(max, live.surfOutputLimit - stats.output);
      if (max < 1) throw new BudgetError('本圈输出预算已用完');
    }
    if (live.dailyTokens || (scope === 'auto' && live.autoSurfDailyTokens)) {
      const used = read().filter((r) => r.date === date);
      const active = [...reservations].filter((r) => r.date === date);
      for (const [limit, auto] of [[live.dailyTokens, false], [live.autoSurfDailyTokens, true]]) {
        if (!limit || (auto && scope !== 'auto')) continue;
        const spent = [...used, ...active].reduce((sum, r) => sum + (!auto || r.scope === 'auto' ? total(r) : 0), 0);
        max = Math.min(max, limit - spent - input);
        if (max < (isSurf ? 1 : Math.min(opts.maxTokens, 128))) throw new BudgetError((auto ? '自己逛' : '插件') + '今日剩余 Token 预算不足', true);
      }
    }
    const pending = { scope, date, input, output: max };
    reservations.add(pending);
    let usage, bytes = 0, blockBytes = 0, errors = 0;
    try {
      for await (const chunk of llm.stream({ ...opts, maxTokens: max })) {
        if (chunk?.usage) usage = { ...usage, ...chunk.usage };
        if (chunk?.type === 'text-delta') bytes += Buffer.byteLength(chunk.text ?? '');
        if (chunk?.type === 'block-end') blockBytes += Buffer.byteLength(JSON.stringify(chunk.block ?? ''));
        if (chunk?.type === 'finish' && ['error', 'aborted'].includes(chunk.reason?.kind)) errors = 1;
        yield chunk;
      }
    } catch (e) { errors = 1; throw e; }
    finally {
      reservations.delete(pending);
      const bill = { ...normalizeUsage(usage, input, Math.ceil(Math.max(bytes, blockBytes) / 2)), calls: 1, errors };
      add(stats, bill);
      // 落盘失败时保留账目，不能因记账失败重做一次模型调用。
      unsettled.push([date, scope, opts.provider + '/' + opts.model, bill]);
      flush();
    }
  }
  return { stream, stats };
}
