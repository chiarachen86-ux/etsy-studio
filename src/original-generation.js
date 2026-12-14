import {canonicalTarget} from '../extension/core.js';
import {folderDestination,folderCreationRecord} from './folder-destination.js';
import {folderKey,folderName} from './folder-names.js';
import {originalRequirement} from './original-requirement.js';
import {completionProgress} from './completion-progress.js';

const idPattern=/^[A-Za-z0-9_-]+$/;
const control=/[\u0000-\u001f\u007f\u2028\u2029]/;
const scopes=new Set(['pilot','all','remaining','selected']);

// Conversation URLs are private batch settings; do not embed an account's
// conversation ID in the publicly served workbench source.
export function originalGenerationTarget(batch={}){
 const value=batch.originalGenerationTarget??batch.sourceSummary?.originalGenerationTarget??'';
 if(typeof value!=='string'||!value.trim())throw Error('尚未配置固定原图制作对话，请重新打开配置入口');
 try{return canonicalTarget(value.trim())}catch{throw Error('原图制作 GPT 对话链接须为 chatgpt.com 中已有对话的完整链接')}
}

function driveLink(value,label){
 if(typeof value!=='string'||value.length>4096||control.test(value))throw Error(label+'须为完整的 Google Drive 文件夹链接');
 let url;try{url=new URL(value.trim())}catch{throw Error(label+'须为完整的 Google Drive 文件夹链接')}
 const match=url.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]+)\/?$/);
 if(url.origin!=='https://drive.google.com'||url.username||url.password||!match)throw Error(label+'须为完整的 Google Drive 文件夹链接');
 const canonical=new URL('https://drive.google.com/drive/folders/'+match[1]);
 const resourceKey=url.searchParams.get('resourcekey');if(resourceKey)canonical.searchParams.set('resourcekey',resourceKey);
 return {id:match[1],url:canonical.href};
}

// Only the app's complete, currently bound Drive scan can supply directories
// created outside the app. GPT text or a partial per-folder count is not proof.
function scannedDirectories(batch,folders,parent,template){
 const scan=batch.sourceSummary?.completionScan,scannedAt=typeof scan?.scannedAt==='string'?Date.parse(scan.scannedAt):NaN;
 if(!Number.isFinite(scannedAt)||new Date(scannedAt).toISOString()!==scan.scannedAt||scannedAt>Date.now()||!completionProgress(batch))return null;
 const found=new Map(),ids=new Set();
 for(const folder of folders){
  const result=completionProgress(batch,folder.key);if(!result)return null;
  if(result.missing===true)continue;
  if(result.missing!==false||result.name!==folder.name||!idPattern.test(result.folderId||''))return null;
  let child;try{child=driveLink(result.url,'已统计文件夹地址')}catch{return null}
  if(child.id!==result.folderId||['root','appDataFolder',parent.id,template.id].includes(child.id)||ids.has(child.id))return null;
  ids.add(child.id);found.set(folder.key,child);
 }
 return found;
}

function masterFolders(batch){
 const analysis=batch?.sourceSummary?.analysis;
 if(!analysis)throw Error('请先同步文件夹需求，再制作原图');
 const list=analysis.folders?.length?analysis.folders:(analysis.groups||[]).map(group=>group.namingFolder||group);
 if(!Array.isArray(list)||!list.length||list.length>200)throw Error('尚无完整的文件夹需求清单，请先同步需求');
 const keys=new Set(),names=new Set();
 return list.map(folder=>{
  const key=folderKey(folder),name=folderName(batch.sourceSummary,folder).trim(),nameKey=name.normalize('NFKC').replace(/\s+/g,' ').toLowerCase();
  if(!key||!name||name.length>150||control.test(name))throw Error('文件夹名称无效，请先修改并确认');
  if(keys.has(key)||names.has(nameKey))throw Error('文件夹需求中存在重复名称，请先确认不同名称');
  keys.add(key);names.add(nameKey);return {key,name};
 });
}

function selectedFolders(folders,options){
 const scope=options.scope??'pilot';if(!scopes.has(scope))throw Error('原图制作范围无效');
 if(options.keys!==undefined&&options.folderKey!==undefined)throw Error('请只使用一种原图文件夹选择方式');
 const requested=options.keys??(options.folderKey!==undefined?[options.folderKey]:undefined);
 let selected;
 if(requested!==undefined){
  if(!Array.isArray(requested)||!requested.length||requested.some(key=>typeof key!=='string')||new Set(requested).size!==requested.length)throw Error('请选择有效且不重复的原图制作文件夹');
  const keys=new Set(requested);selected=folders.filter(folder=>keys.has(folder.key));
  if(selected.length!==requested.length)throw Error('选择的文件夹已变化，请刷新后重新选择');
 }else{
  if(scope==='selected')throw Error('请先选择要制作原图的文件夹');
  selected=scope==='remaining'?folders.slice(1):folders;
 }
 if(scope==='pilot')selected=selected.slice(0,1);
 if(!selected.length)throw Error('当前范围没有可制作原图的文件夹');
 return {scope,selected};
}

const comparable=request=>({version:request.version,kind:request.kind,batchId:request.batchId,batchName:request.batchName,templateUrl:request.templateUrl,originalRequirement:request.originalRequirement,saveAddress:request.saveAddress,target:request.target,scope:request.scope,destination:request.destination,items:request.items?.map(item=>({key:item.key,name:item.name,breed:item.breed,destinationUrl:item.destinationUrl}))});

/** Snapshot one explicitly selected generation job without doing any writes.
 * A pilot is one breed's first template image. Other scopes describe selection,
 * not an assertion that prior messages have completed image creation/uploads.
 */
export function originalGenerationRequest(batch,options={}){
 if(!batch?.id||typeof batch.id!=='string'||batch.id.length>250||control.test(batch.id))throw Error('批次无效，请刷新后重试');
 if(!options||typeof options!=='object'||Array.isArray(options))throw Error('原图制作范围无效');
 const batchName=String(batch.name||'').trim();if(batchName.length>250||control.test(batchName))throw Error('批次名称无效');
 const folders=masterFolders(batch),{scope,selected}=selectedFolders(folders,options);
 const template=driveLink(batch.originalTemplateUrl??batch.sourceSummary?.originalTemplateUrl??'','原图固定模板');
 const address=batch.saveAddress||batch.sourceSummary?.saveAddress||'',destination=folderDestination(address);
 if(destination.provider!=='drive')throw Error('原图自动上传需要 Google Drive 文件保存地址，请先编辑批次');
 const parent=driveLink(destination.url,'文件保存地址');
 let scanned;
 const items=selected.map(folder=>{
  const record=folderCreationRecord(batch,folder.key);
  const records=batch.sourceSummary?.folderCreations||{},registered=records[folder.key]||Object.values(records).find(value=>value?.name===folder.name);
  if(!record&&!registered){
   if(scanned===undefined)scanned=scannedDirectories(batch,folders,parent,template);
   const child=scanned?.get(folder.key);if(child)return {...folder,breed:folder.name,destinationUrl:child.url};
   throw Error('请先确认创建并核对这个文件夹，或刷新完成进度后重新核对：'+folder.name);
  }
  if(!record||!['created','reused'].includes(record.state)||record.provider!=='drive'||!idPattern.test(record.id||'')||record.parentId!==parent.id||record.destinationKey!==destination.key||record.name!==folder.name)throw Error('请先确认创建并核对这个文件夹：'+folder.name);
  const child=driveLink(record.url,'已创建文件夹地址');
  if(child.id!==record.id||child.id===parent.id||child.id===template.id)throw Error('原图制作目标与已创建文件夹记录不一致，请重新核对：'+folder.name);
  return {...folder,breed:folder.name,destinationUrl:child.url};
 });
 const uniqueDestinations=new Set(items.map(item=>item.destinationUrl));if(uniqueDestinations.size!==items.length)throw Error('多个品种指向同一输出文件夹，请先核对创建记录');
 const request={version:1,kind:'original-generation',batchId:batch.id,batchName,templateUrl:template.url,originalRequirement:originalRequirement(batch),saveAddress:parent.url,target:originalGenerationTarget(batch),scope,destination:{provider:'drive',key:destination.key,parentId:parent.id,url:parent.url},items};
 const signature=JSON.stringify({...comparable(request),masterFolders:folders});
 return {...request,signature};
}

export function assertOriginalGenerationRequest(request,batch){
 if(!request||request.version!==1||request.kind!=='original-generation'||!Array.isArray(request.items)||!request.items.length||request.items.some(item=>!item||typeof item.key!=='string'))throw Error('原图制作请求无效，请重新发起');
 const current=originalGenerationRequest(batch,{scope:request.scope,keys:request.items.map(item=>item.key)});
 if(request.signature!==current.signature||JSON.stringify(comparable(request))!==JSON.stringify(comparable(current)))throw Error('原图模板、文件夹名单或制作目标已变化，请重新发起制作');
 return current;
}
