import test from 'node:test';
import assert from 'node:assert/strict';
import {createDriveReadAccess,DRIVE_READ_SCOPE} from '../src/drive-read-access.js';
import {completionRequest,scanDriveCompletion,completionProgress} from '../src/completion-progress.js';
import {overviewPanel,originalProductionPanel} from '../src/dashboard.js';

const folderMime='application/vnd.google-apps.folder';
const breed='British Shorthair（英国短毛猫）-蜡烛';
const batch=()=>({id:'batch-read',name:'12.14.26',date:'2026-12-14',saveAddress:'https://drive.google.com/drive/folders/batch-output',sourceSummary:{analysis:{mode:'separated-demands',imageBasis:'shared-template',folderCount:1,folders:[{name:breed}],imageTemplate:{types:{原图:{planned:2}},plannedTotal:2,sourceUrl:'https://drive.google.com/drive/folders/reference-images'}}}});
const sdkReady=async()=>{await Promise.resolve();await Promise.resolve();await Promise.resolve();await Promise.resolve()};

function authorization(workspace){
 const prompts=[];
 const access=createDriveReadAccess({clientId:'read-only.apps.googleusercontent.com',getOwner:()=>workspace.session?.user.id,now:()=>1000,loadIdentity:async()=>({initTokenClient(options){prompts.push(options);return {requestAccessToken(){}}}})});
 return {access,prompts,grant:async()=>{const waiting=access.authorize();await sdkReady();prompts.at(-1).callback({access_token:'drive-jeffrey-metadata-token',expires_in:3600,scope:DRIVE_READ_SCOPE});return waiting}};
}

function imageDrive(){
 const calls=[];
 const graph={
  'batch-output':[{id:'breed-output',name:breed,mimeType:folderMime,parents:['batch-output']},{id:'other-breed',name:'Other breed',mimeType:folderMime,parents:['batch-output']}],
  'breed-output':[{id:'original-one',name:'原图1.png',mimeType:'image/png',parents:['breed-output']},{id:'original-two',name:'原图2.png',mimeType:'image/png',parents:['breed-output']},{id:'note',name:'原图要求.txt',mimeType:'text/plain',parents:['breed-output']}]
 };
 const fetchImpl=async(url,options)=>{
  assert.equal(options.headers.Authorization,'Bearer drive-jeffrey-metadata-token');
  assert.equal(options.method,undefined);
  const parsed=new URL(url);calls.push(parsed);
  const parent=parsed.searchParams.get('q')?.match(/^'([^']+)'/)?.[1];
  const body=parsed.pathname.endsWith('/files')?{files:graph[parent]||[]}:{id:'batch-output',name:'Batch files',mimeType:folderMime};
  return {ok:true,status:200,json:async()=>body};
 };
 return {fetchImpl,calls};
}

test('a separately chosen Drive account counts two actual originals and renders 2 / 2 without changing the workbench account',async()=>{
 const workspace={session:{user:{id:'workbench-chiara',email:'chiara@example.test'},access_token:'supabase-workbench-token'},mode:'cloud'},before=structuredClone(workspace);
 const b=batch(),{access,grant}=authorization(workspace),{fetchImpl,calls}=imageDrive();
 assert.equal(completionProgress(b),null);
 const credential=await grant();assert.equal(credential.owner,'workbench-chiara');assert.deepEqual(workspace,before);
 b.sourceSummary.completionScan=await scanDriveCompletion(completionRequest(b),access.getAccess(workspace.session.user.id).token,{fetchImpl});
 const progress=completionProgress(b,{name:breed});
 assert.equal(progress.counts.原图,2);assert.equal(progress.total,2);assert.equal(progress.ignoredNonImages,1);assert.equal(progress.missing,false);
 assert.equal(calls.length,3);assert.equal(calls.some(url=>url.searchParams.get('q')?.includes("'other-breed'")),false);
 const db={batches:[b],products:[],tasks:[]},overview=overviewPanel(db),production=originalProductionPanel(b,'name:'+breed);
 assert.match(overview,/data-completion-count="原图">2 \/ 2<\/span>/);
 assert.match(overview,/已完成 2\/2/);
 assert.match(production,/data-original-progress><span data-completion-count="原图">2 \/ 2<\/span>/);
 assert.deepEqual(workspace,before);assert.equal(JSON.stringify(b).includes('drive-jeffrey-metadata-token'),false);
});

test('a workbench owner change cannot reuse the prior Drive grant or start a scanner with that credential',async()=>{
 const workspace={session:{user:{id:'workbench-chiara',email:'chiara@example.test'}}},{access,grant}=authorization(workspace);
 await grant();workspace.session={user:{id:'workbench-jeffrey',email:'jeffrey@example.test'}};
 assert.equal(access.getAccess('workbench-chiara'),null);assert.equal(access.getAccess('workbench-jeffrey'),null);
 let calls=0;const b=batch();
 await assert.rejects(scanDriveCompletion(completionRequest(b),access.getAccess(workspace.session.user.id)?.token,{fetchImpl:async()=>{calls++;throw Error('must not fetch')}}),error=>error.code==='AUTH_REQUIRED');
 assert.equal(calls,0);assert.equal(completionProgress(b),null);assert.equal(workspace.session.user.id,'workbench-jeffrey');
 const next=access.authorize();await sdkReady();access.clear();await assert.rejects(next,error=>error.code==='AUTH_STALE');
});
