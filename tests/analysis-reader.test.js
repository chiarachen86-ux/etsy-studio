import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../extension/analysis-reader.js',import.meta.url),'utf8');
const doc='https://docs.google.com/document/d/current/edit';
function message(role,text,{legacy=false,tables=[]}={}){return {innerText:text,getAttribute:k=>k===(legacy?'data-message-author-role':'data-turn')?role:null,querySelector:()=>null,querySelectorAll:s=>s==='table'?tables:[]}}
function read(messages,{legacy=false,stop=[]}={}){return vm.runInNewContext(source,{document:{querySelectorAll:s=>s.startsWith('[data-turn')?messages:s.startsWith('button')?stop:[]},Node:{DOCUMENT_POSITION_FOLLOWING:4}})}
test('reads completed modern conversation turns and ignores hidden stop controls',()=>{const result=read([message('user',doc),message('assistant','文件夹总数：0 个')],{stop:[{hidden:true,getClientRects:()=>[]}]});assert.equal(result.pending,false);assert.equal(result.latestText,'文件夹总数：0 个');assert.ok(result.userLinks.includes(doc))});
test('does not reuse an older reply while the latest request is unanswered or streaming',()=>{assert.equal(read([message('user',doc),message('assistant','old'),message('user','重新分析')]).pending,true);assert.equal(read([message('user',doc),message('assistant','partial')],{stop:[{getClientRects:()=>[{}]}]}).pending,true)});
test('legacy message roles and URL-less followups still bind to the source document',()=>{const result=read([message('user',doc,{legacy:true}),message('assistant','old',{legacy:true}),message('user','修改输出',{legacy:true}),message('assistant','latest',{legacy:true})],{legacy:true});assert.equal(result.latestText,'latest');assert.ok(result.userLinks.includes(doc));assert.match(result.text,/old\nlatest/)});
test('a conversation that has not loaded reports a loading error instead of endless generation',()=>{assert.match(read([]).error,/尚未加载/)});

test('reads speaker-heading layouts when role attributes are absent',()=>{const user=message(null,doc),assistant=message(null,'文件夹总数：0 个');const m1={textContent:'你说：你',parentElement:user},m2={textContent:'ChatGPT 说：ChatGPT',parentElement:assistant};user.contains=x=>x===m1;assistant.contains=x=>x===m2;const body={contains:()=>true};user.parentElement=body;assistant.parentElement=body;const result=vm.runInNewContext(source,{document:{body,querySelectorAll:s=>s.startsWith('h1')?[m1,m2]:[]},Node:{DOCUMENT_POSITION_FOLLOWING:4}});assert.equal(result.pending,false);assert.equal(result.latestText,'文件夹总数：0 个');assert.ok(result.userLinks.includes(doc))});
