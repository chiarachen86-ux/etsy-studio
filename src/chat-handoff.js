import {canonicalTarget,documentPrompt,PROMPT_VERSION} from '../extension/core.js';
export const BRIDGE_CHANNEL='ETSY_CHATGPT_BRIDGE_V1';
export function chatTarget(value){try{return canonicalTarget(value)}catch{throw Error('请在数据与设置填写 chatgpt.com 已有对话的完整链接')}}
export function analysisPrompt(link){
 if(/[\r\n]/.test(link))throw Error('文档链接不能含有换行');let url;try{url=new URL(link.trim())}catch{throw Error('需求文档链接无效')}
 if(url.protocol!=='https:'||url.username||url.password)throw Error('请使用完整的 HTTPS 需求文档链接');
 return documentPrompt(url.href);
}
export function shouldAnalyze(kind,record,previous){return kind==='batch'&&(record.sourceType||'document')==='document'&&!!record.doc?.trim()&&(!previous||previous.doc!==record.doc)}
export function bridgeInfo(timeout=700){return new Promise(resolve=>{const nonce=crypto.randomUUID();const handler=e=>{if(e.source===window&&e.origin===location.origin&&e.data?.channel===BRIDGE_CHANNEL&&e.data.type==='PONG'&&e.data.nonce===nonce){cleanup();resolve({available:true,version:e.data.version||'旧版',promptVersion:e.data.promptVersion||0})}};const timer=setTimeout(()=>{cleanup();resolve({available:false})},timeout);function cleanup(){clearTimeout(timer);window.removeEventListener('message',handler)}window.addEventListener('message',handler);window.postMessage({channel:BRIDGE_CHANNEL,type:'PING',nonce},location.origin)})}
export async function bridgePing(timeout=700){return (await bridgeInfo(timeout)).available}

export async function queueAnalysis({batchId,documentUrl,target,onJob}){
 const job={id:crypto.randomUUID(),batchId,documentUrl:new URL(documentUrl).href,target:chatTarget(target),prompt:analysisPrompt(documentUrl)};onJob?.(job);
 const info=await bridgeInfo();if(!info.available)return {available:false,job};
 if(info.promptVersion<PROMPT_VERSION)return {available:true,accepted:false,error:'当前扩展版本为 '+info.version+'，不支持新版分析指令。请重新加载或更新到 1.1.2，然后刷新工作台再重试。',job};
 return new Promise(resolve=>{const timeout=setTimeout(()=>{cleanup();resolve({available:true,accepted:false,error:'扩展未确认接收。为避免重复发送，请先检查 ChatGPT 对话。',job})},15000);const handler=e=>{if(e.source!==window||e.origin!==location.origin||e.data?.channel!==BRIDGE_CHANNEL||e.data.id!==job.id||e.data.type!=='ACK')return;cleanup();resolve({available:true,accepted:!!e.data.ok,error:e.data.error,job})};function cleanup(){clearTimeout(timeout);window.removeEventListener('message',handler)}window.addEventListener('message',handler);window.postMessage({channel:BRIDGE_CHANNEL,type:'QUEUE',job},location.origin)})
}
export async function readLatestAnalysis(target){
 if(!await bridgePing())throw Error('请在安装扩展的 Chrome 中同步需求');
 const id=crypto.randomUUID();
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{cleanup();reject(Error('读取超时，请重新加载 1.1.0 或更新版本扩展，并刷新工作台'))},12000);
  function cleanup(){clearTimeout(timer);window.removeEventListener('message',receive)}
  function receive(e){if(e.source!==window||e.origin!==location.origin||e.data?.channel!==BRIDGE_CHANNEL||e.data.type!=='ANALYSIS_DATA'||e.data.id!==id)return;cleanup();e.data.ok?resolve(e.data.data):reject(Error(e.data.error||'读取分析失败'))}
  window.addEventListener('message',receive);window.postMessage({channel:BRIDGE_CHANNEL,type:'READ_ANALYSIS',target:chatTarget(target),id},location.origin);
 });
}
