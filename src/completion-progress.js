import {folderDestination,folderCreationRecord} from './folder-destination.js';
import {folderKey,folderName} from './folder-names.js';
import {summaryTypes} from './analysis-summary.js';
import {classifyName,driveFolder,DriveError} from './batch-source.js';

const folderMime='application/vnd.google-apps.folder',shortcutMime='application/vnd.google-apps.shortcut';
const emptyCounts=()=>Object.fromEntries(summaryTypes.map(type=>[type,0]));
const signature=(batchId,destination,folders)=>JSON.stringify([batchId,destination.key,folders.map(({key,name})=>[key,name])]);
const safeCount=value=>Number.isSafeInteger(value)&&value>=0;
const fail=message=>{throw new DriveError(message,'READ_FAILED')};

// A completion snapshot belongs to a destination and the exact current master
// names. Changing a requirement number does not make the read-only count stale.
export function completionRequest(batch){
 if(!batch?.id||!batch.sourceSummary?.analysis)throw Error('请先同步文件夹需求，再读取完成进度');
 const summary=batch.sourceSummary,analysis=summary.analysis;
 const list=analysis.folders?.length?analysis.folders:(analysis.groups||[]).map(group=>group.namingFolder||group);
 if(!Array.isArray(list)||!list.length)throw Error('尚无可统计的文件夹，请先同步文件夹需求');
 const destination=folderDestination(batch.saveAddress||summary.saveAddress),keys=new Set(),names=new Set();
 const folders=list.map(folder=>{
  const key=folderKey(folder),name=folderName(summary,folder).trim();
  if(keys.has(key)||names.has(name))throw Error('该批次文件夹名称重复，请先确认不同名称后统计');
  if(!name||name.length>150||/[\u0000-\u001f\u007f\u2028\u2029]/.test(name))throw Error('文件夹名称无效，请先修改后统计');
  if(destination.provider==='local'&&(/[\\/]/.test(name)||name==='.'||name==='..'))throw Error('本地文件夹名称不能包含路径分隔符');
  keys.add(key);names.add(name);
  const record=folderCreationRecord(batch,key);
  return {key,name,...(record?.id?{recordId:record.id}:{})};
 });
 return {batchId:batch.id,destination,folders,signature:signature(batch.id,destination,folders)};
}

export function assertCompletionRequest(request,batch){
 const current=completionRequest(batch);
 if(!request||request.batchId!==current.batchId||request.signature!==current.signature||request.signature!==signature(request.batchId,request.destination||{},request.folders||[])||request.destination?.provider!==current.destination.provider)throw Error('文件夹名单、名称或保存地址已变化，请重新读取完成进度');
 return current;
}

function checkedRequest(request,provider){
 if(!request||request.destination?.provider!==provider||!request.batchId||!Array.isArray(request.folders)||!request.folders.length)throw Error('完成进度读取请求无效');
 const expected=folderDestination(provider==='drive'?request.destination.url:request.destination.path);
 if(expected.key!==request.destination.key||request.signature!==signature(request.batchId,request.destination,request.folders)||new Set(request.folders.map(f=>f.key)).size!==request.folders.length||new Set(request.folders.map(f=>f.name)).size!==request.folders.length)throw Error('完成进度读取范围已变化，请重新统计');
 for(const folder of request.folders)if(typeof folder.key!=='string'||typeof folder.name!=='string'||!folder.name||/[\u0000-\u001f\u007f\u2028\u2029]/.test(folder.name))throw Error('完成进度文件夹清单无效');
 return expected;
}

function resultFor(name,folderId='',url='',missing=false){return {name,folderId,url,counts:emptyCounts(),total:0,otherImageCount:0,ignoredNonImages:0,ignoredShortcuts:0,missing}}
function countImage(result,name){
 const {type}=classifyName(name);
 if(summaryTypes.includes(type)){result.counts[type]++;result.total++}else result.otherImageCount++;
}
function finish(request,folders){return {version:1,signature:request.signature,destinationKey:request.destination.key,scannedAt:new Date().toISOString(),folders,complete:true}}

export async function scanDriveCompletion(request,token,{fetchImpl=fetch,onProgress=()=>{},signal,maxFiles=9000,maxFolders=1000}={}){
 const destination=checkedRequest(request,'drive');
 if(!token)throw new DriveError('需要授权读取保存地址中的 Drive 文件名和图片类型','AUTH_REQUIRED');
 const root=driveFolder(destination.url),folderOwners=new Map(),fileOwners=new Map();let readFiles=0,readFolders=0;
 async function get(path,params={},resourceKey=''){
  const url=new URL('https://www.googleapis.com/drive/v3/'+path);for(const [key,value] of Object.entries(params))url.searchParams.set(key,String(value));
  const headers={Authorization:'Bearer '+token};if(resourceKey)headers['X-Goog-Drive-Resource-Keys']=resourceKey;
  let response;try{response=await fetchImpl(url.href,{headers,signal:signal||AbortSignal.timeout(30000)})}catch(error){if(error.name==='AbortError')throw error;fail('读取保存地址失败，请检查网络后重试；本次进度未更新')}
  let data;try{data=await response.json()}catch{fail('Drive 返回了无效统计结果；本次进度未更新')}
  if(!response.ok){
   const reasons=(data?.error?.errors||[]).map(error=>error.reason),message=data?.error?.message||'';
   if(response.status===401||reasons.includes('insufficientPermissions')||/insufficient authentication scopes/i.test(message))throw new DriveError('Drive 只读授权已过期或权限不足，请重新授权后统计','AUTH_REQUIRED');
   if(reasons.some(reason=>['accessNotConfigured','SERVICE_DISABLED'].includes(reason)))throw new DriveError('当前 Google Cloud 项目尚未启用 Google Drive API','API_DISABLED');
   if(response.status===404||response.status===403&&!reasons.some(reason=>['rateLimitExceeded','userRateLimitExceeded','dailyLimitExceeded'].includes(reason)))throw new DriveError('所选 Google 账号无法读取保存目录，请再次点击“刷新完成进度”，选择有访问权限的账号','TARGET_ACCESS_REQUIRED');
   fail('无法完整读取保存地址，请确认当前账号有访问权限；本次进度未更新');
  }
  if(!data||typeof data!=='object')fail('Drive 返回了无效统计结果；本次进度未更新');
  return data;
 }
 function validFile(file,parentId){
  if(!file||!/^[-\w]+$/.test(file.id||'')||typeof file.name!=='string'||typeof file.mimeType!=='string'||!Array.isArray(file.parents)||!file.parents.includes(parentId))fail('Drive 文件归属信息不完整；本次进度未更新');
 }
 async function children(parent){
  const files=new Map(),pages=new Set();let pageToken='';
  do{
   const data=await get('files',{q:`'${parent.id}' in parents and trashed = false`,fields:'nextPageToken,incompleteSearch,files(id,name,mimeType,parents,trashed,resourceKey)',pageSize:1000,supportsAllDrives:true,includeItemsFromAllDrives:true,...(pageToken?{pageToken}:{})},parent.resourceKey?parent.id+'/'+parent.resourceKey:'');
   if(data.incompleteSearch||!Array.isArray(data.files))fail('Drive 返回了不完整的文件列表；本次进度未更新');
   for(const file of data.files){validFile(file,parent.id);if(!file.trashed)files.set(file.id,file)}
   if(data.nextPageToken!==undefined&&typeof data.nextPageToken!=='string')fail('Drive 分页信息无效；本次进度未更新');
   pageToken=data.nextPageToken||'';if(pageToken&&pages.has(pageToken))fail('Drive 分页异常；本次进度未更新');if(pageToken)pages.add(pageToken);
  }while(pageToken);
  return [...files.values()];
 }
 const meta=await get('files/'+root.id,{fields:'id,name,mimeType,trashed',supportsAllDrives:true},root.resourceKey?root.id+'/'+root.resourceKey:'');
 if(meta.id!==root.id||meta.mimeType!==folderMime||meta.trashed)fail('文件保存地址不是有效文件夹；本次进度未更新');
 const direct=await children({id:root.id,resourceKey:root.resourceKey}),folders={};
 for(const item of request.folders){
  const matches=direct.filter(file=>file.mimeType===folderMime&&file.name===item.name);
  if(matches.length>1)fail('保存地址下存在多个同名文件夹，请先确认：'+item.name);
  const match=matches[0],result=resultFor(item.name,match?.id||'',match?'https://drive.google.com/drive/folders/'+match.id:'',!match);folders[item.key]=result;
  if(match){
   const queue=[match];
   for(let index=0;index<queue.length;index++){
    const folder=queue[index],owner=folderOwners.get(folder.id);
    if(owner&&owner!==item.key)fail('同一子文件夹属于多个需求分组，请核对保存地址后重试');
    if(owner)continue;folderOwners.set(folder.id,item.key);if(++readFolders>maxFolders)fail('文件夹超过统计上限，请缩小范围后统计');
    for(const file of await children(folder)){
     if(file.mimeType===shortcutMime){result.ignoredShortcuts++;continue}
     if(file.mimeType===folderMime){queue.push(file);continue}
     const previous=fileOwners.get(file.id);if(previous&&previous!==item.key)fail('同一图片出现在多个需求分组，未重复计入完成进度');if(previous)continue;fileOwners.set(file.id,item.key);
     if(!file.mimeType.startsWith('image/')){result.ignoredNonImages++;continue}
     if(++readFiles>maxFiles)fail('图片超过统计上限，请缩小范围后统计');countImage(result,file.name);
    }
   }
  }
  onProgress({folders:Object.keys(folders).length,totalFolders:request.folders.length,files:readFiles,currentName:item.name});
 }
 return finish(request,folders);
}

const imageExtension=/\.(?:png|jpe?g|webp|gif|bmp|tiff?|avif|hei[cf]|svg|ico)$/i;
export async function scanLocalCompletion(request,parentHandle,{onProgress=()=>{},maxFiles=9000,maxFolders=1000}={}){
 const destination=checkedRequest(request,'local');
 if(parentHandle?.kind!=='directory'||parentHandle.name!==destination.parentName)throw Error('请选择与文件保存地址名称一致的本地目录');
 const folders={},seenFolders=new Set(),seenFiles=new Set();let readFiles=0,readFolders=0;
 for(const item of request.folders){
  if(/[\\/]/.test(item.name)||item.name==='.'||item.name==='..')throw Error('本地文件夹名称无效');
  let child;try{child=await parentHandle.getDirectoryHandle(item.name,{create:false})}catch(error){if(error.name!=='NotFoundError')throw error}
  const result=resultFor(item.name,'','',!child);folders[item.key]=result;
  if(child){
   if(child.kind!=='directory'||child.name!==item.name)throw Error('本地文件夹名称与需求名称不一致，请核对后统计');
   const queue=[child];
   for(let index=0;index<queue.length;index++){
    const folder=queue[index];if(seenFolders.has(folder))throw Error('本地目录重复，统计已停止');seenFolders.add(folder);if(++readFolders>maxFolders)throw Error('文件夹超过统计上限，请缩小范围');
    for await(const fileHandle of folder.values()){
     if(fileHandle.kind==='directory'){queue.push(fileHandle);continue}
     if(fileHandle.kind!=='file')throw Error('无法完整读取本地目录，本次进度未更新');
     if(seenFiles.has(fileHandle))throw Error('本地图片重复，统计已停止');seenFiles.add(fileHandle);
     const file=await fileHandle.getFile();
     if(!String(file.type||'').startsWith('image/')&&!((!file.type||file.type==='application/octet-stream')&&imageExtension.test(file.name||fileHandle.name))){result.ignoredNonImages++;continue}
     if(++readFiles>maxFiles)throw Error('图片超过统计上限，请缩小范围');countImage(result,file.name||fileHandle.name);
    }
   }
  }
  onProgress({folders:Object.keys(folders).length,totalFolders:request.folders.length,files:readFiles,currentName:item.name});
 }
 return finish(request,folders);
}

// Null means unscanned or stale, never a verified zero. Unknown filename types
// remain separately visible and do not inflate a category's completed count.
export function completionProgress(batch,folder){
 let request;try{request=completionRequest(batch)}catch{return null}
 const scan=batch.sourceSummary?.completionScan;
 if(scan?.version!==1||scan.complete!==true||scan.signature!==request.signature||scan.destinationKey!==request.destination.key||!scan.scannedAt||!scan.folders)return null;
 const selected=folder?request.folders.filter(item=>item.key===(typeof folder==='string'?folder:folderKey(folder.namingFolder||folder))):request.folders;
 if(!selected.length)return null;
 const aggregate={counts:emptyCounts(),total:0,otherImageCount:0,ignoredNonImages:0,ignoredShortcuts:0,missingFolders:0,scannedAt:scan.scannedAt};
 for(const item of selected){
  const value=scan.folders[item.key];
  if(!value||value.name!==item.name||!value.counts||summaryTypes.some(type=>!safeCount(value.counts[type]))||!safeCount(value.total)||!safeCount(value.otherImageCount)||summaryTypes.reduce((sum,type)=>sum+value.counts[type],0)!==value.total)return null;
  for(const type of summaryTypes)aggregate.counts[type]+=value.counts[type];
  aggregate.total+=value.total;aggregate.otherImageCount+=value.otherImageCount;aggregate.ignoredNonImages+=value.ignoredNonImages||0;aggregate.ignoredShortcuts+=value.ignoredShortcuts||0;if(value.missing)aggregate.missingFolders++;
  if(folder)Object.assign(aggregate,{name:value.name,folderId:value.folderId,url:value.url,missing:!!value.missing});
 }
 return {...aggregate,rawTotal:aggregate.total+aggregate.otherImageCount};
}
