import {folderKey,folderName} from './folder-names.js';
import {alignImageGroups} from './folder-alignment.js';
import {driveFolder} from './batch-source.js';

export function folderDestination(address){
 const value=String(address||'').trim();if(!value)throw Error('请先在批次“编辑”中填写文件保存地址');
 if(/^https?:/i.test(value)){const u=new URL(value);if(u.username||u.password||!/^\/drive\/(?:u\/\d+\/)?folders\/[A-Za-z0-9_-]+\/?$/.test(u.pathname))throw Error('请填写 Google Drive 文件夹保存地址');const folder=driveFolder(value);return {provider:'drive',key:'drive:'+folder.id,url:folder.url,parentId:folder.id}}
 if(/[\r\n\u0000-\u001f]/.test(value))throw Error('文件保存地址不能换行');
 if(!/^(\/|[a-z]:[\\/]|\\\\)/i.test(value))throw Error('请填写 Google Drive 文件夹链接或完整本地目录路径');
 const path=value.replace(/[\\/]+$/,'')||'/';
 if(path==='/'||/^[a-z]:$/i.test(path))throw Error('请选择具体的本地保存文件夹，不能使用磁盘根目录');
 return {provider:'local',key:'local:'+path,path,parentName:path.split(/[\\/]/).filter(Boolean).at(-1)||''};
}
export function folderCreateRequest(batch,key,owner){
 const analysis=batch?.sourceSummary?.analysis;if(!analysis)throw Error('请先同步文件夹需求');
 const groups=analysis.mode==='separated-demands'?alignImageGroups(analysis).groups:analysis.groups||[];
 const folders=[...(analysis.folders||[]),...groups.map(g=>g.namingFolder||g)];
 const folder=folders.find(f=>folderKey(f)===key);if(!folder)throw Error('文件夹名称已变化，请刷新后重试');
 const name=folderName(batch.sourceSummary,folder).trim();
 if(!name||name.length>150||/[\u0000-\u001f\u007f]/.test(name))throw Error('文件夹名称须为1–150个字，不能换行');
 const destination=folderDestination(batch.saveAddress||batch.sourceSummary.saveAddress);
 if(destination.provider==='local'&&(/[\\/]/.test(name)||name==='.'||name==='..'))throw Error('本地文件夹名称不能包含路径分隔符，请先修改该名称');
 return {batchId:batch.id,key,name,address:batch.saveAddress||batch.sourceSummary.saveAddress,destination,owner,at:Date.now()};
}
export function assertFolderCreateRequest(request,batch,owner){
 if(!request||request.owner!==owner||!Number.isFinite(request.at)||Date.now()<request.at||Date.now()-request.at>3600000)throw Error('建夹请求已失效，请重新点击确认');
 const current=folderCreateRequest(batch,request.key,owner);
 if(current.batchId!==request.batchId||current.name!==request.name||current.destination.key!==request.destination.key)throw Error('名称或保存地址已变化，请重新确认');
 return current;
}
export function folderCreationRecord(batch,key){
 try{const request=folderCreateRequest(batch,key);const records=batch.sourceSummary.folderCreations||{};const record=records[key]||Object.values(records).find(r=>r.name===request.name&&r.destinationKey===request.destination.key);return record?.name===request.name&&record.destinationKey===request.destination.key?record:null}catch{return null}
}
export async function createLocalFolder(parent,name){
 if(!parent||parent.kind!=='directory')throw Error('请选择本地保存目录');
 if(!name||name==='.'||name==='..'||/[\\/\u0000-\u001f\u007f]/.test(name))throw Error('本地文件夹名称无效');
 let child,created=false;
 try{child=await parent.getDirectoryHandle(name)}catch(error){if(error.name!=='NotFoundError')throw error;child=await parent.getDirectoryHandle(name,{create:true});created=true}
 if(child.name!==name||child.kind!=='directory')throw Error('本地文件夹创建后核对失败，请检查保存目录');
 return {name,created,provider:'local',parentName:parent.name,url:''};
}

export function matchingFolderAuthorization(pending,owner,callback,now=Date.now()){
 return !!(pending&&owner&&pending.owner===owner&&pending.attempt&&pending.attempt===callback&&['file','full'].includes(pending.scope)&&Number.isFinite(pending.oauthAt)&&now>=pending.oauthAt&&now-pending.oauthAt<=600000&&Number.isFinite(pending.at)&&now>=pending.at&&now-pending.at<=3600000);
}
