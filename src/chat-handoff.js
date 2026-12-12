export const BRIDGE_CHANNEL='ETSY_CHATGPT_BRIDGE_V1';
export function chatTarget(value){
 let url;try{url=new URL(value)}catch{throw Error('请先在数据与设置填写需求分析对话链接')}
 if(url.protocol!=='https:'||url.hostname!=='chatgpt.com'||!/^\/(?:g\/[^/]+\/)?c\/[a-f0-9-]{36}\/?$/i.test(url.pathname)||url.username||url.password)throw Error('请使用 chatgpt.com 已有对话的完整链接');
 return url.origin+url.pathname.replace(/\/$/,'');
}
export function analysisPrompt(link){
 if(/[\r\n]/.test(link))throw Error('文档链接不能含有换行');let url;try{url=new URL(link.trim())}catch{throw Error('需求文档链接无效')}
 if(url.protocol!=='https:'||url.username||url.password)throw Error('请使用完整的 HTTPS 需求文档链接');
 return url.href+'\n帮我分析需求';
}
export function shouldAnalyze(kind,record,previous){return kind==='batch'&&(record.sourceType||'document')==='document'&&!!record.doc?.trim()&&(!previous||previous.doc!==record.doc)}
export function bridgePing(timeout=700){return new Promise(resolve=>{const nonce=crypto.randomUUID();const handler=e=>{if(e.source===window&&e.origin===location.origin&&e.data?.channel===BRIDGE_CHANNEL&&e.data.type==='PONG'&&e.data.nonce===nonce){cleanup();resolve(true)}};const timer=setTimeout(()=>{cleanup();resolve(false)},timeout);function cleanup(){clearTimeout(timer);window.removeEventListener('message',handler)}window.addEventListener('message',handler);window.postMessage({channel:BRIDGE_CHANNEL,type:'PING',nonce},location.origin)})}
export async function queueAnalysis({batchId,documentUrl,target}){
 const job={id:crypto.randomUUID(),batchId,documentUrl:new URL(documentUrl).href,target:chatTarget(target),prompt:analysisPrompt(documentUrl)};
 if(!await bridgePing())return {available:false,job};
 return new Promise(resolve=>{const timeout=setTimeout(()=>{cleanup();resolve({available:true,accepted:false,error:'扩展未确认接收。为避免重复发送，请先检查 ChatGPT 对话。',job})},15000);const handler=e=>{if(e.source!==window||e.origin!==location.origin||e.data?.channel!==BRIDGE_CHANNEL||e.data.id!==job.id||e.data.type!=='ACK')return;cleanup();resolve({available:true,accepted:!!e.data.ok,error:e.data.error,job})};function cleanup(){clearTimeout(timeout);window.removeEventListener('message',handler)}window.addEventListener('message',handler);window.postMessage({channel:BRIDGE_CHANNEL,type:'QUEUE',job},location.origin)})
}
