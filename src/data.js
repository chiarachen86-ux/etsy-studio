import {originalRequirement} from './original-requirement.js';
import {canonicalTarget} from '../extension/core.js';
export const tables = ['profiles','batches','products','task_groups','image_assets','product_assets','qa_reviews','qa_issues','skills','custom_statuses','activity_logs'];
export const emptyTables = () => Object.fromEntries(tables.map(t=>[t,[]]));
export const emptyDb = () => ({batches:[],products:[],tasks:[],images:[],qa:[],trash:[]});
export const tableFor = {batch:'batches',product:'products',task:'task_groups',image:'image_assets',qa:'qa_reviews'};
export const kindFor = {batches:'batch',products:'product',tasks:'task',images:'image',qa:'qa'};
export const uuid = () => crypto.randomUUID();
export function safeUrl(value) {
  if (!value) return '';
  try { const u=new URL(value); return ['https:','http:'].includes(u.protocol) ? u.href : ''; } catch { return ''; }
}
export function validate(kind, r) {
  if(kind==='batch')originalRequirement(r);
  if(kind==='batch'){
    for(const key of ['originalTemplateUrl','originalGenerationTarget'])if(key in r&&(typeof r[key]!=='string'||r[key].length>4096||/[\r\n]/.test(r[key])))throw Error('原图模板或制作对话链接无效');
    if(r.originalTemplateUrl?.trim()){const u=new URL(r.originalTemplateUrl.trim());if(u.protocol!=='https:'||u.hostname!=='drive.google.com'||u.username||u.password||!/^\/drive\/(?:u\/\d+\/)?folders\/[A-Za-z0-9_-]+\/?$/.test(u.pathname))throw Error('固定原图模板须为 Google Drive 文件夹链接');}
    if(r.originalGenerationTarget?.trim())canonicalTarget(r.originalGenerationTarget.trim());
  }
  if(kind==='batch'&&r.imageRequirement){const {kind:source,url,usage}=r.imageRequirement;if(!['none','document','folder'].includes(source))throw Error('请选择图片需求来源');if(source!=='none'&&(!url||!safeUrl(url)))throw Error('请填写完整的图片需求链接');if(usage!==undefined){if(source!=='folder'||usage!=='shared-template')throw Error('图片需求模板模式无效');const parsed=new URL(url);if(parsed.protocol!=='https:'||parsed.hostname!=='drive.google.com'||parsed.username||parsed.password||!/^\/drive\/(?:u\/\d+\/)?folders\/[A-Za-z0-9_-]+\/?$/.test(parsed.pathname))throw Error('共用图片需求模板须为 Google Drive 文件夹链接');}}
  if (['batch','product'].includes(kind) && !r.name?.trim()) throw Error('请填写名称');
  if (kind==='product' && !r.batch) throw Error('请选择所属批次');
  if (['task','image','qa'].includes(kind) && !r.product) throw Error('请选择所属产品');
  if (kind==='image' && !r.name?.trim()) throw Error('请填写图片名称');
  if (kind==='task') {
    if (!r.type) throw Error('请选择图片类型');
    if (!Number.isInteger(r.planned)||!Number.isInteger(r.done)||r.planned<0||r.done<0||r.done>r.planned) throw Error('数量须为非负整数，完成数量不能超过计划数量');
  }
  if (kind==='qa' && (!r.name?.trim() || !Number.isInteger(r.rework)||r.rework<0)) throw Error('请填写图片名称和有效的返工次数');
  for (const k of ['doc','folder','source','output','url']) if(r[k]&&!safeUrl(r[k])) throw Error('链接须为完整的 http 或 https 地址');
}
export function toRow(kind,r) {
  const base={id:r.id};
  if(kind==='batch') return {...base,...('saveAddress' in r||'imageRequirement' in r||'originalRequirement' in r||'originalTemplateUrl' in r||'originalGenerationTarget' in r?{source_summary:{...r.sourceSummary,...('saveAddress' in r?{saveAddress:r.saveAddress.trim()}:{}),...('imageRequirement' in r?{imageRequirement:r.imageRequirement}:{}),...('originalRequirement' in r?{originalRequirement:originalRequirement(r)}:{}),...('originalTemplateUrl' in r?{originalTemplateUrl:r.originalTemplateUrl.trim()}:{}),...('originalGenerationTarget' in r?{originalGenerationTarget:r.originalGenerationTarget.trim()}:{})}}:{}),name:r.name,doc_url:r.sourceType==='folder'?null:r.doc||null,source_type:r.sourceType||'document',folder_url:r.sourceType==='folder'?r.folder||null:null,status:r.status||'待开始',notes:r.notes||'',...(r.date?{created_at:r.date+'T12:00:00Z'}:{})};
  if(kind==='product') return {...base,batch_id:r.batch,name:r.name,product_type:r.type||'',folder_url:r.folder||null,source_url:r.source||null,notes:r.notes||''};
  if(kind==='task') return {...base,product_id:r.product,image_type:r.type,planned_count:r.planned,completed_count:r.done,skill_name:r.skill||'',status:r.status||'待开始',output_folder_url:r.output||null,notes:r.notes||''};
  if(kind==='image') return {...base,product_id:r.product,task_group_id:r.task||null,image_name:r.name,image_type:r.type||'其他',drive_url:r.url||null,status:r.status||'待检查'};
  if(kind==='qa') return {...base,image_asset_id:r.image,result:r.result||'待检查',rework_count:r.rework||0,issue_summary:r.issues||''};
  throw Error('未知记录类型');
}
export function toUi(kind,r,raw) {
  if(kind==='batch') return {id:r.id,name:r.name,doc:r.doc_url||'',sourceType:r.source_type||'document',folder:r.folder_url||'',sourceSummary:r.source_summary||{},saveAddress:r.source_summary?.saveAddress||'',imageRequirement:r.source_summary?.imageRequirement||{kind:'none',url:''},originalRequirement:r.source_summary?.originalRequirement||'',originalTemplateUrl:r.source_summary?.originalTemplateUrl||'',originalGenerationTarget:r.source_summary?.originalGenerationTarget||'',status:r.status,date:r.created_at?.slice(0,10)||'',notes:r.notes||''};
  if(kind==='product') return {id:r.id,batch:r.batch_id,name:r.name,type:r.product_type||'',folder:r.folder_url||'',source:r.source_url||'',notes:r.notes||''};
  if(kind==='task') return {id:r.id,product:r.product_id,type:r.image_type,planned:r.planned_count,done:r.completed_count||0,status:r.status,skill:r.skill_name||'',output:r.output_folder_url||'',notes:r.notes||''};
  if(kind==='image') return {id:r.id,product:r.product_id,task:r.task_group_id||'',name:r.image_name,type:r.image_type||'其他',url:r.drive_url||'',status:r.status};
  const im=raw.image_assets.find(i=>i.id===r.image_asset_id);
  return {id:r.id,image:r.image_asset_id,product:im?.product_id||'',name:im?.image_name||'图片记录',type:im?.image_type||'其他',url:im?.drive_url||'',result:r.result,rework:r.rework_count,issues:r.issue_summary||''};
}
export function toDb(raw) {
  const db=emptyDb();
  for(const [col,kind] of Object.entries(kindFor)) for(const r of raw[tableFor[kind]]) {
    const ui=toUi(kind,r,raw);
    if(r.deleted_at) db.trash.push({id:r.id,kind:col,record:ui,deleted:r.deleted_at});
    else db[col].push(ui);
  }
  // Never show descendants while their parent is in the recycle bin.
  db.products=db.products.filter(p=>db.batches.some(b=>b.id===p.batch));
  const activeProducts=new Set(db.products.map(p=>p.id));
  for(const col of ['tasks','images','qa']) db[col]=db[col].filter(r=>activeProducts.has(r.product));
  return db;
}
function children(raw, table, id) {
  const list=[];
  const add=(t,key)=>raw[t].filter(r=>r[key]===id).forEach(r=>list.push([t,r]));
  if(table==='batches') add('products','batch_id');
  if(table==='products') {add('task_groups','product_id');add('image_assets','product_id');add('product_assets','product_id');}
  if(table==='image_assets') add('qa_reviews','image_asset_id');
  return list;
}
export function recycleOps(raw,kind,id,restore=false,now=new Date().toISOString()) {
  const table=tableFor[kind],root=raw[table]?.find(r=>r.id===id);
  if(!root) throw Error('记录已不存在，请刷新');
  if(restore) {
    const parent=table==='products'?raw.batches.find(r=>r.id===root.batch_id):['task_groups','image_assets','product_assets'].includes(table)?raw.products.find(r=>r.id===root.product_id):table==='qa_reviews'?raw.image_assets.find(r=>r.id===root.image_asset_id):null;
    if(parent?.deleted_at) throw Error('请先恢复所属批次、产品或图片');
  }
  const queue=[[table,root]],seen=new Set(),ops=[];
  for(let n=0;n<queue.length;n++) {
    const [t,r]=queue[n],key=t+':'+r.id;if(seen.has(key))continue;seen.add(key);
    queue.push(...children(raw,t,r.id));
    if((restore&&r.deleted_at===root.deleted_at)||(!restore&&!r.deleted_at)) ops.push({table:t,action:'update',row:{id:r.id,deleted_at:restore?null:now,updated_at:now}});
  }
  return ops;
}
export function purgeOps(raw,kind,id) {
  const ops=[];
  if(kind==='task') for(const r of raw.image_assets.filter(r=>r.task_group_id===id)) ops.push({table:'image_assets',action:'update',row:{id:r.id,task_group_id:null,updated_at:new Date().toISOString()}});
  return [...ops,{table:tableFor[kind],action:'delete',row:{id}}];
}
// Exports business fields only: never sessions, provider tokens, API keys or credentials.
export function backup(raw) {
  return {version:2,exportedAt:new Date().toISOString(),tables:Object.fromEntries(tables.map(t=>[t,raw[t].map(({user_id,...row})=>row)]))};
}
const allowedFields={
 batches:['id','name','doc_url','source_type','folder_url','source_summary','status','notes','created_at','updated_at','deleted_at'],
 products:['id','batch_id','name','product_type','description','generation_method','folder_url','source_url','template_url','font_url','current_stage','status','notes','sort_order','created_at','updated_at','deleted_at'],
 task_groups:['id','product_id','image_type','planned_count','completed_count','skill_name','dependency','status','output_folder_url','notes','sort_order','created_at','updated_at','deleted_at'],
 image_assets:['id','product_id','task_group_id','image_name','image_type','drive_file_id','drive_url','preview_url','status','sort_order','created_at','updated_at','deleted_at'],
 product_assets:['id','product_id','asset_type','display_name','drive_file_id','drive_url','preview_url','mime_type','notes','created_at','updated_at','deleted_at'],
 qa_reviews:['id','image_asset_id','result','subject_proportion','font_match','product_shape','text_accuracy','material_perspective','composition','issue_summary','rework_count','confirmed_at','created_at','updated_at','deleted_at'],
 qa_issues:['id','qa_review_id','issue_type','description','resolution','resolved_at','created_at'],
 skills:['id','name','category','notes','is_active','created_at','updated_at','deleted_at'],
 custom_statuses:['id','entity_type','label','color','sort_order','created_at'],
 activity_logs:['id','entity_type','entity_id','action','details','created_at']
};
export function importOps(parsed,makeId=uuid) {
  let raw;
  if(parsed.version===2&&parsed.tables) raw={...emptyTables(),...parsed.tables};
  else {
    const d=parsed.data||parsed;raw=emptyTables();
    if(!['batches','products','tasks'].every(c=>Array.isArray(d[c]))) throw Error('备份格式不正确');
    const collections=Object.fromEntries(Object.entries(kindFor).map(([c])=>[c,[...(d[c]||[])]]));
    for(const x of d.trash||[]) { if(!collections[x.kind]||!x.record)throw Error('回收站记录格式不正确');collections[x.kind].push({...x.record,_deleted:x.deleted}); }
    for(const [col,kind] of Object.entries(kindFor)) for(const old of collections[col]) {
      const r={...old,id:old.id||makeId()};validate(kind,r);
      if(kind==='qa') {r.image=makeId();raw.image_assets.push({...toRow('image',r),id:r.image,deleted_at:r._deleted||null});}
      raw[tableFor[kind]].push({...toRow(kind,r),...(r._deleted?{deleted_at:r._deleted}:{})});
    }
  }
  const maps=Object.fromEntries(Object.keys(allowedFields).map(t=>[t,new Map()]));
  for(const t of Object.keys(allowedFields)) {
    if(!Array.isArray(raw[t]))throw Error('备份表格式不正确：'+t);
    for(const r of raw[t]) {if(!r||typeof r.id!=='string'||maps[t].has(r.id))throw Error('备份含无效或重复 ID');maps[t].set(r.id,makeId());}
  }
  const refs={batch_id:'batches',product_id:'products',task_group_id:'task_groups',image_asset_id:'image_assets',qa_review_id:'qa_reviews'};
  const ops=[];
  for(const t of Object.keys(allowedFields)) for(const r of raw[t]) {
    const row=Object.fromEntries(Object.entries(r).filter(([k])=>allowedFields[t].includes(k)));row.id=maps[t].get(r.id);
    for(const [key,parent] of Object.entries(refs)) if(row[key]) {const replacement=maps[parent].get(row[key]);if(!replacement)throw Error('备份缺少关联记录：'+key);row[key]=replacement;}
    if(t==='activity_logs'&&row.entity_id) {const parent={batch:'batches',product:'products',task:'task_groups',image:'image_assets',qa:'qa_reviews'}[row.entity_type];row.entity_id=parent?maps[parent].get(row.entity_id)||null:null;}
    ops.push({table:t,action:'insert',row});
  }
  if(ops.length>10000)throw Error('一次最多恢复 10000 条记录');
  return ops;
}
