import {canonicalTarget,documentPrompt,normalizeSourceUrl,normalizeDemandOptions,normalizeOriginalGenerationRequest,originalGenerationPrompt,normalizeImageGenerationRequest,imageGenerationPrompt,IMAGE_GENERATION_PROMPT_VERSION,normalizeFolderGenerationRequest,folderGenerationPrompt,FOLDER_GENERATION_PROMPT_VERSION,PROMPT_VERSION,SHARED_ORIGINAL_PROMPT_VERSION,usesSharedOriginalRoot} from '../extension/core.js';
export const BRIDGE_CHANNEL='ETSY_CHATGPT_BRIDGE_V1';
export function chatTarget(value){try{return canonicalTarget(value)}catch{throw Error('请在数据与设置填写 chatgpt.com 已有对话的完整链接')}}
export function analysisPrompt(link,options={}){
 const url=normalizeSourceUrl(link,'文件夹需求文档链接',{optional:true});
 return documentPrompt(url,options);
}
export function bridgeInfo(timeout=700){return new Promise(resolve=>{const nonce=crypto.randomUUID();const handler=e=>{if(e.source===window&&e.origin===location.origin&&e.data?.channel===BRIDGE_CHANNEL&&e.data.type==='PONG'&&e.data.nonce===nonce){cleanup();resolve({available:true,version:e.data.version||'旧版',promptVersion:e.data.promptVersion||0})}};const timer=setTimeout(()=>{cleanup();resolve({available:false})},timeout);function cleanup(){clearTimeout(timer);window.removeEventListener('message',handler)}window.addEventListener('message',handler);window.postMessage({channel:BRIDGE_CHANNEL,type:'PING',nonce},location.origin)})}
export async function bridgePing(timeout=700){return (await bridgeInfo(timeout)).available}

export async function queueAnalysis({batchId,documentUrl,target,onJob,imageRequirement,saveAddress,originalRequirement}){
 const options=normalizeDemandOptions({imageRequirement,saveAddress,originalRequirement});const job={id:crypto.randomUUID(),batchId,documentUrl:normalizeSourceUrl(documentUrl,'文件夹需求文档链接',{optional:true}),...options,target:chatTarget(target),prompt:analysisPrompt(documentUrl,options)};onJob?.(job);
 return queueBridgeJob(job);
}
export async function queueOriginalGeneration({request,onJob}){
 const normalized=normalizeOriginalGenerationRequest(request),job={id:crypto.randomUUID(),kind:'original-generation',request:normalized,target:normalized.target,prompt:originalGenerationPrompt(normalized)};await onJob?.(job);
 return queueBridgeJob(job);
}
export async function queueImageGeneration({request,onJob}){
 const normalized=normalizeImageGenerationRequest(request),job={id:crypto.randomUUID(),kind:'image-generation',request:normalized,target:normalized.target,prompt:imageGenerationPrompt(normalized)};await onJob?.(job);
 return queueBridgeJob(job);
}
export async function queueFolderGeneration({request,onJob}){
 const normalized=normalizeFolderGenerationRequest(request),job={id:crypto.randomUUID(),kind:'folder-generation',batchId:normalized.batchId,request:normalized,target:normalized.target,prompt:folderGenerationPrompt(normalized)};await onJob?.(job);
 return queueBridgeJob(job);
}
async function queueBridgeJob(job){
 const info=await bridgeInfo();if(!info.available)return {available:false,job};
 const images=job.kind==='image-generation',folders=job.kind==='folder-generation',shared=job.kind==='original-generation'&&usesSharedOriginalRoot(job.request),required=images?IMAGE_GENERATION_PROMPT_VERSION:folders?FOLDER_GENERATION_PROMPT_VERSION:shared?SHARED_ORIGINAL_PROMPT_VERSION:PROMPT_VERSION;
 if(info.promptVersion<required)return {available:true,accepted:false,error:'当前扩展版本为 '+info.version+'，不支持'+(images?'本次'+job.request.imageType+'制作':folders?'最新名单的文件夹创建':shared?'共用文件夹的原图制作':'新版交接指令')+'。请重新加载或更新到 '+(images?'1.7.0':folders||shared?'1.6.0':'1.5.0')+'，然后刷新工作台再重试。',job};
 return new Promise(resolve=>{const timeout=setTimeout(()=>{cleanup();resolve({available:true,accepted:false,uncertain:true,error:'扩展未确认接收。为避免重复发送，请先检查 ChatGPT 对话。',job})},15000);const handler=e=>{if(e.source!==window||e.origin!==location.origin||e.data?.channel!==BRIDGE_CHANNEL||e.data.id!==job.id||e.data.type!=='ACK')return;cleanup();resolve({available:true,accepted:!!e.data.ok,error:e.data.error,job})};function cleanup(){clearTimeout(timeout);window.removeEventListener('message',handler)}window.addEventListener('message',handler);window.postMessage({channel:BRIDGE_CHANNEL,type:'QUEUE',job},location.origin)})
}
export async function readLatestAnalysis(target){
 const info=await bridgeInfo();if(!info.available)throw Error('请在安装扩展的 Chrome 中同步需求');if(info.promptVersion<6)throw Error('请更新或重新加载扩展到 1.5.0 并刷新工作台，才能同步需求');
 const id=crypto.randomUUID();
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{cleanup();reject(Error('读取超时，请重新加载 1.5.0 扩展，并刷新工作台'))},12000);
  function cleanup(){clearTimeout(timer);window.removeEventListener('message',receive)}
  function receive(e){if(e.source!==window||e.origin!==location.origin||e.data?.channel!==BRIDGE_CHANNEL||e.data.type!=='ANALYSIS_DATA'||e.data.id!==id)return;cleanup();e.data.ok?resolve(e.data.data):reject(Error(e.data.error||'读取分析失败'))}
  window.addEventListener('message',receive);window.postMessage({channel:BRIDGE_CHANNEL,type:'READ_ANALYSIS',target:chatTarget(target),id},location.origin);
 });
}
