import {summaryTypes} from './analysis-summary.js';

const own=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
function count(value,label){if(!Number.isSafeInteger(value)||value<0)throw Error(label+'须为非负整数');return value}
const total=values=>count(values.reduce((sum,value)=>sum+value,0),'图片需求总数');
function folderSource(value){
 let parsed;try{parsed=new URL(value)}catch{throw Error('图片需求模板须使用完整 Google Drive 文件夹链接')}
 const id=parsed.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]+)\/?$/)?.[1];
 if(parsed.protocol!=='https:'||parsed.hostname!=='drive.google.com'||parsed.username||parsed.password||!id)throw Error('图片需求模板须使用 Google Drive 文件夹链接');
 return {id,url:parsed.href};
}
export function makeSharedImageTemplate(types,{sourceUrl,total:expected,otherImageCount=0}={}){
 if(!object(types)||Object.keys(types).some(type=>!summaryTypes.includes(type)))throw Error('图片需求模板类型清单无效');
 const other=count(otherImageCount,'未分类图片数量');
 if(other)throw Error('图片需求模板仍有未分类图片，请先确认图片类型后同步');
 const values=Object.fromEntries(summaryTypes.map(type=>[type,own(types,type)?count(types[type],type+'模板数量'):0]));
 const plannedTotal=total(Object.values(values));
 if(expected!==undefined&&count(expected,'模板图片总数')!==plannedTotal)throw Error('图片需求模板总数与分类数量不一致');
 return {types:Object.fromEntries(summaryTypes.map(type=>[type,{planned:values[type]}])),plannedTotal,otherImageCount:0,sourceUrl:folderSource(sourceUrl).url};
}
function checkedTemplate(template){
 if(!object(template)||!object(template.types)||Object.keys(template.types).some(type=>!summaryTypes.includes(type)))throw Error('缺少完整的共用图片需求模板');
 return makeSharedImageTemplate(Object.fromEntries(summaryTypes.map(type=>[type,template.types[type]?.planned??0])),{sourceUrl:template.sourceUrl,total:count(template.plannedTotal,'模板图片总数'),otherImageCount:template.otherImageCount??0});
}
export function sharedTemplateGroups(folders,template){
 const source=checkedTemplate(template);
 if(!Array.isArray(folders))throw Error('文件夹需求清单无效');
 return folders.map(folder=>({name:folder.name,url:folder.url||'',sourceName:folder.name,namingFolder:{...folder},types:Object.fromEntries(summaryTypes.map(type=>[type,{planned:source.types[type].planned}])),plannedTotal:source.plannedTotal,existingTotal:0,otherImageCount:0,matched:true,pending:false}));
}
export function sharedTemplateAnalysis(analysis,template){
 const source=checkedTemplate(template),folders=analysis?.folders;
 if(!Array.isArray(folders)||!folders.length)throw Error('请先提供文件夹需求清单，再应用共用图片需求模板');
 const groups=sharedTemplateGroups(folders,source),types=Object.fromEntries(summaryTypes.map(type=>[type,{planned:count(source.types[type].planned*folders.length,type+'需求总数')}]));
 return {...analysis,version:5,mode:'separated-demands',folderCount:folders.length,groups,imageBasis:'shared-template',imageTemplate:source,imageSource:{kind:'folder',url:source.sourceUrl,usage:'shared-template'},types,plannedTotal:count(source.plannedTotal*folders.length,'图片需求总数'),existingTotal:0,otherImageCount:0};
}

// This is an explicit conversion of one already-verified source into a shared
// production template. Merely reading a folder never opts another batch in.
export function applySharedImageTemplate(summary,imageRequirement){
 if(imageRequirement?.kind!=='folder'||imageRequirement.usage!=='shared-template')throw Error('请明确选择共用图片需求模板模式');
 const requested=folderSource(imageRequirement.url),analysis=summary?.analysis;
 if(!analysis||analysis.imageSource?.kind!=='folder'||folderSource(analysis.imageSource.url).id!==requested.id)throw Error('已验证的图片统计来源与本批次模板链接不一致');
 let template;
 if(analysis.imageBasis==='shared-template'){
  if(folderSource(analysis.imageTemplate?.sourceUrl).id!==requested.id)throw Error('图片需求模板来源不一致');
  const previous=checkedTemplate(analysis.imageTemplate);template={...previous,sourceUrl:requested.url};
 }else{
  if(analysis.imageBasis!=='folder-count'||!Array.isArray(analysis.groups))throw Error('请先完整读取并统计该图片文件夹，再应用共用模板');
  const values=Object.fromEntries(summaryTypes.map(type=>[type,0]));let other=0;
  for(const group of analysis.groups){
   if(!object(group.types)||Object.keys(group.types).some(type=>!summaryTypes.includes(type)))throw Error('已验证的图片类型清单无效');
   const quantities=summaryTypes.map(type=>count(group.types[type]?.existing??0,type+'实际图片数量'));
   const extra=count(group.otherImageCount??0,'未分类图片数量'),groupTotal=total([...quantities,extra]);
   if(group.existingTotal!==undefined&&count(group.existingTotal,'来源图片总数')!==groupTotal)throw Error('图片来源统计不完整或总数不一致');
   summaryTypes.forEach((type,index)=>values[type]=count(values[type]+quantities[index],type+'模板数量'));other=count(other+extra,'未分类图片数量');
  }
  const existingTotal=total([...Object.values(values),other]);
  if(count(analysis.existingTotal,'已验证图片总数')!==existingTotal)throw Error('图片来源统计不完整或总数不一致');
  template=makeSharedImageTemplate(values,{sourceUrl:requested.url,total:existingTotal,otherImageCount:other});
 }
 const next=sharedTemplateAnalysis(analysis,template);
 return {...summary,imageRequirement:{kind:'folder',url:requested.url,usage:'shared-template'},analysis:{...next,notes:['全部文件夹共用这套图片制作需求；模板来源图片不作为各文件夹的已有或已完成图片。'],warnings:[],syncedAt:new Date().toISOString()}};
}
