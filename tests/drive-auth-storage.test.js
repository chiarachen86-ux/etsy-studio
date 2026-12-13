import test from 'node:test';
import assert from 'node:assert/strict';
import {GoTrueClient} from '@supabase/auth-js';
import {createDriveAuthStorage} from '../src/drive-auth-storage.js';

const key='etsyStudioAuthV1';
function memory(){const values=new Map();return {values,getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)}}
const raw=(owner='owner-a',token='provider-access-test')=>({user:{id:owner},access_token:'supabase-access-test',refresh_token:'supabase-refresh-test',provider_token:token,provider_refresh_token:'provider-refresh-test',expires_at:Math.floor(Date.now()/1000)+3600});

test('sanitized initial session can arrive before SIGNED_IN while Drive access is already available',()=>{
 const backing=memory(),vault=createDriveAuthStorage(backing),session=raw();
 vault.storage.setItem(key,JSON.stringify(session));
 const initial=JSON.parse(vault.storage.getItem(key));assert.equal(initial.provider_token,undefined);assert.equal(initial.provider_refresh_token,undefined);
 assert.deepEqual(vault.getAccess(initial.user.id),{token:session.provider_token,owner:'owner-a'});
 vault.capture(initial);assert.deepEqual(vault.getAccess('owner-a'),{token:session.provider_token,owner:'owner-a'});
 assert.equal(backing.values.get(key).includes('provider-access-test'),false);assert.equal(backing.values.get(key).includes('provider-refresh-test'),false);
 assert.equal(session.provider_token,'provider-access-test');assert.equal(session.provider_refresh_token,'provider-refresh-test');
});

test('PKCE and unrelated storage keys remain unchanged and cannot replace the credential',()=>{
 const backing=memory(),vault=createDriveAuthStorage(backing),session=raw();vault.storage.setItem(key,JSON.stringify(session));
 const verifier=key+'-code-verifier';vault.storage.setItem(verifier,'"verifier/recovery"');assert.equal(vault.storage.getItem(verifier),'"verifier/recovery"');
 vault.storage.removeItem(verifier);assert.equal(vault.storage.getItem(verifier),null);assert.equal(vault.getAccess('owner-a').token,session.provider_token);
 const arbitrary=JSON.stringify(raw('other','unrelated-test'));vault.storage.setItem('unrelated',arbitrary);assert.equal(backing.values.get('unrelated'),arbitrary);assert.equal(vault.getAccess('other'),null);
});

test('credentials are owner-bound and a tokenless session never erases a fresh credential',()=>{
 const vault=createDriveAuthStorage(memory());assert.equal(vault.capture({provider_token:'unbound'}),false);assert.equal(vault.getAccess('owner-a'),null);
 vault.capture(raw());assert.equal(vault.getAccess(null),null);assert.equal(vault.getAccess('other'),null);
 vault.capture(null);vault.capture({user:{id:'owner-a'}});assert.equal(vault.getAccess('owner-a').token,'provider-access-test');
 vault.capture(raw('owner-b','replacement-test'));assert.equal(vault.getAccess('owner-a'),null);assert.equal(vault.getAccess('owner-b').token,'replacement-test');
});

test('credential TTL and sign-out clear access without persisting provider tokens',()=>{
 let current=1000;const backing=memory(),vault=createDriveAuthStorage(backing,{now:()=>current,tokenTtlMs:100});
 vault.capture(raw());current=1099;assert.ok(vault.getAccess('owner-a'));current=1100;assert.equal(vault.getAccess('owner-a'),null);
 vault.capture(raw());current=1090;assert.equal(vault.getAccess('owner-a'),null);
 current=2000;vault.storage.setItem(key,JSON.stringify(raw()));vault.storage.removeItem(key);assert.equal(vault.getAccess('owner-a'),null);assert.equal(backing.values.has(key),false);
 vault.capture(raw());vault.clear();assert.equal(vault.getAccess('owner-a'),null);
});

test('malformed primary sessions are rejected rather than accidentally persisting credentials',()=>{
 const backing=memory(),vault=createDriveAuthStorage(backing);
 for(const value of ['{"provider_token":"never-persist"','null','[]','"string"'])assert.throws(()=>vault.storage.setItem(key,value),/会话格式/);
 assert.equal(backing.values.size,0);assert.equal(vault.getAccess('owner-a'),null);
});

test('real Supabase PKCE exchange captures a provider token before sanitized session restoration',async()=>{
 const backing=memory(),vault=createDriveAuthStorage(backing),session=raw(),calls=[];
 const client=new GoTrueClient({url:'https://auth.invalid/auth/v1',storage:vault.storage,storageKey:key,flowType:'pkce',persistSession:true,autoRefreshToken:false,detectSessionInUrl:false,fetch:async(rawUrl,init)=>{
  const url=new URL(rawUrl);calls.push(url.pathname);assert.equal(url.pathname,'/auth/v1/token');assert.equal(url.searchParams.get('grant_type'),'pkce');assert.equal(init.method,'POST');
  return new Response(JSON.stringify({...session,expires_in:3600,token_type:'bearer'}),{status:200,headers:{'Content-Type':'application/json'}});
 }});
 await client.initialize();vault.storage.setItem(key+'-code-verifier',JSON.stringify('verifier-test'));
 const exchanged=await client.exchangeCodeForSession('auth-code-test');assert.equal(exchanged.error,null);assert.equal(exchanged.data.session.provider_token,'provider-access-test');
 const restored=await client.getSession();assert.equal(restored.error,null);assert.equal(restored.data.session.provider_token,undefined);
 assert.deepEqual(vault.getAccess(restored.data.session.user.id),{token:'provider-access-test',owner:'owner-a'});
 assert.deepEqual(calls,['/auth/v1/token']);assert.equal(backing.values.get(key).includes('provider-refresh-test'),false);
 await client.stopAutoRefresh();
});
