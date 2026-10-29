# Threadscape

一个支持 AI 流式对话、术语分支、无限层级知识树、稍后提问队列和知识图谱的本地知识探索工具。

## 运行要求

- Node.js 20.9 或更高版本
- npm
- 一个 OpenAI 或 OpenAI 兼容接口的 API Key

## 安装与启动

1. 解压项目并进入目录。
2. 安装依赖：

   ```bash
   npm install
   ```

3. 将 `.env.example` 复制为 `.env.local`，填写自己的接口配置：

   ```env
   OPENAI_API_KEY=你的API_Key
   OPENAI_BASE_URL=https://api.openai.com/v1
   OPENAI_MODEL=gpt-4.1-mini
   ```

   使用 DeepSeek 时可改为：

   ```env
   OPENAI_API_KEY=你的DeepSeek_Key
   OPENAI_BASE_URL=https://api.deepseek.com
   OPENAI_MODEL=deepseek-chat
   ```

4. 启动：

   ```bash
   npm run dev
   ```

5. 浏览器访问 `http://localhost:3000`。

## 使用说明

- 点击 AI 回答中的紫色术语，创建子对话分支。
- 也可用鼠标选中回答中的任意文字，再点击“创建知识分支”。
- 每个节点拥有独立上下文，可以继续无限分叉。
- 节点、对话和队列保存在当前浏览器的本地存储中。
- `.env.local` 包含私密 Key，不要分享或提交；压缩包中只包含安全的 `.env.example`。

## 生产运行

```bash
npm run build
npm start
```
