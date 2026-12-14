import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {originalRequirement} from '../src/original-requirement.js';
import {applyBatchAddress} from '../src/batch-address.js';
import {validate,toRow,toUi} from '../src/data.js';

const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const start=app.indexOf('function hasOriginalEdits(){'),end=app.indexOf("$('#root').addEventListener('input',event=>{",start);
assert.ok(start>=0&&end>start);

function harness({duringPersist=async()=>{}}={}){
 const batch=id=>({id,name:'Batch '+id,sourceType:'document',doc:'https://docs.google.com/document/d/'+id+'/edit',date:'2026-12-14',saveAddress:'https://drive.google.com/drive/folders/output-'+id,originalRequirement:'Original specification',originalTemplateUrl:'https://drive.google.com/drive/folders/template-'+id,imageRequirement:{kind:'document',url:'https://docs.google.com/document/d/images-'+id+'/edit'},notes:'keep notes',sourceSummary:{analysis:{folders:[{name:'Cat'}]},folderNameOverrides:{'name:Cat':'Cat（猫）'},folderCreations:{'name:Cat':{id:'cat-'+id}},privateSetting:{keep:true},originalRequirement:'Original specification',originalTemplateUrl:'https://drive.google.com/drive/folders/template-'+id}});
 const batches=[batch('one'),batch('two')];
 for(const record of batches)Object.assign(record.sourceSummary,{saveAddress:record.saveAddress,imageRequirement:record.imageRequirement});
 const before=structuredClone(batches),calls={writes:[],messages:[],draws:0};
 const editors=batches.map(record=>{
  const fields={requirement:{value:originalRequirement(record)},template:{value:record.originalTemplateUrl},status:{textContent:'未保存'}};
  return {dataset:{batchId:record.id,originalUnsaved:'true'},fields,querySelector(selector){return ({'[data-original-requirement]':fields.requirement,'[data-original-template]':fields.template,'[data-original-save-state]':fields.status})[selector]??null}};
 });
 const context={
  db:{batches},session:{user:{id:'owner-a'}},edit:null,planSaving:false,planSaveQueue:[],syncingAnalysis:false,folderCreating:false,folderDeleting:false,completionStates:{},originalGenerationStates:{},originalRequirement,
  document:{activeElement:null,querySelectorAll:()=>editors,querySelector(selector){return selector==='[data-original-editor][data-original-unsaved="true"]'?editors.find(editor=>editor.dataset.originalUnsaved==='true')??null:null}},
  msg:message=>calls.messages.push(message),draw:()=>calls.draws++,
  async persist(kind,record,isEdit){
   calls.writes.push({kind,record:structuredClone(record),isEdit});await duringPersist(context);
   const previous=context.db.batches.find(item=>item.id===record.id),prepared=applyBatchAddress({...record,originalRequirement:originalRequirement(record)},previous);
   validate(kind,prepared);const stored=toUi(kind,toRow(kind,prepared));
   context.db.batches=context.db.batches.map(item=>item.id===stored.id?stored:item);
  }
 };
 vm.createContext(context);vm.runInContext(app.slice(start,end),context);
 return {context,calls,editors,before};
}

test('saving one actual original-stage editor preserves its other inputs, metadata and every other batch',async()=>{
 const {context,calls,editors,before}=harness();
 editors[0].fields.requirement.value='  New specification\r\nKeep existing text  ';
 editors[0].fields.template.value='https://drive.google.com/drive/folders/new-template';
 const saved=await context.saveOriginalStage('one');
 assert.equal(calls.writes.length,1);assert.equal(calls.writes[0].kind,'batch');assert.equal(calls.writes[0].isEdit,true);
 assert.equal(saved.originalRequirement,'New specification\nKeep existing text');assert.equal(saved.originalTemplateUrl,editors[0].fields.template.value);
 assert.equal(saved.doc,before[0].doc);assert.equal(saved.saveAddress,before[0].saveAddress);assert.equal(saved.notes,before[0].notes);assert.deepEqual(saved.imageRequirement,before[0].imageRequirement);
 const {originalRequirement:_oldRequirement,originalTemplateUrl:_oldTemplate,...metadataBefore}=before[0].sourceSummary;
 const {originalRequirement:_newRequirement,originalTemplateUrl:_newTemplate,...metadataAfter}=saved.sourceSummary;
 assert.deepEqual(metadataAfter,metadataBefore);assert.deepEqual(context.db.batches[1],before[1]);
 assert.equal(editors[0].dataset.originalUnsaved,'false');assert.equal(editors[1].dataset.originalUnsaved,'true');assert.equal(editors[0].fields.status.textContent,'已保存');
 assert.deepEqual(calls.messages,['原图需求已保存']);assert.equal(calls.draws,0);
});

test('an owner change during original-stage save leaves the draft dirty and never reports success',async()=>{
 const {context,calls,editors}=harness({duringPersist:async current=>{current.session={user:{id:'owner-b'}}}});
 editors[0].fields.requirement.value='Changed specification';
 await assert.rejects(context.saveOriginalStage('one'),/账号已变化/);
 assert.equal(editors[0].dataset.originalUnsaved,'true');assert.equal(editors[0].fields.status.textContent,'未保存，请重试');assert.equal(calls.messages.length,0);assert.equal(calls.draws,0);
});

test('an unchanged original-stage draft avoids persistence and does not report a new save',async()=>{
 const {context,calls,editors,before}=harness();
 const saved=await context.saveOriginalStage('one');
 assert.equal(saved,context.db.batches[0]);assert.equal(calls.writes.length,0);assert.equal(editors[0].dataset.originalUnsaved,'false');assert.equal(calls.messages.length,0);assert.deepEqual(context.db.batches,before);
});

test('typing while an original-stage save is pending preserves the newer draft instead of clearing or redrawing it',async()=>{
 let finishPersist;const pendingWrite=new Promise(resolve=>{finishPersist=resolve});
 const {context,calls,editors}=harness({duringPersist:()=>pendingWrite});
 editors[1].dataset.originalUnsaved='false';editors[0].fields.requirement.value='Snapshot being saved';
 const saving=context.saveOriginalStage('one');assert.equal(calls.writes.length,1);assert.equal(editors[0].fields.status.textContent,'正在保存…');
 editors[0].fields.requirement.value='Newer text typed while saving';finishPersist();
 const saved=await saving;
 assert.equal(saved.originalRequirement,'Snapshot being saved');assert.equal(calls.writes[0].record.originalRequirement,'Snapshot being saved');
 assert.equal(editors[0].fields.requirement.value,'Newer text typed while saving');assert.equal(editors[0].dataset.originalUnsaved,'true');assert.equal(calls.draws,0);
 assert.equal(editors[0].fields.status.textContent,'本次版本已保存，新修改尚未保存');assert.deepEqual(calls.messages,['本次版本已保存，请继续保存新修改']);
});
