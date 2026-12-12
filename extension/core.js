export const WORKBENCH='https://chiarachen86-ux.github.io';
export function permittedSender(sender){try{const u=new URL(sender.url);return u.origin===WORKBENCH&&u.pathname.startsWith('/etsy-studio/')&&sender.tab?.id!==undefined}catch{return false}}
export function canonicalTarget(value){
 const u=new URL(value),match=u.pathname.match(/^\/(?:g\/([^/]+)\/)?c\/([a-f0-9-]{36})\/?$/i);
 if(u.protocol!=='https:'||u.hostname!=='chatgpt.com'||!match||u.username||u.password)throw Error('目标必须是已有的 ChatGPT 对话');
 const project=match[1]?.replace(/^(g-p-[a-f0-9]{32})(?:-.*)?$/i,'$1');
 return u.origin+(project?'/g/'+project:'')+'/c/'+match[2];
}
export function navigationState(current,target){
 try{if(canonicalTarget(current)===canonicalTarget(target))return 'target'}catch{}
 try{const u=new URL(current);if(u.hostname==='accounts.google.com'||u.hostname==='auth.openai.com'||(u.hostname==='chatgpt.com'&&/^\/auth\//.test(u.pathname)))return 'login';if(u.hostname==='chatgpt.com'&&u.pathname==='/')return 'wrong-account'}catch{}
 return 'other';
}
export function checkJob(job){
 if(!job||!/^[-a-f0-9]{36}$/i.test(job.id)||typeof job.documentUrl!=='string'||job.documentUrl.length>4096||/[\r\n]/.test(job.documentUrl))throw Error('交接内容无效');
 const u=new URL(job.documentUrl);if(u.protocol!=='https:'||u.username||u.password)throw Error('文档链接必须使用 HTTPS');
 const legacy=u.href+'\n帮我分析需求';if(job.prompt!==legacy&&job.prompt!==documentPrompt(u.href))throw Error('扩展只允许发送文档链接及固定的分析指令');
 return {id:job.id,documentUrl:u.href,prompt:job.prompt,target:canonicalTarget(job.target)};
}
export function documentPrompt(url){return url+'\n帮我分析需求\n请按每个文件夹分别统计，先列出文件夹名称和链接，再以文件夹为大分类，逐个竖向列出：原图、场景图、花语图、植物选择图、尺寸图、字体选择图、品种选择图。每项区分需求计划和已有文件数量；未明确的填“未注明”，确认没有的填0，不平均分配或推算。最后汇总文件夹数和各类型总数。'}
export const canClick=state=>state==='preparing';
