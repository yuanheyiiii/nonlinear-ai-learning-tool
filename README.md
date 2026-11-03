# 非线性 AI 学习工具

把 AI 对话从「一条线」变成「一张可回溯的网」：在 AI 的回答里划词、标记、点击，就能为这个词开一条带独立上下文的支线对话，层层深入，最终长成多层级思维大纲。

> 你不是一个探索者，你是创造者。

---

## 目录导航

| 路径 | 定位 | 状态 |
|---|---|---|
| **`nonlinear/`** | **当前主线原型**（Next.js + JS + DeepSeek） | 交互最全，可运行，缺持久化与队列 |
| `Threadscape-share/` | **工程参考原型**（Next.js + TS） | 服务端持有 Key、localStorage 持久化、追问队列、真实资料卡 |
| `archive/versions/` | 历史代码快照（5 份 RTF） | 只读归档，见其中的 README |
| `docs/` | 分析与说明文档 | `项目内容分析报告.md` |
| `非线性AI学习工具.pptx` | 12 页汇报稿 | 困境 / 竞品 / 调研 / 方案 |
| `非线性ai学习工具.docx` | 功能需求清单 | 代码的验收依据 |
| `竞品分析与市场调研.docx` | Heuristica / mindmax / 元宝 分析 | 决策背景 |
| `你不是一个探索者.docx` | 产品理念文案 | 可作落地页标语 |

**主线选择原则**：以 `nonlinear` 的交互为基线，逐步移植 `Threadscape-share` 的服务端密钥、数据持久化、稍后提问队列与资料源能力。两者不要继续并行开发。

---

## 快速运行

依赖已清理（`node_modules` 与构建产物不在仓库内），首次运行需先安装。

### 主线：nonlinear

```bash
cd nonlinear
npm install
npm run dev
# http://localhost:3000
```

首次打开页面会弹出设置面板，粘贴你自己的 DeepSeek API Key 即可。密钥只保存在浏览器 `localStorage`，不会进入构建产物，也不随仓库分发。

### 参考：Threadscape-share

```bash
cd Threadscape-share
npm install
cp .env.example .env.local   # 填入 OPENAI_API_KEY / OPENAI_BASE_URL / OPENAI_MODEL
npm run dev -- -p 3001
```

两个原型默认都占用 3000 端口，同时启动时第二个需指定 `-p 3001`。

---

## 已实现 vs 待实现

| 需求 | 状态 |
|---|---|
| AI 流式对话 | ✅ |
| 划词标记并点击建立子节点 | ✅ |
| 标签页切换 / 拖拽分屏 | ✅（仅 nonlinear） |
| 无限层级 + 拖拽改父级 | ✅ |
| 节点重名查重弹窗 | ✅（仅 nonlinear） |
| 稍后提问队列 | ⚠️ 仅 Threadscape 有 |
| 对话与大纲持久化 | ⚠️ 仅 Threadscape 有 |
| 子节点继承整条支线记忆 | ❌ 目前只带本节点消息 |
| 知识图谱 + 客观资料引用 | ⚠️ 图谱为模型生成，来源仅 Threadscape 支持 |
| 导出（Markdown / 图片） | ❌ |

详见 [docs/项目内容分析报告.md](docs/项目内容分析报告.md)。

---

## 安全提醒

- 不要把密钥写进 `NEXT_PUBLIC_` 开头的变量——该前缀会在构建时把值内联进前端产物，等于公开。
- 当前实现：`nonlinear` 由用户在设置面板自填，密钥只存浏览器 `localStorage`；`Threadscape-share` 由服务端环境变量持有。
- 如果历史文件夹曾被分享、上传或投屏，应视为密钥已泄露，请到模型控制台吊销后重建。

---

## 下一步（按优先级）

1. ✅ 已移除 `NEXT_PUBLIC_` 密钥注入（2026-10-29），密钥改由用户自填。
2. 给 `nonlinear` 加 localStorage 持久化，并把 `page.js` 拆成 `components/` 与 `lib/`。
3. 实现「稍后提问队列」。
4. 父链上下文注入，让子节点真正继承支线记忆。
5. 知识图谱接入真实来源链接（复用 `Threadscape-share/app/api/sources`）。
6. 支持导出大纲与对话。

> 若将来要公网部署，把 `nonlinear` 改成服务端持钥（参考 `Threadscape-share`），避免任何人拿你的站点免费转发请求。
