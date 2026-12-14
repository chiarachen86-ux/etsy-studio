import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {batchAddressState} from '../src/batch-address.js';
import {getImageRequirement} from '../src/demand-model.js';
import {batchDateName} from '../src/batch-source.js';

const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
function between(start,end){const first=source.indexOf(start),last=source.indexOf(end,first+start.length);assert.ok(first>=0&&last>first,'application form boundaries must exist');return source.slice(first,last)}
const field=between('function field(','function openForm(');
const forms=between('function batchFields(','function batchDraft(');
const root='https://drive.google.com/drive/folders/root-one',nextRoot='https://drive.google.com/drive/folders/root-two';
const output='https://drive.google.com/drive/folders/independent-output',template='https://drive.google.com/drive/folders/independent-template';

function node(value=''){
 const listeners=new Map(),wrapper={hidden:false};
 return {value,hidden:false,disabled:false,required:false,readOnly:false,previousElementSibling:{textContent:''},wrapper,
  closest:()=>wrapper,addEventListener:(event,listener)=>listeners.set(event,listener),
  input(value){this.value=value;listeners.get('input')?.({target:this})}
 };
}
function harness(record,defaults={}){
 const nodes={},messages=[];
 const context=vm.createContext({batchAddressState,getImageRequirement,batchDateName,today:()=> '2026-12-14',sourceScan:{old:true},renderBridgeState:()=>{},msg:message=>messages.push(message),$:selector=>nodes[selector]??null,document:{querySelectorAll:()=>[]},esc:value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]))});
 vm.runInContext(field+'\n'+forms,context);
 const html=context.batchFields(record,defaults),values=record||defaults,address=batchAddressState(values,record);
 nodes['#field-name']=node(record?.name||batchDateName(values.date||'2026-12-14'));
 nodes['#field-date']=node(values.date||'2026-12-14');nodes['#field-doc']=node(values.doc||'');nodes['#field-saveAddress']=node(address.saveAddress);
 nodes['#linked-saveAddress']={hidden:/id="linked-saveAddress" hidden/.test(html)};
 nodes['#sharedAddressHint']={hidden:/id="sharedAddressHint" hidden/.test(html)};
 const image=getImageRequirement(values);
 nodes['#field-imageKind']=node(image.url?(image.usage==='shared-template'?'folder-template':image.kind):'none');nodes['#field-imageUrl']=node(image.url||'');
 return {context,nodes,html,messages,setup:()=>context.setupBatchForm(record)};
}

test('a new Drive-root batch has one visible shared link and no original-image controls in the modal',()=>{
 const {html,nodes,setup}=harness(null,{doc:root});setup();
 assert.match(html,/name="doc" type="url"/);assert.match(html,/id="linked-saveAddress" hidden/);
 assert.doesNotMatch(html,/name="originalRequirement"|name="originalTemplateUrl"|name="originalGenerationTarget"|data-original-requirement|data-original-template/);
 assert.equal(nodes['#field-doc'].value,root);assert.equal(nodes['#field-saveAddress'].value,root);assert.equal(nodes['#linked-saveAddress'].hidden,true);assert.equal(nodes['#sharedAddressHint'].hidden,false);
 assert.equal(nodes['#field-name'].readOnly,true);assert.equal(nodes['#field-imageUrl'].disabled,true);
});

test('typing or changing a new shared root updates the submitted hidden address',()=>{
 const {nodes,setup}=harness(null);setup();
 assert.equal(nodes['#linked-saveAddress'].hidden,true);
 nodes['#field-doc'].input(root);assert.equal(nodes['#field-saveAddress'].value,root);assert.equal(nodes['#sharedAddressHint'].hidden,false);
 nodes['#field-doc'].input(nextRoot);assert.equal(nodes['#field-saveAddress'].value,nextRoot);assert.equal(nodes['#linked-saveAddress'].hidden,true);
 assert.equal(nodes['#field-saveAddress'].disabled,false);
});

test('an existing shared root follows source edits despite different Google Drive URL forms',()=>{
 const previous={id:'batch',doc:'https://drive.google.com/drive/u/0/folders/root-one?usp=sharing',saveAddress:root,originalTemplateUrl:root+'?resourcekey=fake-key'};
 const {nodes,setup}=harness(previous);setup();nodes['#field-doc'].input(nextRoot);
 assert.equal(nodes['#field-saveAddress'].value,nextRoot);assert.equal(nodes['#linked-saveAddress'].hidden,true);assert.equal(nodes['#sharedAddressHint'].hidden,false);
 assert.equal(previous.saveAddress,root);assert.equal(previous.originalTemplateUrl,root+'?resourcekey=fake-key');
});

test('existing independent output settings stay visible and do not follow source edits',()=>{
 const previous={id:'batch',doc:root,saveAddress:output,originalTemplateUrl:template};
 const {html,nodes,setup}=harness(previous);setup();
 assert.match(html,/id="linked-saveAddress">/);assert.equal(nodes['#linked-saveAddress'].hidden,false);assert.equal(nodes['#sharedAddressHint'].hidden,true);
 nodes['#field-doc'].input(nextRoot);
 assert.equal(nodes['#field-saveAddress'].value,output);assert.equal(nodes['#linked-saveAddress'].hidden,false);assert.equal(nodes['#sharedAddressHint'].hidden,true);
 assert.doesNotMatch(html,/name="originalTemplateUrl"/);
});

test('a Docs source retains the separate output address rather than copying the document into it',()=>{
 const previous={id:'batch',doc:'https://docs.google.com/document/d/fake-document/edit',saveAddress:output,originalTemplateUrl:template};
 const {nodes,setup}=harness(previous);setup();
 assert.equal(nodes['#linked-saveAddress'].hidden,false);assert.equal(nodes['#field-saveAddress'].value,output);assert.equal(nodes['#sharedAddressHint'].hidden,true);
 nodes['#field-doc'].input('https://docs.google.com/document/d/another-document/edit');
 assert.equal(nodes['#field-saveAddress'].value,output);assert.equal(nodes['#linked-saveAddress'].hidden,false);
});
