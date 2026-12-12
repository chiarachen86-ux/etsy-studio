// Supports both the classic composer and the newer Work-mode editor.
(()=>{
 const roots=()=>{
  const found=[document],seen=new Set(found);
  for(let i=0;i<found.length&&i<30;i++)for(const el of found[i].querySelectorAll('*')){
   let root=el.shadowRoot;
   if(!root&&el.tagName==='IFRAME')try{root=el.contentDocument}catch{}
   if(root&&!seen.has(root)){seen.add(root);found.push(root)}
  }
  return found;
 };
 const all=selector=>roots().flatMap(root=>[...root.querySelectorAll(selector)]);
 const visible=el=>!!el&&el.getClientRects().length>0&&el.getAttribute('aria-hidden')!=='true';
 function editor(){
  const candidates=all('textarea,[contenteditable="true"],[contenteditable="plaintext-only"],[role="textbox"]').filter(el=>visible(el)&&!el.disabled&&!el.readOnly&&!el.closest('[role="dialog"]'));
  const score=el=>{
   const name=[el.id,el.getAttribute('aria-label'),el.getAttribute('placeholder'),el.getAttribute('data-placeholder')].join(' ');
   return (/prompt-textarea/.test(name)?10000:0)+(/使用\s*ChatGPT|Message\s*ChatGPT|发送消息|询问.*ChatGPT|Ask anything/i.test(name)?5000:0)+(el.closest('form')?1000:0)+Math.max(0,el.getBoundingClientRect().top);
  };
  return candidates.sort((a,b)=>score(b)-score(a))[0];
 }
 function send(editor){return all('button').find(button=>{
  if(!visible(button)||button.disabled||button.getAttribute('aria-disabled')==='true')return false;
  const label=button.getAttribute('aria-label')||button.getAttribute('title')||button.innerText||'';
  return button.getAttribute('data-testid')==='send-button'||/^(Send(?: prompt| message)?|发送(?:提示|消息)?)$/i.test(label.trim())||(button.type==='submit'&&!!editor?.closest('form')&&button.closest('form')===editor.closest('form'));
 })}
 globalThis.__etsyComposer={all,visible,editor,send};
})();
