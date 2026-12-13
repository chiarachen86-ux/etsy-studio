import {folderDestination} from './folder-destination.js';
import {folderKey,folderName} from './folder-names.js';
import {alignImageGroups} from './folder-alignment.js';
import {sharedTemplateGroups} from './shared-image-template.js';
import {summaryTypes} from './analysis-summary.js';

const idPattern=/^[A-Za-z0-9_-]+$/;
const controls=/[\u0000-\u001f\u007f\u2028\u2029]/;
const normalized=value=>String(value||'').normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
const driveId=value=>{try{const url=new URL(value);return url.origin==='https://drive.google.com'?url.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]+)\/?$/)?.[1]||'':''}catch{return ''}};
const primaryFolders=analysis=>analysis?.folders?.length?analysis.folders:(analysis?.groups||[]).map(group=>group.namingFolder||group);
const own=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);
const number=value=>Number.isSafeInteger(value)&&value>=0?value:0;

function requestFields(request){return {kind:request.kind,batchId:request.batchId,owner:request.owner,key:request.key,name:request.name,sourceName:request.sourceName,driveName:request.driveName,folderId:request.folderId||'',address:request.address,destination:request.destination,protectedIds:request.protectedIds};}
function protectedFolderIds(batch,destination){
 const summary=batch.sourceSummary||{},image=batch.imageRequirement??summary.imageRequirement;
 return [...new Set([destination.parentId,driveId(batch.originalTemplateUrl??summary.originalTemplateUrl),image?.kind==='folder'?driveId(image.url):'',driveId(summary.analysis?.imageTemplate?.sourceUrl),summary.analysis?.imageSource?.kind==='folder'?driveId(summary.analysis.imageSource.url):'',batch.sourceType==='folder'?driveId(batch.folder):''].filter(Boolean))].sort();
}

// The request deliberately binds an existing creation record's original Drive
// name. A display-only workbench rename must not redirect deletion by name.
export function folderDeletionRequest(batch,key,owner){
 if(!batch?.id||!owner)throw Error('请先登录正式工作台后删除文件夹');
 const summary=batch.sourceSummary||{},analysis=summary.analysis;
 if(!analysis)throw Error('请先同步文件夹需求');
 const matches=primaryFolders(analysis).filter(folder=>folderKey(folder)===key);
 if(matches.length!==1)throw Error('文件夹已变化，请刷新后重新选择');
 const folder=matches[0],sourceName=String(folder.sourceName||folder.name||''),name=folderName(summary,folder).trim();
 if(!name||name.length>250||controls.test(name)||!sourceName||controls.test(sourceName))throw Error('文件夹名称无效，请先核对名称');
 const address=batch.saveAddress||summary.saveAddress||'',destination=folderDestination(address);
 if(destination.provider!=='drive')throw Error('同步删除需要 Google Drive 文件保存地址');
 const records=summary.folderCreations||{},direct=records[key];
 const candidates=direct?[direct]:Object.values(records).filter(record=>record?.destinationKey===destination.key&&[name,sourceName].includes(record.name));
 if(candidates.length>1)throw Error('文件夹创建记录不唯一，请先核对后删除');
 const record=candidates[0]?.destinationKey===destination.key?candidates[0]:null;
 let folderId='',driveName=name;
 if(record){
  if(record.provider!=='drive'||!['created','reused','pending'].includes(record.state)||!idPattern.test(record.id||'')||record.parentId&&record.parentId!==destination.parentId||record.url&&driveId(record.url)!==record.id||typeof record.name!=='string'||!record.name||controls.test(record.name))throw Error('已登记的 Drive 文件夹记录不完整或位置不一致，请先核对');
  folderId=record.id;driveName=record.name;
 }
 const protectedIds=protectedFolderIds(batch,destination);
 if(folderId&&protectedIds.includes(folderId))throw Error('不能删除保存根目录、原图模板或图片需求来源文件夹');
 const request={kind:'folder-delete',batchId:batch.id,owner,at:Date.now(),key,name,sourceName,driveName,...(folderId?{folderId}:{}),address,destination,protectedIds};
 return {...request,signature:JSON.stringify(requestFields(request))};
}

export function assertFolderDeletionRequest(request,batch,owner,now=Date.now()){
 if(!request||request.kind!=='folder-delete'||!owner||request.owner!==owner||!Number.isFinite(request.at)||now<request.at||now-request.at>3600000)throw Error('删除请求已失效，请重新点击删除');
 const current=folderDeletionRequest(batch,request.key,owner);
 if(request.signature!==current.signature||request.signature!==JSON.stringify(requestFields(request)))throw Error('文件夹名称、位置或账号已变化，请重新确认删除');
 return current;
}

function tombstones(summary){return Object.values(summary?.folderDeletions||{}).filter(value=>value&&['trashed','missing'].includes(value.state));}
function isDeleted(folder,deletions){
 const current=folder?.namingFolder||folder,key=folderKey(current||{}),id=driveId(current?.url),names=[current?.sourceName,current?.name].map(normalized).filter(Boolean);
 return deletions.some(deleted=>deleted.key===key||id&&deleted.folderId===id||normalized(deleted.sourceName)&&names.includes(normalized(deleted.sourceName)));
}
function aggregate(analysis,folders,groups){
 const inventory=analysis.imageBasis==='folder-count',planned=analysis.mode==='document-plan'||['document-plan','shared-template'].includes(analysis.imageBasis);
 const channel=inventory?'existing':'planned';
 const types=Object.fromEntries(summaryTypes.map(type=>[type,{[channel]:groups.reduce((sum,group)=>sum+number(group.types?.[type]?.[channel]),0)}]));
 const otherImageCount=inventory?groups.reduce((sum,group)=>sum+number(group.otherImageCount),0):0;
 return {...analysis,folders,groups,folderCount:folders.length,types,plannedTotal:planned?summaryTypes.reduce((sum,type)=>sum+types[type].planned,0):0,existingTotal:inventory?summaryTypes.reduce((sum,type)=>sum+types[type].existing,0)+otherImageCount:0,otherImageCount};
}

// Apply tombstones to incoming analysis as well as the current snapshot. Thus a
// document or old GPT reply cannot silently recreate a user-deleted category.
export function applyFolderDeletions(analysis,summary={}){
 const deletions=tombstones(summary);if(!analysis||!deletions.length)return analysis;
 const allFolders=primaryFolders(analysis),folders=allFolders.filter(folder=>!isDeleted(folder,deletions));
 const removedSources=new Set();
 if(analysis.mode==='separated-demands')for(const group of alignImageGroups(analysis).groups)if(isDeleted(group,deletions)&&group.sourceGroup)removedSources.add(group.sourceGroup);
 let groups=(analysis.groups||[]).filter(group=>!isDeleted(group,deletions)&&!removedSources.has(group));
 if(analysis.imageBasis==='shared-template')groups=sharedTemplateGroups(folders,analysis.imageTemplate);
 // With an explicit primary list, raw unmatched sources must not become the
 // fallback master list after its final category has been deleted.
 if(allFolders.length&&!folders.length)groups=[];
 const next=aggregate(analysis,folders,groups);
 if(Array.isArray(analysis.originalRequirements))next.originalRequirements=folders.map(folder=>analysis.originalRequirements.find(item=>item.name===folder.name)).filter(Boolean);
 return next;
}

export function finishFolderDeletion(summary,request,result){
 if(!summary?.analysis||!request||request.kind!=='folder-delete'||!result)throw Error('删除结果不完整，未移除工作台记录');
 const protectedIds=request.protectedIds||[],missing=result.missing===true;
 if(result.parentId!==request.destination?.parentId||result.name!==request.driveName||missing&&request.folderId||!missing&&(!result.trashed||!idPattern.test(result.id||'')||request.folderId&&result.id!==request.folderId)||result.id&&protectedIds.includes(result.id))throw Error('Drive 删除结果与确认的文件夹不一致，未移除工作台记录');
 const folder=primaryFolders(summary.analysis).find(item=>folderKey(item)===request.key);
 if(!folder)throw Error('文件夹已变化，请刷新后核对删除结果');
 const aliases=new Set([request.key,'name:'+request.sourceName,'name:'+request.name,'name:'+request.driveName,folderKey(folder)]);
 const aligned=summary.analysis.mode==='separated-demands'?alignImageGroups(summary.analysis).groups.find(group=>folderKey(group.namingFolder||group)===request.key):null;
 for(const item of [folder,aligned,aligned?.sourceGroup].filter(Boolean)){aliases.add(folderKey(item));aliases.add('name:'+String(item.sourceName||item.name||''));}
 // Display aliases can overlap another category's original key after a series
 // of renames. Never erase that other category's records or manual quantities.
 const otherKeys=new Set(primaryFolders(summary.analysis).filter(item=>folderKey(item)!==request.key).map(folderKey));
 for(const key of otherKeys)aliases.delete(key);
 const removed={};
 const next={...summary,folderDeletions:{...summary.folderDeletions,[request.key]:{key:request.key,sourceName:request.sourceName,name:request.name,driveName:request.driveName,folderId:result.id||request.folderId||'',destinationKey:request.destination.key,address:request.address,deletedAt:new Date().toISOString(),state:missing?'missing':'trashed',folder,removed}}};
 for(const field of ['folderCreations','folderNameOverrides','folderPlanOverrides']){
  const entries=summary[field]||{};removed[field]=Object.fromEntries(Object.entries(entries).filter(([key])=>aliases.has(key)));
  if(own(summary,field))next[field]=Object.fromEntries(Object.entries(entries).filter(([key])=>!aliases.has(key)));
 }
 removed.analysis={folder,group:aligned||null,originalRequirements:(summary.analysis.originalRequirements||[]).filter(item=>item.name===folder.name)};
 if(summary.completionScan?.folders?.[request.key])removed.completion=summary.completionScan.folders[request.key];
 if(summary.folderDeletionPending?.[request.key]?.request?.signature===request.signature){removed.pending=summary.folderDeletionPending[request.key];next.folderDeletionPending={...summary.folderDeletionPending};delete next.folderDeletionPending[request.key];}
 next.analysis=applyFolderDeletions(summary.analysis,next);delete next.completionScan;
 return next;
}
