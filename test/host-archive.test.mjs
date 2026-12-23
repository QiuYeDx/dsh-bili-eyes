// 从宿主注册的工具进入，走默认下载队列、真实 FFmpeg 和设置接口。
// 仅使用临时配置与生成的音视频，所有远端和 QQ 请求都在本进程内拦截。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync, execFileSync } from 'node:child_process';

const host = process.env.DSH_TOOLS_PATH && fs.existsSync(process.env.DSH_TOOLS_PATH);
const bins = ['ffmpeg', 'ffprobe'].every(bin => spawnSync(bin, ['-version'], {windowsHide:true}).status === 0);
test('DSH 注册工具 → QQ 群指令 → 合并成品 → 通知 → 私聊核验 → 历史管理', {
  skip: !host ? '需要 DSH_TOOLS_PATH' : !bins && '需要 FFmpeg',
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-host-'));
  const previous = globalThis.fetch;
  process.env.DSH_HOME = dir;
  t.after(() => { globalThis.fetch = previous; fs.rmSync(dir, {recursive:true,force:true}); });
  const owner = '123456', bvid = 'BV1xx411c7mD';
  const qq = path.join(dir, 'qq');
  fs.mkdirSync(path.join(qq, 'state'), {recursive:true});
  fs.writeFileSync(path.join(qq,'config.json'), JSON.stringify({ownerQQ:owner, consoleToken:'fake',
    snowluma:{httpUrl:'http://fixture.invalid'}}));
  fs.writeFileSync(path.join(qq,'state/sessions.json'), JSON.stringify({sessions:{'group:555':'g','private:123456':'p'}}));
  const make = (name,source,codec) => {
    const dest = path.join(dir,name+'.mp4');
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i',source,'-t','2',...codec,dest],{windowsHide:true});
    return fs.readFileSync(dest);
  };
  const video = make('v','testsrc2=size=320x180:rate=12',['-c:v','mpeg4']);
  const audio = make('a','sine=frequency=440',['-c:a','aac']);
  const at = Math.floor(Date.now()/1000);
  const rows = [bvid,'帮我存到电脑'].map((text,i) => ({message_type:'group', time:at, message_id:-i-1,
    message_seq:i+1, user_id:i ? owner : '99999', message:[{type:'text', data:{text}}]})).reverse();
  const tasks = [];
  let runs = 0, reads = 0;
  const unexpected = [];
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(url);
    const ok = data => Response.json({code:0,status:'ok',data});
    switch (u.pathname) {
      case '/get_login_info': return ok({user_id:88888});
      case '/get_group_msg_history': reads++; return ok({messages:rows});
      case '/get_friend_msg_history': throw Error('私聊查本人任务时历史接口不可用');
      case '/x/frontend/finger/spi': return ok({b_3:'test'});
      case '/x/web-interface/view':
        // 主人请求后群里有普通闲聊，入队复核仍应精确使用原请求。
        rows.unshift({message_type:'group',time:at,message_seq:3,message_id:-3,user_id:'99999',
          message:[{type:'text',data:{text:'哈哈'}}]});
        return ok({bvid,title:'仅限私聊的标题',cid:10,duration:2});
      case '/x/web-interface/nav': return ok({wbi_img:{img_url:'ab'.repeat(16)+'.png',sub_url:'cd'.repeat(16)+'.png'}});
      case '/x/player/wbi/playurl': return ok({dash:{duration:2,video:[{base_url:'https://example.bilivideo.com/v',width:320,height:180}],
        audio:[{baseUrl:'https://example.bilivideo.com/a'}]}});
      case '/v': return new Response(video);
      case '/a': return new Response(audio);
      case '/api/scheduler': return Response.json({tasks});
      case '/api/scheduler/tasks': tasks.push({id:1,...JSON.parse(opts.body)}); return Response.json({task:tasks[0]});
      case '/api/scheduler/tasks/1': Object.assign(tasks[0],JSON.parse(opts.body));return Response.json({task:tasks[0]});
      case '/api/scheduler/tasks/1/run': runs++; return Response.json({ok:true,taskId:1,outcomes:[{target:'private:'+owner,status:'sent'}]});
      default: unexpected.push(u.pathname); throw Error('禁止真实请求');
    }
  };
  const {saveConfig} = await import('../src/config.js');
  const {apply} = await import('../src/index.js');
  const {archive} = await import('../src/archive.js');
  const {toolsFor} = await import('../src/tool-list.js');
  const cfg = saveConfig({archiveDir:path.join(dir,'saved'),archiveOn:true,archiveGroup:true,archiveNotify:true,
    archiveReserveGb:1,gateMode:'dsh-qq',qqBridgeDir:qq,commentsTool:'bili_eyes_comments',useLogin:false});
  const tools = new Map(), hooks = {};
  let route;
  const stop = await apply({tools:{register(tool){tools.set(tool.name,tool);return ()=>tools.delete(tool.name);}},
    inject([key],fn){hooks[key]=fn;}});
  try {
    await hooks.connection({connection:{fetch:{register(r){route=r;return ()=>{};}}}});
    assert.deepEqual([...tools.keys()].sort(), [...toolsFor(cfg)].sort());
    const run = (args,exec) => tools.get('bili_save_video').execute(args,{...exec,signal:new AbortController().signal});
    const result = await run({action:'save',url:bvid},{agent:{session:{header:{id:'g'}}}});
    await archive.idle();
    assert.deepEqual(unexpected,[]);
    assert.doesNotMatch(result.text,/仅限私聊|\.mp4/);
    const saved = JSON.parse(result.text);
    assert.ok(reads>=2);
    assert.equal(runs,1);
    assert.deepEqual(tasks[0].targets,['private:'+owner]);
    assert.ok(tasks[0].instruction.endsWith(saved.id));
    const status = await run({action:'status',id:saved.id},{sessionId:'p'});
    assert.match(status.text,/仅限私聊的标题.*已保存/);
    const get = async view => (await route.fetch(new Request('http://localhost/api/bili-eyes?view='+view))).json();
    for (const view of ['billing','tasks']) assert.equal((await get(view)).ok,true);
    const history = await get('archive');
    assert.equal(history.total,1);
    const [item] = history.items;
    assert.equal(item.notice,'requested');
    assert.equal(item.state,'done');
    assert.equal(fs.statSync(item.file).size,item.bytes);
    const remove = await route.fetch(new Request('http://localhost/api/bili-eyes',{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'archive',operation:'removeHistory',id:item.id})}));
    assert.equal(remove.status,200);
    assert.equal((await get('archive')).total,0);
    assert.equal(fs.existsSync(item.file),true);
  } finally { stop(); await archive.idle(); }
  assert.equal(tools.size,0);
});
