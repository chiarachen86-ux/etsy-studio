# Etsy Studio MVP 0.2

中文产品图片生产工作台，支持 Google 登录及 Supabase 云端持久化。

## 当前功能

- Google 登录；未登录时可明确选择本地演示。
- 批次、产品、图片任务、单张图片和人工质检记录的增改查。
- 云端原子保存；记录及关联下级的回收站、恢复、手动永久删除。
- 云端完整业务 JSON 导出、原子导入，以及任务 CSV 导出。
- 登录不自动迁移演示数据；原来的 `etsyStudioMvp01` 本地数据保留。
- 页面重新获得焦点、手动刷新或每 30 秒读取当前账号云端数据。
- 登录会话仅保存在当前标签页的 sessionStorage；关闭后需重新登录。Google provider token 不持久化，不进入备份。

新增批次支持“需求文档”和“图片文件夹”两种来源，日期默认上海时区当天，名称自动使用 MM.DD.YY 格式；新增批次不显示状态选择。

新建或编辑批次的保存操作只保存资料；点击生产总览的“分析需求”后，通过可选的 Chrome / Edge 交接扩展，将文档链接及“帮我分析需求”自动发送到账号设置中的 ChatGPT 既有对话。未安装扩展时明确显示未发送，并提供复制和打开对话入口。保存日期、备注或文档链接都不会发送；发送仅由生产总览的“分析需求”按钮触发。生产总览将四个统计数字合并到最近生产批次面板。扩展 1.1.0 可只读获取指定对话的最新完整回复，核对所关联的文档后，将文件夹及分类数量摘要保存到该批次 source_summary.analysis。返回工作台会尝试同步，也可点击“同步最新需求”；需求统计只显示“统计项目 / 需求计划”两列。扩展 1.1.4 仅接受本次文档的明确计划数量，未注明填 0 并说明；拒绝图片库存表、其他文档回复和不完整分组。旧库存摘要保留但不作为计划显示，需重新分析。图片文件夹来源使用单独的 `drive.metadata.readonly` 授权，按文件名识别类型并统计图片，支持子文件夹和分页，非图片不计入。需要用户核对分类后，才原子建立批次、一个产品、分类任务和单张图片记录。图片内容不复制到 Supabase，完成数量从 0 开始；未识别及多类型冲突需要人工指定。

读取所需 Google Cloud Drive API、测试账号及用户授权需在平台完成；Google 登录本身不授予 Drive 权限。Drive 自动创建文件夹仍未接入；质检为人工记录。回收站 30 天自动清理尚未启用。完成数量由用户记录，单张图片状态不会擅自改变手工数量。

## 开发与验证

```sh
npm ci
npm run check
python3 -m http.server 8000 --directory _site
```

打开 `http://localhost:8000` 查看本地演示。Google 登录使用正式网站精确回调，不在本地预览中跳转。

GitHub Actions 在 main 更新后测试、构建，并仅将 `index.html` 和带内容指纹的 `assets/app-*.js` 发布到 Pages。

## 数据库

新项目依次执行 `supabase/schema.sql`、`supabase/migrations/20261212_cloud_adapter.sql`、`supabase/migrations/20261212_batch_sources.sql`、`supabase/migrations/20261212_analysis_handoff.sql`。现有项目已安装这些结构及策略。

原子写入函数 `etsy_apply_changes` 使用 SECURITY INVOKER；它不能绕过调用者 RLS，写入的 `user_id` 一律由 `auth.uid()` 生成，仅允许列出的业务表。未知字段、无权操作和外键错误会让整次调用回滚。恢复备份会为所有记录分配新 ID，并重新关联依赖；保留原有数据，重复恢复会产生副本。

前端仅含 Supabase publishable key。数据库密码、service_role、Google Client Secret 和私人令牌不得写入前端、代码或备份。

部署验证记录见 `docs/cloud-validation.md`。

## ChatGPT 需求分析交接

扩展源码在 `extension/`，构建生成 `_site/etsy-chatgpt-bridge.zip`，网站“数据与设置”提供下载。每台电脑需安装一次扩展，并在同一浏览器登录 ChatGPT，确保能打开你配置的对话。

对话地址保存在本人 `profiles.analysis_chat_url`，通过原有 RLS 隔离，不在公开代码中预置私人对话链接。扩展只接收工作台请求，检查目标是已有 ChatGPT 对话，限制正文为文档 URL 和固定分析指令；不会覆盖不相同的草稿，不会在发送状态不明时自动重试。网页 UI 仅在确认新增用户消息后显示“已发送”，不声称分析已完成。

完整浏览器自动发送需要安装后实测，浏览器页面结构变化可能导致扩展停止并提示手动处理。说明和权限见 `extension/README.md`。

文件夹命名指令来源：chiarachen86-ux/skills 默认分支 main，提交 77486ca92477dc0eb644a99c6132682b75034248，skills/create-folders/SKILL.md（2026-12-13 读取）。使用原技能规则，未改写或替代其执行脚本。工作台交接要求目标 ChatGPT 调用该技能，并在执行时重新读取最新默认分支。扩展 1.1.2 在发送前协商指令版本，旧版会明确提示更新，不再返回模糊的固定指令拒绝。

需求分析技能已同步至 `chiarachen86-ux/skills` 默认分支，版本提交 `0ec2c723710dab641fe2f197e696989210db09ce`。技能路径：`skills/analyze-listing-requirements/SKILL.md`。文件夹命名继续读取远端最新 create-folders；未获建夹授权时仅预览。

生产总览每个文件夹支持逐个数字直接编辑，离开输入框自动保存。手动计划保存在 source_summary.folderPlanOverrides，按 Drive ID 和原始名称匹配，后续对话同步保留手动数量。只接受非负整数，编辑及待保存期间暂停后台刷新；仅手动修改的类型覆盖后续同步值。新增批次固定为需求文档，隐藏来源选择；已有图片文件夹批次保留原来源。
