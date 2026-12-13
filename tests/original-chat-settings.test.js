import test from 'node:test';
import assert from 'node:assert/strict';
import {ORIGINAL_CHAT_METADATA_KEY as metadataKey,normalizeOriginalChat,pickFixedOriginalChat,hydrateOriginalChat,originalChatFromFragment} from '../src/original-chat-settings.js';

const target='https://chatgpt.com/c/11111111-2222-3333-4444-555555555555';
const other='https://chatgpt.com/c/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const project='https://chatgpt.com/g/g-p-'+ 'a'.repeat(32);
const projectTarget=project+'/c/11111111-2222-3333-4444-555555555555';

test('private original chat settings normalize valid conversations and reject invalid or multiline input',()=>{
 assert.equal(metadataKey,'etsy_original_generation_chat_url');
 assert.equal(normalizeOriginalChat(' '+target+' '),target);
 assert.equal(normalizeOriginalChat(project+'-title/c/11111111-2222-3333-4444-555555555555?view=1'),projectTarget);
 for(const value of [null,{},'',target+'\n',target+'\u0000','https://example.com/c/11111111-2222-3333-4444-555555555555','http://chatgpt.com/c/11111111-2222-3333-4444-555555555555','https://chatgpt.com/','https://user:pass@chatgpt.com/c/11111111-2222-3333-4444-555555555555'])assert.throws(()=>normalizeOriginalChat(value),/原图制作对话/);
});

test('valid account metadata takes precedence over every legacy batch target',()=>{
 const batches=[{originalGenerationTarget:other},{sourceSummary:{originalGenerationTarget:projectTarget}}];
 assert.equal(pickFixedOriginalChat({user_metadata:{[metadataKey]:target}},batches),target);
 assert.equal(pickFixedOriginalChat({user_metadata:{[metadataKey]:project+'-title/c/11111111-2222-3333-4444-555555555555'}},batches),projectTarget);
});

test('legacy migration requires a unique valid canonical target and does not guess between conversations',()=>{
 const batches=[{originalGenerationTarget:target},{sourceSummary:{originalGenerationTarget:target}},{originalGenerationTarget:'invalid'},{sourceSummary:{unrelated:'value'}}];
 assert.equal(pickFixedOriginalChat(null,batches),target);
 assert.equal(pickFixedOriginalChat({user_metadata:{[metadataKey]:'invalid'}},batches),target);
 assert.equal(pickFixedOriginalChat({},[...batches,{originalGenerationTarget:other}]),'');
 assert.equal(pickFixedOriginalChat({},[{originalGenerationTarget:target,sourceSummary:{originalGenerationTarget:other}}]),'');
 assert.equal(pickFixedOriginalChat({},[{originalGenerationTarget:projectTarget},{sourceSummary:{originalGenerationTarget:project+'-title/c/11111111-2222-3333-4444-555555555555'}}]),projectTarget);
 assert.equal(pickFixedOriginalChat({},[]),'');assert.equal(pickFixedOriginalChat(null),'');
});

test('hydration supplies one account target to new and legacy batches without changing saved source settings',()=>{
 const source=Object.freeze({originalGenerationTarget:other,analysis:{folders:[{name:'Cat'}]}});
 const batches=Object.freeze([Object.freeze({id:'old',originalGenerationTarget:other,sourceSummary:source}),Object.freeze({id:'new',sourceSummary:{}})]);
 const hydrated=hydrateOriginalChat(batches,target);
 assert.notEqual(hydrated,batches);assert.notEqual(hydrated[0],batches[0]);assert.notEqual(hydrated[1],batches[1]);
 assert.equal(hydrated[0].originalGenerationTarget,target);assert.equal(hydrated[1].originalGenerationTarget,target);
 assert.equal(hydrated[0].sourceSummary,source);assert.equal(source.originalGenerationTarget,other);assert.equal(batches[0].originalGenerationTarget,other);
});

test('empty configuration preserves legacy targets and invalid configuration cannot silently replace them',()=>{
 const batches=[{id:'old',originalGenerationTarget:other,sourceSummary:{originalGenerationTarget:target}},{id:'new'}];
 for(const value of ['', ' ',null,undefined]){const hydrated=hydrateOriginalChat(batches,value);assert.deepEqual(hydrated,batches);assert.notEqual(hydrated,batches);assert.notEqual(hydrated[0],batches[0]);}
 assert.throws(()=>hydrateOriginalChat(batches,'https://example.com/chat'),/原图制作对话/);
});

test('an optional setup fragment accepts one validated private target without embedding any account destination',()=>{
 assert.equal(originalChatFromFragment('#original_chat='+encodeURIComponent(target)),target);
 assert.equal(originalChatFromFragment('original_chat='+encodeURIComponent(project+'-title/c/11111111-2222-3333-4444-555555555555')),projectTarget);
 assert.equal(originalChatFromFragment('#unrelated=value'),'');assert.equal(originalChatFromFragment(),'');
 assert.throws(()=>originalChatFromFragment('#original_chat='+encodeURIComponent('https://example.com/chat')),/原图制作对话/);
 assert.throws(()=>originalChatFromFragment('#original_chat='+encodeURIComponent(target)+'&original_chat='+encodeURIComponent(other)),/重复目标/);
});
