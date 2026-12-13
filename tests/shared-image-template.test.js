import test from 'node:test';
import assert from 'node:assert/strict';
import {applySharedImageTemplate,parseDemandAnalysis,getImageRequirement} from '../src/demand-model.js';
import {alignImageGroups} from '../src/folder-alignment.js';
import {folderPlans,planTotal,saveFolderPlanCount} from '../src/folder-plans.js';
import {folderName,renameFolder} from '../src/folder-names.js';
import {emptyTables,toRow,toDb,validate} from '../src/data.js';
import {summaryTypes} from '../src/analysis-summary.js';

const source='https://drive.google.com/drive/folders/1Bo9Dn4s7NRVYJtRqQA7g5GPME-anYRZJ';
const doc='https://docs.google.com/document/d/folder-demand/edit';
const counts={原图:16,场景图:15,品种选择图:3,尺寸图:1,花语图:1,字体选择图:1};
const imageRequirement={kind:'folder',url:source,usage:'shared-template'};
const folders=Array.from({length:10},(_,index)=>({name:'Theme '+index}));
const oldSummary=()=>({saveAddress:'/output',folderNameOverrides:{'name:Theme 0':'Saved display name'},folderPlanOverrides:{},folderCreations:{'name:Theme 0':{state:'created',name:'Saved display name',destinationKey:'local:/output'}},analysis:{version:4,mode:'separated-demands',folderSource:doc,folders:structuredClone(folders),folderCount:10,imageSource:{kind:'folder',url:source},imageBasis:'folder-count',groups:[{name:'Greyhound (1)',url:source,types:Object.fromEntries(summaryTypes.map(type=>[type,{existing:counts[type]||0}])),otherImageCount:0,existingTotal:37}],types:Object.fromEntries(summaryTypes.map(type=>[type,{existing:counts[type]||0}])),existingTotal:37,plannedTotal:0,notes:['Greyhound (1) 只读统计，不作为制作计划。'],warnings:['旧匹配提示']}});
function contract(overrides={}){return {schema:'etsy-demands-v1',folderSource:doc,imageSource:imageRequirement,folderRequirements:folders,imageRequirements:[],imageTemplate:{types:counts,total:37,otherImageCount:0},notes:['全部文件夹共用这套图片需求。'],...overrides}}
const parse=data=>parseDemandAnalysis({latestJson:JSON.stringify(data),userLinks:[doc,source]},{doc,imageRequirement});

test('explicit shared template expands 37 planned images into every naming folder, without source groups or completion',()=>{
 const a=parse(contract());
 assert.equal(a.imageBasis,'shared-template');assert.equal(a.version,5);assert.equal(a.plannedTotal,370);assert.equal(a.existingTotal,0);assert.equal(a.imageTemplate.plannedTotal,37);assert.equal(a.imageTemplate.sourceUrl,source);assert.equal(a.types.场景图.planned,150);
 assert.deepEqual(a.groups.map(group=>group.name),folders.map(folder=>folder.name));
 for(const group of a.groups){assert.equal(group.plannedTotal,37);assert.equal(group.existingTotal,0);assert.equal(group.types.原图.planned,16);assert.equal(group.types.首图.planned,0);assert.ok(!('existing' in group.types.原图));assert.equal(group.pending,false);assert.equal(group.sourceGroup,undefined)}
 assert.equal(JSON.stringify(a.groups).includes('Greyhound'),false);assert.equal(planTotal({analysis:a}),370);
 a.groups[0].types.场景图.planned=99;assert.equal(a.groups[1].types.场景图.planned,15);assert.equal(a.imageTemplate.types.场景图.planned,15);
});

test('explicit migration preserves batch metadata and does not mutate source inventory or retain old source-name notes',()=>{
 const before=oldSummary(),snapshot=structuredClone(before),next=applySharedImageTemplate(before,imageRequirement);
 assert.deepEqual(before,snapshot);assert.deepEqual(next.folderNameOverrides,before.folderNameOverrides);assert.deepEqual(next.folderPlanOverrides,before.folderPlanOverrides);assert.deepEqual(next.folderCreations,before.folderCreations);assert.equal(next.saveAddress,'/output');assert.deepEqual(next.imageRequirement,imageRequirement);
 assert.equal(next.analysis.plannedTotal,370);assert.equal(next.analysis.existingTotal,0);assert.equal(next.analysis.groups.length,10);assert.equal(next.analysis.groups[0].types.原图.planned,16);assert.equal(next.analysis.notes.join('').includes('Greyhound'),false);assert.deepEqual(next.analysis.warnings,[]);
 const repeated=applySharedImageTemplate(next,imageRequirement);assert.equal(repeated.analysis.plannedTotal,370);assert.equal(repeated.analysis.groups.length,10);
});

test('migration is bound to an explicitly selected matching Drive source and rejects incomplete inventory',()=>{
 const summary=oldSummary(),variant={...imageRequirement,url:source.replace('/drive/','/drive/u/0/')+'?usp=sharing#test'};
 assert.equal(applySharedImageTemplate(summary,variant).analysis.plannedTotal,370);
 assert.throws(()=>applySharedImageTemplate(summary,{kind:'folder',url:source}),/明确选择/);
 assert.throws(()=>applySharedImageTemplate(summary,{...imageRequirement,url:source+'-other'}),/来源.*不一致/);
 const wrong=oldSummary();wrong.analysis.imageSource.url=source+'-other';assert.throws(()=>applySharedImageTemplate(wrong,imageRequirement),/来源.*不一致/);
 const partial=oldSummary();partial.analysis.groups[0].existingTotal=38;assert.throws(()=>applySharedImageTemplate(partial,imageRequirement),/统计不完整|总数不一致/);
 const unknown=oldSummary();unknown.analysis.groups[0].otherImageCount=1;unknown.analysis.groups[0].existingTotal=38;unknown.analysis.existingTotal=38;assert.throws(()=>applySharedImageTemplate(unknown,imageRequirement),/未分类/);
});

test('manual changes apply to one folder while the shared template and other groups stay independent',()=>{
 let summary=applySharedImageTemplate(oldSummary(),imageRequirement);
 summary=saveFolderPlanCount(summary,'name:Theme 0','场景图',99);
 let groups=alignImageGroups(summary.analysis).groups;
 assert.equal(folderPlans(summary,groups[0]).场景图.planned,99);assert.equal(folderPlans(summary,groups[1]).场景图.planned,15);assert.equal(planTotal(summary),454);assert.equal(summary.analysis.imageTemplate.types.场景图.planned,15);
 summary=renameFolder(summary,'name:Theme 0','Renamed folder');groups=alignImageGroups(summary.analysis).groups;assert.equal(folderName(summary,groups[0].namingFolder),'Renamed folder');assert.equal(folderPlans(summary,groups[0]).场景图.planned,99);
 summary={...summary,analysis:{...summary.analysis,folders:summary.analysis.folders.concat({name:'New theme'})}};groups=alignImageGroups(summary.analysis).groups;assert.equal(groups.length,11);assert.equal(groups[10].plannedTotal,37);assert.equal(groups[10].name,'New theme');assert.equal(planTotal(summary),491);assert.deepEqual(alignImageGroups(summary.analysis).unmatchedSources,[]);
});

test('legacy folder inventory remains inventory unless the current input explicitly opts into shared use',()=>{
 const legacyRecord={doc,imageRequirement:{kind:'folder',url:source}};
 const data={...contract(),imageSource:legacyRecord.imageRequirement,imageRequirements:[{name:'Greyhound (1)',url:source,types:counts,total:37,otherImageCount:0}]};delete data.imageTemplate;
 const a=parseDemandAnalysis({latestJson:JSON.stringify(data),userLinks:[doc,source]},legacyRecord);
 assert.equal(a.imageBasis,'folder-count');assert.equal(a.existingTotal,37);assert.equal(a.plannedTotal,0);assert.equal(a.groups.length,1);assert.equal(a.groups[0].name,'Greyhound (1)');assert.equal(planTotal({analysis:a}),0);assert.ok(alignImageGroups(a).groups.every(group=>group.pending));
 assert.throws(()=>parse(data),/模板模式.*不一致/);
 assert.throws(()=>parse(contract({imageSource:{kind:'folder',url:source}})),/模板模式.*不一致/);
});

test('shared template contract rejects ambiguous source groups and unclassified or inconsistent quantities',()=>{
 assert.throws(()=>parse(contract({imageRequirements:[{name:'Greyhound (1)',types:counts}]})),/一份模板/);
 assert.throws(()=>parse(contract({imageTemplate:{types:counts,total:38,otherImageCount:0}})),/总数.*不一致/);
 assert.throws(()=>parse(contract({imageTemplate:{types:counts,total:38,otherImageCount:1}})),/未分类/);
 assert.throws(()=>parse(contract({imageTemplate:{types:{...counts,未知图:2},total:39}})),/类型清单无效/);
 assert.throws(()=>parse(contract({folderRequirements:[]})),/文件夹需求清单/);
 assert.throws(()=>parse(contract({imageTemplate:{types:{原图:-1},total:-1}})),/非负整数/);
});

test('shared source usage survives storage and invalid flags cannot silently change a document into a template',()=>{
 assert.deepEqual(getImageRequirement({sourceSummary:{imageRequirement}}),imageRequirement);
 const row=toRow('batch',{id:'b',name:'Batch',doc,imageRequirement,sourceSummary:oldSummary()}),raw=emptyTables();raw.batches=[row];const next=toDb(raw).batches[0];assert.deepEqual(next.imageRequirement,imageRequirement);assert.deepEqual(next.sourceSummary.folderCreations,oldSummary().folderCreations);assert.doesNotThrow(()=>validate('batch',{name:'Batch',imageRequirement}));
 for(const image of [{kind:'document',url:doc,usage:'shared-template'},{kind:'folder',url:source,usage:'unknown'},{kind:'folder',url:'https://example.com/drive/folders/id',usage:'shared-template'}])assert.throws(()=>validate('batch',{name:'B',imageRequirement:image}),/模板/);
 assert.throws(()=>getImageRequirement({imageRequirement:{kind:'document',url:doc,usage:'shared-template'}}),/模板模式无效/);
});
