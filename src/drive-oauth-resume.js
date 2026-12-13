import {matchingFolderAuthorization} from './folder-destination.js';

// A valid redirect may arrive before its provider token is observed. Waiting is
// deliberately separate from invalid so callers retain the request and nonce.
export function driveOAuthResumeState(options={}){
 const {pending,owner,callback,access,now=Date.now(),kind='folder'}=options||{};
 if(typeof owner!=='string'||!owner||typeof callback!=='string'||!callback||!Number.isFinite(now))return 'invalid';
 const valid=kind==='completion'
  ? !!(pending&&pending.owner===owner&&pending.attempt===callback&&Number.isFinite(pending.at)&&now>=pending.at&&now-pending.at<=600000)
  : ['folder','delete'].includes(kind)&&matchingFolderAuthorization(pending,owner,callback,now);
 if(!valid)return 'invalid';
 const token=access?.token;
 return access?.owner===owner&&typeof token==='string'&&token.length>0&&!/[\u0000-\u0020\u007f]/.test(token)?'ready':'waiting';
}
