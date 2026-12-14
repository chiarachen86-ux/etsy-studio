import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createPasswordRecoveryState} from '../src/password-recovery.js';
import {passwordLoginPanel,workbenchPasswordPanel} from '../src/auth-views.js';
import {createDriveReadAccess,DRIVE_READ_SCOPE} from '../src/drive-read-access.js';

const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
function section(start,end){const offset=source.indexOf(start),finish=source.indexOf(end,offset+start.length);assert.ok(offset>=0&&finish>offset);return source.slice(offset,finish)}
const owner=id=>({user:{id,email:id+'@example.invalid',user_metadata:{}}}),alice=owner('owner-a'),bob=owner('owner-b');

function harness({href='https://studio.invalid/?password_recovery=1'}={}){
 const calls={loads:0,profiles:0,configures:0,render:0,resumes:0,writes:0,passwords:[],redirects:[],messages:[],readClears:0,preheats:0,readOptions:[]},timers=[],credentialTasks=[],listeners={};
 let authChanged,sdkSession=null,html='';
 const node={classList:{remove(){}},remove(){},addEventListener(type,listener){listeners[type]=listener},get innerHTML(){return html},set innerHTML(value){html=value;calls.writes++}};
 const context={
  passwordRecovery:createPasswordRecoveryState(href),
  switchingAccount:false,authEventVersion:0,authTicket:0,epoch:0,authInitialized:true,session:null,mode:'signedout',cloudError:false,
  db:{batches:[]},raw:{},edit:null,busy:false,reading:0,driveAccess:null,
  $:()=>node,passwordLoginPanel,workbenchPasswordPanel,head:title=>'<h1>'+title+'</h1>',btn:()=>'',
  chrome(){},landing(message){calls.messages.push(message);node.innerHTML=passwordLoginPanel()},render(){calls.render++},
  emptyDb:()=>({batches:[]}),emptyTables:()=>({}),clearDriveAccess(){context.driveAccess=null},refreshDriveAccess(){context.driveAccess=null},
  driveAuth:{getAccess:()=>null,capture(){}},
  folderCreationStates:{},completionStates:{},originalGenerationStates:{},imageGenerationStates:{},folderDeletionStates:{},
  originalJobs:new Map(),imageJobs:new Map(),completionAttempts:new Map(),localFolderParents:new Map(),activeImagePanel:null,imageChatSetup:{},imageChatSetupOwner:null,
  setTimeout(callback){timers.push(callback);return timers.length},
  async configureOriginalChat(){calls.configures++},async configureImageChats(){},async loadCloud(){calls.loads++},msg(message){calls.messages.push(message)},
  folderDeleteOAuthReturn:null,completionOAuthReturn:null,folderOAuthReturn:null,authorizedWorkRetry:null,
  resumeBatchDraft(){calls.resumes++},
  credentialTask(_selector,task){credentialTasks.push(task)},credentialStatus(_selector,message){calls.messages.push(message)},
  async setWorkbenchPassword(_auth,credentials){calls.passwords.push(credentials)},
  siteUrl:'https://studio.invalid/',location:{assign:url=>calls.redirects.push(url)}
 };
 const oauth2={initTokenClient(options){calls.readOptions.push(options);return {requestAccessToken(){}}}};
 const readAuth=createDriveReadAccess({clientId:'test-public-client-id',loadIdentity:async()=>oauth2,getOwner:()=>context.mode==='cloud'&&!context.switchingAccount&&!context.passwordRecovery.hasIntent()?context.session?.user.id:null});
 context.driveReadAuth={...readAuth,clear(){calls.readClears++;readAuth.clear()}};
 context.loadGoogleIdentity=async()=>{calls.preheats++;return oauth2};
 context.client={auth:{onAuthStateChange(listener){authChanged=listener},async getSession(){return {data:{session:sdkSession},error:null}}},from(){calls.profiles++;throw Error('unexpected business request')}};
 vm.createContext(context);
 vm.runInContext(section('function draw(){','function settings(){')+
  section('async function setSession(next){',"window.addEventListener('focus',refreshInBackground);")+
  section('function resumeAuthorizedWork(){','function resumeFolderCreation(){')+
  section("$('#root').addEventListener('submit',event=>{",'async function configureOriginalChat('),context);
 async function event(type,session){sdkSession=session;authChanged(type,session);while(timers.length)timers.shift()();await Promise.resolve()}
 function submit(){const form={id:'workbenchPasswordForm',querySelector:()=>({value:'example-password-placeholder'})};listeners.submit({target:form,preventDefault(){}});return credentialTasks.shift()}
 async function issueReadToken(){const pending=context.driveReadAuth.authorize();await new Promise(resolve=>setImmediate(resolve));calls.readOptions.at(-1).callback({access_token:'test-read-token',expires_in:3600,scope:DRIVE_READ_SCOPE});return pending}
 return {context,calls,node,event,submit,issueReadToken,setSdkSession:session=>{sdkSession=session}};
}

test('a pending recovery URL cannot use a cached login to load or resume business data',async()=>{
 const {context,calls,event,node,submit}=harness();
 await event('INITIAL_SESSION',bob);await event('SIGNED_IN',bob);await context.setSession(bob);context.resumeAuthorizedWork();
 assert.equal(context.session,null);assert.equal(context.passwordRecovery.pending(),true);assert.match(node.innerHTML,/passwordLoginForm/);
 assert.equal(calls.loads,0);assert.equal(calls.configures,0);assert.equal(calls.profiles,0);assert.equal(calls.resumes,0);assert.equal(calls.render,0);
 assert.equal(calls.preheats,0);
 // A forged/stale form submission cannot bypass the pending-link gate.
 context.session=bob;context.mode='cloud';await assert.rejects(submit()(),/请先验证当前账号/);assert.equal(calls.passwords.length,0);
});

test('validated recovery keeps its password form through ordinary SDK events and completes only for that owner',async()=>{
 const {context,calls,event,node,submit}=harness();
 await event('SIGNED_IN',alice);assert.equal(context.session,null);
 await event('PASSWORD_RECOVERY',alice);assert.equal(context.session,alice);assert.equal(context.passwordRecovery.active(alice),true);assert.match(node.innerHTML,/workbenchPasswordForm/);
 assert.ok(calls.readClears>0);assert.equal(calls.preheats,0);
 const writes=calls.writes,ticket=context.authTicket;
 for(const type of ['INITIAL_SESSION','SIGNED_IN','TOKEN_REFRESHED','USER_UPDATED'])await event(type,alice);
 assert.equal(context.authTicket,ticket);assert.equal(calls.writes,writes);assert.equal(context.passwordRecovery.active(alice),true);
 context.resumeAuthorizedWork();assert.equal(calls.loads,0);assert.equal(calls.profiles,0);assert.equal(calls.resumes,0);
 await submit()();assert.equal(calls.passwords.length,1);assert.equal(context.passwordRecovery.hasIntent(),false);assert.deepEqual(calls.redirects,['https://studio.invalid/']);
});

test('password recovery and sign-out clear an existing independent Drive read credential',async()=>{
 for(const type of ['PASSWORD_RECOVERY','SIGNED_OUT']){
  const {context,calls,event,issueReadToken}=harness({href:'https://studio.invalid/'});context.session=alice;context.mode='cloud';
  const credential=await issueReadToken();assert.equal(context.driveReadAuth.getAccess(alice.user.id).token,credential.token);const clears=calls.readClears;
  await event(type,type==='SIGNED_OUT'?null:alice);assert.ok(calls.readClears>clears);assert.equal(calls.preheats,0);
  context.passwordRecovery.finish();context.session=alice;context.mode='cloud';
  assert.equal(context.driveReadAuth.getAccess(alice.user.id),null);
 }
});

test('a password submission captured before an owner or auth-ticket change never invokes password update',async()=>{
 for(const change of ['sdk-owner','app-owner','ticket']){
  const {context,calls,event,submit,setSdkSession}=harness();await event('PASSWORD_RECOVERY',alice);
  const task=submit();
  if(change==='sdk-owner')setSdkSession(bob);
  if(change==='app-owner')context.session=bob;
  if(change==='ticket')context.authTicket++;
  await assert.rejects(task(),/登录账号已变化/);assert.equal(calls.passwords.length,0);assert.equal(calls.redirects.length,0);
 }
});

test('the actual cloud loader refuses direct refresh while recovery is pending or validated',async()=>{
 for(const validated of [false,true]){
  const {context,calls,event}=harness();
  if(validated)await event('PASSWORD_RECOVERY',alice);else{context.session=bob;context.mode='cloud'}
  context.tables=['profiles'];context.scheduleCompletionRefresh=()=>{};
  vm.runInContext(section('async function loadCloud(){','async function refreshInBackground(){'),context);
  const epoch=context.epoch;await context.loadCloud();
  assert.equal(context.epoch,epoch);assert.equal(calls.profiles,0);assert.equal(context.reading,0);
 }
});
