import {alignImageGroups} from './folder-alignment.js';
import {folderKey} from './folder-names.js';
import {summaryTypes} from './analysis-summary.js';
import {originalRequirement,originalPlan} from './original-requirement.js';
function override(summary,folder){
 const overrides=summary.folderPlanOverrides||{};
 for(const f of [folder.namingFolder,folder,folder.sourceGroup].filter(Boolean)){
  const value=overrides[folderKey(f)]||overrides['name:'+String(f.sourceName||f.name||'')];if(value)return value;
 }
}
export function folderPlans(summary,folder){
 const blocked=summary.analysis?.imageBasis==='folder-count'||summary.analysis?.mode==='separated-demands'&&summary.analysis.imageBasis==='none',manual=blocked?{}:override(summary,folder)||{};
 return Object.fromEntries(summaryTypes.map(type=>[type,{planned:type==='原图'?originalPlan(summary,folder).planned:manual[type]??((summary.analysis?.mode==='document-plan'||['document-plan','shared-template'].includes(summary.analysis?.imageBasis))?folder.types?.[type]?.planned??0:0)}]));
}
export function planTotal(summary){
 const analysis=summary?.analysis;if(!analysis)return null;if(analysis.mode==='separated-demands'&&!['document-plan','shared-template'].includes(analysis.imageBasis)&&!originalRequirement(summary))return 0;
 const groups=analysis.mode==='separated-demands'?alignImageGroups(analysis).groups:analysis.groups?.length?analysis.groups:analysis.folders||[];
 return groups.reduce((sum,g)=>sum+summaryTypes.reduce((n,type)=>n+folderPlans(summary,g)[type].planned,0),0);
}
export function saveFolderPlans(summary,key,values){
 if(summary.analysis?.imageBasis==='folder-count')throw Error('图片统计来自真实文件，不能手动改为需求计划');
 if(summary.analysis?.mode==='separated-demands'&&summary.analysis.imageBasis==='none')throw Error('尚未填写图片需求，不能修改其他图片计划');
 const folder=(summary.analysis?.mode==='separated-demands'?alignImageGroups(summary.analysis).groups:summary.analysis?.groups?.length?summary.analysis.groups:summary.analysis?.folders||[]).find(f=>folderKey(f.namingFolder||f)===key);
 if(!folder)throw Error('文件夹已变化，请刷新后重试');
 const counts={};for(const type of summaryTypes){const v=values[type];if(v===undefined||String(v).trim()===''||!Number.isSafeInteger(Number(v))||Number(v)<0)throw Error('需求数量须为非负整数，请检查'+type);counts[type]=Number(v)}
 return {...summary,folderPlanOverrides:{...summary.folderPlanOverrides,[key]:counts,['name:'+String(folder.sourceName||folder.name)]:counts}};
}

export function saveFolderPlanCount(summary,key,type,value){
 if(summary.analysis?.imageBasis==='folder-count'&&!(type==='原图'&&originalRequirement(summary)))throw Error('图片统计来自真实文件，不能手动改为需求计划');
 if(summary.analysis?.mode==='separated-demands'&&summary.analysis.imageBasis==='none'&&!(type==='原图'&&originalRequirement(summary)))throw Error('尚未填写图片需求，不能修改其他图片计划');
 const folder=(summary.analysis?.mode==='separated-demands'?alignImageGroups(summary.analysis).groups:summary.analysis?.groups?.length?summary.analysis.groups:summary.analysis?.folders||[]).find(f=>folderKey(f.namingFolder||f)===key);
 if(!folder)throw Error('文件夹已变化，请刷新后重试');
 if(!summaryTypes.includes(type)||String(value).trim()===''||!Number.isSafeInteger(Number(value))||Number(value)<0)throw Error('需求数量须为非负整数');
 const counts={...override(summary,folder),[type]:Number(value)};
 return {...summary,folderPlanOverrides:{...summary.folderPlanOverrides,[key]:counts,['name:'+String(folder.sourceName||folder.name)]:counts}};
}
