import test from 'node:test';
import assert from 'node:assert/strict';
test('an injected script can request its job without deadlocking the worker queue',async()=>{
 const target='https://chatgpt.com/c/11111111-2222-3333-4444-555555555555';
 const id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
 let data={jobs:{[id]:{id,target,tabId:7,state:'queued',originTab:1,createdAt:Date.now(),prompt:'https://example.com/doc\n帮我分析需求'}}},listener,updated,reply;
 const finished=new Promise(resolve=>{reply=resolve});
 const previous=globalThis.chrome;
 globalThis.chrome={
  storage:{session:{get:async()=>structuredClone(data),set:async value=>{data=structuredClone(value)}}},
  runtime:{onMessage:{addListener:fn=>{listener=fn}}},
  tabs:{get:async()=>({id:7,url:target}),onUpdated:{addListener:fn=>{updated=fn}},sendMessage:async()=>{}},
  scripting:{executeScript:()=>new Promise(resolve=>{
   listener({type:'PULL'},{url:target,tab:{id:7}},result=>{reply(result);resolve([])});
  })}
 };
 try{
  await import('../extension/background.js?worker-deadlock-regression');
  updated(7,{status:'complete'});
  let timer;const result=await Promise.race([finished,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Worker queue deadlocked waiting for its own PULL message')),1000)})]).finally(()=>clearTimeout(timer));
  assert.equal(result.ok,true);assert.equal(result.job.id,id);assert.equal(result.job.state,'preparing');
 }finally{globalThis.chrome=previous}
});
