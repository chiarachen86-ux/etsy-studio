const releasePattern=/^[A-Za-z0-9._-]{1,80}$/;
export function checkedRelease(data){
 if(!data||typeof data.version!=='string'||!/^\d+\.\d+\.\d+$/.test(data.version)||typeof data.release!=='string'||!releasePattern.test(data.release)||typeof data.asset!=='string'||!/^assets\/app-[A-Za-z0-9_-]+\.js$/.test(data.asset))throw Error('版本信息无效');
 return data;
}
export function appUpdateUrl(currentUrl,siteUrl,release,nonce=Date.now()){
 const current=new URL(currentUrl),site=new URL(siteUrl);
 if(current.origin!==site.origin||current.pathname!==site.pathname||!releasePattern.test(release)||!Number.isSafeInteger(nonce)||nonce<0)throw Error('更新地址无效');
 if(current.searchParams.has('code')||current.searchParams.has('state'))throw Error('请先完成 Google 授权，再更新工作台');
 current.searchParams.set('_release',release);current.searchParams.set('_fresh',String(nonce));return current.href;
}
