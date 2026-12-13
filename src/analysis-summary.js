// Read numeric tables as data; prose never becomes executable instructions.
import {IMAGE_TYPES} from '../extension/image-types.js';
export const summaryTypes=IMAGE_TYPES;
const clean=s=>String(s??'').replace(/\s+/g,'').trim();
export function summaryType(value){const s=clean(value);if(/不含原图|合计|总计/.test(s))return null;if(summaryTypes.includes(s))return s;if(/照片风格|黑白.*彩色|风格选择|款式选择/.test(s))return '风格选择图';if(/人物场景|人宠场景/.test(s))return '人物场景图';if(/产品前后对比|前后对比/.test(s))return '产品前后对比图';if(/前后展示/.test(s))return '前后展示图';if(/产品细节|细节图/.test(s))return '产品细节图';if(/产品特点|特点图|卖点图/.test(s))return '产品特点图';if(/品种选择/.test(s))return '品种选择图';if(/植物选择|选植物择|chooseyourplant/i.test(s))return '植物选择图';if(/字体/.test(s))return '字体选择图';if(/如何定制|定制步骤/.test(s))return '如何定制图';if(/花语/.test(s))return '花语图';if(/尺寸/.test(s))return '尺寸图';if(/首图|主图/.test(s))return '首图';if(/礼品|礼物/.test(s))return '礼品图';if(/场景/.test(s))return '场景图';if(/^原图/.test(s))return '原图';return null}
export function count(value){const s=clean(value).replace(/[🔴🟢🟡]/gu,'');const m=s.match(/^(\d+)(?:张|个|条)?$/);return m?Number(m[1]):null}
function docId(value){try{const u=new URL(value);return u.hostname==='docs.google.com'?u.pathname.match(/\/document\/d\/([^/]+)/)?.[1]:u.href.split('#')[0]}catch{return null}}
export function parseAnalysis(payload,documentUrl){
 if(!payload||payload.pending)throw Error('ChatGPT 仍在分析，请稍后同步');
 const expected=docId(documentUrl);if(!expected||!payload.userLinks?.some(u=>docId(u)===expected))throw Error('最新回复对应的文档与该批次不一致，未覆盖统计');
 const types=Object.fromEntries(summaryTypes.map(t=>[t,{planned:0,existing:0}]));
 let folders=[],folderCount=null,plannedTotal=null,existingTotal=null,found=false,fixed=false;
 const warnings=[];
 for(const table of payload.tables||[]){
  const rows=table.rows||[],headers=rows[0]?.map(clean)||[];if(rows.length<2)continue;
  // The fixed eight-item summary is a horizontal table with one data row.
  if(headers.some(h=>/^文件夹(?:数|数量)?$/.test(h))&&headers.filter(h=>summaryType(h)).length>=5){
   const values=rows.at(-1);let valid=true;
   const entries=headers.map((h,i)=>({name:h,type:summaryType(h),n:count(values[i])}));
   for(const e of entries)if((e.type||/^文件夹/.test(e.name))&&e.n===null)valid=false;
   if(valid){fixed=true;for(const e of entries){if(/^文件夹/.test(e.name))folderCount=e.n;else if(e.type)types[e.type].existing=e.n;}found=true;}
   continue;
  }
  const folderColumn=headers.findIndex(h=>h==='文件夹'||h==='文件夹链接');
  if(folderColumn>=0){
   const nameColumn=headers.findIndex(h=>/产品品类|品类名称|产品名称/.test(h));
   const entries=rows.slice(1).filter(r=>r[folderColumn]&&!/合计|总计/.test(r[0])).map(r=>({name:String(r[nameColumn>=0?nameColumn:folderColumn]).slice(0,150),url:(table.links||[]).find(l=>l.row===rows.indexOf(r)&&l.column===folderColumn&&/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\//.test(l.url))?.url||''}));
   if(entries.length){folders=entries;folderCount=entries.length;found=true}
  }
  const typeColumn=headers.findIndex(h=>/图片类型|图片名称|统计项|^项目$/.test(h));if(typeColumn<0)continue;
  const explicitColumns=[{channel:'planned',c:headers.findIndex(h=>/需求计划|计划数量|^计划$/.test(h))},{channel:'existing',c:headers.findIndex(h=>/已有文件|已有数量|现有数量|实际数量/.test(h))}].filter(x=>x.c>=0);
  if(explicitColumns.length){
   for(const {channel,c} of explicitColumns){const bucket={};for(const row of rows.slice(1)){const label=clean(row[typeColumn]),type=summaryType(label),n=count(row[c]);if(/^文件夹(?:数|数量)?$/.test(label)&&n!==null){folderCount=n;found=true}if(type){bucket[type]=(bucket[type]??0)+(n??0);found=true}}for(const [type,n] of Object.entries(bucket))types[type][channel]=n;}
   continue;
  }
  const heading=clean(table.heading),isExisting=/现有|已有|检查结果|当前|文件.*统计|最终.*汇总|最终.*统计/.test(heading);
  const totalColumn=headers.findIndex((h,i)=>i!==typeColumn&&/合计|总数|总量/.test(h));
  const numericColumns=headers.map((h,i)=>i).filter(i=>i!==typeColumn);
  const columns=totalColumn>=0?[totalColumn]:/每个品类|每品类/.test(headers.join(''))?numericColumns.slice(-1):numericColumns;
  const channel=isExisting||(/统计项|^项目$/.test(headers[typeColumn])&&!/计划|需求数量/.test(heading))?'existing':'planned';
  const bucket={};
  // A plain two-column quantity table may describe files or a plan; use its heading.
  for(const row of rows.slice(1)){
   const label=clean(row[typeColumn]);const ns=columns.map(i=>count(row[i]));if(!ns.length||ns.some(n=>n===null))continue;const n=ns.reduce((a,b)=>a+b,0);
   if(/^文件夹(?:数|数量)?$/.test(label)){folderCount=n;found=true;continue}
   if(/^合计$|^总计$|^总数量$/.test(label)){if(channel==='existing')existingTotal=n;else plannedTotal=n;found=true;continue}
   const type=summaryType(label);if(!type)continue;bucket[type]=(bucket[type]??0)+n;found=true;
  }
  for(const [type,n] of Object.entries(bucket))types[type][channel]=n;
 }
 if(!found)throw Error('最新回复没有可识别的数量表格，保留原统计');
 const text=String(payload.text||'');
 if(folderCount===null){const m=text.match(/文件夹(?:数量|数)[：:\s]*(\d+)\s*个/);if(m)folderCount=+m[1]}
 if(fixed){plannedTotal=null;existingTotal=null;for(const type of summaryTypes)types[type].planned=0;}
 if(!fixed&&/建议|推荐配置|没有明确规定/.test(text))warnings.push('计划含 ChatGPT 建议数量，需按实际需求确认');
 const groups=groupFolders(payload.tables||[],folders,folderCount,types);
 if(!fixed&&groups.length&&groups.length===folderCount)for(const channel of ['planned','existing'])if(groups.every(g=>g.countChannels?.includes(channel)))for(const type of summaryTypes)types[type][channel]=groups.reduce((sum,g)=>sum+g.types[type][channel],0);
 return {version:2,folderCount,folders,groups,types,plannedTotal,existingTotal,warnings,source:'chatgpt',documentUrl,syncedAt:new Date().toISOString(),replyTitle:String(payload.title||'最新需求分析').slice(0,200)};
}
export function fixedSummaryPayload(text,documentUrl){
 const lines=String(text).trim().split(/\r?\n/).filter(s=>s.trim());
 const rows=lines.map(line=>line.trim().replace(/^\||\|$/g,'').split(line.includes('|')?'|':'\t').map(s=>s.trim())).filter(row=>!row.every(s=>/^:?-+:?$/.test(s)));
 if(rows[0]?.length>=2&&/^文件夹(?:名称)?$/.test(rows[0][0])&&rows.length>1){
  if(rows[0].slice(1).some(h=>!summaryType(h))||new Set(rows[0].slice(1).map(summaryType)).size!==rows[0].length-1||rows.slice(1).some(r=>r.length!==rows[0].length||!r[0]||r.slice(1).some(v=>count(v)===null)))throw Error('逐文件夹表格需包含文件夹名称和图片品类的非负整数数量');
  const names=rows.slice(1).map(r=>r[0]);if(new Set(names).size!==names.length)throw Error('文件夹名称不能重复');
  const matrix=[['图片类型',...names],...rows[0].slice(1).map((type,c)=>[type,...rows.slice(1).map(r=>r[c+1])])];
  return {userLinks:[documentUrl],text:'粘贴自 ChatGPT 的逐文件夹已有文件统计',title:'逐文件夹统计',tables:[{heading:'文件夹清单',rows:[['产品品类','文件夹'],...names.map(n=>[n,n])]},{heading:'逐文件夹现有图片统计',rows:matrix}]};
 }
 if(rows.length!==2||rows[0].length<2||rows[1].length!==rows[0].length||!/^文件夹(?:数|数量)?$/.test(rows[0][0])||rows[0].slice(1).some(h=>!summaryType(h))||new Set(rows[0].slice(1).map(summaryType)).size!==rows[0].length-1)throw Error('请粘贴包含文件夹数、图片品类表头和一行数量的完整表格');
 if(rows[1].some(v=>count(v)===null))throw Error('这份固定汇总需填写非负整数；未确认的数量请先在 ChatGPT 中核对');
 return {userLinks:[documentUrl],text:'粘贴自 ChatGPT 的已有文件固定统计',title:'最新需求固定汇总',tables:[{heading:'最终已有文件统计',rows}]};
}

function groupFolders(tables,folders,folderCount,totals){
 const key=s=>clean(s).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g,'');
 const groups=folders.map(f=>({...f,types:Object.fromEntries(summaryTypes.map(t=>[t,{planned:0,existing:0}]))}));
 const match=value=>{const v=key(value);if(v.length<2)return null;const matches=groups.filter(g=>key(g.name).includes(v)||v.includes(key(g.name)));return matches.length===1?matches[0]:null};
 for(const table of tables){
  const rows=table.rows||[],heads=rows[0]||[],tc=heads.findIndex(h=>/图片类型|图片名称|统计项|^项目$/.test(clean(h)));if(tc<0)continue;
  const existing=/现有|已有|检查结果|实际|文件.*统计/.test(clean(table.heading));
  const channel=existing||!/计划|建议|制作需求/.test(clean(table.heading))?'existing':'planned';
  const columns=heads.map((h,c)=>({c,group:c!==tc?match(h):null})).filter(x=>x.group);
  if(!columns.length){const group=match(table.heading);if(group)for(let c=0;c<heads.length;c++)if(c!==tc&&/数量|计划|已有|现有/.test(heads[c]))columns.push({c,group,channel:/已有|现有/.test(heads[c])?'existing':/计划/.test(heads[c])?'planned':channel})}
  for(const {c,group,channel:columnChannel} of columns){const values={};for(const row of rows.slice(1)){const type=summaryType(row[tc]),n=count(row[c]);if(type&&n!==null)values[type]=(values[type]??0)+n}if(Object.keys(values).length){group.countChannels=[...new Set([...(group.countChannels||[]),columnChannel||channel])];for(const [t,n] of Object.entries(values))group.types[t][columnChannel||channel]=n;}}
 }
 // A confirmed zero across the complete folder set also confirms each folder is zero.
 if(groups.length===folderCount)for(const type of summaryTypes)if(totals[type].existing===0)for(const g of groups)g.types[type].existing=0;
 return groups;
}

// Requirement plans deliberately have no fallback to inventory or suggested quotas.
export function parseRequirementPlan(payload,documentUrl){
 if(!payload||payload.pending)throw Error('ChatGPT 仍在分析，请稍后同步');
 const expected=docId(documentUrl);if(!expected||!payload.userLinks?.some(u=>docId(u)===expected))throw Error('最新回复对应的文档与该批次不一致，未覆盖计划');
 const tables=payload.latestTables||payload.tables||[],text=String(payload.latestText??payload.text??'');
 const folders=[];const add=(name,url='')=>{name=String(name||'').trim().replace(/^\d+[.、)）]\s*/,'');if(!name)return null;let f=folders.find(f=>url&&f.url===url||f.name===name);if(!f){f={name,url,types:Object.fromEntries(summaryTypes.map(t=>[t,{planned:0}]))};folders.push(f)}else if(url)f.url=url;return f};
 for(const table of tables){const rows=table.rows||[],heads=rows[0]?.map(clean)||[];const nc=heads.findIndex(h=>/^(文件夹名称|产品品类|品类名称|产品名称)$/.test(h)),uc=heads.findIndex(h=>/文件夹链接|^链接$|^文件夹$/.test(h));if(nc<0||uc<0)continue;for(let r=1;r<rows.length;r++){if(/合计|总计/.test(rows[r][nc]))continue;const link=table.links?.find(l=>l.row===r&&l.column===uc&&/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\//.test(l.url));add(rows[r][nc],link?.url||'')}}
 const matched=new Set();
 for(const table of tables){const rows=table.rows||[],heads=rows[0]?.map(clean)||[];if(rows.length<2||/建议|推荐|估算/.test(table.heading||''))continue;const tc=heads.findIndex(h=>/统计项目|统计项|图片类型|图片品类|^项目$/.test(h));if(tc<0)continue;
  const heading=String(table.heading||'').trim(),marker=heading.match(/文件夹\s*[：:]\s*(.+)$/),folder=marker?add(marker[1],table.headingLinks?.find(l=>/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\//.test(l.url))?.url||''):folders.find(f=>clean(heading).includes(clean(f.name)));
  const pc=heads.findIndex(h=>/^(需求计划|需求数量|计划数量)$/.test(h));
  const columns=folder&&pc>=0?[{c:pc,folder}]:/需求计划|文档需求/.test(heading)?heads.map((h,c)=>({c,folder:c!==tc?folders.find(f=>clean(f.name)===h):null})).filter(x=>x.folder):[];
  for(const {c,folder:f} of columns){let recognized=false;const values={};for(const row of rows.slice(1)){const type=summaryType(row[tc]);if(!type)continue;const n=count(row[c]);if(n===null&&clean(row[c])!=='未注明'&&clean(row[c])!=='未提供')throw Error('需求计划表中有无效数量，未覆盖计划');values[type]=(values[type]??0)+(n??0);recognized=true}if(recognized){matched.add(f);for(const [type,n] of Object.entries(values))f.types[type].planned=n}}
 }
 const totalMatch=text.match(/文件夹(?:总数|数量|数)[：:\s]*(\d+)\s*个?/),declared=totalMatch?Number(totalMatch[1]):null;
 if(!matched.size){if(declared===0)return {version:3,mode:'document-plan',folderCount:0,folders:[],groups:[],types:Object.fromEntries(summaryTypes.map(t=>[t,{planned:0}])),plannedTotal:0,warnings:[],documentUrl,syncedAt:new Date().toISOString(),source:'chatgpt'};throw Error('最新回复不是逐文件夹的文档需求计划，请点击“分析需求”重新提取；不会把已有文件数用作计划')}
 if(folders.some(f=>!matched.has(f))||declared!==null&&declared!==folders.length)throw Error('逐文件夹需求计划尚不完整，保留原计划');
 const types=Object.fromEntries(summaryTypes.map(t=>[t,{planned:folders.reduce((sum,f)=>sum+f.types[t].planned,0)}]));
 return {version:3,mode:'document-plan',folderCount:folders.length,folders:folders.map(({name,url})=>({name,url})),groups:folders,types,plannedTotal:summaryTypes.reduce((sum,t)=>sum+types[t].planned,0),warnings:[],documentUrl,syncedAt:new Date().toISOString(),source:'chatgpt',replyTitle:String(payload.title||'文档需求计划').slice(0,200)};
}
export function requirementPlanPayload(text,documentUrl){
 const payload=fixedSummaryPayload(text,documentUrl);
 if(!/^文件夹(?:名称)?[\t|]/.test(String(text).trim().replace(/^\|\s*/,'')))throw Error('请粘贴第一列为文件夹名称的逐文件夹需求计划表');
 return {...payload,text:'需求计划仅依据需求文档',tables:payload.tables.map(table=>({...table,heading:table.heading.replace('现有图片统计','需求计划')}))};
}
