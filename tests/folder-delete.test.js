import test from 'node:test';
import assert from 'node:assert/strict';
import {folderDeletionRequest,assertFolderDeletionRequest,finishFolderDeletion,applyFolderDeletions} from '../src/folder-delete.js';
import {makeSharedImageTemplate,sharedTemplateAnalysis} from '../src/shared-image-template.js';
import {planTotal} from '../src/folder-plans.js';

const parent='https://drive.google.com/drive/folders/output';
const source='https://drive.google.com/drive/folders/template';
function batch(names=['Cat','Dog']){
 const folders=names.map(name=>({name})),template=makeSharedImageTemplate({原图:16,场景图:15,品种选择图:3,尺寸图:1,花语图:1,字体选择图:1},{sourceUrl:source,total:37});
 const analysis=sharedTemplateAnalysis({folders,notes:[]},template);
 const folderCreations=Object.fromEntries(names.map((name,index)=>['name:'+name,{id:'child-'+index,name,state:'created',provider:'drive',parentId:'output',destinationKey:'drive:output',url:'https://drive.google.com/drive/folders/child-'+index}]));
 return {id:'batch',saveAddress:parent,sourceSummary:{saveAddress:parent,imageRequirement:{kind:'folder',url:source,usage:'shared-template'},analysis,folderCreations,folderNameOverrides:{'name:Cat':'Renamed Cat'},folderPlanOverrides:{'name:Cat':{场景图:20},'name:Dog':{原图:5}},completionScan:{complete:true,folders:{'name:Cat':{total:1},'name:Dog':{total:2}}},originalGenerationJobs:[{id:'existing-job',state:'sent'}]}};
}
const result=request=>({id:request.folderId,name:request.driveName,parentId:request.destination.parentId,trashed:true,url:'https://drive.google.com/drive/folders/'+request.folderId});

test('request retains actual registered Drive name after workbench-only rename and binds owner/current parent',()=>{
 const b=batch(),request=folderDeletionRequest(b,'name:Cat','owner');
 assert.equal(request.name,'Renamed Cat');assert.equal(request.driveName,'Cat');assert.equal(request.folderId,'child-0');assert.ok(request.protectedIds.includes('output'));assert.ok(request.protectedIds.includes('template'));
 assert.doesNotThrow(()=>assertFolderDeletionRequest(request,b,'owner'));
 assert.throws(()=>assertFolderDeletionRequest(request,b,'other'),/失效/);
 assert.throws(()=>assertFolderDeletionRequest(request,b,'owner',request.at+3600001),/失效/);
 b.sourceSummary.folderNameOverrides['name:Cat']='Changed';assert.throws(()=>assertFolderDeletionRequest(request,b,'owner'),/变化/);
});

test('snapshot rejects tampered target, mismatched records and protected source/root IDs',()=>{
 const b=batch(),request=folderDeletionRequest(b,'name:Cat','owner');request.folderId='other';assert.throws(()=>assertFolderDeletionRequest(request,b,'owner'),/变化/);
 for(const id of ['output','template']){const value=batch();value.sourceSummary.folderCreations['name:Cat'].id=id;value.sourceSummary.folderCreations['name:Cat'].url='https://drive.google.com/drive/folders/'+id;assert.throws(()=>folderDeletionRequest(value,'name:Cat','owner'),/不能删除/)}
 const mismatch=batch();mismatch.sourceSummary.folderCreations['name:Cat'].url='https://drive.google.com/drive/folders/wrong';assert.throws(()=>folderDeletionRequest(mismatch,'name:Cat','owner'),/不完整|不一致/);
 const pending=batch();pending.sourceSummary.folderCreations['name:Cat'].state='pending';assert.equal(folderDeletionRequest(pending,'name:Cat','owner').folderId,'child-0');
 const local=batch();local.saveAddress='/Users/example/output';assert.throws(()=>folderDeletionRequest(local,'name:Cat','owner'),/Google Drive/);
});

test('verified trash removes exactly one master and its original/image/manual data while archiving other metadata',()=>{
 const b=batch(),request=folderDeletionRequest(b,'name:Cat','owner');
 b.sourceSummary.originalRequirement='每个文件夹制作独立原图';b.sourceSummary.analysis.originalSource=b.sourceSummary.originalRequirement;b.sourceSummary.analysis.originalRequirements=[{name:'Cat',count:2,notes:'cat notes'},{name:'Dog',count:3,notes:'dog notes'}];
 b.sourceSummary.folderDeletionPending={'name:Cat':{request,resolved:result(request)},unrelated:{request:{signature:'another'}}};
 const before=structuredClone(b.sourceSummary),next=finishFolderDeletion(b.sourceSummary,request,result(request));
 assert.deepEqual(b.sourceSummary,before);assert.deepEqual(next.analysis.folders.map(item=>item.name),['Dog']);assert.deepEqual(next.analysis.groups.map(item=>item.name),['Dog']);assert.equal(next.analysis.folderCount,1);assert.equal(next.analysis.plannedTotal,37);assert.equal(next.analysis.types.原图.planned,16);
 assert.deepEqual(next.analysis.originalRequirements,[{name:'Dog',count:3,notes:'dog notes'}]);assert.equal(next.analysis.originalSource,b.sourceSummary.originalRequirement);assert.equal(planTotal(next),26);
 assert.equal(next.folderCreations['name:Cat'],undefined);assert.equal(next.folderNameOverrides['name:Cat'],undefined);assert.equal(next.folderPlanOverrides['name:Cat'],undefined);assert.deepEqual(next.folderPlanOverrides['name:Dog'],{原图:5});assert.equal(next.completionScan,undefined);
 assert.equal(next.folderDeletionPending['name:Cat'],undefined);assert.ok(next.folderDeletionPending.unrelated);assert.deepEqual(next.originalGenerationJobs,b.sourceSummary.originalGenerationJobs);
 const tombstone=next.folderDeletions['name:Cat'];assert.equal(tombstone.state,'trashed');assert.equal(tombstone.folderId,'child-0');assert.equal(tombstone.removed.folderCreations['name:Cat'].id,'child-0');assert.equal(tombstone.removed.analysis.originalRequirements[0].notes,'cat notes');
});

test('deleting one of ten shared categories changes 370 to 333 and old analyses cannot resurrect the category',()=>{
 const b=batch(Array.from({length:10},(_,i)=>'Theme '+i)),oldAnalysis=structuredClone(b.sourceSummary.analysis),request=folderDeletionRequest(b,'name:Theme 0','owner');
 const summary=finishFolderDeletion(b.sourceSummary,request,result(request));assert.equal(planTotal(summary),333);assert.equal(summary.analysis.plannedTotal,333);
 const synced=applyFolderDeletions(oldAnalysis,summary);assert.equal(synced.folderCount,9);assert.equal(synced.groups.length,9);assert.equal(synced.plannedTotal,333);assert.equal(oldAnalysis.folders.length,10);
 const changed={...oldAnalysis,folders:[{name:'Completely different'},...oldAnalysis.folders]};const keepNew=applyFolderDeletions(changed,summary);assert.equal(keepNew.folderCount,10);assert.ok(keepNew.folders.some(item=>item.name==='Completely different'));
});

test('inventory source aliases associated with a deleted canonical folder disappear, including the final folder',()=>{
 const b=batch(['Greyhound（灵缇犬） -蜡烛']);delete b.sourceSummary.folderNameOverrides;
 b.sourceSummary.analysis={mode:'separated-demands',imageBasis:'folder-count',folderCount:1,folders:[{name:'Greyhound（灵缇犬） -蜡烛'}],groups:[{name:'Greyhound (1)',types:{原图:{existing:16},场景图:{existing:15}},otherImageCount:2,existingTotal:33}],existingTotal:33,plannedTotal:0,originalSource:'req',originalRequirements:[{name:'Greyhound（灵缇犬） -蜡烛',count:2}]};
 const request=folderDeletionRequest(b,'name:Greyhound（灵缇犬） -蜡烛','owner'),next=finishFolderDeletion(b.sourceSummary,request,result(request));
 assert.deepEqual(next.analysis.folders,[]);assert.deepEqual(next.analysis.groups,[]);assert.deepEqual(next.analysis.originalRequirements,[]);assert.equal(next.analysis.existingTotal,0);assert.equal(next.analysis.folderCount,0);assert.equal(planTotal(next),0);
 assert.deepEqual(applyFolderDeletions(b.sourceSummary.analysis,next).groups,[]);
});

test('matched inventory aliases are removed without subtracting unrelated categories',()=>{
 const b=batch();delete b.sourceSummary.folderNameOverrides;
 b.sourceSummary.analysis={mode:'separated-demands',imageBasis:'folder-count',folderCount:2,folders:[{name:'Cat'},{name:'Dog'}],groups:[{name:'Cat (1)',types:{原图:{existing:16}},otherImageCount:2},{name:'Dog (1)',types:{原图:{existing:3},场景图:{existing:2}},otherImageCount:1}],existingTotal:24};
 const request=folderDeletionRequest(b,'name:Cat','owner'),next=finishFolderDeletion(b.sourceSummary,request,result(request));
 assert.deepEqual(next.analysis.folders.map(item=>item.name),['Dog']);assert.deepEqual(next.analysis.groups.map(item=>item.name),['Dog (1)']);assert.equal(next.analysis.existingTotal,6);assert.equal(next.analysis.types.原图.existing,3);assert.equal(next.analysis.otherImageCount,1);
});

test('a renamed display alias never deletes another category with that original name or its quantities',()=>{
 const b=batch();b.sourceSummary.folderNameOverrides={'name:Cat':'Dog','name:Dog':'Other dog'};
 const request=folderDeletionRequest(b,'name:Cat','owner'),next=finishFolderDeletion(b.sourceSummary,request,result(request));
 assert.deepEqual(next.analysis.folders.map(item=>item.name),['Dog']);assert.ok(next.folderCreations['name:Dog']);assert.equal(next.folderNameOverrides['name:Dog'],'Other dog');assert.deepEqual(next.folderPlanOverrides['name:Dog'],{原图:5});
 assert.deepEqual(applyFolderDeletions(b.sourceSummary.analysis,next).folders.map(item=>item.name),['Dog']);
 const sameId={...b.sourceSummary.analysis,folders:[{name:'Changed source title',url:'https://drive.google.com/drive/folders/child-0'},{name:'Dog'}]};assert.deepEqual(applyFolderDeletions(sameId,next).folders.map(item=>item.name),['Dog']);
});

test('confirmed absent unregistered folder can be removed, but wrong or uncertain Drive results cannot',()=>{
 const b=batch();delete b.sourceSummary.folderCreations['name:Cat'];const request=folderDeletionRequest(b,'name:Cat','owner');assert.equal(request.folderId,undefined);
 const missing={missing:true,name:request.driveName,parentId:'output'};const next=finishFolderDeletion(b.sourceSummary,request,missing);assert.equal(next.folderDeletions['name:Cat'].state,'missing');
 for(const bad of [{id:'child',name:request.driveName,parentId:'wrong',trashed:true},{id:'child',name:'wrong',parentId:'output',trashed:true},{id:'child',name:request.driveName,parentId:'output',trashed:false},{id:'template',name:request.driveName,parentId:'output',trashed:true}])assert.throws(()=>finishFolderDeletion(b.sourceSummary,request,bad),/不一致/);
 const known=batch(),knownRequest=folderDeletionRequest(known,'name:Cat','owner');assert.throws(()=>finishFolderDeletion(known.sourceSummary,knownRequest,{missing:true,name:'Cat',parentId:'output'}),/不一致/);
});
