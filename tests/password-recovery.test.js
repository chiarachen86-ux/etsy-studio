import test from 'node:test';
import assert from 'node:assert/strict';
import {createPasswordRecoveryState} from '../src/password-recovery.js';

const base='https://studio.invalid/',owner=id=>({user:{id}}),alice=owner('owner-a'),bob=owner('owner-b');
const link=fragment=>base+'#'+new URLSearchParams(fragment).toString();
const recoveryLink=link({type:'recovery',access_token:'access-placeholder',refresh_token:'refresh-placeholder'});

test('only an unambiguous recovery hash containing both token fields selects implicit flow',()=>{
 const complete=createPasswordRecoveryState(recoveryLink);assert.equal(complete.flowType,'implicit');assert.equal(complete.hasIntent(),true);assert.equal(complete.pending(),true);assert.equal(complete.active(alice),false);
 for(const href of [
  base,base+'?password_recovery=1',link({type:'recovery'}),link({type:'recovery',access_token:'access-placeholder'}),
  link({type:'recovery',refresh_token:'refresh-placeholder'}),link({type:'recovery',access_token:' ',refresh_token:'refresh-placeholder'}),
  link({type:'signup',access_token:'access-placeholder',refresh_token:'refresh-placeholder'}),
  recoveryLink+'&type=recovery',recoveryLink+'&access_token=another-placeholder',recoveryLink+'&refresh_token=another-placeholder'
 ])assert.equal(createPasswordRecoveryState(href).flowType,'pkce');
});

test('query flags and token-shaped URLs cannot validate a cached or newly signed-in owner',()=>{
 for(const href of [base+'?password_recovery=1',base+'?password_recovery=0&password_recovery=1',link({type:'recovery'}),recoveryLink,recoveryLink+'&type=signup']){
  const recovery=createPasswordRecoveryState(href);
  for(const event of ['INITIAL_SESSION','SIGNED_IN','TOKEN_REFRESHED','USER_UPDATED']){
   assert.equal(recovery.observe(event,alice),false);assert.equal(recovery.active(alice),false);assert.equal(recovery.active(bob),false);
  }
  assert.equal(recovery.hasIntent(),true);assert.equal(recovery.pending(),true);
 }
});

test('a verified recovery event binds one owner and survives same-owner initialization and updates',()=>{
 const recovery=createPasswordRecoveryState(recoveryLink);
 assert.equal(recovery.observe('SIGNED_IN',alice),false);
 assert.equal(recovery.observe('PASSWORD_RECOVERY',alice),true);assert.equal(recovery.pending(),false);assert.equal(recovery.active(alice),true);
 for(const event of ['INITIAL_SESSION','SIGNED_IN','TOKEN_REFRESHED','USER_UPDATED','PASSWORD_RECOVERY'])assert.equal(recovery.observe(event,alice),true);
 assert.equal(recovery.observe('INITIAL_SESSION',null),false);assert.equal(recovery.active(null),false);assert.equal(recovery.active(alice),true);
 assert.equal(recovery.hasIntent(),true);
});

test('a genuine SDK recovery event can establish intent even without an application query marker',()=>{
 const recovery=createPasswordRecoveryState(base);assert.equal(recovery.hasIntent(),false);assert.equal(recovery.pending(),false);
 assert.equal(recovery.observe('SIGNED_IN',alice),false);assert.equal(recovery.observe('PASSWORD_RECOVERY',alice),true);assert.equal(recovery.hasIntent(),true);assert.equal(recovery.active(alice),true);
});

test('missing or invalid recovery event owners never activate a password form',()=>{
 for(const session of [null,{},owner(null),owner(''),owner(' '),owner(123),owner('bad\nowner')]){
  const recovery=createPasswordRecoveryState(recoveryLink);assert.equal(recovery.observe('PASSWORD_RECOVERY',session),false);assert.equal(recovery.active(alice),false);assert.equal(recovery.pending(),true);
 }
});

test('a changed owner or signed-out event invalidates the attempt and cannot be undone by delayed events',()=>{
 for(const event of ['INITIAL_SESSION','SIGNED_IN','TOKEN_REFRESHED','USER_UPDATED','PASSWORD_RECOVERY','SIGNED_OUT','active-check']){
  const recovery=createPasswordRecoveryState(recoveryLink);recovery.observe('PASSWORD_RECOVERY',alice);
  if(event==='active-check')assert.equal(recovery.active(bob),false);else assert.equal(recovery.observe(event,event==='SIGNED_OUT'?null:bob),false);
  assert.equal(recovery.hasIntent(),false);assert.equal(recovery.pending(),false);assert.equal(recovery.active(alice),false);
  assert.equal(recovery.observe('PASSWORD_RECOVERY',alice),false);assert.equal(recovery.observe('PASSWORD_RECOVERY',bob),false);
 }
});

test('sign-out while waiting and explicit finish both clear intent and reject delayed recovery callbacks',()=>{
 for(const activated of [false,true])for(const action of ['finish','signout']){
  const recovery=createPasswordRecoveryState(recoveryLink);if(activated)recovery.observe('PASSWORD_RECOVERY',alice);
  if(action==='finish')recovery.finish();else recovery.observe('SIGNED_OUT',null);
  assert.equal(recovery.hasIntent(),false);assert.equal(recovery.pending(),false);assert.equal(recovery.active(alice),false);assert.equal(recovery.observe('PASSWORD_RECOVERY',alice),false);
 }
});

test('invalid URLs fail without returning or reflecting recovery credentials',()=>{
 for(const href of [null,{},'not a URL'])assert.throws(()=>createPasswordRecoveryState(href),error=>error instanceof TypeError&&error.message==='密码重置地址无效');
 const recovery=createPasswordRecoveryState(recoveryLink);
 assert.deepEqual(Object.keys(recovery).sort(),['active','finish','flowType','hasIntent','observe','pending']);
 assert.equal(JSON.stringify(recovery).includes('placeholder'),false);
});
