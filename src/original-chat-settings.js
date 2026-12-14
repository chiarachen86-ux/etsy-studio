import {canonicalTarget} from '../extension/core.js';

export const ORIGINAL_CHAT_METADATA_KEY='etsy_original_generation_chat_url';
export const FOLDER_CHAT_METADATA_KEY='etsy_folder_creation_chat_url';

export function normalizeOriginalChat(value){
 if(typeof value!=='string'||value.length>4096||/[\u0000-\u001f\u007f\u2028\u2029]/.test(value))throw Error('原图制作对话链接无效');
 try{return canonicalTarget(value.trim())}catch{throw Error('原图制作对话须为已有 ChatGPT 对话的完整 HTTPS 链接')}
}

function validTarget(value){try{return normalizeOriginalChat(value)}catch{return ''}}

// Account metadata and batch settings are private inputs. No conversation ID
// or account-specific destination belongs in this shared module.
export function pickFixedOriginalChat(user,batches=[]){
 const configured=validTarget(user?.user_metadata?.[ORIGINAL_CHAT_METADATA_KEY]);if(configured)return configured;
 const targets=new Set();
 for(const batch of Array.isArray(batches)?batches:[]){
  for(const value of [batch?.originalGenerationTarget,batch?.sourceSummary?.originalGenerationTarget]){
   const target=validTarget(value);if(target)targets.add(target);
  }
 }
 return targets.size===1?[...targets][0]:'';
}

export function hydrateOriginalChat(batches,target){
 if(!Array.isArray(batches))throw new TypeError('批次列表无效');
 const empty=target===undefined||target===null||typeof target==='string'&&!target.trim();
 const fixed=empty?'':normalizeOriginalChat(target);
 return batches.map(batch=>({...batch,...(fixed?{originalGenerationTarget:fixed}:{})}));
}

export function originalChatFromFragment(fragment=''){
 if(typeof fragment!=='string')throw new TypeError('原图对话配置地址无效');
 const values=new URLSearchParams(fragment.replace(/^#/,'' )).getAll('original_chat');
 if(!values.length)return '';
 if(values.length!==1)throw Error('原图对话配置地址包含重复目标');
 return normalizeOriginalChat(values[0]);
}
export function folderChatFromFragment(fragment=''){
 const values=new URLSearchParams(String(fragment).replace(/^#/,'' )).getAll('folder_chat');
 if(!values.length)return '';
 if(values.length!==1)throw Error('建夹对话配置地址包含重复目标');
 return normalizeOriginalChat(values[0]);
}
