import test from 'node:test';
import assert from 'node:assert/strict';
import {alignImageGroups} from '../src/folder-alignment.js';
import {summaryTypes} from '../src/analysis-summary.js';
const source=(name,counts={},url='')=>({name,url,types:Object.fromEntries(Object.entries(counts).map(([type,n])=>[type,{existing:n}])),otherImageCount:0});

test('ten naming folders produce ten ordered groups and only Greyhound receives its 37 real images',()=>{
 const names=['British Shorthair','Ragdoll','Maine Coon','Siamese','Persian','Golden Retriever','Pembroke Welsh Corgi','Border Collie','Dachshund','Greyhound'];
 const folders=names.map(name=>({name:name+'（中文名） -蜡烛'}));
 const raw=source('Greyhound (1)',{原图:16,场景图:15,尺寸图:1,品种选择图:3,花语图:1,字体选择图:1},'https://drive.google.com/drive/folders/greyhound');
 const analysis={folders,groups:[raw],imageBasis:'folder-count',existingTotal:37};
 const before=JSON.stringify(analysis),result=alignImageGroups(analysis);
 assert.equal(result.groups.length,10);assert.deepEqual(result.groups.map(g=>g.name),folders.map(f=>f.name));
 assert.ok(result.groups.slice(0,9).every(g=>g.pending&&!g.matched&&Object.keys(g.types).length===summaryTypes.length&&Object.values(g.types).every(v=>v.existing===0)));
 const greyhound=result.groups[9];assert.equal(greyhound.name,'Greyhound（中文名） -蜡烛');assert.equal(greyhound.sourceGroup,raw);assert.equal(greyhound.sourceName,folders[9].name);assert.equal(greyhound.namingFolder,folders[9]);assert.equal(greyhound.types.原图.existing,16);assert.equal(greyhound.types.场景图.existing,15);assert.equal(result.unmatchedSources.length,0);assert.equal(JSON.stringify(analysis),before);
 assert.equal(result.groups.reduce((sum,g)=>sum+Object.values(g.types).reduce((n,v)=>n+(v.existing||0),0),0),37);
});
test('Drive IDs override name differences, full normalized names override ambiguous themes',()=>{
 const folder={name:'Greyhound（灵缇犬） -灯',url:'https://drive.google.com/drive/u/0/folders/same-id'};
 const byId=source('Renamed source',{原图:2},'https://drive.google.com/drive/folders/same-id');
 const other=source('Greyhound（灵缇犬） -灯',{原图:99});
 const result=alignImageGroups({folders:[folder],groups:[other,byId],imageBasis:'folder-count'});
 assert.equal(result.groups[0].types.原图.existing,2);assert.equal(result.groups[0].name,folder.name);assert.deepEqual(result.unmatchedSources,[other]);
 const exact=alignImageGroups({folders:[{name:' A（甲） -灯 '},{name:'A（甲） -蜡烛'}],groups:[source('a(甲) -灯',{原图:4})],imageBasis:'folder-count'});
 assert.equal(exact.groups[0].types.原图.existing,4);assert.equal(exact.groups[1].pending,true);
});
test('ambiguous sources or destinations never duplicate a quantity; distinct themes never fuzzy match',()=>{
 const a=alignImageGroups({folders:[{name:'Greyhound（灵缇犬） -灯'},{name:'Greyhound（灵缇犬） -蜡烛'}],groups:[source('Greyhound (1)',{原图:37})],imageBasis:'folder-count'});
 assert.ok(a.groups.every(g=>g.pending));assert.equal(a.unmatchedSources.length,1);
 const b=alignImageGroups({folders:[{name:'Greyhound（灵缇犬） -灯'}],groups:[source('Greyhound (1)',{原图:4}),source('Greyhound (2)',{原图:6}),source('Italian Greyhound',{原图:20})],imageBasis:'folder-count'});
 assert.ok(b.groups[0].pending);assert.equal(b.unmatchedSources.length,3);
});
test('missing picture requirements still follow naming folders; image-only sources retain their own groups',()=>{
 const result=alignImageGroups({folders:[{name:'A'},{name:'B'}],groups:[],imageBasis:'none'});
 assert.equal(result.groups.length,2);assert.ok(result.groups.every(g=>g.pending&&g.notes.includes('尚未提供')&&Object.values(g.types).every(v=>v.planned===0)));
 const raw=[source('Only images',{原图:2})];const images=alignImageGroups({folders:[],groups:raw,imageBasis:'folder-count'});assert.deepEqual(images.groups,raw);assert.deepEqual(images.unmatchedSources,[]);
});
test('a matched group preserves canonical naming identity separately from original picture identity',()=>{
 const naming={name:'Greyhound（灵缇犬） -蜡烛'};const raw={name:'Greyhound (1)',url:'https://drive.google.com/drive/folders/source',types:{原图:{planned:3}},notes:'from image doc'};
 const result=alignImageGroups({folders:[naming],groups:[raw],imageBasis:'document-plan'}).groups[0];
 assert.equal(result.namingFolder,naming);assert.equal(result.sourceName,naming.name);assert.equal(result.sourceGroup.name,raw.name);assert.equal(result.sourceUrl,raw.url);assert.equal(result.types.原图.planned,3);
 result.types.原图.planned=9;assert.equal(raw.types.原图.planned,3);
});
