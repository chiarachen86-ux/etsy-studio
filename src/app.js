import {createDriveFolder,driveCreateScope} from './folder-create.js';
import {assertFolderCreateRequest,folderCreationRecord,createLocalFolder,matchingFolderAuthorization} from './folder-destination.js';
import {folderBatchRequest,assertFolderBatchRequest} from './folder-batch.js';
import {folderGenerationRequest,assertFolderGenerationRequest} from './folder-generation.js';
import {folderGenerationPrompt} from '../extension/core.js';
import {folderDeletionRequest,assertFolderDeletionRequest,finishFolderDeletion,applyFolderDeletions} from './folder-delete.js';
import {resolveDriveFolderDeletion,trashDriveFolder} from './folder-delete-drive.js';
import {parseDemandAnalysis,getImageRequirement,applySharedImageTemplate} from './demand-model.js';
import {saveFolderPlanCount} from './folder-plans.js';
import {completionRequest,assertCompletionRequest,scanDriveCompletion,scanLocalCompletion} from './completion-progress.js';
import {originalRequirement} from './original-requirement.js';
import {originalGenerationRequest,assertOriginalGenerationRequest} from './original-generation.js';
import {renameFolder} from './folder-names.js';
import {parseRequirementPlan,requirementPlanPayload,summaryTypes} from './analysis-summary.js';
import {overviewPanel,originalProductionPanel,imageProductionPanel} from './dashboard.js';
import {IMAGE_PRODUCTION_TYPES,imageGenerationRequest,assertImageGenerationRequest,imageProductionSettings} from './image-production.js';
import {imageTemplatePrompt} from './image-production-prompt.js';
import {imageChatsFromFragment,imageChatsMetadata,pickImageGenerationChats,hydrateImageChats} from './image-chat-settings.js';
import {BRIDGE_CHANNEL,chatTarget,analysisPrompt,queueAnalysis,queueOriginalGeneration,queueImageGeneration,queueFolderGeneration,bridgePing,bridgeInfo,readLatestAnalysis} from './chat-handoff.js';
import {today,batchDateName,driveFolder,driveMetadataScope,imageTypes,scanFolder,summarize,folderImport} from './batch-source.js';
import {createClient} from '@supabase/supabase-js';
import {supabaseUrl,supabaseKey,siteUrl,googleDriveClientId} from './config.js';
import {APP_VERSION,RELEASE_ID} from './release.js';
import {checkedRelease,appUpdateUrl} from './app-update.js';
import {createDriveAuthStorage} from './drive-auth-storage.js';
import {createDriveReadAccess} from './drive-read-access.js';
import {loadGoogleIdentity} from './google-identity.js';
import {driveOAuthResumeState} from './drive-oauth-resume.js';
import {googleAccountLoginOptions,switchGoogleAccount} from './account-switch.js';
import {ORIGINAL_CHAT_METADATA_KEY,FOLDER_CHAT_METADATA_KEY,normalizeOriginalChat,pickFixedOriginalChat,hydrateOriginalChat,originalChatFromFragment,folderChatFromFragment} from './original-chat-settings.js';
import {emailPasswordSignIn,sendPasswordReset,setWorkbenchPassword} from './password-auth.js';
import {createPasswordRecoveryState} from './password-recovery.js';
import {passwordLoginPanel,workbenchPasswordPanel} from './auth-views.js';
import {batchAddressState,applyBatchAddress} from './batch-address.js';
import {originalTemplatePrompt} from './original-template-prompt.js';
import {tables,emptyTables,emptyDb,uuid,safeUrl,validate,toRow,toDb,tableFor,kindFor,recycleOps,purgeOps,backup,importOps} from './data.js';

const KEY="etsyStudioMvp01",statuses=["待开始","制作中","待质检","返工中","待上传","待最终复核","已完成","已阻塞"],types=[...summaryTypes,'其他'];
const sample={batches:[{id:"b1",name:"宠物纪念玻璃花盆",doc:"",status:"进行中",date:"2026-12-08",notes:"宠物 Memorial 与 Birthday 系列"}],products:[{id:"p1",batch:"b1",name:"玻璃花盆宠物纪念",type:"玻璃花盆",folder:"",source:"",notes:"宠物纪念与生日主题；图片 1:1。"}],tasks:[{id:"t1",product:"p1",type:"场景图",planned:8,done:0,status:"待开始",skill:"玻璃花盆场景图 Skill",output:"",notes:"单个产品场景图，场景差异化。"},{id:"t2",product:"p1",type:"尺寸图",planned:1,done:0,status:"待开始",skill:"尺寸图 Skill",output:"",notes:"1:1，英文标注。"}],qa:[],trash:[]};

let db=emptyDb(),raw=emptyTables(),view='dashboard',edit=null,mode='loading',session=null,busy=false,reading=0,cloudError=false,epoch=0;
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),id=uuid;
let toastTimer,sourceScan=null,driveAccess=null,sourceResumed=false;
const SOURCE_DRAFT='etsyStudioBatchDraftV1',FOLDER_CREATE_DRAFT='etsyStudioFolderCreateV1',FOLDER_CREATE_RECOVERY='etsyStudioFolderRecoveryV1',COMPLETION_DRAFT='etsyStudioCompletionV1',FOLDER_DELETE_DRAFT='etsyStudioFolderDeleteV1',FOLDER_DELETE_RECOVERY='etsyStudioFolderDeleteRecoveryV1';
const folderOAuthReturn=new URL(location.href).searchParams.get('folder_create');
const completionOAuthReturn=new URL(location.href).searchParams.get('completion_scan');
const folderDeleteOAuthReturn=new URL(location.href).searchParams.get('folder_delete');
const switchAccountRequested=new URL(location.href).searchParams.get('switch_account')==='1';let switchingAccount=switchAccountRequested;
const passwordRecovery=createPasswordRecoveryState(location.href);
const ORIGINAL_CHAT_SETUP='etsyStudioOriginalChatSetupV1';let originalChatSetup='',folderChatSetup='';
try{originalChatSetup=originalChatFromFragment(new URL(location.href).hash);folderChatSetup=folderChatFromFragment(new URL(location.href).hash)}catch{}
if(['original_chat','folder_chat'].some(key=>new URLSearchParams(new URL(location.href).hash.slice(1)).has(key))){const url=new URL(location.href),fragment=new URLSearchParams(url.hash.slice(1));fragment.delete('original_chat');fragment.delete('folder_chat');url.hash=fragment.toString();history.replaceState(null,'',url.href)}
let imageChatSetup={};try{imageChatSetup=imageChatsFromFragment(new URL(location.href).hash)}catch{}
if(new URLSearchParams(new URL(location.href).hash.slice(1)).has('image_chats')){const url=new URL(location.href),fragment=new URLSearchParams(url.hash.slice(1));fragment.delete('image_chats');url.hash=fragment.toString();history.replaceState(null,'',url.href)}
const localFolderParents=new Map();let folderCreating=false,folderResumeStarted=false;
const folderCreationStates={};
const completionStates={},completionAttempts=new Map();let completionResumeStarted=false,completionScheduled=false;
const analysisSyncStates={};
const originalGenerationStates={},originalJobs=new Map();
let activeOriginalPanel=null;
let activeImagePanel=null;
const imageGenerationStates={},imageJobs=new Map();
const imageStateKey=(batchId,imageType)=>JSON.stringify([batchId,imageType]);
const folderDeletionStates={};let folderDeleting=false,folderDeleteResumeStarted=false;
function msg(s){const t=$('#toast');t.textContent=s;t.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),6000)}
const driveAuth=createDriveAuthStorage(sessionStorage),storage=driveAuth.storage;
const driveReadAuth=createDriveReadAccess({clientId:googleDriveClientId,loadIdentity:loadGoogleIdentity,getOwner:()=>mode==='cloud'&&!switchingAccount&&!passwordRecovery.hasIntent()?session?.user.id:null});
function clearDriveAccess(){driveAccess=null;driveAuth.clear()}
function refreshDriveAccess(owner=session?.user.id){const access=driveAuth.getAccess(owner);driveAccess=access?{...(driveAccess?.owner===owner&&driveAccess.token===access.token?driveAccess:{}),...access}:null;return driveAccess}
function completionReadAccess(owner=session?.user.id){const read=driveReadAuth.getAccess(owner);return read?{...read,source:'popup'}:null}
const client=createClient(supabaseUrl,supabaseKey,{auth:{flowType:passwordRecovery.flowType,persistSession:true,storage,storageKey:'etsyStudioAuthV1',detectSessionInUrl:true}});
const passwordMailClient=createClient(supabaseUrl,supabaseKey,{auth:{flowType:'implicit',persistSession:false,autoRefreshToken:false,storageKey:'etsyStudioPasswordMailV1',detectSessionInUrl:false}});
function saveDemo(){localStorage.setItem(KEY,JSON.stringify(db))}
function loadDemo(){try{const d=JSON.parse(localStorage.getItem(KEY));return d&&['batches','products','tasks','qa','trash'].every(k=>Array.isArray(d[k]))?{...emptyDb(),...d}:structuredClone({...sample,images:[]})}catch{return structuredClone({...sample,images:[]})}}
function chrome(){
 $('#modeBanner').textContent=mode==='cloud'?'云端模式 · 当前账号的数据保存在 Supabase':mode==='demo'?'本地演示 · 数据只保存在本浏览器，不会自动上传':mode==='loading'?'正在连接 Supabase…':'使用邮箱和工作台密码登录，也可选择 Google 登录';
 $('.aside-foot').textContent=(mode==='cloud'?'云端工作台':'Etsy Studio')+' · v'+APP_VERSION;
 $('#appVersion').textContent='工作台 v'+APP_VERSION;$('#updateApp').disabled=busy||reading>0;
 $('#overviewSettingsButton').hidden=!['cloud','demo'].includes(mode)||cloudError||passwordRecovery.hasIntent();$('#overviewSettingsButton').disabled=busy||reading>0;
 $('#authButton').textContent=session?'退出登录':'账号登录';$('#authButton').disabled=busy||reading>0;
 $('#switchAccount').hidden=!session||passwordRecovery.hasIntent();$('#switchAccount').disabled=busy||reading>0||switchingAccount;
 $('#demoButton').hidden=!!session||mode==='demo';$('#demoButton').disabled=busy;$('#refreshCloud').hidden=mode!=='cloud'||passwordRecovery.hasIntent();$('#refreshCloud').disabled=busy||reading>0;
 $('#syncState').textContent=mode==='cloud'?(busy?'正在处理…':reading?'正在读取云端…':cloudError?'云端读取失败':session.user.email||'已登录'):mode==='demo'?'● 本地演示':'未登录';
 document.querySelectorAll('#passwordLoginForm input,#passwordLoginForm button,#workbenchPasswordForm input,#workbenchPasswordForm button,[data-action="reset-workbench-password"]').forEach(node=>node.disabled=busy);
 for(const editor of document.querySelectorAll('[data-original-editor]')){const batchId=editor.dataset.batchId,locked=busy||completionStates[batchId]?.running||originalGenerationStates[batchId]?.running||folderDeletionStates[batchId]?.running;editor.querySelectorAll('textarea,input,button').forEach(node=>node.disabled=!!locked)}
 for(const editor of document.querySelectorAll('[data-image-editor]')){const batchId=editor.dataset.batchId,locked=busy||completionStates[batchId]?.running||imageGenerationStates[imageStateKey(batchId,editor.dataset.imageType)]?.running||folderDeletionStates[batchId]?.running;editor.querySelectorAll('textarea,input,button').forEach(node=>node.disabled=!!locked)}
}
function landing(message='登录后即可在不同设备使用同一份数据。'){activeOriginalPanel=null;activeImagePanel=null;$('#root').innerHTML=head('欢迎使用 Etsy Studio',esc(message))+passwordLoginPanel();chrome()}
function draw(){if(passwordRecovery.active(session)){$('#root').innerHTML=head('重设工作台密码','请为当前邮箱设置新的工作台密码。')+workbenchPasswordPanel(session.user.email,{recovery:true});chrome();return}if(mode==='cloud'||mode==='demo'){render();if(cloudError&&!$('#originalProductionModal')&&!$('#imageProductionModal'))$('#root').innerHTML='<div class="errorbox">云端读取失败。请检查网络后刷新，当前不可编辑。 '+btn('retry','重试')+'</div>';chrome()}else landing()}
function settings(){const cloud=mode==='cloud';return head('数据与设置',cloud?'当前账号的 Supabase 云端数据。':'当前浏览器的本地演示数据。')+'<div class="notice">'+(cloud?'刷新或切回页面时读取云端最新数据。备份不含登录凭证；恢复会作为新记录导入当前账号，原有数据会保留。回收站不会自动清理。':'演示数据不会自动上传。登录后可用 JSON 备份导入云端。')+'</div><div class="grid2"><div class="panel"><h3>导出 JSON 备份</h3><p class="muted">导出当前模式的业务数据，不包含密钥或会话。</p>'+btn('json','导出 JSON')+'</div><div class="panel"><h3>导出任务 CSV</h3>'+btn('csv','导出 CSV')+'</div><div class="panel"><h3>恢复 JSON 备份</h3><label for="restore">选择备份文件</label> <input type="file" id="restore" accept="application/json"></div>'+(!cloud?'<div class="panel"><h3>重置演示数据</h3>'+btn('reset','重置本地演示','danger')+'</div>':'<div class="panel"><h3>Drive 与质检</h3><p class="muted">Drive 图片文件夹可单独授权后按文件名统计；不会修改 Drive 文件。质检为人工记录。</p></div>')+(cloud?workbenchPasswordPanel(session.user.email)+analysisSettings():'')+'</div>'}
function images(){return head('单张图片','记录每张图片的链接和状态；不上传图片文件到 Supabase。',btn('new-image','＋ 新增图片','primary'))+listToolbar('搜索图片或产品')+'<div class="tablewrap"><table><thead><tr><th>图片名称</th><th>产品</th><th>类型</th><th>状态</th><th>链接</th><th>操作</th></tr></thead><tbody>'+db.images.map(r=>'<tr data-search="'+esc((r.name+' '+pname(r.product)).toLowerCase())+'"><td>'+esc(r.name)+'</td><td>'+esc(pname(r.product))+'</td><td>'+esc(r.type)+'</td><td>'+pill(r.status)+'</td><td>'+(safeUrl(r.url)?'<a target="_blank" rel="noopener noreferrer" href="'+esc(safeUrl(r.url))+'">打开图片 ↗</a>':'—')+'</td><td><button class="link" data-action="edit-image" data-id="'+esc(r.id)+'">编辑</button> <button class="link" data-action="review-image" data-id="'+esc(r.id)+'">质检</button> <button class="link" data-action="del" data-kind="images" data-id="'+esc(r.id)+'">删除</button></td></tr>').join('')+'</tbody></table></div>'}
function pname(pid){return db.products.find(p=>p.id===pid)?.name||"未关联产品"}function bname(bid){return db.batches.find(b=>b.id===bid)?.name||"未关联批次"}function pill(s){let c=s==="已完成"||s==="通过"?"green":["待质检","待上传","待最终复核"].includes(s)?"amber":["返工中","已阻塞","返工"].includes(s)?"red":["制作中","进行中"].includes(s)?"blue":"";return '<span class="pill '+c+'">'+esc(s)+'</span>'}
function head(t,d,button=""){return '<div class="head"><div><h1>'+t+'</h1><p>'+d+'</p></div>'+button+'</div>'}
function btn(action,label,cls=""){return '<button class="btn '+cls+'" data-action="'+action+'">'+label+'</button>'}
function render(){const originalModal=$('#originalProductionModal'),imageModal=$('#imageProductionModal');originalModal?.remove();imageModal?.remove();view='dashboard';$("#crumb").textContent='生产总览';document.querySelectorAll("#nav button").forEach(b=>b.classList.toggle("active",b.dataset.view==='dashboard'));$("#root").innerHTML=dash();$("#side").classList.remove("open");restoreOriginalProductionPanel(originalModal);restoreImageProductionPanel(imageModal)}
function dash(){return head("生产总览","欢迎回来，这里汇总你的产品图片生产进度。",btn("new-batch","＋ 新建批次","primary"))+'<div class="production-grid">'+overviewPanel(db,analysisSyncStates,folderCreationStates,completionStates,originalGenerationStates,folderDeletionStates)+'</div>'}
function listToolbar(ph){return '<div class="toolbar"><input id="search" placeholder="'+ph+'"></div>'}
function batches(){return head("需求批次","批次操作已移至生产总览，可在那里分析需求、编辑和删除。",btn("new-batch","＋ 新建批次","primary"))+listToolbar("搜索批次名称")+'<div class="tablewrap"><table><thead><tr><th>批次名称</th><th>产品数</th><th>计划图片</th><th>来源</th><th>日期</th></tr></thead><tbody>'+db.batches.map(b=>'<tr data-search="'+esc(b.name.toLowerCase())+'"><td><b>'+esc(b.name)+'</b><br><span class="muted">'+esc(b.notes)+'</span></td><td>'+db.products.filter(p=>p.batch===b.id).length+'</td><td>'+db.tasks.filter(t=>db.products.some(p=>p.id===t.product&&p.batch===b.id)).reduce((s,t)=>s+ +t.planned,0)+'</td><td>'+esc(b.sourceType==='folder'?'图片文件夹':'需求文档')+'</td><td>'+esc(b.date)+'</td></tr>').join("")+'</tbody></table></div>'}
function products(){return head("产品管理","产品归属于批次，集中管理设计要求和 Drive 素材。",btn("new-product","＋ 新建产品","primary"))+listToolbar("搜索产品名称或类型")+'<div class="tablewrap"><table><thead><tr><th>产品名称</th><th>批次</th><th>类型</th><th>任务数</th><th>Drive 文件夹</th><th>操作</th></tr></thead><tbody>'+db.products.map(p=>'<tr data-search="'+esc((p.name+" "+p.type).toLowerCase())+'"><td><b>'+esc(p.name)+'</b><br><span class="muted">'+esc(p.notes)+'</span></td><td>'+esc(bname(p.batch))+'</td><td>'+esc(p.type)+'</td><td>'+db.tasks.filter(t=>t.product===p.id).length+' 类</td><td>'+(safeUrl(p.folder)?'<a target="_blank" rel="noopener noreferrer" href="'+esc(safeUrl(p.folder))+'">打开 Drive ↗</a>':'—')+'</td><td><button class="link" data-action="add-task" data-id="'+esc(p.id)+'">加任务</button> <button class="link" data-action="edit-product" data-id="'+esc(p.id)+'">编辑</button> <button class="link" data-action="del" data-kind="products" data-id="'+esc(p.id)+'">删除</button></td></tr>').join("")+'</tbody></table></div>'}
function tasks(){return head("图片任务","按类型汇总数量，逐条记录制作进度。",btn("new-task","＋ 新建任务","primary"))+listToolbar("搜索产品、任务类型或 Skill")+'<div class="tablewrap"><table><thead><tr><th>产品</th><th>图片类型</th><th>计划</th><th>完成</th><th>剩余</th><th>进度</th><th>状态</th><th>操作</th></tr></thead><tbody>'+db.tasks.map(t=>'<tr data-search="'+esc((pname(t.product)+" "+t.type+" "+t.skill).toLowerCase())+'"><td>'+esc(pname(t.product))+'</td><td>'+esc(t.type)+'</td><td>'+t.planned+'</td><td>'+t.done+'</td><td>'+Math.max(0,t.planned-t.done)+'</td><td>'+Math.round((t.done/(t.planned||1))*100)+'%</td><td>'+pill(t.status)+'</td><td><button class="link" data-action="copy" data-id="'+esc(t.id)+'">复制指令</button> <button class="link" data-action="edit-task" data-id="'+esc(t.id)+'">编辑</button> <button class="link" data-action="del" data-kind="tasks" data-id="'+esc(t.id)+'">删除</button></td></tr>').join("")+'</tbody></table></div>'}
function qa(){return head("质量检查","人工质检模式；AI 图片分析暂未接入。",btn("new-qa","＋ 新建质检记录","primary"))+'<div class="notice">选择图片后记录通过或返工、问题原因和返工次数。AI 质检尚未接入。</div><div class="panel">'+(db.qa.map(q=>'<div class="batch row"><div><b>'+esc(q.name)+'</b><div class="muted">'+esc(pname(q.product))+' · '+esc(q.type)+' · 返工 '+q.rework+' 次</div></div>'+pill(q.result)+' <button class="link" data-action="edit-qa" data-id="'+esc(q.id)+'">检查</button></div>').join("")||'<div class="empty">暂无质检记录</div>')+'</div>'}
function trash(){return head("回收站","删除记录可恢复；自动清理尚未启用。",btn("empty-trash","清空回收站","danger"))+'<div class="tablewrap"><table><thead><tr><th>记录</th><th>类型</th><th>删除时间</th><th>操作</th></tr></thead><tbody>'+db.trash.map(x=>'<tr><td>'+esc(x.record.name||x.record.type||"记录")+'</td><td>'+esc(x.kind)+'</td><td>'+new Date(x.deleted).toLocaleString("zh-CN")+'</td><td><button class="link" data-action="restore" data-id="'+esc(x.id)+'">恢复</button> <button class="link" data-action="purge" data-id="'+esc(x.id)+'">永久删除</button></td></tr>').join("")+'</tbody></table></div>'}
function field(name,label,type="text",value="",full=false,options=[]){let control=type==="select"?'<select id="field-'+name+'" name="'+name+'"><option value="">请选择</option>'+options.map(o=>'<option '+(o.value===value?'selected':'')+' value="'+esc(o.value)+'">'+esc(o.label)+'</option>').join("")+'</select>':type==="textarea"?'<textarea id="field-'+name+'" name="'+name+'">'+esc(value)+'</textarea>':'<input id="field-'+name+'" name="'+name+'" type="'+type+'" value="'+esc(value)+'">';return '<div class="field '+(full?'full':'')+'"><label for="field-'+name+'">'+label+'</label>'+control+'</div>'}
function openForm(kind,rec=null,defaults={}){const availableTypes=[...new Set([...types,...db.tasks.map(t=>t.type),...db.images.map(t=>t.type)])];edit={kind,id:rec?.id};let v=k=>rec?.[k]??defaults[k]??"",f="";if(kind==="batch")f=batchFields(rec,defaults);if(kind==="product")f=field("batch","所属批次","select",v("batch"),true,db.batches.map(x=>({value:x.id,label:x.name})))+field("name","产品名称","text",v("name"))+field("type","产品类型","text",v("type"))+field("folder","产品 Drive 文件夹","url",v("folder"),true)+field("source","参考素材链接","url",v("source"),true)+field("notes","设计要求","textarea",v("notes"),true);if(kind==="task")f=field("product","所属产品","select",v("product"),true,db.products.map(x=>({value:x.id,label:x.name})))+field("type","图片类型","select",v("type"),false,availableTypes.map(x=>({value:x,label:x})))+field("planned","计划数量","number",v("planned")===""?1:v("planned"))+field("done","完成数量","number",v("done")||0)+field("status","状态","select",v("status")||"待开始",false,statuses.map(x=>({value:x,label:x})))+field("skill","对应 Skill","text",v("skill"),true)+field("output","输出文件夹","url",v("output"),true)+field("notes","制作要求","textarea",v("notes"),true);if(kind==="image")f=field("product","所属产品","select",v("product"),true,db.products.map(x=>({value:x.id,label:x.name})))+field("name","图片名称","text",v("name"))+field("type","图片类型","select",v("type")||"其他",false,availableTypes.map(x=>({value:x,label:x})))+field("task","关联图片任务（可选）","select",v("task"),true,db.tasks.map(t=>({value:t.id,label:pname(t.product)+" · "+t.type})))+field("url","Drive 图片链接","url",v("url"),true)+field("status","图片状态","select",v("status")||"待检查",false,["待检查","制作中","待质检","返工中","已完成"].map(x=>({value:x,label:x})));if(kind==="qa")f=field("product","所属产品","select",v("product"),true,db.products.map(x=>({value:x.id,label:x.name})))+field("name","图片名称","text",v("name"))+field("type","图片类型","select",v("type"),false,availableTypes.map(x=>({value:x,label:x})))+field("url","Drive 图片链接","url",v("url"),true)+field("result","质检结果","select",v("result")||"待检查",false,["待检查","通过","返工"].map(x=>({value:x,label:x})))+field("rework","返工次数","number",v("rework")||0)+field("issues","问题描述","textarea",v("issues"),true);$("#formTitle").textContent=(rec?"编辑":"新增")+({batch:"批次",product:"产品",task:"图片任务",qa:"质检记录",image:"单张图片"}[kind]);$("#fields").innerHTML=f;if(kind==="batch")setupBatchForm(rec);$("#modal").classList.add("open")}

async function loadCloud(){
 if(passwordRecovery.hasIntent())return;
 const ticket=++epoch,owner=session?.user.id;if(!owner)return;
 const next=emptyTables();reading++;chrome();
 try{
  await Promise.all(tables.map(async table=>{
   for(let start=0;;start+=500){const {data,error}=await client.from(table).select('*').order(table==='profiles'?'user_id':'id').range(start,start+499);if(error)throw error;next[table].push(...data);if(data.length<500)break;}
  }));
  if(ticket!==epoch||owner!==session?.user.id)return;
  const changed=cloudError||JSON.stringify(raw)!==JSON.stringify(next);
  raw=next;const loaded=toDb(raw);db={...loaded,batches:hydrateImageChats(hydrateOriginalChat(loaded.batches.map(batch=>applyBatchAddress(batch,batch)),pickFixedOriginalChat(session.user,loaded.batches)),pickImageGenerationChats(session.user,loaded.batches))};cloudError=false;
  for(const batch of db.batches)for(const job of batch.sourceSummary?.originalGenerationJobs||[])if(job?.id)originalJobs.set(job.id,{...originalJobs.get(job.id),...job,batchId:batch.id,owner});
  for(const batch of db.batches)for(const job of batch.sourceSummary?.imageGenerationJobs||[])if(job?.id&&IMAGE_PRODUCTION_TYPES.includes(job.imageType))imageJobs.set(job.id,{...imageJobs.get(job.id),...job,batchId:batch.id,owner});
  // A routine poll must not close navigation, clear search or interrupt a form.
  if(changed&&!edit&&!hasPlanEdits()&&!hasPasswordEdits()&&!$('#overviewSettings')&&!$('#originalProductionModal')&&!$('#imageProductionModal')&&!$('#side').classList.contains('open')&&!$('#search')?.value)draw();
 }catch(e){if(ticket===epoch&&owner===session?.user.id){cloudError=true;if(!edit&&!$('#overviewSettings')&&!$('#originalProductionModal'))draw()}throw e}
 finally{reading--;chrome();scheduleCompletionRefresh()}
}
async function refreshInBackground(){if(switchingAccount||passwordRecovery.hasIntent()||mode!=='cloud'||busy||reading||edit||hasPlanEdits()||hasPasswordEdits())return;try{await loadCloud()}catch{msg('读取云端失败，请检查网络后刷新')}}
async function run(fn){if(busy)return;refreshDriveAccess();busy=true;chrome();document.querySelectorAll('#form button').forEach(b=>b.disabled=true);try{await fn()}catch(e){console.error('Etsy Studio operation failed:',e?.code||e?.name||'error');msg('操作未完成：'+(e.message||'请检查网络后重试'))}finally{busy=false;document.querySelectorAll('#form button').forEach(b=>b.disabled=false);chrome()}}
async function apply(operations){
 if(mode!=='cloud'||!session||cloudError)throw Error('请先登录并刷新云端数据');
 if(!folderCreating)for(const op of operations)if(op.table==='batches')delete folderCreationStates[op.row?.id||op.id];
 const {error}=await client.rpc('etsy_apply_changes',{operations});if(error)throw error;
 try{await loadCloud()}catch(e){cloudError=true;draw();throw Error('写入已成功，但读取最新数据失败。请刷新，不要重复提交。')}
}
async function persist(kind,r,isEdit){
 if(kind==='batch'&&'imageKind' in r){const template=r.imageKind==='folder-template';r.imageRequirement={kind:template?'folder':r.imageKind,url:r.imageKind==='none'?'':String(r.imageUrl||'').trim(),...(template?{usage:'shared-template'}:{})};delete r.imageKind;delete r.imageUrl;}
 if(kind==='batch'){
  const previous=db.batches.find(batch=>batch.id===r.id),target=pickFixedOriginalChat(session?.user,db.batches);r=applyBatchAddress(r,previous);if(target)r.originalGenerationTarget=target;r.originalRequirement=originalRequirement(r);if(!previous&&!r.originalRequirement||previous&&r.doc!==previous.doc&&r.originalRequirement===originalTemplatePrompt(previous.doc))r.originalRequirement=originalTemplatePrompt(r.doc)||r.originalRequirement;r.sourceSummary={...r.sourceSummary,originalRequirement:r.originalRequirement,...('originalGenerationTarget' in r?{originalGenerationTarget:r.originalGenerationTarget.trim()}:{}),...('originalTemplateUrl' in r?{originalTemplateUrl:r.originalTemplateUrl.trim()}:{} )};
  if(previous&&originalRequirement(previous)!==r.originalRequirement&&r.sourceSummary.folderPlanOverrides)r.sourceSummary.folderPlanOverrides=Object.fromEntries(Object.entries(r.sourceSummary.folderPlanOverrides).map(([key,counts])=>[key,Object.fromEntries(Object.entries(counts).filter(([type])=>type!=='原图'))]));
 }
 validate(kind,r);
 if(kind==='batch'&&!isEdit&&r.sourceType==='folder'){
  if(!$('#folderConfirmed')?.checked)throw Error('请先核对分类数量并勾选确认');
  const result=folderImport(r,sourceScan);
  if(mode==='cloud')await apply(result.ops);else{const imported=emptyTables();for(const op of result.ops)imported[op.table].push(op.row);const data=toDb(imported);for(const k of ['batches','products','tasks','images'])db[k].push(...data[k]);saveDemo()}
  sourceScan=null;sessionStorage.removeItem(SOURCE_DRAFT);return;
 }
 if(kind==='batch'&&(r.sourceType||'document')==='document'&&(r.doc||getImageRequirement(r).url||originalRequirement(r)))analysisPrompt(r.doc,{originalRequirement:originalRequirement(r),imageRequirement:getImageRequirement(r),saveAddress:r.saveAddress});
 if(kind==='image'&&r.task&&!db.tasks.some(t=>t.id===r.task&&t.product===r.product))throw Error('图片任务必须属于同一产品');
 if(mode==='demo'){
  const col=Object.keys(kindFor).find(k=>kindFor[k]===kind),index=db[col].findIndex(x=>x.id===r.id);
  if(index>=0)db[col][index]=r;else db[col].push(r);saveDemo();draw();return;
 }
 const ops=[],now=new Date().toISOString();
 if(kind==='qa'){
  const imageId=r.image||uuid(),existing=raw.image_assets.find(i=>i.id===imageId);r.image=imageId;
  const imageRow={...toRow('image',r),id:imageId,updated_at:now};
  if(existing) {delete imageRow.status;if(existing.product_id===r.product)delete imageRow.task_group_id;}
  ops.push({table:'image_assets',action:existing?'update':'insert',row:imageRow});
 }
 if(kind==='batch'&&!isEdit)r.name=batchDateName(r.date);
 const row={...toRow(kind,r),updated_at:now};if(isEdit)delete row.created_at;
 if(kind==='batch'&&isEdit){
  const previous=raw.batches.find(b=>b.id===r.id),old=previous?.source_summary;
  if(previous&&((previous.doc_url||'')!==(row.doc_url||'')||JSON.stringify(old?.imageRequirement||{kind:'none',url:''})!==JSON.stringify(r.imageRequirement||{kind:'none',url:''}))){
   row.source_summary={...old,...row.source_summary};let sameFolder=false;try{sameFolder=driveFolder(old?.analysis?.imageSource?.url||'').id===driveFolder(r.imageRequirement?.url||'').id}catch{}
   if((previous.doc_url||'')===(row.doc_url||'')&&r.imageRequirement?.usage==='shared-template'&&old?.analysis?.imageBasis==='folder-count'&&sameFolder){row.source_summary=applySharedImageTemplate(row.source_summary,r.imageRequirement);delete analysisSyncStates[r.id];if(lastAnalysisJob?.batchId===r.id)lastAnalysisJob=null}
   else{delete row.source_summary.analysis;if(JSON.stringify(old?.imageRequirement||{kind:'none',url:''})!==JSON.stringify(r.imageRequirement||{kind:'none',url:''}))delete row.source_summary.folderPlanOverrides;}
  }
  if(originalRequirement({sourceSummary:old})!==originalRequirement(r)){
   row.source_summary={...(row.source_summary||old),originalRequirement:originalRequirement(r)};
   if(row.source_summary.folderPlanOverrides)row.source_summary.folderPlanOverrides=Object.fromEntries(Object.entries(row.source_summary.folderPlanOverrides).map(([key,counts])=>[key,Object.fromEntries(Object.entries(counts).filter(([type])=>type!=='原图'))]));
   delete analysisSyncStates[r.id];if(lastAnalysisJob?.batchId===r.id)lastAnalysisJob=null;
  }
 }
 ops.push({table:tableFor[kind],action:isEdit?'update':'insert',row});
 await apply(ops);
}
async function remove(col,recordId,restore=false){
 if(mode==='cloud')return apply(recycleOps(raw,kindFor[col],recordId,restore));
 if(restore){const x=db.trash.find(x=>x.id===recordId);if(x){db[x.kind].push(x.record);db.trash=db.trash.filter(r=>r.id!==recordId)}}
 else {const rec=db[col].find(r=>r.id===recordId);if(rec){db[col]=db[col].filter(r=>r.id!==recordId);db.trash.push({id:uuid(),kind:col,record:rec,deleted:new Date().toISOString()})}}
 saveDemo();draw();
}
async function purge(items){
 if(mode==='cloud'){
  // Child-first ordering keeps task-group foreign keys valid during a batch purge.
  const rank={qa:0,images:1,tasks:2,products:3,batches:4};
  const deletingImages=new Set(items.filter(x=>x.kind==='images').map(x=>x.record.id));
  const ops=[...items].sort((a,b)=>rank[a.kind]-rank[b.kind]).flatMap(x=>purgeOps(raw,kindFor[x.kind],x.id)).filter(op=>!(op.table==='image_assets'&&op.action==='update'&&deletingImages.has(op.row.id)));
  if(ops.length)await apply(ops);
 }else{const ids=new Set(items.map(x=>x.id));db.trash=db.trash.filter(x=>!ids.has(x.id));saveDemo();draw()}
}
async function login(){
 if(location.origin!==new URL(siteUrl).origin){msg('本地预览仅用于演示。请到正式网站测试 Google 登录。');return;}
 if(passwordRecovery.flowType==='implicit'){location.assign(siteUrl);return}
 const {error}=await client.auth.signInWithOAuth(googleAccountLoginOptions(siteUrl));if(error)throw error;
}
function hasPasswordEdits(){return [...document.querySelectorAll('#workbenchPasswordForm input[type="password"]')].some(input=>!!input.value)}
function credentialStatus(selector,message,error=false){const node=$(selector);if(node){node.textContent=message;node.classList.toggle('error',error)}}
function credentialTask(selector,task){
 if(busy)return;credentialStatus(selector,'');
 run(async()=>{try{if(location.origin!==new URL(siteUrl).origin)throw Error('请在正式工作台使用邮箱密码登录');await task()}catch(error){credentialStatus(selector,error.message||'操作未完成，请重试',true)}finally{document.querySelectorAll('#passwordLoginForm input[type="password"],#workbenchPasswordForm input[type="password"]').forEach(input=>input.value='')}});
}
function requestWorkbenchPasswordReset(){
 const input=$('#loginEmail');if(!input||!input.reportValidity())return;const email=input.value;
 credentialTask('#loginMessage',async()=>{const redirect=new URL(siteUrl);redirect.searchParams.set('password_recovery','1');await sendPasswordReset(passwordMailClient.auth,{email,redirectTo:redirect.href});credentialStatus('#loginMessage','如果该邮箱已开通工作台账号，请查收密码设置邮件，也请检查垃圾邮件。')});
}
$('#root').addEventListener('submit',event=>{
 const form=event.target;if(!['passwordLoginForm','workbenchPasswordForm'].includes(form.id))return;event.preventDefault();if(busy)return;
 if(form.id==='passwordLoginForm'){
  const email=form.querySelector('[name="email"]').value,password=form.querySelector('[name="password"]').value;
  credentialTask('#loginMessage',async()=>{const {error}=await client.auth.signOut({scope:'local'});if(error)throw Error('原账号退出未完成，请刷新后重试');await clearSignedOutState();if($('#loginEmail'))$('#loginEmail').value=email;await emailPasswordSignIn(client.auth,{email,password});if(passwordRecovery.flowType==='implicit')location.assign(siteUrl)});return;
 }
 const owner=session?.user.id,ticket=authTicket,recovery=passwordRecovery.active(session),password=form.querySelector('[name="password"]').value,confirmation=form.querySelector('[name="confirmation"]').value;
 credentialTask('#passwordMessage',async()=>{
  if(!owner||mode!=='cloud'||passwordRecovery.hasIntent()&&!recovery)throw Error('请先验证当前账号或重新打开密码设置邮件');
  const {data,error}=await client.auth.getSession();if(error||data.session?.user.id!==owner||session?.user.id!==owner||ticket!==authTicket)throw Error('登录账号已变化，请重新登录后设置密码');
  await setWorkbenchPassword(client.auth,{password,confirmation});
  if(session?.user.id!==owner||ticket!==authTicket)throw Error('登录账号已变化，请重新登录核对');
  if(recovery){passwordRecovery.finish();location.assign(siteUrl);return}
  credentialStatus('#passwordMessage','工作台密码已保存，下次可直接使用邮箱和密码登录。');
 });
});
async function configureOriginalChat(next,ticket){
 let pending;try{pending=JSON.parse(sessionStorage.getItem(ORIGINAL_CHAT_SETUP)||'null')}catch{}
 const callback=new URL(location.href).searchParams.get('account_switch'),now=Date.now();
 const valid=pending&&pending.attempt===callback&&callback&&Number.isFinite(pending.at)&&now>=pending.at&&now-pending.at<=600000;
 const target=valid&&pending.target?normalizeOriginalChat(pending.target):!switchAccountRequested?originalChatSetup:'',folderTarget=valid&&pending.folderTarget?normalizeOriginalChat(pending.folderTarget):!switchAccountRequested?folderChatSetup:'';if(!target&&!folderTarget)return;
 await run(async()=>{
  if(ticket!==authTicket||next.user.id!==session?.user.id)return;
  const {data,error}=await client.auth.updateUser({data:{...(target?{[ORIGINAL_CHAT_METADATA_KEY]:target}:{}),...(folderTarget?{[FOLDER_CHAT_METADATA_KEY]:folderTarget}:{})}});if(error)throw error;
  if(ticket!==authTicket||next.user.id!==session?.user.id||data.user?.id!==next.user.id)return;
  session={...session,user:data.user};originalChatSetup='';folderChatSetup='';sessionStorage.removeItem(ORIGINAL_CHAT_SETUP);
  const url=new URL(location.href);url.searchParams.delete('account_switch');history.replaceState(null,'',url.href);
 });
}
let imageChatSetupOwner=null;
async function configureImageChats(next,ticket){
 if(!Object.keys(imageChatSetup).length)return;
 if(imageChatSetupOwner&&imageChatSetupOwner!==next.user.id)return;
 imageChatSetupOwner=next.user.id;const metadata=imageChatsMetadata(imageChatSetup);
 if(ticket!==authTicket||next.user.id!==session?.user.id)return;
 const {data,error}=await client.auth.updateUser({data:metadata});if(error)throw Error('图片制作对话设置未保存，请重新打开配置入口');
 if(ticket!==authTicket||next.user.id!==session?.user.id||data.user?.id!==next.user.id)return;
 session={...session,user:data.user};imageChatSetup={};imageChatSetupOwner=null;
}
async function clearSignedOutState(){
 imageChatSetup={};imageChatSetupOwner=null;
 passwordRecovery.finish();
 ++authEventVersion;clearDriveAccess();driveReadAuth.clear();for(const key of [SOURCE_DRAFT,FOLDER_CREATE_DRAFT,COMPLETION_DRAFT,FOLDER_DELETE_DRAFT])sessionStorage.removeItem(key);
 sessionStorage.removeItem('etsyStudioOriginalChatSetupV1');
 for(const kind of [...driveResumeWaits.keys()])clearDriveResumeWait(kind);clearTimeout(authorizedWorkRetry);authorizedWorkRetry=null;
 const url=new URL(location.href);for(const key of ['folder_create','folder_delete','completion_scan','switch_account','account_switch'])url.searchParams.delete(key);history.replaceState(null,'',url.href);
 localFolderParents.clear();await setSession(null);
}
async function switchAccount(){
 if(location.origin!==new URL(siteUrl).origin){msg('请到正式网站切换 Google 账号');return}
 switchingAccount=true;driveReadAuth.clear();++authEventVersion;++authTicket;++epoch;
 const redirect=new URL(siteUrl),attempt=crypto.randomUUID();redirect.searchParams.set('account_switch',attempt);
 try{await switchGoogleAccount(client.auth,{redirectTo:redirect.href,reset:async()=>{await clearSignedOutState();if(originalChatSetup||folderChatSetup)sessionStorage.setItem(ORIGINAL_CHAT_SETUP,JSON.stringify({target:originalChatSetup,folderTarget:folderChatSetup,attempt,at:Date.now()}))}})}catch(error){switchingAccount=false;draw();throw error}
}
$('#switchAccount').onclick=()=>{if(edit||hasPlanEdits()||hasPasswordEdits()||syncingAnalysis||folderCreating||folderDeleting||document.querySelector('.modal.open')){msg('请先保存当前修改并关闭弹窗，再切换账号');return}run(switchAccount)};
$('#authButton').onclick=()=>run(async()=>{
 if(hasOriginalEdits()||hasImageEdits()){msg('请先保存制作需求，再切换登录状态');return}
 if(!session){landing();$('#loginEmail')?.focus();return}
 if(!confirm('退出当前账号？云端记录会保留。'))return;
 const {error}=await client.auth.signOut({scope:'local'});if(error)throw error;
 await clearSignedOutState();
 if(passwordRecovery.flowType==='implicit')location.assign(siteUrl);
});
function enterDemo(){if(session)return;mode='demo';db=loadDemo();draw()}
$('#demoButton').onclick=enterDemo;
$('#refreshCloud').onclick=()=>run(async()=>{try{await loadCloud();msg('已读取云端最新数据')}catch(e){cloudError=true;draw();throw e}});
$('#updateApp').onclick=()=>{
 if(busy||reading||edit||hasPlanEdits()||hasPasswordEdits()||syncingAnalysis||folderCreating||folderDeleting||document.querySelector('.modal.open')){msg('请先完成当前操作或关闭弹窗，再更新工作台');return}
 run(async()=>{
  let release=RELEASE_ID;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
  try{const url=new URL('version.json',siteUrl);url.searchParams.set('_check',String(Date.now()));const response=await fetch(url.href,{cache:'no-store',signal:controller.signal});if(response.ok)release=checkedRelease(await response.json()).release}catch{}finally{clearTimeout(timer)}
  if(reading||edit||hasPlanEdits()||hasPasswordEdits()||syncingAnalysis||folderCreating||folderDeleting||document.querySelector('.modal.open')){msg('检测到尚未完成的操作，请先保存或关闭弹窗，再更新');return}
  location.assign(appUpdateUrl(location.href,siteUrl,release));
 });
};
$('#form').addEventListener('submit',e=>{e.preventDefault();if(busy)return;const state={...edit},col=Object.keys(kindFor).find(k=>kindFor[k]===state.kind),old=db[col].find(x=>x.id===state.id);const data={...old,...Object.fromEntries(new FormData(e.target)),id:state.id||uuid(),...(state.image?{image:state.image}:{})};for(const k of ['planned','done','rework'])if(k in data)data[k]=Number(data[k]);run(async()=>{await persist(state.kind,data,!!state.id);$('#modal').classList.remove('open');edit=null;draw();msg(mode==='cloud'?'已保存到云端':'已保存到本浏览器')})});
$('#cancel').onclick=()=>{if(!busy){$('#modal').classList.remove('open');edit=null;sourceScan=null;sessionStorage.removeItem(SOURCE_DRAFT)}};
$('#menu').onclick=()=>$('#side').classList.toggle('open');
$('#nav').onclick=e=>{const b=e.target.closest('[data-view="dashboard"]');if(b&&!busy){$('#side').classList.remove('open')}};
$('#overviewSettingsButton').onclick=()=>{
 if(busy||reading||edit||hasPlanEdits()||hasPasswordEdits()||document.querySelector('.modal.open')){msg('请先保存当前修改并关闭弹窗，再打开设置');return}
 if(!['cloud','demo'].includes(mode)||cloudError||passwordRecovery.hasIntent())return;
 const modal=document.createElement('section');modal.id='overviewSettings';modal.className='modal open';
 modal.innerHTML='<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="overviewSettingsTitle" style="width:min(1000px,100%)"><div class="row"><h2 id="overviewSettingsTitle">设置</h2><button type="button" class="btn" id="closeOverviewSettings">收起</button></div>'+settings()+'</div>';
 $('#root').append(modal);$('#closeOverviewSettings').focus();
 $('#closeOverviewSettings').onclick=()=>{
  if(busy)return;if(hasPasswordEdits()){msg('请先保存或清空正在填写的密码');return}
  const target=$('#analysisTarget')?.value.trim(),saved=analysisTarget();let changed=target!==undefined&&target!==saved;
  if(changed)try{changed=chatTarget(target)!==chatTarget(saved)}catch{}
  if(changed){msg('请先保存对话设置，再收起');return}modal.remove();draw();$('#overviewSettingsButton').focus();
 };
};
const planSaveQueue=[];let planSaving=false;
function hasOriginalEdits(){return !!document.querySelector('[data-original-editor][data-original-unsaved="true"]')}
function hasPlanEdits(ignoreOriginal=false){return planSaving||planSaveQueue.length>0||!!document.querySelector('[data-plan-unsaved="true"]')||document.activeElement?.matches('[data-plan-input]')||!ignoreOriginal&&(hasOriginalEdits()||hasImageEdits())}
function originalStageEditor(batchId){return [...document.querySelectorAll('[data-original-editor]')].find(editor=>editor.dataset.batchId===batchId)}
function originalStageStatus(editor,message){const node=editor?.querySelector('[data-original-save-state]');if(node)node.textContent=message}
async function saveOriginalStage(batchId,{quiet=false}={}){
 const editor=originalStageEditor(batchId),batch=db.batches.find(record=>record.id===batchId),owner=session?.user.id;
 if(!editor||!batch)throw Error('原图需求已变化，请刷新后重试');
 if(edit||hasPlanEdits(true)||syncingAnalysis||folderCreating||folderDeleting||Object.values(completionStates).some(state=>state.running)||Object.values(originalGenerationStates).some(state=>state.running))throw Error('请先等待当前编辑、同步或制作完成');
 if((batch.sourceSummary?.originalGenerationJobs||[]).some(job=>['preparing','queued','clicked','uncertain'].includes(job.state)))throw Error('上一条原图制作任务状态待核对，请先打开制作对话检查');
 const requirement=editor.querySelector('[data-original-requirement]').value,template=editor.querySelector('[data-original-template]')?.value??batch.originalTemplateUrl??batch.sourceSummary?.originalTemplateUrl??'';
 if(requirement===originalRequirement(batch)&&template===(batch.originalTemplateUrl??batch.sourceSummary?.originalTemplateUrl??'')){editor.dataset.originalUnsaved='false';return batch}
 originalStageStatus(editor,'正在保存…');
 try{await persist('batch',{...batch,originalRequirement:requirement,originalTemplateUrl:template},true);if(owner!==session?.user.id)throw Error('账号已变化，请重新读取原图需求');const unchanged=editor.querySelector('[data-original-requirement]').value===requirement&&(editor.querySelector('[data-original-template]')?.value??template)===template;editor.dataset.originalUnsaved=String(!unchanged);originalStageStatus(editor,unchanged?'已保存':'本次版本已保存，新修改尚未保存');if(!quiet){msg(unchanged?'原图需求已保存':'本次版本已保存，请继续保存新修改');if(!hasOriginalEdits())draw()}return db.batches.find(record=>record.id===batchId)}catch(error){originalStageStatus(editor,'未保存，请重试');throw error}
}
$('#root').addEventListener('input',event=>{const editor=event.target.closest('[data-original-editor]');if(editor&&event.target.matches('[data-original-requirement],[data-original-template]')){editor.dataset.originalUnsaved='true';originalStageStatus(editor,'未保存')}});
$('#root').addEventListener('submit',event=>{const editor=event.target;if(!editor.matches('[data-original-editor]'))return;event.preventDefault();if(!busy)run(()=>saveOriginalStage(editor.dataset.batchId))});
function hasFolderNameEdit(batchId,key){return [...document.querySelectorAll('[data-folder-editor]')].some(editor=>editor.dataset.batchId===batchId&&(key===undefined||editor.dataset.folderKey===key)&&!!editor.querySelector('[data-folder-input]:not([hidden])'))}
function originalPanelOwner(){return mode==='cloud'?session?.user.id:mode==='demo'?'demo':null}
function assertOriginalPanelSelection(selection){if(!selection||originalPanelOwner()!==selection.owner||activeOriginalPanel?.owner!==selection.owner||activeOriginalPanel.batchId!==selection.batchId||activeOriginalPanel.folderKey!==selection.folderKey)throw Error('原图操作窗口已变化，请重新打开对应文件夹');originalProductionPanel(db.batches.find(record=>record.id===selection.batchId),selection.folderKey)}
function restoreOriginalProductionPanel(previous){
 const selection=activeOriginalPanel;if(!selection||selection.owner!==originalPanelOwner()||passwordRecovery.hasIntent()){activeOriginalPanel=null;return}
 const batch=db.batches.find(record=>record.id===selection.batchId);let content;
 try{content=originalProductionPanel(batch,selection.folderKey,{completionState:completionStates[selection.batchId],generationState:originalGenerationStates[selection.batchId],deletionState:folderDeletionStates[selection.batchId]})}catch{activeOriginalPanel=null;msg('该文件夹已不在最新需求中，请重新选择');return}
 const modal=previous||document.createElement('section'),dirty=previous?.dataset.owner===selection.owner&&previous.dataset.batchId===selection.batchId&&previous.dataset.folderKey===selection.folderKey&&previous.querySelector('[data-original-editor]')?.dataset.originalUnsaved==='true';modal.id='originalProductionModal';modal.className='modal open';Object.assign(modal.dataset,selection);
 if(!dirty)modal.innerHTML='<div class="dialog original-production-dialog" role="dialog" aria-modal="true" aria-labelledby="originalProductionTitle" style="width:min(1100px,100%)"><div class="row"><h2 id="originalProductionTitle">原图制作</h2><button type="button" class="btn" data-action="close-original-production">关闭</button></div>'+content+'</div>';
 else{const current=document.createElement('div');current.innerHTML=content;for(const selector of ['[data-original-summary]','[data-original-folder-label]','[data-original-generation-status]']){const next=current.querySelector(selector),shown=modal.querySelector(selector);if(next&&shown)shown.innerHTML=next.innerHTML}}
 modal.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();closeOriginalProduction()}};$('#root').append(modal);
}
function openOriginalProduction(batchId,folderKey){
 if(edit||hasPlanEdits()||hasPasswordEdits()||hasFolderNameEdit(batchId)||document.querySelector('.modal.open'))throw Error('请先保存当前修改并关闭弹窗');
 const batch=db.batches.find(record=>record.id===batchId);originalProductionPanel(batch,folderKey);
 activeOriginalPanel={owner:originalPanelOwner(),batchId,folderKey};restoreOriginalProductionPanel();$('#originalProductionModal [data-action="close-original-production"]')?.focus();
}
function closeOriginalProduction(){
 if(busy||hasPlanEdits()){msg('请先保存原图需求并等待当前操作完成，再关闭');return}
 const selection=activeOriginalPanel;activeOriginalPanel=null;$('#originalProductionModal')?.remove();draw();
 for(const button of document.querySelectorAll('[data-action="open-original-production"]'))if(button.dataset.id===selection?.batchId&&button.dataset.folderKey===selection?.folderKey){button.focus();break}
}
function hasImageEdits(){return !!document.querySelector('[data-image-editor][data-image-unsaved="true"]')}
function imageStageEditor(batchId,imageType){return [...document.querySelectorAll('[data-image-editor]')].find(editor=>editor.dataset.batchId===batchId&&editor.dataset.imageType===imageType)}
function imageStageStatus(editor,message){const node=editor?.querySelector('[data-image-save-state]');if(node)node.textContent=message}
async function saveImageStage(batchId,imageType,{quiet=false}={}){
 const editor=imageStageEditor(batchId,imageType),batch=db.batches.find(record=>record.id===batchId),owner=session?.user.id;
 if(!editor||!batch||!IMAGE_PRODUCTION_TYPES.includes(imageType))throw Error('图片制作需求已变化，请重新打开');
 if(edit||hasPlanEdits(true)||syncingAnalysis||folderCreating||folderDeleting||Object.values(completionStates).some(state=>state.running)||Object.values(imageGenerationStates).some(state=>state.running))throw Error('请先等待当前编辑、同步或制作完成');
 if((batch.sourceSummary?.imageGenerationJobs||[]).some(job=>job.imageType===imageType&&['preparing','queued','clicked','uncertain'].includes(job.state)))throw Error('上一条'+imageType+'制作任务状态待核对，请先打开对应制作对话检查');
 const requirement=editor.querySelector('[data-image-requirement]').value.trim(),templateUrl=editor.querySelector('[data-image-template]').value.trim(),saved=imageProductionSettings(batch,imageType);
 if(requirement===saved.requirement&&templateUrl===saved.templateUrl){editor.dataset.imageUnsaved='false';return batch}
 const settings=imageProductionSettings({...batch,sourceSummary:{...batch.sourceSummary,imageProduction:{...batch.sourceSummary?.imageProduction,[imageType]:{requirement,templateUrl}}}},imageType);
 if(templateUrl&&!imageTemplatePrompt(templateUrl,imageType))throw Error('请填写完整的 Google Drive '+imageType+'模板文件夹链接');
 imageStageStatus(editor,'正在保存…');
 try{
  if(mode==='cloud')await loadCloud();if(owner!==session?.user.id)throw Error('账号已变化，制作需求未保存');
  const current=db.batches.find(record=>record.id===batchId);if(!current)throw Error('批次已变化，请重新打开');
  const summary={...current.sourceSummary,imageProduction:{...current.sourceSummary?.imageProduction,[imageType]:{...current.sourceSummary?.imageProduction?.[imageType],requirement:settings.requirement,templateUrl:settings.templateUrl}}};
  if(mode==='cloud')await apply([{table:'batches',action:'update',row:{id:batchId,source_summary:summary,updated_at:new Date().toISOString()}}]);
  else if(mode==='demo'){current.sourceSummary=summary;saveDemo()}else throw Error('请先登录工作台');
  if(owner!==session?.user.id)throw Error('账号已变化，请重新读取制作需求');
  const unchanged=editor.querySelector('[data-image-requirement]').value.trim()===requirement&&editor.querySelector('[data-image-template]').value.trim()===templateUrl;
  editor.dataset.imageUnsaved=String(!unchanged);imageStageStatus(editor,unchanged?'已保存':'本次版本已保存，新修改尚未保存');
  if(!quiet){msg(imageType+'需求已保存');if(!hasImageEdits())draw()}return db.batches.find(record=>record.id===batchId);
 }catch(error){imageStageStatus(editor,'未保存，请重试');throw error}
}
function assertImagePanelSelection(selection){
 if(!selection||selection.owner!==originalPanelOwner()||['owner','batchId','folderKey','imageType'].some(key=>activeImagePanel?.[key]!==selection[key]))throw Error('制作窗口已变化，请重新打开对应类型');
 imageProductionPanel(db.batches.find(record=>record.id===selection.batchId),selection.folderKey,selection.imageType);
}
function restoreImageProductionPanel(previous){
 const selection=activeImagePanel;if(!selection||selection.owner!==originalPanelOwner()||passwordRecovery.hasIntent()){activeImagePanel=null;return}
 const batch=db.batches.find(record=>record.id===selection.batchId);let content;
 try{content=imageProductionPanel(batch,selection.folderKey,selection.imageType,{completionState:completionStates[selection.batchId],generationState:imageGenerationStates[imageStateKey(selection.batchId,selection.imageType)],deletionState:folderDeletionStates[selection.batchId]})}catch{activeImagePanel=null;msg('该文件夹已不在最新需求中，请重新选择');return}
 const modal=previous||document.createElement('section'),dirty=previous&&['owner','batchId','folderKey','imageType'].every(key=>previous.dataset[key]===selection[key])&&previous.querySelector('[data-image-editor]')?.dataset.imageUnsaved==='true';
 modal.id='imageProductionModal';modal.className='modal open';Object.assign(modal.dataset,selection);
 if(!dirty)modal.innerHTML='<div class="dialog image-production-dialog" role="dialog" aria-modal="true" aria-labelledby="imageProductionTitle" style="width:min(1100px,100%)"><div class="row"><h2 id="imageProductionTitle">'+esc(selection.imageType)+'制作</h2><button type="button" class="btn" data-action="close-image-production">关闭</button></div>'+content+'</div>';
 else{const current=document.createElement('div');current.innerHTML=content;for(const selector of ['[data-image-summary]','[data-image-folder-label]','[data-image-generation-status]','[data-image-instruction-panel]']){const next=current.querySelector(selector),shown=modal.querySelector(selector);if(next&&shown)shown.innerHTML=next.innerHTML}}
 modal.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();closeImageProduction()}};$('#root').append(modal);
}
function openImageProduction(batchId,folderKey,imageType){
 if(edit||hasPlanEdits()||hasPasswordEdits()||hasFolderNameEdit(batchId)||document.querySelector('.modal.open'))throw Error('请先保存当前修改并关闭弹窗');
 imageProductionPanel(db.batches.find(record=>record.id===batchId),folderKey,imageType);
 activeImagePanel={owner:originalPanelOwner(),batchId,folderKey,imageType};restoreImageProductionPanel();$('#imageProductionModal [data-action="close-image-production"]')?.focus();
}
function closeImageProduction(){
 if(busy||hasPlanEdits()){msg('请先保存制作需求并等待当前操作完成，再关闭');return}
 const selection=activeImagePanel;activeImagePanel=null;$('#imageProductionModal')?.remove();draw();
 for(const button of document.querySelectorAll('[data-action="open-image-production"]'))if(['batchId','folderKey','imageType'].every(key=>(key==='batchId'?button.dataset.id:button.dataset[key])===selection?.[key])){button.focus();break}
}
$('#root').addEventListener('input',event=>{const editor=event.target.closest('[data-image-editor]');if(editor&&event.target.matches('[data-image-requirement],[data-image-template]')){editor.dataset.imageUnsaved='true';imageStageStatus(editor,'未保存')}});
$('#root').addEventListener('submit',event=>{const editor=event.target;if(!editor.matches('[data-image-editor]'))return;event.preventDefault();if(!busy)run(()=>saveImageStage(editor.dataset.batchId,editor.dataset.imageType))});
function redrawPlansWhenIdle(){setTimeout(()=>{if(!hasPlanEdits()&&!edit&&view==='dashboard')draw()},150)}
$('#root').addEventListener('focusout',e=>{if(e.target.matches('[data-plan-input]'))redrawPlansWhenIdle()});
$('#root').addEventListener('input',e=>{if(e.target.matches('[data-plan-input]')){e.target.setCustomValidity('');e.target.dataset.planUnsaved=String(e.target.value!==e.target.defaultValue)}});
$('#root').addEventListener('change',e=>{
 const input=e.target;if(!input.matches('[data-plan-input]')||input.value===input.defaultValue)return;
 const editor=input.closest('[data-plan-editor]'),batch=db.batches.find(b=>b.id===editor?.dataset.batchId);if(!batch)return;
 try{saveFolderPlanCount(batch.sourceSummary||{},editor.dataset.folderKey,input.dataset.type,input.value)}catch(error){input.setCustomValidity(error.message);input.reportValidity();return}
 const state=input.parentElement.querySelector('[data-plan-save-state]');state.textContent=' 待保存';
 planSaveQueue.push({input,state,batchId:batch.id,owner:session?.user.id,key:editor.dataset.folderKey,type:input.dataset.type,value:input.value});flushPlanSaves();
});
async function flushPlanSaves(){
 if(planSaving||!planSaveQueue.length)return;
 if(busy||syncingAnalysis){setTimeout(flushPlanSaves,200);return}
 planSaving=true;const item=planSaveQueue.shift();
 await run(async()=>{try{
  if(item.owner!==session?.user.id)throw Error('账号已变化，请重新读取');
  const batch=db.batches.find(b=>b.id===item.batchId);if(!batch)throw Error('批次已变化，请刷新后重试');
  const summary=saveFolderPlanCount(batch.sourceSummary||{},item.key,item.type,item.value);item.state.textContent=' 保存中…';
  if(mode==='cloud'){
   const owner=session?.user.id;const {error}=await client.rpc('etsy_apply_changes',{operations:[{table:'batches',action:'update',row:{id:batch.id,source_summary:summary,updated_at:new Date().toISOString()}}]});if(error)throw error;
   if(owner!==session?.user.id)throw Error('账号已变化，请重新读取');
   const row=raw.batches.find(b=>b.id===batch.id);if(row)row.source_summary=summary;
  }else if(mode!=='demo')throw Error('请先登录');
  const current=db.batches.find(b=>b.id===batch.id);if(current)current.sourceSummary=summary;if(mode==='demo')saveDemo();item.input.defaultValue=item.value;item.input.dataset.planUnsaved=String(item.input.value!==item.value);item.state.textContent=' 已保存';
 }catch(error){item.state.textContent=' 未保存，请重试';throw error}});
 planSaving=false;if(planSaveQueue.length)flushPlanSaves();else redrawPlansWhenIdle();
}
$('#root').onclick=e=>{
 const b=e.target.closest('[data-action]');if(!b||busy)return;
 const a=b.dataset.action,i=b.dataset.id,col=b.dataset.kind;
 if(a==='reset-workbench-password'){requestWorkbenchPasswordReset();return}if(a==='leave-password-recovery'){passwordRecovery.finish();location.assign(siteUrl);return}
 if(a==='login'){run(login);return}if(a==='demo'){enterDemo();return}if(a==='retry'){ $('#refreshCloud').click();return }
 if(a==='close-original-production'){closeOriginalProduction();return}
 if(a==='close-image-production'){closeImageProduction();return}
 if(mode!=='cloud'&&mode!=='demo')return;if(cloudError)return;
 if(a==='open-original-production'){try{openOriginalProduction(i,b.dataset.folderKey)}catch(error){msg(error.message)}return}
 if(a==='open-image-production'){try{openImageProduction(i,b.dataset.folderKey,b.dataset.imageType)}catch(error){msg(error.message)}return}
 if(a==='copy-image-instruction'){
  const value=b.closest('[data-image-stage]')?.querySelector('[data-image-instruction]')?.value;
  if(value)run(async()=>{await navigator.clipboard.writeText(value);msg('已复制指令')});
  return;
 }
 if(a==='generate-image-prompt'){
  const type=b.dataset.imageType,batch=db.batches.find(record=>record.id===i),editor=imageStageEditor(i,type),link=editor?.querySelector('[data-image-template]')?.value||imageProductionSettings(batch,type).templateUrl,prompt=imageTemplatePrompt(link,type);
  if(!editor||!prompt){msg('请先填写该类型的 Google Drive 模板文件夹链接');return}editor.querySelector('[data-image-requirement]').value=prompt;editor.dataset.imageUnsaved='true';imageStageStatus(editor,'提示词已更新，请保存需求');return;
 }
 if(a==='copy-image-prompt'){const value=imageStageEditor(i,b.dataset.imageType)?.querySelector('[data-image-requirement]')?.value;if(!value?.trim()){msg('请先生成或填写制作提示词');return}run(async()=>{await navigator.clipboard.writeText(value);msg('已复制'+b.dataset.imageType+'提示词')});return}
 if(hasImageEdits()&&!['generate-image-pilot','generate-image-all','resume-image'].includes(a)){msg('请先保存图片制作需求，再执行其他操作');return}
 if(['generate-image-pilot','generate-image-all','resume-image'].includes(a)){if(hasFolderNameEdit(i)||hasPlanEdits(true)){msg('请先保存数量和文件夹名称修改');return}run(()=>handoffImageGeneration(i,b.dataset.imageType,a==='generate-image-pilot'?'pilot':'all',{resume:a==='resume-image',folderKey:a==='generate-image-pilot'?b.dataset.folderKey:undefined}));return}
 if(a==='generate-original-prompt'){
  const batch=db.batches.find(record=>record.id===i),editor=originalStageEditor(i),prompt=originalTemplatePrompt(batch?.doc);if(!editor||!prompt){msg('请先在批次中填写 Google Drive 文件夹链接');return}editor.querySelector('[data-original-requirement]').value=prompt;editor.dataset.originalUnsaved='true';originalStageStatus(editor,'提示词已更新，请保存原图需求');return;
 }
 if(a==='copy-original-prompt'){const value=b.closest('[data-original-stage]')?.querySelector('[data-original-instruction]')?.value;if(value)run(async()=>{await navigator.clipboard.writeText(value);msg('已复制指令')});return}
 if(a==='copy-original-rules'){const value=originalStageEditor(i)?.querySelector('[data-original-requirement]')?.value;if(!value?.trim()){msg('请先生成或填写原图提示词');return}run(async()=>{await navigator.clipboard.writeText(value);msg('已复制原图提示词')});return}
 if(hasOriginalEdits()&&!['generate-originals-pilot','generate-originals-all','resume-originals'].includes(a)){msg('请先保存原图需求，再执行其他操作');return}
 if(a==='confirm-create-folders'){if(hasPlanEdits()||hasFolderNameEdit(i)){msg('请先保存原图、数量和文件夹名称修改');return}run(()=>handoffFolderGeneration(i));return}
 if(a==='delete-folder'){if(hasPlanEdits()||hasFolderNameEdit(i)){msg('请先保存数量和文件夹名称修改');return}run(()=>prepareFolderDeletion(i,b.dataset.folderKey));return}
 if(a==='scan-completion'){if(hasFolderNameEdit(i)||hasPlanEdits()){msg('请先保存数量和文件夹名称修改');return}run(()=>refreshCompletion(i));return}
 if(['generate-originals-pilot','generate-originals-all','resume-originals'].includes(a)){if(hasFolderNameEdit(i)||hasPlanEdits(true)){msg('请先保存数量和文件夹名称修改');return}run(()=>handoffOriginalGeneration(i,a==='generate-originals-pilot'?'pilot':'all',{resume:a==='resume-originals',folderKey:a==='generate-originals-pilot'?b.dataset.folderKey:undefined}));return}
 if(['edit-folder-name','cancel-folder-name','confirm-folder-name'].includes(a)){
  const editor=b.closest('[data-folder-editor]');if(!editor)return;
  const input=editor.querySelector('[data-folder-input]');
  if(a==='confirm-folder-name'){const batch=db.batches.find(r=>r.id===editor.dataset.batchId);if(batch)run(async()=>{
   if(syncingAnalysis)throw Error('正在同步需求，请稍后确认名称');
   const summary=renameFolder(batch.sourceSummary||{},editor.dataset.folderKey,input.value);
   if(mode==='cloud')await apply([{table:'batches',action:'update',row:{id:batch.id,source_summary:summary,updated_at:new Date().toISOString()}}]);else{batch.sourceSummary=summary;saveDemo()}
   draw();msg('文件夹名称已确认并保存');
  });return}
  const editing=a==='edit-folder-name';input.hidden=!editing;editor.querySelector('[data-folder-label]').hidden=editing;
  for(const button of editor.querySelectorAll('button'))button.hidden=button.dataset.action==='edit-folder-name'?editing:!editing;
  for(const createButton of document.querySelectorAll('[data-action="confirm-create-folders"]'))if(createButton.dataset.id===editor.dataset.batchId)createButton.disabled=!!folderCreationStates[editor.dataset.batchId]?.running||hasFolderNameEdit(editor.dataset.batchId);
  if(editing){input.focus();input.select()}else input.value=editor.querySelector('[data-folder-label]').textContent;
  return;
 }
 if(a==='save-analysis-target'){run(saveAnalysisTarget);return}
 if(a==='paste-analysis'){const record=db.batches.find(r=>r.id===i);if(record)openSummaryPaste(record);return}
 if(a==='sync-analysis'){const record=db.batches.find(r=>r.id===i);if(record)run(()=>syncAnalysis(record));return}
 if(a==='analyze-document'){const record=db.batches.find(r=>r.id===i);if(record)run(()=>handoffDocument(record));return}
 if(a.startsWith('new-')){const kind=a.slice(4);if(tableFor[kind])openForm(kind);return}
 if(a.startsWith('edit-')){const kind=a.slice(5),c=Object.keys(kindFor).find(k=>kindFor[k]===kind);if(c)openForm(kind,db[c].find(x=>x.id===i));return}
 if(a==='add-task'){openForm('task',null,{product:i});return}
 if(a==='review-image'){const image=db.images.find(r=>r.id===i),review=db.qa.find(q=>q.image===i);if(review)openForm('qa',review);else{openForm('qa',null,{product:image.product,name:image.name,type:image.type,url:image.url});edit.image=i;}return}
 if(a==='json'){download('etsy-studio-'+mode+'-backup.json',JSON.stringify(mode==='cloud'?backup(raw):{version:1,data:db},null,2),'application/json');return}
 if(a==='csv'){const rows=[['产品','类型','计划','完成','状态','Skill'],...db.tasks.map(t=>[pname(t.product),t.type,t.planned,t.done,t.status,t.skill])];const cell=x=>{let s=String(x??'');if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};download('etsy-studio-tasks.csv','\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8');return}
 if(a==='copy'){const t=db.tasks.find(t=>t.id===i),p=db.products.find(p=>p.id===t.product);if(!p){msg('请先恢复或关联产品');return}const text=`请调用现有「${t.skill||'待指定 Skill'}」执行任务。\n产品：${p.name}\n类型：${t.type}\n数量：${t.planned}\n设计要求：${p.notes}\n任务要求：${t.notes}\n原图文件夹：${p.source}\n输出文件夹：${t.output}\n请按现有 Skill 命名，完成后反馈实际生成和上传数量。`;navigator.clipboard.writeText(text).then(()=>msg('任务指令已复制')).catch(()=>prompt('复制任务指令',text));return}
 run(async()=>{
  if(a==='del'&&confirm('将记录及仍在使用的下级记录移入回收站？'))await remove(col,i);
  if(a==='restore'){const item=db.trash.find(x=>x.id===i);if(item)await remove(item.kind,mode==='cloud'?item.record.id:item.id,true)}
  if(a==='purge'&&confirm('永久删除此记录及关联记录？无法恢复。')){const item=db.trash.find(x=>x.id===i);if(item)await purge([item])}
  if(a==='empty-trash'&&confirm('永久清空回收站及其中记录关联的数据？无法恢复。'))await purge(db.trash);
  if(a==='reset'&&mode==='demo'&&confirm('覆盖本浏览器演示记录？云端数据不受影响。')){db=structuredClone({...sample,images:[]});saveDemo();draw()}
 });
};
$('#root').addEventListener('input',e=>{if(e.target.id==='search'){const q=e.target.value.toLowerCase();document.querySelectorAll('tbody tr').forEach(r=>r.hidden=!(r.dataset.search||'').includes(q))}});
$('#root').addEventListener('change',e=>{if(e.target.id!=='restore'||busy)return;const f=e.target.files[0];e.target.value='';if(!f)return;if(f.size>10*1024*1024){msg('备份文件不能超过 10 MB');return}run(async()=>{
 const parsed=JSON.parse(await f.text());
 if(mode==='cloud') {const ops=importOps(parsed);if(!ops.length){msg('备份没有可导入的记录');return}if(!confirm(`将 ${ops.length} 条记录作为新记录导入当前账号？原记录会保留，重复导入会产生副本。`))return;await apply(ops);msg('备份已完整导入云端')}
 else {if(parsed.version===2)throw Error('云端备份请登录后恢复');const d=parsed.data||parsed;importOps(parsed);if(!confirm('用备份覆盖当前浏览器的演示数据？'))return;db={...emptyDb(),...d};saveDemo();draw();msg('备份已恢复到本地演示')}
})});
function download(name,text,type){const a=document.createElement('a'),u=URL.createObjectURL(new Blob([text],{type}));a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
let authTicket=0,authInitialized=false,authEventVersion=0;
async function setSession(next){
 if(switchingAccount&&next)return;
 if(passwordRecovery.pending()&&next){landing('密码设置链接尚未通过验证，请重新打开邮件中的链接，或重新发送密码设置邮件。');return}
 if(passwordRecovery.active(next)){
  const same=session?.user.id===next.user.id&&mode==='cloud';if(!same){++authTicket;++epoch;db=emptyDb();raw=emptyTables();edit=null;$('#modal').classList.remove('open')}
  session=next;mode='cloud';cloudError=false;clearDriveAccess();driveReadAuth.clear();if(same)chrome();else draw();return;
 }
 const owner=next?.user.id;if(owner!==session?.user.id)driveReadAuth.clear();if(owner&&session?.user.id&&owner!==session.user.id&&!driveAuth.getAccess(owner))clearDriveAccess();refreshDriveAccess(owner);
 if(driveAccess)for(const [key,callback] of [[FOLDER_CREATE_DRAFT,folderOAuthReturn],[FOLDER_DELETE_DRAFT,folderDeleteOAuthReturn]]){let pending;try{pending=JSON.parse(sessionStorage.getItem(key)||'null')}catch{}if(matchingFolderAuthorization(pending,owner,callback))driveAccess.createScope=pending.scope;}
 if(next?.user.id===session?.user.id&&mode==='cloud'){session=next;chrome();resumeAuthorizedWork();return}
 for(const key of Object.keys(folderCreationStates))delete folderCreationStates[key];for(const key of Object.keys(completionStates))delete completionStates[key];for(const key of Object.keys(originalGenerationStates))delete originalGenerationStates[key];for(const key of Object.keys(imageGenerationStates))delete imageGenerationStates[key];imageJobs.clear();for(const key of Object.keys(folderDeletionStates))delete folderDeletionStates[key];originalJobs.clear();completionAttempts.clear();localFolderParents.clear();$('#folderAuthorization')?.remove();$('#folderDeleteDialog')?.remove();
 const ticket=++authTicket;++epoch;session=next;db=emptyDb();raw=emptyTables();edit=null;$('#modal').classList.remove('open');
 if(!next){mode='signedout';cloudError=false;draw();return}
 mode='cloud';cloudError=true;loadGoogleIdentity().catch(()=>{});$('#root').innerHTML='<div class="panel">正在读取当前账号的云端数据…</div>';chrome();
 try{await configureOriginalChat(next,ticket);if(ticket!==authTicket)return;await configureImageChats(next,ticket);if(ticket!==authTicket)return;await loadCloud();if(ticket!==authTicket)return;const {error}=await client.from('profiles').upsert({user_id:next.user.id,display_name:next.user.user_metadata.full_name||'',avatar_url:next.user.user_metadata.avatar_url||'',updated_at:new Date().toISOString()},{onConflict:'user_id'});if(ticket!==authTicket||next.user.id!==session?.user.id)return;if(error)msg('已登录，但个人资料保存失败：'+error.message);resumeAuthorizedWork()}catch(e){if(ticket===authTicket){cloudError=true;draw();msg('云端连接失败：'+e.message)}}
}
client.auth.onAuthStateChange((event,next)=>{const version=++authEventVersion;if(switchingAccount&&next)return;passwordRecovery.observe(event,next);if(event==='SIGNED_OUT'||event==='PASSWORD_RECOVERY'){clearDriveAccess();driveReadAuth.clear()}else driveAuth.capture(next);setTimeout(()=>{if(version===authEventVersion)setSession(next)},0)});
window.addEventListener('focus',refreshInBackground);
setInterval(()=>{if(document.visibilityState==='visible')refreshInBackground()},30000);
landing();
const initialAuthVersion=authEventVersion;
client.auth.getSession().then(({data,error})=>{authInitialized=true;if(switchAccountRequested){run(switchAccount);return}if(authEventVersion!==initialAuthVersion){resumeAuthorizedWork();return}if(error){mode='signedout';landing('登录状态检查失败，请重试。');msg(error.message)}else setSession(data.session)}).catch(()=>{authInitialized=true;if(switchAccountRequested){run(switchAccount);return}if(authEventVersion!==initialAuthVersion){resumeAuthorizedWork();return}mode='signedout';landing('连接失败，请检查网络后重试。')});

function currentFolderRequest(request){const batch=db.batches.find(b=>b.id===request.batchId);assertFolderCreateRequest(request,batch,session?.user.id);return batch}
function currentFolderJob(request){if(request.kind!=='batch')return currentFolderRequest(request);const batch=db.batches.find(b=>b.id===request.batchId);assertFolderBatchRequest(request,batch,session?.user.id);return batch}
function recoveryKey(request){return JSON.stringify([request.owner,request.batchId,request.key])}
function folderRecovery(request,value){
 let all={};try{all=JSON.parse(sessionStorage.getItem(FOLDER_CREATE_RECOVERY)||'{}')}catch{}
 const key=recoveryKey(request);if(value===null)delete all[key];else if(value)all[key]=value;
 if(value!==undefined)sessionStorage.setItem(FOLDER_CREATE_RECOVERY,JSON.stringify(all));
 const item=all[key];return item?.name===request.name&&item.destinationKey===request.destination.key?item:null;
}
async function saveFolderCreation(request,record){
 const batch=currentFolderRequest(request),summary={...batch.sourceSummary,folderCreations:{...batch.sourceSummary?.folderCreations,[request.key]:{...record,name:request.name,destinationKey:request.destination.key,address:request.address,confirmedAt:new Date().toISOString()}}};
 await apply([{table:'batches',action:'update',row:{id:batch.id,source_summary:summary,updated_at:new Date().toISOString()}}]);
}
function showFolderAuthorization(request,{full=false,preservePending=false}={}){
 currentFolderJob(request);if(!preservePending)sessionStorage.removeItem(FOLDER_CREATE_DRAFT);$('#folderAuthorization')?.remove();
 const modal=document.createElement('div');modal.id='folderAuthorization';modal.className='modal open';
 const names=request.kind==='batch'?'<p>本批次 '+request.requests.length+' 个文件夹：</p><ul>'+request.requests.map(item=>'<li>'+esc(item.name)+'</li>').join('')+'</ul>':'<p>文件夹名称：<strong>'+esc(request.name)+'</strong></p>';
 modal.innerHTML='<div class="dialog" role="dialog" aria-modal="true"><h2>授权创建文件夹</h2>'+names+'<p>保存地址：<a target="_blank" rel="noopener noreferrer" href="'+esc(request.destination.url)+'">打开目标文件夹</a></p><p class="muted">'+(full?'当前权限无法访问这个保存地址。继续时 Google 将请求访问和管理全部 Drive 文件的权限；本工作台仅在本次确认的目录下创建或复用同名文件夹。':'需要 Google Drive 创建文件夹权限。授权返回后，会核对完整名称列表和保存地址并继续本次创建。')+'</p><div class="dialog-foot"><button class="btn" id="cancelFolderAuthorization">取消</button><button class="btn primary" id="continueFolderAuthorization">'+(full?'授权完整 Drive 访问并继续':'授权 Google Drive 并继续')+'</button></div></div>';
 document.body.append(modal);$('#cancelFolderAuthorization').onclick=()=>{sessionStorage.removeItem(FOLDER_CREATE_DRAFT);const state=folderCreationStates[request.batchId];if(state)state.message='已取消授权；已完成 '+state.completed+'/'+state.total+' 个文件夹';modal.remove();draw()};$('#continueFolderAuthorization').onclick=()=>run(async()=>{
  currentFolderJob(request);const attempt=crypto.randomUUID(),redirect=new URL(siteUrl);redirect.searchParams.set('folder_create',attempt);sessionStorage.setItem(FOLDER_CREATE_DRAFT,JSON.stringify({...request,scope:full?'full':'file',attempt,oauthAt:Date.now()}));
  const scope=full?'https://www.googleapis.com/auth/drive':driveCreateScope;
  try{const {error}=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:redirect.href,scopes:'openid email profile '+driveMetadataScope+' '+scope,queryParams:{include_granted_scopes:'true',login_hint:session.user.email,prompt:'consent'}}});if(error)throw error}catch(error){sessionStorage.removeItem(FOLDER_CREATE_DRAFT);throw error}
 });
}
const driveResumeWaits=new Map();let authorizedWorkRetry;
function clearDriveResumeWait(kind){const state=driveResumeWaits.get(kind);if(state?.timer)clearTimeout(state.timer);driveResumeWaits.delete(kind)}
function waitForDriveCredential(kind,resume,fallback){
 const state=driveResumeWaits.get(kind)||{attempts:0,timer:null,shown:false};driveResumeWaits.set(kind,state);if(state.timer||state.shown)return;
 if(state.attempts<10){state.attempts++;state.timer=setTimeout(()=>{state.timer=null;resume()},250);return}
 state.shown=true;fallback();
}
function clearOAuthQuery(name,expected){const url=new URL(location.href);if(url.searchParams.get(name)===expected){url.searchParams.delete(name);history.replaceState(null,'',url.href)}}
function resumeAuthorizedWork(){
 if(switchingAccount||passwordRecovery.hasIntent()||!authInitialized||mode!=='cloud'||cloudError)return;refreshDriveAccess();
 if(reading||busy){if(!authorizedWorkRetry)authorizedWorkRetry=setTimeout(()=>{authorizedWorkRetry=null;resumeAuthorizedWork()},200);return}
 if(folderDeleteOAuthReturn){resumeFolderDeletion();return}if(completionOAuthReturn){resumeCompletionScan();return}if(folderOAuthReturn){resumeFolderCreation();return}resumeBatchDraft();
}
function resumeFolderCreation(){
 if(folderResumeStarted||mode!=='cloud'||!session||cloudError||reading)return;
 folderResumeStarted=true;clearDriveResumeWait('folder');sessionStorage.removeItem(FOLDER_CREATE_DRAFT);clearOAuthQuery('folder_create',folderOAuthReturn);$('#folderAuthorization')?.remove();
 msg('文件夹创建已改为 GPT 交接，请点击“确认创建全部文件夹”发送最新名单');
}
async function selectLocalFolderParent(request){
 if(!window.showDirectoryPicker)throw Error('当前浏览器不支持选择本地保存目录，请在 Chrome 中使用或填写 Google Drive 文件夹链接');
 const handleKey=JSON.stringify([request.owner,request.batchId,request.destination.key]);let parent=localFolderParents.get(handleKey);
 if(!parent)parent=await window.showDirectoryPicker({id:'etsy-studio-output',mode:'readwrite'});
 else if(await parent.queryPermission({mode:'readwrite'})!=='granted'&&await parent.requestPermission({mode:'readwrite'})!=='granted')throw Error('本地目录未授权，本次没有创建文件夹');
 if(request.destination.parentName&&parent.name!==request.destination.parentName)throw Error('所选目录与保存地址的末级名称不一致，请选择“'+request.destination.parentName+'”目录');
 currentFolderJob(request);localFolderParents.set(handleKey,parent);return parent;
}
async function createOneConfirmedFolder(request,job,parent){
 const batch=currentFolderJob(job);currentFolderRequest(request);let result;
 if(request.destination.provider==='local')result=await createLocalFolder(parent,request.name);
 else{
  const previous=folderCreationRecord(batch,request.key),retry=folderRecovery(request);
  try{result=await createDriveFolder({parentUrl:request.destination.url,name:request.name,token:driveAccess?.token,owner:request.owner,existingId:retry?.id||previous?.id})}
  catch(error){
   if(error.code==='UNCERTAIN'&&error.folderId){folderRecovery(request,{id:error.folderId,name:request.name,destinationKey:request.destination.key});try{currentFolderJob(job);await saveFolderCreation(request,{state:'pending',id:error.folderId,provider:'drive'})}catch{}}
   throw error;
  }
 }
 if(result?.provider!=='local'&&result?.id)folderRecovery(request,{id:result.id,name:request.name,destinationKey:request.destination.key});
 currentFolderJob(job);
 try{await saveFolderCreation(request,{...result,state:result.created?'created':'reused',provider:request.destination.provider})}catch{throw Error('目标文件夹已核对成功，但云端状态保存失败；再次确认会先检查同名文件夹，不会直接重复创建')}
 currentFolderJob(job);folderRecovery(request,null);return result;
}
async function performFolderCreation(request){
 if(mode!=='cloud'||!session)throw Error('请先登录正式工作台后确认建文件夹');
 if(folderDeleting)throw Error('正在同步删除文件夹，请稍后建文件夹');
 if(folderCreating)throw Error('正在处理建夹请求，请稍候');
 if(syncingAnalysis||hasPlanEdits())throw Error('请先等待需求同步或数量保存完成，再确认建文件夹');
 if(hasFolderNameEdit(request.batchId))throw Error('请先确认所有文件夹名称修改');
 const currentBatch=currentFolderJob(request),requests=request.kind==='batch'?request.requests:[request];if(requests.some(item=>currentBatch.sourceSummary?.folderDeletionPending?.[item.key]))throw Error('有文件夹删除尚未同步完成，请先重试该项删除');folderCreating=true;
 const state=folderCreationStates[request.batchId]={running:true,completed:0,total:requests.length,message:'正在准备创建 '+requests.length+' 个文件夹'};let current,created=0,reused=0;draw();
 try{
  const parent=request.destination.provider==='local'?await selectLocalFolderParent(request):null;
  if(request.destination.provider==='drive'&&(!driveAccess||driveAccess.owner!==session.user.id)){showFolderAuthorization(request);state.message='待授权：已完成 0/'+requests.length+' 个文件夹，授权后继续全部创建';return}
  for(const item of requests){
   current=item;currentFolderJob(request);state.message='正在处理 '+(state.completed+1)+'/'+state.total+'：'+item.name;draw();
   const result=await createOneConfirmedFolder(item,request,parent);state.completed++;if(result.created)created++;else reused++;
   state.message='已完成 '+state.completed+'/'+state.total+' 个文件夹';draw();
  }
  sessionStorage.removeItem(FOLDER_CREATE_DRAFT);$('#folderAuthorization')?.remove();state.message='全部 '+state.total+' 个文件夹已完成：新建 '+created+' 个，复用 '+reused+' 个';msg(state.message);
 }catch(error){
  if(error.code==='AUTH_EXPIRED'||error.code==='AUTH_REQUIRED'||error.code==='TARGET_ACCESS_REQUIRED'&&driveAccess?.createScope!=='full'){const full=error.code==='TARGET_ACCESS_REQUIRED'||driveAccess?.createScope==='full';if(error.code==='AUTH_EXPIRED'||error.code==='AUTH_REQUIRED')clearDriveAccess();showFolderAuthorization(request,{full});state.message='已完成 '+state.completed+'/'+state.total+' 个文件夹，授权后继续；已完成的会复用';return}
  state.message='已完成 '+state.completed+'/'+state.total+' 个文件夹；'+(current?current.name+'：':'')+(error.name==='AbortError'?'已取消目录选择':error.message||'请检查后重试');
  if(error.name==='AbortError'){msg(state.message);return}throw error;
 }finally{folderCreating=false;state.running=false;draw()}
}

function deletionRecoveryKey(request){return JSON.stringify([request.owner,request.batchId,request.key])}
function deletionRecovery(request,value){
 let all={};try{all=JSON.parse(sessionStorage.getItem(FOLDER_DELETE_RECOVERY)||'{}')}catch{}
 const key=deletionRecoveryKey(request);if(value===null)delete all[key];else if(value)all[key]=value;
 if(value!==undefined)sessionStorage.setItem(FOLDER_DELETE_RECOVERY,JSON.stringify(all));return all[key];
}
function currentDeletion(request){
 if(mode!=='cloud'||session?.user.id!==request.owner)throw Error('账号已变化，删除已停止');
 const batch=db.batches.find(b=>b.id===request.batchId);assertFolderDeletionRequest(request,batch,session.user.id);return batch;
}
function assertDeleteTarget(request,resolved){
 if(!resolved||resolved.parentId!==request.destination.parentId||resolved.name!==request.driveName)throw Error('Drive 文件夹名称或保存位置不一致，未删除');
 if(resolved.id&&(resolved.id===request.destination.parentId||(request.protectedIds||[]).includes(resolved.id)))throw Error('该文件夹是保存根目录或固定模板来源，不能在此删除');
 if(request.folderId&&resolved.id!==request.folderId)throw Error('Drive 文件夹编号已变化，未删除');
}
function deletionGenerationJobs(batch,request){return [...(batch.sourceSummary.originalGenerationJobs||[]),...(batch.sourceSummary.imageGenerationJobs||[])].filter(job=>(job.names||[]).some(name=>[request.name,request.driveName,request.sourceName].includes(name)))}
function assertNoPendingDeletionGeneration(batch,request){if(deletionGenerationJobs(batch,request).some(job=>['preparing','queued','clicked','uncertain'].includes(job.state)))throw Error('该品种的图片制作指令仍待确认，请先打开制作对话核对后再删除')}
async function prepareFolderDeletion(batchId,key,{request:saved}={}){
 if(mode!=='cloud'||!session)throw Error('请先登录正式工作台后同步删除 Drive 文件夹');
 if(folderCreating||folderDeleting||syncingAnalysis||Object.values(completionStates).some(state=>state.running)||Object.values(originalGenerationStates).some(state=>state.running))throw Error('请先等待当前操作完成');
 await loadCloud();const batch=db.batches.find(b=>b.id===batchId),request=saved||folderDeletionRequest(batch,key,session.user.id);currentDeletion(request);
 assertNoPendingDeletionGeneration(batch,request);
 const recovery=deletionRecovery(request)||batch.sourceSummary?.folderDeletionPending?.[key];
 if(recovery&&(recovery.request.destination.key!==request.destination.key||recovery.request.driveName!==request.driveName||request.folderId&&recovery.resolved?.id!==request.folderId))throw Error('上次删除记录与当前目录不一致，请先核对保存地址和目录编号');
 let resolved=recovery?.resolved;
 if(driveAccess?.owner===session.user.id)try{resolved=await resolveDriveFolderDeletion({parentUrl:request.destination.url,folderId:resolved?.id||request.folderId,expectedName:request.driveName,token:driveAccess.token});currentDeletion(request);assertDeleteTarget(request,resolved);if(!resolved.missing&&!resolved.trashed&&!resolved.canTrash)throw Error('当前 Google 账号无权将此文件夹移入回收站，请先在 Drive 中核对权限')}catch(error){
  if(error.code==='AUTH_REQUIRED'||error.code==='AUTH_EXPIRED'){clearDriveAccess();showFolderDeleteDialog(request,resolved,{auth:'file',message:error.message});return}
  if(error.code==='TARGET_ACCESS_REQUIRED'){showFolderDeleteDialog(request,resolved,{auth:'full',message:error.message});return}throw error;
 }
 if(driveAccess?.owner!==session.user.id){showFolderDeleteDialog(request,resolved,{auth:'file'});return}
 await performFolderDeletion(request,resolved);
}
function showFolderDeleteDialog(request,resolved,{auth='file',message=''}={}){
 $('#folderDeleteDialog')?.remove();const modal=document.createElement('div');modal.id='folderDeleteDialog';modal.className='modal open';
 const targetId=resolved?.id||request.folderId,url=/^[A-Za-z0-9_-]+$/.test(targetId||'')?'https://drive.google.com/drive/folders/'+targetId:'';
 modal.innerHTML='<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="folderDeleteTitle"><h2 id="folderDeleteTitle">授权 Google Drive</h2><p>文件夹：<strong>'+esc(request.name)+'</strong></p>'+(request.driveName!==request.name?'<p>Drive 名称：<strong>'+esc(request.driveName)+'</strong></p>':'')+(url?'<p><a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">打开 Drive 文件夹 ↗</a></p>':'')+(auth==='full'?'<p class="notice">当前权限无法处理此目录。继续时 Google 会请求访问和管理全部 Drive 文件；工作台仅将上述文件夹及内容移入回收站。</p>':'<p>需要 Google Drive 文件操作权限。</p>')+'<p>授权返回后会继续删除，并移除工作台中对应的原图和图片需求。</p><p class="muted" id="folderDeleteMessage" role="status">'+esc(message||'')+'</p><div class="dialog-foot"><button class="btn" id="cancelFolderDelete">取消</button><button class="btn danger" id="confirmFolderDelete">'+(auth==='full'?'授权完整 Drive 访问':'授权 Google Drive')+'</button></div></div>';
 document.body.append(modal);$('#cancelFolderDelete').onclick=()=>{if(folderDeleting)return;sessionStorage.removeItem(FOLDER_DELETE_DRAFT);modal.remove()};$('#confirmFolderDelete').onclick=()=>run(()=>authorizeFolderDeletion(request,auth));
}
async function authorizeFolderDeletion(request,scope){
 currentDeletion(request);const attempt=crypto.randomUUID(),redirect=new URL(siteUrl);redirect.searchParams.set('folder_delete',attempt);
 sessionStorage.setItem(FOLDER_DELETE_DRAFT,JSON.stringify({...request,scope,attempt,oauthAt:Date.now()}));
 try{const {error}=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:redirect.href,scopes:'openid email profile '+driveMetadataScope+' '+(scope==='full'?'https://www.googleapis.com/auth/drive':driveCreateScope),queryParams:{include_granted_scopes:'true',login_hint:session.user.email,prompt:'consent'}}});if(error)throw error}catch(error){sessionStorage.removeItem(FOLDER_DELETE_DRAFT);throw error}
}
function resumeFolderDeletion(){
 if(folderDeleteResumeStarted||mode!=='cloud'||!session||cloudError||reading)return;
 let pending;try{pending=JSON.parse(sessionStorage.getItem(FOLDER_DELETE_DRAFT)||'null')}catch{}
 const state=driveOAuthResumeState({pending,owner:session.user.id,callback:folderDeleteOAuthReturn,access:refreshDriveAccess(),kind:'delete'});
 if(state==='waiting'){waitForDriveCredential('delete',resumeFolderDeletion,()=>{try{currentDeletion(pending);showFolderDeleteDialog(pending,deletionRecovery(pending)?.resolved,{auth:pending.scope,message:'Google 登录已返回，但 Drive 凭证尚未就绪。请重新授权，返回后会继续删除。'})}catch(error){msg(error.message)}});return}
 if(busy){setTimeout(resumeFolderDeletion,200);return}
 clearDriveResumeWait('delete');folderDeleteResumeStarted=true;if(!pending||pending.attempt===folderDeleteOAuthReturn)sessionStorage.removeItem(FOLDER_DELETE_DRAFT);clearOAuthQuery('folder_delete',folderDeleteOAuthReturn);
 if(state==='invalid'){if(pending?.attempt===folderDeleteOAuthReturn)msg('删除授权请求已失效，请重新确认');return}
 $('#folderDeleteDialog')?.remove();
 run(()=>prepareFolderDeletion(pending.batchId,pending.key,{request:pending}));
}
async function performFolderDeletion(request,resolved){
 if(folderDeleting)throw Error('正在同步删除，请稍候');
 if(folderCreating||syncingAnalysis||Object.values(completionStates).some(state=>state.running)||Object.values(originalGenerationStates).some(state=>state.running)||hasPlanEdits()||hasFolderNameEdit(request.batchId))throw Error('请先等待同步、统计和编辑完成，再删除');
 if(!resolved||refreshDriveAccess()?.owner!==session?.user.id){showFolderDeleteDialog(request,resolved,{auth:'file'});return}
 $('#folderDeleteDialog')?.remove();
 currentDeletion(request);assertDeleteTarget(request,resolved);folderDeleting=true;const state=folderDeletionStates[request.batchId]={running:true,key:request.key,message:'正在核对并同步删除文件夹…'};draw();
 for(const node of document.querySelectorAll('#folderDeleteDialog button'))node.disabled=true;
 try{
  await loadCloud();const batch=currentDeletion(request);assertDeleteTarget(request,resolved);assertNoPendingDeletionGeneration(batch,request);
  if(resolved.missing){const actual=await resolveDriveFolderDeletion({parentUrl:request.destination.url,expectedName:request.driveName,token:driveAccess?.token});currentDeletion(request);assertDeleteTarget(request,actual);if(!actual.missing)throw Error('保存地址中出现了新的同名文件夹，删除已停止，请重新点击删除以核对目录');resolved=actual;}
  const recovery={request,resolved,preparedAt:new Date().toISOString()};deletionRecovery(request,recovery);
  await apply([{table:'batches',action:'update',row:{id:batch.id,source_summary:{...batch.sourceSummary,folderDeletionPending:{...batch.sourceSummary?.folderDeletionPending,[request.key]:recovery}},updated_at:new Date().toISOString()}}]);
  assertNoPendingDeletionGeneration(currentDeletion(request),request);
  const result=resolved.missing?resolved:await trashDriveFolder({parentUrl:request.destination.url,folderId:resolved.id,expectedName:request.driveName,token:driveAccess?.token});
  assertDeleteTarget(request,result);deletionRecovery(request,{...recovery,resolved:result});
  await loadCloud();const current=currentDeletion(request),summary=finishFolderDeletion(current.sourceSummary,request,result);
  await apply([{table:'batches',action:'update',row:{id:current.id,source_summary:summary,updated_at:new Date().toISOString()}}]);
  deletionRecovery(request,null);sessionStorage.removeItem(FOLDER_DELETE_DRAFT);$('#folderDeleteDialog')?.remove();delete analysisSyncStates[request.batchId];state.message=result.missing?'已移除工作台中的对应文件夹需求':'已同步删除：Drive 文件夹及内容已移入回收站';msg(state.message);
 }catch(error){
  state.message=error.message||'删除未完成，请重试核对原目录';
  // These explicit permission rejections cannot follow a successful PATCH:
  // the Drive wrapper reports a lost post-write readback as UNCERTAIN instead.
  if(!resolved.trashed&&['AUTH_REQUIRED','AUTH_EXPIRED','TARGET_ACCESS_REQUIRED','FORBIDDEN'].includes(error.code))try{
   await loadCloud();const current=currentDeletion(request),pending=current.sourceSummary?.folderDeletionPending?.[request.key];
   if(pending?.request?.signature===request.signature){const entries={...current.sourceSummary.folderDeletionPending};delete entries[request.key];await apply([{table:'batches',action:'update',row:{id:current.id,source_summary:{...current.sourceSummary,folderDeletionPending:entries},updated_at:new Date().toISOString()}}]);}deletionRecovery(request,null);
  }catch{state.message+='；工作台删除状态仍待核对，请重试'}
  if(error.code==='AUTH_REQUIRED'||error.code==='AUTH_EXPIRED'){clearDriveAccess();showFolderDeleteDialog(request,resolved,{auth:'file',message:state.message});return}
  if(error.code==='TARGET_ACCESS_REQUIRED'){showFolderDeleteDialog(request,resolved,{auth:'full',message:state.message});return}
  const message=$('#folderDeleteMessage');if(message)message.textContent=state.message+'。重试会核对同一个目录编号，不会删除新的同名目录。';throw error;
 }finally{folderDeleting=false;state.running=false;for(const node of document.querySelectorAll('#folderDeleteDialog button'))node.disabled=false;if(request.owner===session?.user.id&&!edit&&!hasPlanEdits())draw()}
}

async function authorizeCompletionScan(request){
 if(mode!=='cloud'||!session)throw Error('请先登录正式工作台，再读取保存地址中的图片');
 assertCompletionRequest(request,db.batches.find(b=>b.id===request.batchId));
 const owner=session.user.id,state=completionStates[request.batchId]||(completionStates[request.batchId]={});
 clearDriveResumeWait('completion');completionResumeStarted=true;sessionStorage.removeItem(COMPLETION_DRAFT);clearOAuthQuery('completion_scan',completionOAuthReturn);
 state.message='请在 Google 弹窗中选择能访问图片的账号，授权后自动统计';draw();msg(state.message);
 try{
  await driveReadAuth.authorize();
  if(mode!=='cloud'||owner!==session?.user.id||switchingAccount||passwordRecovery.hasIntent())throw Error('工作台账号已变化，请重新点击“刷新完成进度”');
  assertCompletionRequest(request,db.batches.find(b=>b.id===request.batchId));
  return await refreshCompletion(request.batchId);
 }catch(error){if(owner===session?.user.id){state.message='完成进度未更新：'+error.message;draw()}throw error}
}
function resumeCompletionScan(){
 if(completionResumeStarted||mode!=='cloud'||!session||cloudError||reading)return;
 const consume=(pending)=>{clearDriveResumeWait('completion');completionResumeStarted=true;if(!pending||pending.attempt===completionOAuthReturn)sessionStorage.removeItem(COMPLETION_DRAFT);clearOAuthQuery('completion_scan',completionOAuthReturn)};
 let pending;try{pending=JSON.parse(sessionStorage.getItem(COMPLETION_DRAFT)||'null')}catch{consume();return}
 const state=driveOAuthResumeState({pending,owner:session.user.id,callback:completionOAuthReturn,access:refreshDriveAccess(),kind:'completion'});
 if(state==='invalid'){consume(pending);return}
 if(state==='waiting'){waitForDriveCredential('completion',resumeCompletionScan,()=>msg('Google 登录已返回，但 Drive 凭证尚未就绪。请点击“刷新完成进度”重新授权；原数据已保留'));return}
 let request;try{request=completionRequest(db.batches.find(b=>b.id===pending.batchId));if(request.signature!==pending.signature)throw Error('文件夹名单或保存地址已变化，请重新点击“刷新完成进度”')}catch(error){consume();msg(error.message);return}
 if(busy){setTimeout(resumeCompletionScan,200);return}
 const legacyAccess=refreshDriveAccess();consume(pending);run(()=>refreshCompletion(pending.batchId,{legacyAccess}));
}
async function refreshCompletion(batchId,{quiet=false,legacyAccess=null}={}){
 if(folderDeleting){if(quiet)return;throw Error('正在同步删除文件夹，请稍后统计')}
 const batch=db.batches.find(b=>b.id===batchId),owner=session?.user.id,request=completionRequest(batch);
 if(edit||hasPlanEdits()||hasFolderNameEdit(batchId)||syncingAnalysis){if(quiet)return;throw Error('请先完成当前编辑或需求同步')}
 if(request.destination.provider==='drive'&&mode!=='cloud')throw Error('请登录正式工作台后读取 Google Drive 图片');
 const access=request.destination.provider==='drive'?(legacyAccess?.owner===owner?{...legacyAccess,source:'legacy'}:completionReadAccess(owner)):null;
 if(request.destination.provider==='drive'&&!access){if(quiet)return;return authorizeCompletionScan(request)}
 const state=completionStates[batchId]||(completionStates[batchId]={});state.running=true;state.message='正在读取文件保存地址中的图片…';completionAttempts.set(batchId,Date.now());draw();
 const stillCurrent=()=>{if(owner!==session?.user.id||!['cloud','demo'].includes(mode))throw Error('账号已变化，本次统计未保存');const current=db.batches.find(b=>b.id===batchId);assertCompletionRequest(request,current);return current};
 try{
  const onProgress=p=>{stillCurrent();state.message='正在统计完成进度：'+Number(p.files||0)+' 张图片，'+Number(p.folders||0)+' 个目录…';for(const node of document.querySelectorAll('[data-completion-status]'))if(node.dataset.completionStatus===batchId)node.textContent=state.message};
  let result;
  if(request.destination.provider==='drive')result=await scanDriveCompletion(request,access.token,{onProgress});
  else{
   if(quiet)return;
   if(typeof window.showDirectoryPicker!=='function')throw Error('当前浏览器不支持读取本地文件夹，请在 Chrome 中使用，或改填 Google Drive 保存地址');
   const key=JSON.stringify([owner||'demo',request.destination.key]);let parent=localFolderParents.get(key);
   if(!parent){parent=await window.showDirectoryPicker({id:'etsy-completion',mode:'read'});if(parent.name!==request.destination.parentName)throw Error('所选目录名称与文件保存地址不一致，请选择“'+request.destination.parentName+'”');localFolderParents.set(key,parent)}
   result=await scanLocalCompletion(request,parent,{onProgress});
  }
  stillCurrent();if(!result?.complete||result.signature!==request.signature)throw Error('完成进度统计不完整，本次未保存');
  if(mode==='cloud')await loadCloud();const current=stillCurrent();
  const summary={...current.sourceSummary,completionScan:result};
  if(mode==='cloud')await apply([{table:'batches',action:'update',row:{id:batchId,source_summary:summary,updated_at:new Date().toISOString()}}]);
  else{current.sourceSummary=summary;saveDemo()}
  stillCurrent();state.message='已按文件保存地址更新完成进度';if(!quiet)msg(state.message);
 }catch(error){
  if(request.destination.provider==='local'&&error.name==='NotAllowedError')localFolderParents.delete(JSON.stringify([owner||'demo',request.destination.key]));
  if(error.code==='AUTH_REQUIRED'||error.code==='AUTH_EXPIRED'){if(access?.source==='popup')driveReadAuth.clear();else clearDriveAccess();state.message='Drive 读取授权已过期，请点击“刷新完成进度”重新授权；保留上次统计'}
  else if(error.code==='TARGET_ACCESS_REQUIRED'){if(access?.source==='popup')driveReadAuth.clear();state.message='所选 Google 账号无法读取保存目录，请再次点击“刷新完成进度”选择有权限的账号；保留上次统计'}
  else state.message=error.name==='AbortError'?'已取消读取，保留上次完成进度':'完成进度未更新：'+(error.message||'请稍后重试')+'；保留上次统计';
  if(!quiet&&error.name!=='AbortError')throw error;
 }finally{state.running=false;if(owner===session?.user.id&&mode!=='signedout'){if(!hasPlanEdits()&&!edit)draw();else redrawPlansWhenIdle()}}
}
function scheduleCompletionRefresh(){
 if(passwordRecovery.hasIntent()||completionScheduled||completionOAuthReturn&&!completionResumeStarted||folderDeleteOAuthReturn&&!folderDeleteResumeStarted||folderOAuthReturn&&!folderResumeStarted&&sessionStorage.getItem(FOLDER_CREATE_DRAFT)||mode!=='cloud'||cloudError||!completionReadAccess())return;
 completionScheduled=true;setTimeout(()=>{
  completionScheduled=false;if(mode!=='cloud'||cloudError||busy||reading||edit||hasPlanEdits()||syncingAnalysis||view!=='dashboard'||document.visibilityState!=='visible')return;
  const batch=db.batches.find(b=>{if(hasFolderNameEdit(b.id)||completionStates[b.id]?.running||Date.now()-(completionAttempts.get(b.id)||0)<60000)return false;try{return completionRequest(b).destination.provider==='drive'}catch{return false}});
  if(batch)run(()=>refreshCompletion(batch.id,{quiet:true}));
 },0);
}

async function saveOriginalGenerationJob(batchId,owner,entry){
 if(mode!=='cloud'||session?.user.id!==owner||cloudError)throw Error('账号或云端数据已变化，制作指令未确认');
 await loadCloud();if(session?.user.id!==owner)throw Error('账号已变化，制作状态未保存');
 const batch=db.batches.find(b=>b.id===batchId);if(!batch)throw Error('批次不存在，请刷新后重试');
 const jobs=Array.isArray(batch.sourceSummary.originalGenerationJobs)?batch.sourceSummary.originalGenerationJobs:[],previous=jobs.find(item=>item.id===entry.id);
 const summary={...batch.sourceSummary,originalGenerationJobs:[...jobs.filter(item=>item.id!==entry.id),{...previous,...entry}].slice(-30)};
 await apply([{table:'batches',action:'update',row:{id:batchId,source_summary:summary,updated_at:new Date().toISOString()}}]);
}
async function handoffOriginalGeneration(batchId,scope,{resume=false,folderKey}={}){
 if(mode!=='cloud'||!session)throw Error('请在正式工作台登录后制作并上传原图');
 const owner=session.user.id,selection={...activeOriginalPanel};assertOriginalPanelSelection(selection);if(selection.batchId!==batchId||scope==='pilot'&&folderKey!==selection.folderKey)throw Error('请选择对应文件夹的原图操作');
 if(syncingAnalysis||folderCreating||folderDeleting||Object.values(completionStates).some(state=>state.running))throw Error('请先等待当前同步或统计完成');
 await saveOriginalStage(batchId,{quiet:true});assertOriginalPanelSelection(selection);if(hasOriginalEdits())throw Error('请先保存其他批次的原图需求');
 await loadCloud();assertOriginalPanelSelection(selection);
 const batch=db.batches.find(b=>b.id===batchId),request=originalGenerationRequest(batch,{scope,...(scope==='pilot'?{folderKey}:{})});
 if(request.items.some(item=>batch.sourceSummary?.folderDeletionPending?.[item.key]))throw Error('有文件夹删除尚未同步完成，请先核对后再制作');
 const matching=(batch.sourceSummary.originalGenerationJobs||[]).filter(job=>job.signature===request.signature),pending=matching.find(job=>['preparing','queued','clicked','uncertain'].includes(job.state)||job.state==='sent'&&!resume);
 if(pending)throw Error('这项制作指令已发起但状态待核对，请先打开原图制作对话检查，避免重复发送');
 if(resume&&!matching.some(job=>job.state==='sent'))throw Error('尚无已发送的同一制作任务，请先发起制作');
 const state=originalGenerationStates[batchId]={running:true,scope,target:request.target,message:'正在准备原图制作指令…'};draw();
 let jobId,queued=false;
 try{
  assertOriginalPanelSelection(selection);
  assertOriginalGenerationRequest(request,db.batches.find(b=>b.id===batchId));
  const result=await queueOriginalGeneration({request,onJob:async job=>{
   assertOriginalPanelSelection(selection);
   assertOriginalGenerationRequest(request,db.batches.find(b=>b.id===batchId));originalJobs.set(job.id,{...job,batchId,owner});jobId=job.id;state.jobId=job.id;
   await saveOriginalGenerationJob(batchId,owner,{id:jobId,signature:request.signature,scope,target:request.target,names:request.items.map(item=>item.name),state:'preparing',createdAt:new Date().toISOString()});
   if(session?.user.id!==owner)throw Error('账号已变化，未发送制作指令');assertOriginalPanelSelection(selection);const current=db.batches.find(b=>b.id===batchId);assertOriginalGenerationRequest(request,current);if(request.items.some(item=>current.sourceSummary?.folderDeletionPending?.[item.key]))throw Error('文件夹正在删除，未发送制作指令');
  }});
  // The handoff helper reports queue receipt separately from actual generation.
  queued=!!result.accepted||state.state==='sent';
  if(result.job){originalJobs.set(result.job.id,{...result.job,batchId,owner});jobId=result.job.id;state.jobId=jobId;}
  const observed=state.state,jobState=queued&&['sent','clicked','preparing','error','uncertain'].includes(observed)?observed:queued?'queued':result.uncertain?'uncertain':'error';state.state=jobState;
  if(!observed||!queued)state.message=queued?'制作指令已交给扩展，正在打开原图制作对话；成品数量以保存目录为准':result.error||'请在已安装交接扩展的 Chrome 中打开工作台';
  if(jobId)await saveOriginalGenerationJob(batchId,owner,{id:jobId,signature:request.signature,scope,target:request.target,names:request.items.map(item=>item.name),state:jobState,createdAt:new Date().toISOString(),error:queued?'':state.message});
  if(!queued||jobState==='error'||jobState==='uncertain')throw Error(state.message);msg(state.message);
 }catch(error){state.message=error.message||'制作指令未确认';if(!queued){state.state=state.state||'error';if(jobId&&state.state==='error'&&mode==='cloud'&&session?.user.id===owner&&!cloudError)try{await saveOriginalGenerationJob(batchId,owner,{id:jobId,state:'error',error:state.message})}catch{}}throw error}
 finally{state.running=false;if(owner===session?.user.id){if(!hasPlanEdits()&&!edit)draw();else redrawPlansWhenIdle()}}
}
const originalJobUpdates=new Map();let originalJobUpdateTimer;
function scheduleOriginalJobUpdate(job,state,error=''){
 originalJobUpdates.set(job.id,{job,state,error});
 if(originalJobUpdateTimer)return;
 const flush=async()=>{
  originalJobUpdateTimer=null;
  if(!originalJobUpdates.size)return;
  if(busy||reading||hasPlanEdits(true)||edit||syncingAnalysis){originalJobUpdateTimer=setTimeout(flush,250);return}
  const [id,item]=originalJobUpdates.entries().next().value;originalJobUpdates.delete(id);
  if(session?.user.id===item.job.owner&&mode==='cloud')await run(async()=>{await saveOriginalGenerationJob(item.job.batchId,item.job.owner,{id,state:item.state,error:item.error});if(!edit&&!hasPlanEdits())draw()});
  if(originalJobUpdates.size)originalJobUpdateTimer=setTimeout(flush,0);
 };
 originalJobUpdateTimer=setTimeout(flush,0);
}
window.addEventListener('message',event=>{
 if(event.source!==window||event.origin!==location.origin||event.data?.channel!==BRIDGE_CHANNEL||event.data.type!=='STATUS')return;
 const job=originalJobs.get(event.data.id);if(!job||job.owner!==session?.user.id)return;
 const {state,error}=event.data,labels={queued:'制作指令已排队',preparing:'正在向原图制作对话输入指令',clicked:'已尝试发送，正在核对',sent:'制作指令已发送；生成和上传完成后，点击“刷新完成进度”核对成品',waiting_login:'请在同一 Chrome 配置登录能够打开原图制作对话的账号',error:error||'制作指令发送失败',uncertain:error||'发送状态待核对，请先到原图制作对话检查，避免重复发送'};
 const ui=originalGenerationStates[job.batchId]||(originalGenerationStates[job.batchId]={});
 if(!ui.jobId||ui.jobId===job.id){ui.message=labels[state]||'正在交接制作指令';ui.state=state;ui.target=job.target;ui.jobId=job.id;for(const node of document.querySelectorAll('[data-original-generation-status]'))if(node.dataset.originalGenerationStatus===job.batchId)node.textContent=ui.message;}
 if(['sent','error','uncertain','clicked','preparing'].includes(state))scheduleOriginalJobUpdate(job,state,error||'');
});

async function saveImageGenerationJob(batchId,owner,entry){
 if(mode!=='cloud'||session?.user.id!==owner||cloudError)throw Error('账号或云端数据已变化，制作指令未确认');
 await loadCloud();if(session?.user.id!==owner)throw Error('账号已变化，制作状态未保存');
 const batch=db.batches.find(record=>record.id===batchId);if(!batch)throw Error('批次不存在，请刷新后重试');
 const jobs=Array.isArray(batch.sourceSummary.imageGenerationJobs)?batch.sourceSummary.imageGenerationJobs:[],previous=jobs.find(job=>job.id===entry.id),imageType=entry.imageType||previous?.imageType;
 if(!IMAGE_PRODUCTION_TYPES.includes(imageType)||previous&&previous.imageType!==imageType)throw Error('图片任务类型已变化');
 const summary={...batch.sourceSummary,imageGenerationJobs:[...jobs.filter(job=>job.id!==entry.id),{...previous,...entry,imageType}].slice(-80)};
 await apply([{table:'batches',action:'update',row:{id:batchId,source_summary:summary,updated_at:new Date().toISOString()}}]);
}
async function handoffImageGeneration(batchId,imageType,scope,{resume=false,folderKey}={}){
 if(mode!=='cloud'||!session)throw Error('请在正式工作台登录后制作并上传图片');
 const owner=session.user.id,selection={...activeImagePanel};assertImagePanelSelection(selection);
 if(selection.batchId!==batchId||selection.imageType!==imageType||scope==='pilot'&&folderKey!==selection.folderKey)throw Error('请选择对应类型的制作窗口');
 if(syncingAnalysis||folderCreating||folderDeleting||Object.values(completionStates).some(state=>state.running))throw Error('请先等待当前同步或统计完成');
 await saveImageStage(batchId,imageType,{quiet:true});assertImagePanelSelection(selection);if(hasImageEdits())throw Error('请先保存制作需求');
 await loadCloud();assertImagePanelSelection(selection);
 const batch=db.batches.find(record=>record.id===batchId),request=imageGenerationRequest(batch,{imageType,scope,...(scope==='pilot'?{folderKey}:{})});
 if(request.items.some(item=>batch.sourceSummary?.folderDeletionPending?.[item.key]))throw Error('有文件夹删除尚未同步完成，请先核对后再制作');
 const matching=(batch.sourceSummary.imageGenerationJobs||[]).filter(job=>job.imageType===imageType&&job.signature===request.signature);
 if(matching.some(job=>['preparing','queued','clicked','uncertain'].includes(job.state)||job.state==='sent'&&!resume))throw Error('这项制作指令已发起，请先打开对应制作对话核对，避免重复发送');
 if(resume&&!matching.some(job=>job.state==='sent'))throw Error('尚无已发送的同一制作任务，请先发起制作');
 const state=imageGenerationStates[imageStateKey(batchId,imageType)]={running:true,scope,target:request.target,message:'正在准备'+imageType+'制作指令…'};draw();
 let jobId,queued=false;
 try{
  assertImagePanelSelection(selection);assertImageGenerationRequest(request,db.batches.find(record=>record.id===batchId));
  const result=await queueImageGeneration({request,onJob:async job=>{
   assertImagePanelSelection(selection);assertImageGenerationRequest(request,db.batches.find(record=>record.id===batchId));
   imageJobs.set(job.id,{...job,batchId,owner,imageType});jobId=job.id;state.jobId=job.id;
   await saveImageGenerationJob(batchId,owner,{id:jobId,imageType,signature:request.signature,scope,target:request.target,names:request.items.map(item=>item.name),state:'preparing',createdAt:new Date().toISOString()});
   if(session?.user.id!==owner)throw Error('账号已变化，未发送制作指令');assertImagePanelSelection(selection);
   const current=db.batches.find(record=>record.id===batchId);assertImageGenerationRequest(request,current);
   if(request.items.some(item=>current.sourceSummary?.folderDeletionPending?.[item.key]))throw Error('文件夹正在删除，未发送制作指令');
  }});
  queued=!!result.accepted||state.state==='sent';
  if(result.job){imageJobs.set(result.job.id,{...result.job,batchId,owner,imageType});jobId=result.job.id;state.jobId=jobId}
  const observed=state.state,jobState=queued&&['sent','clicked','preparing','error','uncertain'].includes(observed)?observed:queued?'queued':result.uncertain?'uncertain':'error';state.state=jobState;
  if(!observed||!queued)state.message=queued?'制作指令已交给扩展，正在打开'+imageType+'制作对话；成品数量以保存目录为准':result.error||'请在已安装交接扩展的 Chrome 中打开工作台';
  if(jobId)await saveImageGenerationJob(batchId,owner,{id:jobId,imageType,signature:request.signature,scope,target:request.target,names:request.items.map(item=>item.name),state:jobState,createdAt:new Date().toISOString(),error:queued?'':state.message});
  if(!queued||jobState==='error'||jobState==='uncertain')throw Error(state.message);msg(state.message);
 }catch(error){state.message=error.message||'制作指令未确认';if(!queued){state.state=state.state||'error';if(jobId&&state.state==='error'&&mode==='cloud'&&session?.user.id===owner&&!cloudError)try{await saveImageGenerationJob(batchId,owner,{id:jobId,imageType,state:'error',error:state.message})}catch{}}throw error}
 finally{state.running=false;if(owner===session?.user.id){if(!hasPlanEdits()&&!edit)draw();else redrawPlansWhenIdle()}}
}
const imageJobUpdates=new Map();let imageJobUpdateTimer;
function scheduleImageJobUpdate(job,state,error=''){
 imageJobUpdates.set(job.id,{job,state,error});if(imageJobUpdateTimer)return;
 const flush=async()=>{
  imageJobUpdateTimer=null;if(!imageJobUpdates.size)return;
  if(busy||reading||hasPlanEdits(true)||edit||syncingAnalysis){imageJobUpdateTimer=setTimeout(flush,250);return}
  const [id,item]=imageJobUpdates.entries().next().value;imageJobUpdates.delete(id);
  if(session?.user.id===item.job.owner&&mode==='cloud')await run(()=>saveImageGenerationJob(item.job.batchId,item.job.owner,{id,imageType:item.job.imageType,state:item.state,error:item.error}));
  if(imageJobUpdates.size)imageJobUpdateTimer=setTimeout(flush,0);
 };imageJobUpdateTimer=setTimeout(flush,0);
}
window.addEventListener('message',event=>{
 if(event.source!==window||event.origin!==location.origin||event.data?.channel!==BRIDGE_CHANNEL||event.data.type!=='STATUS')return;
 const job=imageJobs.get(event.data.id);if(!job||job.owner!==session?.user.id)return;
 const {state,error}=event.data,type=job.imageType,labels={queued:'制作指令已排队',preparing:'正在向'+type+'制作对话输入指令',clicked:'已尝试发送，正在核对',sent:'制作指令已发送；生成上传后点击“刷新完成进度”核对成品',waiting_login:'请在同一 Chrome 配置登录能打开'+type+'制作对话的账号',error:error||'制作指令发送失败',uncertain:error||'发送状态待核对，请先到对应对话检查，避免重复发送'};
 const key=imageStateKey(job.batchId,type),ui=imageGenerationStates[key]||(imageGenerationStates[key]={});
 if(!ui.jobId||ui.jobId===job.id){ui.message=labels[state]||'正在交接制作指令';ui.state=state;ui.target=job.target;ui.jobId=job.id;for(const node of document.querySelectorAll('[data-image-generation-status]'))if(node.dataset.imageGenerationStatus===job.batchId&&node.dataset.imageType===type)node.textContent=ui.message}
 if(['sent','error','uncertain','clicked','preparing'].includes(state))scheduleImageJobUpdate(job,state,error||'');
});

function batchFields(rec,defaults={}){
 if(rec?.sourceType==='folder')return legacyBatchFields(rec,defaults);
 const values=rec||defaults,date=rec?.date||defaults.date||today(),image=getImageRequirement(values),kind=image.url?(image.usage==='shared-template'?'folder-template':image.kind):'none',doc=values.doc||'',address=batchAddressState(values,rec);
 const linkedField=(name,label,value,hidden)=>field(name,label,'text',value,true).replace('<div class="field full">','<div class="field full" id="linked-'+name+'"'+(hidden?' hidden':'' )+'>');
 return field('name','批次名称（自动生成）','text',rec?.name||batchDateName(date),true)+field('date','日期','date',date,true)+'<input type="hidden" id="field-sourceType" name="sourceType" value="document">'+
 '<div class="field full"><h3>1. 文件夹需求</h3><p class="muted">填写一个文件夹链接，自动用于需求读取、固定原图模板和文件保存。</p></div>'+field('doc','文件夹链接（需求、模板和保存位置）','url',doc,true)+'<p class="field full muted" id="sharedAddressHint"'+(address.shared&&address.sharedTemplate?'':' hidden')+'>原图模板和文件保存地址已使用上方同一个文件夹，无需重复填写。</p>'+
 '<p class="field full muted">提示词、模板和制作操作请点击首个文件夹统计表中对应图片类型的“制作”。</p>'+
 '<div class="field full"><h3>2. 图片需求</h3><p class="muted">用于分析场景图、尺寸图等其他图片；原图制作要求在生产总览设置，原图数量与其他图片在同一张表统计。</p></div>'+field('imageKind','图片需求来源','select',kind,true,[{value:'none',label:'暂不填写'},{value:'document',label:'图片需求文档'},{value:'folder-template',label:'图片模板文件夹（全部共用）'},{value:'folder',label:'图片文件夹（仅盘点已有图片）'}])+field('imageUrl',kind==='folder-template'?'共用图片模板链接':kind==='folder'?'图片文件夹链接':'图片需求文档链接','url',image.url||'',true)+
 linkedField('saveAddress','文件保存地址（独立地址）',address.saveAddress,address.shared||!doc&&!address.saveAddress)+field('notes','备注','textarea',rec?.notes||defaults.notes||'',true)+
 '<div class="field full"><span id="docBridgeInfo" class="notice"></span><p class="muted">保存仅保存资料；点击生产总览的“分析需求”后，将文件夹需求、原图制作需求和图片需求一起发送到指定 GPT 对话。</p></div>';
}
function legacyBatchFields(rec,defaults={}){
 const date=rec?.date||defaults.date||today(),sourceType=rec?.sourceType||defaults.sourceType||'document';
 return field('name','批次名称（自动生成）','text',rec?.name||batchDateName(date),true)+field('date','日期','date',date,true)+'<input type="hidden" id="field-sourceType" name="sourceType" value="'+esc(sourceType)+'">'+
 '<div class="field full" data-source="document">'+field('doc','需求文档链接','url',rec?.doc||defaults.doc||'',true)+'<span id="docBridgeInfo" class="notice"></span><span class="muted">保存只保存批次资料。需要开始分析时，点击生产总览中该批次的“分析需求”，再由扩展发送到指定 ChatGPT 对话。</span></div>'+
 '<div class="field full" data-source="folder">'+field('folder','Google Drive 图片文件夹链接','url',rec?.folder||defaults.folder||'',true)+(rec?'<p class="muted">已保存的文件夹来源；如需建立新的图片任务，请新增批次后重新统计。</p>':field('productName','产品名称','text',defaults.productName||'',true)+'<p class="muted">按图片文件名识别类型，包含子文件夹；只统计图片。统计结果核对后，会同时建立产品、分类任务和单张图片记录。</p><div class="actions"><button type="button" class="btn" id="readFolder">读取并统计图片</button><button type="button" class="btn" id="authorizeDrive" hidden>重新授权 Drive 只读信息</button></div><p id="scanState" role="status" aria-live="polite"></p><div id="scanPreview"></div>')+'</div>'+field('saveAddress','文件保存地址','text',rec?.saveAddress||defaults.saveAddress||'',true)+'<p class="field full muted">填写用于保存本批次文件的文件夹链接或本地路径。</p>'+field('notes','备注','textarea',rec?.notes||defaults.notes||'',true);
}
function setupBatchForm(rec){
 sourceScan=null;renderBridgeState();$('#field-name').readOnly=true;
 if($('#linked-saveAddress')){
  const source=$('#field-doc');
  const sync=()=>{
   const state=batchAddressState({doc:source.value,sourceType:'document',saveAddress:$('#field-saveAddress').value,originalTemplateUrl:rec?.originalTemplateUrl||rec?.sourceSummary?.originalTemplateUrl||''},rec);
   const input=$('#field-saveAddress');if(state.shared)input.value=state.saveAddress;$('#linked-saveAddress').hidden=state.shared||!source.value.trim()&&!input.value.trim();
   $('#sharedAddressHint').hidden=!(state.shared&&state.sharedTemplate);
  };
  source.addEventListener('input',sync);sync();
 }
 if($('#field-imageKind')){
  const showImage=()=>{const kind=$('#field-imageKind').value,input=$('#field-imageUrl');input.closest('.field').hidden=kind==='none';input.disabled=kind==='none';input.required=kind!=='none';input.previousElementSibling.textContent=kind==='folder-template'?'共用图片模板链接':kind==='folder'?'图片文件夹链接':'图片需求文档链接';};
  $('#field-imageKind').onchange=showImage;showImage();
  $('#field-date').onchange=()=>{try{$('#field-name').value=batchDateName($('#field-date').value)}catch(e){msg(e.message)}};return;
 }
 if(rec?.sourceType==='folder')$('#field-folder').readOnly=true;
 $('#field-date').onchange=()=>{try{$('#field-name').value=batchDateName($('#field-date').value)}catch(e){msg(e.message)}};
 function show(){const type=$('#field-sourceType').value;document.querySelectorAll('[data-source]').forEach(el=>{el.hidden=el.dataset.source!==type;el.querySelectorAll('input').forEach(input=>input.disabled=el.hidden)});if(type!=='folder')sourceScan=null;}
 $('#field-sourceType').onchange=()=>{sourceScan=null;$('#scanPreview')?.replaceChildren();show()};show();
 if(!rec){$('#readFolder').onclick=()=>run(readBatchFolder);$('#authorizeDrive').onclick=()=>run(authorizeDrive);$('#field-folder').oninput=()=>{sourceScan=null;$('#scanPreview').replaceChildren();$('#scanState').textContent='链接已更改，请重新统计。'}};
}
function batchDraft(){const f=new FormData($('#form')),draft=Object.fromEntries(['name','date','sourceType','doc','folder','productName','saveAddress','imageKind','imageUrl','notes'].map(k=>[k,String(f.get(k)||'')]));return applyBatchAddress(draft,db.batches.find(batch=>batch.id===edit?.id))}
async function authorizeDrive(){
 const draft=batchDraft();driveFolder(draft.folder);if(!session)throw Error('请先登录 Google 账号再授权读取 Drive');
 sessionStorage.setItem(SOURCE_DRAFT,JSON.stringify({owner:session.user.id,draft,at:Date.now()}));
 const {error}=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:siteUrl,scopes:'openid email profile '+driveMetadataScope,queryParams:{include_granted_scopes:'true',login_hint:session.user.email,prompt:'consent'}}});if(error)throw error;
}
function resumeBatchDraft(){
 const saved=sessionStorage.getItem(SOURCE_DRAFT);if(!saved||!session)return;
 try{
  const pending=JSON.parse(saved);if(pending.owner!==session.user.id||Date.now()-pending.at>3600000){sessionStorage.removeItem(SOURCE_DRAFT);return}
  if(!sourceResumed){sourceResumed=true;openForm('batch',null,pending.draft)}
  if(driveAccess?.owner===session.user.id){sessionStorage.removeItem(SOURCE_DRAFT);setTimeout(()=>run(readBatchFolder),0)}
 }catch{sessionStorage.removeItem(SOURCE_DRAFT)}
}
async function readBatchFolder(){
 const draft=batchDraft();driveFolder(draft.folder);sourceScan=null;$('#scanPreview').replaceChildren();$('#authorizeDrive').hidden=true;
 if(mode!=='cloud')throw Error('请先在正式网站登录，再读取 Drive；本地演示不会冒充云端统计');
 if(!driveAccess||driveAccess.owner!==session?.user.id)return authorizeDrive();
 $('#scanState').textContent='正在读取文件名和图片类型…';
 try{
  const result=await scanFolder(draft.folder,driveAccess.token,{onProgress:p=>{$('#scanState').textContent=`已读取 ${p.files} 张图片，检查 ${p.folders} 个文件夹…`}});
  if(batchDraft().folder!==draft.folder)throw Error('链接已变化，请重新统计');sourceScan=result;
  if(!$('#field-productName').value.trim())$('#field-productName').value=result.folderName;
  $('#scanState').textContent=`完整读取 ${result.files.length} 张图片，忽略 ${result.ignored.length} 个非图片文件。`;
  renderFolderPreview();
 }catch(e){sourceScan=null;$('#scanState').textContent=e.message;if(e.code==='AUTH_REQUIRED'){$('#authorizeDrive').hidden=false;clearDriveAccess()}throw e}
}
function renderFolderPreview(page=0){
 if(!sourceScan)return;const files=sourceScan.files,pages=Math.max(1,Math.ceil(files.length/40));page=Math.max(0,Math.min(page,pages-1));
 const available=[...new Set([...imageTypes,...files.map(f=>f.type).filter(Boolean)])];
 $('#scanPreview').innerHTML='<div class="notice" id="sourceCounts"></div><div class="tablewrap"><table class="source-table"><thead><tr><th>图片文件名</th><th>图片类型</th></tr></thead><tbody>'+files.slice(page*40,page*40+40).map((f,n)=>'<tr><td>'+esc(f.name)+'<br><span class="muted">'+esc(f.path)+'</span></td><td><select aria-label="'+esc(f.name)+' 的类型" data-classify="'+(page*40+n)+'"><option value="">待确认</option>'+available.map(t=>'<option value="'+esc(t)+'" '+(t===f.type?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select></td></tr>').join('')+'</tbody></table></div><div class="toolbar"><button type="button" class="btn" id="previousFiles" '+(page===0?'disabled':'')+'>上一页</button><span>第 '+(page+1)+' / '+pages+' 页</span><button type="button" class="btn" id="nextFiles" '+(page===pages-1?'disabled':'')+'>下一页</button></div><label class="source-confirm"><input type="checkbox" id="folderConfirmed"> 我已核对图片类型和数量，确认建立任务；完成数量从 0 开始。</label>';
 const counts=()=>{$('#sourceCounts').textContent=Object.entries(summarize(files)).map(([t,n])=>t+' '+n+' 张').join(' · ');$('#folderConfirmed').checked=false};counts();
 $('#scanPreview').onchange=e=>{if(e.target.matches('[data-classify]')){files[Number(e.target.dataset.classify)].type=e.target.value;counts()}};
 $('#previousFiles').onclick=()=>renderFolderPreview(page-1);$('#nextFiles').onclick=()=>renderFolderPreview(page+1);
}

let lastAnalysisJob=null,lastAnalysisState='';
function analysisTarget(){return raw.profiles.find(p=>p.user_id===session?.user.id)?.analysis_chat_url||''}
function folderCreationTarget(){return session?.user.user_metadata?.[FOLDER_CHAT_METADATA_KEY]||analysisTarget()}
function analysisSettings(){return '<div class="panel"><h3>需求分析对话</h3><label for="analysisTarget">ChatGPT 已有对话链接</label><input type="url" id="analysisTarget" value="'+esc(analysisTarget())+'" placeholder="https://chatgpt.com/…/c/…" style="width:100%;margin:10px 0"><p class="muted">点击生产总览中的“分析需求”后，交接扩展会把文档链接和分析指令自动发送到此对话；新建或编辑批次时点“保存”不会发送。扩展需要在使用工作台的每台电脑上安装一次。分析完成后返回工作台，可自动同步最新需求统计；也可在生产总览点击“同步最新需求”。</p>'+btn('save-analysis-target','保存分析对话')+' <a class="btn" href="./etsy-chatgpt-bridge.zip" download>下载交接扩展</a>'+(folderCreationTarget()?'<p>文件夹创建对话：<a href="'+esc(chatTarget(folderCreationTarget()))+'" target="_blank" rel="noopener noreferrer">打开建夹对话 ↗</a></p>':'')+'</div>'}
async function saveAnalysisTarget(){
 const target=chatTarget($('#analysisTarget').value);
 const {error}=await client.from('profiles').update({analysis_chat_url:target,updated_at:new Date().toISOString()}).eq('user_id',session.user.id);if(error)throw error;await loadCloud();msg('需求分析对话已保存到当前账号');
}
function analysisPanel(){
 let panel=$('#analysisHandoff');if(panel)return panel;
 panel=document.createElement('section');panel.id='analysisHandoff';panel.className='panel analysis-handoff';
 panel.innerHTML='<div class="row"><h3 id="analysisHandoffTitle">需求分析交接</h3><button type="button" class="btn" id="closeAnalysis">收起</button></div><p id="analysisMessage" role="status" aria-live="polite"></p><textarea id="analysisMessageText" readonly aria-label="待发送的指令" rows="3"></textarea><div class="toolbar"><button type="button" class="btn" id="copyAnalysis">复制指令</button><a class="btn" id="openAnalysis" target="_blank" rel="noopener noreferrer">打开指定对话</a><a class="btn" href="./etsy-chatgpt-bridge.zip" download>下载自动发送扩展</a></div>';
 document.body.append(panel);$('#closeAnalysis').onclick=()=>panel.hidden=true;
 $('#copyAnalysis').onclick=async()=>{try{await navigator.clipboard.writeText($('#analysisMessageText').value);msg('分析指令已复制')}catch{ $('#analysisMessageText').select();msg('请按复制快捷键复制选中的指令')}};
 return panel;
}
async function handoffFolderGeneration(batchId){
 if(mode!=='cloud'||!session)throw Error('请先登录正式工作台后创建文件夹');
 const ready=()=>{if(edit||hasPlanEdits()||hasFolderNameEdit(batchId)||syncingAnalysis||folderCreating||folderDeleting||Object.values(completionStates).some(state=>state.running)||Object.values(originalGenerationStates).some(state=>state.running))throw Error('请先保存原图、数量和文件夹名称，并等待当前操作完成')};
 ready();const owner=session.user.id;await loadCloud();if(owner!==session?.user.id||mode!=='cloud'||cloudError)throw Error('账号或云端数据已变化，未发送文件夹创建指令');ready();
 let batch=db.batches.find(record=>record.id===batchId);folderGenerationRequest(batch,owner,folderCreationTarget());
 let root='';try{const destination=folderDestination(batch.doc);if(destination.provider==='drive'&&new URL(destination.url).origin==='https://drive.google.com')root=batch.doc.trim()}catch{}
 if(root){await persist('batch',{...batch,saveAddress:root,originalTemplateUrl:root,sourceSummary:{...batch.sourceSummary,saveAddress:root,originalTemplateUrl:root}},true);if(owner!==session?.user.id||cloudError)throw Error('账号或云端数据已变化，未发送文件夹创建指令');batch=db.batches.find(record=>record.id===batchId);ready()}
 const request=folderGenerationRequest(batch,owner,folderCreationTarget()),panel=analysisPanel();panel.hidden=true;lastAnalysisJob=null;lastAnalysisState='';$('#analysisHandoffTitle').textContent='文件夹创建交接';
 sessionStorage.removeItem(FOLDER_CREATE_DRAFT);$('#folderAuthorization')?.remove();
 $('#analysisMessageText').value=folderGenerationPrompt(request);$('#openAnalysis').href=request.target;$('#openAnalysis').hidden=false;$('#analysisMessage').textContent='正在连接扩展，将本批次最新文件夹名单发送到指定创建对话…';
 msg('正在向指定 GPT 对话发送文件夹创建指令…');
 try{
  const result=await queueFolderGeneration({request,onJob:job=>{if(owner!==session?.user.id)throw Error('账号已变化，未发送文件夹创建指令');ready();assertFolderGenerationRequest(request,db.batches.find(record=>record.id===batchId),owner,folderCreationTarget());lastAnalysisJob=job}});lastAnalysisJob=result.job;
  if(!lastAnalysisState){panel.hidden=!(!result.available||!result.accepted);$('#analysisMessage').textContent=!result.available?'未检测到交接扩展，建夹指令尚未发送；可复制指令并打开指定对话。':!result.accepted?'建夹交接未确认：'+result.error:'扩展已接收，正在打开指定对话并尝试发送；实际创建结果以 GPT 回读为准。';if(result.accepted)msg('建夹指令已交给扩展，实际创建结果请在 GPT 对话中查看')}
 }catch(error){panel.hidden=false;$('#analysisMessage').textContent='文件夹创建指令尚未确认发送：'+error.message;throw error}
}
async function handoffDocument(record){
 const panel=analysisPanel();panel.hidden=true;lastAnalysisJob=null;lastAnalysisState='';$('#analysisHandoffTitle').textContent='需求分析交接';msg('正在向指定 ChatGPT 对话发送分析指令…');
 try{
  const target=chatTarget(analysisTarget()),prompt=analysisPrompt(record.doc,{originalRequirement:originalRequirement(record),imageRequirement:getImageRequirement(record),saveAddress:record.saveAddress});
  $('#analysisMessageText').value=prompt;$('#openAnalysis').href=target;$('#openAnalysis').hidden=false;
  $('#analysisMessage').textContent='文档已保存，正在连接浏览器交接扩展…';
  const result=await queueAnalysis({batchId:record.id,documentUrl:record.doc,originalRequirement:originalRequirement(record),imageRequirement:getImageRequirement(record),saveAddress:record.saveAddress,target,onJob:job=>lastAnalysisJob=job});lastAnalysisJob=result.job;
  if(!lastAnalysisState){panel.hidden=!(!result.available||!result.accepted);if(result.accepted)msg('需求已进入自动发送流程，无需复制或点击发送');}
  if(!lastAnalysisState)$('#analysisMessage').textContent=!result.available?'文档已保存，但未检测到交接扩展，自动发送尚未执行。请安装扩展并刷新工作台，再点批次中的“分析需求”；也可复制指令到指定对话发送。':!result.accepted?'文档已保存，但交接未确认：'+result.error:'扩展已接收，正在打开指定 ChatGPT 对话并尝试发送。';
 }catch(e){panel.hidden=false;$('#analysisMessage').textContent='文档已保存，但未发送分析请求：'+e.message;$('#analysisMessageText').value=record.doc+'\n帮我分析需求';$('#openAnalysis').hidden=true;}
}
window.addEventListener('message',event=>{
 if(event.source!==window||event.origin!==location.origin||event.data?.channel!==BRIDGE_CHANNEL||event.data.type!=='STATUS'||event.data.id!==lastAnalysisJob?.id)return;
 const {state,error}=event.data;lastAnalysisState=state;
 const folderJob=lastAnalysisJob.kind==='folder-generation',text=state==='sent'?(folderJob?'已确认：最新文件夹创建指令已发送；实际创建数量和链接以 GPT 回读为准。':'已确认：文档链接和“帮我分析需求”已发送到指定 ChatGPT 对话。'):state==='clicked'?'已尝试发送，正在确认对话中的提交结果…':state==='waiting_login'?'等待登录：'+error:state==='error'?'未发送：'+error:state==='uncertain'?'发送状态待核对：'+error:'扩展正在处理交接…';
 $('#analysisMessage').textContent=text;
 const problem=['waiting_login','error','uncertain'].includes(state);$('#analysisHandoff').hidden=!problem;
 if(state==='sent'){msg(folderJob?'文件夹创建指令已发送到指定 GPT 对话':'需求已自动发送到指定 ChatGPT 对话');if(!folderJob)scheduleAnalysisSync(lastAnalysisJob.batchId)}else if(problem)msg(text);
});

let bridgeConnected=null,bridgeProbeRunning=false,bridgePromptCompatible=true;
function renderBridgeState(){
 const text=bridgeConnected===true?(bridgePromptCompatible?'需求分析：扩展已连接':'需求分析未就绪：请重新加载扩展到 1.5.0'):bridgeConnected===false?'需求分析未就绪：当前网页未连接扩展':'正在检测自动发送…';
 if($('#bridgeState'))$('#bridgeState').textContent=text;
 if($('#docBridgeInfo'))$('#docBridgeInfo').textContent=bridgeConnected===true&&!bridgePromptCompatible?'原图分析需要扩展 1.5.0，请在 Chrome 扩展页面点击重新加载，再刷新工作台。':bridgeConnected===true?'扩展已连接。请确保工作台与目标 ChatGPT 对话在同一个 Chrome 用户配置中。':'当前网页未连接交接扩展。内置浏览器中的工作台无法调用 Chrome 扩展；请在已安装扩展的 Chrome 用户配置中打开工作台。文档仍可保存，但不会自动发送。';
}
async function checkBridgeConnection(){if(bridgeProbeRunning)return;bridgeProbeRunning=true;try{const info=await bridgeInfo(1200);bridgeConnected=info.available;bridgePromptCompatible=info.promptVersion>=10;renderBridgeState()}finally{bridgeProbeRunning=false}}
$('#checkBridge').onclick=checkBridgeConnection;
window.addEventListener('focus',checkBridgeConnection);
setTimeout(checkBridgeConnection,1000);

let syncingAnalysis=false;
async function syncAnalysis(record,{quiet=false,payload:providedPayload}={}){
 if(folderDeleting){if(!quiet)msg('正在同步删除文件夹，请稍后同步需求');return}
 if(folderCreating){if(!quiet)msg('正在确认文件夹，请稍后同步需求');return}
 if(Object.values(completionStates).some(state=>state.running)||quiet&&busy){if(!quiet)msg('正在统计完成进度，请稍后同步需求');return}
 if(syncingAnalysis){if(!quiet)msg('同步仍在进行，请查看批次下方的同步状态');return}
 if(mode!=='cloud'||(!record.doc&&!getImageRequirement(record).url&&!originalRequirement(record))||record.sourceType==='folder')return;
 if(quiet&&record.sourceSummary?.analysis?.imageBasis==='shared-template'&&lastAnalysisJob?.batchId!==record.id)return;
 if(quiet&&originalRequirement(record)&&record.sourceSummary?.analysis?.originalSource!==originalRequirement(record)&&lastAnalysisJob?.batchId!==record.id)return;
 if(hasPlanEdits()){if(!quiet)msg('请先完成数量编辑，保存后再同步');return}
 syncingAnalysis=true;
 const owner=session?.user.id,documentUrl=record.doc,imageSource=JSON.stringify(getImageRequirement(record)),originalSource=originalRequirement(record);
 const status=text=>{analysisSyncStates[record.id]=text;for(const el of document.querySelectorAll('[data-sync-status]'))if(el.dataset.syncStatus===record.id)el.textContent=text};
 status(providedPayload?'正在核对粘贴的分类统计…':'正在读取指定对话的最新分析…');
 try{
  const payload=providedPayload||await readLatestAnalysis(analysisTarget());
  if(payload.pending&&!quiet){scheduleAnalysisSync(record.id);status('ChatGPT 仍在分析，正在等待完整回复');msg('ChatGPT 仍在分析，接下来会自动重试同步');return}
  if(providedPayload&&(getImageRequirement(record).url||originalSource)&&!payload.latestJson&&!/etsy-demands-v1/.test(payload.latestText||payload.text||''))throw Error('请粘贴包含文件夹、原图及图片需求的完整 etsy-demand 分析结果');
  const summary=providedPayload&&!originalSource&&!payload.latestJson&&!/etsy-demands-v1/.test(payload.latestText||payload.text||'')?parseRequirementPlan(payload,documentUrl):parseDemandAnalysis(payload,record);if(providedPayload)summary.source='chatgpt-paste';
  const current=db.batches.find(b=>b.id===record.id);
  if(session?.user.id!==owner||!current||current.doc!==documentUrl||JSON.stringify(getImageRequirement(current))!==imageSource||originalRequirement(current)!==originalSource)throw Error('批次或账号已变化，未同步');
  const filteredSummary=applyFolderDeletions(summary,current.sourceSummary||{}),previous=current.sourceSummary?.analysis;
  const comparable=a=>JSON.stringify(a&&({...a,syncedAt:undefined}));
  if(comparable(previous)===comparable(filteredSummary)){status('已是最新需求统计');if(!quiet)msg('已是最新需求统计');return}
  status('正在保存最新需求统计到云端…');
  const {error}=await client.rpc('etsy_apply_changes',{operations:[{table:'batches',action:'update',row:{id:record.id,source_summary:{...current.sourceSummary,analysis:filteredSummary},updated_at:new Date().toISOString()}}]}).abortSignal(AbortSignal.timeout(20000));if(error)throw error;
  status('已写入，正在读取云端结果…');await loadCloud();status('最新需求统计已同步到云端');
  draw();if(!quiet)msg('最新需求统计已同步到云端');
 }catch(e){status('同步未完成：'+e.message);if(!quiet)throw e}finally{syncingAnalysis=false}
}
function scheduleAnalysisSync(batchId,attempt=0){setTimeout(async()=>{
 const record=db.batches.find(b=>b.id===batchId);if(!record||mode!=='cloud')return;
 await syncAnalysis(record,{quiet:true});
 if(attempt<11)scheduleAnalysisSync(batchId,attempt+1);
},15000)}
setTimeout(()=>{if(mode==='cloud'){const latest=[...db.batches].filter(b=>(b.doc||getImageRequirement(b).url)&&b.sourceType!=='folder').sort((a,b)=>b.date.localeCompare(a.date))[0];if(latest)syncAnalysis(latest,{quiet:true})}},3500);
window.addEventListener('focus',()=>{if(mode==='cloud'&&!busy&&!edit&&!hasPlanEdits()){const latest=[...db.batches].filter(b=>(b.doc||getImageRequirement(b).url)&&b.sourceType!=='folder').sort((a,b)=>b.date.localeCompare(a.date))[0];if(latest)syncAnalysis(latest,{quiet:true})}});

function openSummaryPaste(record){
 let modal=$('#summaryPaste');if(modal)modal.remove();
 modal=document.createElement('div');modal.id='summaryPaste';modal.className='modal open';
 modal.innerHTML='<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="summaryPasteTitle"><h2 id="summaryPasteTitle">粘贴分析结果</h2><p>保存到批次：'+esc(record.name)+'</p><p class="muted">粘贴 GPT 最新回复末尾的 etsy-demand JSON 结果，系统会分别核对文件夹需求和图片需求来源。</p><label for="summaryPasteText">分析结果</label><textarea id="summaryPasteText" rows="7" style="width:100%;margin-top:10px"></textarea><div class="dialog-foot"><button class="btn" id="cancelSummaryPaste">取消</button><button class="btn primary" id="saveSummaryPaste">保存统计</button></div></div>';
 document.body.append(modal);$('#cancelSummaryPaste').onclick=()=>modal.remove();$('#saveSummaryPaste').onclick=()=>run(async()=>{if(syncingAnalysis)throw Error('同步仍在进行，请稍后保存');const text=$('#summaryPasteText').value;const payload=/etsy-demands-v1/.test(text)?{latestJson:text,userLinks:[record.doc,getImageRequirement(record).url].filter(Boolean)}:requirementPlanPayload(text,record.doc);await syncAnalysis(record,{payload});modal.remove()});$('#summaryPasteText').focus();
}
