import {driveFolder} from './batch-source.js';

export const driveCreateScope='https://www.googleapis.com/auth/drive.file';
const folderMime='application/vnd.google-apps.folder';
const pendingIds=new Map(),inFlight=new Map();
export class FolderCreateError extends Error{
 constructor(message,code,details={}){super(message);this.name='FolderCreateError';this.code=code;Object.assign(this,details)}
}
const idPattern=/^[A-Za-z0-9_-]+$/;
const quoted=value=>String(value).replace(/\\/g,'\\\\').replace(/'/g,"\\'");

/** Create one folder in the explicitly supplied Drive parent, reusing same names.
 * A reserved Drive ID makes an uncertain network response safe to retry. Persist
 * error.folderId and pass it as existingId if a retry may survive a page reload.
 */
export function createDriveFolder(options={}){
 const {parentUrl,token,fetchImpl=fetch,signal,existingId}=options;
 let parsed;try{parsed=new URL(parentUrl)}catch{return Promise.reject(new FolderCreateError('请填写完整的 Google Drive 文件保存地址','INVALID_TARGET'))}
 if(parsed.username||parsed.password||!/^\/drive\/(?:u\/\d+\/)?folders\/[A-Za-z0-9_-]+\/?$/.test(parsed.pathname))return Promise.reject(new FolderCreateError('文件保存地址须为 Google Drive 文件夹链接','INVALID_TARGET'));
 let parent;try{parent=driveFolder(parentUrl)}catch{return Promise.reject(new FolderCreateError('文件保存地址须为 Google Drive 文件夹链接','INVALID_TARGET'))}
 const name=typeof options.name==='string'?options.name.trim():'';
 if(!name||name.length>150||/[\x00-\x1f\x7f\u2028\u2029]/.test(name))return Promise.reject(new FolderCreateError('文件夹名称需为 1–150 个字，不能换行或含控制字符','INVALID_NAME'));
 if(!token)return Promise.reject(new FolderCreateError('需要授权 Google Drive 建文件夹权限','AUTH_REQUIRED'));
 if(existingId&&!idPattern.test(existingId))return Promise.reject(new FolderCreateError('上次创建记录无效，请核对后重试','INVALID_ID'));
 const key=JSON.stringify([options.owner||'',parent.id,name]),flightKey=JSON.stringify([key,token]);if(inFlight.has(flightKey))return inFlight.get(flightKey);
 const operation=ensure();inFlight.set(flightKey,operation);operation.finally(()=>inFlight.delete(flightKey)).catch(()=>{});return operation;

 async function request(path,{params={},method='GET',body,allowMissing=false}={}){
  const url=new URL('https://www.googleapis.com/drive/v3/'+path);
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v));
  const headers={Authorization:'Bearer '+token};if(parent.resourceKey)headers['X-Goog-Drive-Resource-Keys']=parent.id+'/'+parent.resourceKey;
  if(body)headers['Content-Type']='application/json';
  let response;
  try{response=await fetchImpl(url.href,{method,headers,signal:signal||AbortSignal.timeout(30000),...(body?{body:JSON.stringify(body)}:{})})}
  catch{throw new FolderCreateError(method==='POST'?'创建请求结果尚未确认，请先检查后重试':'读取 Drive 失败，请检查网络后重试',method==='POST'?'UNCERTAIN':'READ_FAILED')}
  if(allowMissing&&response.status===404)return null;
  let data;try{data=await response.json()}catch{}
  if(!response.ok){
   const reasons=(data?.error?.errors||[]).map(e=>e.reason),message=data?.error?.message||'';
   if(response.status===401)throw new FolderCreateError('Google Drive 授权已过期，请按原权限重新登录后重试','AUTH_EXPIRED');
   if(reasons.includes('insufficientPermissions')||/insufficient authentication scopes/i.test(message))throw new FolderCreateError('Google Drive 缺少建文件夹权限，请授权后重试','AUTH_REQUIRED');
   if(reasons.includes('appNotAuthorizedToFile'))throw new FolderCreateError('当前应用尚未获准使用此保存文件夹，请通过 Google Drive 文件选择器选择并授权该目录后重试','TARGET_ACCESS_REQUIRED');
   if(reasons.some(reason=>['accessNotConfigured','SERVICE_DISABLED'].includes(reason)))throw new FolderCreateError('当前 Google Cloud 项目尚未启用 Google Drive API','API_DISABLED');
   if(response.status===429||reasons.some(reason=>['rateLimitExceeded','userRateLimitExceeded'].includes(reason)))throw new FolderCreateError('Drive 请求过于频繁，请稍后重试','RATE_LIMIT');
   if(response.status===409)throw new FolderCreateError('创建记录已存在，正在核对结果','ALREADY_EXISTS');
   if(method==='POST'&&response.status>=500)throw new FolderCreateError('创建结果尚未确认，请先核对目标文件夹','UNCERTAIN');
   if(response.status===403)throw new FolderCreateError('当前 Google 账号无权在保存地址中新建文件夹','WRITE_FORBIDDEN');
   if(response.status===404)throw new FolderCreateError('找不到文件保存地址，或当前账号没有访问权限','NOT_FOUND');
   throw new FolderCreateError('Drive 操作未完成，请检查权限或网络后重试',method==='POST'?'WRITE_FAILED':'READ_FAILED');
  }
  if(!data||typeof data!=='object')throw new FolderCreateError(method==='POST'?'创建结果尚未确认，请先核对目标文件夹':'Drive 返回了无效结果',method==='POST'?'UNCERTAIN':'READ_FAILED');
  return data;
 }
 function verified(file,created,extra={}){
  if(!file||!idPattern.test(file.id||'')||file.mimeType!==folderMime||file.name!==name||file.trashed||!Array.isArray(file.parents)||!file.parents.includes(parent.id))throw new FolderCreateError('返回的文件夹名称或保存位置不一致，未确认创建结果','TARGET_MISMATCH',{folderId:file?.id});
  return {id:file.id,name:file.name,url:'https://drive.google.com/drive/folders/'+file.id,parentId:parent.id,created,...extra};
 }
 async function exactChildren(){
  const found=new Map(),seenPages=new Set();let pageToken='';
  do{
   const result=await request('files',{params:{q:`'${quoted(parent.id)}' in parents and trashed = false and mimeType = '${folderMime}' and name = '${quoted(name)}'`,fields:'nextPageToken,incompleteSearch,files(id,name,mimeType,parents,trashed)',pageSize:1000,supportsAllDrives:true,includeItemsFromAllDrives:true,...(pageToken?{pageToken}:{})}});
   if(result.incompleteSearch||!Array.isArray(result.files))throw new FolderCreateError('Drive 返回的文件夹列表不完整，本次未继续创建','READ_FAILED');
   for(const file of result.files)if(file.name===name&&file.mimeType===folderMime&&!file.trashed){verified(file,false);found.set(file.id,file)}
   pageToken=result.nextPageToken||'';
   if(pageToken&&seenPages.has(pageToken))throw new FolderCreateError('Drive 分页异常，本次未继续创建','READ_FAILED');if(pageToken)seenPages.add(pageToken);
  }while(pageToken);
  if(found.size>1)throw new FolderCreateError('保存地址下已有多个同名文件夹，请先确认要使用哪一个','AMBIGUOUS');
  return [...found.values()][0]||null;
 }
 function getFolder(id){return request('files/'+encodeURIComponent(id),{params:{fields:'id,name,mimeType,parents,trashed',supportsAllDrives:true},allowMissing:true})}
 async function recover(id){
  try{
   const file=await getFolder(id);if(file){const result=verified(file,false,{recovered:true});pendingIds.delete(key);return result}
   const same=await exactChildren();if(same&&same.id===id){const result=verified(same,false,{recovered:true});pendingIds.delete(key);return result}
  }catch(error){if(error.code==='TARGET_MISMATCH'||error.code==='AMBIGUOUS')throw error}
  throw new FolderCreateError('创建结果尚未确认；已保留创建编号，请检查目标目录后重试，勿重复新建','UNCERTAIN',{folderId:id});
 }
 async function ensure(){
  const meta=await request('files/'+parent.id,{params:{fields:'id,name,mimeType,trashed,capabilities(canAddChildren)',supportsAllDrives:true}});
  if(meta.id!==parent.id||meta.mimeType!==folderMime||meta.trashed)throw new FolderCreateError('文件保存地址不是有效文件夹','INVALID_TARGET');
  const same=await exactChildren();let reserved=existingId||pendingIds.get(key);
  if(same){
   if(reserved&&same.id!==reserved)throw new FolderCreateError('发现同名目录，但上次创建编号仍需核对；本次未重复创建','UNCERTAIN',{folderId:reserved});
   pendingIds.delete(key);return verified(same,false);
  }
  if(meta.capabilities?.canAddChildren!==true)throw new FolderCreateError('当前 Google 账号无法在文件保存地址中创建文件夹，请选择可写目录','PARENT_READ_ONLY');
  if(reserved){const previous=await getFolder(reserved);if(previous){const result=verified(previous,false,{recovered:true});pendingIds.delete(key);return result}}
  if(!reserved){const ids=await request('files/generateIds',{params:{count:1,space:'drive',type:'files'}});reserved=ids.ids?.[0];if(!idPattern.test(reserved||''))throw new FolderCreateError('无法取得创建编号，本次未创建文件夹','READ_FAILED')}
  pendingIds.set(key,reserved);
  try{
   const created=await request('files',{method:'POST',params:{fields:'id',supportsAllDrives:true},body:{id:reserved,name,mimeType:folderMime,parents:[parent.id]}});
   if(created.id!==reserved)throw new FolderCreateError('创建结果尚未确认','UNCERTAIN');
   const readback=await getFolder(reserved);if(!readback)throw new FolderCreateError('新建目录尚未读回','UNCERTAIN');
   const result=verified(readback,true);pendingIds.delete(key);return result;
  }catch(error){
   if(error.code==='UNCERTAIN'||error.code==='ALREADY_EXISTS'||error.code==='READ_FAILED')return recover(reserved);
   if(!error.folderId)error.folderId=reserved;throw error;
  }
 }
}
