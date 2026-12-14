import test from 'node:test';
import assert from 'node:assert/strict';
import {overviewPanel} from '../src/dashboard.js';
import {completionRequest} from '../src/completion-progress.js';
import {summaryTypes} from '../src/analysis-summary.js';

function records(){
 const folders=[{name:'A'},{name:'B'}];
 const batch={id:'b',name:'12.13.26',date:'2026-12-13',doc:'https://docs.google.com/document/d/names/edit',saveAddress:'https://drive.google.com/drive/folders/output',sourceSummary:{analysis:{mode:'separated-demands',imageBasis:'document-plan',folderCount:2,folders,groups:[{name:'A',types:{原图:{planned:2}}},{name:'B',types:{原图:{planned:1}}}]}}};
 return {batches:[batch],products:[{id:'p',batch:'b'}],tasks:[{product:'p',planned:3,done:99}]};
}
function withScan(data){
 const batch=data.batches[0],request=completionRequest(batch);
 const counts=extra=>Object.fromEntries(summaryTypes.map(type=>[type,extra[type]||0]));
 batch.sourceSummary.completionScan={version:1,complete:true,signature:request.signature,destinationKey:request.destination.key,scannedAt:'2026-12-13T09:00:00Z',folders:{'name:A':{name:'A',folderId:'a',counts:counts({原图:3,场景图:1}),total:4,otherImageCount:2,missing:false},'name:B':{name:'B',folderId:'',counts:counts({}),total:0,otherImageCount:0,missing:true}}};
 return data;
}

test('completion table shows unscanned cells and the destination refresh control without inventing zeros',()=>{
 const html=overviewPanel(records());
 assert.equal((html.match(/<th>完成进度<\/th>/g)||[]).length,2);
 assert.equal((html.match(/>待统计<\/span>/g)||[]).length,32);
 assert.match(html,/data-action="scan-completion" data-id="b"/);
 assert.match(html,/data-completion-status="b"><\/p>/);
 assert.doesNotMatch(html,/data-completion-count=/);
});

test('verified output counts replace task totals and show capped per-type progress, unknowns and missing folders',()=>{
 const html=overviewPanel(withScan(records()));
 assert.match(html,/已完成 4\/3/);
 assert.doesNotMatch(html,/已完成 103\/3|已完成 99\/3/);
 assert.match(html,/data-completion-count="原图">3 \/ 2<\/span><span class="muted"> · 100%/);
 assert.match(html,/data-completion-count="场景图">1 \/ 0<\/span><span class="muted"> · 未设需求/);
 assert.match(html,/data-completion-count="原图">0 \/ 1<\/span>/);
 assert.match(html,/保存地址中尚无此文件夹，完成数量为 0/);
 assert.match(html,/2 张其他 \/ 未识别图片，未计入以上完成进度/);
 assert.match(html,/完成进度来自文件保存地址；统计于/);
 assert.doesNotMatch(html,/150%/);
});

test('scanning disables plan edits and stale destinations return to pending cells',()=>{
 const data=withScan(records());
 let html=overviewPanel(data,{},{},{b:{running:true,message:'已读取 1 / 2 个文件夹'}});
 assert.match(html,/data-action="scan-completion" data-id="b" disabled/);
 assert.equal((html.match(/data-plan-input[^>]* disabled/g)||[]).length,32);
 assert.match(html,/data-completion-status="b">已读取 1 \/ 2 个文件夹/);
 data.batches[0].saveAddress='https://drive.google.com/drive/folders/new-output';
 html=overviewPanel(data);
 assert.equal((html.match(/>待统计<\/span>/g)||[]).length,32);
 assert.doesNotMatch(html,/data-completion-count=|统计于/);
});
