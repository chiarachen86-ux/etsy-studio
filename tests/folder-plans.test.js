import test from 'node:test';
import assert from 'node:assert/strict';
import {saveFolderPlans,saveFolderPlanCount,folderPlans,planTotal} from '../src/folder-plans.js';
import {summaryTypes} from '../src/analysis-summary.js';
import {overviewPanel} from '../src/dashboard.js';
const a={name:'A',url:'https://drive.google.com/drive/folders/a',types:{原图:{planned:2}}},b={name:'B',types:{原图:{planned:3}}};
const summary={saveAddress:'/output',analysis:{mode:'document-plan',folderCount:2,groups:[a,b],folders:[a,b]}};
const counts=()=>Object.fromEntries(summaryTypes.map(type=>[type,type==='场景图'?6:0]));
test('manual folder quantities survive later sync and update overview totals without affecting another folder',()=>{let s=saveFolderPlans(summary,'drive:a',counts());assert.equal(planTotal(s),9);assert.equal(folderPlans(s,a).原图.planned,0);assert.equal(folderPlans(s,b).原图.planned,3);assert.equal(s.saveAddress,'/output');s={...s,analysis:{...s.analysis,groups:[{...a,types:{原图:{planned:90}}},b]}};assert.equal(planTotal(s),9);const html=overviewPanel({batches:[{id:'batch',name:'B',date:'2026-12-13',sourceSummary:s}],products:[],tasks:[]});assert.match(html,/9 张计划/);assert.doesNotMatch(html,/确认数量|修改数量/);assert.match(html,/data-plan-input/)});
test('zero and positive whole numbers accepted; invalid counts and missing folders rejected atomically',()=>{for(const invalid of ['',-1,1.5,'no',Infinity,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>saveFolderPlans(summary,'drive:a',{...counts(),原图:invalid}),/非负整数/);assert.throws(()=>saveFolderPlans(summary,'missing',counts()),/文件夹已变化/);assert.equal(summary.folderPlanOverrides,undefined)});
test('manual quantities match by original name after Drive link discovery and never copy inventory',()=>{const legacy={analysis:{groups:[{name:'A',types:{原图:{existing:37,planned:10}}}]}};assert.equal(folderPlans(legacy,legacy.analysis.groups[0]).原图.planned,0);const s=saveFolderPlans(legacy,'name:A',counts());assert.equal(folderPlans(s,a).场景图.planned,6)});

test('editing one cell preserves synchronization of unedited categories and other manual cells',()=>{let s=saveFolderPlanCount(summary,'drive:a','场景图','4');s=saveFolderPlanCount(s,'drive:a','首图',1);s={...s,analysis:{...s.analysis,groups:[{...a,types:{原图:{planned:9},场景图:{planned:99}}},b]}};assert.equal(folderPlans(s,s.analysis.groups[0]).原图.planned,9);assert.equal(folderPlans(s,a).场景图.planned,4);assert.equal(folderPlans(s,a).首图.planned,1);assert.equal(planTotal(s),17);assert.throws(()=>saveFolderPlanCount(s,'drive:a','原图',''),/非负整数/)});
