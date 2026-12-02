# 商品图 Agent

上传一张商品照，选择尺寸、场景和 1–4 张生成数量，页面会展示 Dify Chatflow 的节点进度，并将结果排成可下载的图片墙。

## 本地启动

1. 复制 `.env.example` 为 `.env.local`。
2. 在 `.env.local` 中填写 `DIFY_API_KEY`。
3. 运行 `npm install` 和 `npm run dev`。

API Key 只在 Next.js Route Handler 中读取，不会进入浏览器代码。Vercel 部署时需要在 Production、Preview 和 Development 环境中配置 `DIFY_API_KEY`。

## 生产检查

- `npm run build`
- `npm run lint`

生成通常需要 1–2 分钟；`/api/generate` 使用 Dify SSE 流式事件，函数最长运行时间设为 300 秒。
