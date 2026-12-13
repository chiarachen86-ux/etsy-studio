import test from 'node:test';
import assert from 'node:assert/strict';
import {createDriveFolder,driveCreateScope} from '../src/folder-create.js';
const mime='application/vnd.google-apps.folder';
const response=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>data});
const parent=(id)=>({id,name:'Parent',mimeType:mime,trashed:false,capabilities:{canAddChildren:true}});
const child=(id,name,parentId)=>({id,name,mimeType:mime,parents:[parentId],trashed:false});
function options(id,name,fetchImpl,extras={}){return {parentUrl:'https://drive.google.com/drive/folders/'+id,name,token:'test-token',fetchImpl,...extras}}
test('uses only the per-file Drive scope and reuses a paginated same-name folder without POST',async()=>{
 assert.equal(driveCreateScope,'https://www.googleapis.com/auth/drive.file');let posts=0,lists=0;
 const out=await createDriveFolder(options('p-reuse',"British Shorthair（英国短毛猫） -蜡烛",async(raw,init)=>{
  const u=new URL(raw);if(init.method==='POST')posts++;
  if(u.pathname.endsWith('/p-reuse'))return response(parent('p-reuse'));
  assert.equal(u.pathname,'/drive/v3/files');lists++;
  if(!u.searchParams.get('pageToken'))return response({files:[],nextPageToken:'next'});
  return response({files:[child('existing','British Shorthair（英国短毛猫） -蜡烛','p-reuse')]});
 }));assert.equal(posts,0);assert.equal(lists,2);assert.equal(out.created,false);assert.equal(out.id,'existing');
});
test('creates the exact named folder with one reserved ID and confirms the name and parent by reading back',async()=>{
 const calls=[];const name="A 'quoted' \\ literal / name";
 const out=await createDriveFolder(options('p-create',name,async(raw,init)=>{
  const u=new URL(raw);calls.push({u,init});
  if(u.pathname.endsWith('/p-create'))return response(parent('p-create'));
  if(u.pathname.endsWith('/generateIds'))return response({ids:['reserved-create']});
  if(u.pathname.endsWith('/reserved-create'))return response(child('reserved-create',name,'p-create'));
  if(init.method==='POST'){const body=JSON.parse(init.body);assert.deepEqual(body,{id:'reserved-create',name,mimeType:mime,parents:['p-create']});return response({id:'reserved-create'})}
  assert.ok(u.searchParams.get('q').includes("name = 'A \\'quoted\\' \\\\ literal / name'"));return response({files:[]});
 },{parentUrl:'https://drive.google.com/drive/folders/p-create?resourcekey=0-key'}));
 assert.equal(out.created,true);assert.equal(out.parentId,'p-create');assert.equal(calls.filter(c=>c.init.method==='POST').length,1);
 assert.ok(calls.every(c=>c.init.headers['X-Goog-Drive-Resource-Keys']==='p-create/0-key'));
});
test('ambiguous matches, incomplete search and read-only parents prevent creation',async()=>{
 for(const scenario of ['ambiguous','incomplete','readonly']){let posts=0;const id='p-'+scenario;
  await assert.rejects(createDriveFolder(options(id,'A',async(raw,init)=>{if(init.method==='POST')posts++;const u=new URL(raw);if(u.pathname.endsWith('/'+id))return response({...parent(id),...(scenario==='readonly'?{capabilities:{canAddChildren:false}}:{})});return response(scenario==='incomplete'?{files:[],incompleteSearch:true}:scenario==='readonly'?{files:[]}:{files:[child('one','A',id),child('two','A',id)]})})),error=>error.code===(scenario==='ambiguous'?'AMBIGUOUS':scenario==='readonly'?'PARENT_READ_ONLY':'READ_FAILED'));assert.equal(posts,0);
 }
});
test('expired credentials request original-permission reauthentication and never imply wider scope',async()=>{
 await assert.rejects(createDriveFolder(options('p-auth-expired','A',async()=>response({},401))),error=>error.code==='AUTH_EXPIRED'&&/原权限/.test(error.message)&&!error.message.includes('test-token'));
});
test('missing OAuth scope is distinct from generic Drive write denial',async()=>{
 await assert.rejects(createDriveFolder(options('p-auth-scope','A',async()=>response({error:{errors:[{reason:'insufficientPermissions'}]}},403))),error=>error.code==='AUTH_REQUIRED'&&!error.message.includes('test-token'));
 await assert.rejects(createDriveFolder(options('p-auth-denied','A',async()=>response({error:{errors:[{reason:'insufficientFilePermissions'}]}},403))),error=>error.code==='WRITE_FORBIDDEN');
});
test('a parent without add-child capability reports read-only without any write or OAuth widening',async()=>{
 let writes=0;await assert.rejects(createDriveFolder(options('p-read-capability','A',async(raw,init)=>{if(init.method==='POST')writes++;return response(new URL(raw).pathname.endsWith('/p-read-capability')?{...parent('p-read-capability'),capabilities:{canAddChildren:false}}:{files:[]})})),error=>error.code==='PARENT_READ_ONLY'&&!/授权/.test(error.message));assert.equal(writes,0);
});
test('a lost POST response recovers the reserved folder and never sends another POST',async()=>{
 let posts=0,created=false;
 const out=await createDriveFolder(options('p-lost','A',async(raw,init)=>{const u=new URL(raw);
  if(u.pathname.endsWith('/p-lost'))return response(parent('p-lost'));
  if(u.pathname.endsWith('/generateIds'))return response({ids:['reserved-lost']});
  if(u.pathname.endsWith('/reserved-lost'))return response(created?child('reserved-lost','A','p-lost'):null,created?200:404);
  if(init.method==='POST'){posts++;created=true;throw Error('network gone')}
  return response({files:[]});
 }));assert.equal(posts,1);assert.equal(out.created,false);assert.equal(out.recovered,true);assert.equal(out.id,'reserved-lost');
});
test('uncertain creation keeps its reserved ID so retry cannot create a second folder ID',async()=>{
 let posts=0,generated=0;const sent=[];let created=false;
 const fetchImpl=async(raw,init)=>{const u=new URL(raw);if(u.pathname.endsWith('/p-retry'))return response(parent('p-retry'));
  if(u.pathname.endsWith('/generateIds')){generated++;return response({ids:['reserved-retry']})}
  if(u.pathname.endsWith('/reserved-retry'))return response(created?child('reserved-retry','A','p-retry'):null,created?200:404);
  if(init.method==='POST'){posts++;sent.push(JSON.parse(init.body).id);if(posts===1)throw Error('timeout');created=true;return response({id:'reserved-retry'})}
  return response({files:[]});
 };
 await assert.rejects(createDriveFolder(options('p-retry','A',fetchImpl)),error=>error.code==='UNCERTAIN'&&error.folderId==='reserved-retry');
 const out=await createDriveFolder(options('p-retry','A',fetchImpl));assert.equal(out.id,'reserved-retry');assert.equal(generated,1);assert.deepEqual(sent,['reserved-retry','reserved-retry']);
});
test('wrong parent readback is rejected and names cannot introduce control characters',async()=>{
 let posts=0;await assert.rejects(createDriveFolder(options('p-wrong','A',async(raw,init)=>{const u=new URL(raw);if(u.pathname.endsWith('/p-wrong'))return response(parent('p-wrong'));if(u.pathname.endsWith('/generateIds'))return response({ids:['reserved-wrong']});if(u.pathname.endsWith('/reserved-wrong'))return response(child('reserved-wrong','A','another-parent'));if(init.method==='POST'){posts++;return response({id:'reserved-wrong'})}return response({files:[]})})),error=>error.code==='TARGET_MISMATCH');assert.equal(posts,1);
 await assert.rejects(createDriveFolder(options('p-invalid','A\nB',async()=>{throw Error('should not read')})),error=>error.code==='INVALID_NAME');
 await assert.rejects(createDriveFolder(options('p-invalid','A',async()=>{throw Error('should not read')},{parentUrl:'https://user:pass@drive.google.com/drive/folders/p-invalid'})),error=>error.code==='INVALID_TARGET');
});
test('concurrent clicks coalesce into one create operation',async()=>{
 let posts=0;const fetchImpl=async(raw,init)=>{const u=new URL(raw);if(u.pathname.endsWith('/p-concurrent'))return response(parent('p-concurrent'));if(u.pathname.endsWith('/generateIds'))return response({ids:['reserved-concurrent']});if(u.pathname.endsWith('/reserved-concurrent'))return response(child('reserved-concurrent','A','p-concurrent'));if(init.method==='POST'){posts++;return response({id:'reserved-concurrent'})}return response({files:[]})};
 const out=await Promise.all([createDriveFolder(options('p-concurrent','A',fetchImpl)),createDriveFolder(options('p-concurrent','A',fetchImpl))]);assert.equal(posts,1);assert.equal(out[0].id,out[1].id);
});

test('an existing exact folder is reusable even when the parent cannot accept new children',async()=>{const out=await createDriveFolder(options('p-read-reuse','A',async(raw,init)=>{assert.notEqual(init.method,'POST');return response(new URL(raw).pathname.endsWith('/p-read-reuse')?{...parent('p-read-reuse'),capabilities:{canAddChildren:false}}:{files:[child('read-reuse','A','p-read-reuse')]})}));assert.equal(out.created,false);assert.equal(out.id,'read-reuse')});
