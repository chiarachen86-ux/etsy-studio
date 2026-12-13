(()=>{
 const channel='ETSY_CHATGPT_BRIDGE_V1',origin=location.origin;
 function post(data){window.postMessage({channel,...data},origin)}
 window.addEventListener('message',async event=>{
  if(event.source!==window||event.origin!==origin||event.data?.channel!==channel)return;
  if(event.data.type==='PING'){post({type:'PONG',nonce:event.data.nonce,version:chrome.runtime.getManifest().version,promptVersion:10});return}
  if(event.data.type==='READ_ANALYSIS'){
   try{const result=await chrome.runtime.sendMessage({type:'READ_ANALYSIS',target:event.data.target});post({type:'ANALYSIS_DATA',id:event.data.id,...result})}catch{post({type:'ANALYSIS_DATA',id:event.data.id,ok:false,error:'请在扩展管理页重新加载 Etsy Studio 扩展，再刷新工作台。'})}return;
  }
  if(event.data.type!=='QUEUE')return;
  const job=event.data.job;
  try{const result=await chrome.runtime.sendMessage({type:'QUEUE',job});post({type:'ACK',id:job?.id,...result})}catch{post({type:'ACK',id:job?.id,ok:false,error:'扩展连接已断开，请刷新工作台后重试。'})}
 });
 chrome.runtime.onMessage.addListener(message=>{if(message.type==='STATUS')post({type:'STATUS',id:message.id,state:message.state,error:message.error})});
})();
