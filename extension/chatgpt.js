(async()=>{
 const state=globalThis.__etsyChatHandoff||(globalThis.__etsyChatHandoff={running:false});if(state.running)return;state.running=true;
 let job,clicked=false;
 const normalize=s=>String(s||'').replace(/\r/g,'').replace(/\n+/g,'\n').trim();
 const visible=el=>!!el&&el.getClientRects().length>0;
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const identity=()=>{const m=location.pathname.match(/^\/(?:g\/([^/]+)\/)?c\/([a-f0-9-]{36})\/?$/i);if(!m)return '';const p=m[1]?.replace(/^(g-p-[a-f0-9]{32})(?:-.*)?$/i,'$1');return location.origin+(p?'/g/'+p:'')+'/c/'+m[2]};
 const report=(result,error='')=>chrome.runtime.sendMessage({type:'RESULT',id:job.id,state:result,error});
 try{
  const pulled=await chrome.runtime.sendMessage({type:'PULL'});if(!pulled.ok)return;job=pulled.job;
  const here=identity();if(here!==job.target)return;
  if(job.state==='clicked'){await report('uncertain','之前已尝试发送。请在对话中核对；扩展不会自动重发。');return}
  let editor;const end=Date.now()+45000;
  while(Date.now()<end){editor=document.querySelector('#prompt-textarea[contenteditable="true"],textarea#prompt-textarea');if(visible(editor))break;await pause(300)}
  if(!visible(editor))throw Error('未找到 ChatGPT 输入框，请确认已登录并能打开指定对话');
  const existing=normalize(editor.value??editor.innerText);if(existing&&existing!==normalize(job.prompt))throw Error('指定对话中已有未发送草稿，为避免覆盖，请先处理草稿后再交接');
  if(!existing){
   editor.focus();
   if(editor.tagName==='TEXTAREA'){
    const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;setter.call(editor,job.prompt);editor.dispatchEvent(new Event('input',{bubbles:true}));
   }else{
    const range=document.createRange();range.selectNodeContents(editor);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
    if(!document.execCommand('insertText',false,job.prompt))throw Error('ChatGPT 输入框暂不接受自动填入，请使用工作台中的手动复制入口');
    editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:job.prompt}));
   }
  }
  if(normalize(editor.value??editor.innerText)!==normalize(job.prompt))throw Error('输入内容核对失败，未发送');
  let button;const sendEnd=Date.now()+30000;
  while(Date.now()<sendEnd){button=[...document.querySelectorAll('button[data-testid="send-button"],button[aria-label="Send prompt"],button[aria-label="发送提示"],button[aria-label="发送消息"]')].find(el=>visible(el)&&!el.disabled&&el.getAttribute('aria-disabled')!=='true');if(button)break;await pause(250)}
  if(!button)throw Error('发送按钮不可用，请检查 ChatGPT 是否仍在回复或当前账号是否受限');
  if(identity()!==job.target)throw Error('对话地址已变化，未发送');
  const before=[...document.querySelectorAll('[data-message-author-role="user"]')];const prior=before.at(-1);
  const marked=await chrome.runtime.sendMessage({type:'MARK_CLICK',id:job.id});if(!marked.ok)throw Error(marked.error);clicked=true;button.click();
  const confirmEnd=Date.now()+15000;
  while(Date.now()<confirmEnd){const users=[...document.querySelectorAll('[data-message-author-role="user"]')],last=users.at(-1);if(last&&last!==prior&&normalize(last.innerText).includes(normalize(job.prompt))){await report('sent');return}await pause(300)}
  await report('uncertain','已点击发送，但无法确认提交结果。请在指定对话中核对，扩展不会自动重发。');
 }catch(error){if(job)await report(clicked?'uncertain':'error',error.message||'交接失败')}finally{state.running=false}
})();
