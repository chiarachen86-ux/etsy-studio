import test from 'node:test';
import assert from 'node:assert/strict';
import {emailPasswordSignIn,sendPasswordReset,setWorkbenchPassword} from '../src/password-auth.js';

const email=' Example+Test@EXAMPLE.COM ',password=' fake existing password ',redirectTo='https://studio.invalid/?password_recovery=1';

test('password sign-in normalizes the email, preserves password bytes, and returns no Supabase credentials',async()=>{
 const calls=[],auth={async signInWithPassword(value){calls.push(value);return {data:{session:{access_token:'fake-session-token'},password:'fake-secret'},error:null}}};
 const result=await emailPasswordSignIn(auth,{email,password});
 assert.deepEqual(calls,[{email:'example+test@example.com',password}]);assert.deepEqual(result,{ok:true});
 assert.equal(JSON.stringify(result).includes('password'),false);assert.equal(JSON.stringify(result).includes('token'),false);
});

test('an existing nonempty short or whitespace password is passed to sign-in unchanged',async()=>{
 const calls=[],auth={async signInWithPassword(value){calls.push(value);return {error:null}}};
 for(const value of ['x','   '])await emailPasswordSignIn(auth,{email,password:value});
 assert.deepEqual(calls.map(value=>value.password),['x','   ']);
});

test('invalid email or missing password stops before contacting the authentication service',async()=>{
 let calls=0;const auth={async signInWithPassword(){calls++;return {error:null}}};
 for(const value of ['',null,'invalid','two@@example.com','example@test','example@\nexample.com'])await assert.rejects(emailPasswordSignIn(auth,{email:value,password}),error=>error.code==='INVALID_EMAIL');
 for(const value of ['',null,undefined,123])await assert.rejects(emailPasswordSignIn(auth,{email,password:value}),error=>error.code==='MISSING_PASSWORD');
 assert.equal(calls,0);
});

test('password reset sends only normalized email and the validated return address',async()=>{
 const calls=[],auth={async resetPasswordForEmail(...args){calls.push(args);return {data:{token:'fake-reset-token'},error:null}}};
 assert.deepEqual(await sendPasswordReset(auth,{email,redirectTo}),{ok:true});
 assert.deepEqual(calls,[['example+test@example.com',{redirectTo}]]);
});

test('an invalid reset address stops before a reset request',async()=>{
 let calls=0;const auth={async resetPasswordForEmail(){calls++;return {error:null}}};
 for(const value of ['',null,'javascript:alert(1)','https://user:password@studio.invalid/','https://studio.invalid/\n'])await assert.rejects(sendPasswordReset(auth,{email,redirectTo:value}),error=>error.code==='INVALID_REDIRECT');
 await assert.rejects(sendPasswordReset(auth,{email:'invalid',redirectTo}),error=>error.code==='INVALID_EMAIL');
 assert.equal(calls,0);
});

test('setting a password preserves its spaces and sends neither confirmation nor returned credentials',async()=>{
 const calls=[],auth={async updateUser(value){calls.push(value);return {data:{password:'fake-secret',token:'fake-token'},error:null}}};
 const value=' fake new password ';
 assert.deepEqual(await setWorkbenchPassword(auth,{password:value,confirmation:value}),{ok:true});
 assert.deepEqual(calls,[{password:value}]);
});

test('short passwords and mismatched confirmation stop before updating the account',async()=>{
 let calls=0;const auth={async updateUser(){calls++;return {error:null}}};
 await assert.rejects(setWorkbenchPassword(auth,{password:'short',confirmation:'short'}),error=>error.code==='PASSWORD_TOO_SHORT');
 await assert.rejects(setWorkbenchPassword(auth,{password:'fake-new-password',confirmation:'different-password'}),error=>error.code==='PASSWORD_MISMATCH');
 await assert.rejects(setWorkbenchPassword(auth,{password:'fake-new-password',confirmation:null}),error=>error.code==='PASSWORD_MISMATCH');
 await assert.rejects(setWorkbenchPassword(auth,{password:'',confirmation:''}),error=>error.code==='MISSING_PASSWORD');
 assert.equal(calls,0);
});

test('known Supabase failures become safe Chinese messages without exposing raw details',async()=>{
 const cases=[
  ['invalid_credentials','INVALID_CREDENTIALS',/邮箱或密码不正确/],
  ['email_not_confirmed','EMAIL_NOT_CONFIRMED',/邮箱尚未验证/],
  ['provider_disabled','PASSWORD_PROVIDER_DISABLED',/尚未启用邮箱密码登录/],
  ['email_provider_disabled','PASSWORD_PROVIDER_DISABLED',/尚未启用邮箱密码登录/],
  ['weak_password','WEAK_PASSWORD',/密码强度不足/],
  ['reauthentication_needed','REAUTHENTICATION_REQUIRED',/重新登录当前账号/],
  ['reauthentication_not_valid','REAUTHENTICATION_REQUIRED',/重新登录当前账号/]
 ];
 for(const [code,expected,label] of cases)for(const rejected of [false,true]){
  let calls=0;const raw=Object.assign(new Error('fake-password fake-token private-detail'),{code});
  const auth={async updateUser(){calls++;if(rejected)throw raw;return {error:raw}}};
  await assert.rejects(setWorkbenchPassword(auth,{password:'fake-new-password',confirmation:'fake-new-password'}),error=>{
   assert.notEqual(error,raw);assert.equal(error.code,expected);assert.match(error.message,label);assert.equal(error.cause,undefined);
   assert.equal(String(error).includes('fake-password'),false);assert.equal(String(error).includes('fake-token'),false);return true;
  });assert.equal(calls,1);
 }
});

test('message-only provider and recent-login failures receive the same safe translations',async()=>{
 for(const [message,expected] of [['Email logins are disabled','PASSWORD_PROVIDER_DISABLED'],['Recent login required, fake-token','REAUTHENTICATION_REQUIRED'],['Invalid login credentials, fake-password','INVALID_CREDENTIALS']]){
  await assert.rejects(emailPasswordSignIn({async signInWithPassword(){return {error:{message}}}},{email,password}),error=>error.code===expected&&!error.message.includes('fake-'));
 }
});

test('unknown rejection or malformed service response stops with an operation-specific message',async()=>{
 const raw=new Error('private fake-password fake-token');
 await assert.rejects(emailPasswordSignIn({async signInWithPassword(){throw raw}},{email,password}),error=>error.code==='PASSWORD_AUTH_FAILED'&&error.message==='登录未完成，请检查网络后重试');
 await assert.rejects(sendPasswordReset({async resetPasswordForEmail(){return {error:raw}}},{email,redirectTo}),error=>error.code==='PASSWORD_AUTH_FAILED'&&error.message==='重置邮件未发送，请检查网络后重试');
 for(const value of [null,{},[]])await assert.rejects(setWorkbenchPassword({async updateUser(){return value}},{password,confirmation:password}),error=>error.code==='PASSWORD_AUTH_FAILED');
 await assert.rejects(emailPasswordSignIn({}, {email,password}),error=>error.code==='AUTH_UNAVAILABLE');
});
