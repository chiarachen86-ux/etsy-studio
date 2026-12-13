import {uuid,toRow} from './data.js';
import {IMAGE_TYPES} from '../extension/image-types.js';
export const imageTypes=[...IMAGE_TYPES,'其他'];
export const driveMetadataScope='https://www.googleapis.com/auth/drive.metadata.readonly';
export function today(date=new Date()){const p=Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));return `${p.year}-${p.month}-${p.day}`}
export function batchDateName(date=today()){if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('请选择有效日期');const [y,m,d]=date.split('-');if(new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date)throw Error('日期无效');return `${m}.${d}.${y.slice(-2)}`}
export function driveFolder(link){let u;try{u=new URL(link)}catch{throw Error('请填写完整的 Google Drive 文件夹链接')}const id=u.pathname.match(/\/folders\/([\w-]+)/)?.[1];if(u.protocol!=='https:'||u.hostname!=='drive.google.com'||!id)throw Error('请使用 Google Drive 文件夹链接，而不是单个文件链接');return {id,resourceKey:u.searchParams.get('resourcekey')||'',url:u.href}}
const aliases={
 '原图':['原图','original','source image'],
 '场景图':['场景图','场景','scene','lifestyle'],
 '人物场景图':['人物场景图','人宠场景图','人物场景'],
 '礼品图':['礼品图','礼物图','gift'],
 '首图':['首图','主图','main image','hero'],
 '产品细节图':['产品细节图','细节图','product detail'],
 '产品前后对比图':['产品前后对比图','前后对比图','before after comparison'],
 '前后展示图':['前后展示图'],
 '产品特点图':['产品特点图','特点图','卖点图','product features'],
 '风格选择图':['风格选择图','照片风格选择图','款式选择图','款式选择','style selection'],
 '花语图':['花语图'],
 '尺寸图':['尺寸图','尺寸','size chart','dimension'],
 '品种选择图':['品种选择图','品种选择','breed chart','breed selection'],
 '植物选择图':['植物选择图','植物选择','plant selection'],
 '字体选择图':['字体/款式选择图','字体选择图','字体选择','font selection'],
 '如何定制图':['如何定制图','如何定制','定制步骤','how to order','how to customize']
};
export function classifyName(name){
 const base=String(name).normalize('NFKC').replace(/\.[^.]+$/,'').toLowerCase();
 const matches=[];
 for(const [type,words] of Object.entries(aliases))for(const word of words){
  let start=base.indexOf(word);while(start>=0){const end=start+word.length;if(!/^[a-z]/.test(word)||(!/[a-z]/.test(base[start-1]||'')&&!/[a-z]/.test(base[end]||'')))matches.push({type,start,end});start=base.indexOf(word,start+1)}
 }
 const independent=matches.filter(a=>!matches.some(b=>b!==a&&b.start<=a.start&&b.end>=a.end&&(b.end-b.start>a.end-a.start)));
 const found=[...new Set(independent.map(m=>m.type))];
 if(found.length===1)return {type:found[0],reason:'按文件名识别'};
 if(found.length>1)return {type:'',reason:'文件名包含多种类型，请确认'};
 const custom=base.replace(/[\s_-]*\d+$/,'').trim();
 if(/^[\p{Script=Han}]{2,12}图$/u.test(custom))return {type:custom,reason:'保留文件名中的图片类型'};
 return {type:'',reason:'未识别类型，请确认'};
}
export function summarize(files){const counts={};for(const f of files){const t=f.type||'待分类';counts[t]=(counts[t]||0)+1}return counts}
export class DriveError extends Error{constructor(message,code){super(message);this.code=code}}
export async function scanFolder(link,token,{fetchImpl=fetch,onProgress=()=>{},signal,maxFiles=9000,maxFolders=1000}={}){
 if(!token)throw new DriveError('需要单独授权读取 Drive 文件名和类型','AUTH_REQUIRED');
 const root=driveFolder(link),seen=new Set(),visited=new Set(),files=[],queue=[],ignored=[];
 async function get(path,params={},resourceKey=''){
  const u=new URL('https://www.googleapis.com/drive/v3/'+path);for(const [k,v]of Object.entries(params))u.searchParams.set(k,v);
  const headers={Authorization:'Bearer '+token};if(resourceKey)headers['X-Goog-Drive-Resource-Keys']=resourceKey;
  const response=await fetchImpl(u.href,{headers,signal:signal||AbortSignal.timeout(30000)});
  if(!response.ok){let data;try{data=await response.json()}catch{}
   const reason=data?.error?.errors?.[0]?.reason||'';
   if(response.status===401||reason==='insufficientPermissions')throw new DriveError('Drive 授权已过期或权限不足，请重新授权后读取','AUTH_REQUIRED');
   if(reason==='accessNotConfigured'||reason==='SERVICE_DISABLED')throw new DriveError('当前 Google Cloud 项目尚未启用 Google Drive API','API_DISABLED');
   throw new DriveError('无法完整读取文件夹，请确认当前 Google 账号有访问权限后重试。'+(data?.error?.message?' '+data.error.message:''),'READ_FAILED');
  }
  return response.json();
 }
 const meta=await get('files/'+root.id,{fields:'id,name,mimeType,webViewLink',supportsAllDrives:'true'},root.resourceKey?root.id+'/'+root.resourceKey:'');
 if(meta.mimeType!=='application/vnd.google-apps.folder')throw Error('链接指向的不是文件夹');
 queue.push({id:root.id,path:meta.name,resourceKey:root.resourceKey});
 for(let at=0;at<queue.length;at++){
  const folder=queue[at];if(visited.has(folder.id))continue;visited.add(folder.id);if(visited.size>maxFolders)throw Error('子文件夹超过统计上限，请缩小范围');
  let pageToken='';const pages=new Set();
  do{
   const data=await get('files',{q:`'${folder.id}' in parents and trashed = false`,fields:'nextPageToken,incompleteSearch,files(id,name,mimeType,webViewLink,resourceKey,shortcutDetails)',pageSize:'1000',supportsAllDrives:'true',includeItemsFromAllDrives:'true',...(pageToken?{pageToken}:{})},folder.resourceKey?folder.id+'/'+folder.resourceKey:'');
   if(data.incompleteSearch)throw Error('Drive 返回了不完整结果，请缩小范围后重试；本次统计未保存');
   for(const original of data.files||[]){
    let f=original;
    if(f.mimeType==='application/vnd.google-apps.shortcut'){
     const target=f.shortcutDetails?.targetId;if(!target)throw Error('无法解析快捷方式：'+f.name);
     f=await get('files/'+target,{fields:'id,name,mimeType,webViewLink,resourceKey',supportsAllDrives:'true'},f.shortcutDetails.targetResourceKey?target+'/'+f.shortcutDetails.targetResourceKey:'');
    }
    if(f.mimeType==='application/vnd.google-apps.folder'){queue.push({id:f.id,path:folder.path+'/'+f.name,resourceKey:f.resourceKey||''});continue}
    if(seen.has(f.id))continue;seen.add(f.id);
    if(!f.mimeType?.startsWith('image/')){ignored.push({name:f.name,mimeType:f.mimeType});continue}
    const classification=classifyName(f.name);files.push({id:f.id,name:f.name,mimeType:f.mimeType,path:folder.path,type:classification.type,reason:classification.reason,url:f.webViewLink||`https://drive.google.com/file/d/${f.id}/view`});
    if(files.length>maxFiles)throw Error(`图片超过 ${maxFiles} 张，请分批读取`);
   }
   pageToken=data.nextPageToken||'';if(pageToken&&pages.has(pageToken))throw Error('Drive 分页异常，统计已停止');if(pageToken)pages.add(pageToken);
   onProgress({files:files.length,folders:visited.size});
  }while(pageToken);
 }
 return {folderId:root.id,folderName:meta.name,url:root.url,files,ignored,folderCount:visited.size,scannedAt:new Date().toISOString(),complete:true};
}
export function folderImport(draft,scan,makeId=uuid){
 if(!scan?.complete||driveFolder(draft.folder).id!==scan.folderId)throw Error('请先完整读取当前文件夹');
 if(!scan.files.length)throw Error('文件夹中没有图片');
 if(scan.files.some(f=>!f.type?.trim()))throw Error('请先确认所有图片的类型');
 if(!draft.productName?.trim())throw Error('请填写产品名称');
 const batch={...draft,id:makeId(),name:batchDateName(draft.date),sourceType:'folder',doc:''},product={id:makeId(),batch:batch.id,name:draft.productName.trim(),folder:draft.folder,source:draft.folder,type:'',notes:''};
 const counts=summarize(scan.files),taskIds=new Map(),ops=[];
 const summary={counts,total:scan.files.length,ignored:scan.ignored.length,scannedAt:scan.scannedAt,classification:'filename'};
 ops.push({table:'batches',action:'insert',row:{...toRow('batch',batch),source_summary:{...summary,saveAddress:batch.saveAddress?.trim()||''}}});
 ops.push({table:'products',action:'insert',row:toRow('product',product)});
 for(const [type,planned] of Object.entries(counts)){
  const task={id:makeId(),product:product.id,type,planned,done:0,status:'待开始',notes:'按文件夹现有图片数量建立，完成数量待人工确认。'};taskIds.set(type,task.id);ops.push({table:'task_groups',action:'insert',row:toRow('task',task)});
 }
 for(const f of scan.files)ops.push({table:'image_assets',action:'insert',row:{id:makeId(),product_id:product.id,task_group_id:taskIds.get(f.type),image_name:f.name,image_type:f.type,drive_file_id:f.id,drive_url:f.url,status:'待检查'}});
 if(ops.length>10000)throw Error('记录超过单次保存上限，请缩小文件夹范围');
 return {ops,batchId:batch.id,summary};
}
