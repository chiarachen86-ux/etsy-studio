import {summaryTypes} from './analysis-summary.js';
import {sharedTemplateGroups} from './shared-image-template.js';

function driveId(folder){
 try{const url=new URL(folder?.url||'');return url.hostname==='drive.google.com'?url.pathname.match(/\/drive\/(?:u\/\d+\/)?folders\/([^/?#]+)/)?.[1]||'':''}catch{return ''}
}
function normalizedName(folder){
 return String(folder?.name||'').normalize('NFKC').toLowerCase().replace(/[–—]/g,'-').replace(/\s+/g,' ').trim();
}
function englishTheme(folder){
 let name=normalizedName(folder);
 // Translation and an explicit product suffix do not change the theme identity.
 name=name.replace(/\([^()]*\p{Script=Han}[^()]*\)/gu,'');
 name=name.replace(/\s+-\s*.+$/u,'').replace(/\s*-\s*[^-]*\p{Script=Han}[^-]*$/u,'');
 // Drive download/copy suffixes are meaningful only as a trailing number.
 name=name.replace(/\s*\(\d+\)\s*$/u,'').replace(/\s+/g,' ').trim();
 return /[a-z]/i.test(name)?name:'';
}
function cloneTypes(types){return Object.fromEntries(Object.entries(types||{}).map(([type,count])=>[type,{...count}]))}
function emptyGroup(folder,basis){
 const channel=basis==='folder-count'?'existing':'planned';
 return {
  name:folder.name,url:folder.url||'',sourceName:folder.sourceName||folder.name,namingFolder:folder,
  types:Object.fromEntries(summaryTypes.map(type=>[type,{[channel]:0}])),
  ...(channel==='existing'?{otherImageCount:0,existingTotal:0}:{plannedTotal:0}),
  notes:basis==='none'?'尚未提供图片需求，数量暂按 0 显示。':'尚未匹配图片需求，数量暂按 0 显示。',
  matched:false,pending:true
 };
}

/**
 * Display one image group per naming folder, without changing source statistics.
 * Matching is one-to-one: Drive ID, full name, then a uniquely shared theme.
 * `namingFolder` is the stable display/edit identity; `sourceGroup` preserves the
 * original image identity for old manual-quantity keys and source explanations.
 */
export function alignImageGroups(analysis={}){
 const folders=Array.isArray(analysis.folders)?analysis.folders:[];
 const sources=Array.isArray(analysis.groups)?analysis.groups:[];
 if(analysis.imageBasis==='shared-template')return {groups:sharedTemplateGroups(folders,analysis.imageTemplate),unmatchedSources:[]};
 if(!folders.length)return {groups:[...sources],unmatchedSources:[]};
 const matches=new Map(),used=new Set();
 for(const key of [driveId,normalizedName,englishTheme]){
  const edges=new Map(),owners=new Map();
  for(let f=0;f<folders.length;f++){
   if(matches.has(f))continue;
   const value=key(folders[f]);if(!value)continue;
   const candidates=[];
   for(let s=0;s<sources.length;s++)if(!used.has(s)&&key(sources[s])===value){candidates.push(s);owners.set(s,(owners.get(s)||0)+1)}
   edges.set(f,candidates);
  }
  for(const [f,candidates] of edges)if(candidates.length===1&&owners.get(candidates[0])===1){matches.set(f,candidates[0]);used.add(candidates[0])}
 }
 const groups=folders.map((folder,index)=>{
  const sourceIndex=matches.get(index);if(sourceIndex===undefined)return emptyGroup(folder,analysis.imageBasis);
  const source=sources[sourceIndex];
  return {...source,name:folder.name,url:folder.url||source.url||'',sourceName:folder.sourceName||folder.name,
   sourceUrl:source.url||'',sourceGroup:source,namingFolder:folder,types:cloneTypes(source.types),matched:true,pending:!!source.pending};
 });
 return {groups,unmatchedSources:sources.filter((_,index)=>!used.has(index))};
}
