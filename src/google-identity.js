const SDK_URL='https://accounts.google.com/gsi/client';
const sdkError=(message,code)=>Object.assign(new Error(message),{code});
function readyApi(windowRef){
 const api=windowRef?.google?.accounts?.oauth2;
 return typeof api?.initTokenClient==='function'?api:null;
}

// Loading the official SDK is preparation only. It never opens a popup,
// requests a token, changes the workbench session or writes credentials.
export function createGoogleIdentityLoader({windowRef=globalThis.window,documentRef=globalThis.document,timeoutMs=10000,setTimeoutFn=globalThis.setTimeout,clearTimeoutFn=globalThis.clearTimeout}={}){
 if(!Number.isFinite(timeoutMs)||timeoutMs<=0||typeof setTimeoutFn!=='function'||typeof clearTimeoutFn!=='function')throw new TypeError('Google 授权组件配置无效');
 let pending=null;
 return function load(){
  const ready=readyApi(windowRef);if(ready)return Promise.resolve(ready);
  if(pending)return pending.promise;
  let resolve,reject;
  const attempt={done:false,script:null,timer:null,promise:new Promise((yes,no)=>{resolve=yes;reject=no})};pending=attempt;
  function finish(error){
   if(attempt.done)return;attempt.done=true;
   if(attempt.timer!==null)clearTimeoutFn(attempt.timer);
   if(attempt.script){attempt.script.onload=null;attempt.script.onerror=null;if(error)attempt.script.remove()}
   if(pending===attempt)pending=null;
   error?reject(error):resolve(readyApi(windowRef));
  }
  try{
   const parent=documentRef?.head||documentRef?.body||documentRef?.documentElement;
   if(!windowRef||typeof documentRef?.createElement!=='function'||typeof parent?.appendChild!=='function')throw sdkError('当前环境无法加载 Google 授权组件，请在浏览器中重试','GIS_UNAVAILABLE');
   const script=documentRef.createElement('script');attempt.script=script;script.src=SDK_URL;script.async=true;script.defer=true;
   script.onload=()=>finish(readyApi(windowRef)?null:sdkError('Google 授权组件尚未就绪，请重试','GIS_LOAD_FAILED'));
   script.onerror=()=>finish(sdkError('Google 授权组件加载失败，请检查网络后重试','GIS_LOAD_FAILED'));
   attempt.timer=setTimeoutFn(()=>finish(sdkError('Google 授权组件加载超时，请检查网络后重试','GIS_LOAD_TIMEOUT')),timeoutMs);
   parent.appendChild(script);
  }catch(error){finish(error?.code==='GIS_UNAVAILABLE'?error:sdkError('Google 授权组件加载失败，请检查网络后重试','GIS_LOAD_FAILED'))}
  return attempt.promise;
 };
}

let defaultLoader;
export function loadGoogleIdentity(){
 defaultLoader??=createGoogleIdentityLoader();
 return defaultLoader();
}
