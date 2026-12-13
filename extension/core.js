import {IMAGE_TYPES} from './image-types.js';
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
 const legacy=u.href+'\n帮我分析需求';if(job.prompt!==legacy&&job.prompt!==groupingPrompt(u.href)&&job.prompt!==namingPromptV3(u.href)&&job.prompt!==expandedPromptV4(u.href)&&job.prompt!==documentPrompt(u.href))throw Error('扩展只允许发送文档链接及固定的分析指令');
 return {id:job.id,documentUrl:u.href,prompt:job.prompt,target:canonicalTarget(job.target)};
}
export function groupingPrompt(url){return url+'\n帮我分析需求\n请按每个文件夹分别统计，先列出文件夹名称和链接，再以文件夹为大分类，逐个竖向列出：原图、场景图、花语图、植物选择图、尺寸图、字体选择图、品种选择图。每项区分需求计划和已有文件数量；未明确的填“未注明”，确认没有的填0，不平均分配或推算。最后汇总文件夹数和各类型总数。'}
export const PROMPT_VERSION=5;
export function namingPromptV3(url){return groupingPrompt(url)+'\n文件夹命名与创建：先调用「新建文件夹」（create-folders）技能，执行前读取用户 GitHub 默认分支最新版本 https://raw.githubusercontent.com/chiarachen86-ux/skills/main/skills/create-folders/SKILL.md 并记录所用提交。无法调用或读取时如实说明，不得声称已创建。\n命名规则：英文名称默认使用“英文名称（中文名称） -产品名”；产品未明确时省略后缀。优先用文档已有中文，已有中文不重复添加，纯中文不强制补英文。遵守用户明确指定的原样命名、纯英文或其他格式。按文档逐条建目录时去掉项目符号、序号及 Markdown 标记，保留名称本身的拼写和编号；按图片名建目录时只去掉最后的图片扩展名。\n只在本次明确指定的目标父目录操作；目标无法从文档和上下文确定时先询问目标位置。先列出现有子文件夹，同名复用，缺少的才创建；重试前重读目录。不得覆盖或合并冲突目录，不修改其他历史批次，不擅自移动原图。名称或层级有歧义时只询问受影响条目。创建后重读核对名称、层级和数量，返回新建/复用数量及真实文件夹链接。'}

export const canClick=state=>state==='preparing';

export function expandedPromptV4(url){const grouping=url+'\n帮我分析需求\n请按每个文件夹分别统计，先列出文件夹名称和链接，再以文件夹为大分类，逐个竖向完整列出以下图片品类：'+IMAGE_TYPES.join('、')+'。每项区分需求计划和已有文件数量；没有、未列出或未提供数量的品类都填0，不平均分配或推算非零数量。所有品类都必须显示，最后汇总文件夹数和各类型总数。';return namingPromptV3(url).replace(groupingPrompt(url),grouping)}

export function documentPrompt(url){const plan=url+'\n帮我分析需求\n先调用「需求分析」（analyze-listing-requirements）技能，读取用户 GitHub 默认分支最新版本 https://raw.githubusercontent.com/chiarachen86-ux/skills/main/skills/analyze-listing-requirements/SKILL.md 并记录提交。只根据本次需求文档及用户明确补充提取需求计划，不盘点已有图片，不输出已有文件列，不把库存、文案条数、参考图数量、旧批次或推荐配额当作计划。\n按文档独立品类划分文件夹，开头只写“文件夹总数：N 个”。每组标题固定为“## 文件夹：完整名称”，实际已有目录可附真实链接；每组竖向两列表头固定为“统计项目”和“需求计划”，完整列出：'+IMAGE_TYPES.join('、')+'。文档没有、未列出或未明确数量的品类都填0。只在文档明确规定每类数量时逐类采用；整批总量分配不明时不平均分配。为非零数量保留文档依据。无法完整读取文档时说明错误并停止同步，不用全0冒充成功。不要输出全部文件夹汇总表、库存或完成率。';return plan+namingPromptV3(url).slice(groupingPrompt(url).length)}
