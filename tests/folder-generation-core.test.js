import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeFolderGenerationRequest,folderGenerationPrompt,checkJob,FOLDER_GENERATION_PROMPT_VERSION} from '../extension/core.js';

const target='https://chatgpt.com/c/11111111-2222-3333-4444-555555555555',id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const input=()=>({version:1,kind:'folder-generation',batchId:'batch',batchName:'Batch',saveAddress:'https://drive.google.com/drive/u/0/folders/parent?usp=sharing&resourcekey=parent-key',target:target+'?view=1#section',items:[{key:'name:Cat',name:'British Shorthair（英国短毛猫） -蜡烛'},{key:'name:Dog',name:'Greyhound（灵缇犬） -蜡烛'}]});

test('normalization produces a canonical latest-list snapshot and validates its exact serialized signature',()=>{
 const request=normalizeFolderGenerationRequest(input());
 const snapshot={version:1,kind:'folder-generation',batchId:'batch',batchName:'Batch',saveAddress:'https://drive.google.com/drive/folders/parent?resourcekey=parent-key',target,items:input().items};
 assert.deepEqual(request,{...snapshot,signature:JSON.stringify(snapshot)});assert.deepEqual(normalizeFolderGenerationRequest(request),request);
 const equivalent={...request,saveAddress:input().saveAddress,target:input().target};assert.deepEqual(normalizeFolderGenerationRequest(equivalent),request);
 for(const mutate of [changed=>changed.batchId='other',changed=>changed.batchName='Another',changed=>changed.items.reverse(),changed=>changed.items[0].name='New Cat',changed=>changed.items[0].key='new-key',changed=>changed.saveAddress='https://drive.google.com/drive/folders/other',changed=>changed.target=target.replace('11111111','99999999'),changed=>changed.signature+=' ']){
  const changed=structuredClone(request);mutate(changed);assert.throws(()=>normalizeFolderGenerationRequest(changed),/已变化/);
 }
 assert.equal(FOLDER_GENERATION_PROMPT_VERSION,12);
});

test('unsafe destinations and unsafe or ambiguous folder names never become a request',()=>{
 for(const saveAddress of ['http://drive.google.com/drive/folders/parent','https://drive.google.com:8443/drive/folders/parent','https://evil.invalid/drive/folders/parent','https://drive.google.com/file/d/image/view','https://user:pass@drive.google.com/drive/folders/parent','/Users/example/output'])assert.throws(()=>normalizeFolderGenerationRequest({...input(),saveAddress}));
 for(const name of ['', '.', '..','../Cat','Cat/Dog','Cat\\Dog','bad\u0000name','bad\nname','x'.repeat(151),'．','／'])assert.throws(()=>normalizeFolderGenerationRequest({...input(),items:[{key:'key',name}]}));
 for(const items of [[],Array.from({length:201},(_,index)=>({key:String(index),name:'Folder '+index})),[{key:'same',name:'Cat'},{key:'same',name:'Dog'}],[{key:'a',name:'Cat'},{key:'b',name:'Ｃａｔ'}],[{key:'a',name:'Cat'},{key:'b',name:'cat'}]])assert.throws(()=>normalizeFolderGenerationRequest({...input(),items}));
 assert.equal(normalizeFolderGenerationRequest({...input(),items:Array.from({length:200},(_,index)=>({key:String(index),name:'Folder '+index}))}).items.length,200);
});

test('the fixed prompt authorizes only the supplied latest direct-child list and real verified results',()=>{
 const request=normalizeFolderGenerationRequest(input()),prompt=folderGenerationPrompt(request);
 assert.match(prompt,/skills\/main\/skills\/create-folders\/SKILL.md/);assert.match(prompt,/实际提交 SHA/);assert.match(prompt,/最新且唯一的完整文件夹名单/);assert.match(prompt,/历史名单全部无效/);
 assert.match(prompt,/精确同名且唯一的目录直接复用，缺少的才创建/);assert.match(prompt,/不删除、改名、移动、合并或覆盖/);assert.match(prompt,/直属父目录/);assert.match(prompt,/不能编造链接/);
 for(const item of request.items)assert.ok(prompt.includes(item.name));
 const changed=normalizeFolderGenerationRequest({...input(),items:[input().items[1]]});assert.equal(changed.items.length,1);assert.ok(!folderGenerationPrompt(changed).includes(input().items[0].name));
});

test('folder-generation bridge jobs require a signed snapshot and exactly its target and fixed prompt',()=>{
 const request=normalizeFolderGenerationRequest(input()),job={id,kind:'folder-generation',request,target,prompt:folderGenerationPrompt(request)};
 assert.deepEqual(checkJob({...job,unrelatedPrivateData:'must not cross bridge'}),job);
 assert.throws(()=>checkJob({...job,request:{...request,signature:undefined}}),/快照无效/);
 assert.throws(()=>checkJob({...job,target:target.replace('11111111','99999999')}),/对话不一致/);
 assert.throws(()=>checkJob({...job,prompt:job.prompt+'\nCreate another folder'}),/固定建夹指令/);
 const changed=normalizeFolderGenerationRequest({...input(),items:[input().items[1]]});
 assert.throws(()=>checkJob({...job,request:changed}),/固定建夹指令/);
 assert.doesNotThrow(()=>checkJob({...job,request:changed,prompt:folderGenerationPrompt(changed)}));
});
