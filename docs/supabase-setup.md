# Etsy Studio 的 Supabase 配置

项目 ref：`enthxmzjmeaaxjaahlqm`。

1. 新数据库先执行 `supabase/schema.sql`，再执行 `supabase/migrations/20261212_cloud_adapter.sql`。已有数据库只执行尚未安装的迁移。
2. 确认 11 张业务表均开启 RLS，每张表有仅允许 `authenticated` 且 `user_id = auth.uid()` 的读写策略。
3. Google Auth Platform 已建立 `Etsy Studio` 应用和 `Etsy Studio Web` Web 客户端。Google 客户端的精确 redirect URI 为 `https://enthxmzjmeaaxjaahlqm.supabase.co/auth/v1/callback`。
4. Supabase Authentication → Providers → Google 填入 Client ID、Client Secret 并启用。Secret 只保存在平台。
5. Site URL 和 Redirect URL 均为 `https://chiarachen86-ux.github.io/etsy-studio/`。
6. 前端使用 `src/config.js` 中的公开连接标识。Google 登录仅申请 `openid email profile`，不申请 Drive 权限。

当前没有自动创建 profiles 的触发器；前端首次登录后 upsert 本人资料。业务操作更新相应 updated_at。

会话仅在当前标签页 sessionStorage 中持久化；业务云端数据不缓存到演示 localStorage。导出只遍历业务表，排除用户归属标识和认证状态。导入会重新生成记录 ID，服务器强制当前账号归属。

数据库角色模拟与真实 Google 浏览器登录是两类验证，不能相互替代。验证当前状态请参阅 `docs/cloud-validation.md`。
