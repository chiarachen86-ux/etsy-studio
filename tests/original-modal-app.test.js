import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {originalProductionPanel} from '../src/dashboard.js';
import {originalGenerationRequest,assertOriginalGenerationRequest} from '../src/original-generation.js';

const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
function section(start,end){const offset=source.indexOf(start),finish=source.indexOf(end,offset+start.length);assert.ok(offset>=0&&finish>offset);return source.slice(offset,finish)}
const names=['British Shorthair（英国短毛猫） -蜡烛','Ragdoll（布偶猫） -蜡烛'],keys=names.map(name=>'name:'+name);
const decode=value=>value.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&');

class Element{
 constructor(){this.children=[];this.nodes={};this.dataset={};this.className='';this.markup='';this.writes=0;this.focused=0}
 set innerHTML(value){
  this.markup=value;this.writes++;this.nodes={};
  const requirement=value.match(/<textarea[^>]*data-original-requirement[^>]*>([\s\S]*?)<\/textarea>/);
  if(requirement){this.nodes['[data-original-requirement]']={value:decode(requirement[1])};this.nodes['[data-original-editor]']={dataset:{originalUnsaved:'false'}}}
  for(const [selector,expression] of [
   ['[data-original-summary]',/<div[^>]*data-original-summary[^>]*>([\s\S]*?)<\/div><\/div>/],
   ['[data-original-generation-status]',/<p[^>]*data-original-generation-status[^>]*>([\s\S]*?)<\/p>/],
   ['[data-original-folder-label]',/<h4[^>]*data-original-folder-label[^>]*>([\s\S]*?)<\/h4>/]
  ]){const match=value.match(expression);if(match){const child=new Element();child.innerHTML=match[1];this.nodes[selector]=child}}
  this.nodes['[data-action="close-original-production"]']={focus:()=>this.focused++};
 }
 get innerHTML(){return this.markup}
 querySelector(selector){return this.nodes[selector]??null}
 append(child){child.remove();this.children.push(child);child.parent=this}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(child=>child!==this);this.parent=null}
}

function harness({driftAt}={}){
 const requirement='Keep the original composition';
 const batch={id:'batch',name:'Batch',date:'2026-12-14',doc:'https://docs.google.com/document/d/requirements/edit',saveAddress:'https://drive.google.com/drive/folders/output-parent',originalRequirement:requirement,sourceSummary:{originalRequirement:requirement,originalTemplateUrl:'https://drive.google.com/drive/folders/template',originalGenerationTarget:'https://chatgpt.com/c/11111111-2222-3333-4444-555555555555',analysis:{mode:'separated-demands',imageBasis:'none',folders:names.map(name=>({name})),groups:[],originalSource:requirement,originalRequirements:names.map((name,index)=>({name,count:index?7:3}))},folderCreations:Object.fromEntries(names.map((name,index)=>[keys[index],{name,provider:'drive',state:'created',id:'child-'+index,parentId:'output-parent',destinationKey:'drive:output-parent',url:'https://drive.google.com/drive/folders/child-'+index}]))}};
 const root=new Element(),calls={messages:[],draws:0,saved:0,loads:0,queued:[],sent:[],remote:[]},buttons=keys.map(folderKey=>({dataset:{id:batch.id,folderKey},focused:0,focus(){this.focused++}}));
 const modal=()=>root.children.find(child=>child.id==='originalProductionModal');
 const context={
  mode:'cloud',session:{user:{id:'owner-a'}},db:{batches:[batch]},activeOriginalPanel:null,passwordRecovery:{hasIntent:()=>false},
  edit:null,busy:false,cloudError:false,syncingAnalysis:false,folderCreating:false,folderDeleting:false,
  completionStates:{},originalGenerationStates:{},folderDeletionStates:{},originalJobs:new Map(),
  originalProductionPanel,originalGenerationRequest,assertOriginalGenerationRequest,
  hasPasswordEdits:()=>false,hasFolderNameEdit:()=>false,
  hasPlanEdits:()=>modal()?.querySelector('[data-original-editor]')?.dataset.originalUnsaved==='true',
  hasOriginalEdits:()=>modal()?.querySelector('[data-original-editor]')?.dataset.originalUnsaved==='true',
  msg:message=>calls.messages.push(message),draw:()=>calls.draws++,redrawPlansWhenIdle(){},
  document:{createElement:()=>new Element(),querySelector:selector=>selector==='.modal.open'?modal()??null:null,querySelectorAll:()=>buttons},
  $(selector){if(selector==='#root')return root;if(selector==='#originalProductionModal')return modal();if(selector.startsWith('#originalProductionModal '))return modal()?.querySelector(selector.slice('#originalProductionModal '.length));return null},
  async saveOriginalStage(){calls.saved++;if(driftAt==='save')context.session={user:{id:'owner-b'}}},
  async loadCloud(){calls.loads++;if(driftAt==='load')context.session={user:{id:'owner-b'}}},
  async saveOriginalGenerationJob(_batchId,_owner,entry){calls.remote.push(entry);if(driftAt==='prepared'&&entry.state==='preparing')context.session={user:{id:'owner-b'}}},
  async queueOriginalGeneration({request,onJob}){
   calls.queued.push(request);const job={id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',kind:'original-generation',request,target:request.target};
   await onJob(job);calls.sent.push(job);return {accepted:true,job};
  }
 };
 vm.createContext(context);vm.runInContext(section('function originalPanelOwner(){','function redrawPlansWhenIdle(){')+section('async function handoffOriginalGeneration(', 'const originalJobUpdates=new Map();'),context);
 return {context,batch,calls,root,modal,buttons};
}

test('opening the second breed binds its name and trial action, and closing returns focus to that row',()=>{
 const {context,modal,buttons}=harness();context.openOriginalProduction('batch',keys[1]);
 assert.equal(context.activeOriginalPanel.folderKey,keys[1]);assert.equal(context.activeOriginalPanel.owner,'owner-a');
 assert.equal(decode(modal().querySelector('[data-original-folder-label]').innerHTML),names[1]);assert.match(modal().innerHTML,/data-action="generate-originals-pilot"[^>]*data-folder-key="name:Ragdoll/);
 assert.equal(modal().focused,1);context.closeOriginalProduction();assert.equal(context.activeOriginalPanel,null);assert.equal(modal(),undefined);assert.equal(buttons[1].focused,1);assert.equal(buttons[0].focused,0);
});

test('a dirty modal survives redraw with its new textarea intact while the selected summary refreshes',()=>{
 const {context,batch,modal}=harness();context.openOriginalProduction('batch',keys[1]);const previous=modal(),writes=previous.writes;
 previous.querySelector('[data-original-editor]').dataset.originalUnsaved='true';previous.querySelector('[data-original-requirement]').value='Unsaved user draft';
 batch.sourceSummary.analysis.originalRequirements[1].count=12;context.originalGenerationStates.batch={message:'Updated job status'};
 previous.remove();context.restoreOriginalProductionPanel(previous);
 assert.equal(modal(),previous);assert.equal(previous.writes,writes);assert.equal(previous.querySelector('[data-original-requirement]').value,'Unsaved user draft');assert.equal(previous.querySelector('[data-original-editor]').dataset.originalUnsaved,'true');
 assert.match(previous.querySelector('[data-original-summary]').innerHTML,/data-original-quantity>12</);assert.equal(previous.querySelector('[data-original-generation-status]').innerHTML,'Updated job status');
 context.closeOriginalProduction();assert.equal(modal(),previous);assert.notEqual(context.activeOriginalPanel,null);
});

test('a clean modal redraws the current selected summary and stored specification',()=>{
 const {context,batch,modal}=harness();context.openOriginalProduction('batch',keys[1]);const previous=modal(),writes=previous.writes;
 batch.originalRequirement='Updated saved specification';batch.sourceSummary.originalRequirement=batch.originalRequirement;batch.sourceSummary.analysis.originalSource=batch.originalRequirement;batch.sourceSummary.analysis.originalRequirements[1].count=14;
 previous.remove();context.restoreOriginalProductionPanel(previous);
 assert.equal(modal(),previous);assert.ok(previous.writes>writes);assert.equal(previous.querySelector('[data-original-requirement]').value,'Updated saved specification');assert.match(previous.querySelector('[data-original-summary]').innerHTML,/data-original-quantity>14</);
});

test('a cloud error repaint preserves the restored modal and its unsaved specification',()=>{
 const {context,root,modal}=harness();context.openOriginalProduction('batch',keys[1]);const previous=modal();
 previous.querySelector('[data-original-editor]').dataset.originalUnsaved='true';previous.querySelector('[data-original-requirement]').value='Draft during a failed refresh';
 context.passwordRecovery.active=()=>false;context.chrome=()=>{};context.btn=()=>'';
 context.render=()=>{const current=modal();current?.remove();root.innerHTML='Overview content';context.restoreOriginalProductionPanel(current)};
 vm.runInContext(section('function draw(){','function settings(){'),context);context.cloudError=true;context.draw();
 assert.equal(root.innerHTML,'Overview content');assert.equal(modal(),previous);assert.equal(previous.querySelector('[data-original-requirement]').value,'Draft during a failed refresh');
 assert.equal(previous.querySelector('[data-original-editor]').dataset.originalUnsaved,'true');
});

test('owner changes and stale folder keys clear or reject selection instead of falling back to the first breed',async()=>{
 const {context,modal,calls}=harness();assert.throws(()=>context.openOriginalProduction('batch','name:missing'),/文件夹已变化/);assert.equal(context.activeOriginalPanel,null);assert.equal(modal(),undefined);
 context.openOriginalProduction('batch',keys[1]);await assert.rejects(context.handoffOriginalGeneration('batch','pilot',{folderKey:keys[0]}),/对应文件夹/);assert.equal(calls.queued.length,0);
 const previous=modal();previous.remove();context.session={user:{id:'owner-b'}};context.restoreOriginalProductionPanel(previous);
 assert.equal(context.activeOriginalPanel,null);assert.equal(modal(),undefined);await assert.rejects(context.handoffOriginalGeneration('batch','pilot',{folderKey:keys[1]}),/窗口已变化/);assert.equal(calls.queued.length,0);
});

test('the actual trial handoff queues only the explicitly selected second breed',async()=>{
 const {context,calls}=harness();context.openOriginalProduction('batch',keys[1]);await context.handoffOriginalGeneration('batch','pilot',{folderKey:keys[1]});
 assert.equal(calls.saved,1);assert.equal(calls.loads,1);assert.equal(calls.sent.length,1);assert.equal(calls.queued[0].scope,'pilot');assert.equal(calls.queued[0].items.length,1);
 assert.equal(calls.queued[0].items[0].key,keys[1]);assert.equal(calls.queued[0].items[0].name,names[1]);assert.equal(calls.queued[0].items[0].destinationUrl,'https://drive.google.com/drive/folders/child-1');
 assert.equal(calls.remote[0].names.length,1);assert.equal(calls.remote[0].names[0],names[1]);
});

test('owner drift during save, refresh or prepared-job persistence cannot send the selected trial',async()=>{
 for(const driftAt of ['save','load','prepared']){
  const {context,calls}=harness({driftAt});context.openOriginalProduction('batch',keys[1]);
  await assert.rejects(context.handoffOriginalGeneration('batch','pilot',{folderKey:keys[1]}),/账号已变化|窗口已变化/);assert.equal(calls.sent.length,0);
  assert.equal(calls.queued.length,driftAt==='prepared'?1:0);
 }
});
