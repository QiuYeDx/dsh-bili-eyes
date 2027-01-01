import test from 'node:test';
import {strict as assert} from 'node:assert';
import {mkdtempSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

const temp=realpathSync(mkdtempSync(path.join(tmpdir(),'bili-window-')));
process.env.DSH_HOME=temp;
const {groupVideoWindows}=await import('../src/video-jobs.js');
const {zoomPlayback}=await import('../src/look.js');
const {guarded,quotaUsed}=await import('../src/origin.js');
const {DEFAULTS}=await import('../src/config.js');
const url='BV17x411w7KC';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const session={id:'fixture-video'};
const make=(agent=session)=>({name:'bili_look_zoom',signal:new AbortController().signal,agent:{session:agent}});
const data=(scope=session)=>({row:'zoom',args:{url,from:0,to:11},exec:make(scope),cfg:{},origin:{level:'full',asker:'other',who:{id:'101'},chat:{type:'group',id:'10001'}}});
function setup(t,options) {
  const state={busy:true,valid:true,checks:0};
  const windows=groupVideoWindows(()=>({valid:()=>state.valid,watch:async()=>{state.checks++;return state.busy;}}),options);
  t.after(()=>windows.dispose());
  return {state,windows};
}
test('a successful same-part playback lookup is reused once inside a zoom, never across parts, errors or TTL', async()=>{
  let n=0,clock=0;
  const client={playurl:async()=>{if(++n===1)throw Error('failed');return {video:[{track:n}]};}};
  const p=zoomPlayback(client,url,123,()=>clock);
  await assert.rejects(p.playurl(url,123),/failed/);
  const first=await p.playurl(url,123);
  assert.equal(first,await p.playurl(url,123));assert.equal(n,2);
  assert.notEqual(first,await p.playurl(url,456));assert.equal(n,3);
  p.forget();assert.notEqual(first,await p.playurl(url,123));assert.equal(n,4);
  clock+=30001;await p.playurl(url,123);assert.equal(n,5);
});
test('a yielding call and a later pickup render once and never mix another session or actor',async t=>{
  const {windows,state}=setup(t),finish=Promise.withResolvers();let n=0;
  const job=async()=>{const id=++n;await finish.promise;return {text:'view-'+id,pngs:[Buffer.alloc(2)]}};
  const first=await windows.view(data(),job);
  assert(first.pending);assert.equal(JSON.parse(first.text).reason,'incoming');
  assert.match(JSON.parse(first.text).note,/没有附上时再查未读/);
  assert(!first.text.includes('10001'));
  const other=data({id:'fixture-video'});await windows.view(other,job);
  const outsider=data();outsider.origin.who.id='202';await windows.view(outsider,job);
  assert.equal(n,3);
  state.busy=false;
  finish.resolve();
  assert.equal((await windows.view(data(),job)).text,'view-1');
  assert.equal((await windows.view(outsider,job)).text,'view-3');
  assert.equal((await windows.view(other,job)).text,'view-2');
  assert.equal(n,3);
});
test('restricted calls, subcalls and non-video tools keep original foreground execution',async t=>{
  const {windows,state}=setup(t);
  for(const change of [d=>d.row='surf',d=>d.origin.level='brief',d=>d.exec.parent={}]) {
    const d=data();change(d);assert.equal(await windows.view(d,async()=>'skip'),'skip');
  }
  assert.equal(state.checks,0);
});
test('disposal cancels the renderer even if its promise ignores abort; caller cancellation releases the queue',{timeout:2000},async t=>{
  const {windows,state}=setup(t);state.busy=false;
  const signals=[];
  const wait=signal=>{signals.push(signal);return new Promise(()=>{});};
  const first=windows.view(data(),wait);await pause(10);windows.dispose(session);
  await assert.rejects(first,/取消/);assert(signals[0].aborted);
  const d=data(),cancel=new AbortController();d.exec.signal=cancel.signal;
  const second=windows.view(d,wait);await pause(10);cancel.abort();
  await assert.rejects(second,/abort/i);assert(signals[1].aborted);
});
test('deferred buffers expire and pending work is bounded; changed settings suppress stale results',async t=>{
  const {windows,state}=setup(t,{maxJobs:1,ttl:40,maxBytes:100});
  let n=0;
  const render=async()=>{n++;await pause(20);return {text:'test',pngs:[]};};
  await windows.view(data(),render);
  await assert.rejects(windows.view(data({id:'elsewhere'}),render),/较多/);
  await pause(100);state.busy=false;
  await windows.view(data(),render);assert.equal(n,2);
  const req=data();req.settings=()=>({askLookOther:'off'});
  await assert.rejects(windows.view(req,render),/会话已经变化/);
  state.busy=true;
  const large=async()=>{n++;await pause(1);return {text:'x',pngs:[Buffer.alloc(120)]};};
  await windows.view(data(),large);await pause(50);state.busy=false;const prev=n;
  await windows.view(data(),large);assert.equal(n,prev+1);
});
test('actor quota charged once per finished look, pickup cannot override a current restriction',async t=>{
  const {windows,state}=setup(t);let n=0;
  const file=path.join(temp,'quota.json');
  let cfg={...DEFAULTS,askOtherPerDay:1,askLookOther:'full'};
  const loadConfig=()=>cfg;
  const deps={sessionContext:async()=>({trusted:false,label:'group'}),recentMessages:async()=>({chat:{type:'group',id:'10001'},
    messages:[{id:'1',at:1000,sender:{id:'20002',name:'同学',isOwner:false},text:url,links:[url]}]}),file};
  const run=async()=>{n++;await pause(40);return {text:'分镜',pngs:[],cached:false};};
  const opts={windows,loadConfig,deps,whoOf:()=>({sessionId:session.id,session})};
  const look=guarded('look',run,opts),zoom=guarded('zoom',run,opts);
  const call={source:'tool',exec:{...make(),name:'bili_look'}};
  const result=await look({url},call);assert(result.pending);
  await pause(90);state.busy=false;
  assert.equal(quotaUsed('20002',{file}),1);
  assert.equal((await look({url},call)).text,'分镜');
  assert.equal(n,1);assert.equal(quotaUsed('20002',{file}),1);
  cfg={...cfg,askLookOther:'off'};
  const denied=await zoom({url,from:0,to:2},{source:'tool',exec:make()});
  assert(!denied.pngs.length);assert.notEqual(denied.text,'分镜');assert.equal(n,1);
});
