import test from 'node:test';
import assert from 'node:assert/strict';
import {queueOriginalGeneration} from '../src/chat-handoff.js';
import {checkJob,usesSharedOriginalRoot} from '../extension/core.js';

test('shared-root jobs require capability 11 before queueing and send only the safe root prompt',async()=>{
 const oldWindow=globalThis.window,oldLocation=globalThis.location,listeners=new Set(),sent=[];let capability=10;
 const request={version:1,kind:'original-generation',batchId:'batch',batchName:'Batch',templateUrl:'https://drive.google.com/drive/u/0/folders/shared-root?resourcekey=root-key',saveAddress:'https://drive.google.com/drive/folders/shared-root',target:'https://chatgpt.com/c/11111111-2222-3333-4444-555555555555',originalRequirement:'Keep existing composition',items:[{key:'name:Cat',name:'Cat（猫）',destinationUrl:'https://drive.google.com/drive/folders/cat-output'}],scope:'pilot',signature:'verified-shared-root-snapshot'};
 const fake={
  addEventListener(_type,listener){listeners.add(listener)},removeEventListener(_type,listener){listeners.delete(listener)},
  postMessage(message){
   sent.push(message);queueMicrotask(()=>{
    const reply=message.type==='PING'?{type:'PONG',nonce:message.nonce,promptVersion:capability,version:capability===10?'1.5.0':'1.6.0'}:{type:'ACK',id:message.job.id,ok:true};
    for(const listener of [...listeners])listener({source:fake,origin:'https://workbench.invalid',data:{channel:message.channel,...reply}});
   });
  }
 };
 globalThis.window=fake;globalThis.location={origin:'https://workbench.invalid'};
 try{
  const rejected=await queueOriginalGeneration({request});
  assert.equal(rejected.available,true);assert.equal(rejected.accepted,false);assert.match(rejected.error,/1\.6\.0/);assert.equal(sent.filter(message=>message.type==='QUEUE').length,0);
  capability=11;
  const accepted=await queueOriginalGeneration({request});
  assert.equal(accepted.accepted,true);assert.equal(sent.filter(message=>message.type==='QUEUE').length,1);
  const job=sent.find(message=>message.type==='QUEUE').job;assert.equal(usesSharedOriginalRoot(job.request),true);assert.deepEqual(checkJob(job),job);
  assert.match(job.prompt,/根目录直属项目/);assert.match(job.prompt,/不进入任何子目录，不跟随快捷方式/);assert.match(job.prompt,/后续生成结果绝不加入模板清单/);assert.doesNotMatch(job.prompt,/列出 templateUrl 文件夹及子文件夹/);
  assert.equal(listeners.size,0);
 }finally{globalThis.window=oldWindow;globalThis.location=oldLocation}
});
