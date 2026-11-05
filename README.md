# 非线性 AI 学习工具

把 AI 对话从「一条线」变成「一张可回溯的网」：在 AI 的回答里划词、标记、点击，就能为这个词开一条带独立上下文的支线对话，层层深入，最终长成多层级思维大纲。

> 你不是一个探索者，你是创造者。

---

## 目录导航

| 路径 | 定位 | 状态 |
|---|---|---|
| **`nonlinear/`** | **当前主线原型**（Next.js + JS + DeepSeek） | 交互最全，已支持本地持久化，缺队列 |
| `Threadscape-share/` | **工程参考原型**（Next.js + TS） | 服务端持有 Key、localStorage 持久化、追问队列、真实资料卡 |
| `archive/versions/` | 历史代码快照（5 份 RTF） | 只读归档，见其中的 README |
| `docs/` | 分析与说明文档 | `项目内容分析报告.md`、`密码与账号安全.md` |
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

### 多用户部署（账号 + 服务端存档）

> 需要 **Node.js ≥ 22.5**（用到内置 `node:sqlite`，不需要编译原生模块）。

不登录时是纯本地模式（数据只在当前浏览器）。要部署给别人用，直接起一个带 SQLite 的 Web 服务即可——每个账号看到自己的大纲与对话：

```bash
docker compose up -d --build
# http://<服务器地址>:3000，别人打开就能注册
```

或者不用 Docker：

```bash
cd nonlinear
npm ci && npm run build
DATABASE_PATH=./data/app.db PORT=3000 npx next start
```

- 存档在 `DATABASE_PATH` 指向的 SQLite 文件里（默认 `nonlinear/data/app.db`），备份就是打包 `data/` 目录；
- 密码只存 scrypt 哈希，会话用 HttpOnly Cookie（30 天），HTTPS 下自动带 `Secure`，直接 http 访问也能登录；完整的威胁模型、已知限制和部署检查清单见 [docs/密码与账号安全.md](docs/密码与账号安全.md)；
- **模型 Key 仍由每个人在自己浏览器里填**，服务端只在转发时用它，不落库、不下发别人的 Key；
- SQLite 需要可写磁盘，所以**不能直接部署到 Vercel** 这类无状态函数平台；要上 Vercel 得把 `lib/db.js` 换成 Postgres。
- **忘记密码**：登录弹窗里有「忘记密码？」入口，点开给出下面这条命令；网页端不提供自助重置（没有邮箱/短信验证，放开接口等于谁蒙到用户名谁能改密码）。密码只能在服务器上手动重置（从终端读，不回显、不进 shell history）：
  ```bash
  cd nonlinear
  npm run reset-password -- --list      # 先看有哪些账号
  npm run reset-password -- <用户名>     # 输两次新密码
  ```
  重置会清掉该账号的所有登录会话，已登录的设备需要重新登录。部署在别处时用 `DATABASE_PATH=/data/app.db npm run reset-password -- <用户名>` 指向真实的库。

  Docker 部署可以直接进容器跑（镜像里带了脚本，需重新 `docker compose up -d --build` 才生效）：
  ```bash
  docker compose exec nonlinear node scripts/reset-password.mjs --list
  docker compose exec nonlinear node scripts/reset-password.mjs <用户名>
  ```

### 参考：Threadscape-share

```bash
cd Threadscape-share
npm install
cp .env.example .env.local   # 填入 OPENAI_API_KEY / OPENAI_BASE_URL / OPENAI_MODEL
npm run dev -- -p 3001
```

两个原型默认都占用 3000 端口，同时启动时第二个需指定 `-p 3001`。

---

## 自动化测试

改完代码不用再手动把功能点一遍。`nonlinear` 已接入 Playwright：

```bash
cd nonlinear
npm test               # 功能清单校验 + 49 条端到端测试（约 60 秒）
npm run test:features  # 只校验「功能清单 ↔ 测试标签」是否一一对应
npm run test:only      # 只跑测试
npm run test:headed    # 带界面，能看见每一步操作
npm run test:ui        # Playwright 交互式调试面板
```

### 功能有编号，测试必须绑上

[docs/功能规格.md](docs/功能规格.md) 是功能的**单一事实来源**，当前登记 43 项功能，每项有唯一编号 `F-xx`。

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
| 学习大纲 | 示例结构、点选开标签、重命名、删除、右键新建空白分支、层级收起展开、长按拖拽改层级、查重跳转/副本、新词建节点、侧边栏折叠/调宽/记忆 |
| 标签与分屏 | 关闭标签、拖拽排序、下拖分屏、关闭分屏、调整比例、交换分屏 |
| 对话 | 流式发送、上下文格式、空输入拦截、生成中禁用、失败提示、持久化、版本回退 |
| 划词标记 | 标记按钮、高亮、去重、点击高亮词的「加入大纲 / 删除标记」菜单 |
| 知识图谱 | 弹窗流式生成 |

**关键设计**：测试拦截 `/api/chat` 并用假 SSE 流替代真实模型调用，不花钱、不联网、不受限流影响。每项功能的验收标准都写在功能规格里，测试只做断言，不重复描述需求。

**不自动验证**：真实接口连通性与回答质量、触屏选区手感、拖拽时的视觉高亮（人工验证，已在规格文档里注明）。

---

## 已实现 vs 待实现

| 需求 | 状态 |
|---|---|
| AI 流式对话 | ✅ |
| 划词标记并点击建立子节点 | ✅ |
| 标签页切换 / 拖拽分屏 | ✅（仅 nonlinear） |
| 侧边栏折叠 / 拖拽调宽 | ✅ 仅 nonlinear，宽度与折叠状态随存档保持 |
| 无限层级 + 拖拽改父级 | ✅ |
| 节点重名查重弹窗 | ✅（仅 nonlinear） |
| 稍后提问队列 | ⚠️ 仅 Threadscape 有 |
| 对话与大纲持久化 | ✅ 两套原型均支持 |
| 子节点继承整条支线记忆 | ❌ 目前只带本节点消息 |
| 知识图谱 + 客观资料引用 | ⚠️ 图谱为模型生成，来源仅 Threadscape 支持 |
| 导出（Markdown / 图片） | ❌ |

详见 [docs/项目内容分析报告.md](docs/项目内容分析报告.md)。

---

## 安全提醒

- 不要把密钥写进 `NEXT_PUBLIC_` 开头的变量——该前缀会在构建时把值内联进前端产物，等于公开。
- 当前实现：`nonlinear` 由用户在设置面板自填，密钥只存浏览器 `localStorage`；登录后同步的只有大纲与对话，不含 Key。`Threadscape-share` 由服务端环境变量持有。
- 如果历史文件夹曾被分享、上传或投屏，应视为密钥已泄露，请到模型控制台吊销后重建。

---

## 下一步（按优先级）

1. ✅ 已移除 `NEXT_PUBLIC_` 密钥注入（2026-10-29），密钥改由用户自填。
2. ✅ 已加入 localStorage 持久化（2026-10-29）。
3. ✅ 大纲侧边栏支持折叠与拖拽调宽（2026-11-03），宽度与折叠状态随存档记忆。
4. 把 `page.js` 拆成 `components/` 与 `lib/`。
5. ✅ 账号体系与服务端存档（2026-11-04），支持多人共用一套部署。
6. 实现「稍后提问队列」。
7. 父链上下文注入，让子节点真正继承支线记忆。
8. 知识图谱接入真实来源链接（复用 `Threadscape-share/app/api/sources`）。
9. 支持导出大纲与对话（同时可作为服务端存档的导入/迁移手段）。

> 若将来要公网部署，把 `nonlinear` 改成服务端持钥（参考 `Threadscape-share`），避免任何人拿你的站点免费转发请求。
