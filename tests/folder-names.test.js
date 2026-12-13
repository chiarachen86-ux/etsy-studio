import test from 'node:test';
import assert from 'node:assert/strict';
import {folderKey,folderName,renameFolder} from '../src/folder-names.js';
test('custom names survive a new analysis and later discovery of the Drive URL',()=>{
 const folder={name:'Original'},summary={analysis:{folders:[folder],groups:[{...folder,types:{}}]}};
 const renamed=renameFolder(summary,folderKey(folder),'我的文件夹');
 const synced={...renamed,analysis:{folders:[{name:'Original',url:'https://drive.google.com/drive/folders/example'}]}};
 assert.equal(folderName(synced,synced.analysis.folders[0]),'我的文件夹');assert.equal(summary.analysis.folders[0].name,'Original');
});
test('rejects unknown folders, blank names and conflicting folder names',()=>{
 const summary={analysis:{folders:[{name:'First'},{name:'Second'}]}};
 assert.throws(()=>renameFolder(summary,'name:First',' '),/1–150/);assert.throws(()=>renameFolder(summary,'name:First','Second'),/同名/);assert.throws(()=>renameFolder(summary,'name:Missing','New'),/已变化/);
});
