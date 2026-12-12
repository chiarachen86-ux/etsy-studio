import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAnalysis,fixedSummaryPayload} from '../src/analysis-summary.js';
import {overviewPanel} from '../src/dashboard.js';
const doc='https://docs.google.com/document/d/example/edit';
function fixture(){return {userLinks:[doc+'?tab=t.0'],text:'原文档没有明确规定出图数量，以下为建议配置。',tables:[
 {heading:'产品品类及文件夹',rows:[['序号','产品品类','文案数量','文件夹'],['1','A','10条','已存在'],['2','B','10条','已存在']],links:[{row:1,column:3,url:'https://drive.google.com/drive/folders/folder-a'},{row:2,column:3,url:'https://drive.google.com/drive/folders/folder-b'}]},
 {heading:'图片制作需求',rows:[['图片类型','每个品类','2个品类合计'],['原图','10张','20张'],['单个产品场景图','8张','16张'],['2个产品场景图','4张','8张'],['植物选择图','1张','2张'],['合计','23张','46张']]},
 {heading:'现有图片检查结果',rows:[['图片类型','A','B'],['原图','10','🔴 7'],['场景图','12','12'],['植物选择图','1','0'],['合计','23','19']]}
 ]}}
test('separates plans and existing files, aggregates scene variants and preserves unknowns',()=>{const a=parseAnalysis(fixture(),doc);assert.equal(a.folderCount,2);assert.equal(a.folders[1].name,'B');assert.equal(a.types['原图'].planned,20);assert.equal(a.types['原图'].existing,17);assert.equal(a.types['场景图'].planned,24);assert.equal(a.types['场景图'].existing,24);assert.equal(a.types['品种选择图'].planned,null);assert.equal(a.plannedTotal,46);assert.equal(a.existingTotal,42);assert.equal(a.warnings.length,1)});
test('does not import another document or an unfinished/unstructured response',()=>{assert.throws(()=>parseAnalysis(fixture(),doc.replace('example','other')),/不一致/);assert.throws(()=>parseAnalysis({...fixture(),pending:true},doc),/仍在分析/);assert.throws(()=>parseAnalysis({userLinks:[doc],tables:[]},doc),/没有可识别/)});
test('overview nests metrics in batch panel and never treats existing files as completed tasks',()=>{const a=parseAnalysis(fixture(),doc),html=overviewPanel({batches:[{id:'b',name:'12.12.26',doc,date:'2026-12-12',sourceSummary:{analysis:a}}],products:[],tasks:[]});assert.ok(html.indexOf('最近生产批次')<html.indexOf('生产批次</div>'));assert.match(html,/已有文件/);assert.match(html,/已完成 0\/46/);assert.match(html,/未注明/);assert.match(html,/2 个文件夹/)});

test('latest fixed summary overrides older counts for the same document without double counting',()=>{const f=fixture();f.tables.push({heading:'最终汇总',rows:[['统计项','数量'],['文件夹数','2个'],['原图','18张'],['场景图','24张'],['品种选择图','0张']]});const a=parseAnalysis(f,doc);assert.equal(a.types['原图'].existing,18);assert.equal(a.types['场景图'].existing,24);assert.equal(a.types['品种选择图'].existing,0);assert.equal(a.types['原图'].planned,20)});
test('reads the fixed horizontal eight-item summary including confirmed zero breeds',()=>{const f=fixture();f.tables.push({heading:'',rows:[['文件夹数','原图','场景图','花语图','植物选择图','尺寸图','字体选择图','品种选择图'],['4','37','60','4','4','4','4','0']]});const a=parseAnalysis(f,doc);assert.equal(a.folderCount,4);assert.equal(a.types['原图'].existing,37);assert.equal(a.types['品种选择图'].existing,0);assert.equal(a.types['植物选择图'].existing,4);assert.equal(a.types['原图'].planned,null);assert.equal(a.existingTotal,null)});

test('paste fallback requires all eight known headers and numeric values',()=>{const text='文件夹数\t原图\t场景图\t花语图\t植物选择图\t尺寸图\t字体选择图\t品种选择图\n4\t37\t60\t4\t4\t4\t4\t0';const a=parseAnalysis(fixedSummaryPayload(text,doc),doc);assert.equal(a.types['原图'].existing,37);assert.equal(a.types['品种选择图'].existing,0);assert.throws(()=>fixedSummaryPayload(text.replace('37','未注明'),doc),/非负整数/);assert.throws(()=>fixedSummaryPayload(text.replace('原图','别的字段'),doc),/表头/)});
