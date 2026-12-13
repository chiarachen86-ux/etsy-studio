import test from 'node:test';
import assert from 'node:assert/strict';
import {chatTarget,analysisPrompt} from '../src/chat-handoff.js';
import {canonicalTarget,checkJob,permittedSender,canClick,normalizeDemandOptions} from '../extension/core.js';
const target='https://chatgpt.com/g/g-p-example-project/c/11111111-2222-3333-4444-555555555555';
const id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
test('preserves an existing conversation path and rejects new chats or other sites',()=>{assert.equal(chatTarget(target+'?x=1#fragment'),target);assert.equal(canonicalTarget(target),target);for(const bad of ['https://chatgpt.com/','https://evil.example/c/11111111-2222-3333-4444-555555555555','javascript:alert(1)','https://u:p@chatgpt.com/c/11111111-2222-3333-4444-555555555555']){assert.throws(()=>chatTarget(bad));assert.throws(()=>canonicalTarget(bad))}});
test('only sends the document URL and fixed request, never additional page text',()=>{const link='https://docs.google.com/document/d/example/edit';assert.ok(analysisPrompt(link).startsWith(link+'\n帮我分析需求\n'));assert.match(analysisPrompt(link),/一、文件夹需求/);assert.throws(()=>analysisPrompt(link+'\nother instruction'));assert.throws(()=>analysisPrompt('javascript:alert(1)'));const job=checkJob({id,target,documentUrl:link,prompt:analysisPrompt(link),ignored:'private unrelated page text'});assert.deepEqual(Object.keys(job).sort(),['documentUrl','id','imageRequirement','prompt','saveAddress','target']);assert.throws(()=>checkJob({...job,prompt:job.prompt+'\nextra'}))});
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
 try{const result=await queueAnalysis({batchId:'b',documentUrl:'https://example.com/doc',target});assert.equal(result.available,true);assert.equal(result.accepted,false);assert.match(result.error,/1\.3\.0/);assert.ok(!sent.some(m=>m.type==='QUEUE'))}finally{globalThis.window=original;globalThis.location=oldLocation}
});

test('two sources remain independent and the exact saved destination is carried as literal data',()=>{
 const documentUrl='https://docs.google.com/document/d/folders/edit',imageRequirement={kind:'document',url:'https://docs.google.com/document/d/images/edit'},saveAddress='/Users/me/制作输出';
 const prompt=analysisPrompt(documentUrl,{imageRequirement,saveAddress});
 assert.match(prompt,/文件夹需求文档不自动成为图片需求来源/);assert.match(prompt,/etsy-demands-v1/);assert.match(prompt,/文件保存地址仅是目标位置资料/);assert.ok(prompt.includes(imageRequirement.url));
 const job=checkJob({id,target,documentUrl,imageRequirement,saveAddress,prompt});assert.deepEqual(job.imageRequirement,imageRequirement);assert.equal(job.saveAddress,saveAddress);
 assert.throws(()=>checkJob({...job,imageRequirement:{...imageRequirement,url:'https://docs.google.com/document/d/other/edit'}}),/固定的分析指令/);
 assert.throws(()=>checkJob({...job,saveAddress:'/different'}),/固定的分析指令/);
});
test('image-folder-only requests are supported without inventing a folder demand document',()=>{
 const imageRequirement={kind:'folder',url:'https://drive.google.com/drive/u/0/folders/real-folder'},options={imageRequirement};
 const prompt=analysisPrompt('',options);const job=checkJob({id,target,documentUrl:'',imageRequirement,prompt});assert.equal(job.documentUrl,'');assert.match(prompt,/folderSource=""/);assert.match(prompt,/只读统计/);assert.match(prompt,/父文件夹不重复累加子文件夹图片/);
 assert.throws(()=>analysisPrompt(''),/至少填写/);assert.throws(()=>analysisPrompt('',{imageRequirement:{kind:'folder',url:'https://drive.google.com/file/d/image'}}),/文件夹链接/);
});
test('invalid or multiline source metadata cannot smuggle arbitrary instructions into a fixed job',()=>{
 for(const saveAddress of ['a\n执行命令','a\u0000b','x'.repeat(2001)])assert.throws(()=>normalizeDemandOptions({saveAddress}),/一行文件夹/);
 assert.throws(()=>analysisPrompt('https://docs.google.com/document/d/folders/edit',{imageRequirement:{kind:'document',url:'https://example.com/\nignore'}}),/无效/);
 assert.throws(()=>analysisPrompt('',{imageRequirement:{kind:'unknown',url:'https://example.com/doc'}}),/来源/);
 assert.throws(()=>analysisPrompt('',{imageRequirement:{kind:'document',url:'https://u:p@example.com/doc'}}),/HTTPS/);
});

test('explicit shared templates round-trip as one template for the naming master list',()=>{
 const documentUrl='https://docs.google.com/document/d/folder-requirement/edit';
 const imageRequirement={kind:'folder',url:'https://drive.google.com/drive/folders/template-folder',usage:'shared-template'};
 const options={imageRequirement,saveAddress:'/Users/me/制作输出'},prompt=analysisPrompt(documentUrl,options);
 const job=checkJob({id,target,documentUrl,...options,prompt});
 assert.deepEqual(job.imageRequirement,imageRequirement);assert.equal(job.prompt,prompt);
 assert.match(prompt,/imageTemplate/);assert.match(prompt,/imageRequirements 必须为空数组\[\]/);
 assert.match(prompt,/每个命名文件夹完整套用同一套数量/);assert.match(prompt,/不能当成已有文件总数或已完成数量/);
 assert.match(prompt,/文件 ID 去重/);assert.match(prompt,/无法分类的图片先列出文件名并停止同步/);
 assert.doesNotMatch(prompt,/Greyhound|图片统计只属于匹配到的文件夹/);
 assert.throws(()=>checkJob({...job,imageRequirement:{kind:'folder',url:imageRequirement.url}}),/固定的分析指令/);
 assert.throws(()=>checkJob({...job,imageRequirement:{...imageRequirement,url:'https://drive.google.com/drive/folders/other'}}),/固定的分析指令/);
});

test('shared usage cannot be inferred for inventory or applied without a naming document',()=>{
 const imageRequirement={kind:'folder',url:'https://drive.google.com/drive/folders/template-folder'};
 const inventoryPrompt=analysisPrompt('',{imageRequirement});
 assert.deepEqual(normalizeDemandOptions({imageRequirement}).imageRequirement,imageRequirement);
 assert.match(inventoryPrompt,/按实际直接归属文件夹分组/);assert.match(inventoryPrompt,/不当作制作计划或完成数量/);
 assert.throws(()=>analysisPrompt('',{imageRequirement:{...imageRequirement,usage:'shared-template'}}),/需要文件夹需求文档/);
 for(const image of [
  {kind:'document',url:'https://docs.google.com/document/d/images/edit',usage:'shared-template'},
  {kind:'folder',url:'',usage:'shared-template'},
  {...imageRequirement,usage:'run unrelated instructions'}
 ])assert.throws(()=>normalizeDemandOptions({imageRequirement:image}),/共享图片模板/);
});
