import {folderPlans,planTotal} from './folder-plans.js';
import {folderKey,folderName} from './folder-names.js';
import {summaryTypes} from './analysis-summary.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=n=>Number.isInteger(n)&&n>=0?String(n):'0';
export function overviewPanel(db,statuses={}){
 const sums=db.batches.map(b=>{const ps=db.products.filter(p=>p.batch===b.id),ts=db.tasks.filter(t=>ps.some(p=>p.id===t.product)),a=b.sourceSummary?.analysis;return {b,ps,ts,a,planned:planTotal(b.sourceSummary)??(ts.length?ts.reduce((s,t)=>s+ +t.planned,0):0),done:ts.reduce((s,t)=>s+ +t.done,0)}});
 const planned=sums.reduce((s,x)=>s+x.planned,0),done=sums.reduce((s,x)=>s+x.done,0),products=sums.reduce((s,x)=>s+(x.ps.length||x.a?.folderCount||0),0);
 const metrics=[['生产批次',db.batches.length],['产品 / 文件夹',products],['计划图片',planned],['已完成图片',done]];
 return '<section class="panel recent-production"><h3>最近生产批次</h3><div class="stats overview-stats">'+metrics.map(([label,n])=>'<div class="overview-metric"><div class="stat-label">'+label+'</div><div class="stat-value">'+n+'</div></div>').join('')+'</div>'+sums.sort((a,b)=>b.b.date.localeCompare(a.b.date)).map(({b,ps,a,planned,done})=>{
 const pc=planned?Math.round(done/planned*100):0;
 const documentBatch=(b.sourceType||'document')==='document'&&b.doc;
 const actions='<div class="batch-actions">'+(documentBatch?'<button class="btn primary" data-action="analyze-document" data-id="'+esc(b.id)+'">分析需求</button><button class="btn" data-action="sync-analysis" data-id="'+esc(b.id)+'">同步最新需求</button>':'')+'<button class="btn" data-action="edit-batch" data-id="'+esc(b.id)+'">编辑</button><button class="btn danger" data-action="del" data-kind="batches" data-id="'+esc(b.id)+'">删除</button></div>';
 let html='<article class="batch production-batch"><div class="row batch-title"><div><span class="batch-label">生产批次</span><h3 class="batch-name">'+esc(b.name)+'</h3><span class="batch-date">批次日期：'+esc(b.date)+'</span></div>'+actions+'</div><div class="bar"><span style="width:'+Math.min(pc,100)+'%"></span></div><div class="row muted"><span>'+ps.length+' 个已建产品 · '+planned+' 张计划</span><span>已完成 '+done+'/'+planned+'</span></div>';
 if(b.doc&&b.sourceType!=='folder')html+='<div class="toolbar"><button class="link" data-action="paste-analysis" data-id="'+esc(b.id)+'">粘贴需求计划</button></div>';
 if(a){
  html+='<div class="row analysis-meta"><strong>最新需求 · '+number(a.folderCount)+' 个文件夹</strong><span class="muted">同步于 '+esc(new Date(a.syncedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}))+'</span></div>';
  const nameEditor=f=>{const name=folderName(b.sourceSummary,f),key=folderKey(f);return '<span class="folder-name-editor" data-folder-editor data-batch-id="'+esc(b.id)+'" data-folder-key="'+esc(key)+'"><span data-folder-label>'+esc(name)+'</span><input hidden data-folder-input aria-label="修改文件夹名称" maxlength="150" value="'+esc(name)+'"><button class="link" data-action="edit-folder-name">修改</button><button hidden class="btn primary" data-action="confirm-folder-name">确认</button><button hidden class="link" data-action="cancel-folder-name">取消</button></span>'};
  if(a.folders?.length)html+='<div class="folder-links">'+a.folders.map(f=>nameEditor(f)+(f.url&&/^https:\/\/drive\.google\.com\//.test(f.url)?' <a target="_blank" rel="noopener noreferrer" href="'+esc(f.url)+'">打开 ↗</a>':'')).join('')+'</div>';
  const countTable=(values,folder)=>'<div class="tablewrap"><table class="analysis-counts"><thead><tr><th>统计项目</th><th>需求计划</th></tr></thead><tbody>'+summaryTypes.map(type=>'<tr><td>'+type+'</td><td>'+'<span data-plan-label>'+number(values?.[type]?.planned)+'</span><input hidden data-plan-input data-type="'+esc(type)+'" aria-label="'+esc(folderName(b.sourceSummary,folder)+' '+type+'需求计划')+'" type="number" min="0" step="1" value="'+number(values?.[type]?.planned)+'" style="width:110px">'+'</td></tr>').join('')+'</tbody></table></div>';
  if(a.mode!=='document-plan')html+='<p class="notice">原数据为图片盘点，请点击“分析需求”按文档重新提取需求计划。</p>';
  const groups=a.groups?.length?a.groups:a.folders?.map(f=>({...f,types:{}}))||[];
  if(groups.length){html+='<div class="folder-groups">'+groups.map((g,i)=>'<section class="folder-group" data-plan-editor data-batch-id="'+esc(b.id)+'" data-folder-key="'+esc(folderKey(g))+'"><h4>'+(i+1)+'. '+nameEditor(g)+'</h4><div class="toolbar"><button class="btn" data-action="edit-folder-plan">修改数量</button><button hidden class="btn primary" data-action="confirm-folder-plan">确认数量</button><button hidden class="btn" data-action="cancel-folder-plan">取消</button></div>'+countTable(folderPlans(b.sourceSummary,g),g)+'</section>').join('')+'</div>'}
  else html+='<p class="notice">已识别 '+number(a.folderCount)+' 个文件夹；逐文件夹名称和数量明细待同步。总数不会平均分配到文件夹。</p>';
  html+='<p class="muted">需求计划按文档提取；未注明填 0。可手动修改数量并确认，后续同步保留手动数量。</p>'+(a.warnings||[]).map(w=>'<p class="notice">'+esc(w)+'</p>').join('');
 }else html+='<p class="muted">尚未同步需求统计。打开指定 ChatGPT 对话后，点击“同步最新需求”。</p>';
 return html+'<p class="muted" role="status" data-sync-status="'+esc(b.id)+'">'+esc(statuses[b.id]||'')+'</p></article>';
 }).join('')+(sums.length?'':'<p class="empty">暂无生产批次</p>')+'</section>';
}
