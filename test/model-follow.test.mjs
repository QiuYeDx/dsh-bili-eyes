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
  s.route=b; // 未被验证过的同名模型仍须按原参数调用，其他错误不重试。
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

test('工具请求成功后同一模型跨轮、跨任务省略温度，不影响同名其他站点、其他模型或新宿主',async()=>{
  const s=mock();
  const responder=s.llm.stream;
  s.llm.stream=async function* (o) {
    for await (const chunk of responder(o)) {
      if(chunk.type==='finish'&&chunk.reason?.kind==='stop')yield {type:'finish',reason:{kind:'tool-calls'}};
      else yield chunk;
    }
  };
  s.fail='Unsupported parameter temperature';
  const ask=makeAsk(s.llm,null,DEFAULTS,s.ctx,'auto');
  for(let step=0;step<3;step++)assert.equal(await ask(prompt),'ok');
  assert.deepEqual(s.calls.map(x=>x.temperature),[0.3,undefined,undefined,undefined]);
  assert.equal(ask.usage.errors,1);
  assert.equal(ask.usage.calls,4);
  assert.equal(await makeAsk(s.llm,null,DEFAULTS,s.ctx,'guard')(prompt),'ok');
  assert.equal(s.calls.length,5);
  assert(!('temperature' in s.calls.at(-1)));
  s.fail=null;
  for(const route of [b,{...a,model:'alt'}]) {
    s.route=route;
    await makeAsk(s.llm,null,DEFAULTS,s.ctx)(prompt);
    assert.equal(s.calls.at(-1).temperature,0.3);
  }
  const newer=mock();
  await makeAsk(newer.llm,null,DEFAULTS,newer.ctx)(prompt);
  assert.equal(newer.calls[0].temperature,0.3);
});

test('去掉温度仍失败或输出后才失败，不标记该模型为拒收温度',async()=>{
  const s=mock();
  let outputFirst=false;
  s.llm.stream=async function* (opts) {
    s.calls.push(opts);
    if(outputFirst) yield {type:'text-delta',text:'partial'};
    yield {type:'finish',reason:{kind:'error',failure:{code:'INVALID_REQUEST',message:'temperature disabled'}}};
  };
  const ask=makeAsk(s.llm,null,DEFAULTS,s.ctx,'auto');
  await assert.rejects(ask(prompt),/temperature disabled/);
  assert.deepEqual(s.calls.map(x=>x.temperature),[0.3,undefined]);
  outputFirst=true;
  await assert.rejects(ask(prompt),/temperature disabled/);
  assert.deepEqual(s.calls.map(x=>x.temperature),[0.3,undefined,0.3]);
});
