const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const text=value=>typeof value==='string'&&value.trim().length>0&&!/[\u0000-\u001f\u007f]/.test(value);

// Supabase restores getSession()/INITIAL_SESSION from its storage adapter.
// Capture the freshly returned provider credential synchronously before the
// durable session is sanitized. The credential itself stays in this closure.
export function createDriveAuthStorage(backing,{sessionKey='etsyStudioAuthV1',now=Date.now,tokenTtlMs=50*60*1000}={}){
 if(!backing||['getItem','setItem','removeItem'].some(method=>typeof backing[method]!=='function')||typeof now!=='function'||!Number.isFinite(tokenTtlMs)||tokenTtlMs<=0)throw new TypeError('登录存储配置无效');
 let credential=null;
 function clear(){credential=null}
 function capture(session){
  if(!object(session)||!text(session.provider_token)||!text(session.user?.id))return false;
  const issuedAt=now();if(!Number.isFinite(issuedAt))return false;
  credential={token:session.provider_token,owner:session.user.id,issuedAt,expiresAt:issuedAt+tokenTtlMs};return true;
 }
 function getAccess(owner){
  if(!text(owner)||credential?.owner!==owner)return null;
  const current=now();if(!Number.isFinite(current)||current<credential.issuedAt||current>=credential.expiresAt){clear();return null}
  return {token:credential.token,owner:credential.owner};
 }
 const storage={
  getItem(key){return backing.getItem(key)},
  setItem(key,value){
   if(key!==sessionKey)return backing.setItem(key,value);
   let session;try{session=JSON.parse(value)}catch{throw new TypeError('登录会话格式无效')}
   if(!object(session))throw new TypeError('登录会话格式无效');
   capture(session);const sanitized={...session};delete sanitized.provider_token;delete sanitized.provider_refresh_token;
   return backing.setItem(key,JSON.stringify(sanitized));
  },
  removeItem(key){if(key===sessionKey)clear();return backing.removeItem(key)}
 };
 return {storage,capture,getAccess,clear};
}
