export const WORKBENCH='https://chiarachen86-ux.github.io';
export function permittedSender(sender){try{const u=new URL(sender.url);return u.origin===WORKBENCH&&u.pathname.startsWith('/etsy-studio/')&&sender.tab?.id!==undefined}catch{return false}}
export function canonicalTarget(value){const u=new URL(value);if(u.protocol!=='https:'||u.hostname!=='chatgpt.com'||!/^\/(?:g\/[^/]+\/)?c\/[a-f0-9-]{36}\/?$/i.test(u.pathname)||u.username||u.password)throw Error('目标必须是已有的 ChatGPT 对话');return u.origin+u.pathname.replace(/\/$/,'')}
export function checkJob(job){
 if(!job||!/^[-a-f0-9]{36}$/i.test(job.id)||typeof job.documentUrl!=='string'||job.documentUrl.length>4096||/[\r\n]/.test(job.documentUrl))throw Error('交接内容无效');
 const u=new URL(job.documentUrl);if(u.protocol!=='https:'||u.username||u.password)throw Error('文档链接必须使用 HTTPS');
 const prompt=u.href+'\n帮我分析需求';if(job.prompt!==prompt)throw Error('扩展只允许发送文档链接及固定的分析指令');
 return {id:job.id,documentUrl:u.href,prompt,target:canonicalTarget(job.target)};
}
export const canClick=state=>state==='preparing';
