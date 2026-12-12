# 云端连接验证（2026-12-12）

基于原 main 提交 `ce09a30a8682b3fdb74fb07bbefbdda0152e9760` 接续开发。

## 已验证的数据库配置

- 11 张表存在，全部开启 RLS；11 条 owner_all 策略完全匹配本人读写限制。
- 7 个计划索引存在。
- Google Provider 显示 Enabled；Site URL 和 Redirect URL 已保存为正式 Pages 地址。
- 已应用 `20261212_cloud_adapter.sql`，补充 completed_count、image_type 和原子保存函数。

## 已执行的数据库角色测试

两个临时 UUID 身份在事务内创建数据，测试后全部回滚，残留测试身份数为 0。

- 11 张表本人可读、其他身份不可读。
- 11 张表跨身份 update/delete 返回零行；修改 user_id 被 RLS 拒绝。
- 未登录不能读取上述数据，不能插入批次。
- 批次本人增删改查通过。
- 原子保存函数本人 insert/update/delete 通过，输入的伪造 user_id 被强制替换。
- 原子保存函数跨身份更新、删除被拒绝。
- 一个有效写入后接无效外键写入，整次函数调用回滚。
- completed_count 超过 planned_count 被数据库约束拒绝。
- 函数 SECURITY INVOKER 已确认；anon 无 execute 权限。

## 自动检查

`npm run check` 运行语法检查、数据映射/数量/URL/回收站/备份恢复测试及前端打包。

## 浏览器预览验证

本地页面已验证：未登录入口、本地演示、批次新增、单张图片新增、390px 手机宽度布局。浏览器 error 日志为空。

## 必须区分的验证范围

真实 Google 账号登录、登录后的完整 UI 操作和第二台真实设备同步仍需浏览器实测。数据库模拟身份测试不证明 OAuth 回调或跨设备登录已通过。
