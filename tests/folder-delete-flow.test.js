import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {folderDeletionRequest,assertFolderDeletionRequest,finishFolderDeletion} from '../src/folder-delete.js';

const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
function between(start,end){
 const first=source.indexOf(start),last=source.indexOf(end,first+start.length);
 assert.ok(first>=0&&last>first,'application function boundaries must exist');
 return source.slice(first,last);
}
const checks=between('function currentDeletion(request){','async function prepareFolderDeletion(');
const prepare=between('async function prepareFolderDeletion(','function showFolderDeleteDialog(');
const perform=between('async function performFolderDeletion(','async function authorizeCompletionScan(');

function harness({authorized=true,registered=true,resolve}={}){
 const batch={id:'batch',saveAddress:'https://drive.google.com/drive/folders/output',sourceSummary:{
  analysis:{mode:'document-plan',folderCount:1,folders:[{name:'Cat'}],groups:[{name:'Cat',types:{原图:{planned:1}}}]},
  originalGenerationJobs:[{id:'sent-job',names:['Cat'],state:'sent'}],
  folderCreations:registered?{'name:Cat':{id:'child',name:'Cat',state:'created',provider:'drive',parentId:'output',destinationKey:'drive:output',url:'https://drive.google.com/drive/folders/child'}}:{}
 }};
 const resolved={id:'child',name:'Cat',parentId:'output',canTrash:true,missing:false,trashed:false};
 const calls={loads:0,resolves:[],trashes:[],writes:[],dialogs:[],messages:[],removed:[]},recovery=new Map();
 const context=vm.createContext({
  mode:'cloud',session:{user:{id:'owner'}},db:{batches:[batch]},driveAccess:authorized?{owner:'owner',token:'memory-test-token'}:null,
  folderCreating:false,folderDeleting:false,syncingAnalysis:false,completionStates:{},originalGenerationStates:{},folderDeletionStates:{},analysisSyncStates:{},edit:null,
  folderDeletionRequest,assertFolderDeletionRequest,finishFolderDeletion,
  hasPlanEdits:()=>false,hasFolderNameEdit:()=>false,draw:()=>{},$:()=>null,document:{querySelectorAll:()=>[]},
  FOLDER_DELETE_DRAFT:'pending-delete',sessionStorage:{removeItem:key=>calls.removed.push(key)},msg:message=>calls.messages.push(message),
  loadCloud:async()=>{calls.loads++},
  deletionRecovery(request,value){if(value===null)recovery.delete(request.key);else if(value!==undefined)recovery.set(request.key,value);return recovery.get(request.key)},
  showFolderDeleteDialog:(request,target,options)=>calls.dialogs.push({request,target,options}),
  clearDriveAccess:()=>{context.driveAccess=null},refreshDriveAccess:()=>context.driveAccess,
  resolveDriveFolderDeletion:async options=>{calls.resolves.push(options);return resolve?resolve(calls.resolves.length):{...resolved}},
  trashDriveFolder:async options=>{calls.trashes.push(options);return {...resolved,id:options.folderId,trashed:true}},
  apply:async operations=>{calls.writes.push(operations);for(const operation of operations)batch.sourceSummary=operation.row.source_summary}
 });
 vm.runInContext(checks+'\n'+prepare+'\n'+perform+'\nthis.prepare=prepareFolderDeletion;',context);
 return {context,batch,calls,recovery,resolved};
}

test('an authorized delete click verifies and trashes once without a second confirmation',async()=>{
 const {context,batch,calls,recovery}=harness();
 await context.prepare('batch','name:Cat');
 assert.equal(calls.dialogs.length,0);assert.equal(calls.resolves.length,1);assert.equal(calls.trashes.length,1);
 assert.equal(calls.trashes[0].folderId,'child');assert.equal(calls.trashes[0].expectedName,'Cat');
 assert.equal(calls.writes.length,2);assert.equal(batch.sourceSummary.folderDeletions['name:Cat'].state,'trashed');
 assert.equal(batch.sourceSummary.analysis.folders.length,0);assert.equal(context.folderDeletionStates.batch.running,false);assert.equal(recovery.size,0);
 assert.match(calls.messages.at(-1),/已同步删除/);
});

test('a click without a Drive token only opens authorization and performs no reads or writes',async()=>{
 const {context,batch,calls}=harness({authorized:false});
 await context.prepare('batch','name:Cat');
 assert.equal(calls.dialogs.length,1);assert.equal(calls.dialogs[0].options.auth,'file');assert.equal(calls.dialogs[0].request.name,'Cat');
 assert.equal(calls.resolves.length,0);assert.equal(calls.trashes.length,0);assert.equal(calls.writes.length,0);
 assert.equal(batch.sourceSummary.analysis.folders.length,1);assert.equal(batch.sourceSummary.folderDeletions,undefined);
});

test('a new same-named folder appearing after an absent result stops deletion before any write',async()=>{
 const missing={id:'',name:'Cat',parentId:'output',canTrash:false,missing:true,trashed:false};
 const appeared={id:'new-child',name:'Cat',parentId:'output',canTrash:true,missing:false,trashed:false};
 const {context,batch,calls,recovery}=harness({registered:false,resolve:count=>count===1?missing:appeared});
 await assert.rejects(context.prepare('batch','name:Cat'),/新的同名文件夹/);
 assert.equal(calls.resolves.length,2);assert.equal(calls.trashes.length,0);assert.equal(calls.writes.length,0);assert.equal(calls.dialogs.length,0);
 assert.equal(batch.sourceSummary.analysis.folders.length,1);assert.equal(batch.sourceSummary.folderDeletions,undefined);assert.equal(recovery.size,0);
 assert.equal(context.folderDeletionStates.batch.running,false);assert.match(context.folderDeletionStates.batch.message,/删除已停止/);
});
