import test from 'node:test';
import assert from 'node:assert/strict';
import {completionRequest,assertCompletionRequest,scanDriveCompletion,scanLocalCompletion,completionProgress} from '../src/completion-progress.js';

const folderMime='application/vnd.google-apps.folder';
const batch=(names=['Cat','Dog'])=>({id:'batch',saveAddress:'https://drive.google.com/drive/folders/output',sourceSummary:{analysis:{mode:'separated-demands',imageBasis:'shared-template',folders:names.map(name=>({name})),imageTemplate:{types:{原图:{planned:16}},plannedTotal:37}}}});
const folder=(id,name,parent)=>({id,name,parents:[parent],mimeType:folderMime});
const image=(id,name,parent,mimeType='image/png')=>({id,name,parents:[parent],mimeType});
function driveMock(graph,override=()=>null){
 const calls=[];
 const fetchImpl=async(url,options)=>{
  const u=new URL(url);calls.push({url:u,options});const custom=override(u,calls.length);if(custom)return custom;
  const id=u.pathname.split('/').at(-1);let value;
  if(id==='files'){
   const parent=u.searchParams.get('q')?.match(/^'([^']+)'/)?.[1];value={files:graph[parent]||[]};
  }else value={id,name:'output',mimeType:folderMime};
  return {ok:true,status:200,json:async()=>value};
 };
 return {fetchImpl,calls};
}

test('completion reads destination exact child names independently, not shared template quantities',async()=>{
 const b=batch(['Cat','Dog','Missing']),request=completionRequest(b),progress=[];
 const {fetchImpl,calls}=driveMock({output:[folder('cat','Cat','output'),folder('dog','Dog','output'),folder('else','Other','output')],cat:[image('a','原图_01.png','cat'),folder('nested','nested','cat'),image('pdf','原图说明.pdf','cat','application/pdf')],nested:[image('b','场景图01.jpg','nested','image/jpeg'),image('u','unknown.png','nested'),image('shortcut','shortcut','nested','application/vnd.google-apps.shortcut')],dog:[image('c','字体选择.webp','dog','image/webp')],else:[image('untouched','原图.png','else')]});
 const scan=await scanDriveCompletion(request,'token',{fetchImpl,onProgress:value=>progress.push(value)});
 assert.equal(scan.folders['name:Cat'].counts.原图,1);assert.equal(scan.folders['name:Cat'].counts.场景图,1);assert.equal(scan.folders['name:Cat'].total,2);assert.equal(scan.folders['name:Cat'].otherImageCount,1);assert.equal(scan.folders['name:Cat'].ignoredShortcuts,1);assert.equal(scan.folders['name:Cat'].ignoredNonImages,1);
 assert.equal(scan.folders['name:Dog'].counts.字体选择图,1);assert.equal(scan.folders['name:Missing'].missing,true);assert.equal(scan.folders['name:Missing'].total,0);
 assert.equal(progress.at(-1).folders,3);assert.equal(calls.some(call=>call.url.searchParams.get('q')?.includes("'else'")),false);assert.equal(calls.every(call=>!call.options.method||call.options.method==='GET'),true);
 b.sourceSummary.completionScan=scan;const all=completionProgress(b);assert.equal(all.total,3);assert.equal(all.otherImageCount,1);assert.equal(all.rawTotal,4);assert.equal(all.missingFolders,1);assert.equal(completionProgress(b,{name:'Cat'}).total,2);
 assert.equal(b.sourceSummary.analysis.imageTemplate.plannedTotal,37);
});

test('never scanned differs from verified empty folder, and changed destination/name invalidates snapshot',async()=>{
 const b=batch(['Cat']);assert.equal(completionProgress(b),null);const request=completionRequest(b),{fetchImpl}=driveMock({output:[folder('cat','Cat','output')],cat:[]});
 b.sourceSummary.completionScan=await scanDriveCompletion(request,'t',{fetchImpl});assert.equal(completionProgress(b).total,0);
 b.sourceSummary.folderPlanOverrides={'name:Cat':{原图:99}};assert.equal(completionProgress(b).total,0);
 b.sourceSummary.folderNameOverrides={'name:Cat':'NewCat'};assert.equal(completionProgress(b),null);assert.throws(()=>assertCompletionRequest(request,b),/变化/);
 delete b.sourceSummary.folderNameOverrides;b.saveAddress='https://drive.google.com/drive/folders/different';assert.equal(completionProgress(b),null);
});

test('complete pagination is counted, while incomplete or cycling pages never return success',async()=>{
 const request=completionRequest(batch(['Cat']));
 const {fetchImpl}=driveMock({cat:[image('a','原图1.png','cat')]},u=>{
  if(u.pathname.endsWith('/files')&&u.searchParams.get('q')?.includes("'output'"))return {ok:true,status:200,json:async()=>u.searchParams.get('pageToken')?{files:[folder('cat','Cat','output')]}:{files:[folder('other','Other','output')],nextPageToken:'next'}};
 });
 assert.equal((await scanDriveCompletion(request,'t',{fetchImpl})).folders['name:Cat'].total,1);
 const incomplete=driveMock({},u=>u.pathname.endsWith('/files')?{ok:true,status:200,json:async()=>({files:[],incompleteSearch:true})}:null);
 await assert.rejects(scanDriveCompletion(request,'t',incomplete),/不完整/);
 const cyclic=driveMock({},u=>u.pathname.endsWith('/files')?{ok:true,status:200,json:async()=>({files:[],nextPageToken:'same'})}:null);
 await assert.rejects(scanDriveCompletion(request,'t',cyclic),/分页异常/);
});

test('ambiguous direct child names and cross-group duplicate images are rejected',async()=>{
 const one=completionRequest(batch(['Cat'])),ambiguous=driveMock({output:[folder('cat1','Cat','output'),folder('cat2','Cat','output')]});
 await assert.rejects(scanDriveCompletion(one,'t',ambiguous),/多个同名/);
 const two=completionRequest(batch()),duplicate=driveMock({output:[folder('cat','Cat','output'),folder('dog','Dog','output')],cat:[image('same','原图1.png','cat')],dog:[image('same','原图1.png','dog')]});
 await assert.rejects(scanDriveCompletion(two,'t',duplicate),/多个需求分组/);
});

test('unreadable children, expired auth, malformed response and read limits cannot become zeros',async()=>{
 const request=completionRequest(batch(['Cat']));
 const unauthorized=driveMock({},()=>({ok:false,status:401,json:async()=>({error:{message:'expired'}})}));
 await assert.rejects(scanDriveCompletion(request,'expired',unauthorized),error=>error.code==='AUTH_REQUIRED');
 await assert.rejects(scanDriveCompletion(request,''),error=>error.code==='AUTH_REQUIRED');
 const failure=driveMock({output:[folder('cat','Cat','output')]},u=>u.searchParams.get('q')?.includes("'cat'")?{ok:false,status:403,json:async()=>({error:{message:'forbidden'}})}:null);
 await assert.rejects(scanDriveCompletion(request,'t',failure),error=>error.code==='TARGET_ACCESS_REQUIRED');
 const malformed=driveMock({},u=>u.pathname.endsWith('/files')?{ok:true,status:200,json:async()=>({})}:null);
 await assert.rejects(scanDriveCompletion(request,'t',malformed),/不完整/);
 const limit=driveMock({output:[folder('cat','Cat','output')],cat:[image('a','原图1.png','cat')]});await assert.rejects(scanDriveCompletion(request,'t',{...limit,maxFiles:0}),/统计上限/);
});

test('Drive target access errors request another account, while API configuration and rate limits do not',async()=>{
 const request=completionRequest(batch(['Cat']));
 for(const [status,reason,expected] of [[403,'forbidden','TARGET_ACCESS_REQUIRED'],[404,'notFound','TARGET_ACCESS_REQUIRED'],[403,'accessNotConfigured','API_DISABLED'],[403,'SERVICE_DISABLED','API_DISABLED'],[403,'rateLimitExceeded','READ_FAILED'],[403,'userRateLimitExceeded','READ_FAILED'],[403,'dailyLimitExceeded','READ_FAILED'],[429,'rateLimitExceeded','READ_FAILED']]){
  const response=driveMock({},()=>({ok:false,status,json:async()=>({error:{errors:[{reason}]}})}));
  await assert.rejects(scanDriveCompletion(request,'t',response),error=>error.code===expected);
 }
});

test('request rejects duplicate names and changing snapshot payload fails validation',()=>{
 assert.throws(()=>completionRequest(batch(['Cat','Cat'])),/重复/);
 const b=batch(),request=completionRequest(b);request.folders[0].name='Changed';assert.throws(()=>assertCompletionRequest(request,b),/变化/);
});

const localFile=(name,type='')=>({kind:'file',name,getFile:async()=>({name,type})});
function localDirectory(name,children=[]){return {kind:'directory',name,async getDirectoryHandle(childName,options){assert.equal(options.create,false);const child=children.find(child=>child.name===childName&&child.kind==='directory');if(child)return child;const error=Error('missing');error.name='NotFoundError';throw error},async *values(){yield*children}}}

test('local completion uses selected directory read-only, includes descendants and excludes nonimages',async()=>{
 const b=batch(['Cat','Missing']);b.saveAddress='/Users/example/output';
 const parent=localDirectory('output',[localDirectory('Cat',[localFile('原图01.png'),localFile('readme.txt','text/plain'),localDirectory('nested',[localFile('尺寸图.png','image/png'),localFile('unknown.jpeg')])])]);
 const scan=await scanLocalCompletion(completionRequest(b),parent);b.sourceSummary.completionScan=scan;
 assert.equal(completionProgress(b,'name:Cat').counts.原图,1);assert.equal(completionProgress(b,'name:Cat').counts.尺寸图,1);assert.equal(completionProgress(b,'name:Cat').otherImageCount,1);assert.equal(completionProgress(b,'name:Missing').missing,true);
 await assert.rejects(scanLocalCompletion(completionRequest(b),localDirectory('wrong')),/名称一致/);
 const unreadable=localDirectory('output',[localDirectory('Cat',[{kind:'file',name:'原图.png',getFile:async()=>{throw Error('unreadable')}}])]);await assert.rejects(scanLocalCompletion(completionRequest(b),unreadable),/unreadable/);
});

test('stored corrupt or partial statistics stay unavailable',async()=>{
 const b=batch(['Cat']),{fetchImpl}=driveMock({output:[folder('cat','Cat','output')],cat:[image('a','原图1.png','cat')]});
 b.sourceSummary.completionScan=await scanDriveCompletion(completionRequest(b),'t',{fetchImpl});b.sourceSummary.completionScan.folders['name:Cat'].counts.原图=2;assert.equal(completionProgress(b),null);
});
