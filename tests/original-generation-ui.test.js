import test from 'node:test';
import assert from 'node:assert/strict';
import {overviewPanel,originalProductionPanel} from '../src/dashboard.js';
import {originalGenerationRequest} from '../src/original-generation.js';
import {toRow,toDb,emptyTables,validate} from '../src/data.js';
const target='https://chatgpt.com/c/11111111-2222-3333-4444-555555555555';
function records(){const name='British Shorthair（英国短毛猫） -蜡烛';return {batches:[{id:'b',name:'Batch',doc:'https://docs.google.com/document/d/requirements/edit',date:'2026-12-13',saveAddress:'https://drive.google.com/drive/folders/output',sourceSummary:{originalTemplateUrl:'https://drive.google.com/drive/folders/template',originalGenerationTarget:target,analysis:{mode:'separated-demands',imageBasis:'none',folders:[{name}],groups:[]},folderCreations:{['name:'+name]:{name,id:'child',parentId:'output',provider:'drive',state:'created',destinationKey:'drive:output',url:'https://drive.google.com/drive/folders/child'}}}}],products:[],tasks:[]}}
test('original generation offers a one-image pilot and batch handoff only for verified configuration',()=>{const db=records();let html=originalProductionPanel(db.batches[0],'name:'+db.batches[0].sourceSummary.analysis.folders[0].name);assert.match(html,/data-action="generate-originals-pilot" data-id="b" data-folder-key="[^"]+" >先试做1张/);assert.match(html,/data-action="generate-originals-all" data-id="b" >制作全部品种/);assert.match(html,/href="https:\/\/chatgpt.com\/c\/11111111-2222-3333-4444-555555555555"/);delete db.batches[0].sourceSummary.folderCreations;html=originalProductionPanel(db.batches[0],'name:'+db.batches[0].sourceSummary.analysis.folders[0].name);assert.match(html,/data-action="generate-originals-all" data-id="b" disabled/);assert.match(html,/先确认创建/)});
test('sent command cannot be mistaken for completion or started again through the batch button',()=>{const db=records(),batch=db.batches[0],request=originalGenerationRequest(batch,{scope:'all'});batch.sourceSummary.originalGenerationJobs=[{id:'job',scope:'all',signature:request.signature,state:'sent'}];const html=originalProductionPanel(batch,'name:'+batch.sourceSummary.analysis.folders[0].name);assert.match(html,/data-action="generate-originals-all" data-id="b" disabled/);assert.match(html,/data-action="resume-originals"/);assert.match(html,/实际生成和上传数量以完成进度为准/);assert.match(html,/data-original-quantity>0/);assert.match(overviewPanel(db),/已完成 0\/0/)});
test('template and production chat settings persist privately without losing folder records',()=>{const original=records().batches[0];original.originalTemplateUrl=original.sourceSummary.originalTemplateUrl;original.originalGenerationTarget=target;validate('batch',original);const raw=emptyTables();raw.batches=[toRow('batch',original)];const stored=toDb(raw).batches[0];assert.equal(stored.originalTemplateUrl,original.originalTemplateUrl);assert.equal(stored.originalGenerationTarget,target);assert.deepEqual(stored.sourceSummary.folderCreations,original.sourceSummary.folderCreations);assert.throws(()=>validate('batch',{...original,originalTemplateUrl:'https://example.com/folder'}),/Google Drive/);assert.throws(()=>validate('batch',{...original,originalGenerationTarget:'https://example.com/chat'}),/ChatGPT/)});

test('a sent pilot disables only that selected folder while all-breed production remains a separate action',()=>{
 const batch=records().batches[0],first=batch.sourceSummary.analysis.folders[0].name,second='Golden Retriever（金毛寻回犬） -蜡烛';
 batch.sourceSummary.analysis.folders.push({name:second});
 batch.sourceSummary.folderCreations['name:'+second]={name:second,id:'second-child',parentId:'output',provider:'drive',state:'created',destinationKey:'drive:output',url:'https://drive.google.com/drive/folders/second-child'};
 const selected=originalGenerationRequest(batch,{scope:'pilot',folderKey:'name:'+second});assert.equal(selected.items[0].name,second);assert.equal(selected.items.length,1);
 batch.sourceSummary.originalGenerationJobs=[{id:'pilot-second',scope:'pilot',signature:selected.signature,state:'sent'}];
 const firstPanel=originalProductionPanel(batch,'name:'+first),secondPanel=originalProductionPanel(batch,'name:'+second);
 assert.match(firstPanel,/data-action="generate-originals-pilot"[^>]+data-folder-key="[^"]+" >先试做1张/);
 assert.match(secondPanel,/data-action="generate-originals-pilot"[^>]+data-folder-key="[^"]+" disabled>先试做1张/);
 assert.match(secondPanel,/data-action="generate-originals-all" data-id="b" >制作全部品种/);
 assert.equal(originalGenerationRequest(batch,{scope:'all'}).items.length,2);
});
