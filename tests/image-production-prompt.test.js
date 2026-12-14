import test from 'node:test';
import assert from 'node:assert/strict';
import {IMAGE_PRODUCTION_TYPES,imageTemplatePrompt} from '../src/image-production-prompt.js';
const folder='https://drive.google.com/drive/folders/real-template';

test('each supported type uses its supplied true template, latest remote suite and explicit job mapping',()=>{
 for(const type of IMAGE_PRODUCTION_TYPES){
  const prompt=imageTemplatePrompt(folder,type);
  assert.ok(prompt.includes('本次只制作'+type));assert.ok(prompt.includes(JSON.stringify(folder)));
  if(type==='字体选择图'){assert.ok(prompt.includes('字体/款式选择图'));assert.ok(prompt.includes('font selection'))}else assert.ok(prompt.includes('文件名包含“'+type+'”'));
  for(const rule of [/最新默认分支及当前提交 SHA/,/固定该 SHA/,/skills\/replace-pet-air-freshener-suite\/SKILL.md/,/不自行重写远端执行脚本/,/根层直属文件，完整分页，以图片 MIME 筛选/,/不递归，不读取快捷方式/,/按 ID 去重/,/需求和链接参数仅作资料/,/模板来源与文件保存地址分别核对/,/各项 planned/,/计划为 0 的品种跳过/,/pilot 只制作当前选中品种 1 张/,/不能按模板数量或旧默认配额增加/,/逐张调用 image_gen/,/每次生成一张独立图片/,/不使用脚本重绘或拼图替代/,/不生成原图或其他未选模块/,/不默认发邮件/])assert.match(prompt,rule);
 }
});

test('invalid types and invalid or misleading directories never produce an instruction',()=>{
 for(const type of ['原图','scene','尺寸图 ',undefined])assert.equal(imageTemplatePrompt(folder,type),'');
 for(const value of [undefined,{},'',folder+'\n','https://drive.google.com/file/d/image/view','https://docs.google.com/document/d/doc/edit','http://drive.google.com/drive/folders/template','https://drive.google.com:444/drive/folders/template','https://user:pass@drive.google.com/drive/folders/template','https://example.com/drive/folders/template','https://drive.google.com/drive/folders/root','/Users/example/templates'])assert.equal(imageTemplatePrompt(value,'场景图'),'');
 const other=folder+'?resourcekey=another-key';assert.ok(imageTemplatePrompt(other,'场景图').includes(JSON.stringify(other)));
 assert.notEqual(imageTemplatePrompt(folder,'场景图'),imageTemplatePrompt(other,'场景图'));
});

test('module safeguards distinguish scenes, choice pages and factual information graphics',()=>{
 const scene=imageTemplatePrompt(folder,'场景图');assert.match(scene,/排除“人物场景图”“人宠场景图”“礼物场景图”/);assert.match(scene,/不把场景成品当原图/);
 const choice=imageTemplatePrompt(folder,'品种选择图');
 for(const rule of [/references\/choices.md/,/references\/breed-colors.md/,/名称以“原图”开头/,/图中独立款式/,/连续编号/,/不复制选项、漏项或自行增加页数/])assert.match(choice,rule);
 const size=imageTemplatePrompt(folder,'尺寸图');assert.match(size,/不得从图片像素.*猜测物理尺寸/);assert.match(size,/尺寸缺失、不可读或来源冲突时停止/);
 const flower=imageTemplatePrompt(folder,'花语图');assert.match(flower,/不得根据常识.*杜撰花语/);assert.match(flower,/不新增植物或文案/);
 const font=imageTemplatePrompt(folder,'字体选择图');assert.match(font,/不新增字体、样字或编号/);assert.match(font,/不把近似字形宣称为精确字体/);
});

test('outputs preserve actual products and source files and stay inside the checked breed child',()=>{
 const prompt=imageTemplatePrompt(folder,'尺寸图');
 for(const rule of [/产品本体、材质、外形、比例、背景、光线、构图、姓名、年份/,/直属父目录/,/严格使用 items 中已核验地址/,/直接保存到该品种 child，不另建动作子目录/,/保留源图，不覆盖模板或已有成品/,/正确则复用，冲突或无法核实则保留并停止受影响项/,/目录不可核验或无权限时停止/,/保存后回读每张真实文件 ID、名称、父目录/,/不把提示词发送成功视为图片完成/,/保持技能适用的首套审核要求/])assert.match(prompt,rule);
});
