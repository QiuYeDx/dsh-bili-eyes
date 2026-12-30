import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'eyes-model-'));
process.env.DSH_HOME = tmp;
test.after(() => fs.rmSync(tmp,{recursive:true, force:true}));
const {makeAsk}=await import('../src/interact.js');
const {DEFAULTS,saveConfig,loadConfig}=await import('../src/config.js');
const a = { provider:'relay-a', model:'vendor/model' };
const b = { provider:'relay-b', model:a.model };
const mock = () => {
  const state = { route:a, calls:[] };
  state.ctx = { get: () => ({currentSelection: () => state.route}) };
  state.llm = {async *stream(opts) {
    state.calls.push(opts);
    if (state.fail && opts.temperature != null) {
      yield {type:'finish',reason:{kind:'error',failure:{code:'INVALID_REQUEST', message:state.fail}}};
      return;
    }
    yield {type:'text-delta',text:'ok'};
    yield {type:'finish',reason:{kind:'stop'}};
  }};
  return state;
};
const prompt = {system:'test', user:'test'};
test('新任务跟随 DSH，旧任务不跨站，旧请求头不会抢占新选择',async()=>{
  const s=mock(),exec={agent:{session:{requestHeader:()=>({config:b})}}};
  const get=scope=>makeAsk(s.llm,exec,DEFAULTS,s.ctx,scope);
  for (const scope of ['surf','auto','guard','inbox']) {
    s.route=a;
    const prev=get(scope);
    assert.deepEqual(prev.target,a);
    s.route=b;
    await assert.rejects(prev(prompt), {code:'MODEL_CHANGED'});
    assert.equal(await get(scope)(prompt),'ok');
  }
  assert.deepEqual(s.calls.map(o=>o.provider),Array(4).fill(b.provider));
  s.route=null;
  assert.equal(get('surf'), null);
});
test('保留固定和嵌套 ID，评论可独立跟随，改配置后停用旧任务',()=>{
  const s=mock();
  saveConfig({surfModel:'custom/vendor/id',engineModel:'follow'});
  const cfg=loadConfig();
  const surf=makeAsk(s.llm,null,cfg,s.ctx,'auto');
  assert.deepEqual(surf.target,{provider:'custom',model:'vendor/id'});
  assert.deepEqual(makeAsk(s.llm,null,cfg,s.ctx,'guard').target,a);
  saveConfig({surfModel:'',engineModel:''});
  assert.equal(surf.current(),false);
});
test('只对明确拒收温度、未输出内容的请求重试一次',async()=>{
  const s=mock();s.fail='unsupported temperature';
  const ask=makeAsk(s.llm,null,DEFAULTS,s.ctx,'auto');
  assert.equal(await ask(prompt),'ok');
  assert.equal(s.calls.length,2);
  assert(!('temperature' in s.calls[1]));
  assert.equal(ask.usage.calls,2);
  assert.equal(ask.usage.errors,1);
  s.fail='other';
  await assert.rejects(makeAsk(s.llm,null,DEFAULTS,s.ctx,'guard')(prompt),/other/);
  assert.equal(s.calls.length,3);
});

test('工具返回图片前核对本轮请求与下一步选择', async()=>{
  const {acceptsToolImages}=await import('../src/model-capability.js');
  let mode='img';
  const llm={resolveModelInfo:async(p,m)=>({inputModalities:p==='img' && m==='same'?['text','image']:['text']})};
  const next=()=>({provider:mode,model:'same'}), current=next();
  const exec={agent:{session:{requestHeader:()=>({config:current})},model:{current:next}}};
  assert(await acceptsToolImages(llm,exec));
  mode='text';
  assert(!await acceptsToolImages(llm,exec));
  assert(!await acceptsToolImages(llm,{agent:{model:{current:next}}}));
  assert(!await acceptsToolImages(null,exec));
});

test('排到写锁时模型已经变化，不能提交上一站生成的动作',async()=>{
  const {request}=await import('../src/act.js');
  let sent=0;
  const r=await request({kind:'like',payload:{aid:99},target:{aid:99},audience:'out'},{
    via:'background',cfg:{...DEFAULTS,writePaused:false,permLikeOut:'auto'},
    draftsFile:path.join(tmp,'frozen-drafts.json'),auditFile:path.join(tmp,'frozen-actions.jsonl'),
    routeCurrent:()=>false,client:{likeVideo:async()=>sent++}
  });
  assert.equal(r.cancelled,true);
  assert.equal(sent,0);
});
