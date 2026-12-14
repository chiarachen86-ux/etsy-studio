const nonempty=value=>typeof value==='string'&&value.trim().length>0&&!/[\u0000-\u001f\u007f]/.test(value);
const ownerOf=session=>nonempty(session?.user?.id)?session.user.id:null;

export function createPasswordRecoveryState(href){
 let url;try{if(typeof href!=='string')throw new TypeError();url=new URL(href)}catch{throw new TypeError('密码重置地址无效')}
 const fragment=new URLSearchParams(url.hash.slice(1));
 const recoveryHash=fragment.getAll('type').length===1&&fragment.get('type')==='recovery';
 const tokenPresent=key=>fragment.getAll(key).length===1&&nonempty(fragment.get(key));
 const flowType=recoveryHash&&tokenPresent('access_token')&&tokenPresent('refresh_token')?'implicit':'pkce';
 let intent=url.searchParams.getAll('password_recovery').includes('1')||fragment.getAll('type').includes('recovery'),owner=null,closed=false;
 function finish(){intent=false;owner=null;closed=true}
 function active(session){
  const current=ownerOf(session);
  if(owner&&current&&owner!==current)finish();
  return !closed&&intent&&!!owner&&current===owner;
 }
 function observe(event,session){
  if(closed)return false;
  if(event==='SIGNED_OUT'){finish();return false}
  const current=ownerOf(session);
  if(owner&&current&&owner!==current){finish();return false}
  if(event==='PASSWORD_RECOVERY'&&current){intent=true;owner=current}
  return active(session);
 }
 return {flowType,hasIntent:()=>intent,observe,active,pending:()=>!closed&&intent&&!owner,finish};
}
