import test from 'node:test';
import assert from 'node:assert/strict';
import {queueFolderGeneration} from '../src/chat-handoff.js';
import {normalizeFolderGenerationRequest,checkJob} from '../extension/core.js';

test('latest-folder handoffs reject an old bridge before queueing and await snapshot validation',async()=>{
 const previous={window:globalThis.window,location:globalThis.location},listeners=new Set(),sent=[];let capability=11,validated=false;
 const request=normalizeFolderGenerationRequest({version:1,kind:'folder-generation',batchId:'b',batchName:'Batch',saveAddress:'https://drive.google.com/drive/folders/root',target:'https://chatgpt.com/c/11111111-2222-3333-4444-555555555555',items:[{key:'name:Cat',name:'Cat（猫）'}]});
 const fake={addEventListener(_type,listener){listeners.add(listener)},removeEventListener(_type,listener){listeners.delete(listener)},postMessage(message){sent.push(message);queueMicrotask(()=>{const response=message.type==='PING'?{type:'PONG',nonce:message.nonce,version:'1.6.0',promptVersion:capability}:{type:'ACK',id:message.job.id,ok:true};for(const listener of [...listeners])listener({source:fake,origin:'https://workbench.invalid',data:{channel:message.channel,...response}})})}};
 globalThis.window=fake;globalThis.location={origin:'https://workbench.invalid'};
 try{
  const old=await queueFolderGeneration({request});assert.equal(old.accepted,false);assert.equal(sent.some(message=>message.type==='QUEUE'),false);
  capability=12;const result=await queueFolderGeneration({request,onJob:async()=>{await Promise.resolve();validated=true}});
  assert.equal(validated,true);assert.equal(result.accepted,true);const queued=sent.find(message=>message.type==='QUEUE').job;
  assert.equal(checkJob(queued).kind,'folder-generation');assert.equal(checkJob(queued).request.items[0].name,'Cat（猫）');
  const before=sent.length;await assert.rejects(queueFolderGeneration({request,onJob:async()=>{throw Error('latest list changed')}}),/latest list changed/);assert.equal(sent.length,before);assert.equal(listeners.size,0);
 }finally{globalThis.window=previous.window;globalThis.location=previous.location}
});
