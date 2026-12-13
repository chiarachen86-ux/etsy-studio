import {permittedSender,canonicalTarget,checkJob,canClick,navigationState} from './core.js';
let chain=Promise.resolve();
function serial(fn){const p=chain.then(fn,fn);chain=p.catch(()=>{});return p}
async function jobs(){const data=await chrome.storage.session.get('jobs');return data.jobs||{}}
async function store(all){await chrome.storage.session.set({jobs:all})}
async function notify(job){try{await chrome.tabs.sendMessage(job.originTab,{type:'STATUS',id:job.id,state:job.state,error:job.error})}catch{}}
async function inspectTarget(tabId){
 const tab=await chrome.tabs.get(tabId),all=await jobs();
 for(const job of Object.values(all).filter(j=>j.tabId===tabId&&['queued','preparing','clicked'].includes(j.state))){
  const status=navigationState(tab.url,job.target);
  if(status==='target'){
   // Do not await the injected script while holding the message queue:
   // its first action is PULL, which must be able to enter this same queue.
   chrome.scripting.executeScript({target:{tabId},files:['composer.js','chatgpt.js']}).catch(()=>serial(async()=>{
    const latest=await jobs(),failed=latest[job.id];
    if(failed&&['queued','preparing','clicked'].includes(failed.state)){failed.state=failed.state==='clicked'?'uncertain':'error';failed.error='扩展无法连接指定对话，请刷新该 ChatGPT 标签页后重试。';await store(latest);await notify(failed)}
   }));
  }else if(status==='wrong-account'){
   job.state=job.state==='clicked'?'uncertain':'error';job.error='指定对话跳回了 ChatGPT 首页，当前 Chrome 配置可能登录了不同账号。请在能打开指定对话的同一个 Chrome 用户配置中打开工作台。';await store(all);await notify(job);
  }else if(status==='login'){await notify({...job,state:'waiting_login',error:'请在当前 Chrome 用户配置中登录能访问指定对话的 ChatGPT 账号。'})}
 }
}
async function queue(input,sender){
 if(!permittedSender(sender))throw Error('只接受 Etsy Studio 工作台发起的交接');
 const checked=checkJob(input),all=await jobs();
 for(const [id,j]of Object.entries(all)){
  if(Date.now()-j.createdAt>3600000){delete all[id];continue}
  if(Date.now()-j.createdAt>360000&&['queued','preparing','clicked'].includes(j.state)){j.state=j.state==='clicked'?'uncertain':'error';j.error='交接等待超时，请在 ChatGPT 中核对后再发起新的交接。';await notify(j)}
 }
 if(all[checked.id])return {ok:true,state:all[checked.id].state};
 if(Object.values(all).some(j=>j.target===checked.target&&['queued','preparing','clicked'].includes(j.state)))throw Error('该对话还有一条交接正在处理，请先到 ChatGPT 核对，避免重复发送');
 const job={...checked,originTab:sender.tab.id,createdAt:Date.now(),state:'queued'};all[job.id]=job;await store(all);
 try{
  const tabs=await chrome.tabs.query({url:'https://chatgpt.com/*'});const existing=tabs.find(t=>{try{return canonicalTarget(t.url)===job.target}catch{return false}});
  const tab=existing?await chrome.tabs.update(existing.id,{active:true}):await chrome.tabs.create({url:job.target,active:true});
  job.tabId=tab.id;await store(all);setTimeout(()=>serial(()=>inspectTarget(tab.id)).catch(()=>{}),300);return {ok:true,state:'queued'};
 }catch(error){job.state='error';job.error='无法打开指定 ChatGPT 对话：'+error.message;await store(all);await notify(job);throw error}

}
async function handle(message,sender){
 if(message.type==='READ_ANALYSIS'){
  if(!permittedSender(sender))throw Error('只接受当前工作台读取需求分析');
  const target=canonicalTarget(message.target);
  const tabs=await chrome.tabs.query({url:'https://chatgpt.com/*'});
  const candidates=tabs.filter(t=>{try{return canonicalTarget(t.url)===target}catch{return false}}).sort((a,b)=>(b.lastAccessed||0)-(a.lastAccessed||0));
  if(!candidates.length)throw Error('请先在当前 Chrome 配置打开指定 ChatGPT 对话');
  let fallback;
  for(const tab of candidates){
   const results=await chrome.scripting.executeScript({target:{tabId:tab.id,allFrames:true},files:['composer.js','analysis-reader.js']});
   if(canonicalTarget((await chrome.tabs.get(tab.id)).url)!==target)continue;
   const replies=results.map(r=>r.result).filter(Boolean),data=replies.find(d=>!d.error&&!d.pending&&d.userLinks?.length);
   if(data)return {ok:true,data};fallback=replies.find(d=>d.pending)||replies.find(d=>d.error)||fallback;
  }
  if(fallback?.pending)return {ok:true,data:fallback};
  throw Error(fallback?.error||'没有读取到最新分析');
 }
 if(message.type==='QUEUE')return queue(message.job,sender);
 const all=await jobs();let target;try{target=canonicalTarget(sender.url)}catch{throw Error('不是配置的 ChatGPT 对话')}
 const job=Object.values(all).find(j=>j.tabId===sender.tab?.id&&j.target===target&&['queued','preparing','clicked'].includes(j.state));if(!job)return {ok:false,error:'没有等待处理的交接'};
 if(message.type==='PULL'){
  if(job.state==='queued')job.state='preparing';await store(all);return {ok:true,job:{id:job.id,prompt:job.prompt,target:job.target,state:job.state}};
 }
 if(message.id!==job.id)throw Error('交接标识不匹配');
 if(message.type==='MARK_CLICK'){
  if(!canClick(job.state))return {ok:false,error:'已尝试发送，不会重复点击'};job.state='clicked';await store(all);await notify(job);return {ok:true};
 }
 if(message.type==='RESULT'){
  if(!['sent','error','uncertain'].includes(message.state))throw Error('结果无效');
  job.state=message.state;job.error=String(message.error||'').slice(0,300);await store(all);await notify(job);return {ok:true};
 }
 throw Error('不支持的操作');
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{serial(()=>handle(message,sender)).then(reply,e=>reply({ok:false,error:e.message||'交接失败'}));return true});
chrome.tabs.onUpdated.addListener((tabId,info)=>{if(info.status==='complete'||info.url)serial(()=>inspectTarget(tabId)).catch(()=>{})});
