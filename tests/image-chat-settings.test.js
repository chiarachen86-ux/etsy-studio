import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {IMAGE_CHAT_METADATA_KEYS,imageChatsFromFragment,imageChatsMetadata,pickImageGenerationChats,hydrateImageChats} from '../src/image-chat-settings.js';

const types=['场景图','品种选择图','尺寸图','花语图','字体选择图'];
const target=index=>'https://chatgpt.com/c/11111111-2222-3333-4444-'+String(index).padStart(12,'0');
const chats=Object.fromEntries(types.map((type,index)=>[type,target(index+1)]));
const fragment=value=>'#image_chats='+encodeURIComponent(JSON.stringify(value));

test('five image types use separate private account fields and never update another type or the original chat',()=>{
 assert.deepEqual(Object.keys(IMAGE_CHAT_METADATA_KEYS),types);assert.equal(new Set(Object.values(IMAGE_CHAT_METADATA_KEYS)).size,5);
 for(const type of types){
  const metadata=imageChatsMetadata({[type]:chats[type]});
  assert.deepEqual(metadata,{[IMAGE_CHAT_METADATA_KEYS[type]]:chats[type]});
  assert.equal(metadata.etsy_original_generation_chat_url,undefined);assert.equal(metadata.etsy_folder_creation_chat_url,undefined);
 }
 assert.deepEqual(imageChatsMetadata(chats),Object.fromEntries(types.map(type=>[IMAGE_CHAT_METADATA_KEYS[type],chats[type]])));
});

test('setup fragments validate and canonicalize each supplied conversation while leaving unrelated fragments empty',()=>{
 assert.deepEqual(imageChatsFromFragment(fragment(chats)),chats);
 const project='https://chatgpt.com/g/g-p-'+ 'a'.repeat(32),conversation='/c/11111111-2222-3333-4444-555555555555';
 assert.deepEqual(imageChatsFromFragment(fragment({'场景图':' '+project+'-example-title'+conversation+'?view=1 '})),{'场景图':project+conversation});
 assert.deepEqual(imageChatsFromFragment(),{});assert.deepEqual(imageChatsFromFragment('#unrelated=value'),{});
 assert.deepEqual(imageChatsFromFragment(fragment({})),{});
});

test('duplicate fragment parameters, unknown types and malformed setup data are rejected',()=>{
 assert.throws(()=>imageChatsFromFragment(fragment(chats)+'&image_chats='+encodeURIComponent('{}')),/重复目标/);
 for(const value of [{'原图':target(1)},{'scene':target(1)},{'场景图 ':target(1)},{constructor:target(1)},[],null,'text'])assert.throws(()=>imageChatsFromFragment(fragment(value)),/类型无效/);
 assert.throws(()=>imageChatsFromFragment('#image_chats=invalid-json'),/格式无效/);
 for(const value of ['',null,{},target(1)+'\n','https://example.com/c/11111111-2222-3333-4444-555555555555','http://chatgpt.com/c/11111111-2222-3333-4444-555555555555','https://chatgpt.com/'])assert.throws(()=>imageChatsFromFragment(fragment({'尺寸图':value})));
});

test('account metadata takes priority per type and missing or invalid fields retain the unique batch fallback',()=>{
 const batches=[{imageGenerationTargets:chats},{sourceSummary:{imageGenerationTargets:{...chats,'场景图':target(20)}}}],metadata={[IMAGE_CHAT_METADATA_KEYS.场景图]:target(30),[IMAGE_CHAT_METADATA_KEYS.品种选择图]:'invalid'};
 assert.deepEqual(pickImageGenerationChats({user_metadata:metadata},batches),{...chats,'场景图':target(30)});
 const anotherOwner={user_metadata:{[IMAGE_CHAT_METADATA_KEYS.场景图]:target(31)}};
 assert.equal(pickImageGenerationChats(anotherOwner,batches).场景图,target(31));
 assert.equal(pickImageGenerationChats({user_metadata:metadata},batches).场景图,target(30));
 assert.equal(batches[0].imageGenerationTargets.场景图,target(1));
});

test('ambiguous legacy targets are omitted independently and canonical duplicates count as one fallback',()=>{
 const batches=[{imageGenerationTargets:chats},{sourceSummary:{imageGenerationTargets:{'场景图':target(20),'尺寸图':chats.尺寸图+'?view=1','字体选择图':'invalid'}}}];
 const result=pickImageGenerationChats(null,batches);
 assert.equal(result.场景图,undefined);assert.equal(result.尺寸图,chats.尺寸图);assert.equal(result.品种选择图,chats.品种选择图);assert.equal(result.字体选择图,chats.字体选择图);
 assert.deepEqual(pickImageGenerationChats({},[{imageGenerationTargets:{'场景图':target(1)},sourceSummary:{imageGenerationTargets:{'场景图':target(2)}}}]),{});
});

test('hydration changes only resolved account targets and preserves saved fallback settings and unrelated data',()=>{
 const saved=Object.freeze({'场景图':target(10),'尺寸图':target(11)}),source=Object.freeze({imageGenerationTargets:saved,analysis:{folders:[{name:'Cat'}]}});
 const first=Object.freeze({id:'old',sourceSummary:source,imageGenerationTargets:Object.freeze({'尺寸图':target(12),'花语图':target(13)})}),batches=Object.freeze([first,Object.freeze({id:'new',sourceSummary:{}})]);
 const hydrated=hydrateImageChats(batches,{'场景图':target(20),'品种选择图':target(21)});
 assert.notEqual(hydrated,batches);assert.notEqual(hydrated[0],first);
 assert.deepEqual(hydrated[0].imageGenerationTargets,{'场景图':target(20),'尺寸图':target(12),'花语图':target(13),'品种选择图':target(21)});
 assert.deepEqual(hydrated[1].imageGenerationTargets,{'场景图':target(20),'品种选择图':target(21)});
 assert.equal(hydrated[0].sourceSummary,source);assert.equal(source.imageGenerationTargets,saved);assert.equal(first.imageGenerationTargets.尺寸图,target(12));
 assert.deepEqual(hydrateImageChats([first],{})[0].imageGenerationTargets,{'场景图':target(10),'尺寸图':target(12),'花语图':target(13)});
});

test('metadata and hydration reject unknown types or invalid destinations instead of silently overriding fallbacks',()=>{
 for(const convert of [value=>imageChatsMetadata(value),value=>hydrateImageChats([{id:'old',imageGenerationTargets:chats}],value)]){
  assert.throws(()=>convert({'原图':target(1)}),/类型无效/);
  assert.throws(()=>convert({'花语图':'https://example.com/chat'}));
 }
});

test('image chat configuration has no embedded private conversation default',()=>{
 assert.deepEqual(pickImageGenerationChats(null),{});assert.deepEqual(pickImageGenerationChats({user_metadata:{}}),{});
 for(const file of ['image-chat-settings.js','image-production.js','image-production-prompt.js']){
  const source=readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
  assert.doesNotMatch(source,/https:\/\/chatgpt\.com\/(?:g\/[^\s'"`]+\/)?c\/[a-f0-9]{8}-[a-f0-9-]{27,}/i,file+' must read private targets from account or batch data');
 }
});
