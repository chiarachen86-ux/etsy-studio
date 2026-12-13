import test from 'node:test';
import assert from 'node:assert/strict';
import {driveOAuthResumeState} from '../src/drive-oauth-resume.js';

const folder={kind:'folder-delete',batchId:'batch',key:'name:Cat',owner:'owner',attempt:'nonce',scope:'file',oauthAt:1000,at:900};
const completion={batchId:'batch',signature:'source snapshot',owner:'owner',attempt:'nonce',at:1000};
const access={owner:'owner',token:'memory-only-provider-token'};
const state=(extra={})=>driveOAuthResumeState({pending:folder,owner:'owner',callback:'nonce',now:2000,...extra});

test('valid folder and deletion callbacks wait for credentials without consuming their request',()=>{
 for(const kind of ['folder','delete']){
  const pending=Object.freeze({...folder}),before=JSON.stringify(pending);
  assert.equal(state({kind,pending}),'waiting');
  assert.equal(state({kind,pending,access}),'ready');
  assert.equal(JSON.stringify(pending),before);
  assert.equal(state({kind,pending,access:{owner:'other',token:access.token}}),'waiting');
 }
});

test('ordinary login, changed owner/nonce, expired callback and future timestamps are invalid even with a token',()=>{
 for(const extra of [
  {callback:null},{callback:''},{callback:'different'},{owner:'other'},
  {pending:null},{now:700001},{now:800},{kind:'unknown'},
  {pending:{...folder,scope:'unrequested'}},
  {pending:{...folder,oauthAt:3000}},
  {pending:{...folder,at:2000000}}
 ])assert.equal(state({access,...extra}),'invalid');
 assert.equal(driveOAuthResumeState(),'invalid');
 assert.equal(driveOAuthResumeState(null),'invalid');
});

test('completion callbacks use their own ten-minute nonce binding and do not require write scopes',()=>{
 const options={kind:'completion',pending:completion,owner:'owner',callback:'nonce',now:2000};
 assert.equal(driveOAuthResumeState(options),'waiting');
 assert.equal(driveOAuthResumeState({...options,access}),'ready');
 for(const extra of [{owner:'other'},{callback:undefined},{callback:'old'},{now:601001},{now:999},{pending:{...completion,at:undefined}}])assert.equal(driveOAuthResumeState({...options,access,...extra}),'invalid');
});

test('malformed credentials remain waiting and are never returned in the result',()=>{
 for(const token of [null,undefined,'',' ','provider token','\nbearer','bearer\u007f',{}])assert.equal(state({access:{owner:'owner',token}}),'waiting');
 const result=state({access});assert.equal(result,'ready');assert.equal(result.includes(access.token),false);
 assert.deepEqual(access,{owner:'owner',token:'memory-only-provider-token'});
});
