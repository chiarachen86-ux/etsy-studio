import {folderKey} from './folder-names.js';

const count=value=>Number.isSafeInteger(value)&&value>=0;
export function originalRequirement(record={}){
 const value=record.originalRequirement??record.sourceSummary?.originalRequirement??'';
 if(typeof value!=='string'||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))throw Error('原图制作需求须为文字，不能包含控制字符');
 const text=value.replace(/\r\n?/g,'\n').trim();
 if(text.length>8000)throw Error('原图制作需求最多 8000 个字');
 return text;
}
function manualOriginal(summary,folder){
 const overrides=summary.folderPlanOverrides||{};
 for(const item of [folder.namingFolder,folder,folder.sourceGroup].filter(Boolean)){
  const values=overrides[folderKey(item)]||overrides['name:'+String(item.sourceName||item.name||'')];
  if(count(values?.原图))return values.原图;
 }
}
export function originalPlan(summary={},folder={}){
 const source=originalRequirement(summary),analysis=summary.analysis||{};
 const manual=manualOriginal(summary,folder);
 if(!source){
  const enabled=analysis.mode==='document-plan'||['document-plan','shared-template'].includes(analysis.imageBasis);
  const blocked=analysis.imageBasis==='folder-count'||analysis.mode==='separated-demands'&&analysis.imageBasis==='none';
  return {planned:blocked?0:manual??(enabled&&count(folder.types?.原图?.planned)?folder.types.原图.planned:0),pending:false,notes:'',source:''};
 }
 const folders=analysis.folders||[],entries=analysis.originalRequirements;
 let matched;
 const verified=analysis.originalSource===source&&Array.isArray(entries)&&folders.length>0&&entries.length===folders.length&&entries.every((item,index)=>item?.name===folders[index]?.name&&count(item.count));
 if(verified){const target=folder.namingFolder||folder,index=folders.findIndex(item=>folderKey(item)===folderKey(target));if(index>=0)matched=entries[index]}
 const pending=!matched;
 return {planned:manual??matched?.count??0,pending,notes:typeof matched?.notes==='string'?matched.notes:'',source};
}
