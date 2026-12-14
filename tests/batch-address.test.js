import test from 'node:test';
import assert from 'node:assert/strict';
import {batchAddressState,applyBatchAddress} from '../src/batch-address.js';
import {toRow,toDb,emptyTables,validate} from '../src/data.js';
import {folderCreateRequest} from '../src/folder-destination.js';

const root='https://drive.google.com/drive/folders/shared-root';
const alternate='https://drive.google.com/drive/folders/another-root';
const output='https://drive.google.com/drive/folders/separate-output';
const template='https://drive.google.com/drive/folders/separate-template';
const doc='https://docs.google.com/document/d/requirements/edit';

test('a new Drive-folder batch shares the upper link for output and fixed originals without rewriting its URL',()=>{
 const link=' '+root+'?resourcekey=example-key ';
 assert.deepEqual(batchAddressState({doc:link}),{shared:true,saveAddress:link.trim(),sharedTemplate:true,originalTemplateUrl:link.trim()});
 const record={id:'new',doc:link,saveAddress:output,originalTemplateUrl:template,sourceSummary:{notes:'preserved'}};
 const updated=applyBatchAddress(record);
 assert.equal(updated.saveAddress,link.trim());assert.equal(updated.originalTemplateUrl,link.trim());
 assert.equal(updated.sourceSummary.saveAddress,link.trim());assert.equal(updated.sourceSummary.originalTemplateUrl,link.trim());assert.equal(updated.sourceSummary.notes,'preserved');
 assert.equal(updated.doc,link);assert.equal(record.saveAddress,output);assert.equal(record.originalTemplateUrl,template);
});

test('equivalent Drive IDs keep shared fields following changes to the upper link',()=>{
 const previous={doc:'https://drive.google.com/drive/u/0/folders/shared-root?usp=sharing',saveAddress:root,originalTemplateUrl:'https://drive.google.com/drive/u/1/folders/shared-root?resourcekey=old-key'};
 const next={...previous,doc:' '+alternate+'?resourcekey=new-key '};
 const state=batchAddressState(next,previous);
 assert.deepEqual(state,{shared:true,saveAddress:next.doc.trim(),sharedTemplate:true,originalTemplateUrl:next.doc.trim()});
 assert.equal(applyBatchAddress(next,previous).sourceSummary.originalTemplateUrl,next.doc.trim());
});

test('old independent output and template links stay independent and preserve current edits',()=>{
 const previous={doc:root,saveAddress:output,originalTemplateUrl:template};
 const next={...previous,doc:alternate,saveAddress:'https://drive.google.com/drive/folders/edited-output'};
 assert.deepEqual(batchAddressState(next,previous),{shared:false,saveAddress:next.saveAddress,sharedTemplate:false,originalTemplateUrl:template});
 const source={notes:'unchanged'},record={...next,sourceSummary:source},updated=applyBatchAddress(record,previous);
 assert.notEqual(updated,record);assert.equal(updated.sourceSummary,source);assert.deepEqual(updated,record);
});

test('manually matching one independent field to the upper folder shares only that field',()=>{
 const previous={doc:root,saveAddress:output,originalTemplateUrl:template};
 const address=batchAddressState({...previous,saveAddress:'https://drive.google.com/drive/u/0/folders/shared-root?usp=sharing'},previous);
 assert.deepEqual(address,{shared:true,saveAddress:root,sharedTemplate:false,originalTemplateUrl:template});
 const original=batchAddressState({...previous,originalTemplateUrl:root+'?usp=sharing'},previous);
 assert.deepEqual(original,{shared:false,saveAddress:output,sharedTemplate:true,originalTemplateUrl:root});
});

test('empty legacy settings follow a Drive upper link, including nested-only previous settings',()=>{
 const previous={doc:root,sourceSummary:{saveAddress:'',originalTemplateUrl:''}};
 assert.deepEqual(batchAddressState({doc:alternate},previous),{shared:true,saveAddress:alternate,sharedTemplate:true,originalTemplateUrl:alternate});
 const nested={doc:root,sourceSummary:{saveAddress:root+'?usp=sharing',originalTemplateUrl:'https://drive.google.com/drive/u/0/folders/shared-root'}};
 assert.equal(batchAddressState({doc:alternate},nested).saveAddress,alternate);assert.equal(batchAddressState({doc:alternate},nested).originalTemplateUrl,alternate);
});

test('Docs and other non-folder sources never become an output or template address',()=>{
 const previous={doc:root,saveAddress:output,originalTemplateUrl:template};
 for(const source of [doc,'https://drive.google.com/file/d/source/view','https://example.com/drive/folders/shared-root','https://drive.google.com/drive/folders/shared-root/extra','https://user:pass@drive.google.com/drive/folders/shared-root','http://drive.google.com/drive/folders/shared-root','']){
  const next={...previous,doc:source};
  assert.deepEqual(batchAddressState(next,previous),{shared:false,saveAddress:output,sharedTemplate:false,originalTemplateUrl:template});
 }
 assert.deepEqual(batchAddressState({doc}),{shared:false,saveAddress:'',sharedTemplate:false,originalTemplateUrl:''});
});

test('legacy folder-source batches retain independent addresses even when their upper link matches',()=>{
 const record={sourceType:'folder',doc:root,saveAddress:root,originalTemplateUrl:root};
 assert.deepEqual(batchAddressState(record),{shared:false,saveAddress:root,sharedTemplate:false,originalTemplateUrl:root});
 const previous={sourceType:'folder',doc:root,saveAddress:output,originalTemplateUrl:template};
 assert.deepEqual(batchAddressState({doc:alternate},previous),{shared:false,saveAddress:output,sharedTemplate:false,originalTemplateUrl:template});
});

test('shared application copies just the followed settings and preserves all source data',()=>{
 const analysis={folders:[{name:'Cat'}]},source=Object.freeze({analysis,notes:'source notes',saveAddress:output,originalTemplateUrl:template});
 const previous={doc:root,saveAddress:root,originalTemplateUrl:template},record=Object.freeze({...previous,id:'batch',doc:alternate,sourceSummary:source,notes:'batch notes'});
 const updated=applyBatchAddress(record,previous);
 assert.notEqual(updated.sourceSummary,source);assert.equal(updated.sourceSummary.analysis,analysis);assert.equal(updated.sourceSummary.notes,'source notes');assert.equal(updated.notes,'batch notes');
 assert.equal(updated.saveAddress,alternate);assert.equal(updated.sourceSummary.saveAddress,alternate);
 assert.equal(updated.originalTemplateUrl,template);assert.equal(updated.sourceSummary.originalTemplateUrl,template);
 assert.equal(source.saveAddress,output);assert.equal(record.saveAddress,root);
});

test('shared source settings survive persistence and create folders in the upper Drive parent',()=>{
 const link='https://drive.google.com/drive/u/0/folders/shared-root?resourcekey=example-key';
 const record=applyBatchAddress({id:'batch',name:'Batch',doc:link,sourceSummary:{analysis:{folders:[{name:'Cat'}]},notes:'retained'}});
 validate('batch',record);
 const raw=emptyTables();raw.batches=[toRow('batch',record)];const restored=toDb(raw).batches[0];
 assert.equal(restored.doc,link);assert.equal(restored.saveAddress,link);assert.equal(restored.originalTemplateUrl,link);assert.equal(restored.sourceSummary.notes,'retained');
 const request=folderCreateRequest(restored,'name:Cat','owner');
 assert.equal(request.destination.provider,'drive');assert.equal(request.destination.parentId,'shared-root');assert.equal(request.name,'Cat');assert.equal(request.address,link);
});
