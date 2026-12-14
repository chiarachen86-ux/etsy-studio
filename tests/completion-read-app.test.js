import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createDriveReadAccess,DRIVE_READ_SCOPE} from '../src/drive-read-access.js';
import {completionRequest,assertCompletionRequest,scanDriveCompletion,completionProgress} from '../src/completion-progress.js';

const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
function section(start,end){const first=app.indexOf(start),last=app.indexOf(end,first);assert.ok(first>=0&&last>first);return app.slice(first,last)}
const actualFunctions=section('function completionReadAccess(', 'const client=createClient(')+section('async function run(fn){','async function apply(operations){')+section('async function authorizeCompletionScan(request){','function resumeCompletionScan(){')+section('async function refreshCompletion(batchId,','function scheduleCompletionRefresh(){');
const ready=async()=>{await Promise.resolve();await Promise.resolve();await Promise.resolve();await Promise.resolve()};
const folderMime='application/vnd.google-apps.folder';

function harness(){
 const batch={id:'batch',name:'12.14.26',saveAddress:'https://drive.google.com/drive/folders/output',sourceSummary:{analysis:{mode:'document-plan',folders:[{name:'British Shorthair'}],groups:[{name:'British Shorthair',types:{原图:{planned:2}}}]}}};
 const calls={prompts:[],requests:[],scans:[],writes:[],messages:[],auth:0,legacyClears:0,removedDrafts:[]};
 const legacy={owner:'workspace-chiara',token:'legacy-google-login-token'};
 const fetchImpl=async(url,options)=>{
  const parsed=new URL(url);calls.requests.push({url:parsed,authorization:options.headers.Authorization});
  if(options.headers.Authorization==='Bearer wrong-drive-account')return {ok:false,status:403,json:async()=>({error:{errors:[{reason:'forbidden'}]}})};
  assert.equal(options.headers.Authorization,'Bearer chosen-drive-account');
  const parent=parsed.searchParams.get('q')?.match(/^'([^']+)'/)?.[1];
  const files=parent==='output'?[{id:'breed',name:'British Shorthair',mimeType:folderMime,parents:['output']}]:[{id:'first',name:'原图1.png',mimeType:'image/png',parents:['breed']},{id:'second',name:'原图2.png',mimeType:'image/png',parents:['breed']}];
  return {ok:true,status:200,json:async()=>parsed.pathname.endsWith('/files')?{files}:{id:'output',name:'Batch output',mimeType:folderMime}};
 };
 const context={
  mode:'cloud',session:{user:{id:'workspace-chiara',email:'chiara@example.test'},access_token:'workbench-session-token'},switchingAccount:false,db:{batches:[batch]},busy:false,folderDeleting:false,edit:null,syncingAnalysis:false,completionResumeStarted:false,completionOAuthReturn:'old-oauth-callback',completionStates:{},completionAttempts:new Map(),localFolderParents:new Map(),COMPLETION_DRAFT:'old-completion-draft',driveAccess:legacy,
  passwordRecovery:{hasIntent:()=>false},hasPlanEdits:()=>false,hasFolderNameEdit:()=>false,draw:()=>{},chrome:()=>{},redrawPlansWhenIdle:()=>{},clearDriveResumeWait:()=>{},clearOAuthQuery:()=>{},msg:message=>calls.messages.push(message),sessionStorage:{removeItem:key=>calls.removedDrafts.push(key)},document:{querySelectorAll:()=>[]},window:{},console:{error:()=>{}},completionRequest,assertCompletionRequest,
  client:{auth:new Proxy({},{get(){calls.auth++;throw Error('Supabase login must not be used for Drive metadata authorization')}})},
  driveAuth:{getAccess:()=>legacy},refreshDriveAccess:()=>legacy,clearDriveAccess:()=>calls.legacyClears++,
  loadCloud:async()=>{},
  async scanDriveCompletion(request,token,options){calls.scans.push(token);return scanDriveCompletion(request,token,{...options,fetchImpl})},
  async apply(operations){calls.writes.push(...operations);for(const operation of operations)context.db.batches.find(item=>item.id===operation.row.id).sourceSummary=operation.row.source_summary}
 };
 context.driveReadAuth=createDriveReadAccess({clientId:'independent-drive.apps.googleusercontent.com',getOwner:()=>context.mode==='cloud'&&!context.switchingAccount&&!context.passwordRecovery.hasIntent()?context.session?.user.id:null,now:()=>1000,loadIdentity:async()=>({initTokenClient(options){calls.prompts.push(options);return {requestAccessToken(){}}}})});
 vm.createContext(context);vm.runInContext(actualFunctions,context);
 const grant=token=>calls.prompts.at(-1).callback({access_token:token,expires_in:3600,scope:DRIVE_READ_SCOPE});
 return {context,calls,grant,batch};
}

test('the actual refresh action ignores a legacy login token, independently authorizes and persists two originals',async()=>{
 const {context,calls,grant,batch}=harness(),session=context.session;
 const running=context.run(()=>context.refreshCompletion('batch'));await ready();
 assert.equal(context.busy,true);assert.equal(calls.prompts.length,1);assert.equal(calls.scans.length,0);assert.equal(calls.auth,0);
 grant('chosen-drive-account');await running;
 assert.deepEqual(calls.scans,['chosen-drive-account']);assert.equal(calls.writes.length,1);assert.equal(completionProgress(batch).counts.原图,2);
 assert.equal(context.session,session);assert.equal(context.session.user.id,'workspace-chiara');assert.equal(context.busy,false);assert.equal(context.completionStates.batch.running,false);assert.equal(calls.auth,0);assert.equal(calls.legacyClears,0);
 assert.ok(calls.removedDrafts.includes('old-completion-draft'));assert.equal(JSON.stringify(calls.writes).includes('chosen-drive-account'),false);
});

test('a forbidden Drive account clears only popup access and the next actual click selects a different account',async()=>{
 const {context,calls,grant,batch}=harness(),session=context.session;
 const wrong=context.run(()=>context.refreshCompletion('batch'));await ready();grant('wrong-drive-account');await wrong;
 assert.equal(context.driveReadAuth.getAccess(session.user.id),null);assert.equal(calls.legacyClears,0);assert.equal(calls.writes.length,0);assert.equal(completionProgress(batch),null);assert.equal(context.busy,false);assert.equal(context.completionStates.batch.running,false);
 assert.match(context.completionStates.batch.message,/选择有(?:访问)?权限的账号/);
 const retry=context.run(()=>context.refreshCompletion('batch'));await ready();assert.equal(calls.prompts.length,2);grant('chosen-drive-account');await retry;
 assert.deepEqual(calls.scans,['wrong-drive-account','chosen-drive-account']);assert.equal(completionProgress(batch).counts.原图,2);assert.equal(context.session,session);assert.equal(calls.auth,0);assert.equal(context.busy,false);
});

test('a workspace owner or batch signature change during the actual popup never starts a scan or write',async()=>{
 for(const change of [fixture=>fixture.context.session={user:{id:'other-workspace'}},fixture=>fixture.batch.saveAddress='https://drive.google.com/drive/folders/changed-output']){
  const fixture=harness(),{context,calls,grant}=fixture,running=context.run(()=>context.refreshCompletion('batch'));await ready();change(fixture);grant('chosen-drive-account');await running;
  assert.equal(calls.scans.length,0);assert.equal(calls.writes.length,0);assert.equal(context.busy,false);assert.equal(calls.auth,0);assert.match(calls.messages.at(-1),/账号|变化/);
 }
});

test('closing the actual authorization popup releases busy and permits a fresh click',async()=>{
 const {context,calls,grant}=harness(),cancelled=context.run(()=>context.refreshCompletion('batch'));await ready();calls.prompts[0].error_callback({type:'popup_closed'});await cancelled;
 assert.equal(context.busy,false);assert.equal(calls.scans.length,0);assert.match(calls.messages.at(-1),/已取消/);
 const retry=context.run(()=>context.refreshCompletion('batch'));await ready();assert.equal(calls.prompts.length,2);grant('chosen-drive-account');await retry;assert.equal(context.busy,false);assert.equal(calls.writes.length,1);
});
