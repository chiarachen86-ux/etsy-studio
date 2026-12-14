import test from 'node:test';
import assert from 'node:assert/strict';
import {createDriveReadAccess,DRIVE_READ_SCOPE} from '../src/drive-read-access.js';

function harness({loadIdentity,hasGrantedAllScopes}={}){
 let owner='owner-a',time=1000;const calls={loads:0,clients:[],requests:[]};
 const oauth2={initTokenClient(options){calls.clients.push(options);return {requestAccessToken(request){calls.requests.push(request)}}},...(hasGrantedAllScopes?{hasGrantedAllScopes}:{})};
 const access=createDriveReadAccess({clientId:'123-example.apps.googleusercontent.com',loadIdentity:async()=>{calls.loads++;return loadIdentity?loadIdentity():oauth2},getOwner:()=>owner,now:()=>time});
 return {access,calls,oauth2,setOwner:value=>owner=value,setTime:value=>time=value};
}
const ready=async()=>{await Promise.resolve();await Promise.resolve();await Promise.resolve();await Promise.resolve()};
const token=(extra={})=>({access_token:'drive-read-token-test',expires_in:3600,scope:DRIVE_READ_SCOPE,...extra});

test('an independent popup requests metadata read access only and caches it solely in its owner-bound closure',async()=>{
 const {access,calls,setTime}=harness(),pending=access.authorize();await ready();
 assert.equal(calls.loads,1);assert.equal(calls.clients.length,1);assert.deepEqual(calls.requests,[{prompt:'select_account'}]);
 const {callback,error_callback,...configuration}=calls.clients[0];
 assert.deepEqual(configuration,{client_id:'123-example.apps.googleusercontent.com',scope:DRIVE_READ_SCOPE,include_granted_scopes:false,prompt:'select_account'});
 assert.equal(typeof error_callback,'function');assert.equal(configuration.login_hint,undefined);
 callback(token());const result=await pending;
 assert.deepEqual(result,{token:'drive-read-token-test',owner:'owner-a',expiresAt:3001000});assert.deepEqual(access.getAccess('owner-a'),result);assert.equal(access.getAccess('owner-b'),null);
 result.token='mutated copy';assert.equal(access.getAccess('owner-a').token,'drive-read-token-test');
 const reused=await access.authorize();assert.equal(reused.token,'drive-read-token-test');assert.equal(calls.clients.length,1);
 setTime(3001000);assert.equal(access.getAccess('owner-a'),null);
});

test('concurrent calls share one popup and clear rejects waiting work before a late callback can restore access',async()=>{
 const {access,calls}=harness(),first=access.authorize(),second=access.authorize();assert.equal(first,second);await ready();assert.equal(calls.clients.length,1);
 const rejected=assert.rejects(first,error=>error.code==='AUTH_STALE');access.clear();await rejected;
 calls.clients[0].callback(token());assert.equal(access.getAccess('owner-a'),null);
 const retry=access.authorize();await ready();assert.equal(calls.clients.length,2);calls.clients[1].callback(token({access_token:'new-read-token'}));assert.equal((await retry).token,'new-read-token');
 calls.clients[0].callback(token({access_token:'stale-read-token'}));assert.equal(access.getAccess('owner-a').token,'new-read-token');
});

test('clearing while the SDK loads never opens the obsolete popup',async()=>{
 let release;const sdk=new Promise(resolve=>release=resolve),{access,calls,oauth2}=harness({loadIdentity:()=>sdk});
 const waiting=access.authorize(),rejected=assert.rejects(waiting,error=>error.code==='AUTH_STALE');await ready();access.clear();release(oauth2);await rejected;await ready();assert.equal(calls.clients.length,0);assert.equal(access.getAccess('owner-a'),null);
});

test('workbench owner changes during loading, popup or cached use never transfer a Drive credential',async()=>{
 let release;const sdk=new Promise(resolve=>release=resolve),loading=harness({loadIdentity:()=>sdk});
 const waiting=loading.access.authorize();await ready();loading.setOwner('owner-b');release(loading.oauth2);await assert.rejects(waiting,error=>error.code==='AUTH_STALE');assert.equal(loading.calls.clients.length,0);
 const popup=harness(),pending=popup.access.authorize();await ready();popup.setOwner('owner-b');popup.calls.clients[0].callback(token());await assert.rejects(pending,error=>error.code==='AUTH_STALE');assert.equal(popup.access.getAccess('owner-a'),null);assert.equal(popup.access.getAccess('owner-b'),null);
 const cached=harness(),granted=cached.access.authorize();await ready();cached.calls.clients[0].callback(token());await granted;cached.setOwner('owner-b');assert.equal(cached.access.getAccess('owner-a'),null);cached.setOwner('owner-a');assert.equal(cached.access.getAccess('owner-a'),null);
});

test('a different owner can start a new popup while the previous authorization is still waiting',async()=>{
 const {access,calls,setOwner}=harness(),old=access.authorize(),rejected=assert.rejects(old,error=>error.code==='AUTH_STALE');await ready();setOwner('owner-b');const current=access.authorize();await ready();await rejected;
 assert.equal(calls.clients.length,2);calls.clients[0].callback(token({access_token:'old-owner-token'}));calls.clients[1].callback(token({access_token:'current-owner-token'}));assert.equal((await current).owner,'owner-b');assert.equal(access.getAccess('owner-b').token,'current-owner-token');assert.equal(access.getAccess('owner-a'),null);
});

test('missing metadata scope, expanded Drive scopes or a provider scope check failure cannot populate access',async()=>{
 for(const response of [token({scope:''}),token({scope:'openid email'}),token({scope:DRIVE_READ_SCOPE+' https://www.googleapis.com/auth/drive'}),token({scope:DRIVE_READ_SCOPE+' https://www.googleapis.com/auth/drive.file'})]){
  const {access,calls}=harness(),pending=access.authorize();await ready();calls.clients[0].callback(response);await assert.rejects(pending,error=>error.code==='SCOPE_REQUIRED');assert.equal(access.getAccess('owner-a'),null);
 }
 const {access,calls}=harness({hasGrantedAllScopes:()=>false}),pending=access.authorize();await ready();calls.clients[0].callback(token());await assert.rejects(pending,error=>error.code==='SCOPE_REQUIRED');assert.equal(access.getAccess('owner-a'),null);
 const thrown=harness({hasGrantedAllScopes:()=>{throw Error('sensitive-scope-check')}}),waiting=thrown.access.authorize();await ready();assert.doesNotThrow(()=>thrown.calls.clients[0].callback(token()));await assert.rejects(waiting,error=>error.code==='SCOPE_REQUIRED'&&!error.message.includes('sensitive'));assert.equal(thrown.access.getAccess('owner-a'),null);
});

test('invalid token responses and invalid or backwards clocks are never treated as a valid grant',async()=>{
 for(const extra of [{access_token:''},{access_token:'token with spaces'},{access_token:'token\nsecret'},{expires_in:0},{expires_in:-1},{expires_in:Infinity},{expires_in:'3600'},{expires_in:undefined}]){
  const {access,calls}=harness(),pending=access.authorize();await ready();calls.clients[0].callback(token(extra));await assert.rejects(pending,error=>error.code==='AUTH_RESPONSE');assert.equal(access.getAccess('owner-a'),null);
 }
 const invalid=harness(),pending=invalid.access.authorize();await ready();invalid.setTime(NaN);invalid.calls.clients[0].callback(token());await assert.rejects(pending,error=>error.code==='AUTH_RESPONSE');assert.equal(invalid.access.getAccess('owner-a'),null);
 const backwards=harness(),grant=backwards.access.authorize();await ready();backwards.calls.clients[0].callback(token({expires_in:2}));assert.equal((await grant).expiresAt,3000);backwards.setTime(999);assert.equal(backwards.access.getAccess('owner-a'),null);
});

test('denial, closed and blocked popups return actionable sanitized errors and permit another attempt',async()=>{
 for(const [channel,value,code] of [['callback',{error:'access_denied',error_description:'never-echo-this-token'},'AUTH_CANCELLED'],['error_callback',{type:'popup_closed',message:'never-echo-this-token'},'AUTH_CANCELLED'],['error_callback',{type:'popup_failed_to_open',message:'never-echo-this-token'},'POPUP_BLOCKED'],['callback',{error:'invalid_client',error_description:'never-echo-this-token'},'AUTH_CONFIG'],['error_callback',{type:'unknown',message:'never-echo-this-token'},'AUTH_FAILED']]){
  const {access,calls}=harness(),pending=access.authorize();await ready();calls.clients[0][channel](value);await assert.rejects(pending,error=>error.code===code&&!error.message.includes('never-echo-this-token'));assert.equal(access.getAccess('owner-a'),null);
  const retry=access.authorize();await ready();calls.clients[1].callback(token());await retry;
 }
});

test('SDK loading, invalid clients and thrown popup initialization fail without revealing provider errors',async()=>{
 for(const sdk of [()=>{throw Error('sensitive-load-error')},()=>({}),()=>({initTokenClient(){throw Error('sensitive-init-error')}}),()=>({initTokenClient(){return {requestAccessToken(){throw Error('sensitive-popup-error')}}}})]){
  const {access}=harness({loadIdentity:sdk});await assert.rejects(access.authorize(),error=>error.code==='SDK_UNAVAILABLE'&&!/sensitive/.test(error.message));assert.equal(access.getAccess('owner-a'),null);
 }
 const {access,setOwner}=harness();setOwner(null);await assert.rejects(access.authorize(),error=>error.code==='AUTH_REQUIRED');
 assert.throws(()=>createDriveReadAccess({}),/配置无效/);
});
