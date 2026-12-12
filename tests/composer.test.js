import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../extension/composer.js',import.meta.url),'utf8');
const element=(attrs,top=0)=>({id:attrs.id||'',tagName:attrs.tag||'DIV',type:attrs.type,innerText:'',disabled:false,readOnly:false,getAttribute:k=>attrs[k]??null,getClientRects:()=>[{}],getBoundingClientRect:()=>({top}),closest:()=>null});
test('finds new plaintext editor and localized Send without legacy IDs',()=>{
 const search=element({'role':'textbox','aria-label':'搜索'},10),editor=element({'contenteditable':'plaintext-only','aria-label':'使用 ChatGPT 工作'},650),button=element({tag:'BUTTON','aria-label':'发送'},690);
 const document={querySelectorAll:s=>s==='*'?[]:s==='button'?[button]:[search,editor]};const context={document};vm.runInNewContext(source,context);
 assert.equal(context.__etsyComposer.editor(),editor);assert.equal(context.__etsyComposer.send(editor),button);
});
test('finds composer inside open shadow roots while skipping disabled editors',()=>{
 const editor=element({'contenteditable':'true','aria-label':'Message ChatGPT'},600),disabled=element({id:'prompt-textarea'},700);disabled.disabled=true;
 const shadow={querySelectorAll:s=>s==='*'?[]:s==='button'?[]:[editor]},document={querySelectorAll:s=>s==='*'?[{shadowRoot:shadow}]:s==='button'?[]:[disabled]},context={document};vm.runInNewContext(source,context);assert.equal(context.__etsyComposer.editor(),editor);
});
