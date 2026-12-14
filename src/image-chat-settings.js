import {canonicalTarget} from '../extension/core.js';

export const IMAGE_CHAT_METADATA_KEYS={
 '场景图':'etsy_scene_generation_chat_url',
 '品种选择图':'etsy_breed_selection_chat_url',
 '尺寸图':'etsy_size_image_chat_url',
 '花语图':'etsy_flower_meaning_chat_url',
 '字体选择图':'etsy_font_selection_chat_url'
};
const normalized=value=>{
 if(typeof value!=='string'||value.length>4096||/[\u0000-\u001f\u007f]/.test(value))throw Error('图片制作对话链接无效');
 return canonicalTarget(value.trim());
};
export function imageChatsFromFragment(fragment=''){
 const values=new URLSearchParams(String(fragment).replace(/^#/,'' )).getAll('image_chats');
 if(!values.length)return {};
 if(values.length!==1)throw Error('图片对话配置地址包含重复目标');
 let parsed;try{parsed=JSON.parse(values[0])}catch{throw Error('图片对话配置格式无效')}
 if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||Object.keys(parsed).some(type=>!Object.hasOwn(IMAGE_CHAT_METADATA_KEYS,type)))throw Error('图片对话类型无效');
 return Object.fromEntries(Object.entries(parsed).map(([type,target])=>[type,normalized(target)]));
}
export function imageChatsMetadata(chats){
 return Object.fromEntries(Object.entries(chats).map(([type,target])=>{
  if(!Object.hasOwn(IMAGE_CHAT_METADATA_KEYS,type))throw Error('图片对话类型无效');
  return [IMAGE_CHAT_METADATA_KEYS[type],normalized(target)];
 }));
}
export function pickImageGenerationChats(user,batches=[]){
 const targets={};
 for(const [type,key] of Object.entries(IMAGE_CHAT_METADATA_KEYS)){
  try{targets[type]=normalized(user?.user_metadata?.[key]);continue}catch{}
  const found=new Set();
  for(const batch of batches)for(const value of [batch?.imageGenerationTargets?.[type],batch?.sourceSummary?.imageGenerationTargets?.[type]])try{found.add(normalized(value))}catch{}
  if(found.size===1)targets[type]=[...found][0];
 }
 return targets;
}
export function hydrateImageChats(batches,targets){
 const fixed=Object.fromEntries(Object.entries(targets).map(([type,target])=>{
  if(!Object.hasOwn(IMAGE_CHAT_METADATA_KEYS,type))throw Error('图片对话类型无效');
  return [type,normalized(target)];
 }));
 return batches.map(batch=>({...batch,imageGenerationTargets:{...batch.sourceSummary?.imageGenerationTargets,...batch.imageGenerationTargets,...fixed}}));
}
