import test from 'node:test';
import assert from 'node:assert/strict';
import {createGoogleIdentityLoader,loadGoogleIdentity} from '../src/google-identity.js';

function fixture({appendError=false}={}){
 const scripts=[],timers=new Map(),windowRef={},foreign={name:'unrelated script'},children=[foreign];let sequence=0,tokenCalls=0;
 const api={initTokenClient(){tokenCalls++;throw Error('preloading must not initialize authorization')}};
 const parent={appendChild(script){if(appendError)throw Error('private underlying browser detail');children.push(script);script.parent=this;return script}};
 const documentRef={head:parent,createElement(tag){assert.equal(tag,'script');const script={remove(){this.removed=true;const index=children.indexOf(this);if(index>=0)children.splice(index,1)}};scripts.push(script);return script}};
 const load=createGoogleIdentityLoader({windowRef,documentRef,timeoutMs:25,setTimeoutFn(callback,delay){assert.equal(delay,25);const id=++sequence;timers.set(id,callback);return id},clearTimeoutFn(id){timers.delete(id)}});
 function ready(){windowRef.google={accounts:{oauth2:api}};return api}
 return {load,windowRef,documentRef,api,ready,scripts,timers,children,foreign,get tokenCalls(){return tokenCalls}};
}

test('a prepared SDK returns immediately without a script, timer or authorization request',async()=>{
 const f=fixture();f.ready();assert.equal(await f.load(),f.api);assert.equal(f.scripts.length,0);assert.equal(f.timers.size,0);assert.equal(f.tokenCalls,0);
});

test('concurrent SDK loads share one promise and load only the official script',async()=>{
 const f=fixture(),first=f.load(),second=f.load();assert.equal(first,second);assert.equal(f.scripts.length,1);
 const script=f.scripts[0];assert.equal(script.src,'https://accounts.google.com/gsi/client');assert.equal(script.async,true);assert.equal(script.defer,true);
 f.ready();script.onload();assert.equal(await first,f.api);assert.equal(await second,f.api);assert.equal(f.timers.size,0);assert.equal(script.onload,null);assert.equal(script.onerror,null);assert.ok(f.children.includes(script));
 assert.equal(await f.load(),f.api);assert.equal(f.scripts.length,1);assert.equal(f.tokenCalls,0);
});

test('a script failure removes only its own node and a subsequent call can retry',async()=>{
 const f=fixture(),first=f.load(),script=f.scripts[0];script.onerror({message:'access_token=private-test-value'});
 await assert.rejects(first,error=>error.code==='GIS_LOAD_FAILED'&&error.message==='Google 授权组件加载失败，请检查网络后重试');
 assert.equal(script.removed,true);assert.ok(f.children.includes(f.foreign));assert.equal(f.timers.size,0);
 const next=f.load();assert.notEqual(next,first);assert.equal(f.scripts.length,2);f.ready();f.scripts[1].onload();assert.equal(await next,f.api);
});

test('a timeout is retryable and a late callback cannot settle a newer attempt',async()=>{
 const f=fixture(),first=f.load(),oldScript=f.scripts[0],oldOnLoad=oldScript.onload;
 [...f.timers.values()][0]();await assert.rejects(first,error=>error.code==='GIS_LOAD_TIMEOUT');assert.equal(oldScript.removed,true);assert.equal(f.timers.size,0);
 const next=f.load();let settled=false;next.then(()=>settled=true);f.ready();oldOnLoad();await Promise.resolve();assert.equal(settled,false);
 f.scripts[1].onload();assert.equal(await next,f.api);assert.equal(f.tokenCalls,0);
});

test('a loaded script without the required API rejects safely and can be replaced',async()=>{
 const f=fixture(),first=f.load();f.windowRef.google={accounts:{oauth2:{}}};f.scripts[0].onload();
 await assert.rejects(first,error=>error.code==='GIS_LOAD_FAILED'&&error.message==='Google 授权组件尚未就绪，请重试');
 assert.equal(f.scripts[0].removed,true);const next=f.load();f.ready();f.scripts[1].onload();assert.equal(await next,f.api);
});

test('DOM insertion errors do not leak browser details and missing environments fail without a script',async()=>{
 const f=fixture({appendError:true});await assert.rejects(f.load(),error=>error.code==='GIS_LOAD_FAILED'&&!error.message.includes('private'));assert.equal(f.scripts[0].removed,true);assert.equal(f.timers.size,0);assert.deepEqual(f.children,[f.foreign]);
 const load=createGoogleIdentityLoader({windowRef:{},documentRef:{},setTimeoutFn(){assert.fail('no timer without a document')},clearTimeoutFn(){}});
 await assert.rejects(load(),error=>error.code==='GIS_UNAVAILABLE');
});

test('the public loader also coalesces concurrent requests and preheating never authorizes',async()=>{
 const previous={window:globalThis.window,document:globalThis.document},f=fixture();globalThis.window=f.windowRef;globalThis.document=f.documentRef;
 try{const first=loadGoogleIdentity(),second=loadGoogleIdentity();assert.equal(first,second);assert.equal(f.scripts.length,1);f.ready();f.scripts[0].onload();assert.equal(await first,f.api);assert.equal(await loadGoogleIdentity(),f.api);assert.equal(f.tokenCalls,0)}finally{globalThis.window=previous.window;globalThis.document=previous.document}
});
