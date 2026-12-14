import {canonicalTarget} from '../extension/core.js';
import {folderDestination,folderCreationRecord} from './folder-destination.js';
import {folderKey,folderName} from './folder-names.js';
import {folderPlans} from './folder-plans.js';
import {alignImageGroups} from './folder-alignment.js';
import {completionProgress} from './completion-progress.js';
import {IMAGE_PRODUCTION_TYPES} from './image-production-prompt.js';

export {IMAGE_PRODUCTION_TYPES};
const idPattern=/^[A-Za-z0-9_-]+$/;
const control=/[\u0000-\u001f\u007f\u2028\u2029]/;
const scopes=new Set(['pilot','all','remaining','selected']);
const reserved=new Set(['root','appDataFolder']);
function checkedType(value){if(!IMAGE_PRODUCTION_TYPES.includes(value))throw Error('图片制作类型无效');return value}
function requirementText(value,label){
 if(typeof value!=='string'||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u2028\u2029]/.test(value))throw Error(label+'制作需求须为文字，不能包含控制字符');
 const text=value.replace(/\r\n?/g,'\n').trim();if(text.length>8000)throw Error(label+'制作需求最多 8000 个字');return text;
}

// Private settings are injected from the signed-in user's metadata or batch.
// Missing settings remain displayable; starting a job validates them below.
export function imageProductionSettings(batch={},imageType){
 checkedType(imageType);
 const summary=batch.sourceSummary||{},settings=summary.imageProduction?.[imageType]||{},image=batch.imageRequirement??summary.imageRequirement;
 return {requirement:requirementText(settings.requirement??'',imageType),templateUrl:settings.templateUrl??(image?.kind==='folder'?image.url:'')??'',target:batch.imageGenerationTargets?.[imageType]??summary.imageGenerationTargets?.[imageType]??settings.target??''};
}

export function imageGenerationTarget(batch={},imageType){
 const value=imageProductionSettings(batch,imageType).target;
 if(typeof value!=='string'||!value.trim())throw Error('尚未配置固定'+imageType+'制作对话，请重新打开配置入口');
 try{return canonicalTarget(value.trim())}catch{throw Error(imageType+'制作 GPT 对话链接须为 chatgpt.com 中已有对话的完整链接')}
}

function driveLink(value,label){
 if(typeof value!=='string'||value.length>4096||control.test(value))throw Error(label+'须为完整的 Google Drive 文件夹链接');
 let url;try{url=new URL(value.trim())}catch{throw Error(label+'须为完整的 Google Drive 文件夹链接')}
 const match=url.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]+)\/?$/);
 if(url.origin!=='https://drive.google.com'||url.username||url.password||!match||reserved.has(match[1]))throw Error(label+'须为完整的 Google Drive 文件夹链接');
 const canonical=new URL('https://drive.google.com/drive/folders/'+match[1]),resourceKey=url.searchParams.get('resourcekey');
 if(resourceKey)canonical.searchParams.set('resourcekey',resourceKey);
 return {id:match[1],url:canonical.href};
}

function masterFolders(batch,imageType){
 const summary=batch.sourceSummary,analysis=summary?.analysis;
 if(!analysis)throw Error('请先同步文件夹需求，再制作'+imageType);
 const list=analysis.folders?.length?analysis.folders:(analysis.groups||[]).map(group=>group.namingFolder||group);
 if(!Array.isArray(list)||!list.length||list.length>200)throw Error('尚无完整的文件夹需求清单，请先同步需求');
 const groups=analysis.mode==='separated-demands'?alignImageGroups(analysis).groups:analysis.groups?.length?analysis.groups:list;
 const plans=new Map(groups.map(group=>[folderKey(group.namingFolder||group),group]));
 const keys=new Set(),names=new Set();
 return list.map(folder=>{
  const key=folderKey(folder),name=folderName(summary,folder).trim(),nameKey=name.normalize('NFKC').replace(/\s+/g,' ').toLowerCase();
  if(!key||key.length>350||control.test(key)||!name||name.length>150||control.test(name))throw Error('文件夹名称无效，请先修改并确认');
  if(keys.has(key)||names.has(nameKey))throw Error('文件夹需求中存在重复名称，请先确认不同名称');
  keys.add(key);names.add(nameKey);
  const planned=folderPlans(summary,plans.get(key)||folder)[imageType]?.planned;
  if(!Number.isSafeInteger(planned)||planned<0)throw Error(imageType+'制作数量须为非负整数，请先同步并确认需求');
  return {key,name,planned};
 });
}

function selectedFolders(folders,options,imageType){
 const scope=options.scope===undefined?'pilot':options.scope;if(!scopes.has(scope))throw Error(imageType+'制作范围无效');
 if(options.keys!==undefined&&options.folderKey!==undefined)throw Error('请只使用一种图片文件夹选择方式');
 const requested=options.keys??(options.folderKey!==undefined?[options.folderKey]:undefined);
 let selected;
 if(requested!==undefined){
  if(!Array.isArray(requested)||!requested.length||requested.some(key=>typeof key!=='string')||new Set(requested).size!==requested.length)throw Error('请选择有效且不重复的图片制作文件夹');
  const keys=new Set(requested);selected=folders.filter(folder=>keys.has(folder.key));
  if(selected.length!==requested.length)throw Error('选择的文件夹已变化，请刷新后重新选择');
 }else{
  if(scope==='selected')throw Error('请先选择要制作'+imageType+'的文件夹');
  selected=scope==='remaining'?folders.slice(1):folders;
 }
 selected=selected.filter(folder=>folder.planned>0);
 if(scope==='pilot')selected=selected.slice(0,1).map(folder=>({...folder,planned:1}));
 if(!selected.length)throw Error('当前范围没有可制作的'+imageType+'计划，请先确认正整数数量');
 return {scope,selected};
}

// A full bound Drive scan can verify external directories. Partial counts,
// stale master names, and GPT messages cannot grant an upload destination.
function scannedDirectories(batch,folders,parent,template){
 const scan=batch.sourceSummary?.completionScan,scannedAt=typeof scan?.scannedAt==='string'?Date.parse(scan.scannedAt):NaN;
 if(!Number.isFinite(scannedAt)||new Date(scannedAt).toISOString()!==scan.scannedAt||scannedAt>Date.now()||!completionProgress(batch))return null;
 const found=new Map(),ids=new Set();
 for(const folder of folders){
  const result=completionProgress(batch,folder.key);if(!result)return null;
  if(result.missing===true)continue;
  if(result.missing!==false||result.name!==folder.name||!idPattern.test(result.folderId||''))return null;
  let child;try{child=driveLink(result.url,'已统计文件夹地址')}catch{return null}
  if(child.id!==result.folderId||[parent.id,template.id].includes(child.id)||ids.has(child.id))return null;
  ids.add(child.id);found.set(folder.key,child);
 }
 return found;
}

const comparable=request=>({version:request.version,kind:request.kind,imageType:request.imageType,batchId:request.batchId,batchName:request.batchName,templateUrl:request.templateUrl,requirement:request.requirement,saveAddress:request.saveAddress,target:request.target,scope:request.scope,destination:request.destination,items:request.items?.map(item=>({key:item.key,name:item.name,breed:item.breed,destinationUrl:item.destinationUrl,planned:item.planned}))});

/** Snapshot an explicit image job. A pilot is one image for one breed;
 * selection scopes do not assert that any previous job has finished. */
export function imageGenerationRequest(batch,options={}){
 if(!batch?.id||typeof batch.id!=='string'||batch.id.length>250||control.test(batch.id))throw Error('批次无效，请刷新后重试');
 if(!options||typeof options!=='object'||Array.isArray(options))throw Error('图片制作范围无效');
 const imageType=checkedType(options.imageType),batchName=String(batch.name||'').trim();
 if(!batchName||batchName.length>250||control.test(batchName))throw Error('批次名称无效');
 const folders=masterFolders(batch,imageType),{scope,selected}=selectedFolders(folders,options,imageType),settings=imageProductionSettings(batch,imageType);
 const template=driveLink(settings.templateUrl,imageType+'固定模板');
 const destination=folderDestination(batch.saveAddress||batch.sourceSummary?.saveAddress||'');
 if(destination.provider!=='drive')throw Error(imageType+'自动保存需要 Google Drive 文件保存地址，请先编辑批次');
 const parent=driveLink(destination.url,'文件保存地址');
 let scanned;
 const items=selected.map(folder=>{
  const record=folderCreationRecord(batch,folder.key),records=batch.sourceSummary?.folderCreations||{},registered=records[folder.key]||Object.values(records).find(value=>value?.name===folder.name);
  if(!record&&!registered){
   if(scanned===undefined)scanned=scannedDirectories(batch,folders,parent,template);
   const child=scanned?.get(folder.key);if(child)return {...folder,breed:folder.name,destinationUrl:child.url};
   throw Error('请先确认创建并核对这个文件夹，或刷新完成进度后重新核对：'+folder.name);
  }
  if(!record||!['created','reused'].includes(record.state)||record.provider!=='drive'||!idPattern.test(record.id||'')||record.parentId!==parent.id||record.destinationKey!==destination.key||record.name!==folder.name)throw Error('请先确认创建并核对这个文件夹：'+folder.name);
  const child=driveLink(record.url,'已创建文件夹地址');
  if(child.id!==record.id||child.id===parent.id||child.id===template.id)throw Error(imageType+'制作目标与已创建文件夹记录不一致，请重新核对：'+folder.name);
  return {...folder,breed:folder.name,destinationUrl:child.url};
 });
 if(new Set(items.map(item=>driveLink(item.destinationUrl,'已核验文件夹地址').id)).size!==items.length)throw Error('多个品种指向同一输出文件夹，请先核对创建记录');
 const request={version:1,kind:'image-generation',imageType,batchId:batch.id,batchName,templateUrl:template.url,requirement:settings.requirement,saveAddress:parent.url,target:imageGenerationTarget(batch,imageType),scope,destination:{provider:'drive',key:destination.key,parentId:parent.id,url:parent.url},items};
 return {...request,signature:JSON.stringify({...comparable(request),masterFolders:folders})};
}

export function assertImageGenerationRequest(request,batch){
 if(!request||request.version!==1||request.kind!=='image-generation'||!Array.isArray(request.items)||!request.items.length||request.items.some(item=>!item||typeof item.key!=='string'))throw Error('图片制作请求无效，请重新发起');
 const current=imageGenerationRequest(batch,{imageType:request.imageType,scope:request.scope,keys:request.items.map(item=>item.key)});
 if(request.signature!==current.signature||JSON.stringify(comparable(request))!==JSON.stringify(comparable(current)))throw Error('图片模板、制作数量、文件夹名单或制作目标已变化，请重新发起制作');
 return current;
}
