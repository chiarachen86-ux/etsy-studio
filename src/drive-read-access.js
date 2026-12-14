export const DRIVE_READ_SCOPE='https://www.googleapis.com/auth/drive.metadata.readonly';

const validText=value=>typeof value==='string'&&value.trim().length>0&&!/[\u0000-\u001f\u007f]/.test(value);
const failure=(code,message)=>Object.assign(new Error(message),{code});
const changed=()=>failure('AUTH_STALE','工作台账号或授权状态已变化，请重新连接 Google Drive');

function authorizationError(value){
 const type=typeof value==='string'?value:value?.type||value?.error;
 if(type==='popup_closed'||type==='access_denied')return failure('AUTH_CANCELLED','已取消 Google Drive 读取授权，可再次点击“刷新完成进度”');
 if(type==='popup_failed_to_open')return failure('POPUP_BLOCKED','Google 授权窗口被浏览器拦截，请允许弹窗后再次点击“刷新完成进度”');
 if(['invalid_client','unauthorized_client','invalid_request','invalid_scope','origin_mismatch','redirect_uri_mismatch'].includes(type))return failure('AUTH_CONFIG','Google Drive 授权配置尚未就绪，请更新工作台后重试');
 return failure('AUTH_FAILED','Google Drive 读取授权未完成，请再次点击“刷新完成进度”');
}

// Drive authorization is independent of the Supabase login. The chosen Drive
// account may differ, but its short-lived credential is bound to the workbench
// owner who requested it and is never written to browser or server storage.
export function createDriveReadAccess({clientId,loadIdentity,getOwner,now=Date.now}={}){
 if(!validText(clientId)||clientId.length>4096||/\s/.test(clientId)||typeof loadIdentity!=='function'||typeof getOwner!=='function'||typeof now!=='function')throw new TypeError('Google Drive 读取授权配置无效');
 let credential=null,pending=null,epoch=0;
 const ownerNow=()=>{try{const owner=getOwner();return validText(owner)?owner:null}catch{return null}};
 const timeNow=()=>{try{return now()}catch{return NaN}};
 const current=operation=>pending===operation&&operation.epoch===epoch&&ownerNow()===operation.owner;
 function reject(operation,error){
  if(operation.settled)return;
  operation.settled=true;if(pending===operation)pending=null;operation.reject(error);
 }
 function clear(){
  epoch++;credential=null;if(pending)reject(pending,changed());
 }
 function getAccess(owner){
  const currentOwner=ownerNow();
  if(credential&&credential.owner!==currentOwner)credential=null;
  if(!validText(owner)||owner!==currentOwner||credential?.owner!==owner)return null;
  const time=timeNow();
  if(!Number.isFinite(time)||time<credential.issuedAt||time>=credential.expiresAt){credential=null;return null}
  return {token:credential.token,owner:credential.owner,expiresAt:credential.expiresAt};
 }
 function authorize(){
  const owner=ownerNow();if(!owner)return Promise.reject(failure('AUTH_REQUIRED','请先登录工作台，再连接 Google Drive'));
  if(pending){if(current(pending))return pending.promise;clear()}
  const existing=getAccess(owner);if(existing)return Promise.resolve(existing);
  const operation={owner,epoch,settled:false};
  operation.promise=new Promise((resolve,rejectPromise)=>{operation.resolve=resolve;operation.reject=rejectPromise});pending=operation;
  const stale=()=>{if(current(operation))return false;reject(operation,changed());return true};
  Promise.resolve().then(()=>{if(stale())return null;return loadIdentity()}).then(oauth2=>{
   if(operation.settled||stale())return;
   if(typeof oauth2?.initTokenClient!=='function'){reject(operation,failure('SDK_UNAVAILABLE','Google 授权组件未就绪，请检查网络后再次点击“刷新完成进度”'));return}
   const client=oauth2.initTokenClient({
    client_id:clientId,scope:DRIVE_READ_SCOPE,include_granted_scopes:false,prompt:'select_account',
    callback:response=>{
     if(operation.settled||stale())return;
     if(response?.error){reject(operation,authorizationError(response.error));return}
     const token=response?.access_token,expires=response?.expires_in,scopes=typeof response?.scope==='string'?response.scope.trim().split(/\s+/):[];
     if(typeof token!=='string'||!token||token.length>10000||/[\u0000-\u0020\u007f]/.test(token)||typeof expires!=='number'||!Number.isFinite(expires)||expires<=0){reject(operation,failure('AUTH_RESPONSE','Google 未返回有效的读取授权，请重新连接 Google Drive'));return}
     let granted=scopes.includes(DRIVE_READ_SCOPE)&&!scopes.some(scope=>scope.startsWith('https://www.googleapis.com/auth/drive')&&scope!==DRIVE_READ_SCOPE);
     try{if(granted&&typeof oauth2.hasGrantedAllScopes==='function')granted=oauth2.hasGrantedAllScopes(response,DRIVE_READ_SCOPE)===true}catch{granted=false}
     if(!granted){reject(operation,failure('SCOPE_REQUIRED','未取得所需的 Drive 只读文件信息权限，请重新授权'));return}
     const issuedAt=timeNow(),expiresAt=issuedAt+Math.min(expires*1000,50*60*1000);
     if(!Number.isFinite(issuedAt)||!Number.isFinite(expiresAt)||expiresAt<=issuedAt){reject(operation,failure('AUTH_RESPONSE','Google 读取授权有效期无效，请重新连接 Google Drive'));return}
     if(stale())return;
     credential={token,owner,issuedAt,expiresAt};operation.settled=true;pending=null;
     operation.resolve({token,owner,expiresAt});
    },
    error_callback:error=>{if(!operation.settled&&!stale())reject(operation,authorizationError(error))}
   });
   if(typeof client?.requestAccessToken!=='function'){reject(operation,failure('SDK_UNAVAILABLE','Google 授权组件未就绪，请更新工作台后重试'));return}
   if(!stale())client.requestAccessToken({prompt:'select_account'});
  }).catch(()=>{if(!operation.settled&&!stale())reject(operation,failure('SDK_UNAVAILABLE','Google 授权组件加载或启动失败，请检查网络后再次点击“刷新完成进度”'))});
  return operation.promise;
 }
 return {authorize,getAccess,clear};
}
