# 非线性 AI 学习工具

把 AI 对话从「一条线」变成「一张可回溯的网」：在 AI 的回答里划词、标记、点击，就能为这个词开一条带独立上下文的支线对话，层层深入，最终长成多层级思维大纲。

> 你不是一个探索者，你是创造者。

---

## 目录导航

<!-- mm:cols 200,246,200 -->
| 路径 | 定位 | 状态 |
| --- | --- | --- |
| **`nonlinear/`** | **产品代码**（Next.js + JS + DeepSeek） | 唯一代码主线，功能规格 + 81 条端到端测试 |
| `Threadscape-share/` | 2026-08-25 的 TypeScript 早期版本 | 历史保留，只用来回看设计演进，不再开发 |
| `archive/versions/` | 历史代码快照（5 份 RTF） | 只读归档，见其中的 README |
| `docs/` | 分析与说明文档 | `项目内容分析报告.md` 等 |
| `非线性AI学习工具.pptx` | 12 页汇报稿 | 困境 / 竞品 / 调研 / 方案 |
| `非线性ai学习工具.docx` | 功能需求清单 | 代码的验收依据 |
| `竞品分析与市场调研.docx` | Heuristica / mindmax / 元宝 分析 | 决策背景 |
| `你不是一个探索者.docx` | 产品理念文案 | 可作落地页标语 |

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

### 早期版本：Threadscape-share（仅作回溯）

`Threadscape-share/` 是这个项目最早的 TypeScript 版本（2026-08-25）：服务端持钥、扁平 `nodes[]` 数据层、稍后提问队列、维基摘要资料卡。它的界面和交互后来在 `nonlinear` 里重做并超过了，所以这份代码**冻结在当年的状态**，不接受改动，跑起来只为对照当年的设计。

```bash
cd Threadscape-share
npm install
cp .env.example .env.local   # 填 OPENAI_API_KEY / OPENAI_BASE_URL / OPENAI_MODEL
npm run dev -- -p 3001
```

### 本地单机使用

这是一个自己克隆下来用的本地工具，没有账号系统、也不需要服务器：大纲、对话、界面布局全部存在当前浏览器的 `localStorage` 里（键名 `nonlinear-outline-v1`）。

- 换浏览器、换设备、清缓存都会看不到原来的内容，重要的大纲建议手动备份存档；
- 想分享给别人，直接把仓库发过去让他自己装，不要共用同一份浏览器数据；
- 模型 API Key 也只在你自己的浏览器里，不进构建产物、不上传。

## 桌面安装包

`desktop/` 是一个 Electron 壳：启动时在本机起一个只监听 `127.0.0.1` 的 Next 服务端，再加载窗口，所以对话、附件解析、知识图谱和网页版完全一致，Key 仍然只存本机。

| 系统 | 安装包 | 构建命令 |
| --- | --- | --- |
| macOS 11+ · Apple Silicon（M1/M2/M3/M4） | `NonlinearAI-x.y.z-macOS-Apple-Silicon.dmg` | `cd desktop && npm run dist:mac:arm64` |
| macOS 11+ · Intel（x86_64） | `NonlinearAI-x.y.z-macOS-Intel.dmg` | `cd desktop && npm run dist:mac:x64` |
| Windows 10/11 · 64 位（x64） | `NonlinearAI-x.y.z-Windows-x64-Setup.exe` | `cd desktop && npm run dist:win` |

文件名统一为 `NonlinearAI-<版本>-<系统>-<芯片或架构>[-Setup].<扩展名>`，看名字就能选对：Intel Mac 装了 Apple Silicon 包会直接提示无法打开；Windows 的 exe 是安装向导（`Setup`），dmg 拖进「应用程序」即可。

首次先 `cd desktop && npm install`。脚本会自动构建 `nonlinear` 的 standalone 产物，不需要手动 build。Windows 包在 macOS 上也能打（electron-builder 用纯 JS 改写 exe 资源，不需要 wine）；`.github/workflows/desktop-build.yml` 提供 Windows runner 上的可复现构建。

安装包没有代码签名：

- macOS 若提示「已损坏」，右键 →「打开」，或 `xattr -dr com.apple.quarantine "/Applications/非线性 AI 学习工具.app"`；
- Windows 会弹 SmartScreen，点「更多信息」→「仍要运行」。

应用数据（大纲存档、API Key）在各自系统的应用数据目录里，换机器不会自动同步。

---

## 自动化测试

改完代码不用再手动把功能点一遍。`nonlinear` 已接入 Playwright：

```bash
cd nonlinear
npm test               # 功能清单校验 + 81 条端到端测试（约 80 秒）
npm run test:features  # 只校验「功能清单 ↔ 测试标签」是否一一对应
npm run test:only      # 只跑测试
npm run test:headed    # 带界面，能看见每一步操作
npm run test:ui        # Playwright 交互式调试面板
```

### 功能有编号，测试必须绑上

[docs/功能规格.md](docs/功能规格.md) 是功能的**单一事实来源**，当前登记 63 项功能，每项有唯一编号 `F-xx`。

测试用标签绑定功能：

```js
test('大纲：长按拖拽把节点改为子节点', { tag: ['@F-09'] }, async ({ page }) => { ... })
```

`npm test` 的第一关会双向扫描文档与测试：

- 文档里登记了、却没有测试绑定 → **失败**；
- 测试里写了 `@F-xx`、文档里没登记 → **失败**；
- 同一个 `F-xx` 重复登记 → **失败**。

所以“加了功能忘了写测试”和“删了功能忘了删测试”都会在提交前被拦住。规则写在 [AGENTS.md](AGENTS.md)，GitHub Actions 会在 push / PR 时再跑一遍。

### 覆盖范围

| 分组 | 条目 |
|---|---|
| 密钥与本地数据 | 首次引导、保存 Key、测试连接、清除存档 |
| 学习大纲 | 空白的初始状态（不预置示例数据）、点选开标签、重命名、删除、右键新建空白分支、层级收起展开、长按拖拽改层级、查重跳转/副本、新词建节点、侧边栏折叠/调宽/记忆 |
| 标签与分屏 | 关闭标签、拖拽排序、下拖分屏、关闭分屏、调整比例、交换分屏 |
| 对话 | 流式发送、上下文格式、空输入拦截、生成中禁用、失败提示、持久化、版本回退、单条消息删除（按钮常显在气泡下方） |
| 划词标记 | 四色浮条与「复制」、高亮、去重、右键换色 / 复制 / 加入大纲 / 删除标记 |
| 附件 | 回形针选文件、txt/docx/pdf 本地解析、图片本机 OCR、随提问发送、移除 |
| 文档阅读 | 卡片展开原文、在正文里划词建节点 |
| 知识图谱 | 弹窗流式生成 |
| 外观主题 | 默认跟随系统、亮/暗循环切换、选择本地保存、深色配色覆盖页面与全部文字 |

**关键设计**：测试拦截 `/api/chat` 并用假 SSE 流替代真实模型调用，不花钱、不联网、不受限流影响。每项功能的验收标准都写在功能规格里，测试只做断言，不重复描述需求。

**不自动验证**：真实接口连通性与回答质量、触屏选区手感、拖拽时的视觉高亮（人工验证，已在规格文档里注明）。

---

## 安全提醒

- 不要把密钥写进 `NEXT_PUBLIC_` 开头的变量——该前缀会在构建时把值内联进前端产物，等于公开。
- 当前实现：密钥由用户在设置面板自填，只存浏览器 `localStorage`，不经过任何服务端。
- 如果历史文件夹曾被分享、上传或投屏，应视为密钥已泄露，请到模型控制台吊销后重建。

---

## 下一步（按优先级）

1. ✅ 已移除 `NEXT_PUBLIC_` 密钥注入（2026-10-29），密钥改由用户自填。
2. ✅ 已加入 localStorage 持久化（2026-10-29）。
3. ✅ 大纲侧边栏支持折叠与拖拽调宽（2026-11-03），宽度与折叠状态随存档记忆。
4. 把 `page.js` 拆成 `components/` 与 `lib/`。
5. 账号体系与服务端存档已按「本地单机」定位移除（2026-11-05），需要多人共用的版本可从 git 历史取回。
6. 实现「稍后提问队列」。
7. 父链上下文注入，让子节点真正继承支线记忆。
8. 知识图谱接入真实来源链接（维基百科摘要 + 搜索兜底）。
9. 支持导出大纲与对话（也可作为本机存档的备份/迁移手段）。

> 公网部署（Vercel 等共享托管平台）时，`/api/chat` 会自动收紧：接口地址必须是 https、不能指向内网/环回/云元数据，域名要在白名单里（默认 `api.deepseek.com`，可用 `ALLOWED_BASE_HOSTS` 追加）。本地与自建 Docker 不受影响，仍可连局域网 Ollama。若要让所有人共用你的额度，才需要改成服务端持钥。
