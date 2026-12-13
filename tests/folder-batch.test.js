import test from 'node:test';
import assert from 'node:assert/strict';
import {folderBatchRequest,assertFolderBatchRequest} from '../src/folder-batch.js';

const destination='https://drive.google.com/drive/folders/output-parent';
const batch=()=>({id:'batch',saveAddress:destination,sourceSummary:{analysis:{mode:'separated-demands',folderCount:2,folders:[{name:'British Shorthair（英国短毛猫） -蜡烛'},{name:'Greyhound（灵缇犬） -蜡烛'}],groups:[{name:'Greyhound (1)',types:{原图:{existing:16}}}]}}});
const names=request=>request.requests.map(folder=>folder.name);

test('a batch snapshots the entire canonical naming list and confirmed overrides before any writes',()=>{
 const b=batch();b.sourceSummary.folderNameOverrides={'name:British Shorthair（英国短毛猫） -蜡烛':'确认后的名字'};
 const request=folderBatchRequest(b,'owner');
 assert.equal(request.kind,'batch');assert.equal(request.batchId,b.id);assert.equal(request.owner,'owner');
 assert.equal(request.address,destination);assert.equal(request.destination.parentId,'output-parent');
 assert.deepEqual(names(request),['确认后的名字','Greyhound（灵缇犬） -蜡烛']);
 assert.ok(request.requests.every(folder=>folder.at===request.at&&folder.owner==='owner'));
 assert.deepEqual(names(assertFolderBatchRequest(request,b,'owner')),names(request));
});

test('groups-only legacy data uses canonical naming folders and deduplicates repeated identities',()=>{
 const b=batch(),folder=b.sourceSummary.analysis.folders[0];
 b.sourceSummary.analysis={mode:'document-plan',groups:[{name:'source alias',namingFolder:folder},folder,{name:'Second'}]};
 assert.deepEqual(names(folderBatchRequest(b,'owner')),[folder.name,'Second']);
});

test('all names and the destination are validated before a batch can be returned',()=>{
 const b=batch();b.sourceSummary.folderNameOverrides={'name:Greyhound（灵缇犬） -蜡烛':b.sourceSummary.analysis.folders[0].name};
 assert.throws(()=>folderBatchRequest(b,'owner'),/同名/);
 b.sourceSummary.folderNameOverrides={'name:Greyhound（灵缇犬） -蜡烛':'invalid\nname'};
 assert.throws(()=>folderBatchRequest(b,'owner'),/不能换行/);
 for(const separator of ['\u2028','\u2029']){
  b.sourceSummary.folderNameOverrides={'name:Greyhound（灵缇犬） -蜡烛':'invalid'+separator+'name'};
  assert.throws(()=>folderBatchRequest(b,'owner'),/不能换行/);
 }
 delete b.sourceSummary.folderNameOverrides;b.saveAddress='/Users/example/Output';
 b.sourceSummary.folderNameOverrides={'name:Greyhound（灵缇犬） -蜡烛':'nested/name'};
 assert.throws(()=>folderBatchRequest(b,'owner'),/路径分隔符/);
 delete b.sourceSummary.folderNameOverrides;b.saveAddress='';
 assert.throws(()=>folderBatchRequest(b,'owner'),/保存地址/);
 assert.throws(()=>folderBatchRequest(batch(),''),/登录/);
 assert.throws(()=>folderBatchRequest({id:'b',sourceSummary:{analysis:{folders:[],groups:[]}}},'owner'),/尚无/);
});

test('a pending batch rejects changed owners, batch identity, destination and expired or future requests',()=>{
 const b=batch(),request=folderBatchRequest(b,'owner');
 assert.throws(()=>assertFolderBatchRequest(request,b,'another'),/失效/);
 assert.throws(()=>assertFolderBatchRequest({...request,at:Date.now()-3600001},b,'owner'),/失效/);
 assert.throws(()=>assertFolderBatchRequest({...request,at:Date.now()+60000},b,'owner'),/失效/);
 assert.throws(()=>assertFolderBatchRequest(request,{...b,id:'another-batch'},'owner'),/已变化/);
 assert.throws(()=>assertFolderBatchRequest(request,{...b,saveAddress:destination+'-another'},'owner'),/已变化/);
 assert.throws(()=>assertFolderBatchRequest({...request,destination:{...request.destination,url:'https://drive.google.com/drive/folders/other'}},b,'owner'),/已变化/);
});

test('pending batches reject additions, removals, renames and order changes to the complete naming list',()=>{
 const b=batch(),request=folderBatchRequest(b,'owner');
 for(const update of [
  current=>current.sourceSummary.analysis.folders.push({name:'New'}),
  current=>current.sourceSummary.analysis.folders.pop(),
  current=>current.sourceSummary.analysis.folders.reverse(),
  current=>current.sourceSummary.analysis.folders[1].name='Renamed',
  current=>current.sourceSummary.folderNameOverrides={'name:Greyhound（灵缇犬） -蜡烛':'Confirmed rename'}
 ]){
  const changed=structuredClone(b);update(changed);
  assert.throws(()=>assertFolderBatchRequest(request,changed,'owner'),/已变化/);
 }
});

test('the validated batch cannot smuggle an altered child owner, destination, name or timestamp',()=>{
 const b=batch(),request=folderBatchRequest(b,'owner');
 for(const update of [
  folder=>folder.owner='another',folder=>folder.name='Other',folder=>folder.key='name:Other',
  folder=>folder.at++,folder=>folder.destination={...folder.destination,parentId:'other'}
 ]){
  const changed=structuredClone(request);update(changed.requests[1]);
  assert.throws(()=>assertFolderBatchRequest(changed,b,'owner'),/已变化/);
 }
});
