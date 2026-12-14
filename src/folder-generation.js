import {folderBatchRequest} from './folder-batch.js';
import {folderDestination} from './folder-destination.js';
import {normalizeFolderGenerationRequest} from '../extension/core.js';

export function folderGenerationRequest(batch,owner,target){
 let address=batch?.saveAddress||batch?.sourceSummary?.saveAddress||'';
 try{const root=folderDestination(batch?.doc);if(root.provider==='drive'&&new URL(root.url).origin==='https://drive.google.com')address=String(batch.doc).trim()}catch{}
 const effective={...batch,saveAddress:address,sourceSummary:{...batch?.sourceSummary,saveAddress:address}},job=folderBatchRequest(effective,owner);
 if(job.destination.provider!=='drive')throw Error('通过 GPT 创建文件夹需要 Google Drive 保存目录');
 return normalizeFolderGenerationRequest({version:1,kind:'folder-generation',batchId:job.batchId,batchName:batch.name,saveAddress:job.destination.url,target,items:job.requests.map(({key,name})=>({key,name}))});
}

export function assertFolderGenerationRequest(request,batch,owner,target){
 const normalized=normalizeFolderGenerationRequest(request),current=folderGenerationRequest(batch,owner,target);
 if(JSON.stringify(normalized)!==JSON.stringify(current))throw Error('文件夹名单、保存地址或目标对话已变化，请重新点击创建');
 return current;
}
