# AGENTS.md

本文件是给 AI 与人类贡献者的工作约定。**任何改动都必须遵守**。

## 项目速览

- 主线产品：`nonlinear/`（Next 16 + React 19，单文件 `app/page.js`）。
- 参考实现：`Threadscape-share/`（不并行开发，只借鉴）。
- 功能规格（单一事实来源）：[docs/功能规格.md](docs/功能规格.md)。
- 端到端测试：`nonlinear/tests/app.spec.mjs`，Playwright + 本地 Chrome。

## 铁律：功能与验证必须同步

功能规格里的每一项都有唯一编号 `F-xx`，并至少被一条测试用 `{ tag: ['@F-xx'] }` 绑定。
`nonlinear/scripts/check-features.mjs` 会**双向**校验：

- 文档里登记了但没有任何测试绑定 → 失败；
- 测试里出现 `@F-xx` 但文档没登记 → 失败；
- 同一个 `F-xx` 在文档里重复登记 → 失败。

### 新增功能的标准流程

1. 在 [docs/功能规格.md](docs/功能规格.md) 对应分组表格里新增一行，写清**行为与验收标准**（面向用户可观察的行为，不写实现细节）。
2. 在 `nonlinear/tests/app.spec.mjs` 写测试，标题用中文描述行为，标签加上新编号：
   ```js
   test('大纲：长按拖拽把节点改为子节点', { tag: ['@F-09'] }, async ({ page }) => { ... })
   ```
3. 运行 `cd nonlinear && npm test`，确认覆盖校验和端到端测试都通过。
4. 再提交代码。顺序不能反——先有规格与验证，再写实现。

### 修改功能

- 行为变了：同步改文档里那一行的描述 + 对应测试的断言。
- 行为没变只是重构：测试应当原样通过；如果测试挂了，说明重构改变了行为，按上一条处理。
- 不要为了让测试变绿而放宽断言，先判断是文档错、测试错还是代码错。

### 删除功能

- 从文档删掉该行，同时删除或改绑对应测试标签。`npm run test:features` 必须仍然通过。

## 常用命令

```bash
cd nonlinear
npm test               # 覆盖校验 + 45 条端到端测试（约 60 秒）
npm run test:features   # 只校验功能清单与测试标签是否一一对应
npm run test:only      # 只跑端到端测试
npm run test:headed    # 带浏览器界面
npm run test:ui        # Playwright 调试面板
npm run build          # 生产构建
npm run lint           # ESLint
npm run reset-password -- <用户名>  # 本地重置密码（服务器上手动跑）
```

## 测试写法约定

- **不真实调用模型**：所有用例拦截 `**/api/chat`，用 `data: {"choices":[{"delta":{"content":"..."}}]}\n\ndata: [DONE]\n\n` 的假 SSE 流返回。禁止在测试里使用真实 Key。
- **每个用例自带状态**：用 `seed(page, { state, apiKey })` 在页面脚本前注入 localStorage；它带 sessionStorage 一次性标记，reload 时不会重复注入。
- **用锚点定位，不靠文案**：优先 `getByTestId` 与 `data-node-name` / `data-tab-name` / `data-pane-id` 等属性。新增交互元素时顺手补 `data-testid`。
- **异步等待用 `expect.poll` 或 `toBeVisible`**，不要用固定 `waitForTimeout` 顶替断言（仅用于等待防抖写入等无 UI 信号的场景）。
- 需要新锚点时，命名保持 kebab-case：`tab-close`、`pane-close`、`split-divider`。

## 代码约定

- 界面文案用简体中文。
- `page.js` 目前是单文件；拆分时保持行为不变并让现有测试原样通过。
- 密钥只存浏览器 localStorage（`deepseek_api_key`），不得写入构建产物、日志或仓库。
- 存档键 `nonlinear-outline-v1`；新增持久化字段要同时处理读取时的缺省与校验，避免旧存档把页面弄白。
- 未登录走 localStorage；登录后 localStorage 只当缓存，服务端 SQLite（`DATABASE_PATH`）是权威。改存档字段时，`app/page.js` 的 `applySavedState` 与 `lib` 侧校验要一起看。
- 账号只隔离大纲与对话；模型 Key 永远不进服务端存档、不进日志。

## 提交前检查

```bash
cd nonlinear && npm run lint && npm test
```

两者都通过才提交。
