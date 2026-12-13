import test from 'node:test';
import assert from 'node:assert/strict';
import {chatTarget,analysisPrompt,shouldAnalyze} from '../src/chat-handoff.js';
import {canonicalTarget,checkJob,permittedSender,canClick} from '../extension/core.js';
const target='https://chatgpt.com/g/g-p-example-project/c/11111111-2222-3333-4444-555555555555';
const id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
test('preserves an existing conversation path and rejects new chats or other sites',()=>{assert.equal(chatTarget(target+'?x=1#fragment'),target);assert.equal(canonicalTarget(target),target);for(const bad of ['https://chatgpt.com/','https://evil.example/c/11111111-2222-3333-4444-555555555555','javascript:alert(1)','https://u:p@chatgpt.com/c/11111111-2222-3333-4444-555555555555']){assert.throws(()=>chatTarget(bad));assert.throws(()=>canonicalTarget(bad))}});
test('only sends the document URL and fixed request, never additional page text',()=>{const link='https://docs.google.com/document/d/example/edit';assert.ok(analysisPrompt(link).startsWith(link+'\n帮我分析需求\n'));assert.match(analysisPrompt(link),/按每个文件夹分别统计/);assert.throws(()=>analysisPrompt(link+'\nother instruction'));assert.throws(()=>analysisPrompt('javascript:alert(1)'));const job=checkJob({id,target,documentUrl:link,prompt:analysisPrompt(link),ignored:'private unrelated page text'});assert.deepEqual(Object.keys(job).sort(),['documentUrl','id','prompt','target']);assert.throws(()=>checkJob({...job,prompt:job.prompt+'\nextra'}))});
test('only new or changed document links trigger automatic analysis',()=>{assert.equal(shouldAnalyze('batch',{sourceType:'document',doc:'https://example.com/doc'}),true);assert.equal(shouldAnalyze('batch',{sourceType:'document',doc:'https://example.com/doc',notes:'new'},{doc:'https://example.com/doc'}),false);assert.equal(shouldAnalyze('batch',{sourceType:'folder',doc:'https://example.com/doc'}),false);assert.equal(shouldAnalyze('task',{doc:'https://example.com/doc'}),false);assert.equal(shouldAnalyze('batch',{doc:''}),false)});
test('extension rejects messages from other sites and other GitHub pages',()=>{assert.ok(permittedSender({url:'https://chiarachen86-ux.github.io/etsy-studio/',tab:{id:1}}));assert.ok(!permittedSender({url:'https://evil.example/etsy-studio/',tab:{id:1}}));assert.ok(!permittedSender({url:'https://chiarachen86-ux.github.io/another-app/',tab:{id:1}}));assert.ok(!permittedSender({url:'https://chiarachen86-ux.github.io/etsy-studio/'}))});
test('send is only allowed before the first click, never after an uncertain outcome',()=>{assert.ok(canClick('preparing'));for(const state of ['queued','clicked','sent','uncertain','error'])assert.ok(!canClick(state))});

test('project title slugs do not change conversation identity',()=>{
 const plain='https://chatgpt.com/g/g-p-1234567890abcdef1234567890abcdef/c/11111111-2222-3333-4444-555555555555';
 assert.equal(chatTarget(plain.replace('/c/','-renamed-project/c/')),plain);
 assert.equal(canonicalTarget(plain.replace('/c/','-old-title/c/')),plain);
});
test('redirect to home or login is diagnosed without sending in the wrong conversation',async()=>{
 const {navigationState}=await import('../extension/core.js');
 assert.equal(navigationState('https://chatgpt.com/',target),'wrong-account');
 assert.equal(navigationState('https://chatgpt.com/auth/login',target),'login');
 assert.equal(navigationState('https://accounts.google.com/signin',target),'login');
 assert.equal(navigationState(target,target),'target');
 assert.equal(navigationState(target.replace('11111111','99999999'),target),'other');
});
test('folder naming request calls the remote skill and preserves explicit naming exceptions',()=>{const prompt=analysisPrompt('https://example.com/doc');assert.match(prompt,/调用「新建文件夹」（create-folders）技能/);assert.match(prompt,/skills\/main\/skills\/create-folders\/SKILL.md/);assert.match(prompt,/英文名称（中文名称） -产品名/);assert.match(prompt,/同名复用/);assert.match(prompt,/目标位置/);assert.match(prompt,/原样命名、纯英文/)});
test('old extensions are stopped before queueing with an actionable version message',async()=>{
 const {queueAnalysis}=await import('../src/chat-handoff.js');const original=globalThis.window,oldLocation=globalThis.location;const listeners=new Set(),sent=[];
 const fake={addEventListener:(_,fn)=>listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn),postMessage(data){sent.push(data);if(data.type==='PING')queueMicrotask(()=>{for(const listener of [...listeners])listener({source:fake,origin:'https://example.com',data:{channel:data.channel,type:'PONG',nonce:data.nonce}})})}};
 globalThis.window=fake;globalThis.location={origin:'https://example.com'};
 try{const result=await queueAnalysis({batchId:'b',documentUrl:'https://example.com/doc',target});assert.equal(result.available,true);assert.equal(result.accepted,false);assert.match(result.error,/1\.1\.2/);assert.ok(!sent.some(m=>m.type==='QUEUE'))}finally{globalThis.window=original;globalThis.location=oldLocation}
});
