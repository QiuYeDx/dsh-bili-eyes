// 可选的真实 DSH → pi-ai → SDK 契约测试。只允许内存中的 HTTP 响应，绝不读取用户密钥。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eyes-matrix-'));
process.env.DSH_HOME = tmp;
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const { makeAsk } = await import('../src/interact.js');
const { explore } = await import('../src/surf-agent.js');
const { DEFAULTS } = await import('../src/config.js');

// 同一轮探索在四种协议下各自的事件格式，最外层走真实 SDK 的流式解析。
function toolFrames(api, turn) {
  const [name, args] = [
    ['feed', { source: 'recommend' }],
    ['open_video', { ref: 'V1' }],
    ['finish', { picks: [{ ref: 'V1', note: 'fixture' }], route: 'ok' }],
  ][turn - 1];
  const id = 'call_fixture_' + turn;
  const item = { type: 'function_call', id: 'fc_' + turn, call_id: id, name, arguments: JSON.stringify(args) };
  const response = { id: 'resp_' + turn, model: 'fixture', status: 'completed', usage: { input_tokens: 12, output_tokens: 2, total_tokens: 14 } };
  return {
    'openai-completions': [
      { choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [
        { index: 0, id, type: 'function', function: { name, arguments: item.arguments } },
      ] }, finish_reason: null }] },
      { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 12, completion_tokens: 2, total_tokens: 14 } },
    ],
    'openai-responses': [
      { type: 'response.created', response: { ...response, status: 'in_progress' } },
      { type: 'response.output_item.added', output_index: 0, item: { ...item, arguments: '' } },
      { type: 'response.function_call_arguments.delta', output_index: 0, item_id: item.id, delta: item.arguments },
      { type: 'response.output_item.done', output_index: 0, item },
      { type: 'response.completed', response },
    ],
    'anthropic-messages': [
      { type: 'message_start', message: { id: 'msg_' + turn, role: 'assistant', content: [], usage: { input_tokens: 12, output_tokens: 0 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id, name, input: {} } },
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: item.arguments } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 2 } },
      { type: 'message_stop' },
    ],
    'google-generative-ai': [
      { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args } }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 2, totalTokenCount: 14 } },
    ],
  }[api];
}

function eventStream(api, turn) {
  const delta = { type: 'text_delta', text: 'ok' };
  const response = { id: 'resp_fixture', model: 'fixture', status: 'completed',
    usage: { input_tokens: 12, output_tokens: 2, total_tokens: 14, input_tokens_details: { cached_tokens: 4 } } };
  const item = { id: 'msg_fixture', type: 'message', role: 'assistant', content: [] };
  const part = { type: 'output_text', text: 'ok', annotations: [] };
  const frames = turn ? toolFrames(api, turn) : {
    'openai-completions': [
      { choices: [{ index: 0, delta: { role: 'assistant', content: 'ok' }, finish_reason: null }] },
      { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: {
        prompt_tokens: 12, completion_tokens: 2, total_tokens: 14, prompt_tokens_details: { cached_tokens: 4 } } },
    ],
    'openai-responses': [
      { type: 'response.created', response: { ...response, status: 'in_progress' } },
      { type: 'response.output_item.added', output_index: 0, item },
      { type: 'response.content_part.added', output_index: 0, content_index: 0, part: { ...part, text: '' } },
      { type: 'response.output_text.delta', output_index: 0, content_index: 0, delta: 'ok' },
      { type: 'response.output_item.done', output_index: 0, item: { ...item, content: [part] } },
      { type: 'response.completed', response },
    ],
    'anthropic-messages': [
      { type: 'message_start', message: { id: 'msg_fixture', role: 'assistant', content: [],
        usage: { input_tokens: 8, cache_read_input_tokens: 4, output_tokens: 0 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
      { type: 'message_stop' },
    ],
    'google-generative-ai': [
      { candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 2, cachedContentTokenCount: 4, totalTokenCount: 14 } },
    ],
  }[api];
  assert.ok(frames, api);
  return frames.map((f) => (f.type ? 'event: ' + f.type + '\n' : '') + 'data: ' + JSON.stringify(f) + '\n\n').join('') +
    (api === 'openai-completions' ? 'data: [DONE]\n\n' : '');
}

const routes = [
  ['deepseek', 'deepseek-flash', 'openai-completions'],
  ['opencode-go', 'deepseek-v4-flash', 'openai-completions'],
  ['openai', 'gpt-4', 'openai-responses'],
  ['anthropic', 'claude-haiku-4-5', 'anthropic-messages'],
  ['google', 'gemini-2.5-flash', 'google-generative-ai'],
];
const tools = process.env.DSH_TOOLS_PATH;
const adapterFile = process.env.DSH_PI_ADAPTER_PATH || (tools && path.resolve(path.dirname(tools), '../../dsh-llm-pi-ai/lib/index.js'));
const available = adapterFile && fs.existsSync(adapterFile);
if (!available && (process.env.DSH_PI_ADAPTER_PATH || process.env.npm_lifecycle_event === 'test:providers')) {
  throw new Error('请将 DSH_PI_ADAPTER_PATH 指向宿主 @deepseek-ai/dsh-llm-pi-ai/lib/index.js');
}
for (const [id, model, api] of routes) {
  test('离线渠道 ' + id + ' / ' + api, { skip: !available && '未配置 DSH pi-ai 适配器' }, async (t) => {
    const calls = [];
    const baseUrl = 'http://127.0.0.1:1/fixture';
    t.mock.method(globalThis, 'fetch', async (input, init) => {
      const req = new Request(input, init);
      assert.ok(req.url.startsWith(baseUrl));
      calls.push({ headers: req.headers, body: await req.json() });
      if (calls.length > 4) return Response.json({ error: { message: 'fixture rejected', code: 401, type: 'authentication_error' } }, { status: 401 });
      return new Response(eventStream(api, calls.length - 1), { headers: { 'content-type': 'text/event-stream' } });
    });
    const { PiAiAdapter } = await import(pathToFileURL(adapterFile).href);
    const paths = createRequire(fs.realpathSync(adapterFile)).resolve.paths('@earendil-works/pi-ai');
    const catalog = paths.map((dir) => path.join(dir, '@earendil-works/pi-ai/dist/providers/all.js')).find((f) => fs.existsSync(f));
    const { builtinProviders } = await import(pathToFileURL(catalog).href);
    const provider = builtinProviders().find((p) => p.id === id);
    // 本机目录会随宿主升级，固定测试样本下架时用同一服务商、同协议的可用模型。
    const models = provider.getModels();
    const entry = models.find((m) => m.id === model && m.api === api) ?? models.find(m => m.api === api);
    assert.equal(entry?.api, api);
    const piProvider = { ...provider, baseUrl, getModels: () => [{ ...entry, baseUrl }] };
    const profiles = new Map([[id, { piProvider, modelErrors: new Map(), configuredMaxTokens: new Map(), streamIdleTimeoutMs: 5000 }]]);
    const adapter = new PiAiAdapter({ profiles: () => profiles, resolveApiKey: async () => 'test-key' });
    const llm = { stream: (opts) => adapter.stream(opts), resolveModelInfo: (...args) => adapter.resolveModel(...args) };
    const ask = makeAsk(llm, { session: { id: 'session-id' } }, { ...DEFAULTS, surfModel: id + '/' + entry.id });
    assert.equal(await ask({ system: 'fixture', user: 'question', maxTokens: 100 }), 'ok');
    assert.equal(calls.length, 1);
    assert.match(JSON.stringify(calls[0].body), /question/);
    if (id === 'opencode-go') assert.equal(calls[0].headers.get('x-opencode-session'), 'session-id');
    assert.equal(ask.usage.input, 12);
    assert.equal(ask.usage.output, 2);
    assert.equal(ask.usage.cached, 4);
    assert.equal(ask.usage.estimated, 0);

    const client = {
      recommend: async () => [{ bvid: 'BV1xx411c7mD', title: 'unique-video-title', seconds: 45 }],
      view: async () => ({ aid: 1, title: 'unique-video-title', owner: { mid: 1 } }),
      tags: async () => [], comments: async () => [],
    };
    const result = await explore({ picks: 1 }, { client, llm: ask.llm, sessionId: ask.sessionId, target: ask.target,
      effort: await ask.effort(), cfg: DEFAULTS, trailsFile: path.join(tmp, id + '.json') });
    assert.equal(calls.length, 4);
    assert.equal(result.picks[0]?.bvid, 'BV1xx411c7mD');
    for (const req of calls.slice(1)) {
      assert.match(JSON.stringify(req.body.tools), /open_video/);
      if (id === 'opencode-go') assert.equal(req.headers.get('x-opencode-session'), 'session-id');
    }
    assert.match(JSON.stringify(calls[2].body), /unique-video-title/);
    assert.equal(ask.usage.calls, 4);
    assert.equal(ask.usage.errors, 0);
    await assert.rejects(ask({ system: 'fixture', user: 'denied' }));
    assert.equal(calls.length, 5, '鉴权失败不重复请求');
    assert.equal(ask.usage.errors, 1);
  });
}
