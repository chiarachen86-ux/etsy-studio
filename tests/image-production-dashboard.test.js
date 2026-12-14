import test from 'node:test';
import assert from 'node:assert/strict';
import {overviewPanel,imageProductionPanel} from '../src/dashboard.js';
import {IMAGE_PRODUCTION_TYPES,imageGenerationRequest} from '../src/image-production.js';
import {completionRequest} from '../src/completion-progress.js';
import {summaryTypes} from '../src/analysis-summary.js';

const target='https://chatgpt.com/c/11111111-2222-3333-4444-555555555555';
function records(){
 const folders=[{name:'A'},{name:'B'}],counts={场景图:7,品种选择图:3,尺寸图:2,花语图:1,字体选择图:1};
 const batch={id:'batch',name:'Batch',date:'2026-12-14',doc:'https://docs.google.com/document/d/names/edit',saveAddress:'https://drive.google.com/drive/folders/output',sourceSummary:{
  analysis:{mode:'document-plan',folderCount:2,folders,groups:folders.map(({name},index)=>({name,types:Object.fromEntries(summaryTypes.map(type=>[type,{planned:(counts[type]||0)+(counts[type]&&index?1:0)}]))}))},
  imageProduction:Object.fromEntries(IMAGE_PRODUCTION_TYPES.map(imageType=>[imageType,{requirement:imageType+'制作需求 <template>',templateUrl:'https://drive.google.com/drive/folders/template-'+encodeURIComponent(imageType).replaceAll('%','')} ])),
  imageGenerationTargets:Object.fromEntries(IMAGE_PRODUCTION_TYPES.map(imageType=>[imageType,target])),
  folderCreations:Object.fromEntries(folders.map(({name})=>['name:'+name,{name,id:'child-'+name,parentId:'output',provider:'drive',state:'created',destinationKey:'drive:output',url:'https://drive.google.com/drive/folders/child-'+name}]))
 }};
 return {batches:[batch],products:[],tasks:[]};
}

test('only the first folder exposes compact production actions for the supported image types',()=>{
 const html=overviewPanel(records());
 assert.equal((html.match(/data-action="open-original-production"/g)||[]).length,1);
 assert.equal((html.match(/data-action="open-image-production"/g)||[]).length,IMAGE_PRODUCTION_TYPES.length);
 for(const imageType of IMAGE_PRODUCTION_TYPES)for(const name of ['A']){
  assert.ok(html.includes('data-action="open-image-production" data-id="batch" data-folder-key="name:'+name+'" data-image-type="'+imageType+'" aria-label="打开 '+name+' 的'+imageType+'制作操作">制作</button>'));
 }
 assert.doesNotMatch(html,/data-action="open-(?:original|image)-production"[^>]*data-folder-key="name:B"/);
 assert.doesNotMatch(html,/data-image-stage|data-image-editor|generate-image-pilot/);
 assert.doesNotMatch(html,/data-action="open-image-production"[^>]*data-image-type="(?:原图|包装图)"/);
});

test('any number of folder tables keeps one action per type on each batch first folder',()=>{
 const data=records(),first=data.batches[0];
 for(const name of ['C','D']){
  first.sourceSummary.analysis.folders.push({name});
  first.sourceSummary.analysis.groups.push({...structuredClone(first.sourceSummary.analysis.groups[0]),name});
 }
 first.sourceSummary.analysis.folderCount=4;
 const second=structuredClone(first);second.id='second';
 for(const folder of [...second.sourceSummary.analysis.folders,...second.sourceSummary.analysis.groups])folder.name='Second '+folder.name;
 data.batches.push(second);
 const html=overviewPanel(data),actions=[...html.matchAll(/data-action="open-(original|image)-production" data-id="([^"]+)" data-folder-key="([^"]+)"(?: data-image-type="([^"]+)")?/g)].map(([,kind,batchId,key,type])=>({batchId,key,type:kind==='original'?'原图':type}));
 assert.equal(actions.length,(IMAGE_PRODUCTION_TYPES.length+1)*2);
 for(const [batchId,key] of [['batch','name:A'],['second','name:Second A']])for(const type of ['原图',...IMAGE_PRODUCTION_TYPES]){
  assert.deepEqual(actions.filter(action=>action.batchId===batchId&&action.type===type),[{batchId,key,type}]);
 }
 assert.equal((html.match(/data-plan-editor /g)||[]).length,8);
 assert.equal((html.match(/<th>完成进度<\/th>/g)||[]).length,8);
 for(const type of summaryTypes)assert.equal((html.match(new RegExp('data-type="'+type+'"','g'))||[]).length,8);
});

test('image panels bind selected folder progress and editor settings to one image type',()=>{
 const batch=records().batches[0];batch.sourceSummary.folderNameOverrides={'name:B':'B <品种乙>'};batch.sourceSummary.folderCreations['name:B'].name='B <品种乙>';
 const request=completionRequest(batch),counts=Object.fromEntries(summaryTypes.map(type=>[type,type==='场景图'?2:type==='品种选择图'?1:0]));
 batch.sourceSummary.completionScan={version:1,complete:true,signature:request.signature,destinationKey:request.destination.key,scannedAt:'2026-12-14T01:00:00Z',folders:Object.fromEntries(request.folders.map((folder,index)=>[folder.key,{name:folder.name,folderId:'child-'+index,counts,total:3,otherImageCount:0,missing:false}]))};
 const before=structuredClone(batch),scene=imageProductionPanel(batch,'name:B','场景图'),breed=imageProductionPanel(batch,'name:B','品种选择图');
 assert.match(scene,/<h4 data-image-folder-label>B &lt;品种乙&gt;<\/h4>/);
 assert.match(scene,/data-image-quantity>8<\/strong>/);
 assert.match(scene,/data-image-progress><span data-completion-count="场景图">2 \/ 8<\/span><span class="muted"> · 25%/);
 assert.match(breed,/data-image-quantity>4<\/strong>/);
 assert.match(breed,/data-completion-count="品种选择图">1 \/ 4/);
 assert.match(scene,/data-image-editor data-image-type="场景图" data-batch-id="batch" data-image-unsaved="false"/);
 assert.match(scene,/data-image-requirement[^>]*>场景图制作需求 &lt;template&gt;<\/textarea>/);
 assert.match(scene,/data-action="generate-image-pilot" data-id="batch" data-image-type="场景图" data-folder-key="name:B" >先试做1张/);
 for(const action of ['generate-image-prompt','copy-image-prompt'])assert.ok(scene.includes('data-action="'+action+'" data-id="batch" data-image-type="场景图"'));
 assert.match(scene,/data-image-generation-status="batch" data-image-type="场景图"/);
 assert.match(scene,/本批次所有品种共用/);
 assert.doesNotMatch(scene,/品种选择图制作需求|data-original-editor|<品种乙>|<template>/);
 assert.deepEqual(batch,before);
});

test('completion claims and duplicate submission controls use only matching type jobs',()=>{
 const batch=records().batches[0],sceneRequest=imageGenerationRequest(batch,{imageType:'场景图',scope:'all'});
 batch.sourceSummary.imageGenerationJobs=[{id:'scene-job',imageType:'场景图',signature:sceneRequest.signature,state:'sent'}];
 const scene=imageProductionPanel(batch,'name:A','场景图'),breed=imageProductionPanel(batch,'name:A','品种选择图');
 assert.match(scene,/data-action="generate-image-all" data-id="batch" data-image-type="场景图" disabled/);
 assert.match(scene,/data-action="resume-image" data-id="batch" data-image-type="场景图" >只补缺项/);
 assert.match(scene,/场景图制作指令已发送；实际生成和上传数量以完成进度为准/);
 assert.match(scene,/data-image-progress><span class="muted">待统计<\/span>/);
 assert.match(breed,/data-action="generate-image-all" data-id="batch" data-image-type="品种选择图" >制作全部品种/);
 assert.doesNotMatch(breed,/data-action="resume-image"|制作指令已发送/);
 batch.sourceSummary.imageGenerationJobs=[{imageType:'品种选择图',signature:sceneRequest.signature,state:'queued'}];
 assert.match(imageProductionPanel(batch,'name:A','场景图'),/data-action="generate-image-all" data-id="batch" data-image-type="场景图" >制作全部品种/);
});

test('sent pilots lock only their selected folder and image type',()=>{
 const batch=records().batches[0],pilot=imageGenerationRequest(batch,{imageType:'尺寸图',scope:'pilot',folderKey:'name:B'});
 batch.sourceSummary.imageGenerationJobs=[{imageType:'尺寸图',signature:pilot.signature,state:'sent'}];
 assert.match(imageProductionPanel(batch,'name:B','尺寸图'),/data-action="generate-image-pilot"[^>]*data-folder-key="name:B" disabled>先试做1张/);
 assert.match(imageProductionPanel(batch,'name:A','尺寸图'),/data-action="generate-image-pilot"[^>]*data-folder-key="name:A" >先试做1张/);
 assert.match(imageProductionPanel(batch,'name:B','花语图'),/data-action="generate-image-pilot"[^>]*data-folder-key="name:B" >先试做1张/);
});

test('missing configuration is editable while running work disables changes and actions',()=>{
 const batch=records().batches[0];delete batch.sourceSummary.imageProduction.花语图;
 const missing=imageProductionPanel(batch,'name:A','花语图');
 assert.match(missing,/data-action="generate-image-all" data-id="batch" data-image-type="花语图" disabled/);
 assert.doesNotMatch(missing,/<textarea[^>]*disabled/);
 for(const state of [{generationState:{running:true,message:'正在交接'}},{completionState:{running:true}},{deletionState:{running:true}}]){
  const html=imageProductionPanel(batch,'name:A','尺寸图',state);
  assert.match(html,/<textarea[^>]*disabled/);assert.match(html,/<input[^>]*data-image-template[^>]*disabled/);
  assert.match(html,/data-action="generate-image-pilot"[^>]*disabled/);assert.match(html,/data-action="generate-image-all"[^>]*disabled/);
 }
});

test('unsupported types and changed or ambiguous folder selections fail before opening',()=>{
 const batch=records().batches[0];
 for(const type of ['原图','包装图','场景图<script>',undefined])assert.throws(()=>imageProductionPanel(batch,'name:A',type),/图片类型/);
 for(const key of [undefined,'','name:Deleted'])assert.throws(()=>imageProductionPanel(batch,key,'场景图'),/文件夹已变化/);
 batch.sourceSummary.analysis.groups.push({name:'A',types:{}});
 assert.throws(()=>imageProductionPanel(batch,'name:A','场景图'),/文件夹已变化/);
});
