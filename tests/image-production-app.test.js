import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {imageProductionPanel} from '../src/dashboard.js';
import {IMAGE_PRODUCTION_TYPES,imageGenerationRequest,assertImageGenerationRequest,imageProductionSettings} from '../src/image-production.js';
import {imageTemplatePrompt} from '../src/image-production-prompt.js';
import {tables,emptyTables,toDb,toRow} from '../src/data.js';
import {applyBatchAddress} from '../src/batch-address.js';
import {pickFixedOriginalChat,hydrateOriginalChat} from '../src/original-chat-settings.js';
import {pickImageGenerationChats,hydrateImageChats} from '../src/image-chat-settings.js';

const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
function section(start,end){const offset=source.indexOf(start),finish=source.indexOf(end,offset+start.length);assert.ok(offset>=0&&finish>offset);return source.slice(offset,finish)}
const names=['British Shorthair（英国短毛猫） -蜡烛','Ragdoll（布偶猫） -蜡烛'],keys=names.map(name=>'name:'+name);
const decode=value=>value.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&');
const plain=value=>JSON.parse(JSON.stringify(value));

class Element{
 constructor(){this.children=[];this.nodes={};this.dataset={};this.className='';this.markup='';this.writes=0;this.focused=0;this.classes=new Set();this.classList={add:value=>this.classes.add(value),remove:value=>this.classes.delete(value),contains:value=>this.classes.has(value),toggle:()=>{}}}
 set innerHTML(value){
  for(const child of this.children)child.parent=null;this.children=[];
  this.markup=value;this.writes++;this.nodes={};
  const requirement=value.match(/<textarea[^>]*data-image-requirement[^>]*>([\s\S]*?)<\/textarea>/),template=value.match(/<input[^>]*data-image-template[^>]*value="([^"]*)"/),editor=value.match(/<form data-image-editor data-image-type="([^"]+)" data-batch-id="([^"]+)"/);
  if(requirement&&template&&editor){
   const fields={'[data-image-requirement]':{value:decode(requirement[1])},'[data-image-template]':{value:decode(template[1])},'[data-image-save-state]':{textContent:''}};
   this.nodes['[data-image-editor]']={dataset:{imageType:decode(editor[1]),batchId:decode(editor[2]),imageUnsaved:'false'},querySelector:selector=>fields[selector]??null};
   Object.assign(this.nodes,fields);
  }
  for(const [selector,expression] of [
   ['[data-image-summary]',/<div[^>]*data-image-summary[^>]*>([\s\S]*?)<\/div><\/div>/],
   ['[data-image-generation-status]',/<p[^>]*data-image-generation-status[^>]*>([\s\S]*?)<\/p>/],
   ['[data-image-folder-label]',/<h4[^>]*data-image-folder-label[^>]*>([\s\S]*?)<\/h4>/]
  ]){const match=value.match(expression);if(match){const child=new Element();child.innerHTML=match[1];this.nodes[selector]=child}}
  this.nodes['[data-action="close-image-production"]']={focus:()=>this.focused++};
 }
 get innerHTML(){return this.markup}
 querySelector(selector){return this.nodes[selector]??null}
 append(child){child.remove();this.children.push(child);child.parent=this}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(child=>child!==this);this.parent=null}
}

function harness({onLoad=()=>{},onPrepared=()=>{},afterSave=()=>{}}={}){
 const target=index=>'https://chatgpt.com/c/11111111-2222-3333-4444-55555555555'+index;
 const batch={id:'batch',name:'Batch',date:'2026-12-14',doc:'https://docs.google.com/document/d/requirements/edit',saveAddress:'https://drive.google.com/drive/folders/output-parent',originalRequirement:'Original specification',originalTemplateUrl:'https://drive.google.com/drive/folders/original-template',sourceSummary:{
  originalRequirement:'Original specification',originalTemplateUrl:'https://drive.google.com/drive/folders/original-template',originalGenerationTarget:target(9),privateSetting:{keep:true},
  analysis:{mode:'document-plan',folderCount:2,folders:names.map(name=>({name})),groups:names.map((name,index)=>({name,types:Object.fromEntries(['原图',...IMAGE_PRODUCTION_TYPES].map(type=>[type,{planned:index?5:3}]))}))},
  imageProduction:Object.fromEntries(IMAGE_PRODUCTION_TYPES.map((type,index)=>[type,{requirement:type+' saved requirement',templateUrl:'https://drive.google.com/drive/folders/template-'+index,keep:'type metadata'}])),
  imageGenerationTargets:Object.fromEntries(IMAGE_PRODUCTION_TYPES.map((type,index)=>[type,target(index)])),
  folderCreations:Object.fromEntries(names.map((name,index)=>[keys[index],{name,provider:'drive',state:'created',id:'child-'+index,parentId:'output-parent',destinationKey:'drive:output-parent',url:'https://drive.google.com/drive/folders/child-'+index}]))
 }};
 const root=new Element(),side=new Element(),crumb={},remote=emptyTables(),calls={messages:[],writes:[],loads:0,draws:0,queued:[],sent:[],jobs:[]};remote.batches=[toRow('batch',batch)];
 const buttons=IMAGE_PRODUCTION_TYPES.map(imageType=>({dataset:{id:batch.id,folderKey:keys[0],imageType},focused:0,focus(){this.focused++}}));
 const modal=()=>root.children.find(child=>child.id==='imageProductionModal'),editor=()=>modal()?.querySelector('[data-image-editor]');
 const context={
  mode:'cloud',session:{user:{id:'owner-a',user_metadata:{}}},db:{batches:[batch]},raw:emptyTables(),epoch:0,reading:0,activeOriginalPanel:null,activeImagePanel:null,
  passwordRecovery:{hasIntent:()=>false,active:()=>false},edit:null,busy:false,cloudError:false,syncingAnalysis:false,folderCreating:false,folderDeleting:false,planSaving:false,planSaveQueue:[],
  completionStates:{},originalGenerationStates:{},imageGenerationStates:{},folderDeletionStates:{},originalJobs:new Map(),imageJobs:new Map(),
  IMAGE_PRODUCTION_TYPES,imageProductionPanel,imageGenerationRequest,assertImageGenerationRequest,imageProductionSettings,imageTemplatePrompt,
  tables,emptyTables,toDb,applyBatchAddress,pickFixedOriginalChat,hydrateOriginalChat,pickImageGenerationChats,hydrateImageChats,
  hasPasswordEdits:()=>false,hasFolderNameEdit:()=>false,hasOriginalEdits:()=>false,chrome:()=>{},scheduleCompletionRefresh:()=>{},restoreOriginalProductionPanel:()=>{},redrawPlansWhenIdle:()=>{},
  esc:value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char])),
  dash:()=>{calls.draws++;return 'Overview content'},head:()=>'',btn:()=>'',msg:message=>calls.messages.push(message),
  document:{activeElement:null,createElement:()=>new Element(),querySelector(selector){if(selector==='.modal.open')return modal()??null;if(selector==='[data-image-editor][data-image-unsaved="true"]')return editor()?.dataset.imageUnsaved==='true'?editor():null;return null},querySelectorAll(selector){if(selector==='[data-image-editor]')return editor()?[editor()]:[];if(selector==='[data-action="open-image-production"]')return buttons;return []}},
  $(selector){if(selector==='#root')return root;if(selector==='#side')return side;if(selector==='#crumb')return crumb;if(selector==='#imageProductionModal')return modal();if(selector.startsWith('#imageProductionModal '))return modal()?.querySelector(selector.slice('#imageProductionModal '.length));return null},
  client:{from(table){return {select(){return this},order(){return this},async range(){if(table==='batches'){calls.loads++;await onLoad(context,remote,calls)}return {data:structuredClone(remote[table]),error:null}}}}},
  async apply(operations){calls.writes.push(...plain(operations));for(const operation of operations){const stored=remote.batches.find(record=>record.id===operation.row.id);Object.assign(stored,plain(operation.row))}await context.loadCloud()},
  saveDemo:()=>{},
  async saveImageGenerationJob(_batchId,_owner,entry){calls.jobs.push(plain(entry));if(entry.state==='preparing')await onPrepared(context,remote,calls)},
  async queueImageGeneration({request,onJob}){calls.queued.push(request);const job={id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',kind:'image-generation',request,target:request.target};await onJob(job);calls.sent.push(job);return {accepted:true,job}}
 };
 vm.createContext(context);
 vm.runInContext(
  section('const imageStateKey=','const folderDeletionStates=')+
  section('function originalPanelOwner(){','function assertOriginalPanelSelection(')+
  section('function hasPlanEdits(', 'function originalStageEditor(')+
  section('function hasImageEdits(){',"$('#root').addEventListener('input',event=>{const editor=event.target.closest('[data-image-editor]')")+
  section('function render(){','function dash(){')+
  section('function draw(){','function settings(){')+
  section('async function loadCloud(){','async function refreshInBackground(){')+
  section('async function handoffImageGeneration(', 'const imageJobUpdates='),context);
 const actualSave=context.saveImageStage;context.saveImageStage=async(...args)=>{const saved=await actualSave(...args);await afterSave(context,remote,calls);return saved};
 return {context,calls,root,modal,editor,buttons,remote,batch};
}

test('the actual type/folder selection binds its pilot while a first-folder all action includes every planned breed',async()=>{
 const pilot=harness();pilot.context.openImageProduction('batch',keys[1],'品种选择图');
 assert.equal(pilot.context.activeImagePanel.folderKey,keys[1]);assert.equal(pilot.context.activeImagePanel.imageType,'品种选择图');
 assert.equal(decode(pilot.modal().querySelector('[data-image-folder-label]').innerHTML),names[1]);
 await pilot.context.handoffImageGeneration('batch','品种选择图','pilot',{folderKey:keys[1]});
 assert.equal(pilot.calls.sent.length,1);assert.equal(pilot.calls.queued[0].imageType,'品种选择图');assert.equal(pilot.calls.queued[0].scope,'pilot');
 assert.deepEqual(plain(pilot.calls.queued[0].items).map(item=>({key:item.key,planned:item.planned})),[{key:keys[1],planned:1}]);
 const all=harness();all.context.openImageProduction('batch',keys[0],'尺寸图');await all.context.handoffImageGeneration('batch','尺寸图','all');
 assert.equal(all.calls.sent.length,1);assert.equal(all.calls.queued[0].imageType,'尺寸图');assert.equal(all.calls.queued[0].scope,'all');
 assert.deepEqual(plain(all.calls.queued[0].items).map(item=>({key:item.key,planned:item.planned})),[{key:keys[0],planned:3},{key:keys[1],planned:5}]);
 assert.ok(all.calls.jobs.every(job=>job.imageType==='尺寸图'));
});

test('actual render and loadCloud preserve a dirty image editor while refreshing its selected summary',async()=>{
 const {context,remote,modal,editor}=harness();context.openImageProduction('batch',keys[0],'场景图');const previous=modal(),writes=previous.writes;
 editor().dataset.imageUnsaved='true';editor().querySelector('[data-image-requirement]').value='Unsaved scene draft';editor().querySelector('[data-image-template]').value='https://drive.google.com/drive/folders/draft-template';
 remote.batches[0].source_summary.analysis.groups[0].types.场景图.planned=12;
 remote.batches[0].source_summary.imageProduction.场景图.requirement='Cloud text must not replace draft';
 await context.loadCloud();assert.equal(modal(),previous);assert.equal(previous.writes,writes);
 context.imageGenerationStates[JSON.stringify(['batch','场景图'])]={message:'Updated scene job'};context.render();
 assert.equal(modal(),previous);assert.equal(previous.writes,writes);assert.equal(editor().querySelector('[data-image-requirement]').value,'Unsaved scene draft');
 assert.equal(editor().querySelector('[data-image-template]').value,'https://drive.google.com/drive/folders/draft-template');assert.equal(editor().dataset.imageUnsaved,'true');
 assert.match(previous.querySelector('[data-image-summary]').innerHTML,/data-image-quantity>12</);assert.equal(previous.querySelector('[data-image-generation-status]').innerHTML,'Updated scene job');
 context.closeImageProduction();assert.equal(modal(),previous);assert.equal(context.activeImagePanel.imageType,'场景图');
});

test('a real cloud read failure and error draw leave the image modal and its draft available',async()=>{
 let fail=false;const {context,root,modal,editor}=harness({onLoad:()=>{if(fail)throw Error('Network failed')}});
 context.openImageProduction('batch',keys[0],'字体选择图');const previous=modal();editor().dataset.imageUnsaved='true';editor().querySelector('[data-image-requirement]').value='Font draft during failed refresh';fail=true;
 await assert.rejects(context.loadCloud(),/Network failed/);assert.equal(context.cloudError,true);context.draw();
 assert.equal(root.innerHTML,'Overview content');assert.equal(modal(),previous);assert.equal(editor().querySelector('[data-image-requirement]').value,'Font draft during failed refresh');assert.equal(editor().dataset.imageUnsaved,'true');
 assert.equal(context.reading,0);
});

test('saveImageStage merges only its type into the latest cloud summary and preserves originals and other types',async()=>{
 const {context,remote,modal,editor,calls,batch}=harness();context.openImageProduction('batch',keys[0],'花语图');const before=structuredClone(batch);
 editor().dataset.imageUnsaved='true';editor().querySelector('[data-image-requirement]').value='  New flower specification  ';editor().querySelector('[data-image-template]').value='https://drive.google.com/drive/folders/new-flower-template';
 remote.batches[0].source_summary.concurrentMetadata={arrived:'while editing'};remote.batches[0].source_summary.imageProduction.场景图.requirement='New cloud scene requirement';
 const saved=await context.saveImageStage('batch','花语图',{quiet:true});
 assert.equal(calls.writes.length,1);assert.equal(calls.writes[0].table,'batches');assert.equal(calls.writes[0].action,'update');
 assert.deepEqual(plain(saved.sourceSummary.imageProduction.花语图),{...before.sourceSummary.imageProduction.花语图,requirement:'New flower specification',templateUrl:'https://drive.google.com/drive/folders/new-flower-template'});
 assert.equal(saved.originalRequirement,before.originalRequirement);assert.equal(saved.originalTemplateUrl,before.originalTemplateUrl);assert.equal(saved.sourceSummary.originalRequirement,before.sourceSummary.originalRequirement);assert.equal(saved.sourceSummary.originalTemplateUrl,before.sourceSummary.originalTemplateUrl);
 for(const imageType of IMAGE_PRODUCTION_TYPES.filter(type=>!['花语图','场景图'].includes(type)))assert.deepEqual(plain(saved.sourceSummary.imageProduction[imageType]),before.sourceSummary.imageProduction[imageType]);
 assert.equal(saved.sourceSummary.imageProduction.场景图.requirement,'New cloud scene requirement');assert.deepEqual(plain(saved.sourceSummary.concurrentMetadata),{arrived:'while editing'});
 assert.deepEqual(plain(saved.sourceSummary.folderCreations),before.sourceSummary.folderCreations);assert.deepEqual(plain(saved.sourceSummary.privateSetting),before.sourceSummary.privateSetting);
 assert.equal(editor().dataset.imageUnsaved,'false');assert.equal(editor().querySelector('[data-image-save-state]').textContent,'已保存');assert.ok(modal());
});

test('handoff rejects wrong type/folder and any owner or image selection drift before sending',async()=>{
 const invalid=harness();invalid.context.openImageProduction('batch',keys[0],'场景图');
 await assert.rejects(invalid.context.handoffImageGeneration('batch','尺寸图','all'),/对应类型/);
 await assert.rejects(invalid.context.handoffImageGeneration('batch','场景图','pilot',{folderKey:keys[1]}),/对应类型/);assert.equal(invalid.calls.queued.length,0);
 for(const stage of ['save','load','prepared'])for(const change of ['owner','type','folder']){
  const drift=context=>{if(change==='owner')context.session={user:{id:'other-owner'}};else context.activeImagePanel={...context.activeImagePanel,[change==='type'?'imageType':'folderKey']:change==='type'?'尺寸图':keys[1]}};
  const fixture=harness({afterSave:stage==='save'?drift:undefined,onLoad:stage==='load'?drift:undefined,onPrepared:stage==='prepared'?drift:undefined});
  fixture.context.openImageProduction('batch',keys[0],'场景图');
  await assert.rejects(fixture.context.handoffImageGeneration('batch','场景图','pilot',{folderKey:keys[0]}),/账号已变化|窗口已变化/);
  assert.equal(fixture.calls.sent.length,0,stage+'/'+change);assert.equal(fixture.calls.queued.length,stage==='prepared'?1:0,stage+'/'+change);
 }
});
