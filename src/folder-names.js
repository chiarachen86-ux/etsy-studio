export function folderKey(folder){
 const match=String(folder.url||'').match(/\/folders\/([^/?#]+)/);
 return match?'drive:'+match[1]:'name:'+String(folder.sourceName||folder.name||'');
}
export function folderName(summary,folder){return summary.folderNameOverrides?.[folderKey(folder)]||summary.folderNameOverrides?.['name:'+String(folder.sourceName||folder.name||'')]||folder.name||'未命名文件夹'}
export function renameFolder(summary,key,value){
 const name=String(value||'').trim();if(!name||name.length>150||/[\r\n]/.test(name))throw Error('文件夹名称需为 1–150 个字，不能换行');
 const folders=[...(summary.analysis?.folders||[]),...(summary.analysis?.groups||[])];
 const target=folders.find(f=>folderKey(f)===key);
 if(!target)throw Error('文件夹已变化，请刷新后重试');
 if(folders.some(f=>folderKey(f)!==key&&(f.sourceName||f.name)!==(target.sourceName||target.name)&&folderName(summary,f)===name))throw Error('该批次已有同名文件夹，请使用不同名称');
 return {...summary,folderNameOverrides:{...summary.folderNameOverrides,[key]:name,['name:'+String(target.sourceName||target.name)]:name}};
}
