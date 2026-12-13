import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveDriveFolderDeletion,trashDriveFolder} from '../src/folder-delete-drive.js';
import {APP_VERSION} from '../src/release.js';

const mime='application/vnd.google-apps.folder';
const response=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>data});
const parent=id=>({id,name:'Save location',mimeType:mime,trashed:false});
const folder=(id,name,parentId,trashed=false)=>({id,name,mimeType:mime,parents:[parentId],trashed,capabilities:{canTrash:true}});
const input=(fetchImpl,extra={})=>({parentUrl:'https://drive.google.com/drive/folders/save-root',folderId:'selected',expectedName:'British Shorthair（英国短毛猫） -蜡烛',token:'private-test-token',fetchImpl,...extra});

test('browser fetch is not called with the request context as its Window receiver',async()=>{
 let trashed=false,writes=0;
 async function browserFetch(raw,init){
  // Native browser Web APIs reject an arbitrary object as their receiver.
  if(this!==undefined&&this!==globalThis)throw new TypeError('Illegal invocation');
  if(new URL(raw).pathname.endsWith('/save-root'))return response(parent('save-root'));
  if(init.method==='PATCH'){writes++;trashed=true}
  return response(folder('selected','British Shorthair（英国短毛猫） -蜡烛','save-root',trashed));
 }
 const resolved=await resolveDriveFolderDeletion(input(browserFetch));assert.equal(resolved.id,'selected');assert.equal(writes,0);
 const result=await trashDriveFolder(input(browserFetch));assert.equal(result.trashed,true);assert.equal(writes,1);
});

test('transport failures identify their safe category and release without leaking credentials',async()=>{
 for(const [error,reason] of [[new TypeError('Illegal invocation'),'BROWSER_CALL'],[Object.assign(new Error('timeout'),{name:'TimeoutError'}),'TIMEOUT'],[Object.assign(new Error('cancelled'),{name:'AbortError'}),'ABORTED'],[new TypeError('Failed to fetch'),'NETWORK']])await assert.rejects(resolveDriveFolderDeletion(input(async()=>{throw error})),failure=>failure.code==='READ_FAILED'&&failure.reason===reason&&failure.message.includes('工作台 v'+APP_VERSION)&&!failure.message.includes('private-test-token'));
});

test('only the verified selected child is trashed with PATCH and its state is read back',async()=>{
 const calls=[];let trashed=false;
 const result=await trashDriveFolder(input(async(raw,init)=>{
  const url=new URL(raw);calls.push({url,init});
  if(url.pathname.endsWith('/save-root'))return response(parent('save-root'));
  assert.equal(url.pathname,'/drive/v3/files/selected');
  if(init.method==='PATCH'){assert.deepEqual(JSON.parse(init.body),{trashed:true});trashed=true}
  return response(folder('selected','British Shorthair（英国短毛猫） -蜡烛','save-root',trashed));
 },{parentUrl:'https://drive.google.com/drive/folders/save-root?resourcekey=shared-key'}));
 assert.equal(result.id,'selected');assert.equal(result.trashed,true);assert.equal(result.parentId,'save-root');assert.equal(result.alreadyTrashed,false);
 assert.equal(calls.filter(call=>call.init.method==='PATCH').length,1);assert.equal(calls.filter(call=>call.url.pathname.endsWith('/selected')&&call.init.method==='GET').length,2);
 assert.ok(calls.every(call=>call.init.method!=='DELETE'));assert.ok(calls.every(call=>call.init.headers['X-Goog-Drive-Resource-Keys']==='save-root/shared-key'));
 assert.equal(calls.find(call=>call.init.method==='PATCH').url.searchParams.get('supportsAllDrives'),'true');
});

test('wrong name, parent, MIME, ID or a protected root cannot cause a write',async()=>{
 for(const changed of [{name:'Other'},{parents:['another-root']},{mimeType:'image/png'},{id:'other-id'}]){
  let writes=0;await assert.rejects(trashDriveFolder(input(async(raw,init)=>{if(init.method!=='GET')writes++;return response(new URL(raw).pathname.endsWith('/save-root')?parent('save-root'):{...folder('selected','British Shorthair（英国短毛猫） -蜡烛','save-root'),...changed})})),error=>error.code==='MISMATCH');assert.equal(writes,0);
 }
 let reads=0;await assert.rejects(trashDriveFolder(input(async()=>{reads++;throw Error('not reached')},{folderId:'save-root'})),error=>error.code==='MISMATCH');assert.equal(reads,0);
 await assert.rejects(trashDriveFolder(input(async()=>{throw Error('not reached')},{parentUrl:'https://user:pass@drive.google.com/drive/folders/save-root'})),error=>error.code==='MISMATCH');
});

test('a paginated exact-name lookup resolves one target and rechecks its metadata',async()=>{
 const name="A 'quoted' \\ literal",calls=[];
 const result=await resolveDriveFolderDeletion(input(async(raw,init)=>{
  const url=new URL(raw);calls.push({url,init});assert.equal(init.method,'GET');
  if(url.pathname.endsWith('/save-root'))return response(parent('save-root'));
  if(url.pathname.endsWith('/exact'))return response(folder('exact',name,'save-root'));
  assert.ok(url.searchParams.get('q').includes("name = 'A \\'quoted\\' \\\\ literal'"));
  return response(url.searchParams.get('pageToken')?{files:[folder('exact',name,'save-root')]}:{files:[],nextPageToken:'next'});
 },{folderId:undefined,expectedName:name}));
 assert.equal(result.id,'exact');assert.equal(result.missing,false);assert.equal(calls.filter(call=>call.url.pathname.endsWith('/files')).length,2);
});

test('ambiguous, incomplete and cycling listings do not become verified missing folders',async()=>{
 for(const scenario of ['ambiguous','incomplete','cycling']){
  await assert.rejects(resolveDriveFolderDeletion(input(async(raw,init)=>{
   assert.equal(init.method,'GET');if(new URL(raw).pathname.endsWith('/save-root'))return response(parent('save-root'));
   const name='British Shorthair（英国短毛猫） -蜡烛';return response(scenario==='ambiguous'?{files:[folder('one',name,'save-root'),folder('two',name,'save-root')]}:scenario==='incomplete'?{files:[],incompleteSearch:true}:{files:[],nextPageToken:'same'});
  },{folderId:undefined})),error=>error.code===(scenario==='ambiguous'?'AMBIGUOUS':'READ_FAILED'));
 }
});

test('an absent unknown folder is verified missing, but an unreadable known ID is never missing',async()=>{
 let lists=0;const fetchImpl=async(raw,init)=>{assert.equal(init.method,'GET');const url=new URL(raw);if(url.pathname.endsWith('/save-root'))return response(parent('save-root'));if(url.pathname.endsWith('/files')){lists++;return response({files:[]})}return response({},404)};
 const result=await resolveDriveFolderDeletion(input(fetchImpl,{folderId:undefined}));assert.equal(result.missing,true);assert.equal(result.name,'British Shorthair（英国短毛猫） -蜡烛');assert.equal(result.parentId,'save-root');
 await assert.rejects(resolveDriveFolderDeletion(input(fetchImpl)),error=>error.code==='NOT_FOUND');assert.equal(lists,1);
});

test('already trashed is a verified idempotent success without another write',async()=>{
 let writes=0;const result=await trashDriveFolder(input(async(raw,init)=>{if(init.method!=='GET')writes++;return response(new URL(raw).pathname.endsWith('/save-root')?parent('save-root'):folder('selected','British Shorthair（英国短毛猫） -蜡烛','save-root',true))}));
 assert.equal(result.alreadyTrashed,true);assert.equal(result.trashed,true);assert.equal(writes,0);
});

test('a lost PATCH response or server failure recovers only by reading the same trashed ID',async()=>{
 for(const scenario of ['timeout','server']){
  let trashed=false,writes=0;const result=await trashDriveFolder(input(async(raw,init)=>{
   if(new URL(raw).pathname.endsWith('/save-root'))return response(parent('save-root'));
   assert.ok(new URL(raw).pathname.endsWith('/selected'));
   if(init.method==='PATCH'){writes++;trashed=true;if(scenario==='timeout')throw Error('network timeout');return response({},503)}
   return response(folder('selected','British Shorthair（英国短毛猫） -蜡烛','save-root',trashed));
  }));assert.equal(result.recovered,true);assert.equal(result.trashed,true);assert.equal(writes,1);
 }
});

test('an unconfirmed mutation reports its ID without retrying the write',async()=>{
 let writes=0;await assert.rejects(trashDriveFolder(input(async(raw,init)=>{if(new URL(raw).pathname.endsWith('/save-root'))return response(parent('save-root'));if(init.method==='PATCH'){writes++;throw Error('timeout')}return response(folder('selected','British Shorthair（英国短毛猫） -蜡烛','save-root'))})),error=>error.code==='UNCERTAIN'&&error.folderId==='selected'&&!error.message.includes('private-test-token'));assert.equal(writes,1);
});

test('auth, application access and user capability failures stay distinct without DELETE calls',async()=>{
 for(const [status,reason,code]of [[401,'','AUTH_EXPIRED'],[403,'insufficientPermissions','AUTH_REQUIRED'],[403,'appNotAuthorizedToFile','TARGET_ACCESS_REQUIRED'],[403,'insufficientFilePermissions','FORBIDDEN']]){
  let writes=0;await assert.rejects(trashDriveFolder(input(async(raw,init)=>{if(init.method!=='GET')writes++;return response({error:{errors:[{reason}]}},status)})),error=>error.code===code&&!error.message.includes('private-test-token'));assert.equal(writes,0);
 }
 let writes=0;await assert.rejects(trashDriveFolder(input(async(raw,init)=>{if(init.method!=='GET')writes++;return response(new URL(raw).pathname.endsWith('/save-root')?parent('save-root'):{...folder('selected','British Shorthair（英国短毛猫） -蜡烛','save-root'),capabilities:{canTrash:false}})})),error=>error.code==='FORBIDDEN');assert.equal(writes,0);
});

test('concurrent requests for the same folder coalesce into one recoverable PATCH',async()=>{
 let writes=0,trashed=false;const options=input(async(raw,init)=>{if(new URL(raw).pathname.endsWith('/save-root'))return response(parent('save-root'));if(init.method==='PATCH'){writes++;trashed=true}return response(folder('selected','British Shorthair（英国短毛猫） -蜡烛','save-root',trashed))});
 const results=await Promise.all([trashDriveFolder(options),trashDriveFolder(options)]);assert.equal(writes,1);assert.ok(results.every(result=>result.trashed));
});
