# Etsy Studio MVP 0.1

Etsy 产品图片生产管理工作台（第一阶段前端原型）。

## 当前数据状态

- **当前版本：本地演示版**
- 数据保存在当前浏览器的 `localStorage`
- 尚未连接 Supabase Auth / PostgreSQL
- 尚未实现跨设备云端同步
- Google Drive 当前支持手动链接和跳转；自动读取、预览和创建文件夹需要后续 OAuth/API 集成
- 图片质检当前为人工记录；AI 图片分析尚未接入
- GitHub Pages 部署需在仓库 Settings → Pages 中选择 GitHub Actions

页面顶部会显示演示模式提示，避免将本地演示数据误认为云端数据。

## 已实现

- 生产总览
- 批次、产品、图片任务的新增和编辑
- 任务状态和数量管理
- 生成并复制 ChatGPT 执行指令
- 手动质检记录
- 回收站与恢复
- JSON 备份、JSON 恢复和 CSV 导出
- 手机/桌面响应式布局

## 本地预览

直接打开 `index.html`，或运行：

```bash
python -m http.server 8000
```

然后访问 `http://localhost:8000`。

## 安全

不要将 Supabase Service Role Key、Google OAuth Client Secret、OpenAI API Key、密码或私人令牌提交到仓库或前端代码。后续敏感操作必须通过服务端函数处理。

## 下一阶段

1. 创建 Supabase 项目。
2. 配置 Google 登录与回调 URL。
3. 建立 PostgreSQL 表和 RLS 策略。
4. 将本地数据适配层替换为 Supabase 云端持久化。
5. 接入 Google Drive API（OAuth）。
6. 配置回收站自动清理与云端备份。
