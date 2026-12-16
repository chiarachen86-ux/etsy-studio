import test from 'node:test';
import assert from 'node:assert/strict';
import {overviewPanel,originalProductionPanel} from '../src/dashboard.js';
import {summaryTypes} from '../src/analysis-summary.js';
import {completionRequest} from '../src/completion-progress.js';

function data({source='A 需要4张原图；B需要6张原图。',pending=false}={}){
 const folders=[{name:'A'},{name:'B'}],counts={原图:16,场景图:15,品种选择图:3,尺寸图:1,花语图:1,字体选择图:1};
 const analysis={mode:'separated-demands',imageBasis:'shared-template',folderCount:2,folders,groups:[],imageTemplate:{types:Object.fromEntries(summaryTypes.map(type=>[type,{planned:counts[type]||0}])),plannedTotal:37,otherImageCount:0,sourceUrl:'https://drive.google.com/drive/folders/template'},originalSource:pending?'older source':source,originalRequirements:source?[{name:'A',count:4,notes:'保留文案与构图要求'},{name:'B',count:6,notes:''}]:[]};
 const b={id:'batch',name:'12.13.26',doc:'https://docs.google.com/document/d/names/edit',date:'2026-12-13',saveAddress:'https://drive.google.com/drive/folders/output',originalRequirement:source,sourceSummary:{analysis,originalRequirement:source}};
 return {batches:[b],products:[],tasks:[]};
}
test('original production opens from one action in the first folder table without an inline editor',()=>{
 const html=overviewPanel(data());
 assert.doesNotMatch(html,/data-original-stage|data-original-editor|generate-originals-pilot/);
 assert.equal((html.match(/<th>内容操作<\/th>/g)||[]).length,2);
 assert.equal((html.match(/data-action="open-original-production"/g)||[]).length,1);
 assert.match(html,/data-action="open-original-production" data-id="batch" data-folder-key="name:A"/);
 assert.doesNotMatch(html,/data-action="open-original-production" data-id="batch" data-folder-key="name:B"/);
 assert.doesNotMatch(html,/data-original-group /);
 assert.equal((html.match(/data-plan-editor /g)||[]).length,2);
 assert.equal((html.match(/data-type="原图"/g)||[]).length,2);
 assert.equal((html.match(/data-type="场景图"/g)||[]).length,2);
 const images=html.slice(html.indexOf('<h3>图片需求</h3>'));
 assert.equal((images.match(/data-type="原图"/g)||[]).length,2);
 assert.match(html,/data-type="原图"[^>]*value="4"/);
 assert.match(html,/data-type="原图"[^>]*value="6"/);
 assert.match(html,/52 张计划/);
 assert.match(html,/本批次 52 张计划（含原图）/);
 assert.match(html,/保留文案与构图要求/);
});

test('pending original analysis stays beside merged counts and request text is escaped',()=>{
 const records=data({source:'<img src=x onerror=alert(1)>\n每个文件夹原图5张',pending:true});
 const html=overviewPanel(records);
 assert.match(html,/原图制作需求待分析/);
 const panel=originalProductionPanel(records.batches[0],'name:A');
 assert.match(panel,/&lt;img src=x onerror=alert\(1\)&gt;/);
 assert.doesNotMatch(panel,/<img src=x/);
 assert.doesNotMatch(html,/<img src=x/);
 assert.match(html,/42 张计划/);
 const original=html.slice(html.indexOf('<h3>图片需求</h3>'));
 assert.equal((original.match(/data-type="原图"[^>]*value="0"/g)||[]).length,2);
});

test('legacy shared template originals retain their own completion cells and old requirement numbers',()=>{
 const records=data({source:''}),b=records.batches[0],request=completionRequest(b);
 const counts=Object.fromEntries(summaryTypes.map(type=>[type,type==='原图'?8:0]));
 b.sourceSummary.completionScan={version:1,complete:true,signature:request.signature,destinationKey:request.destination.key,scannedAt:'2026-12-13T09:00:00Z',folders:Object.fromEntries(request.folders.map(f=>[f.key,{name:f.name,folderId:f.name,counts,total:8,otherImageCount:0}]))};
 const html=overviewPanel(records,{},{},{batch:{running:true}});
 assert.match(html,/74 张计划/);
 assert.equal((html.match(/data-type="原图"[^>]*value="16"[^>]*disabled/g)||[]).length,2);
 assert.equal((html.match(/data-completion-count="原图">8 \/ 16<\/span>/g)||[]).length,2);
});

test('the opened panel shows only the selected folder quantity and its bound completion progress',()=>{
 const records=data(),batch=records.batches[0];batch.sourceSummary.folderNameOverrides={'name:B':'B（品种乙）'};
 const request=completionRequest(batch),counts=quantity=>Object.fromEntries(summaryTypes.map(type=>[type,type==='原图'?quantity:0]));
 batch.sourceSummary.completionScan={version:1,complete:true,signature:request.signature,destinationKey:request.destination.key,scannedAt:'2026-12-13T09:00:00Z',folders:Object.fromEntries(request.folders.map((folder,index)=>[folder.key,{name:folder.name,folderId:'folder-'+index,counts:counts(index?2:4),total:index?2:4,otherImageCount:0,missing:false}]))};
 const before=structuredClone(batch),html=originalProductionPanel(batch,'name:B');
 assert.match(html,/<h4 data-original-folder-label>B（品种乙）<\/h4>/);
 assert.match(html,/data-original-quantity>6<\/strong>/);
 assert.match(html,/data-original-progress><span data-completion-count="原图">2 \/ 6<\/span><span class="muted"> · 33%/);
 assert.doesNotMatch(html,/data-original-quantity>4<\/strong>|data-completion-count="原图">4 \/ 4/);
 assert.match(html,/data-action="generate-originals-pilot" data-id="batch" data-folder-key="name:B"/);
 assert.match(html,/本批次所有品种共用/);assert.match(html,/制作全部品种/);
 assert.deepEqual(batch,before);
});

test('an invalid or ambiguous panel key never silently selects the first folder',()=>{
 const batch=data().batches[0];
 for(const key of [undefined,'','name:Deleted','name:Other'])assert.throws(()=>originalProductionPanel(batch,key),/文件夹已变化/);
 batch.sourceSummary.analysis.folders.push({name:'A'});
 assert.throws(()=>originalProductionPanel(batch,'name:A'),/文件夹已变化/);
});

function mergedCards(html){
 return [...html.slice(html.indexOf('<h3>图片需求</h3>')).matchAll(/<section class="folder-group"[^>]*>[\s\S]*?<\/section>/g)].map(match=>match[0]);
}
function countRows(card){
 const body=card.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1];assert.ok(body);
 return [...body.matchAll(/<tr><td>([^<]+)<\/td><td>([\s\S]*?)<\/td><td>[\s\S]*?<\/td><td>[\s\S]*?<\/td><\/tr>/g)].map(match=>({type:match[1],cell:match[2],value:Number(match[2].match(/value="(\d+)"/)?.[1]??match[2])}));
}

test('inventory plus explicit originals displays and sorts the original production plan instead of its source inventory',()=>{
 const records=data(),analysis=records.batches[0].sourceSummary.analysis;
 analysis.imageBasis='folder-count';analysis.groups=[{name:'A',types:{原图:{existing:9},场景图:{existing:7}},existingTotal:16},{name:'B',types:{原图:{existing:12},场景图:{existing:11}},existingTotal:23}];analysis.existingTotal=39;
 const html=overviewPanel(records),cards=mergedCards(html);assert.equal(cards.length,2);
 for(const [index,planned] of [4,6].entries()){
  const rows=countRows(cards[index]),original=rows.find(row=>row.type==='原图');
  assert.equal(original.value,planned);assert.match(original.cell,/data-plan-input/);assert.equal((cards[index].match(/data-plan-input/g)||[]).length,1);
  assert.equal(rows.find(row=>row.type==='场景图').value,index?11:7);assert.doesNotMatch(rows.find(row=>row.type==='场景图').cell,/input/);
  assert.deepEqual(rows.slice(0,2).map(row=>row.type),['场景图','原图']);
 }
 assert.match(html,/10 张计划/);assert.match(html,/来源图片总数 39/);assert.doesNotMatch(html,/data-type="原图"[^>]*value="(?:9|12)"/);
 assert.match(html,/保留文案与构图要求/);
});

test('original-only requirements keep just original quantities editable in each merged table',()=>{
 const records=data(),batch=records.batches[0];batch.sourceSummary.analysis.imageBasis='none';batch.sourceSummary.analysis.groups=[];
 let html=overviewPanel(records),cards=mergedCards(html);assert.equal(cards.length,2);assert.match(html,/10 张计划/);
 for(const [index,value] of [4,6].entries()){
  const rows=countRows(cards[index]);assert.equal(rows.length,summaryTypes.length);assert.equal(rows[0].type,'原图');assert.equal(rows[0].value,value);
  assert.equal((cards[index].match(/data-plan-input/g)||[]).length,1);assert.match(rows[0].cell,/data-type="原图"/);
  for(const row of rows.slice(1)){assert.doesNotMatch(row.cell,/input/);assert.equal(row.value,0)}
 }
 batch.sourceSummary.folderPlanOverrides={'name:A':{原图:8}};
 html=overviewPanel(records);cards=mergedCards(html);assert.equal(countRows(cards[0]).find(row=>row.type==='原图').value,8);assert.match(html,/14 张计划/);
 assert.doesNotMatch(html,/data-action="generate-originals-pilot"|data-original-editor/);
 const panel=originalProductionPanel(batch,'name:A');assert.equal((panel.match(/data-action="generate-originals-pilot"/g)||[]).length,1);assert.equal((panel.match(/data-original-editor/g)||[]).length,1);
});

test('merged shared-template rows are descending and their unique quantities equal the overview plan once',()=>{
 const html=overviewPanel(data()),cards=mergedCards(html);let summed=0;
 assert.equal(cards.length,2);
 for(const card of cards){
  const rows=countRows(card),values=rows.map(row=>row.value);
  assert.equal(rows.length,summaryTypes.length);assert.equal(rows.filter(row=>row.type==='原图').length,1);assert.equal(new Set(rows.map(row=>row.type)).size,summaryTypes.length);
  assert.deepEqual(values,[...values].sort((a,b)=>b-a));assert.deepEqual(rows.slice(0,3).map(row=>row.type),['场景图','原图','品种选择图']);
  summed+=values.reduce((sum,value)=>sum+value,0);
 }
 assert.equal(summed,52);assert.match(html,/52 张计划/);assert.match(html,/本批次 52 张计划（含原图）/);assert.doesNotMatch(html,/74 张计划|data-original-group/);
});

test('original copy uses the current batch folder and selected quantity',()=>{
 const batch=data().batches[0];
 const prompt=()=>originalProductionPanel(batch,'name:A').split('data-original-instruction')[1].split('</textarea>')[0];
 assert.ok(prompt().includes('自动上传至{'+batch.saveAddress+'}'));
 for(const id of ['firstFolder1234','secondFolder5678']){
  batch.doc='https://drive.google.com/drive/folders/'+id;
  batch.sourceSummary.folderPlanOverrides={'name:A':{原图:16}};
  assert.ok(prompt().includes('帮我制作新的{16}张原图。生成完成后，自动上传至{'+batch.doc+'}中对应的文件夹内。上传完成后核对文件数量，并反馈实际上传结果。'));
 }
 batch.doc='';
 batch.saveAddress='';
 assert.match(originalProductionPanel(batch,'name:A'),/data-action="copy-original-prompt" disabled/);
});
