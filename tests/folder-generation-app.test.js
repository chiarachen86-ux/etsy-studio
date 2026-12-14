import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {folderGenerationRequest,assertFolderGenerationRequest} from '../src/folder-generation.js';
import {folderGenerationPrompt} from '../extension/core.js';

const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
function between(start,end,offset=0){const first=source.indexOf(start,offset),last=source.indexOf(end,first+start.length);assert.ok(first>=0&&last>first,'application flow boundaries must exist');return source.slice(first,last)}
const handoff=between('async function handoffFolderGeneration(','async function handoffDocument(');
const statusOffset=source.indexOf('async function handoffDocument('),status=between("window.addEventListener('message',event=>{",'let bridgeConnected=',statusOffset);
const root='https://drive.google.com/drive/u/0/folders/current-root?resourcekey=fake-key';
const oldRoot='https://drive.google.com/drive/folders/old-root';
const target='https://chatgpt.com/g/g-p-'+ 'a'.repeat(32)+'-folder-project/c/11111111-2222-3333-4444-555555555555';
function batch(){return {id:'batch',name:'Latest batch',doc:root,saveAddress:oldRoot,originalTemplateUrl:'https://drive.google.com/drive/folders/old-template',notes:'keep notes',sourceSummary:{saveAddress:oldRoot,originalTemplateUrl:'https://drive.google.com/drive/folders/old-template',analysis:{folders:[{name:'Cat'},{name:'Dog'}]},folderNameOverrides:{'name:Cat':'British Shorthair（英国短毛猫） -蜡烛'},folderCreations:{'name:Cat':{id:'old-child',name:'Cat',parentId:'old-root',destinationKey:'drive:old-root'}},privateSetting:{keep:true}}}}

function harness({fresh,beforeQueue,result}={}){
 const calls={loads:0,writes:[],sent:[],messages:[],syncs:[],removed:[]},panel={hidden:false},nodes={
  '#analysisHandoff':panel,'#analysisHandoffTitle':{textContent:''},'#analysisMessage':{textContent:''},'#analysisMessageText':{value:''},'#openAnalysis':{href:'',hidden:true}
 };
 const context={mode:'cloud',session:{user:{id:'owner'}},db:{batches:[batch()]},cloudError:false,edit:null,syncingAnalysis:false,folderCreating:false,folderDeleting:false,completionStates:{},originalGenerationStates:{},lastAnalysisJob:null,lastAnalysisState:'',
  hasPlanEdits:()=>false,hasFolderNameEdit:()=>false,folderGenerationRequest,assertFolderGenerationRequest,folderGenerationPrompt,folderCreationTarget:()=>target,
  folderDestination:null,URL,analysisPanel:()=>panel,$:selector=>nodes[selector]??null,msg:message=>calls.messages.push(message),FOLDER_CREATE_DRAFT:'old-direct-create',
  sessionStorage:{removeItem:key=>calls.removed.push(key)},
  async loadCloud(){calls.loads++;if(fresh)await fresh(context,calls.loads)},
  async persist(kind,record,isEdit){calls.writes.push({kind,record:structuredClone(record),isEdit});context.db.batches=context.db.batches.map(current=>current.id===record.id?record:current)},
  async queueFolderGeneration({request,onJob}){await beforeQueue?.(context);const job={id:'job-'+(calls.sent.length+1),kind:'folder-generation',batchId:request.batchId,request,target:request.target,prompt:folderGenerationPrompt(request)};await onJob(job);calls.sent.push(job);return {...(result||{available:true,accepted:true}),job}},
  performFolderCreation:()=>assert.fail('direct Drive creation must never run'),showFolderAuthorization:()=>assert.fail('direct Drive authorization must never run'),
  scheduleAnalysisSync:id=>calls.syncs.push(id),BRIDGE_CHANNEL:'fake-bridge',location:{origin:'https://studio.invalid'},window:{addEventListener(_event,handler){context.statusHandler=handler}}
 };
 return {context,calls,nodes,panel};
}
async function readyHarness(options){const fixture=harness(options);const {folderDestination}=await import('../src/folder-destination.js');fixture.context.folderDestination=folderDestination;vm.createContext(fixture.context);vm.runInContext(handoff+'\n'+status,fixture.context);return fixture}

test('the folder snapshot uses the upper Drive root and current full names without changing saved records',()=>{
 const record=batch(),before=structuredClone(record),request=folderGenerationRequest(record,'owner',target);
 assert.equal(request.saveAddress,'https://drive.google.com/drive/folders/current-root?resourcekey=fake-key');assert.equal(request.items.length,2);assert.equal(request.items[0].name,'British Shorthair（英国短毛猫） -蜡烛');
 assert.equal(request.target,'https://chatgpt.com/g/g-p-'+ 'a'.repeat(32)+'/c/11111111-2222-3333-4444-555555555555');
 const {signature,...snapshot}=request;assert.equal(signature,JSON.stringify(snapshot));
 assert.deepEqual(record,before);assert.ok(!JSON.stringify(request).includes('old-child'));assert.ok(!JSON.stringify(request).includes('old-root'));
 assert.deepEqual(assertFolderGenerationRequest(request,record,'owner',target),request);
 record.sourceSummary.folderNameOverrides['name:Cat']='Changed Cat';assert.throws(()=>assertFolderGenerationRequest(request,record,'owner',target),/已变化/);
 const tampered={...request,saveAddress:oldRoot};assert.throws(()=>assertFolderGenerationRequest(tampered,batch(),'owner',target),/已变化/);
});

test('each click fetches current names and privately synchronizes only that batch to the upper root',async()=>{
 const {context,calls,nodes}=await readyHarness({fresh:async current=>{current.db.batches[0].sourceSummary.folderNameOverrides['name:Dog']='Fresh Dog'}});
 const other={...batch(),id:'other',doc:'https://drive.google.com/drive/folders/other-root'};context.db.batches.push(other);
 await context.handoffFolderGeneration('batch');
 assert.equal(calls.loads,1);assert.equal(calls.writes.length,1);assert.equal(calls.writes[0].kind,'batch');assert.equal(calls.writes[0].isEdit,true);
 const written=calls.writes[0].record;assert.equal(written.saveAddress,root);assert.equal(written.originalTemplateUrl,root);assert.equal(written.sourceSummary.saveAddress,root);assert.equal(written.sourceSummary.originalTemplateUrl,root);assert.deepEqual(written.sourceSummary.folderCreations,batch().sourceSummary.folderCreations);
 assert.equal(context.db.batches[1],other);assert.equal(calls.sent.length,1);assert.equal(calls.sent[0].request.items[1].name,'Fresh Dog');assert.equal(nodes['#analysisHandoffTitle'].textContent,'文件夹创建交接');
 assert.equal(calls.sent[0].request.saveAddress,'https://drive.google.com/drive/folders/current-root?resourcekey=fake-key');
 assert.ok(calls.messages.every(message=>!message.includes('已创建')));assert.deepEqual(calls.syncs,[]);
 context.db.batches[0].sourceSummary.folderNameOverrides['name:Cat']='New Cat';await context.handoffFolderGeneration('batch');assert.equal(calls.sent.length,2);assert.equal(calls.sent[1].request.items[0].name,'New Cat');
});

test('uncommitted edits and running operations stop before refresh, save or queueing',async()=>{
 for(const alter of [context=>{context.hasPlanEdits=()=>true},context=>{context.hasFolderNameEdit=()=>true},context=>{context.edit={kind:'batch'}},context=>{context.originalGenerationStates={batch:{running:true}}}]){
  const {context,calls}=await readyHarness();alter(context);await assert.rejects(context.handoffFolderGeneration('batch'),/请先保存/);assert.equal(calls.loads,0);assert.equal(calls.writes.length,0);assert.equal(calls.sent.length,0);
 }
});

test('a non-Drive document keeps its independent Drive output and template configuration',async()=>{
 const {context,calls}=await readyHarness();context.db.batches[0].doc='https://docs.google.com/document/d/fake-document/edit';
 await context.handoffFolderGeneration('batch');assert.equal(calls.writes.length,0);assert.equal(calls.sent[0].request.saveAddress,oldRoot);assert.equal(context.db.batches[0].originalTemplateUrl,'https://drive.google.com/drive/folders/old-template');
});

test('an owner or name change before submission cannot send the stale snapshot',async()=>{
 const changedOwner=await readyHarness({fresh:async current=>{current.session.user.id='another-owner'}});
 await assert.rejects(changedOwner.context.handoffFolderGeneration('batch'),/账号或云端数据已变化/);assert.equal(changedOwner.calls.sent.length,0);assert.equal(changedOwner.calls.writes.length,0);
 const changedNames=await readyHarness({beforeQueue:async current=>{current.db.batches[0].sourceSummary.folderNameOverrides['name:Dog']='Changed after snapshot'}});
 await assert.rejects(changedNames.context.handoffFolderGeneration('batch'),/已变化/);assert.equal(changedNames.calls.sent.length,0);assert.equal(changedNames.panel.hidden,false);
});

test('folder status reports sending rather than creation and does not auto-sync an analysis response',async()=>{
 const {context,calls,nodes,panel}=await readyHarness();await context.handoffFolderGeneration('batch');const job=context.lastAnalysisJob;
 context.statusHandler({source:context.window,origin:context.location.origin,data:{channel:'fake-bridge',type:'STATUS',id:job.id,state:'sent'}});
 assert.match(nodes['#analysisMessage'].textContent,/创建指令已发送/);assert.match(nodes['#analysisMessage'].textContent,/实际创建数量和链接以 GPT 回读为准/);assert.deepEqual(calls.syncs,[]);
 const unavailable=await readyHarness({result:{available:false,accepted:false}});await unavailable.context.handoffFolderGeneration('batch');assert.equal(unavailable.panel.hidden,false);assert.match(unavailable.nodes['#analysisMessage'].textContent,/尚未发送/);assert.equal(panel.hidden,true);
});

test('the retained button routes only to the GPT handoff and legacy Drive callbacks are discarded',()=>{
 const button=between(" if(a==='confirm-create-folders'){"," if(a==='delete-folder'){");let handedOff=0;
 vm.runInNewContext('function click(){'+button+'}\nclick();',{a:'confirm-create-folders',i:'batch',hasPlanEdits:()=>false,hasFolderNameEdit:()=>false,run:action=>action(),handoffFolderGeneration:id=>{assert.equal(id,'batch');handedOff++},performFolderCreation:()=>assert.fail('direct creation'),msg:()=>{}});assert.equal(handedOff,1);
 const removed=[],queries=[],messages=[],context={folderResumeStarted:false,mode:'cloud',session:{user:{id:'owner'}},cloudError:false,reading:0,FOLDER_CREATE_DRAFT:'old-direct-create',folderOAuthReturn:'old-nonce',clearDriveResumeWait:()=>{},sessionStorage:{removeItem:key=>removed.push(key)},clearOAuthQuery:(...args)=>queries.push(args),$:()=>null,msg:message=>messages.push(message),performFolderCreation:()=>assert.fail('legacy direct creation'),run:()=>assert.fail('legacy direct action')};
 vm.createContext(context);vm.runInContext(between('function resumeFolderCreation(){','async function selectLocalFolderParent('),context);context.resumeFolderCreation();
 assert.equal(context.folderResumeStarted,true);assert.deepEqual(removed,['old-direct-create']);assert.deepEqual(queries,[['folder_create','old-nonce']]);assert.match(messages[0],/GPT 交接/);
});
