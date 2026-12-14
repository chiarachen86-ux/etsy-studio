import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {googleAccountLoginOptions,switchGoogleAccount} from '../src/account-switch.js';
import {ORIGINAL_CHAT_METADATA_KEY,FOLDER_CHAT_METADATA_KEY,normalizeOriginalChat} from '../src/original-chat-settings.js';
import {createDriveReadAccess,DRIVE_READ_SCOPE} from '../src/drive-read-access.js';

const redirectTo='https://studio.invalid/?account_switch=one-time-attempt';

test('account login explicitly opens the chooser with basic scopes and no identity hint',()=>{
 const options=googleAccountLoginOptions(redirectTo);
 assert.deepEqual(options,{provider:'google',options:{redirectTo,scopes:'openid email profile',queryParams:{prompt:'select_account'}}});
 assert.equal(options.options.queryParams.login_hint,undefined);
 assert.equal(options.options.scopes.includes('drive'),false);
 options.options.queryParams.login_hint='old-account-test';
 assert.equal(googleAccountLoginOptions(redirectTo).options.queryParams.login_hint,undefined);
});

test('switch clears the old local session and pending work before opening the account chooser',async()=>{
 const calls=[],state={session:'old-owner-test',pending:'old-operation-test'};
 const result={data:{provider:'google',url:'https://accounts.invalid/choose'},error:null};
 const auth={
  async signOut(options){calls.push('signOut');assert.deepEqual(options,{scope:'local'});state.session=null;return {error:null}},
  async signInWithOAuth(options){calls.push('signIn');assert.equal(state.session,null);assert.equal(state.pending,null);assert.deepEqual(options,googleAccountLoginOptions(redirectTo));return result}
 };
 const switched=await switchGoogleAccount(auth,{redirectTo,reset:async()=>{calls.push('reset');assert.equal(state.session,null);state.pending=null}});
 assert.equal(switched,result);assert.deepEqual(calls,['signOut','reset','signIn']);
});

test('an unsuccessful local sign-out stops before reset or a new OAuth request',async()=>{
 for(const rejected of [false,true]){
  const failure=new Error('sign-out-test'),calls=[];
  const auth={async signOut(){calls.push('signOut');if(rejected)throw failure;return {error:failure}},async signInWithOAuth(){calls.push('signIn');return {error:null}}};
  await assert.rejects(switchGoogleAccount(auth,{redirectTo,reset:()=>calls.push('reset')}),error=>error===failure);
  assert.deepEqual(calls,['signOut']);
 }
});

test('a failed application reset never continues into the chooser',async()=>{
 const failure=new Error('reset-test'),calls=[];
 const auth={async signOut(){calls.push('signOut');return {error:null}},async signInWithOAuth(){calls.push('signIn');return {error:null}}};
 await assert.rejects(switchGoogleAccount(auth,{redirectTo,reset:async()=>{calls.push('reset');throw failure}}),error=>error===failure);
 assert.deepEqual(calls,['signOut','reset']);
});

test('OAuth errors propagate after local sign-out and reset',async()=>{
 for(const rejected of [false,true]){
  const failure=new Error('oauth-test'),calls=[];
  const auth={async signOut(){calls.push('signOut');return {error:null}},async signInWithOAuth(){calls.push('signIn');if(rejected)throw failure;return {error:failure}}};
  await assert.rejects(switchGoogleAccount(auth,{redirectTo,reset:()=>calls.push('reset')}),error=>error===failure);
  assert.deepEqual(calls,['signOut','reset','signIn']);
 }
});

test('invalid reset configuration is rejected before changing the signed-in session',async()=>{
 let signedOut=false;
 const auth={async signOut(){signedOut=true;return {error:null}},async signInWithOAuth(){return {error:null}}};
 await assert.rejects(switchGoogleAccount(auth,{redirectTo,reset:null}),TypeError);
 assert.equal(signedOut,false);
});

const appSource=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
function appSection(start,end){
 const offset=appSource.indexOf(start),finish=appSource.indexOf(end,offset+start.length);
 assert.ok(offset>=0&&finish>offset,'app integration section must exist');return appSource.slice(offset,finish);
}
function appHarness({bootstrap=false,upsert=async()=>({error:null})}={}){
 const calls={order:[],captures:[],messages:[],resumed:0,loads:0,readClears:0,preheats:0,readOptions:[]},runs=[],timers=[];
 const draftKeys=['source-draft','create-draft','completion-draft','delete-draft'];
 const values=new Map([...draftKeys.map(key=>[key,'old-owner-operation']),['unrelated-preference','keep']]);
 const oldSession={user:{id:'old-owner',email:'old-owner@example.invalid',user_metadata:{}}};
 let authChanged;
 const node={classList:{remove(){}},remove(){},innerHTML:''};
 const context={
  URL,crypto:{randomUUID:()=> 'fresh-account-attempt'},siteUrl:'https://studio.invalid/',
  location:{href:'https://studio.invalid/?switch_account=1&folder_delete=old-operation',origin:'https://studio.invalid'},
  switchAccountRequested:bootstrap,switchingAccount:bootstrap,authEventVersion:0,authTicket:0,epoch:0,authInitialized:false,originalChatSetup:'',folderChatSetup:'',configureOriginalChat:async()=>{},configureImageChats:async()=>{},imageChatSetup:{},imageChatSetupOwner:null,activeImagePanel:null,passwordRecovery:{flowType:'pkce',pending:()=>false,active:()=>false,hasIntent:()=>false,observe(){},finish(){}},
  session:null,mode:'loading',db:{batches:[{id:'old-batch'}]},raw:{old:true},edit:null,cloudError:false,
  SOURCE_DRAFT:draftKeys[0],FOLDER_CREATE_DRAFT:draftKeys[1],COMPLETION_DRAFT:draftKeys[2],FOLDER_DELETE_DRAFT:draftKeys[3],
  folderOAuthReturn:'old-operation',folderDeleteOAuthReturn:'old-operation',
  sessionStorage:{getItem:key=>values.get(key)??null,removeItem:key=>{calls.order.push('remove:'+key);values.delete(key)}},
  driveAccess:{owner:'old-owner',token:'old-provider-test'},
  driveAuth:{getAccess:()=>null,capture:value=>calls.captures.push(value)},
  clearDriveAccess(){context.driveAccess=null;calls.order.push('clear-drive')},refreshDriveAccess(){context.driveAccess=null;return null},
  driveResumeWaits:new Map([['delete',{timer:1}]]),authorizedWorkRetry:2,
  clearDriveResumeWait(kind){context.driveResumeWaits.delete(kind)},clearTimeout(){},
  setTimeout(fn){timers.push(fn);return timers.length},
  localFolderParents:new Map([['old','handle']]),originalJobs:new Map([['old','job']]),imageJobs:new Map([['old','job']]),completionAttempts:new Map([['old',1]]),
  folderCreationStates:{old:{}},completionStates:{old:{}},originalGenerationStates:{old:{}},imageGenerationStates:{old:{}},folderDeletionStates:{old:{}},
  $:()=>node,emptyDb:()=>({batches:[]}),emptyTables:()=>({}),draw(){},chrome(){},
  msg:message=>calls.messages.push(message),resumeAuthorizedWork:()=>{calls.resumed++},
  async loadCloud(){calls.loads++},googleAccountLoginOptions,switchGoogleAccount,
  run(fn){const running=Promise.resolve().then(fn);runs.push(running);return running}
 };
 const oauth2={initTokenClient(options){calls.readOptions.push(options);return {requestAccessToken(){calls.order.push('read-popup')}}}};
 const readAuth=createDriveReadAccess({clientId:'test-public-client-id',loadIdentity:async()=>oauth2,getOwner:()=>context.mode==='cloud'&&!context.switchingAccount&&!context.passwordRecovery.hasIntent()?context.session?.user.id:null});
 context.driveReadAuth={...readAuth,clear(){calls.readClears++;calls.order.push('clear-read');readAuth.clear()}};
 context.loadGoogleIdentity=async()=>{calls.preheats++;return oauth2};
 context.history={replaceState(_state,_title,url){context.location.href=url}};
 context.client={auth:{
  onAuthStateChange(callback){authChanged=callback},
  async getSession(){authChanged('INITIAL_SESSION',oldSession);return {data:{session:oldSession},error:null}},
  async signOut(options){calls.order.push('signOut');assert.deepEqual(options,{scope:'local'});authChanged('SIGNED_OUT',null);return {error:null}},
  async signInWithOAuth(options){
   calls.order.push('chooser');calls.loginOptions=options;
   assert.equal(context.session,null);assert.equal(context.db.batches.length,0);assert.equal(context.driveAccess,null);
   assert.equal(context.localFolderParents.size,0);assert.equal(context.driveResumeWaits.size,0);assert.equal(context.imageJobs.size,0);assert.equal(Object.keys(context.imageGenerationStates).length,0);
   for(const key of draftKeys)assert.equal(values.has(key),false);
   assert.equal(values.get('unrelated-preference'),'keep');return {error:null,data:{url:'https://accounts.invalid/choose'}};
  }
 },from(table){assert.equal(table,'profiles');return {upsert}}};
 vm.createContext(context);
 const source=appSection('async function clearSignedOutState(){',"$('#switchAccount').onclick=")+
  appSection('async function setSession(next){',"window.addEventListener('focus',refreshInBackground);")+
  (bootstrap?appSection('const initialAuthVersion=authEventVersion;','function currentFolderRequest('):'');
 vm.runInContext(source,context);
 async function emitAuth(type,next){authChanged(type,next);while(timers.length)timers.shift()();await new Promise(resolve=>setImmediate(resolve))}
 async function issueReadToken(){const pending=context.driveReadAuth.authorize();await new Promise(resolve=>setImmediate(resolve));calls.readOptions.at(-1).callback({access_token:'test-read-token',expires_in:3600,scope:DRIVE_READ_SCOPE});return pending}
 return {context,calls,runs,timers,values,oldSession,emitAuth,issueReadToken};
}

test('the actual switch-account page entry ignores the restored owner before clearing and choosing again',async()=>{
 const {context,calls,runs,timers}=appHarness({bootstrap:true});
 await new Promise(resolve=>setImmediate(resolve));await Promise.all(runs);
 for(const callback of timers)callback();
 assert.equal(calls.loads,0);assert.equal(calls.captures.length,0);assert.equal(context.session,null);
 assert.ok(calls.order.indexOf('signOut')<calls.order.indexOf('remove:source-draft'));
 assert.ok(calls.order.indexOf('clear-read')<calls.order.indexOf('signOut'));
 assert.equal(calls.order.at(-1),'chooser');
 const redirect=new URL(calls.loginOptions.options.redirectTo);
 assert.equal(redirect.searchParams.get('account_switch'),'fresh-account-attempt');
 assert.equal(redirect.searchParams.has('switch_account'),false);assert.equal(redirect.searchParams.has('folder_delete'),false);
 assert.equal(new URL(context.location.href).search,'');
 assert.equal(calls.loginOptions.options.queryParams.login_hint,undefined);
});

test('an old app profile response cannot resume work after account switching invalidates it',async()=>{
 let finishProfile,profileStarted=false;
 const profile=new Promise(resolve=>{finishProfile=resolve});
 const {context,calls,oldSession}=appHarness({upsert:()=>{profileStarted=true;return profile}});
 const oldLogin=context.setSession(oldSession);await new Promise(resolve=>setImmediate(resolve));assert.equal(profileStarted,true);
 const pendingRead=context.driveReadAuth.authorize(),cancelledRead=assert.rejects(pendingRead,error=>error.code==='AUTH_STALE');await new Promise(resolve=>setImmediate(resolve));assert.equal(calls.readOptions.length,1);
 await context.switchAccount();
 finishProfile({error:{message:'old-owner-response'}});await oldLogin;
 await cancelledRead;assert.ok(calls.readClears>0);
 calls.readOptions[0].callback({access_token:'late-old-owner-read-token',expires_in:3600,scope:DRIVE_READ_SCOPE});
 assert.equal(context.session,null);assert.equal(calls.resumed,0);assert.equal(calls.messages.length,0);
 assert.equal(calls.order.at(-1),'chooser');
});

test('an ordinary same-owner SDK refresh preserves the independent Drive read authorization',async()=>{
 const {context,calls,oldSession,emitAuth,issueReadToken}=appHarness();context.session=oldSession;context.mode='cloud';
 const credential=await issueReadToken(),clears=calls.readClears;
 await emitAuth('TOKEN_REFRESHED',{...oldSession,access_token:'new-workbench-session-token'});
 assert.equal(calls.readClears,clears);assert.equal(context.driveReadAuth.getAccess(oldSession.user.id).token,credential.token);
 assert.equal(calls.readOptions.length,1);assert.equal(calls.loads,0);assert.equal(calls.preheats,0);assert.equal(calls.resumed,1);
});

const originalChatTarget='https://chatgpt.com/c/11111111-2222-3333-4444-555555555555';
function originalChatHarness({pending={target:originalChatTarget,attempt:'matching-attempt',at:900000},callback='matching-attempt',updateUser,fragment=''}={}){
 const key='private-original-chat-intent',values=new Map([[key,JSON.stringify(pending)]]),calls=[];
 const next={user:{id:'new-owner',user_metadata:{display_name:'new account'}}};
 const returnedUser={...next.user,user_metadata:{...next.user.user_metadata,[ORIGINAL_CHAT_METADATA_KEY]:originalChatTarget}};
 const url=new URL('https://studio.invalid/?keep=preference');if(callback)url.searchParams.set('account_switch',callback);
 const context={
  URL,Date:{now:()=>1000000},location:{href:url.href},authTicket:4,session:next,
  ORIGINAL_CHAT_SETUP:key,ORIGINAL_CHAT_METADATA_KEY,FOLDER_CHAT_METADATA_KEY,normalizeOriginalChat,originalChatSetup:fragment,folderChatSetup:'',switchAccountRequested:false,
  sessionStorage:{getItem:key=>values.get(key)??null,removeItem:key=>values.delete(key)},
  async run(fn){await fn()},
  client:{auth:{async updateUser(request){calls.push(JSON.parse(JSON.stringify(request)));return updateUser?updateUser(request):{data:{user:returnedUser},error:null}}}}
 };
 context.history={replaceState(_state,_title,value){context.location.href=value}};
 vm.createContext(context);vm.runInContext(appSection('async function configureOriginalChat(next,ticket){','async function clearSignedOutState(){'),context);
 return {context,next,calls,values,key,returnedUser};
}

test('the actual original chat setup consumes a matching fresh private intent into the current account metadata',async()=>{
 const {context,next,calls,values,key,returnedUser}=originalChatHarness({fragment:'https://chatgpt.com/c/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'});
 await context.configureOriginalChat(next,4);
 assert.deepEqual(calls,[{data:{[ORIGINAL_CHAT_METADATA_KEY]:originalChatTarget}}]);
 assert.equal(context.session.user,returnedUser);assert.equal(context.originalChatSetup,'');assert.equal(values.has(key),false);
 const url=new URL(context.location.href);assert.equal(url.searchParams.has('account_switch'),false);assert.equal(url.searchParams.get('keep'),'preference');
});

test('a private folder-chat setup updates only its own metadata field and preserves the original-chat setting',async()=>{
 const folderTarget='https://chatgpt.com/c/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
 const {context,next,calls,returnedUser}=originalChatHarness({pending:{folderTarget,attempt:'matching-attempt',at:900000}});
 returnedUser.user_metadata[FOLDER_CHAT_METADATA_KEY]=folderTarget;
 await context.configureOriginalChat(next,4);
 assert.deepEqual(calls,[{data:{[FOLDER_CHAT_METADATA_KEY]:folderTarget}}]);
 assert.equal(context.session.user.user_metadata[ORIGINAL_CHAT_METADATA_KEY],originalChatTarget);
 assert.equal(context.session.user.user_metadata[FOLDER_CHAT_METADATA_KEY],folderTarget);
 assert.equal(context.folderChatSetup,'');
});

test('expired, future or mismatched original chat intents never write account metadata',async()=>{
 for(const extra of [
  {pending:{target:originalChatTarget,attempt:'matching-attempt',at:399999}},
  {pending:{target:originalChatTarget,attempt:'matching-attempt',at:1000001}},
  {pending:{target:originalChatTarget,attempt:'another-attempt',at:900000}},
  {callback:null}
 ]){
  const {context,next,calls,values,key}=originalChatHarness(extra),before=values.get(key);
  await context.configureOriginalChat(next,4);
  assert.equal(calls.length,0);assert.equal(context.session,next);assert.equal(values.get(key),before);
 }
});

test('original chat metadata responses cannot replace a different owner or a newer authentication attempt',async()=>{
 for(const change of ['before-owner','before-ticket','during-owner','during-ticket','unexpected-response-owner']){
  let respond;const response=new Promise(resolve=>{respond=resolve});
  const {context,next,calls,values,key,returnedUser}=originalChatHarness({updateUser:()=>response});
  if(change==='before-owner')context.session={user:{id:'another-owner'}};
  if(change==='before-ticket')context.authTicket++;
  const configuring=context.configureOriginalChat(next,4);
  if(change.startsWith('before')){await configuring;assert.equal(calls.length,0)}else{
   assert.equal(calls.length,1);
   if(change==='during-owner')context.session={user:{id:'another-owner'}};
   if(change==='during-ticket')context.authTicket++;
   respond({data:{user:change==='unexpected-response-owner'?{id:'another-owner'}:returnedUser},error:null});
   await configuring;
  }
  assert.equal(values.has(key),true);assert.equal(new URL(context.location.href).searchParams.get('account_switch'),'matching-attempt');
  assert.notEqual(context.session.user,returnedUser);
 }
});
