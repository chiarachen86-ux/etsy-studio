(()=>{
 const turns=[...document.querySelectorAll('article[data-turn],article[data-testid^="conversation-turn-"]')];
 const messages=turns.length?turns:[...document.querySelectorAll('[data-message-author-role]')];
 const role=el=>el.getAttribute('data-turn')||el.getAttribute('data-message-author-role')||el.querySelector('[data-message-author-role]')?.getAttribute('data-message-author-role');
 const last=messages.at(-1);if(!last)return {error:'对话内容尚未加载，请打开指定对话后再同步'};if(role(last)!=='assistant')return {pending:true};
 const prior=messages.slice(0,-1).reverse().find(el=>role(el)==='user'&&/https:\/\/docs\.google\.com\/document\/d\//.test(el.innerText));
 if(!prior)return {error:'找不到最新回复对应的需求链接'};
 if([...document.querySelectorAll('button[data-testid="stop-button"],button[aria-label="停止流式传输"],button[aria-label="Stop streaming"]')].some(el=>el.getClientRects().length&&!el.hidden))return {pending:true};
 const tables=[...last.querySelectorAll('table')].slice(0,30).map(table=>{
  const headings=[...last.querySelectorAll('h1,h2,h3,h4')].filter(h=>!!(h.compareDocumentPosition(table)&Node.DOCUMENT_POSITION_FOLLOWING));
  const rows=[...table.querySelectorAll('tr')].slice(0,150),links=[];
  const values=rows.map((row,r)=>[...row.querySelectorAll('th,td')].slice(0,20).map((cell,c)=>{for(const a of cell.querySelectorAll('a[href]'))links.push({row:r,column:c,url:a.href});return cell.innerText.slice(0,500)}));
  const heading=headings.at(-1);return {heading:heading?.innerText||'',headingLinks:heading?[...heading.querySelectorAll('a[href]')].map(a=>({url:a.href})):[],rows:values,links};
 });
 const userLinks=[...prior.querySelectorAll('a[href]')].map(a=>a.href);
 // Include plain HTTPS URLs when the composer did not turn them into anchors.
 userLinks.push(...(prior.innerText.match(/https:\/\/[^\s<>]+/g)||[]));
 const start=messages.indexOf(prior);
 // A follow-up can refine the same document without repeating its URL. Include
 // prior tables for that document, then let the final reply override a category.
 const related=messages.slice(start+1).filter(el=>role(el)==='assistant');
 const earlier=related.slice(0,-1).flatMap(el=>[...el.querySelectorAll('table')].map(table=>{
  const headings=[...el.querySelectorAll('h1,h2,h3,h4')].filter(h=>!!(h.compareDocumentPosition(table)&Node.DOCUMENT_POSITION_FOLLOWING));
  const rows=[...table.querySelectorAll('tr')],links=[];
  return {heading:headings.at(-1)?.innerText||'',rows:rows.map((row,r)=>[...row.querySelectorAll('th,td')].map((cell,c)=>{for(const a of cell.querySelectorAll('a[href]'))links.push({row:r,column:c,url:a.href});return cell.innerText.slice(0,500)})),links};
 }));
 return {pending:false,latestTables:tables,latestText:last.innerText.slice(0,50000),title:last.querySelector('h1,h2,h3')?.innerText||'',text:related.map(el=>el.innerText).join('\n').slice(-50000),userLinks,tables:[...earlier,...tables].slice(-40)};
})();
