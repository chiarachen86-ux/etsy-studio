import test from 'node:test';
import assert from 'node:assert/strict';
import {GoTrueClient} from '@supabase/auth-js';
import {createDriveAuthStorage} from '../src/drive-auth-storage.js';
import {driveOAuthResumeState} from '../src/drive-oauth-resume.js';

const sessionKey='etsyStudioAuthV1',draftKey='etsyStudioFolderDeleteV1';
function memory(){const values=new Map();return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)}}
function session(owner){return {user:{id:owner},access_token:'supabase-access-test',refresh_token:'supabase-refresh-test',provider_token:'google-access-test',provider_refresh_token:'google-refresh-test',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer'}}
const draft=()=>({kind:'folder-delete',batchId:'batch-test',key:'folder-test',owner:'owner-a',attempt:'callback-test',scope:'file',at:900,oauthAt:1000});
function readiness(backing,vault,owner,now){return driveOAuthResumeState({kind:'delete',pending:JSON.parse(backing.getItem(draftKey)),owner,callback:'callback-test',access:vault.getAccess(owner),now})}
function clientFor(vault,fetch){return new GoTrueClient({url:'https://auth.invalid/auth/v1',storage:vault.storage,storageKey:sessionKey,flowType:'pkce',persistSession:true,autoRefreshToken:false,detectSessionInUrl:false,fetch})}

test('delayed real PKCE exchange preserves deletion until sanitized restoration has its memory-only Drive credential',async()=>{
 const backing=memory(),pending=JSON.stringify(draft());backing.setItem(draftKey,pending);
 const vault=createDriveAuthStorage(backing,{now:()=>2000});
 let respond,notifyStarted;const response=new Promise(resolve=>{respond=resolve}),started=new Promise(resolve=>{notifyStarted=resolve}),calls=[];
 const client=clientFor(vault,async(rawUrl,init)=>{
  const url=new URL(rawUrl);calls.push(url.pathname);assert.equal(url.pathname,'/auth/v1/token');assert.equal(url.searchParams.get('grant_type'),'pkce');assert.equal(init.method,'POST');
  notifyStarted();return response;
 });
 let exchange;
 try{
  await client.initialize();vault.storage.setItem(sessionKey+'-code-verifier',JSON.stringify('verifier-test'));
  exchange=client.exchangeCodeForSession('authorization-code-test');await started;
  assert.equal(readiness(backing,vault,'owner-a',2000),'waiting');assert.equal(backing.getItem(draftKey),pending);
  respond(new Response(JSON.stringify(session('owner-a')),{status:200,headers:{'Content-Type':'application/json'}}));
  assert.equal((await exchange).error,null);
  const restored=await client.getSession();assert.equal(restored.error,null);assert.equal(restored.data.session.provider_token,undefined);assert.equal(restored.data.session.provider_refresh_token,undefined);
  assert.equal(readiness(backing,vault,restored.data.session.user.id,2000),'ready');assert.equal(backing.getItem(draftKey),pending);
  assert.equal(backing.getItem(sessionKey).includes('google-access-test'),false);assert.equal(backing.getItem(sessionKey).includes('google-refresh-test'),false);
  assert.deepEqual(calls,['/auth/v1/token']);
 }finally{
  respond(new Response('{}',{status:400}));if(exchange)await exchange;await client.stopAutoRefresh();
 }
});

test('a real restored session cannot authorize another owner, expired credential, or expired deletion request',async()=>{
 const backing=memory(),pending=JSON.stringify(draft());backing.setItem(draftKey,pending);let now=2000;
 const vault=createDriveAuthStorage(backing,{now:()=>now,tokenTtlMs:100});
 const client=clientFor(vault,async()=>new Response(JSON.stringify(session('owner-a')),{status:200,headers:{'Content-Type':'application/json'}}));
 try{
  await client.initialize();vault.storage.setItem(sessionKey+'-code-verifier',JSON.stringify('verifier-test'));assert.equal((await client.exchangeCodeForSession('authorization-code-test')).error,null);
  const restored=await client.getSession();assert.equal(restored.error,null);
  assert.equal(readiness(backing,vault,restored.data.session.user.id,now),'ready');
  assert.equal(readiness(backing,vault,'owner-b',now),'invalid');
  assert.equal(readiness(backing,vault,'owner-a',601001),'invalid');
  now=2100;assert.equal(readiness(backing,vault,'owner-a',now),'waiting');assert.equal(backing.getItem(draftKey),pending);
  assert.equal(vault.getAccess('owner-a'),null);
 }finally{await client.stopAutoRefresh()}
});
