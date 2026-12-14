# Etsy Studio 的 Supabase 配置

项目 ref：`enthxmzjmeaaxjaahlqm`。

1. 新数据库先执行 `supabase/schema.sql`，再执行 `supabase/migrations/20261212_cloud_adapter.sql` 和 `supabase/migrations/20261212_batch_sources.sql`。已有数据库只执行尚未安装的迁移。
2. 确认 11 张业务表均开启 RLS，每张表有仅允许 `authenticated` 且 `user_id = auth.uid()` 的读写策略。
3. Google Auth Platform 已建立 `Etsy Studio` 应用和 `Etsy Studio Web` Web 客户端。Google 客户端的精确 redirect URI 为 `https://enthxmzjmeaaxjaahlqm.supabase.co/auth/v1/callback`。
4. Supabase Authentication → Providers → Google 填入 Client ID、Client Secret 并启用。Secret 只保存在平台。
5. Site URL 和 Redirect URL 均为 `https://chiarachen86-ux.github.io/etsy-studio/`。
6. 前端使用 `src/config.js` 中的公开连接标识。Google 登录仅申请 `openid email profile`，不申请 Drive 权限。
7. 完成进度统计使用同一 Web 客户端的 Google Identity Services token popup，JavaScript 来源须为 `https://chiarachen86-ux.github.io`。只申请 `drive.metadata.readonly`，不附加已有权限，不以工作台邮箱限定 Drive 账号。Client ID 是公开标识；Client Secret 不进入前端。

Google 应用仍处于“测试”时，必须在同一 OAuth 客户端所属项目的 Google Auth Platform → 目标对象 → 测试用户中添加要登录的邮箱。403 access_denied 且提示“仅测试人员可以访问”表示测试名单问题，修改工作台密码或刷新网页不能解除；只添加指定测试账号即可，不需要发布应用或接受新账号的 Cloud 服务开通条款。

当前没有自动创建 profiles 的触发器；前端首次登录后 upsert 本人资料。业务操作更新相应 updated_at。

会话仅在当前标签页 sessionStorage 中持久化；业务云端数据不缓存到演示 localStorage。导出只遍历业务表，排除用户归属标识和认证状态。导入会重新生成记录 ID，服务器强制当前账号归属。

## 邮箱与工作台密码

2026-12-14 已通过公开 Auth settings 接口只读确认 `external.email=true`。邮箱密码登录直接使用 Supabase `signInWithPassword`。现有 Google 账号先登录，在“数据与设置”中设置工作台密码；`updateUser({password})` 保留现有用户 ID，无需迁移业务数据或修改业务表。

用户也可在登录页输入邮箱，点击“首次设置 / 忘记密码”接收设置邮件。密码重置返回同站 `?password_recovery=1`，沿用已允许的站点返回地址。邮件发送使用独立 implicit 客户端且不存会话；恢复页只接受 SDK 已验证的 recovery 事件，提交前后核对当前 owner 与登录状态版本。不会仅凭 URL 标记使用旧缓存账号改密。正常 Google 登录仍使用 PKCE。

本次验证包含真实 SDK 的模拟请求、恢复状态与页面整合测试；没有向实际邮箱发送邮件，也没有输入或设置用户密码。公开 settings 不能证明邮件投递，SMTP 限额或投递错误会显示在登录页。

数据库角色模拟与真实 Google 浏览器登录是两类验证，不能相互替代。验证当前状态请参阅 `docs/cloud-validation.md`。

## Drive 文件夹来源

启用同一 Google Cloud 项目的 Google Drive API，将登录账号加入 OAuth 测试用户。新增批次选择图片文件夹，点击读取按钮会单独请求 `https://www.googleapis.com/auth/drive.metadata.readonly`。这项权限可以读取 Drive 文件元信息，网站仅扫描用户提供的文件夹。不会请求 Drive 文件写入或图片内容下载权限。

临时 provider access token 只保存在页面内存，不写入数据库、备份或浏览器持久化存储。OAuth 跳转前仅在 sessionStorage 保存表单草稿和所属用户 ID，返回后恢复；跨账号或超时草稿不恢复。

完成进度统计的独立只读凭证与历史 Supabase provider token 分开保管，不通过 Supabase 登录重新取得。首次点击“刷新完成进度”时选择有图片访问权限的 Google 账号，授权后继续扫描原批次；名单、保存地址或工作台账号改变则停止。返回的凭证最多保留 50 分钟，仅在当前页面内存使用，自动统计不会主动弹授权窗。旧版 completion OAuth 回调仅作兼容消费，不作为新统计入口。

## 需求分析对话设置

执行 `supabase/migrations/20261212_analysis_handoff.sql` 后，在工作台的数据与设置中保存本人 ChatGPT 既有对话 URL。此字段受 profiles 原有 owner RLS 保护。只有文档成功保存后才发起浏览器交接，不需要额外的 AI API 密钥。
