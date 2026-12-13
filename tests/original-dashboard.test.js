import test from 'node:test';
import assert from 'node:assert/strict';
import {overviewPanel} from '../src/dashboard.js';
import {summaryTypes} from '../src/analysis-summary.js';
import {completionRequest} from '../src/completion-progress.js';

function data({source='A 需要4张原图；B需要6张原图。',pending=false}={}){
 const folders=[{name:'A'},{name:'B'}],counts={原图:16,场景图:15,品种选择图:3,尺寸图:1,花语图:1,字体选择图:1};
 const analysis={mode:'separated-demands',imageBasis:'shared-template',folderCount:2,folders,groups:[],imageTemplate:{types:Object.fromEntries(summaryTypes.map(type=>[type,{planned:counts[type]||0}])),plannedTotal:37,otherImageCount:0,sourceUrl:'https://drive.google.com/drive/folders/template'},originalSource:pending?'older source':source,originalRequirements:source?[{name:'A',count:4,notes:'保留文案与构图要求'},{name:'B',count:6,notes:''}]:[]};
 const b={id:'batch',name:'12.13.26',doc:'https://docs.google.com/document/d/names/edit',date:'2026-12-13',saveAddress:'https://drive.google.com/drive/folders/output',originalRequirement:source,sourceSummary:{analysis,originalRequirement:source}};
 return {batches:[b],products:[],tasks:[]};
}
test('original stage follows naming folders and precedes the other image types without duplicate original plans',()=>{
 const html=overviewPanel(data());
 assert.ok(html.indexOf('class="folder-links"')<html.indexOf('data-original-stage'));
 assert.ok(html.indexOf('data-original-stage')<html.indexOf('<h3>图片需求</h3>'));
 assert.equal((html.match(/data-original-group /g)||[]).length,2);
 assert.equal((html.match(/data-type="原图"/g)||[]).length,2);
 assert.equal((html.match(/data-type="场景图"/g)||[]).length,2);
 const images=html.slice(html.indexOf('<h3>图片需求</h3>'));
 assert.doesNotMatch(images,/<td>原图<\/td>|data-type="原图"/);
 assert.match(html,/data-type="原图"[^>]*value="4"/);
 assert.match(html,/data-type="原图"[^>]*value="6"/);
 assert.match(html,/52 张计划/);
 assert.match(html,/模板每份 21 张 · 本批次 42 张计划/);
 assert.match(html,/保留文案与构图要求/);
});

test('pending original analysis stays separate and request text is escaped',()=>{
 const records=data({source:'<img src=x onerror=alert(1)>\n每个文件夹原图5张',pending:true});
 const html=overviewPanel(records);
 assert.match(html,/原图制作需求待分析/);
 assert.match(html,/&lt;img src=x onerror=alert\(1\)&gt;/);
 assert.doesNotMatch(html,/<img src=x/);
 assert.match(html,/42 张计划/);
 const original=html.slice(html.indexOf('data-original-stage'),html.indexOf('<h3>图片需求</h3>'));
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
