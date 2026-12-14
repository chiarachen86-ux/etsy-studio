import test from 'node:test';
import assert from 'node:assert/strict';
import {originalGenerationTarget,originalGenerationRequest,assertOriginalGenerationRequest} from '../src/original-generation.js';
import {normalizeOriginalGenerationRequest,usesSharedOriginalRoot,originalGenerationPrompt} from '../extension/core.js';
import {completionRequest} from '../src/completion-progress.js';
import {summaryTypes} from '../src/analysis-summary.js';

const parent='https://drive.google.com/drive/u/0/folders/output-parent';
const chat='https://chatgpt.com/g/g-p-'+ 'a'.repeat(32)+'-project/c/11111111-2222-3333-4444-555555555555';
function batch(){
 const names=['British Shorthair（英国短毛猫） -蜡烛','Ragdoll（布偶猫） -蜡烛','Greyhound（灵缇犬） -蜡烛'];
 const sourceSummary={originalTemplateUrl:'https://drive.google.com/drive/u/0/folders/original-template?usp=sharing',originalGenerationTarget:chat,originalRequirement:'  保留原有文案和构图\r\n只替换宠物图案。  ',analysis:{mode:'separated-demands',imageBasis:'none',folders:names.map(name=>({name})),groups:[]}};
 sourceSummary.folderCreations=Object.fromEntries(names.map((name,index)=>['name:'+name,{name,id:'child-'+index,state:index?'reused':'created',provider:'drive',parentId:'output-parent',destinationKey:'drive:output-parent',url:'https://drive.google.com/drive/folders/child-'+index}]));
 return {id:'batch',name:'12.13.26',saveAddress:parent,sourceSummary};
}

test('generation uses privately saved target and verified destination records, with a one-breed pilot by default',()=>{
 const b=batch(),request=originalGenerationRequest(b);
 assert.equal(request.kind,'original-generation');assert.equal(request.version,1);assert.equal(request.scope,'pilot');
 assert.equal(request.items.length,1);assert.equal(request.items[0].name,b.sourceSummary.analysis.folders[0].name);
 assert.equal(request.items[0].destinationUrl,'https://drive.google.com/drive/folders/child-0');
 assert.equal(request.items[0].breed,request.items[0].name);
 assert.equal(request.templateUrl,'https://drive.google.com/drive/folders/original-template');
 assert.equal(request.saveAddress,'https://drive.google.com/drive/folders/output-parent');
 assert.equal(request.target,'https://chatgpt.com/g/g-p-'+ 'a'.repeat(32)+'/c/11111111-2222-3333-4444-555555555555');
 assert.equal(request.originalRequirement,'保留原有文案和构图\n只替换宠物图案。');
 assert.deepEqual(assertOriginalGenerationRequest(request,b),request);
 delete b.sourceSummary.originalGenerationTarget;assert.throws(()=>originalGenerationTarget(b),/尚未配置/);
 b.originalGenerationTarget='https://example.com/c/11111111-2222-3333-4444-555555555555';assert.throws(()=>originalGenerationTarget(b),/已有对话/);
});

test('all and explicit selected keys keep master order; remaining is selection rather than a completion claim',()=>{
 const b=batch(),keys=b.sourceSummary.analysis.folders.map(folder=>'name:'+folder.name);
 assert.equal(originalGenerationRequest(b,{scope:'all'}).items.length,3);
 assert.deepEqual(originalGenerationRequest(b,{scope:'all',keys:[keys[2],keys[0]]}).items.map(item=>item.key),[keys[0],keys[2]]);
 assert.deepEqual(originalGenerationRequest(b,{scope:'selected',keys:[keys[1]]}).items.map(item=>item.key),[keys[1]]);
 assert.equal(originalGenerationRequest(b,{scope:'pilot',folderKey:keys[2]}).items[0].key,keys[2]);
 assert.deepEqual(originalGenerationRequest(b,{scope:'remaining'}).items.map(item=>item.key),keys.slice(1));
 assert.throws(()=>originalGenerationRequest(b,{keys:['name:missing']}),/已变化/);
 assert.throws(()=>originalGenerationRequest(b,{keys:[keys[0],keys[0]]}),/不重复/);
 assert.throws(()=>originalGenerationRequest(b,{scope:'unknown'}),/范围无效/);
});

test('uncreated, pending, foreign-parent and mismatched output records cannot become upload destinations',()=>{
 for(const mutate of [
  record=>delete record.id,
  record=>record.state='pending',
  record=>record.parentId='other-parent',
  record=>record.destinationKey='drive:other-parent',
  record=>record.provider='local',
  record=>record.url='https://drive.google.com/drive/folders/other-child'
 ]){
  const b=batch(),key='name:'+b.sourceSummary.analysis.folders[0].name;mutate(b.sourceSummary.folderCreations[key]);
  assert.throws(()=>originalGenerationRequest(b),/核对|一致/);
 }
 const b=batch();b.sourceSummary.folderCreations={};assert.throws(()=>originalGenerationRequest(b),/先确认创建/);
 const local=batch();local.saveAddress='/Users/example/output';assert.throws(()=>originalGenerationRequest(local),/Google Drive/);
});

test('template folder validation rejects files, foreign hosts, credentials and using a child output as template',()=>{
 for(const value of ['', 'https://drive.google.com/file/d/image/view','https://example.com/drive/folders/template','https://user:pass@drive.google.com/drive/folders/template','https://drive.google.com/drive/folders/child-0']){
  const b=batch();b.sourceSummary.originalTemplateUrl=value;assert.throws(()=>originalGenerationRequest(b),/模板|不一致/);
 }
 const b=batch();b.originalTemplateUrl='https://drive.google.com/drive/folders/new-template?resourcekey=key-1';
 assert.equal(originalGenerationRequest(b).templateUrl,'https://drive.google.com/drive/folders/new-template?resourcekey=key-1');
});

test('a shared batch root remains a verified snapshot with separate direct-child outputs',()=>{
 const b=batch();b.sourceSummary.originalTemplateUrl=parent;
 const request=originalGenerationRequest(b,{scope:'all'}),normalized=normalizeOriginalGenerationRequest(request);
 assert.equal(usesSharedOriginalRoot(request),true);assert.equal(request.templateUrl,request.saveAddress);assert.equal(normalized.items.length,3);
 assert.deepEqual(assertOriginalGenerationRequest(normalized,b),request);
 assert.match(originalGenerationPrompt(normalized),/不进入任何子目录/);
 for(const item of normalized.items)assert.notEqual(item.destinationUrl,normalized.saveAddress);
 const changed=structuredClone(b);changed.sourceSummary.originalTemplateUrl='https://drive.google.com/drive/folders/another-template';
 assert.throws(()=>assertOriginalGenerationRequest(request,changed),/已变化/);
 const tampered=structuredClone(request);tampered.templateUrl='https://drive.google.com/drive/folders/another-template';
 assert.throws(()=>assertOriginalGenerationRequest(tampered,b),/已变化/);
});

test('sharing the template root never permits output to the root or to a foreign parent',()=>{
 for(const mutate of [
  record=>{record.id='output-parent';record.url='https://drive.google.com/drive/folders/output-parent'},
  record=>record.parentId='other-parent',record=>record.destinationKey='drive:other-parent',record=>record.state='pending'
 ]){
  const b=batch();b.sourceSummary.originalTemplateUrl=parent;
  mutate(b.sourceSummary.folderCreations['name:'+b.sourceSummary.analysis.folders[0].name]);
  assert.throws(()=>originalGenerationRequest(b),/核对|一致/);
 }
});

test('a generation snapshot rejects changes to selected and unselected master names, template, specification and target',()=>{
 const b=batch(),request=originalGenerationRequest(b);
 for(const mutate of [
  changed=>changed.name='Another batch',
  changed=>changed.sourceSummary.analysis.folders.push({name:'New breed'}),
  changed=>changed.sourceSummary.analysis.folders.reverse(),
  changed=>changed.sourceSummary.folderNameOverrides={['name:'+changed.sourceSummary.analysis.folders[1].name]:'New breed'},
  changed=>changed.sourceSummary.originalTemplateUrl='https://drive.google.com/drive/folders/new-template',
  changed=>changed.sourceSummary.originalRequirement='New requirement',
  changed=>changed.sourceSummary.originalGenerationTarget=chat.replace('11111111','aaaaaaaa')
 ]){
  const changed=structuredClone(b);mutate(changed);assert.throws(()=>assertOriginalGenerationRequest(request,changed),/变化|核对|无效/);
 }
});

test('tampering with a generation payload never survives snapshot validation',()=>{
 const b=batch(),request=originalGenerationRequest(b);
 for(const mutate of [
  changed=>changed.items[0].breed='A different breed',
  changed=>changed.items[0].destinationUrl='https://drive.google.com/drive/folders/other',
  changed=>changed.templateUrl='https://drive.google.com/drive/folders/other',
  changed=>changed.target=chat.replace('11111111','aaaaaaaa'),
  changed=>changed.destination.parentId='other'
 ]){
  const changed=structuredClone(request);mutate(changed);assert.throws(()=>assertOriginalGenerationRequest(changed,b),/已变化/);
 }
});

function attachScan(b){
 const request=completionRequest(b);
 b.sourceSummary.completionScan={version:1,complete:true,signature:request.signature,destinationKey:request.destination.key,scannedAt:new Date().toISOString(),folders:Object.fromEntries(request.folders.map((folder,index)=>[folder.key,{name:folder.name,folderId:'scanned-child-'+index,url:'https://drive.google.com/drive/folders/scanned-child-'+index,missing:false,counts:Object.fromEntries(summaryTypes.map(type=>[type,0])),total:0,otherImageCount:0}]))};
 return b;
}
function externallyCreatedBatch(){const b=batch();delete b.sourceSummary.folderCreations;return attachScan(b)}

test('GPT-created directories become upload targets only after a full bound read-only completion scan',()=>{
 const b=batch();delete b.sourceSummary.folderCreations;assert.throws(()=>originalGenerationRequest(b),/刷新完成进度/);
 attachScan(b);const request=originalGenerationRequest(b,{scope:'all'});
 assert.deepEqual(request.items.map(item=>item.destinationUrl),[0,1,2].map(index=>'https://drive.google.com/drive/folders/scanned-child-'+index));
 assert.deepEqual(assertOriginalGenerationRequest(normalizeOriginalGenerationRequest(request),b),request);assert.equal(b.sourceSummary.folderCreations,undefined);
 b.sourceSummary.originalTemplateUrl=parent;assert.equal(usesSharedOriginalRoot(originalGenerationRequest(b)),true);
});

test('stale, partial, future or poisoned completion scans cannot authorize even a pilot destination',()=>{
 const selected=b=>b.sourceSummary.completionScan.folders['name:'+b.sourceSummary.analysis.folders[0].name];
 for(const mutate of [
  b=>b.id='another-batch',b=>b.saveAddress='https://drive.google.com/drive/folders/another-parent',
  b=>b.sourceSummary.analysis.folders[1].name='Renamed unselected breed',b=>b.sourceSummary.analysis.folders.reverse(),
  b=>b.sourceSummary.completionScan.complete=false,b=>b.sourceSummary.completionScan.destinationKey='drive:another-parent',
  b=>b.sourceSummary.completionScan.scannedAt='invalid',b=>b.sourceSummary.completionScan.scannedAt='2026',b=>b.sourceSummary.completionScan.scannedAt=new Date(Date.now()+60000).toISOString(),
  b=>delete b.sourceSummary.completionScan.folders['name:'+b.sourceSummary.analysis.folders[2].name],
  b=>b.sourceSummary.completionScan.folders['name:'+b.sourceSummary.analysis.folders[2].name].counts.原图=-1,
  b=>selected(b).name='Wrong name',b=>selected(b).missing=true,b=>selected(b).folderId='invalid/id',
  b=>selected(b).url='https://evil.invalid/drive/folders/scanned-child-0',
  b=>selected(b).url='http://drive.google.com/drive/folders/scanned-child-0',
  b=>selected(b).url='https://user:pass@drive.google.com/drive/folders/scanned-child-0',
  b=>selected(b).url='https://drive.google.com/file/d/scanned-child-0/view',
  b=>selected(b).url='https://drive.google.com/drive/folders/different-id',
  b=>{selected(b).folderId='output-parent';selected(b).url='https://drive.google.com/drive/folders/output-parent'},
  b=>{selected(b).folderId='original-template';selected(b).url='https://drive.google.com/drive/folders/original-template'},
  b=>{selected(b).folderId='root';selected(b).url='https://drive.google.com/drive/folders/root'},
  b=>{const other=b.sourceSummary.completionScan.folders['name:'+b.sourceSummary.analysis.folders[1].name];other.folderId=selected(b).folderId;other.url=selected(b).url}
 ]){
  const b=externallyCreatedBatch();mutate(b);assert.throws(()=>originalGenerationRequest(b),/核对|重复|模板/);
 }
});

test('a scan never masks a conflicting registered folder and registered destinations keep precedence',()=>{
 const registered=attachScan(batch());assert.equal(originalGenerationRequest(registered).items[0].destinationUrl,'https://drive.google.com/drive/folders/child-0');
 for(const mutate of [record=>record.state='pending',record=>record.parentId='another-parent',record=>record.destinationKey='drive:another-parent',record=>record.name='Wrong registered name',record=>record.url='https://drive.google.com/drive/folders/wrong-id']){
  const b=attachScan(batch()),key='name:'+b.sourceSummary.analysis.folders[0].name;mutate(b.sourceSummary.folderCreations[key]);
  assert.throws(()=>originalGenerationRequest(b),/核对|一致/);
 }
});
