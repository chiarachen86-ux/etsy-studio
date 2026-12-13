import {APP_VERSION} from './release.js';
const folderMime='application/vnd.google-apps.folder';
const idPattern=/^[A-Za-z0-9_-]+$/;
const fields='id,name,mimeType,parents,trashed,capabilities(canTrash)';
const inFlight=new Map();
const quoted=value=>String(value).replace(/\\/g,'\\\\').replace(/'/g,"\\'");

export class FolderDeleteError extends Error{
 constructor(message,code,details={}){super(message);this.name='FolderDeleteError';this.code=code;Object.assign(this,details)}
}

function context(options,{requireId=false}={}){
 let url;try{url=new URL(options.parentUrl)}catch{throw new FolderDeleteError('请填写完整的 Google Drive 文件保存地址','MISMATCH')}
 const match=url.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]+)\/?$/);
 if(url.origin!=='https://drive.google.com'||url.username||url.password||!match)throw new FolderDeleteError('文件保存地址须为 Google Drive 文件夹链接','MISMATCH');
 const parentId=match[1],folderId=options.folderId||'',name=typeof options.expectedName==='string'?options.expectedName.trim():'';
 if(requireId&&!folderId||folderId&&!idPattern.test(folderId)||folderId===parentId)throw new FolderDeleteError('要移入回收站的文件夹编号无效，不能删除保存根目录','MISMATCH');
 if(!name||name.length>150||/[\u0000-\u001f\u007f\u2028\u2029]/.test(name))throw new FolderDeleteError('请先核对要删除的文件夹名称','MISMATCH');
 if(!options.token)throw new FolderDeleteError('需要授权 Google Drive 文件夹移入回收站权限','AUTH_REQUIRED');
 return {parentId,folderId,name,resourceKey:url.searchParams.get('resourcekey')||'',token:options.token,fetchImpl:options.fetchImpl||fetch,signal:options.signal};
}

function client(ctx){
 // Keep native fetch detached from our context object: Web API receiver
 // checks reject ctx.fetchImpl(...) as an Illegal invocation in browsers.
 const fetchImpl=ctx.fetchImpl;
 async function request(path,{params={},method='GET',body}={}){
  const url=new URL('https://www.googleapis.com/drive/v3/'+path);
  for(const [key,value] of Object.entries(params))url.searchParams.set(key,String(value));
  const headers={Authorization:'Bearer '+ctx.token};
  if(ctx.resourceKey)headers['X-Goog-Drive-Resource-Keys']=ctx.parentId+'/'+ctx.resourceKey;
  if(body)headers['Content-Type']='application/json';
  let response;
  try{response=await fetchImpl(url.href,{method,headers,signal:ctx.signal||AbortSignal.timeout(30000),...(body?{body:JSON.stringify(body)}:{})})}
  catch(error){
   const reason=/Illegal invocation|incompatible receiver/i.test(String(error?.message||''))?'BROWSER_CALL':error?.name==='TimeoutError'?'TIMEOUT':error?.name==='AbortError'?'ABORTED':'NETWORK';
   const label={BROWSER_CALL:'浏览器调用异常',TIMEOUT:'连接超时',ABORTED:'请求已取消',NETWORK:'网络连接失败'}[reason];
   throw new FolderDeleteError(method==='PATCH'?'移入回收站的结果待核对，请先检查后重试':'读取 Drive 文件夹失败（'+label+'，工作台 v'+APP_VERSION+'），请检查后重试',method==='PATCH'?'UNCERTAIN':'READ_FAILED',{folderId:ctx.folderId||undefined,reason});
  }
  let data;try{data=await response.json()}catch{}
  if(!response.ok){
   const reasons=(data?.error?.errors||[]).map(error=>error.reason),message=data?.error?.message||'';
   if(response.status===401)throw new FolderDeleteError('Google Drive 授权已过期，请按原权限重新授权后重试','AUTH_EXPIRED');
   if(reasons.includes('insufficientPermissions')||/insufficient authentication scopes/i.test(message))throw new FolderDeleteError('Google Drive 缺少文件夹移入回收站权限，请授权后重试','AUTH_REQUIRED');
   if(reasons.includes('appNotAuthorizedToFile'))throw new FolderDeleteError('当前应用尚未获准管理这个文件夹，请先授权该目标后重试','TARGET_ACCESS_REQUIRED');
   if(response.status===404)throw new FolderDeleteError('找不到这个文件夹，或当前账号没有访问权限；未确认删除','NOT_FOUND',{folderId:ctx.folderId||undefined});
   if(response.status===403)throw new FolderDeleteError('当前 Google 账号无权将这个文件夹移入回收站','FORBIDDEN');
   if(method==='PATCH'&&(response.status>=500||response.status===408))throw new FolderDeleteError('移入回收站的结果待核对，请先检查后重试','UNCERTAIN',{folderId:ctx.folderId});
   throw new FolderDeleteError('Google Drive 操作未完成，请检查后重试','READ_FAILED');
  }
  if(!data||typeof data!=='object'||Array.isArray(data))throw new FolderDeleteError(method==='PATCH'?'移入回收站的结果待核对':'Drive 返回了无效的文件夹信息',method==='PATCH'?'UNCERTAIN':'READ_FAILED',{folderId:ctx.folderId||undefined});
  return data;
 }
 async function verifyParent(){
  const parent=await request('files/'+ctx.parentId,{params:{fields:'id,name,mimeType,trashed',supportsAllDrives:true}});
  if(parent.id!==ctx.parentId||parent.mimeType!==folderMime||parent.trashed!==false)throw new FolderDeleteError('文件保存地址不是有效的当前文件夹，本次未删除','MISMATCH');
 }
 function verified(file,id){
  if(!file||!idPattern.test(file.id||'')||file.id===ctx.parentId||id&&file.id!==id||file.mimeType!==folderMime||file.name!==ctx.name||typeof file.trashed!=='boolean'||!Array.isArray(file.parents)||!file.parents.includes(ctx.parentId))throw new FolderDeleteError('文件夹编号、名称或保存位置不一致，本次未确认删除','MISMATCH',{folderId:id||file?.id});
  return {id:file.id,name:file.name,parentId:ctx.parentId,url:'https://drive.google.com/drive/folders/'+file.id,trashed:file.trashed,canTrash:file.capabilities?.canTrash===true,missing:false};
 }
 async function getFolder(id){return verified(await request('files/'+encodeURIComponent(id),{params:{fields,supportsAllDrives:true}}),id)}
 async function exactChild(){
  const found=new Map(),pages=new Set();let pageToken='';
  do{
   const data=await request('files',{params:{q:`'${quoted(ctx.parentId)}' in parents and trashed = false and mimeType = '${folderMime}' and name = '${quoted(ctx.name)}'`,fields:'nextPageToken,incompleteSearch,files('+fields+')',pageSize:1000,supportsAllDrives:true,includeItemsFromAllDrives:true,...(pageToken?{pageToken}:{})}});
   if(data.incompleteSearch||!Array.isArray(data.files))throw new FolderDeleteError('Drive 返回的文件夹列表不完整，本次未删除','READ_FAILED');
   for(const file of data.files){const value=verified(file);if(!value.trashed)found.set(value.id,value)}
   if(data.nextPageToken!==undefined&&typeof data.nextPageToken!=='string')throw new FolderDeleteError('Drive 分页信息无效，本次未删除','READ_FAILED');
   pageToken=data.nextPageToken||'';
   if(pageToken&&pages.has(pageToken))throw new FolderDeleteError('Drive 分页异常，本次未删除','READ_FAILED');if(pageToken)pages.add(pageToken);
  }while(pageToken);
  if(found.size>1)throw new FolderDeleteError('保存地址下存在多个同名文件夹，请先确认具体目录','AMBIGUOUS');
  const match=[...found.values()][0];
  return match?getFolder(match.id):{id:'',name:ctx.name,parentId:ctx.parentId,url:'',trashed:false,canTrash:false,missing:true};
 }
 return {request,verifyParent,getFolder,exactChild};
}

/** Resolve only an exact direct child. A registered ID which cannot be read is
 * not treated as a missing directory and is never replaced with a name match. */
export async function resolveDriveFolderDeletion(options={}){
 const ctx=context(options),api=client(ctx);await api.verifyParent();
 return ctx.folderId?api.getFolder(ctx.folderId):api.exactChild();
}

/** Recoverable Drive trash only. This module deliberately has no DELETE call.
 * If the PATCH response is lost, read back that same ID before reporting success.
 * An uncertain result never triggers another write inside the same operation. */
export async function trashDriveFolder(options={}){
 const ctx=context(options,{requireId:true}),key=JSON.stringify([ctx.parentId,ctx.folderId,ctx.name,ctx.token]);
 if(inFlight.has(key))return inFlight.get(key);
 const operation=perform();inFlight.set(key,operation);
 try{return await operation}finally{if(inFlight.get(key)===operation)inFlight.delete(key)}
 async function perform(){
  const api=client(ctx);await api.verifyParent();const before=await api.getFolder(ctx.folderId);
  if(before.trashed)return {...before,alreadyTrashed:true,recovered:false};
  if(!before.canTrash)throw new FolderDeleteError('当前 Google 账号不能将此文件夹移入回收站，本次未删除','FORBIDDEN',{folderId:ctx.folderId});
  try{
   const patched=await api.request('files/'+ctx.folderId,{method:'PATCH',params:{fields:'id,name,mimeType,parents,trashed',supportsAllDrives:true},body:{trashed:true}});
   if(patched.id!==ctx.folderId)throw new FolderDeleteError('Drive 返回的移入回收站目标不一致，请先检查','MISMATCH',{folderId:ctx.folderId});
  }catch(error){
   if(error.code!=='UNCERTAIN')throw error;
   try{const actual=await api.getFolder(ctx.folderId);if(actual.trashed)return {...actual,alreadyTrashed:false,recovered:true}}catch(readError){if(readError.code==='MISMATCH')throw readError}
   throw new FolderDeleteError('移入回收站的结果尚未确认；请检查该目录后重试，勿操作其他同名目录','UNCERTAIN',{folderId:ctx.folderId});
  }
  try{
   const actual=await api.getFolder(ctx.folderId);
   if(actual.trashed)return {...actual,alreadyTrashed:false,recovered:false};
  }catch(error){if(error.code==='MISMATCH')throw error}
  throw new FolderDeleteError('移入回收站的结果尚未确认；请检查该目录后重试','UNCERTAIN',{folderId:ctx.folderId});
 }
}
