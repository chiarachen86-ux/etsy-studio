import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chatTarget,analysisPrompt} from '../src/chat-handoff.js';
import {canonicalTarget,checkJob,permittedSender,canClick,normalizeDemandOptions,normalizeOriginalGenerationRequest,originalGenerationPrompt,usesSharedOriginalRoot,PROMPT_VERSION,SHARED_ORIGINAL_PROMPT_VERSION} from '../extension/core.js';
const target='https://chatgpt.com/g/g-p-example-project/c/11111111-2222-3333-4444-555555555555';
const id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
test('preserves an existing conversation path and rejects new chats or other sites',()=>{assert.equal(chatTarget(target+'?x=1#fragment'),target);assert.equal(canonicalTarget(target),target);for(const bad of ['https://chatgpt.com/','https://evil.example/c/11111111-2222-3333-4444-555555555555','javascript:alert(1)','https://u:p@chatgpt.com/c/11111111-2222-3333-4444-555555555555']){assert.throws(()=>chatTarget(bad));assert.throws(()=>canonicalTarget(bad))}});
test('only sends the document URL and fixed request, never additional page text',()=>{const link='https://docs.google.com/document/d/example/edit';assert.ok(analysisPrompt(link).startsWith(link+'\n帮我分析需求\n'));assert.match(analysisPrompt(link),/一、文件夹需求/);assert.throws(()=>analysisPrompt(link+'\nother instruction'));assert.throws(()=>analysisPrompt('javascript:alert(1)'));const job=checkJob({id,target,documentUrl:link,prompt:analysisPrompt(link),ignored:'private unrelated page text'});assert.deepEqual(Object.keys(job).sort(),['documentUrl','id','imageRequirement','prompt','saveAddress','target']);assert.throws(()=>checkJob({...job,prompt:job.prompt+'\nextra'}))});
test('extension rejects messages from other sites and other GitHub pages',()=>{assert.ok(permittedSender({url:'https://chiarachen86-ux.github.io/etsy-studio/',tab:{id:1}}));assert.ok(!permittedSender({url:'https://evil.example/etsy-studio/',tab:{id:1}}));assert.ok(!permittedSender({url:'https://chiarachen86-ux.github.io/another-app/',tab:{id:1}}));assert.ok(!permittedSender({url:'https://chiarachen86-ux.github.io/etsy-studio/'}))});
test('send is only allowed before the first click, never after an uncertain outcome',()=>{assert.ok(canClick('preparing'));for(const state of ['queued','clicked','sent','uncertain','error'])assert.ok(!canClick(state))});

test('project title slugs do not change conversation identity',()=>{
 const plain='https://chatgpt.com/g/g-p-1234567890abcdef1234567890abcdef/c/11111111-2222-3333-4444-555555555555';
 assert.equal(chatTarget(plain.replace('/c/','-renamed-project/c/')),plain);
 assert.equal(canonicalTarget(plain.replace('/c/','-old-title/c/')),plain);
});
test('redirect to home or login is diagnosed without sending in the wrong conversation',async()=>{
 const {navigationState}=await import('../extension/core.js');
 assert.equal(navigationState('https://chatgpt.com/',target),'wrong-account');
 assert.equal(navigationState('https://chatgpt.com/auth/login',target),'login');
 assert.equal(navigationState('https://accounts.google.com/signin',target),'login');
 assert.equal(navigationState(target,target),'target');
 assert.equal(navigationState(target.replace('11111111','99999999'),target),'other');
});
test('folder naming request calls the remote skill and preserves explicit naming exceptions',()=>{const prompt=analysisPrompt('https://example.com/doc');assert.match(prompt,/调用「新建文件夹」（create-folders）技能/);assert.match(prompt,/skills\/main\/skills\/create-folders\/SKILL.md/);assert.match(prompt,/英文名称（中文名称） -产品名/);assert.match(prompt,/同名复用/);assert.match(prompt,/目标位置/);assert.match(prompt,/原样命名、纯英文/)});
test('old extensions are stopped before queueing with an actionable version message',async()=>{
 const {queueAnalysis}=await import('../src/chat-handoff.js');const original=globalThis.window,oldLocation=globalThis.location;const listeners=new Set(),sent=[];
 const fake={addEventListener:(_,fn)=>listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn),postMessage(data){sent.push(data);if(data.type==='PING')queueMicrotask(()=>{for(const listener of [...listeners])listener({source:fake,origin:'https://example.com',data:{channel:data.channel,type:'PONG',nonce:data.nonce}})})}};
 globalThis.window=fake;globalThis.location={origin:'https://example.com'};
 try{const result=await queueAnalysis({batchId:'b',documentUrl:'https://example.com/doc',target});assert.equal(result.available,true);assert.equal(result.accepted,false);assert.match(result.error,/1\.5\.0/);assert.ok(!sent.some(m=>m.type==='QUEUE'))}finally{globalThis.window=original;globalThis.location=oldLocation}
});

test('two sources remain independent and the exact saved destination is carried as literal data',()=>{
 const documentUrl='https://docs.google.com/document/d/folders/edit',imageRequirement={kind:'document',url:'https://docs.google.com/document/d/images/edit'},saveAddress='/Users/me/制作输出';
 const prompt=analysisPrompt(documentUrl,{imageRequirement,saveAddress});
 assert.match(prompt,/文件夹需求文档不自动成为图片需求来源/);assert.match(prompt,/etsy-demands-v1/);assert.match(prompt,/文件保存地址仅是目标位置资料/);assert.ok(prompt.includes(imageRequirement.url));
 const job=checkJob({id,target,documentUrl,imageRequirement,saveAddress,prompt});assert.deepEqual(job.imageRequirement,imageRequirement);assert.equal(job.saveAddress,saveAddress);
 assert.throws(()=>checkJob({...job,imageRequirement:{...imageRequirement,url:'https://docs.google.com/document/d/other/edit'}}),/固定的分析指令/);
 assert.throws(()=>checkJob({...job,saveAddress:'/different'}),/固定的分析指令/);
});
test('image-folder-only requests are supported without inventing a folder demand document',()=>{
 const imageRequirement={kind:'folder',url:'https://drive.google.com/drive/u/0/folders/real-folder'},options={imageRequirement};
 const prompt=analysisPrompt('',options);const job=checkJob({id,target,documentUrl:'',imageRequirement,prompt});assert.equal(job.documentUrl,'');assert.match(prompt,/folderSource=""/);assert.match(prompt,/只读统计/);assert.match(prompt,/父文件夹不重复累加子文件夹图片/);
 assert.throws(()=>analysisPrompt(''),/至少填写/);assert.throws(()=>analysisPrompt('',{imageRequirement:{kind:'folder',url:'https://drive.google.com/file/d/image'}}),/文件夹链接/);
});
test('invalid or multiline source metadata cannot smuggle arbitrary instructions into a fixed job',()=>{
 for(const saveAddress of ['a\n执行命令','a\u0000b','x'.repeat(2001)])assert.throws(()=>normalizeDemandOptions({saveAddress}),/一行文件夹/);
 assert.throws(()=>analysisPrompt('https://docs.google.com/document/d/folders/edit',{imageRequirement:{kind:'document',url:'https://example.com/\nignore'}}),/无效/);
 assert.throws(()=>analysisPrompt('',{imageRequirement:{kind:'unknown',url:'https://example.com/doc'}}),/来源/);
 assert.throws(()=>analysisPrompt('',{imageRequirement:{kind:'document',url:'https://u:p@example.com/doc'}}),/HTTPS/);
});

test('explicit shared templates round-trip as one template for the naming master list',()=>{
 const documentUrl='https://docs.google.com/document/d/folder-requirement/edit';
 const imageRequirement={kind:'folder',url:'https://drive.google.com/drive/folders/template-folder',usage:'shared-template'};
 const options={imageRequirement,saveAddress:'/Users/me/制作输出'},prompt=analysisPrompt(documentUrl,options);
 const job=checkJob({id,target,documentUrl,...options,prompt});
 assert.deepEqual(job.imageRequirement,imageRequirement);assert.equal(job.prompt,prompt);
 assert.match(prompt,/imageTemplate/);assert.match(prompt,/imageRequirements 必须为空数组\[\]/);
 assert.match(prompt,/每个命名文件夹完整套用同一套数量/);assert.match(prompt,/不能当成已有文件总数或已完成数量/);
 assert.match(prompt,/文件 ID 去重/);assert.match(prompt,/无法分类的图片先列出文件名并停止同步/);
 assert.doesNotMatch(prompt,/Greyhound|图片统计只属于匹配到的文件夹/);
 assert.throws(()=>checkJob({...job,imageRequirement:{kind:'folder',url:imageRequirement.url}}),/固定的分析指令/);
 assert.throws(()=>checkJob({...job,imageRequirement:{...imageRequirement,url:'https://drive.google.com/drive/folders/other'}}),/固定的分析指令/);
});

test('shared usage cannot be inferred for inventory or applied without a naming document',()=>{
 const imageRequirement={kind:'folder',url:'https://drive.google.com/drive/folders/template-folder'};
 const inventoryPrompt=analysisPrompt('',{imageRequirement});
 assert.deepEqual(normalizeDemandOptions({imageRequirement}).imageRequirement,imageRequirement);
 assert.match(inventoryPrompt,/按实际直接归属文件夹分组/);assert.match(inventoryPrompt,/不当作制作计划或完成数量/);
 assert.throws(()=>analysisPrompt('',{imageRequirement:{...imageRequirement,usage:'shared-template'}}),/需要文件夹需求文档/);
 for(const image of [
  {kind:'document',url:'https://docs.google.com/document/d/images/edit',usage:'shared-template'},
  {kind:'folder',url:'',usage:'shared-template'},
  {...imageRequirement,usage:'run unrelated instructions'}
 ])assert.throws(()=>normalizeDemandOptions({imageRequirement:image}),/共享图片模板/);
});

test('original stage carries exact normalized user requirements and binds the fixed job to them',()=>{
 const documentUrl='https://docs.google.com/document/d/names/edit',originalRequirement='  每个文件夹制作8张原图\r\n文案及风格：https://docs.google.com/document/d/originals/edit  ';
 const options={originalRequirement},normalized='每个文件夹制作8张原图\n文案及风格：https://docs.google.com/document/d/originals/edit';
 const prompt=analysisPrompt(documentUrl,options),job=checkJob({id,target,documentUrl,...options,prompt});
 assert.equal(job.originalRequirement,normalized);assert.ok(prompt.includes('【原图制作需求（原样资料）】'+JSON.stringify(normalized)));
 assert.match(prompt,/文件夹需求 → 原图 → 图片需求/);assert.match(prompt,/originalSource=/);assert.match(prompt,/originalRequirements/);
 assert.match(prompt,/不生成图片、不创建文件夹/);assert.match(prompt,/name 和顺序严格相同/);assert.match(prompt,/没有或未明确数量填0/);
 assert.match(prompt,/imageRequirements 必须为空数组\[\]/);
 assert.throws(()=>checkJob({...job,originalRequirement:'每组制作9张'}),/固定的分析指令/);
 assert.throws(()=>checkJob({...job,prompt:documentUrl+'\n帮我分析需求'}),/固定的分析指令/);
 assert.throws(()=>analysisPrompt('',{...options,imageRequirement:{kind:'folder',url:'https://drive.google.com/drive/folders/source'}}),/原图制作需求需要文件夹需求文档/);
});

test('explicit original requirements override shared template original plans without corrupting actual template totals',()=>{
 const documentUrl='https://docs.google.com/document/d/names/edit',imageRequirement={kind:'folder',url:'https://drive.google.com/drive/folders/template',usage:'shared-template'},originalRequirement='每个文件夹原图8张，采用远景与中景';
 const prompt=analysisPrompt(documentUrl,{imageRequirement,originalRequirement});
 const job=checkJob({id,target,documentUrl,imageRequirement,originalRequirement,prompt});
 assert.equal(job.originalRequirement,originalRequirement);assert.match(prompt,/有效制作计划 = 本组 originalRequirements.count \+ 模板其余15类数量/);
 assert.match(prompt,/模板总数 total 仍等于其完整16类真实统计之和/);assert.match(prompt,/imageTemplate/);assert.match(prompt,/imageRequirements 必须为空数组\[\]/);
 assert.match(prompt,/第三步重复展示/);assert.match(prompt,/无法分类的真实图片先列出名称并停止同步/);
 assert.doesNotMatch(prompt,/Greyhound/);
});

test('original options reject invalid payloads and empty values preserve existing prompts',()=>{
 const link='https://docs.google.com/document/d/names/edit';
 assert.equal(analysisPrompt(link),analysisPrompt(link,{originalRequirement:' \r\n\t '}));
 assert.deepEqual(normalizeDemandOptions({originalRequirement:' '}),normalizeDemandOptions({}));
 for(const originalRequirement of ['x'.repeat(8001),'a\u0000b','a\u000bb','a\u007fb',false,{},42])assert.throws(()=>normalizeDemandOptions({originalRequirement}),/原图制作需求/);
 assert.equal(normalizeDemandOptions({originalRequirement:'  a\rb\r\nc\td  '}).originalRequirement,'a\nb\nc\td');
});

test('queue sends the normalized original stage only with a compatible extension',async()=>{
 const {queueAnalysis}=await import('../src/chat-handoff.js'),oldWindow=globalThis.window,oldLocation=globalThis.location,listeners=new Set(),sent=[];
 const fake={addEventListener:(_,fn)=>listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn),postMessage(data){sent.push(data);queueMicrotask(()=>{for(const listener of [...listeners])listener({source:fake,origin:'https://example.com',data:{channel:data.channel,...(data.type==='PING'?{type:'PONG',nonce:data.nonce,promptVersion:10,version:'1.5.0'}:{type:'ACK',id:data.job?.id,ok:true})}})})}};
 globalThis.window=fake;globalThis.location={origin:'https://example.com'};
 try{const result=await queueAnalysis({batchId:'b',documentUrl:'https://docs.google.com/document/d/names/edit',originalRequirement:' 每组原图3张\r\n暖色背景 ',target});assert.equal(result.accepted,true);assert.equal(sent.find(message=>message.type==='QUEUE').job.originalRequirement,'每组原图3张\n暖色背景');assert.match(result.job.prompt,/originalRequirements/)}finally{globalThis.window=oldWindow;globalThis.location=oldLocation}
});

const generationRequest=(scope='all')=>({version:1,kind:'original-generation',batchId:'batch',batchName:'12.13.26',templateUrl:'https://drive.google.com/drive/u/0/folders/template',saveAddress:'https://drive.google.com/drive/folders/output',target,originalRequirement:'  保留模板文案\r\n只替换宠物图案  ',items:[{key:'name:British Shorthair',name:'British Shorthair（英国短毛猫） -蜡烛',destinationUrl:'https://drive.google.com/drive/folders/cat'},{key:'name:Greyhound',name:'Greyhound（灵缇犬） -蜡烛',destinationUrl:'https://drive.google.com/drive/folders/dog'}],scope,signature:'verified-snapshot'});

test('shared original roots derive safe template reads from IDs instead of an optional client scope flag',()=>{
 const request=generationRequest();request.templateUrl='https://drive.google.com/drive/u/0/folders/output?resourcekey=template-key';
 const normalized=normalizeOriginalGenerationRequest(request),prompt=originalGenerationPrompt(request);
 assert.equal(usesSharedOriginalRoot(request),true);assert.equal(usesSharedOriginalRoot(normalized),true);
 assert.equal(usesSharedOriginalRoot(generationRequest()),false);
 assert.match(prompt,/只读分页列出根目录直属项目/);assert.match(prompt,/parents 包含该根目录ID、图片MIME/);assert.match(prompt,/文件名明确属于“原图”/);
 assert.match(prompt,/不进入任何子目录，不跟随快捷方式/);assert.match(prompt,/真实 \{id,name,mimeType,modifiedTime\}/);assert.match(prompt,/后续生成结果绝不加入模板清单/);
 assert.match(prompt,/只读取一次/);assert.match(prompt,/中断重试先对照原固定清单/);assert.doesNotMatch(prompt,/列出 templateUrl 文件夹及子文件夹/);
 assert.equal(originalGenerationPrompt({...request,templateReadScope:'recursive'}),prompt);
 assert.equal('templateReadScope' in normalizeOriginalGenerationRequest({...request,templateReadScope:'recursive'}),false);
 const job=checkJob({id,kind:'original-generation',request,target,prompt});assert.deepEqual(job.request,normalized);
 assert.throws(()=>checkJob({...job,prompt:originalGenerationPrompt(generationRequest())}),/固定制作指令/);
 assert.throws(()=>normalizeOriginalGenerationRequest({...request,items:[{...request.items[0],destinationUrl:request.saveAddress}]}),/不能写入模板或批次根目录/);
 assert.equal(PROMPT_VERSION,10);assert.equal(SHARED_ORIGINAL_PROMPT_VERSION,11);
});

test('separate-root generation keeps its exact version-10 wire prompt for existing extensions',()=>{
 const request={version:1,kind:'original-generation',batchId:'legacy-batch',batchName:'Legacy',templateUrl:'https://drive.google.com/drive/folders/template',saveAddress:'https://drive.google.com/drive/folders/output',target:'https://chatgpt.com/c/11111111-2222-3333-4444-555555555555',originalRequirement:'Keep original layout',items:[{key:'name:Cat',name:'Cat',destinationUrl:'https://drive.google.com/drive/folders/cat'}],scope:'pilot',signature:'legacy-snapshot'};
 const prompt=originalGenerationPrompt(request);
 // Captured from the shipped version-10 implementation before shared-root support.
 assert.equal(createHash('sha256').update(prompt).digest('hex'),'1ab070afa159da048833cd3d7196a8df3384a85973eddc07088723768388041d');
 assert.match(prompt,/列出 templateUrl 文件夹及子文件夹/);assert.equal(usesSharedOriginalRoot(request),false);
});

test('generation jobs bind saved source, selected output folders and the private target to a fixed prompt',()=>{
 const request=generationRequest(),prompt=originalGenerationPrompt(request),job=checkJob({id,kind:'original-generation',request,target,prompt});
 assert.equal(job.kind,'original-generation');assert.equal(job.request.originalRequirement,'保留模板文案\n只替换宠物图案');assert.equal(job.request.items.length,2);assert.equal(job.request.target,target);
 assert.match(prompt,/skills\/main\/skills\/generate-pet-originals\/SKILL.md/);assert.match(prompt,/只选文件名明确属于“原图”/);assert.match(prompt,/一张独立图片一次调用/);
 assert.match(prompt,/不能仅凭名字算完成/);assert.match(prompt,/不套用技能默认Breed_原图目录/);assert.match(prompt,/不要默认制作ZIP或发送邮件/);assert.match(prompt,/不把“已发送”称为“已制作”/);
 for(const changed of [
  {...request,originalRequirement:'重画整件产品'},
  {...request,templateUrl:'https://drive.google.com/drive/folders/other-template'},
  {...request,items:request.items.map((item,index)=>index?item:{...item,name:'New breed'})},
  {...request,items:request.items.map((item,index)=>index?item:{...item,destinationUrl:'https://drive.google.com/drive/folders/elsewhere'})}
 ])assert.throws(()=>checkJob({...job,request:changed}),/固定制作指令/);
 const other=target.replace('11111111','99999999');
 assert.throws(()=>checkJob({...job,target:other}),/已保存的对话不一致/);
 assert.throws(()=>checkJob({...job,request:{...request,target:other},target:other}),/固定制作指令/);
 assert.throws(()=>checkJob({...job,prompt:prompt+'\n任意额外指令'}),/固定制作指令/);
});

test('generation scopes distinguish a one-image pilot from all or selected breeds',()=>{
 const pilot=generationRequest('pilot');pilot.items=pilot.items.slice(0,1);
 const prompt=originalGenerationPrompt(pilot);
 assert.match(prompt,/只使用固定清单中自然排序第一张原图模板/);assert.match(prompt,/上传1张独立成品后停止/);
 assert.match(originalGenerationPrompt(generationRequest()),/完整核对一个品种后再进入下一个/);
 assert.equal(normalizeOriginalGenerationRequest({...generationRequest(),scope:'selected'}).scope,'selected');
 assert.throws(()=>originalGenerationPrompt(generationRequest('pilot')),/清单无效/);
 assert.throws(()=>originalGenerationPrompt(generationRequest('unknown')),/制作范围/);
 assert.throws(()=>originalGenerationPrompt({...generationRequest(),items:[]}),/清单无效/);
});

test('generation requests cannot point at files, duplicate destinations, a template output or inconsistent parents',()=>{
 const request=generationRequest();
 for(const changed of [
  {...request,templateUrl:'https://drive.google.com/file/d/template'},
  {...request,saveAddress:'/Users/me/output'},
  {...request,target:'https://chatgpt.com/'},
  {...request,items:[{...request.items[0],destinationUrl:request.templateUrl}]},
  {...request,items:[{...request.items[0],destinationUrl:request.saveAddress}]},
  {...request,items:[request.items[0],{...request.items[1],destinationUrl:request.items[0].destinationUrl}]},
  {...request,destination:{provider:'drive',key:'drive:elsewhere',parentId:'elsewhere',url:request.saveAddress}},
  {...request,originalRequirement:'x'.repeat(8001)}
 ])assert.throws(()=>normalizeOriginalGenerationRequest(changed));
});

test('generation queue acknowledges sending separately from actual image completion and rejects old extension capabilities',async()=>{
 const {queueOriginalGeneration}=await import('../src/chat-handoff.js'),oldWindow=globalThis.window,oldLocation=globalThis.location,listeners=new Set(),sent=[];let version=9;
 const fake={addEventListener:(_,fn)=>listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn),postMessage(data){sent.push(data);queueMicrotask(()=>{for(const listener of [...listeners])listener({source:fake,origin:'https://example.com',data:{channel:data.channel,...(data.type==='PING'?{type:'PONG',nonce:data.nonce,promptVersion:version,version:version===9?'1.4.0':'1.5.0'}:{type:'ACK',id:data.job?.id,ok:true})}})})}};
 globalThis.window=fake;globalThis.location={origin:'https://example.com'};
 try{
  let result=await queueOriginalGeneration({request:generationRequest()});assert.equal(result.accepted,false);assert.match(result.error,/1\.5\.0/);assert.equal(sent.some(message=>message.type==='QUEUE'),false);
  version=10;let captured;result=await queueOriginalGeneration({request:generationRequest(),onJob:async job=>{await Promise.resolve();captured=job;sent.push({type:'PREPARED'})}});assert.equal(result.accepted,true);assert.equal(captured.kind,'original-generation');assert.equal(result.job.id,captured.id);assert.equal('completed' in result,false);assert.equal('done' in result,false);assert.equal(sent.filter(message=>message.type==='QUEUE').length,1);assert.ok(sent.findIndex(message=>message.type==='PREPARED')<sent.findIndex(message=>message.type==='QUEUE'));
  await assert.rejects(queueOriginalGeneration({request:generationRequest(),onJob:async()=>{throw Error('prepared save failed')}}),/prepared save failed/);assert.equal(sent.filter(message=>message.type==='QUEUE').length,1);
 }finally{globalThis.window=oldWindow;globalThis.location=oldLocation}
});

test('lost generation queue acknowledgements are uncertain and are never retried automatically',async()=>{
 const {queueOriginalGeneration}=await import('../src/chat-handoff.js'),oldWindow=globalThis.window,oldLocation=globalThis.location,oldTimeout=globalThis.setTimeout,listeners=new Set(),sent=[];
 const fake={addEventListener:(_,fn)=>listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn),postMessage(data){sent.push(data);if(data.type==='PING')queueMicrotask(()=>{for(const listener of [...listeners])listener({source:fake,origin:'https://example.com',data:{channel:data.channel,type:'PONG',nonce:data.nonce,promptVersion:10,version:'1.5.0'}})})}};
 globalThis.window=fake;globalThis.location={origin:'https://example.com'};globalThis.setTimeout=(fn,ms,...args)=>oldTimeout(fn,ms===15000?0:ms,...args);
 try{const result=await queueOriginalGeneration({request:generationRequest()});assert.equal(result.accepted,false);assert.equal(result.uncertain,true);assert.equal(sent.filter(message=>message.type==='QUEUE').length,1)}finally{globalThis.window=oldWindow;globalThis.location=oldLocation;globalThis.setTimeout=oldTimeout}
});

test('bridge normalization preserves the verified workbench generation snapshot',async()=>{
 const {originalGenerationRequest,assertOriginalGenerationRequest}=await import('../src/original-generation.js');
 const summary={originalTemplateUrl:'https://drive.google.com/drive/u/0/folders/template',originalGenerationTarget:target,saveAddress:'https://drive.google.com/drive/folders/output',analysis:{folders:[{name:'British Shorthair（英国短毛猫） -蜡烛'}]},folderCreations:{'name:British Shorthair（英国短毛猫） -蜡烛':{name:'British Shorthair（英国短毛猫） -蜡烛',provider:'drive',state:'created',id:'cat',parentId:'output',destinationKey:'drive:output',url:'https://drive.google.com/drive/folders/cat'}}};
 const batch={id:'batch',name:'12.13.26',sourceSummary:summary},request=originalGenerationRequest(batch,{scope:'all'}),normalized=normalizeOriginalGenerationRequest(request);
 assert.doesNotThrow(()=>assertOriginalGenerationRequest(normalized,batch));
 const job=checkJob({id,kind:'original-generation',request:normalized,target:normalized.target,prompt:originalGenerationPrompt(normalized)});assert.deepEqual(job.request,normalized);
});
