import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {GoTrueClient} from '@supabase/auth-js';
import {sendPasswordReset} from '../src/password-auth.js';

const appSource=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
function mailOptions(){
 const start=appSource.indexOf('const passwordMailClient='),end=appSource.indexOf(';',start);
 assert.ok(start>=0&&end>start,'application must define the isolated password mail sender');
 let authOptions,calls=0;
 vm.runInNewContext(appSource.slice(start,end+1),{supabaseUrl:'https://auth.invalid',supabaseKey:'fake-publishable',createClient(_url,_key,options){calls++;authOptions=options.auth;return {}}});
 assert.equal(calls,1);assert.equal(authOptions.flowType,'implicit');assert.equal(authOptions.persistSession,false);assert.equal(authOptions.detectSessionInUrl,false);assert.equal(authOptions.autoRefreshToken,false);
 return authOptions;
}
function sender({status=200,response={}}={}){
 const options=mailOptions(),requests=[],writes=[],durableCalls=[],durable=new Map([['etsyStudioAuthV1','existing-session-test']]);
 const externalStorage={getItem(key){durableCalls.push(['get',key]);return durable.get(key)??null},setItem(key,value){durableCalls.push(['set',key]);durable.set(key,value)},removeItem(key){durableCalls.push(['remove',key]);durable.delete(key)}};
 const client=new GoTrueClient({...options,url:'https://auth.invalid/auth/v1',storage:externalStorage,fetch:async(rawUrl,init)=>{
  requests.push({url:new URL(rawUrl),method:init.method,body:JSON.parse(init.body)});
  return new Response(JSON.stringify(response),{status,headers:{'Content-Type':'application/json'}});
 }});
 // Observe the SDK's isolated in-memory adapter as well as proving that its
 // supplied durable adapter is never used when persistSession is false.
 const memory=client.storage;
 client.storage={getItem:key=>memory.getItem(key),setItem(key,value){writes.push({key,value});return memory.setItem(key,value)},removeItem:key=>memory.removeItem(key)};
 return {client,options,requests,writes,durableCalls,durable};
}

test('the real isolated implicit sender posts recovery without a PKCE challenge or persisted credential',async()=>{
 const {client,options,requests,writes,durableCalls,durable}=sender();
 const redirectTo='https://studio.invalid/?password_recovery=1';
 try{
  await client.initialize();
  assert.deepEqual(await sendPasswordReset(client,{email:' Example@EXAMPLE.COM ',redirectTo}),{ok:true});
  assert.equal(requests.length,1);const request=requests[0];
  assert.equal(request.method,'POST');assert.equal(request.url.origin,'https://auth.invalid');assert.equal(request.url.pathname,'/auth/v1/recover');
  assert.equal(request.url.searchParams.get('redirect_to'),redirectTo);assert.equal(new URL(request.url.searchParams.get('redirect_to')).searchParams.get('password_recovery'),'1');
  assert.equal(request.body.email,'example@example.com');
  // This SDK serializes null keys for implicit recovery. Null values mean no
  // PKCE challenge; it does not generate a verifier or require the first device.
  assert.equal(request.body.code_challenge,null);assert.equal(request.body.code_challenge_method,null);
  assert.deepEqual(writes,[]);assert.deepEqual(durableCalls,[]);assert.deepEqual([...durable],[['etsyStudioAuthV1','existing-session-test']]);
  assert.equal(await client.storage.getItem(options.storageKey+'-code-verifier'),null);assert.equal(await client.storage.getItem(options.storageKey),null);
 }finally{await client.stopAutoRefresh()}
});

test('a rejected recovery request makes no retry, verifier write, or existing-session change',async()=>{
 const {client,options,requests,writes,durableCalls,durable}=sender({status:400,response:{code:'email_address_invalid',msg:'fake-private-detail'}});
 try{
  await client.initialize();
  await assert.rejects(sendPasswordReset(client,{email:'example@example.com',redirectTo:'https://studio.invalid/?password_recovery=1'}),error=>error.code==='PASSWORD_AUTH_FAILED'&&!error.message.includes('fake-private-detail'));
  assert.equal(requests.length,1);assert.equal(requests[0].url.pathname,'/auth/v1/recover');
  assert.equal(requests[0].body.code_challenge,null);assert.equal(requests[0].body.code_challenge_method,null);
  assert.deepEqual(writes,[]);assert.deepEqual(durableCalls,[]);assert.deepEqual([...durable],[['etsyStudioAuthV1','existing-session-test']]);
  assert.equal(await client.storage.getItem(options.storageKey+'-code-verifier'),null);
 }finally{await client.stopAutoRefresh()}
});
