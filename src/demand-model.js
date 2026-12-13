import {summaryTypes} from './analysis-summary.js';
import {makeSharedImageTemplate,sharedTemplateAnalysis} from './shared-image-template.js';
import {originalRequirement} from './original-requirement.js';
export {applySharedImageTemplate} from './shared-image-template.js';

const schema='etsy-demands-v1';
const isObject=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const own=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);

export function getImageRequirement(record={}){
 const input=record.imageRequirement??record.sourceSummary?.imageRequirement??{};
 const kind=input.kind||'document';
 if(input.usage!==undefined&&(kind!=='folder'||input.usage!=='shared-template'))throw Error('图片需求模板模式无效');
 return {kind,url:String(input.url||'').trim(),...(input.usage==='shared-template'?{usage:'shared-template'}:{})};
}
function url(value,label,{folder=false,optional=false}={}){
 if(optional&&(value===undefined||value===null||value===''))return '';
 if(typeof value!=='string'||/[\r\n]/.test(value))throw Error(label+'链接无效');
 let parsed;try{parsed=new URL(value.trim())}catch{throw Error(label+'链接无效')}
 if(parsed.protocol!=='https:'||parsed.username||parsed.password)throw Error(label+'须为完整 HTTPS 链接');
 if(folder&&(parsed.hostname!=='drive.google.com'||!/^\/drive\/(?:u\/\d+\/)?folders\/[^/]+\/?$/.test(parsed.pathname)))throw Error(label+'须为 Google Drive 文件夹链接');
 return parsed.href;
}
function sourceKey(value,kind){
 const parsed=new URL(url(value,'来源',{folder:kind==='folder'}));
 if(kind==='folder')return 'folder:'+parsed.pathname.match(/\/folders\/([^/]+)/)[1];
 const id=parsed.hostname==='docs.google.com'?parsed.pathname.match(/\/document\/d\/([^/]+)/)?.[1]:null;
 if(id)return 'document:'+id;
 parsed.hash='';return parsed.href;
}
function matchingSource(actual,expected,kind,label){
 if(!expected){if(actual!==''&&actual!==undefined&&actual!==null)throw Error(label+'与该批次不一致');return ''}
 if(typeof actual!=='string'||sourceKey(actual,kind)!==sourceKey(expected,kind))throw Error(label+'与该批次不一致');
 return url(expected,label,{folder:kind==='folder'});
}
function boundToRequest(payload,expected,kind,label){
 if(!expected)return;
 const key=sourceKey(expected,kind);
 if(!Array.isArray(payload.userLinks)||!payload.userLinks.some(link=>{try{return sourceKey(link,kind)===key}catch{return false}}))throw Error('最新回复没有关联本批次的'+label+'链接，未同步');
}
function readContract(text){
 if(typeof text!=='string'||text.length>500000)throw Error('最新回复内容无效或过长，未同步');
 const fenced=[...text.matchAll(/```etsy-demand\s*\n([\s\S]*?)```/g)];
 if(fenced.length){
  if(fenced.length!==1)throw Error('最新回复包含多个需求结果，请保留一个最终结果');
  try{return JSON.parse(fenced[0][1])}catch{throw Error('需求结果 JSON 不完整，请等待完整回复后同步')}
 }
 // Rendered ChatGPT code blocks omit Markdown fences. Read a balanced JSON
 // object as data, and require the exact schema instead of parsing prose counts.
 const candidates=[];
 for(let start=0;start<text.length;start++){
  if(text[start]!=='{')continue;
  let depth=0,string=false,escaped=false,end=start;
  for(;end<text.length;end++){
   const character=text[end];
   if(string){if(escaped)escaped=false;else if(character==='\\')escaped=true;else if(character==='"')string=false;continue}
   if(character==='"'){string=true;continue}
   if(character==='{')depth++;
   else if(character==='}'&&--depth===0){end++;break}
  }
  if(depth!==0)break;
  try{const value=JSON.parse(text.slice(start,end));if(value?.schema===schema)candidates.push(value)}catch{}
  start=end-1;
 }
 if(candidates.length!==1)throw Error(candidates.length?'最新回复包含多个需求结果，请保留一个最终结果':'最新回复缺少完整的双需求分析结果，请点击“分析需求”重新分析');
 return candidates[0];
}
function quantity(value,label){
 if(!Number.isSafeInteger(value)||value<0)throw Error(label+'须为非负整数，未覆盖原数据');
 return value;
}
function sum(values){
 const total=values.reduce((a,b)=>a+b,0);return quantity(total,'数量总计');
}
function notes(value,label='分析说明'){
 if(value===undefined||value===null)return [];
 const entries=typeof value==='string'?[value]:value;
 if(!Array.isArray(entries)||entries.length>100||entries.some(v=>typeof v!=='string'||v.length>10000))throw Error(label+'格式无效');
 const result=entries.map(v=>v.trim()).filter(Boolean);
 if(result.join('\n').length>10000)throw Error(label+'过长');
 return result;
}
function note(value,label){return notes(value,label).join('\n')}
function folderList(value,label,{images=false,basis='none'}={}){
 if(!Array.isArray(value)||value.length>200)throw Error(label+'清单不完整或超出范围');
 const names=new Set(),ids=new Set();
 return value.map(item=>{
  if(!isObject(item)||typeof item.name!=='string')throw Error(label+'名称格式无效');
  const name=item.name.trim();if(!name||name.length>250||/[\r\n]/.test(name))throw Error(label+'名称需为 1–250 个字且不能换行');
  const key=name.normalize('NFKC').replace(/\s+/g,' ').toLowerCase();
  const link=url(item.url,label,{folder:true,optional:true});
  const id=link?sourceKey(link,'folder'):'';
  if(names.has(key)||id&&ids.has(id))throw Error(label+'存在重复文件夹，请去重后同步');
  names.add(key);if(id)ids.add(id);
  const result={name,url:link};
  if(!images)return result;
  if(!isObject(item.types)||Object.keys(item.types).some(type=>!summaryTypes.includes(type)))throw Error('图片类型清单无效，请使用工作台支持的图片类型');
  const channel=basis==='document-plan'?'planned':'existing';
  result.types=Object.fromEntries(summaryTypes.map(type=>[type,{[channel]:own(item.types,type)?quantity(item.types[type],name+'的'+type):0}]));
  result.notes=note(item.notes,'图片需求说明');
  const other=own(item,'otherImageCount')?quantity(item.otherImageCount,'其他图片数量'):0;
  if(basis!=='folder-count'&&other)throw Error('文档需求不能使用已有其他图片数量');
  if(basis==='folder-count')result.otherImageCount=other;
  const total=sum(summaryTypes.map(type=>result.types[type][channel]).concat(other));
  if(own(item,'total')&&quantity(item.total,'图片总计')!==total)throw Error('图片总计与分类数量不一致，未同步');
  result[channel==='planned'?'plannedTotal':'existingTotal']=total;
  return result;
 });
}

function originalFields(data,source,folders,folderSource){
 if(!source){
  if(![undefined,null,''].includes(data.originalSource)||data.originalRequirements!==undefined&&data.originalRequirements!==null&&(!Array.isArray(data.originalRequirements)||data.originalRequirements.length))throw Error('原图需求来源与该批次不一致');
  return {};
 }
 if(!folderSource||!folders.length)throw Error('请先提供完整的文件夹需求清单，再分析原图制作需求');
 if(typeof data.originalSource!=='string'||originalRequirement({originalRequirement:data.originalSource})!==source)throw Error('原图需求来源与该批次不一致，请重新分析');
 if(!Array.isArray(data.originalRequirements)||data.originalRequirements.length!==folders.length)throw Error('原图需求须与文件夹清单数量、名称和顺序一致');
 const entries=data.originalRequirements.map((item,index)=>{
  if(!isObject(item)||typeof item.name!=='string'||item.name.trim()!==folders[index].name)throw Error('原图需求须与文件夹清单数量、名称和顺序一致');
  return {name:folders[index].name,count:quantity(item.count,folders[index].name+'的原图需求数量'),notes:note(item.notes,'原图需求说明')};
 });
 sum(entries.map(item=>item.count));
 return {originalSource:source,originalRequirements:entries};
}

export function parseDemandAnalysis(payload,record={}){
 if(!payload||payload.pending)throw Error('ChatGPT 仍在分析，请等待完整回复后同步');
 if(payload.error)throw Error(String(payload.error));
 const folderSource=String(record.doc||'').trim(),input=getImageRequirement(record),original=originalRequirement(record);
 if(original&&!folderSource)throw Error('原图制作需求需要文件夹需求文档作为命名清单');
 if(input.url&&!['document','folder'].includes(input.kind))throw Error('图片需求来源类型无效');
 const kind=input.url?input.kind:'none';
 if(!folderSource&&!input.url)throw Error('请先填写文件夹需求文档或图片需求来源');
 boundToRequest(payload,folderSource,'document','文件夹需求文档');
 boundToRequest(payload,input.url,kind,'图片需求来源');
 const data=readContract(payload.latestJson||payload.latestText||payload.text||'');
 if(!isObject(data)||data.schema!==schema)throw Error('需求结果版本不支持，请重新分析');
 const confirmedFolderSource=matchingSource(data.folderSource,folderSource,'document','文件夹需求文档');
 if(!isObject(data.imageSource)||data.imageSource.kind!==kind)throw Error('图片需求来源类型与该批次不一致');
 if(data.imageSource.usage!==input.usage)throw Error('图片需求模板模式与该批次不一致，请重新分析');
 const confirmedImageSource=matchingSource(data.imageSource.url,input.url,kind,'图片需求来源');
 const basis=input.usage==='shared-template'?'shared-template':kind==='document'?'document-plan':kind==='folder'?'folder-count':'none';
 const folders=folderList(data.folderRequirements,'文件夹需求');
 if(!folderSource&&folders.length)throw Error('未提供文件夹需求文档，不能推定文件夹需求');
 if(own(data,'folderCount')&&quantity(data.folderCount,'文件夹总数')!==folders.length)throw Error('文件夹总数与清单不一致，未同步');
 const originals=originalFields(data,original,folders,confirmedFolderSource);
 if(basis==='shared-template'){
  if(!Array.isArray(data.imageRequirements)||data.imageRequirements.length)throw Error('共用图片需求只应输出一份模板，图片需求分组清单须为空');
  if(!isObject(data.imageTemplate))throw Error('缺少完整的共用图片需求模板，请重新分析');
  const template=makeSharedImageTemplate(data.imageTemplate.types,{sourceUrl:confirmedImageSource,total:data.imageTemplate.total,otherImageCount:data.imageTemplate.otherImageCount??0});
  return sharedTemplateAnalysis({folders,...originals,folderSource:confirmedFolderSource,documentUrl:confirmedFolderSource,notes:notes(data.notes),warnings:[],source:'chatgpt',syncedAt:new Date().toISOString(),replyTitle:String(payload.title||'共用图片需求模板分析').slice(0,200)},template);
 }
 const groups=folderList(data.imageRequirements,'图片需求',{images:true,basis});
 if(kind==='none'&&groups.length)throw Error('未提供图片需求来源，不能推定图片数量');
 const channel=basis==='document-plan'?'planned':'existing';
 const types=Object.fromEntries(summaryTypes.map(type=>[type,{[channel]:sum(groups.map(group=>group.types[type][channel]))}]));
 const total=sum(groups.map(group=>group[channel==='planned'?'plannedTotal':'existingTotal']));
 const extra=kind==='folder'?sum(groups.map(group=>group.otherImageCount)):0;
 return {version:4,mode:'separated-demands',folderCount:folders.length,folders,groups,...originals,imageBasis:basis,folderSource:confirmedFolderSource,imageSource:{kind,url:confirmedImageSource},documentUrl:confirmedFolderSource,types,plannedTotal:basis==='document-plan'?total:0,existingTotal:basis==='folder-count'?total:0,otherImageCount:extra,notes:notes(data.notes),warnings:[],source:'chatgpt',syncedAt:new Date().toISOString(),replyTitle:String(payload.title||'文件夹需求与图片需求分析').slice(0,200)};
}
