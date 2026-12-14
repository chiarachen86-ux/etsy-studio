import {folderDestination} from './folder-destination.js';

function valueOf(record,field){
 const value=record?.[field]??record?.sourceSummary?.[field];
 return typeof value==='string'?value:undefined;
}
function driveKey(value){try{const destination=folderDestination(value);return destination.provider==='drive'?destination.key:''}catch{return ''}}
function sameDriveFolder(left,right){const key=driveKey(left);return !!key&&key===driveKey(right)}

export function batchAddressState(record={},previous){
 const doc=typeof record?.doc==='string'?record.doc.trim():typeof previous?.doc==='string'?previous.doc.trim():'';
 const sourceType=record?.sourceType??previous?.sourceType;
 const eligible=sourceType!=='folder'&&!!driveKey(doc);
 const follows=field=>{
  const current=valueOf(record,field)??valueOf(previous,field)??'',old=valueOf(previous,field)??'';
  const shared=eligible&&(!previous||!old.trim()||sameDriveFolder(previous.doc,old)||sameDriveFolder(doc,current));
  return {shared,value:shared?doc:current};
 };
 const address=follows('saveAddress'),template=follows('originalTemplateUrl');
 return {shared:address.shared,saveAddress:address.value,sharedTemplate:template.shared,originalTemplateUrl:template.value};
}

export function applyBatchAddress(record={},previous){
 const state=batchAddressState(record,previous),updates={};
 if(state.shared)updates.saveAddress=state.saveAddress;
 if(state.sharedTemplate)updates.originalTemplateUrl=state.originalTemplateUrl;
 return {...record,...updates,...(Object.keys(updates).length?{sourceSummary:{...record?.sourceSummary,...updates}}:{})};
}
