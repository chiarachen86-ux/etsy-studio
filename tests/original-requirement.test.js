import test from 'node:test';
import assert from 'node:assert/strict';
import {originalRequirement,originalPlan} from '../src/original-requirement.js';
import {parseDemandAnalysis} from '../src/demand-model.js';
import {folderPlans,planTotal,saveFolderPlanCount} from '../src/folder-plans.js';
import {alignImageGroups} from '../src/folder-alignment.js';
import {validate,toRow,toDb,emptyTables} from '../src/data.js';

const doc='https://docs.google.com/document/d/names/edit',images='https://drive.google.com/drive/folders/template';
const text='每个文件夹的原图单独设计。Cat 需要3张，Dog 需要4张。';
const folders=[{name:'Cat'},{name:'Dog'}];
function record(imageRequirement={kind:'none',url:''}){return {id:'b',name:'B',doc,imageRequirement,originalRequirement:text}}
function contract(extra={}){return {schema:'etsy-demands-v1',folderSource:doc,imageSource:{kind:'none',url:''},folderRequirements:folders,originalSource:text,originalRequirements:[{name:'Cat',count:3,notes:['简洁背景','避免重复构图']},{name:'Dog',count:4}],imageRequirements:[],notes:[],...extra}}
const payload=data=>({userLinks:[doc,images],latestJson:JSON.stringify(data)});
function summary(data=contract(),r=record()){return {originalRequirement:r.originalRequirement,analysis:parseDemandAnalysis(payload(data),r)}}

test('original textarea normalizes line endings and survives cloud conversion with other summary fields',()=>{
 const input='  构图要求\r\n每个文件夹3张\r保留英文文案  ';
 assert.equal(originalRequirement({originalRequirement:input,sourceSummary:{originalRequirement:'old'}}),'构图要求\n每个文件夹3张\n保留英文文案');
 const row=toRow('batch',{id:'b',name:'B',originalRequirement:input,sourceSummary:{folderCreations:{a:{id:'drive-folder'}},completionScan:{complete:true}}});
 const raw=emptyTables();raw.batches=[row];const saved=toDb(raw).batches[0];
 assert.equal(saved.originalRequirement,'构图要求\n每个文件夹3张\n保留英文文案');assert.equal(saved.sourceSummary.folderCreations.a.id,'drive-folder');assert.equal(saved.sourceSummary.completionScan.complete,true);
 for(const value of ['x'.repeat(8001),'bad\u0000text',{},12])assert.throws(()=>validate('batch',{name:'B',originalRequirement:value}),/原图/);
 assert.equal(originalRequirement({sourceSummary:{originalRequirement:'saved'}}),'saved');
});

test('original-only source produces canonical per-folder plans even when image source is none',()=>{
 const s=summary(),groups=alignImageGroups(s.analysis).groups;
 assert.equal(s.analysis.imageBasis,'none');assert.equal(s.analysis.originalRequirements[0].notes,'简洁背景\n避免重复构图');
 assert.equal(originalPlan(s,groups[0]).planned,3);assert.equal(originalPlan(s,groups[1]).planned,4);assert.equal(originalPlan(s,groups[0]).pending,false);
 assert.equal(folderPlans(s,groups[0]).原图.planned,3);assert.equal(folderPlans(s,groups[0]).场景图.planned,0);assert.equal(planTotal(s),7);
 const changed=saveFolderPlanCount(s,'name:Cat','原图',8);assert.equal(planTotal(changed),12);
 assert.throws(()=>saveFolderPlanCount(changed,'name:Cat','场景图',8),/尚未填写图片需求/);
});

test('explicit originals override the raw shared template once without double counting and allow manual numbers',()=>{
 const image={kind:'folder',url:images,usage:'shared-template'},r=record(image),data=contract({imageSource:image,imageTemplate:{types:{原图:16,场景图:15,品种选择图:3,尺寸图:1,花语图:1,字体选择图:1},total:37,otherImageCount:0}}),s=summary(data,r);
 const groups=alignImageGroups(s.analysis).groups;
 assert.equal(s.analysis.imageTemplate.plannedTotal,37);assert.equal(s.analysis.imageTemplate.types.原图.planned,16);
 assert.equal(folderPlans(s,groups[0]).原图.planned,3);assert.equal(folderPlans(s,groups[1]).原图.planned,4);assert.equal(planTotal(s),49);
 const edited=saveFolderPlanCount(s,'name:Cat','原图',8);assert.equal(originalPlan(edited,groups[0]).planned,8);assert.equal(planTotal(edited),54);assert.equal(folderPlans(edited,groups[0]).场景图.planned,15);
 const legacy={...s,originalRequirement:'',analysis:{...s.analysis}};delete legacy.analysis.originalSource;delete legacy.analysis.originalRequirements;
 assert.equal(originalPlan(legacy,groups[0]).planned,16);assert.equal(planTotal(legacy),74);
});

test('original replies require exact current source, canonical order, complete counts and safe notes',()=>{
 for(const data of [contract({originalSource:'different'}),contract({originalSource:undefined}),contract({originalRequirements:[]}),contract({originalRequirements:[{name:'Dog',count:4},{name:'Cat',count:3}]}),contract({originalRequirements:[{name:'Cat',count:3}]})])assert.throws(()=>parseDemandAnalysis(payload(data),record()),/原图/);
 for(const value of [-1,1.5,'2',Number.MAX_SAFE_INTEGER+1])assert.throws(()=>parseDemandAnalysis(payload(contract({originalRequirements:[{name:'Cat',count:value},{name:'Dog',count:4}]})),record()),/非负整数/);
 assert.throws(()=>parseDemandAnalysis(payload(contract({originalRequirements:[{name:'Cat',count:3,notes:{bad:true}},{name:'Dog',count:4}]})),record()),/说明/);
 assert.throws(()=>parseDemandAnalysis(payload(contract()),{...record(),doc:''}),/文件夹需求文档/);
});

test('legacy replies remain valid without original fields but cannot inject an unexpected original source',()=>{
 const r={...record(),originalRequirement:''},data=contract();delete data.originalSource;delete data.originalRequirements;
 assert.equal(parseDemandAnalysis(payload(data),r).folderCount,2);
 assert.throws(()=>parseDemandAnalysis(payload(contract()),r),/原图需求来源/);
 assert.throws(()=>parseDemandAnalysis(payload({...data,originalRequirements:[{name:'Cat',count:9}]}),r),/原图需求来源/);
 assert.equal(parseDemandAnalysis(payload({...data,originalSource:'',originalRequirements:[]}),r).folderCount,2);
});

test('edited original text is pending until reanalysis while canonical folder renames retain verified counts',()=>{
 const s=summary(),groups=alignImageGroups(s.analysis).groups;
 s.originalRequirement='每个文件夹5张。';assert.deepEqual({...originalPlan(s,groups[0]),source:''},{planned:0,pending:true,notes:'',source:''});assert.equal(planTotal(s),0);
 s.originalRequirement=text;s.folderNameOverrides={'name:Cat':'新名称'};
 assert.equal(originalPlan(s,groups[0]).planned,3);assert.equal(originalPlan(s,groups[0]).pending,false);
 s.analysis.originalRequirements.reverse();assert.equal(originalPlan(s,groups[0]).pending,true);
});

test('inventory remains read-only for other types while explicit original production counts remain editable',()=>{
 const image={kind:'folder',url:images},r=record(image),s=summary(contract({imageSource:image,imageRequirements:[{name:'Cat',types:{原图:16,场景图:15},total:31}]}),r);
 let groups=alignImageGroups(s.analysis).groups;
 assert.equal(folderPlans(s,groups[0]).原图.planned,3);assert.equal(folderPlans(s,groups[0]).场景图.planned,0);assert.equal(planTotal(s),7);
 const edited=saveFolderPlanCount(s,'name:Dog','原图',6);assert.equal(planTotal(edited),9);
 assert.throws(()=>saveFolderPlanCount(edited,'name:Dog','场景图',6),/真实文件/);
});
