import {folderCreationRecord,folderDestination} from './folder-destination.js';
import {alignImageGroups} from './folder-alignment.js';
import {folderPlans,planTotal} from './folder-plans.js';
import {folderKey,folderName} from './folder-names.js';
import {summaryTypes} from './analysis-summary.js';
import {completionProgress} from './completion-progress.js';
import {originalPlan,originalRequirement} from './original-requirement.js';
import {originalGenerationRequest,originalGenerationTarget} from './original-generation.js';
import {batchAddressState} from './batch-address.js';
import {originalTemplatePrompt} from './original-template-prompt.js';
import {IMAGE_PRODUCTION_TYPES,imageGenerationRequest,imageGenerationTarget,imageProductionSettings} from './image-production.js';
import {imageTemplatePrompt} from './image-production-prompt.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=n=>Number.isInteger(n)&&n>=0?String(n):'0';
const progressCell=(progress,type,planned)=>{
   if(!progress)return '<span class="muted">待统计</span>';
   const done=progress.counts?.[type]||0,percent=planned?Math.min(100,Math.round(done/planned*100)):0;
   return '<span data-completion-count="'+esc(type)+'">'+number(done)+' / '+number(planned)+'</span>'+(planned?'<span class="muted"> · '+percent+'%</span>':done?'<span class="muted"> · 未设需求</span>':'');
  };
function analysisGroups(batch){
 const a=batch?.sourceSummary?.analysis;if(!a)return [];
 return a.mode==='separated-demands'?alignImageGroups(a).groups:a.groups?.length?a.groups:a.folders?.map(f=>({...f,types:{}}))||[];
}
function productionDestination(b){
 const originalAddress=batchAddressState(b,b);
 return [b.doc,originalAddress.saveAddress].find(value=>{
   if(!value?.trim())return false;
   try{return folderDestination(value.trim()).provider==='drive'}catch{return false}
  })?.trim();
}

function imageInstructionPanel(batch,selected,type,planned,templateUrl,target){
 const destination=productionDestination(batch);
 const folder=selected.namingFolder||selected;
 const name=folderName(batch.sourceSummary,folder);
 const progress=completionProgress(batch,folder);
 const child=folderCreationRecord(batch,folderKey(folder));
 const childUrl=progress?.url||child?.url;
 const source=childUrl||destination;
 const template=templateUrl||destination;
 const skill=type==='品种选择图'?'「品种选择图」Skill（create-pet-breed-choices）':'「全套图」Skill（replace-pet-air-freshener-suite）';
 const shortPrompt=type==='风格选择图';
 const instruction=shortPrompt?'调用说明图复制skill':`请调用${skill}，本次只制作「${type}」。以{${template||'模板待填写'}}为模板，原图文件在{${source||'请填写文件夹链接'}}${childUrl ? '内的原图目录' : '中「'+name+'」对应的原图目录'}，帮我制作新的{${number(planned)}}张${type}。生成完成后，自动上传至{${destination||'请填写文件夹链接'}}中「${name}」对应的文件夹内。上传完成后核对文件数量，并反馈实际上传结果。`;
 const id='image-instruction-'+batch.id+'-'+type;
 const open=target
  ? '<a class="btn" target="_blank" rel="noopener noreferrer" href="'+esc(target)+'">打开指定对话</a>'
  : '<button type="button" class="btn" disabled title="请先配置制作对话">打开指定对话</button>';
 return '<div data-image-instruction-panel><label for="'+esc(id)+'">'+esc(type)+'制作需求</label>'+
  '<textarea id="'+esc(id)+'" data-image-instruction readonly rows="'+(shortPrompt?1:5)+'" style="width:100%;box-sizing:border-box">'+esc(instruction)+'</textarea>'+
  '<div class="actions"><button type="button" class="btn" data-action="copy-image-instruction"'+(shortPrompt||destination?'':' disabled title="请先填写批次的 Google Drive 文件夹链接"')+'>复制指令</button>'+open+'</div></div>';
}

export function originalProductionPanel(b,selectedFolderKey,{completionState={},generationState={},deletionState={}}={}){
 const matches=analysisGroups(b).filter(group=>folderKey(group.namingFolder||group)===selectedFolderKey),selected=matches[0];
 if(matches.length!==1||typeof selectedFolderKey!=='string'||!selectedFolderKey)throw Error('文件夹已变化，请返回统计表重新打开原图操作');
 const originalText=originalRequirement(b),original=originalPlan(b.sourceSummary,selected);
  let generationError='',pilotError='',generationTarget='',allRequest,pilotRequest;try{allRequest=originalGenerationRequest(b,{scope:'all'});generationTarget=originalGenerationTarget(b)}catch(error){generationError=error.message;try{generationTarget=originalGenerationTarget(b)}catch{}}
  try{pilotRequest=originalGenerationRequest(b,{scope:'pilot',folderKey:selectedFolderKey})}catch(error){pilotError=error.message}
  const generation=generationState,recentJob=(b.sourceSummary?.originalGenerationJobs||[]).at(-1),generationBusy=!!generation.running||!!completionState.running||!!deletionState.running;
  const generationJobs=b.sourceSummary?.originalGenerationJobs||[],unresolved=job=>['preparing','queued','clicked','uncertain'].includes(job.state),allPending=generationJobs.some(job=>job.signature===allRequest?.signature&&unresolved(job)),allSent=generationJobs.some(job=>job.signature===allRequest?.signature&&job.state==='sent'),pilotPending=generationJobs.some(job=>job.signature===pilotRequest?.signature&&(unresolved(job)||job.state==='sent'));
  let html='<section class="original-stage" data-original-stage><div class="row"><h3>原图</h3><div class="actions"><button class="btn" data-action="generate-originals-pilot" data-id="'+esc(b.id)+'" data-folder-key="'+esc(selectedFolderKey)+'" '+(generationBusy||pilotError||pilotPending?'disabled':'')+'>先试做1张</button><button class="btn primary" data-action="generate-originals-all" data-id="'+esc(b.id)+'" '+(generationBusy||generationError||allPending||allSent?'disabled':'')+'>制作全部品种</button>'+(allSent?'<button class="btn" data-action="resume-originals" data-id="'+esc(b.id)+'" '+(generationBusy||generationError||allPending?'disabled':'')+'>核对后只补缺项</button>':'')+'</div></div>';
  html+='<h4 data-original-folder-label>'+esc(folderName(b.sourceSummary,selected.namingFolder||selected))+'</h4><div class="stats original-summary" data-original-summary data-folder-key="'+esc(selectedFolderKey)+'"><div><span class="muted">需求数量</span><strong data-original-quantity>'+number(folderPlans(b.sourceSummary,selected).原图.planned)+'</strong></div><div><span class="muted">完成进度</span><strong data-original-progress>'+progressCell(completionProgress(b,selected.namingFolder||selected),'原图',folderPlans(b.sourceSummary,selected).原图.planned)+'</strong></div></div><p class="muted">以下原图制作需求为本批次所有品种共用；试做仅针对当前文件夹，制作全部品种按本批次完整名单执行。</p>';
  if(original.pending)html+='<p class="notice">原图制作需求待分析；已手动保存的数量保留，其余 0 为占位。点击“分析需求”后同步结果。</p>';
  if(original.notes)html+='<p class="muted" style="white-space:pre-wrap">'+esc(original.notes)+'</p>';
  const originalAddress=batchAddressState(b,b),originalPrompt=originalText||originalTemplatePrompt(originalAddress.originalTemplateUrl),originalDisabled=generationBusy?'disabled':'',requirementId='original-requirement-'+b.id,templateId='original-template-'+b.id;
  const planned=folderPlans(b.sourceSummary,selected).原图.planned;
  const template=originalAddress.originalTemplateUrl;
  const source=selected.sourceUrl||selected.sourceGroup?.url||template;
  const destination=productionDestination(b);
  const instruction=`请调用「生成原图」Skill（generate-pet-originals），本次只制作「${folderName(b.sourceSummary,selected.namingFolder||selected)}」的原图。以{${template||'模板待填写'}}为模板，原图文件在{${source||'原图文件位置待填写'}}，帮我制作新的{${number(planned)}}张原图。生成完成后，自动上传至{${destination||'请填写文件夹链接'}}中对应的文件夹内。上传完成后核对文件数量，并反馈实际上传结果。`;
  const instructionId='original-instruction-'+b.id;
  html+='<label for="'+esc(instructionId)+'">原图制作需求</label><textarea id="'+esc(instructionId)+'" data-original-instruction readonly rows="5" style="width:100%;box-sizing:border-box">'+esc(instruction)+'</textarea><div class="actions"><button type="button" class="btn" data-action="copy-original-prompt"'+(destination?'':' disabled title="请先填写批次的 Google Drive 文件夹链接"')+'>复制指令</button>'+(generationTarget?'<a class="btn" target="_blank" rel="noopener noreferrer" href="'+esc(generationTarget)+'">打开指定对话</a>':'<button type="button" class="btn" disabled>打开指定对话</button>')+'</div><details><summary>自动制作设置</summary>';
  html+='<form data-original-editor data-batch-id="'+esc(b.id)+'" data-original-unsaved="false"><label for="'+esc(requirementId)+'">自动制作规则</label><textarea id="'+esc(requirementId)+'" name="originalRequirement" data-original-requirement data-original-unsaved="false" maxlength="8000" rows="8" style="width:100%;box-sizing:border-box" '+originalDisabled+'>'+esc(originalPrompt)+'</textarea>'+(originalAddress.sharedTemplate?'<p class="muted">固定原图模板使用上方同一个文件夹链接。</p>':'<label for="'+esc(templateId)+'">固定原图模板文件夹链接</label><input id="'+esc(templateId)+'" name="originalTemplateUrl" type="url" data-original-template data-original-unsaved="false" value="'+esc(originalAddress.originalTemplateUrl)+'" style="width:100%;box-sizing:border-box" '+originalDisabled+'>')+'<div class="actions"><button type="button" class="btn" data-action="generate-original-prompt" data-id="'+esc(b.id)+'" '+originalDisabled+'>生成 / 更新提示词</button><button type="button" class="btn" data-action="copy-original-rules" data-id="'+esc(b.id)+'" '+originalDisabled+'>复制提示词</button><button type="submit" class="btn primary" data-id="'+esc(b.id)+'" '+originalDisabled+'>保存原图需求</button></div><p class="muted" data-original-save-state role="status"></p></form>';
  html+='</details>';
  let templateHref='';try{const folder=folderDestination(b.originalTemplateUrl||b.sourceSummary?.originalTemplateUrl);if(folder.provider==='drive')templateHref=folder.url}catch{}
  if(templateHref)html+='<p class="muted">固定模板：<a target="_blank" rel="noopener noreferrer" href="'+esc(templateHref)+'">打开模板文件夹 ↗</a> · 只使用其中原图，按对应品种替换宠物图案。</p>';
  if(generationError)html+='<p class="muted">'+esc(generationError)+'；请在本板块设置模板和制作需求。通过 GPT 创建对应文件夹后，点击“刷新完成进度”核对真实目录。</p>';
  html+='<p class="muted" role="status" data-original-generation-status="'+esc(b.id)+'">'+esc(generation.message||(recentJob?.state==='sent'?'原图制作指令已发送；实际生成和上传数量以完成进度为准。':recentJob&&['preparing','queued','clicked','uncertain'].includes(recentJob.state)?'上一条制作指令状态待核对，请先打开制作对话检查。':''))+'</p>';
  return html+'</section>';
}

export function imageProductionPanel(b,selectedFolderKey,imageType,{completionState={},generationState={},deletionState={}}={}){
 if(imageType==='原图'||!summaryTypes.includes(imageType))throw Error('该图片类型暂不支持制作操作');
 const matches=analysisGroups(b).filter(group=>folderKey(group.namingFolder||group)===selectedFolderKey),selected=matches[0];
 if(matches.length!==1||typeof selectedFolderKey!=='string'||!selectedFolderKey)throw Error('文件夹已变化，请返回统计表重新打开'+imageType+'操作');
 const automatic=IMAGE_PRODUCTION_TYPES.includes(imageType);
 const settings=automatic?imageProductionSettings(b,imageType):{};
 const planned=folderPlans(b.sourceSummary,selected)[imageType].planned;
 let generationError='',pilotError='',generationTarget='',allRequest,pilotRequest;
 if(automatic){
 try{allRequest=imageGenerationRequest(b,{imageType,scope:'all'});generationTarget=imageGenerationTarget(b,imageType)}catch(error){generationError=error.message;try{generationTarget=imageGenerationTarget(b,imageType)}catch{}}
 try{pilotRequest=imageGenerationRequest(b,{imageType,scope:'pilot',folderKey:selectedFolderKey})}catch(error){pilotError=error.message}
 }
 if(!generationTarget){try{generationTarget=originalGenerationTarget(b)}catch{}}
 const jobs=(b.sourceSummary?.imageGenerationJobs||[]).filter(job=>job.imageType===imageType),recentJob=jobs.at(-1),generationBusy=!!generationState.running||!!completionState.running||!!deletionState.running;
 const unresolved=job=>['preparing','queued','clicked','uncertain'].includes(job.state),allPending=jobs.some(job=>job.signature===allRequest?.signature&&unresolved(job)),allSent=jobs.some(job=>job.signature===allRequest?.signature&&job.state==='sent'),pilotPending=jobs.some(job=>job.signature===pilotRequest?.signature&&(unresolved(job)||job.state==='sent'));
 const attributes=' data-id="'+esc(b.id)+'" data-image-type="'+esc(imageType)+'"',disabled=generationBusy?'disabled':'',requirementId='image-requirement-'+b.id+'-'+imageType,templateId='image-template-'+b.id+'-'+imageType;
 let html=automatic?'<section class="image-stage" data-image-stage data-image-type="'+esc(imageType)+'"><div class="row"><h3>'+esc(imageType)+'</h3><div class="actions"><button type="button" class="btn" data-action="generate-image-pilot"'+attributes+' data-folder-key="'+esc(selectedFolderKey)+'" '+(generationBusy||pilotError||pilotPending?'disabled':'')+'>先试做1张</button><button type="button" class="btn primary" data-action="generate-image-all"'+attributes+' '+(generationBusy||generationError||allPending||allSent?'disabled':'')+'>制作全部品种</button>'+(allSent?'<button type="button" class="btn" data-action="resume-image"'+attributes+' '+(generationBusy||generationError||allPending?'disabled':'')+'>只补缺项</button>':'')+'</div></div>':'<section class="image-stage" data-image-stage data-image-type="'+esc(imageType)+'">';
 html+='<h4 data-image-folder-label>'+esc(folderName(b.sourceSummary,selected.namingFolder||selected))+'</h4><div class="stats image-summary" data-image-summary data-image-type="'+esc(imageType)+'" data-folder-key="'+esc(selectedFolderKey)+'"><div><span class="muted">需求数量</span><strong data-image-quantity>'+number(planned)+'</strong></div><div><span class="muted">完成进度</span><strong data-image-progress>'+progressCell(completionProgress(b,selected.namingFolder||selected),imageType,planned)+'</strong></div></div>';
 html+=imageInstructionPanel(b,selected,imageType,planned,settings.templateUrl,generationTarget);
 if(!automatic)return html+'</section>';
 html+='<details><summary>自动制作设置</summary><p class="muted">以下规则为本批次所有品种共用；试做仅针对当前文件夹，制作全部品种按本批次完整名单执行。</p>';
 html+='<form data-image-editor data-image-type="'+esc(imageType)+'" data-batch-id="'+esc(b.id)+'" data-image-unsaved="false"><label for="'+esc(requirementId)+'">'+esc(imageType)+'自动制作规则</label><textarea id="'+esc(requirementId)+'" name="imageRequirement" data-image-requirement data-image-unsaved="false" maxlength="8000" rows="8" style="width:100%;box-sizing:border-box" '+disabled+'>'+esc(settings.requirement||imageTemplatePrompt(settings.templateUrl,imageType))+'</textarea><label for="'+esc(templateId)+'">固定'+esc(imageType)+'模板文件夹链接</label><input id="'+esc(templateId)+'" name="imageTemplateUrl" type="url" data-image-template data-image-unsaved="false" value="'+esc(settings.templateUrl)+'" style="width:100%;box-sizing:border-box" '+disabled+'><div class="actions"><button type="button" class="btn" data-action="generate-image-prompt"'+attributes+' '+disabled+'>生成 / 更新提示词</button><button type="button" class="btn" data-action="copy-image-prompt"'+attributes+' '+disabled+'>复制提示词</button><button type="submit" class="btn primary"'+attributes+' '+disabled+'>保存'+esc(imageType)+'需求</button></div><p class="muted" data-image-save-state role="status"></p></form>';
 html+='</details>';
 let templateHref='';try{const folder=folderDestination(settings.templateUrl);if(folder.provider==='drive')templateHref=folder.url}catch{}
 if(templateHref)html+='<p class="muted">固定模板：<a target="_blank" rel="noopener noreferrer" href="'+esc(templateHref)+'">打开'+esc(imageType)+'模板文件夹 ↗</a> · 仅用于本批次'+esc(imageType)+'制作。</p>';
 if(generationError)html+='<p class="muted">'+esc(generationError)+'；请在本板块设置'+esc(imageType)+'模板和制作需求。通过 GPT 创建对应文件夹后，点击“刷新完成进度”核对真实目录。</p>';
 html+='<p class="muted" role="status" data-image-generation-status="'+esc(b.id)+'" data-image-type="'+esc(imageType)+'">'+esc(generationState.message||(recentJob?.state==='sent'?imageType+'制作指令已发送；实际生成和上传数量以完成进度为准。':recentJob&&unresolved(recentJob)?'上一条'+imageType+'制作指令状态待核对，请先打开对应制作对话检查。':''))+'</p>';
 return html+'</section>';
}

export function overviewPanel(db,statuses={},creationStates={},completionStates={},generationStates={},deletionStates={}){
 const sums=db.batches.map(b=>{const ps=db.products.filter(p=>p.batch===b.id),ts=db.tasks.filter(t=>ps.some(p=>p.id===t.product)),a=b.sourceSummary?.analysis,completion=completionProgress(b);return {b,ps,ts,a,completion,planned:planTotal(b.sourceSummary)??(ts.length?ts.reduce((s,t)=>s+ +t.planned,0):0),done:completion?completion.total:ts.reduce((s,t)=>s+ +t.done,0)}});
 const planned=sums.reduce((s,x)=>s+x.planned,0),done=sums.reduce((s,x)=>s+x.done,0),products=sums.reduce((s,x)=>s+(x.a?.mode==='separated-demands'?x.a.folderCount||0:x.ps.length||x.a?.folderCount||0),0);
 const metrics=[['生产批次',db.batches.length],['产品 / 文件夹',products],['计划图片',planned],['已完成图片',done]];
 return '<section class="panel recent-production"><h3>最近生产批次</h3><div class="stats overview-stats">'+metrics.map(([label,n])=>'<div class="overview-metric"><div class="stat-label">'+label+'</div><div class="stat-value">'+n+'</div></div>').join('')+'</div>'+sums.sort((a,b)=>b.b.date.localeCompare(a.b.date)).map(({b,ps,a,completion,planned,done})=>{
 const pc=planned?Math.round(done/planned*100):0;
 const namingFolders=a?.folders?.length?a.folders:a?.groups?.map(g=>g.namingFolder||g)||[],completionState=completionStates[b.id]||{},deletionState=deletionStates[b.id]||{};
 let destination;try{destination=folderDestination(b.saveAddress||b.sourceSummary?.saveAddress)}catch{}
 const documentBatch=(b.sourceType||'document')==='document'&&(b.doc||originalRequirement(b)||b.imageRequirement?.url||b.sourceSummary?.imageRequirement?.url);
 const actions='<div class="batch-actions">'+(documentBatch?'<button class="btn primary" data-action="analyze-document" data-id="'+esc(b.id)+'">分析需求</button><button class="btn" data-action="sync-analysis" data-id="'+esc(b.id)+'">同步最新需求</button>':'')+(namingFolders.length&&destination?'<button class="btn" data-action="scan-completion" data-id="'+esc(b.id)+'" '+(completionState.running?'disabled':'')+'>'+(completionState.running?'正在统计图片…':'刷新完成进度')+'</button>':'')+'<button class="btn" data-action="edit-batch" data-id="'+esc(b.id)+'">编辑</button><button class="btn danger" data-action="del" data-kind="batches" data-id="'+esc(b.id)+'">删除</button></div>';
 let html='<article class="batch production-batch" data-batch-id="'+esc(b.id)+'"><div class="row batch-title"><div><span class="batch-label">生产批次</span><h3 class="batch-name">'+esc(b.name)+'</h3><span class="batch-date">批次日期：'+esc(b.date)+'</span></div>'+actions+'</div><div class="bar"><span style="width:'+Math.min(pc,100)+'%"></span></div><div class="row muted"><span>'+ps.length+' 个已建产品 · '+planned+' 张计划</span><span>已完成 '+done+'/'+planned+'</span></div>';
 if(documentBatch)html+='<div class="toolbar"><button class="link" data-action="paste-analysis" data-id="'+esc(b.id)+'">粘贴分析结果</button></div>';
 if(completion)html+='<p class="muted completion-source">完成进度来自文件保存地址；统计于 '+esc(new Date(completion.scannedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}))+'，按图片文件名分类。</p>';
 html+='<p class="muted" role="status" data-completion-status="'+esc(b.id)+'">'+esc(completionState.message||(completionState.running?'正在读取文件保存地址中的图片…':''))+'</p>';
 if(a){
  const creationState=creationStates[b.id]||{};
  const createAllButton=namingFolders.length?'<button class="btn primary" data-action="confirm-create-folders" data-id="'+esc(b.id)+'" aria-label="确认创建本批次全部 '+namingFolders.length+' 个文件夹" '+(creationState.running||deletionState.running?'disabled':'')+'>'+(creationState.running?'正在创建 '+number(creationState.completed)+'/'+number(creationState.total):'确认创建全部文件夹')+'</button>':'';
  const openFolder=namingFolders.length&&destination?.provider==='drive'?'<a class="btn folder-open" target="_blank" rel="noopener noreferrer" href="'+esc(destination.url)+'" aria-label="打开本批次文件保存目录" title="打开本批次文件保存目录"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7M21 3l-11 11"/><path d="M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5"/></svg></a>':'';
  html+='<div class="row analysis-meta"><div class="folder-demand-heading"><strong>'+(a.mode==='separated-demands'?'文件夹需求 · ':'最新需求 · ')+number(a.folderCount)+' 个文件夹</strong>'+createAllButton+openFolder+'</div><span class="muted">同步于 '+esc(new Date(a.syncedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}))+'</span></div>';
  if(creationState.message||creationState.running)html+='<p class="muted folder-create-progress" role="status" data-folder-create-status="'+esc(b.id)+'">'+esc(creationState.message||'已完成 '+number(creationState.completed)+'/'+number(creationState.total)+' 个文件夹')+'</p>';
  const nameEditor=group=>{const f=group.namingFolder||group;const name=folderName(b.sourceSummary,f),key=folderKey(f);return '<span class="folder-name-editor" data-folder-editor data-batch-id="'+esc(b.id)+'" data-folder-key="'+esc(key)+'"><span data-folder-label>'+esc(name)+'</span><input hidden data-folder-input aria-label="修改文件夹名称" maxlength="150" value="'+esc(name)+'"><button class="link" data-action="edit-folder-name" '+(completionState.running||creationState.running||deletionState.running?'disabled':'')+'>修改</button><button hidden class="btn primary" data-action="confirm-folder-name">确认</button><button hidden class="link" data-action="cancel-folder-name">取消</button></span>'};
  const creationStatus=f=>{const created=folderCreationRecord(b,folderKey(f)),done=created&&['created','reused'].includes(created.state);return done?'<span class="muted">'+(created.state==='created'?'已创建':'已存在，已复用')+'</span>':''};
  if(namingFolders.length)html+='<div class="folder-links">'+namingFolders.map(f=>{const key=folderKey(f),pending=b.sourceSummary?.folderDeletionPending?.[key];return '<div class="folder-entry">'+nameEditor(f)+creationStatus(f)+'<button class="link danger" style="color:#c83d3d" data-action="delete-folder" data-id="'+esc(b.id)+'" data-folder-key="'+esc(key)+'" aria-label="删除 '+esc(folderName(b.sourceSummary,f))+' 并同步移入 Drive 回收站" '+(destination?.provider!=='drive'||deletionState.running||completionState.running||creationState.running||generationStates[b.id]?.running?'disabled':'')+'>'+(deletionState.running&&deletionState.key===key?'正在删除…':pending?'重试删除':'删除')+'</button></div>'}).join('')+'</div>';
  html+='<p class="muted" role="status" data-folder-delete-status="'+esc(b.id)+'">'+esc(deletionState.message||'')+'</p>';
  const inventory=a.imageBasis==='folder-count',sharedTemplate=a.imageBasis==='shared-template',noImageSource=a.mode==='separated-demands'&&a.imageBasis==='none',originalText=originalRequirement(b);
  const aligned=a.mode==='separated-demands'?alignImageGroups(a):null;
  const groups=aligned?aligned.groups:a.groups?.length?a.groups:a.folders?.map(f=>({...f,types:{}}))||[];
  const imageTypes=summaryTypes;
  const planInput=(type,value,folder)=>'<input data-plan-input data-type="'+esc(type)+'" aria-label="'+esc(folderName(b.sourceSummary,folder.namingFolder||folder)+' '+type+'需求计划')+'" type="number" min="0" step="1" value="'+number(value)+'" style="width:100px" '+(completionState.running||generationStates[b.id]?.running||deletionState.running?'disabled':'')+'><span class="muted" data-plan-save-state role="status"></span>';
  const countTable=(values,folder)=>{
   const progress=completionProgress(b,folder.namingFolder||folder),original=originalPlan(b.sourceSummary,folder);
   const editable=type=>type==='原图'?!!originalText||!inventory&&!noImageSource:!inventory&&!noImageSource;
   const quantity=type=>Number(number(editable(type)?values?.[type]?.planned:folder.types?.[type]?.existing));
   const orderedTypes=[...imageTypes].sort((left,right)=>quantity(right)-quantity(left));
   return (original.pending?'<p class="notice">原图制作需求待分析；已手动保存的数量保留，其余 0 为占位。点击“分析需求”后同步结果。</p>':'')+'<div class="tablewrap"><table class="analysis-counts"><thead><tr><th>统计项目</th><th>'+(inventory&&!originalText?'图片数量':noImageSource&&!originalText?'待补充数量':'需求数量')+'</th><th>完成进度</th><th>内容操作</th></tr></thead><tbody>'+orderedTypes.map(type=>'<tr><td>'+type+'</td><td>'+(editable(type)?planInput(type,values?.[type]?.planned,folder):type==='原图'&&noImageSource?'<span class="muted">待填写</span>':number(folder.types?.[type]?.existing))+'</td><td>'+progressCell(progress,type,values?.[type]?.planned||0)+'</td><td>'+(type==='原图'?'<button type="button" class="btn" data-action="open-original-production" data-id="'+esc(b.id)+'" data-folder-key="'+esc(folderKey(folder.namingFolder||folder))+'" aria-label="打开 '+esc(folderName(b.sourceSummary,folder.namingFolder||folder))+' 的原图制作操作">制作</button>':'<button type="button" class="btn" data-action="open-image-production" data-id="'+esc(b.id)+'" data-folder-key="'+esc(folderKey(folder.namingFolder||folder))+'" data-image-type="'+esc(type)+'" aria-label="打开 '+esc(folderName(b.sourceSummary,folder.namingFolder||folder))+' 的'+esc(type)+'制作操作">制作</button>')+'</td></tr>').join('')+'</tbody></table></div>'+(original.notes?'<p class="muted" style="white-space:pre-wrap">'+esc(original.notes)+'</p>':'')+(progress?.missing?'<p class="muted">保存地址中尚无此文件夹，完成数量为 0。</p>':'')+(progress?.otherImageCount?'<p class="notice">保存地址中有 '+number(progress.otherImageCount)+' 张其他 / 未识别图片，未计入以上完成进度。</p>':'');
  };
  if(a.mode!=='document-plan'&&a.mode!=='separated-demands')html+='<p class="notice">原数据为图片盘点，请点击“分析需求”按文档重新提取需求计划。</p>';
  const imagePlanned=groups.reduce((sum,g)=>sum+imageTypes.reduce((n,type)=>n+(folderPlans(b.sourceSummary,g)[type]?.planned||0),0),0);
  if(a.mode==='separated-demands')html+='<h3>图片需求</h3><p class="muted">'+(sharedTemplate?'共用图片需求模板 · 本批次 '+imagePlanned+' 张计划（含原图）':inventory?'按图片文件名统计实际数量 · 来源图片总数 '+number(a.existingTotal)+'（含原图）':a.imageBasis==='document-plan'?'根据图片需求文档提取制作清单，原图与其他图片统一统计':'尚未填写图片需求文档或图片文件夹链接；原图数量在下表统一设置')+'</p>';
  if(groups.length){html+='<div class="folder-groups">'+groups.map((g,i)=>'<section class="folder-group" data-plan-editor data-batch-id="'+esc(b.id)+'" data-folder-key="'+esc(folderKey(g.namingFolder||g))+'"><div class="row folder-heading"><h4>'+(i+1)+'. '+nameEditor(g)+'</h4></div>'+(g.pending?'<p class="notice">待补充图片需求：尚未匹配到该文件夹的图片数量，以下 0 为占位。</p>':'')+countTable(folderPlans(b.sourceSummary,g),g)+(inventory?'<p class="muted">其他 / 未识别图片：'+number(g.otherImageCount)+' 张</p>':'')+(g.sourceGroup&&g.sourceGroup.name!==g.name?'<p class="muted">统计来源：'+esc(g.sourceGroup.name)+'</p>':'')+(g.notes?'<p class="muted">'+esc(g.notes)+'</p>':'')+'</section>').join('')+'</div>'}
  else if(a.mode!=='separated-demands')html+='<p class="notice">已识别 '+number(a.folderCount)+' 个文件夹；逐文件夹名称和数量明细待同步。总数不会平均分配到文件夹。</p>';
  if(aligned?.unmatchedSources.length)html+='<p class="notice">尚未匹配到上方文件夹的来源：'+aligned.unmatchedSources.map(g=>esc(g.name)+'（'+number(g.plannedTotal??g.existingTotal??0)+' 张）').join('、')+'。原始统计已保留，请核对归属。</p>';
  html+=(sharedTemplate?'<p class="muted">上方所有文件夹共用这套图片制作需求，来源目录名称不参与匹配。直接修改数字，离开输入框自动保存；后续同步保留手动数量。</p>':inventory?'<p class="muted">仅统计现有图片，不作为制作计划，也不计入已完成任务。</p>':a.mode==='separated-demands'&&a.imageBasis==='none'?'':'<p class="muted">需求计划按图片需求文档提取；未注明填 0。直接修改数字，离开输入框自动保存；后续同步保留手动数量。</p>')+(a.notes||[]).map(n=>'<p class="muted">'+esc(n)+'</p>').join('')+(a.warnings||[]).map(w=>'<p class="notice">'+esc(w)+'</p>').join('');
 }else html+='<p class="muted">尚未同步需求统计。打开指定 ChatGPT 对话后，点击“同步最新需求”。</p>';
 return html+'<p class="muted" role="status" data-sync-status="'+esc(b.id)+'">'+esc(statuses[b.id]||'')+'</p></article>';
 }).join('')+(sums.length?'':'<p class="empty">暂无生产批次</p>')+'</section>';
}
