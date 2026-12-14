import test from 'node:test';
import assert from 'node:assert/strict';
import {IMAGE_PRODUCTION_TYPES,imageProductionSettings,imageGenerationTarget,imageGenerationRequest,assertImageGenerationRequest} from '../src/image-production.js';
import {completionRequest} from '../src/completion-progress.js';
import {summaryTypes} from '../src/analysis-summary.js';

const drive=id=>'https://drive.google.com/drive/folders/'+id;
const target=index=>'https://chatgpt.com/c/11111111-2222-3333-4444-'+String(index).padStart(12,'0');
const names=['British Shorthair（英国短毛猫） -蜡烛','Ragdoll（布偶猫） -蜡烛','Greyhound（灵缇犬） -蜡烛'];
const keys=names.map(name=>'name:'+name);
function batch(){
 const sourceSummary={imageProduction:Object.fromEntries(IMAGE_PRODUCTION_TYPES.map(type=>[type,{requirement:'  保留产品与文案\r\n只替换本次宠物。  '}])),imageGenerationTargets:Object.fromEntries(IMAGE_PRODUCTION_TYPES.map((type,index)=>[type,target(index+1)])),analysis:{mode:'separated-demands',imageBasis:'document-plan',folders:names.map(name=>({name})),groups:names.map((name,index)=>({name,types:Object.fromEntries(IMAGE_PRODUCTION_TYPES.map((type,i)=>[type,{planned:index===1?0:i+2}]))}))}};
 sourceSummary.folderCreations=Object.fromEntries(names.map((name,index)=>[keys[index],{name,id:'child-'+index,state:index?'reused':'created',provider:'drive',parentId:'output-parent',destinationKey:'drive:output-parent',url:drive('child-'+index)}]));
 return {id:'batch',name:'12.14.26',saveAddress:'https://drive.google.com/drive/u/0/folders/output-parent',imageRequirement:{kind:'folder',url:'https://drive.google.com/drive/u/0/folders/shared-template?usp=sharing',usage:'shared-template'},sourceSummary};
}
const request=(b,options={})=>imageGenerationRequest(b,{imageType:'场景图',...options});

test('each supported type has its own private target, requirement and latest production quantity',()=>{
 const b=batch();
 assert.deepEqual(IMAGE_PRODUCTION_TYPES,['场景图','品种选择图','尺寸图','花语图','字体选择图']);
 IMAGE_PRODUCTION_TYPES.forEach((imageType,index)=>{
  const job=request(b,{imageType,scope:'all'});
  assert.equal(job.version,1);assert.equal(job.kind,'image-generation');assert.equal(job.imageType,imageType);
  assert.equal(job.requirement,'保留产品与文案\n只替换本次宠物。');assert.equal(job.target,target(index+1));
  assert.equal(job.templateUrl,drive('shared-template'));assert.equal(job.saveAddress,drive('output-parent'));
  assert.deepEqual(job.items.map(item=>[item.key,item.planned]),[[keys[0],index+2],[keys[2],index+2]]);
  assert.ok(job.items.every(item=>item.breed===item.name&&item.destinationUrl!==job.templateUrl));
  assert.deepEqual(assertImageGenerationRequest(job,b),job);
 });
});

test('a pilot contains only the selected breed and one image; other scopes retain master order and skip zero plans',()=>{
 const b=batch();
 assert.equal(request(b).items[0].planned,1);assert.equal(request(b).items.length,1);
 assert.equal(request(b,{scope:'pilot',folderKey:keys[2]}).items[0].key,keys[2]);
 assert.deepEqual(request(b,{scope:'selected',keys:[keys[2],keys[0]]}).items.map(item=>item.key),[keys[0],keys[2]]);
 assert.deepEqual(request(b,{scope:'remaining'}).items.map(item=>item.key),[keys[2]]);
 assert.throws(()=>request(b,{scope:'pilot',folderKey:keys[1]}),/没有可制作/);
 b.sourceSummary.folderPlanOverrides=Object.fromEntries(keys.map(key=>[key,{'场景图':0}]));
 assert.throws(()=>request(b,{scope:'all'}),/正整数/);
});

test('manual plans override only the chosen type and ordinary inventory never becomes a production plan',()=>{
 const b=batch();b.sourceSummary.folderPlanOverrides={[keys[0]]:{'场景图':5}};
 assert.equal(request(b,{scope:'all'}).items[0].planned,5);
 assert.equal(request(b,{imageType:'尺寸图',scope:'all'}).items[0].planned,4);
 b.sourceSummary.analysis.imageBasis='folder-count';
 assert.throws(()=>request(b,{scope:'all'}),/没有可制作/);
 for(const value of [-1,1.5,'3',NaN,Number.MAX_SAFE_INTEGER+1]){
  const bad=batch();bad.sourceSummary.folderPlanOverrides={[keys[0]]:{'场景图':value}};
  assert.throws(()=>request(bad),/非负整数/);
 }
});

test('shared-template quantities are expanded against the master folders without treating them as completed images',()=>{
 const b=batch(),types=Object.fromEntries(summaryTypes.map(type=>[type,{planned:type==='场景图'?4:0}]));
 b.sourceSummary.analysis={...b.sourceSummary.analysis,imageBasis:'shared-template',imageTemplate:{types,sourceUrl:drive('shared-template'),plannedTotal:4,otherImageCount:0},groups:[]};
 const job=request(b,{scope:'all'});assert.deepEqual(job.items.map(item=>item.planned),[4,4,4]);
 assert.equal(b.sourceSummary.completionScan,undefined);
});

test('private settings support metadata injection and a separate explicit template without requiring templates in output root',()=>{
 const b=batch();delete b.sourceSummary.imageGenerationTargets['场景图'];
 assert.equal(imageProductionSettings(b,'场景图').target,'');assert.throws(()=>imageGenerationTarget(b,'场景图'),/尚未配置/);
 b.imageGenerationTargets={'场景图':target(25)};b.sourceSummary.imageProduction['场景图'].templateUrl=drive('different-template')+'?resourcekey=key-1';
 assert.equal(request(b).target,target(25));assert.equal(request(b).templateUrl,drive('different-template')+'?resourcekey=key-1');
 assert.notEqual(request(b).templateUrl,request(b).saveAddress);
 delete b.imageGenerationTargets;b.sourceSummary.imageProduction['场景图'].target=target(30);
 assert.equal(imageGenerationTarget(b,'场景图'),target(30));
 b.sourceSummary.imageProduction['场景图'].target='https://example.com/c/'+target(30).split('/').at(-1);
 assert.throws(()=>request(b),/已有对话/);
});

test('unsupported types, scopes, duplicate selections and malformed requirements are rejected',()=>{
 const b=batch();
 for(const imageType of [undefined,'原图','场景','scene',{},'尺寸图 '])assert.throws(()=>request(b,{imageType}),/类型无效/);
 for(const scope of ['missing','ALL','',null])assert.throws(()=>request(b,{scope}),/范围无效/);
 assert.throws(()=>request(b,{scope:'selected'}),/请先选择/);
 assert.throws(()=>request(b,{keys:[keys[0],keys[0]]}),/不重复/);
 assert.throws(()=>request(b,{keys:['name:unknown']}),/已变化/);
 assert.throws(()=>request(b,{keys:[keys[0]],folderKey:keys[0]}),/一种/);
 for(const value of [{},'x'.repeat(8001),'bad\u0000text']){
  const bad=batch();bad.sourceSummary.imageProduction['场景图'].requirement=value;assert.throws(()=>request(bad),/需求/);
 }
});

test('missing, pending, foreign-parent and conflicting folder records never authorize a destination',()=>{
 for(const mutate of [record=>delete record.id,record=>record.state='pending',record=>record.parentId='foreign-parent',record=>record.destinationKey='drive:foreign-parent',record=>record.provider='local',record=>record.name='other breed',record=>record.url=drive('other-child'),record=>{record.id='shared-template';record.url=drive('shared-template')},record=>{record.id='output-parent';record.url=drive('output-parent')},record=>{record.id='root';record.url=drive('root')}]){
  const b=batch();mutate(b.sourceSummary.folderCreations[keys[0]]);assert.throws(()=>request(b),/核对|一致|链接/);
 }
 const b=batch();delete b.sourceSummary.folderCreations;assert.throws(()=>request(b),/刷新完成进度/);
 b.saveAddress='/Users/example/output';assert.throws(()=>request(b),/Google Drive/);
});

test('templates and save addresses require actual HTTPS Drive directories, but may share a root',()=>{
 for(const value of ['',drive('root'),'https://drive.google.com/file/d/template/view','http://drive.google.com/drive/folders/template','https://example.com/drive/folders/template','https://user:pass@drive.google.com/drive/folders/template',drive('template')+'\n']){
  const b=batch();b.sourceSummary.imageProduction['场景图'].templateUrl=value;assert.throws(()=>request(b),/模板.*链接/);
 }
 const b=batch();b.sourceSummary.imageProduction['场景图'].templateUrl=b.saveAddress;
 assert.equal(request(b).templateUrl,request(b).saveAddress);
});

test('snapshots bind all master names and chosen-type plans, even unselected zero plans',()=>{
 const b=batch(),job=request(b);
 for(const mutate of [changed=>changed.name='new batch',changed=>changed.sourceSummary.analysis.folders.reverse(),changed=>changed.sourceSummary.analysis.folders.push({name:'New breed'}),changed=>changed.sourceSummary.folderNameOverrides={[keys[1]]:'Renamed zero breed'},changed=>changed.sourceSummary.analysis.groups[1].types.场景图.planned=1,changed=>changed.sourceSummary.analysis.groups[2].types.场景图.planned=9,changed=>changed.sourceSummary.imageProduction['场景图'].requirement='changed requirement',changed=>changed.imageRequirement.url=drive('new-template'),changed=>changed.sourceSummary.imageGenerationTargets.场景图=target(55)]){
  const changed=structuredClone(b);mutate(changed);assert.throws(()=>assertImageGenerationRequest(job,changed),/变化|核对|无效/);
 }
 const changed=structuredClone(b);changed.sourceSummary.imageProduction['尺寸图'].requirement='another type changes independently';
 assert.deepEqual(assertImageGenerationRequest(job,changed),job);
});

test('tampering with type, count, breed, target or destination is rejected by the current snapshot',()=>{
 const b=batch(),job=request(b);
 for(const mutate of [changed=>changed.imageType='尺寸图',changed=>changed.items[0].planned=4,changed=>changed.items[0].breed='other breed',changed=>changed.items[0].destinationUrl=drive('foreign-child'),changed=>changed.destination.parentId='foreign-parent',changed=>changed.target=target(55),changed=>changed.templateUrl=drive('foreign-template'),changed=>changed.signature+='x']){
  const changed=structuredClone(job);mutate(changed);assert.throws(()=>assertImageGenerationRequest(changed,b),/已变化/);
 }
});

function attachScan(b){
 const scan=completionRequest(b);
 b.sourceSummary.completionScan={version:1,complete:true,signature:scan.signature,destinationKey:scan.destination.key,scannedAt:new Date().toISOString(),folders:Object.fromEntries(scan.folders.map((folder,index)=>[folder.key,{name:folder.name,folderId:'scanned-child-'+index,url:drive('scanned-child-'+index),missing:false,counts:Object.fromEntries(summaryTypes.map(type=>[type,0])),total:0,otherImageCount:0}]))};
 return b;
}
test('external folders require a complete, current and strictly bound read-only scan',()=>{
 const b=batch();delete b.sourceSummary.folderCreations;attachScan(b);
 assert.deepEqual(request(b,{scope:'all'}).items.map(item=>item.destinationUrl),[drive('scanned-child-0'),drive('scanned-child-2')]);
 for(const mutate of [changed=>changed.sourceSummary.completionScan.complete=false,changed=>changed.sourceSummary.completionScan.scannedAt='invalid',changed=>changed.sourceSummary.completionScan.scannedAt=new Date(Date.now()+60000).toISOString(),changed=>delete changed.sourceSummary.completionScan.folders[keys[1]],changed=>changed.sourceSummary.completionScan.folders[keys[1]].counts.原图=-1,changed=>changed.sourceSummary.analysis.folders[1].name='new name',changed=>changed.sourceSummary.completionScan.folders[keys[0]].url=drive('other-id'),changed=>{changed.sourceSummary.completionScan.folders[keys[1]].folderId='scanned-child-0';changed.sourceSummary.completionScan.folders[keys[1]].url=drive('scanned-child-0')}]){
  const changed=structuredClone(b);mutate(changed);assert.throws(()=>request(changed),/核对/);
 }
});

test('a full scan cannot mask a conflicting registered destination',()=>{
 const b=attachScan(batch());b.sourceSummary.folderCreations[keys[0]].state='pending';
 assert.throws(()=>request(b),/核对/);
});

test('resource keys never disguise duplicate output IDs and legitimate Drive breed names can contain slashes',()=>{
 const b=batch();b.sourceSummary.folderCreations[keys[2]].id='child-0';b.sourceSummary.folderCreations[keys[2]].url=drive('child-0')+'?resourcekey=other-key';
 assert.throws(()=>request(b,{scope:'all'}),/同一输出文件夹/);
 const valid=batch(),name='Orange / Ginger Cat -蜡烛';
 valid.sourceSummary.folderNameOverrides={[keys[0]]:name};valid.sourceSummary.folderCreations[keys[0]].name=name;
 assert.equal(request(valid).items[0].name,name);
});
