import {folderCreateRequest} from './folder-destination.js';
import {folderKey} from './folder-names.js';

const lifetime=3600000;
const destinationFields=['provider','key','url','parentId','path','parentName'];
const sameDestination=(a,b)=>!!a&&!!b&&destinationFields.every(field=>a[field]===b[field]);

export function folderBatchRequest(batch,owner){
 if(!owner)throw Error('请先登录正式工作台后确认创建全部文件夹');
 const analysis=batch?.sourceSummary?.analysis;
 if(!analysis)throw Error('请先同步文件夹需求');
 const folders=analysis.folders?.length?analysis.folders:(analysis.groups||[]).map(group=>group.namingFolder||group);
 const keys=[...new Set(folders.map(folderKey))];
 if(!keys.length)throw Error('尚无可创建的文件夹，请先同步文件夹需求');
 const at=Date.now(),requests=keys.map(key=>({...folderCreateRequest(batch,key,owner),at}));
 const names=new Set();
 for(const request of requests){
  if(/[\u2028\u2029]/.test(request.name))throw Error('文件夹名称不能换行或含控制字符：'+request.name);
  if(names.has(request.name))throw Error('该批次已有同名文件夹，请先修改为不同名称：'+request.name);
  names.add(request.name);
 }
 const {batchId,address,destination}=requests[0];
 return {kind:'batch',batchId,owner,at,address,destination,requests};
}

export function assertFolderBatchRequest(request,batch,owner){
 const now=Date.now();
 if(!request||request.kind!=='batch'||!owner||request.owner!==owner||!Number.isFinite(request.at)||now<request.at||now-request.at>lifetime)throw Error('批量建夹请求已失效，请重新点击确认');
 const current=folderBatchRequest(batch,owner);
 if(request.batchId!==current.batchId||request.address!==current.address||!sameDestination(request.destination,current.destination)||!Array.isArray(request.requests)||request.requests.length!==current.requests.length)throw Error('文件夹名单或保存地址已变化，请重新确认全部文件夹');
 for(let index=0;index<current.requests.length;index++){
  const previous=request.requests[index],next=current.requests[index];
  if(!previous||previous.batchId!==next.batchId||previous.owner!==owner||previous.at!==request.at||previous.key!==next.key||previous.name!==next.name||previous.address!==next.address||!sameDestination(previous.destination,next.destination))throw Error('文件夹名单、名称或保存地址已变化，请重新确认全部文件夹');
 }
 return current;
}
