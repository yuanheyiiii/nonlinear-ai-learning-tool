import fs from 'node:fs'
import { test, expect } from '@playwright/test'

const STORAGE_KEY = 'nonlinear-outline-v1'
const LLM_CONFIG_KEY = 'nonlinear_llm_config_v1'
const KEY_STORAGE = 'deepseek_api_key'

/**
 * 初始存档注入：在页面脚本执行前写入 localStorage。
 * 这样每个用例都从确定状态开始，不依赖上一个用例的副作用。
 */
async function seed(page, { state = DEMO_STATE, apiKey = 'sk-test-key', llmConfig = null } = {}) {
  await page.addInitScript(([k, s, storeKey, cfg, cfgKey]) => {
    // 同一标签页只注入一次：reload 后应保留页面的真实存档，而不是被重新覆盖
    if (sessionStorage.getItem('__seeded__')) return
    sessionStorage.setItem('__seeded__', '1')
    if (k) localStorage.setItem('deepseek_api_key', k)
    if (s) localStorage.setItem(storeKey, s)
    if (cfg) localStorage.setItem(cfgKey, cfg)
  }, [apiKey, state ? JSON.stringify(state) : null, STORAGE_KEY, llmConfig, LLM_CONFIG_KEY])
}

/** 按节点名精确匹配大纲行，避免「贝叶斯优化」误匹配「贝叶斯优化（1）」 */
function node(page, name) {
  return page.locator(`[data-testid="outline-node"][data-node-name="${name}"]`)
}

/** 有内容可操作的样例大纲：新用户默认是空的，需要这些数据结构时由用例自己注入 */
const DEMO_STATE = {
  version: 1,
  outline: [
    {
      id: '1', name: '贝叶斯优化', children: [
        {
          id: '2', name: '高斯过程', children: [],
          messages: [
            { role: 'user', text: '什么是高斯过程？能用一个生活中的例子解释吗？' },
            { role: 'ai', text: '配置好左下角 API Key 后，在这里提问，我会用 **Markdown** 流式回答。\n\n划词选中任意内容 → 浮条上可复制或点颜色圆点标记 → 该词会在后续回答中高亮显示 → 点击高亮词即可加入左侧大纲。' },
          ],
        },
        { id: '3', name: '代理函数', children: [], messages: [] },
        { id: '4', name: '采集函数', children: [], messages: [] },
      ],
      messages: [],
    },
    { id: '5', name: '神经网络基础', children: [], messages: [] },
  ],
  openTabs: [],
  panes: [{ id: 'pane-1', tabId: null }],
  activePaneId: 'pane-1',
  splitRatio: 50,
  highlights: [],
}

/** 打开样例大纲里的「贝叶斯优化 + 高斯过程」两个标签（数据由 seed 默认注入） */
async function openDefaultTabs(page) {
  await node(page, '贝叶斯优化').click()
  await node(page, '高斯过程').click()
  await expect(page.getByTestId('tab')).toHaveCount(2)
  await expect(page.getByTestId('pane-title')).toContainText('高斯过程')
}

/** 拦截 /api/chat，用假的 SSE 流代替真实模型调用，测试不花钱、不依赖网络 */
async function mockChat(page, chunks = ['这是', '测试回答。']) {
  const requests = []
  await page.route('**/api/chat', async route => {
    try { requests.push(route.request().postDataJSON()) } catch {}
    const body = chunks
      .map(c => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`)
      .join('') + 'data: [DONE]\n\n'
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body,
    })
  })
  return requests
}

/** 一个可控的自定义存档：根节点里放一句含高亮词的话，外加一个同名节点用来触发查重 */
function dupState() {
  return {
    version: 1,
    outline: [
      {
        id: 'a', name: '根话题', children: [],
        messages: [{ role: 'ai', text: '这里讲贝叶斯优化。' }],
      },
      { id: 'x', name: '贝叶斯优化', children: [], messages: [{ role: 'ai', text: '已有节点的内容。' }] },
    ],
    openTabs: ['a'],
    panes: [{ id: 'pane-1', tabId: 'a' }],
    activePaneId: 'pane-1',
    splitRatio: 50,
    highlights: [{ text: '贝叶斯优化' }],
  }
}

/** 知识图谱用例的存档：图谱里出现的名词必须真的在大纲里 */
function graphState(outline, tabId = outline[0]?.id) {
  return {
    version: 1,
    outline,
    openTabs: [tabId],
    panes: [{ id: 'pane-1', tabId }],
    activePaneId: 'pane-1',
    splitRatio: 50,
  }
}

/** 没有重名冲突的存档：高亮词在大纲里不存在 */
function freshTermState() {
  return {
    version: 1,
    outline: [
      {
        id: 'a', name: '根话题', children: [],
        messages: [{ role: 'ai', text: '这里讲梯度下降。' }],
      },
    ],
    openTabs: ['a'],
    panes: [{ id: 'pane-1', tabId: 'a' }],
    activePaneId: 'pane-1',
    splitRatio: 50,
    highlights: [{ text: '梯度下降' }],
  }
}

// ---------------------------------------------------------------- 基础渲染

test('首屏：空大纲 + 欢迎页，无 Key 时自动弹出设置窗', { tag: ['@F-01'] }, async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('settings-modal')).toBeVisible()
  // 新用户不被塞任何示例数据
  await expect(page.getByTestId('outline-node')).toHaveCount(0)
  await expect(page.getByTestId('outline-empty')).toBeVisible()
  // 主区域停在欢迎页，不预先打开标签
  await expect(page.getByTestId('welcome')).toBeVisible()
  await expect(page.getByTestId('tab')).toHaveCount(0)
})

test('自由对话：欢迎页直接开聊，并自动生成一个根节点', { tag: ['@F-39'] }, async ({ page }) => {
  await seed(page)
  await mockChat(page, ['先从这里', '开始。'])
  await page.goto('/')

  // 首屏是欢迎页：有大输入框和示例提示，没有标签
  await expect(page.getByTestId('welcome')).toBeVisible()
  await expect(page.getByTestId('welcome-input')).toBeVisible()
  await expect(page.getByTestId('welcome-suggestion')).toHaveCount(3)
  await expect(page.getByTestId('tab')).toHaveCount(0)

  // 直接开聊：自动成为新的根节点，标题取第一行
  await page.getByTestId('welcome-input').fill('我想从头理解贝叶斯优化')
  await page.getByTestId('welcome-send').click()

  await expect(page.getByTestId('welcome')).toBeHidden()
  await expect(node(page, '我想从头理解贝叶斯优化')).toHaveCount(1)
  await expect(page.getByTestId('tab')).toHaveCount(1)
  await expect(page.getByTestId('tab')).toHaveAttribute('data-tab-name', '我想从头理解贝叶斯优化')
  await expect(page.getByTestId('msg-user').last()).toHaveText('我想从头理解贝叶斯优化')
  await expect(page.getByTestId('msg-ai').last()).toContainText('先从这里开始。')

  // 点「新建对话」回到欢迎页，原节点仍保留在大纲里
  await page.getByTestId('new-chat').click()
  await expect(page.getByTestId('welcome')).toBeVisible()
  await expect(node(page, '我想从头理解贝叶斯优化')).toHaveCount(1)
})

test('自由对话：拼音选词时的回车不会误发', { tag: ['@F-39'] }, async ({ page }) => {
  await seed(page, { state: null })
  const requests = await mockChat(page, ['不该发出去'])
  await page.goto('/')

  const input = page.getByTestId('welcome-input')
  await input.fill('beiyesi')
  // 输入法合成态（拼音还没上屏）时按回车：不应发送
  await input.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true })))
  await page.waitForTimeout(400)

  await expect(page.getByTestId('welcome')).toBeVisible()
  await expect(input).toHaveValue('beiyesi')
  expect(requests.length).toBe(0)
})

test('设置 Key：保存后写入 localStorage 并显示已配置', { tag: ['@F-02'] }, async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('key-input').fill('sk-abc123')
  await page.getByTestId('save-key').click()

  await expect(page.getByTestId('settings-modal')).toBeHidden()
  await expect(page.getByRole('button', { name: /API 已配置/ })).toBeVisible()
  expect(await page.evaluate(k => localStorage.getItem(k), KEY_STORAGE)).toBe('sk-abc123')
})

test('大纲点选：点击节点会新增标签页并切换对话区', { tag: ['@F-06'] }, async ({ page }) => {
  await seed(page)
  await page.goto('/')

  await expect(page.getByTestId('welcome')).toBeVisible()
  await expect(page.getByTestId('tab')).toHaveCount(0)
  await page.getByTestId('outline-node').filter({ hasText: '代理函数' }).click()

  await expect(page.getByTestId('welcome')).toBeHidden()
  await expect(page.getByTestId('tab')).toHaveCount(1)
  await expect(page.getByTestId('pane')).toContainText('代理函数')
  await expect(page.getByTestId('messages')).toContainText('还没有对话')
})

// ---------------------------------------------------------------- 对话与流式

test('发送消息：流式渲染回答，并把上下文按 OpenAI 格式提交', { tag: ['@F-22'] }, async ({ page }) => {
  await seed(page)
  const requests = await mockChat(page)
  await page.goto('/')

  await page.getByTestId('outline-node').filter({ hasText: '高斯过程' }).click()
  await page.getByTestId('chat-input').fill('测试问题')
  await page.getByTestId('send').click()

  await expect(page.getByTestId('msg-user').last()).toHaveText('测试问题')
  await expect(page.getByTestId('msg-ai').last()).toContainText('这是测试回答。')

  expect(requests).toHaveLength(1)
  const messages = requests[0].messages
  expect(messages[0].role).toBe('system')
  expect(messages[messages.length - 1]).toEqual({ role: 'user', content: '测试问题' })
  // 演示数据里的历史问答也应带上，且角色名必须是 assistant 而不是 ai
  expect(messages.some(m => m.role === 'assistant')).toBe(true)
  expect(messages.some(m => m.role === 'ai')).toBe(false)
})

/** 两轮完整问答，用来验证单条消息的删除 */
function messageActionsState() {
  return {
    version: 1,
    outline: [{
      id: 'a', name: '单条消息', children: [],
      messages: [
        { role: 'user', text: '问题一', id: 'u1' },
        { role: 'ai', text: '回答一', id: 'a1' },
        { role: 'user', text: '问题二', id: 'u2' },
        { role: 'ai', text: '回答二', id: 'a2' },
      ],
    }],
    openTabs: ['a'],
    panes: [{ id: 'pane-1', tabId: 'a' }],
    activePaneId: 'pane-1',
    splitRatio: 50,
    highlights: [{ text: '回答一', msgId: 'a1', nodeId: 'a', index: 0 }],
  }
}

test('对话：删除先弹确认，按钮常显在文本下方，窄屏可见', { tag: ['@F-67'] }, async ({ page }) => {
  await seed(page, { state: messageActionsState() })
  await page.goto('/')

  await expect(page.getByTestId('msg-user')).toHaveCount(2)
  await expect(page.getByTestId('msg-ai')).toHaveCount(2)

  // 删除按钮一直显示，不需要悬停才出现；「重新生成」已移除
  const firstAi = page.getByTestId('msg-ai').first()
  const firstAiRow = firstAi.locator('..')
  await expect(firstAiRow.locator('.msg-actions')).toHaveCSS('opacity', '1')
  await expect(firstAiRow.getByTestId('msg-delete')).toBeVisible()
  await expect(page.getByTestId('msg-regenerate')).toHaveCount(0)

  // 删除按钮在气泡下方，而不是挤在左右两侧
  const bubbleBox = await firstAi.boundingBox()
  const btnBox = await firstAiRow.getByTestId('msg-delete').boundingBox()
  expect(btnBox.y).toBeGreaterThan(bubbleBox.y + bubbleBox.height - 1)

  // 窄屏下按钮完整落在视口内，仍位于气泡下方
  await page.setViewportSize({ width: 360, height: 720 })
  const narrowBox = await firstAiRow.getByTestId('msg-delete').boundingBox()
  const narrowBubble = await firstAi.boundingBox()
  expect(narrowBox.x).toBeGreaterThanOrEqual(0)
  expect(narrowBox.x + narrowBox.width).toBeLessThanOrEqual(360)
  expect(narrowBox.y).toBeGreaterThan(narrowBubble.y + narrowBubble.height - 1)

  await firstAiRow.getByTestId('msg-delete').click()

  // 删除前先弹确认：弹窗里显示要删的内容，没确认之前不动聊天记录
  const dialog = page.getByTestId('delete-dialog')
  await expect(dialog).toBeVisible()
  await expect(page.getByTestId('delete-preview')).toContainText('回答一')
  await expect(page.getByTestId('msg-ai')).toHaveCount(2)

  // 取消：弹窗关闭，记录原样保留
  await page.getByTestId('delete-cancel').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('msg-ai')).toHaveCount(2)

  // 确认后才真正删除
  await firstAiRow.getByTestId('msg-delete').click()
  await page.getByTestId('delete-confirm').click()
  await expect(dialog).toHaveCount(0)

  // 只删这一条：第二条回答与两条提问都不动
  await expect(page.getByTestId('msg-ai')).toHaveCount(1)
  await expect(page.getByTestId('msg-ai').locator('.markdown-body')).toHaveText('回答二')
  await expect(page.getByTestId('msg-user')).toHaveCount(2)

  // 删除时连带清掉挂在这条消息上的高亮
  await page.waitForTimeout(700)
  const saved = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), STORAGE_KEY)
  expect(saved.highlights).toHaveLength(0)

  // 用户消息同样可以删除，同样要先确认
  const firstUserRow = page.getByTestId('msg-user').first().locator('..')
  await firstUserRow.getByTestId('msg-delete').click()
  await expect(dialog).toBeVisible()
  await expect(page.getByTestId('delete-preview')).toContainText('问题一')
  await page.getByTestId('delete-confirm').click()
  await expect(page.getByTestId('msg-user')).toHaveCount(1)

  // 刷新后删除结果仍在
  await page.waitForTimeout(700)
  await page.reload()
  await expect(page.getByTestId('msg-user')).toHaveCount(1)
  await expect(page.getByTestId('msg-ai')).toHaveCount(1)
})

test('外观：默认跟随系统，按钮可切亮/暗并在刷新后保持', { tag: ['@F-68'] }, async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await seed(page)
  await page.goto('/')

  const html = page.locator('html')
  const toggle = page.getByTestId('theme-toggle')

  // 默认跟随系统：系统深色就直接用深色，且侧栏换成深色底
  await expect(toggle).toHaveAttribute('data-theme-mode', 'system')
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByTestId('outline')).toHaveCSS('background-color', 'rgb(19, 16, 36)')

  // 系统外观变化时实时跟随
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(html).toHaveAttribute('data-theme', 'light')
  await expect(page.getByTestId('outline')).toHaveCSS('background-color', 'rgb(255, 255, 255)')

  // 手动切换：亮色 → 深色 → 跟随系统
  await toggle.click()
  await expect(toggle).toHaveAttribute('data-theme-mode', 'light')
  await expect(html).toHaveAttribute('data-theme', 'light')
  await toggle.click()
  await expect(toggle).toHaveAttribute('data-theme-mode', 'dark')
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByTestId('outline')).toHaveCSS('background-color', 'rgb(19, 16, 36)')

  // 第三次点击回到跟随系统
  await toggle.click()
  await expect(toggle).toHaveAttribute('data-theme-mode', 'system')
  await expect(html).toHaveAttribute('data-theme', 'light')

  // 选中的模式刷新后保持
  await toggle.click() // 亮色
  await toggle.click() // 深色
  await page.reload()
  await expect(page.getByTestId('theme-toggle')).toHaveAttribute('data-theme-mode', 'dark')
  await expect(html).toHaveAttribute('data-theme', 'dark')
})

// ---------------------------------------------------------------- 持久化

test('持久化：刷新后大纲、对话、标签都还在', { tag: ['@F-25'] }, async ({ page }) => {
  await seed(page)
  await mockChat(page, ['持久化', '已验证。'])
  await page.goto('/')

  await page.getByTestId('outline-node').filter({ hasText: '高斯过程' }).click()
  await page.getByTestId('chat-input').fill('这条消息刷新后应该还在')
  await page.getByTestId('send').click()
  await expect(page.getByTestId('msg-ai').last()).toContainText('持久化已验证。')

  // 等持久化 effect 的 400ms 节流写入完成
  await page.waitForTimeout(700)
  await page.reload()

  await expect(page.getByTestId('msg-user').last()).toHaveText('这条消息刷新后应该还在')
  await expect(page.getByTestId('tab')).toHaveCount(1)
  await expect(page.getByTestId('pane')).toContainText('高斯过程')
})

test('持久化：存档版本不匹配时回退到空大纲，而不是白屏', { tag: ['@F-26'] }, async ({ page }) => {
  await seed(page, {
    state: { version: 999, outline: [{ id: 'z', name: '过期节点', children: [], messages: [] }] },
  })
  await page.goto('/')

  await expect(page.getByTestId('outline-node')).toHaveCount(0)
  await expect(page.getByTestId('outline-empty')).toBeVisible()
  await expect(page.getByTestId('outline')).not.toContainText('过期节点')
})

// ---------------------------------------------------------------- 分支与查重

test('查重：点击已存在的词会弹窗，选择跳转到已有节点', { tag: ['@F-10'] }, async ({ page }) => {
  await seed(page, { state: dupState() })
  await page.goto('/')

  await page.locator('.hl-term', { hasText: '贝叶斯优化' }).click({ button: 'right' })
  await page.getByTestId('hl-add').click()
  await expect(page.getByTestId('dup-dialog')).toBeVisible()
  await expect(page.getByTestId('dup-dialog')).toContainText('大纲中已存在')

  await page.getByTestId('dup-goto').click()
  await expect(page.getByTestId('dup-dialog')).toBeHidden()
  await expect(page.getByTestId('pane')).toContainText('贝叶斯优化')
  await expect(page.getByTestId('messages')).toContainText('已有节点的内容。')
})

test('查重：选择新建副本会生成「（1）」节点且不覆盖原节点', { tag: ['@F-11'] }, async ({ page }) => {
  await seed(page, { state: dupState() })
  await page.goto('/')

  await page.locator('.hl-term', { hasText: '贝叶斯优化' }).click({ button: 'right' })
  await page.getByTestId('hl-add').click()
  await page.getByTestId('dup-create').click()

  await expect(page.getByTestId('dup-dialog')).toBeHidden()
  await expect(node(page, '贝叶斯优化（1）')).toHaveCount(1)
  await expect(node(page, '贝叶斯优化')).toHaveCount(1)
})

test('分支：点击新词直接在大纲生成子节点，不弹查重窗', { tag: ['@F-12'] }, async ({ page }) => {
  await seed(page, { state: freshTermState() })
  await page.goto('/')

  await page.locator('.hl-term', { hasText: '梯度下降' }).click({ button: 'right' })
  await page.getByTestId('hl-add').click()

  await expect(page.getByTestId('dup-dialog')).toBeHidden()
  await expect(node(page, '梯度下降')).toHaveCount(1)
})

// ---------------------------------------------------------------- 大纲编辑

test('大纲：右键删除节点先弹确认，整棵子树与标签一起移除', { tag: ['@F-08'] }, async ({ page }) => {
  await seed(page)
  await page.goto('/')
  await openDefaultTabs(page)
  await expect(page.getByTestId('outline-node')).toHaveCount(5)

  await node(page, '贝叶斯优化').click({ button: 'right' })
  await page.getByTestId('menu-delete').click()

  // 先确认：弹窗说清这棵子树有多大，未确认前不动大纲和标签
  const dialog = page.getByTestId('delete-node-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('贝叶斯优化')
  const summary = page.getByTestId('delete-node-summary')
  await expect(dialog).toContainText('3 个子节点')
  await expect(summary).toContainText('4 个节点')
  await expect(summary).toContainText('2 条聊天记录')
  await expect(page.getByTestId('outline-node')).toHaveCount(5)
  await expect(page.getByTestId('tab')).toHaveCount(2)

  // 取消：节点和标签都原样保留
  await page.getByTestId('delete-node-cancel').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('outline-node')).toHaveCount(5)
  await expect(page.getByTestId('tab')).toHaveCount(2)

  // 确认后才删除整棵子树；子节点的标签也不能留下空壳
  await node(page, '贝叶斯优化').click({ button: 'right' })
  await page.getByTestId('menu-delete').click()
  await page.getByTestId('delete-node-confirm').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('outline-node')).toHaveCount(1)
  await expect(page.getByTestId('outline')).not.toContainText('采集函数')
  await expect(page.getByTestId('tab')).toHaveCount(0)
})

test('大纲：右键菜单可以重命名节点', { tag: ['@F-07'] }, async ({ page }) => {
  await seed(page)
  await page.goto('/')

  await node(page, '神经网络基础').click({ button: 'right' })
  await page.getByTestId('menu-rename').click()

  const input = page.locator('[data-testid="outline-node"] input')
  await input.fill('深度学习')
  await input.press('Enter')

  await expect(node(page, '深度学习')).toHaveCount(1)
  await expect(node(page, '神经网络基础')).toHaveCount(0)
})

// ---------------------------------------------------------------- 存档管理

test('存档：清除本地数据后回到空大纲', { tag: ['@F-04'] }, async ({ page }) => {
  await seed(page, { state: dupState() })
  await page.goto('/')

  await expect(page.getByTestId('outline-node')).toHaveCount(2)
  await page.getByRole('button', { name: /API 已配置/ }).click()
  page.on('dialog', d => d.accept())
  await page.getByTestId('clear-storage').click()

  await page.waitForLoadState('load')
  await expect(page.getByTestId('outline-node')).toHaveCount(0)
  await expect(page.getByTestId('outline-empty')).toBeVisible()
  expect(await page.evaluate(k => localStorage.getItem(k), STORAGE_KEY)).toBeNull()
})

// ---------------------------------------------------------------- 侧边栏折叠与调宽

test('侧边栏：可以折叠成细栏再展开', { tag: ['@F-13'] }, async ({ page }) => {
  await seed(page)
  await page.goto('/')
  await expect(page.getByTestId('outline-node')).toHaveCount(5)

  await page.getByTestId('sidebar-collapse').click()
  await expect(page.getByTestId('outline-rail')).toBeVisible()
  await expect(page.getByTestId('outline-node')).toHaveCount(0)
  // 宽度有 0.18s 过渡动画，等它稳定到细栏宽度
  await expect.poll(async () => (await page.getByTestId('outline').boundingBox()).width).toBeLessThan(40)

  await page.getByTestId('sidebar-expand').click()
  await expect(page.getByTestId('outline-node')).toHaveCount(5)
  await expect.poll(async () => Math.round((await page.getByTestId('outline').boundingBox()).width)).toBe(280)
})

test('侧边栏：拖拽可调整宽度，双击复位', { tag: ['@F-14'] }, async ({ page }) => {
  await seed(page)
  await page.goto('/')

  const before = await page.getByTestId('outline').boundingBox()
  const handle = await page.getByTestId('sidebar-resizer').boundingBox()

  await page.mouse.move(handle.x + handle.width / 2, handle.y + 200)
  await page.mouse.down()
  await page.mouse.move(handle.x + handle.width / 2 + 120, handle.y + 200, { steps: 8 })
  await page.mouse.up()

  const grown = await page.getByTestId('outline').boundingBox()
  expect(grown.width).toBeGreaterThan(before.width + 100)
  expect(grown.width).toBeLessThanOrEqual(560)

  await page.getByTestId('sidebar-resizer').dblclick()
  await page.waitForTimeout(300)
  expect((await page.getByTestId('outline').boundingBox()).width).toBeCloseTo(280, 0)
})

test('侧边栏：宽度与折叠状态刷新后保持', { tag: ['@F-15'] }, async ({ page }) => {
  await seed(page)
  await page.goto('/')

  const handle = await page.getByTestId('sidebar-resizer').boundingBox()
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 200)
  await page.mouse.down()
  await page.mouse.move(handle.x + handle.width / 2 + 90, handle.y + 200, { steps: 6 })
  await page.mouse.up()
  const resized = (await page.getByTestId('outline').boundingBox()).width

  await page.waitForTimeout(700)
  await page.reload()
  await page.waitForTimeout(300)
  expect((await page.getByTestId('outline').boundingBox()).width).toBeCloseTo(resized, 0)

  await page.getByTestId('sidebar-collapse').click()
  await page.waitForTimeout(700)
  await page.reload()
  await expect(page.getByTestId('outline-rail')).toBeVisible()
})

// ---------------------------------------------------------------- 密钥：连接测试

test('密钥：测试连接可反馈成功与失败', { tag: ['@F-03'] }, async ({ page }) => {
  await page.goto('/')
  let mode = 'ok'
  await page.route('**/api/chat', route => {
    if (mode === 'ok') {
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
        body: `data: ${JSON.stringify({ choices: [{ delta: { content: '连接成功' } }] })}\n\ndata: [DONE]\n\n`,
      })
    }
    const status = mode === 'auth' ? 401 : 500
    const error = mode === 'auth' ? 'Invalid token' : 'upstream exploded'
    return route.fulfill({
      status,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ error }),
    })
  })

  await page.getByTestId('key-input').fill('sk-bad-or-good')
  await page.getByTestId('test-key').click()
  await expect(page.getByTestId('key-test-result')).toContainText('连接成功')

  // 失败要说清是服务端挂了，而不是让用户去猜 Key 和余额
  mode = 'server'
  await page.getByTestId('test-key').click()
  const result = page.getByTestId('key-test-result')
  await expect(result).toContainText('连接失败：服务端出错：upstream exploded')
  await expect(result).not.toContainText('余额')

  // 真正的鉴权失败才指向 Key
  mode = 'auth'
  await page.getByTestId('test-key').click()
  await expect(result).toContainText('连接失败：API Key 无效或已过期')
})

// ---------------------------------------------------------------- 大纲：长按拖拽

test('大纲：长按拖拽把节点改为子节点', { tag: ['@F-09'] }, async ({ page }) => {
  await seed(page)
  await page.goto('/')

  const src = await node(page, '采集函数').boundingBox()
  const target = await node(page, '神经网络基础').boundingBox()

  // 按住 500ms 以上进入拖拽模式，再拖到目标节点的中间区域（成为子节点）
  await page.mouse.move(src.x + 40, src.y + src.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(700)
  await page.mouse.move(target.x + 40, target.y + target.height / 2, { steps: 12 })
  await page.mouse.up()

  await expect.poll(async () =>
    page.getByTestId('outline-node').evaluateAll(els => els.map(e => e.getAttribute('data-node-name')))
  ).toEqual(['贝叶斯优化', '高斯过程', '代理函数', '神经网络基础', '采集函数'])
})

// ---------------------------------------------------------------- 标签

test('标签：点 × 关闭标签且不会自动重开', { tag: ['@F-16'] }, async ({ page }) => {
  await seed(page)
  await page.goto('/')
  await openDefaultTabs(page)
  await expect(page.getByTestId('tab')).toHaveCount(2)

  await page.locator('[data-testid="tab"][data-tab-name="贝叶斯优化"] [data-testid="tab-close"]').click()

  await expect(page.getByTestId('tab')).toHaveCount(1)
  await expect(page.locator('[data-testid="tab"][data-tab-name="贝叶斯优化"]')).toHaveCount(0)
  await page.waitForTimeout(500)
  await expect(page.getByTestId('tab')).toHaveCount(1)
})

test('标签：拖拽可调整顺序', { tag: ['@F-17'] }, async ({ page }) => {
  await seed(page)
  await page.goto('/')
  await openDefaultTabs(page)

  const second = await page.locator('[data-testid="tab"][data-tab-name="高斯过程"]').boundingBox()
  const first = await page.locator('[data-testid="tab"][data-tab-name="贝叶斯优化"]').boundingBox()

  await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2)
  await page.mouse.down()
  await page.mouse.move(first.x + 2, first.y + first.height / 2, { steps: 12 })
  await page.mouse.up()

  await expect.poll(async () =>
    page.getByTestId('tab').evaluateAll(els => els.map(e => e.getAttribute('data-tab-name')))
  ).toEqual(['高斯过程', '贝叶斯优化'])
})

// ---------------------------------------------------------------- 分屏

async function splitByDrag(page, tabName) {
  const tab = await page.locator(`[data-testid="tab"][data-tab-name="${tabName}"]`).boundingBox()
  await page.mouse.move(tab.x + tab.width / 2, tab.y + tab.height / 2)
  await page.mouse.down()
  await page.mouse.move(tab.x + tab.width / 2 + 4, tab.y + tab.height / 2 + 80, { steps: 12 })
  await page.mouse.up()
  await expect(page.getByTestId('pane')).toHaveCount(2)
}

test('分屏：标签下拖开分屏，并可关闭分屏', { tag: ['@F-18', '@F-19'] }, async ({ page }) => {
  await seed(page)
  await page.goto('/')
  await openDefaultTabs(page)

  await splitByDrag(page, '贝叶斯优化')
  await expect(page.getByTestId('pane-title').first()).toContainText('贝叶斯优化')
  await expect(page.getByTestId('pane-title').last()).toContainText('高斯过程')

  await page.getByTestId('pane-close').first().click()
  await expect(page.getByTestId('pane')).toHaveCount(1)
  await expect(page.getByTestId('pane-title')).toHaveCount(1)
})

test('分屏：拖拽分隔条调整左右比例', { tag: ['@F-20'] }, async ({ page }) => {
  await seed(page)
  await page.goto('/')
  await openDefaultTabs(page)
  await splitByDrag(page, '贝叶斯优化')

  const before = (await page.getByTestId('pane').first().boundingBox()).width
  const divider = await page.getByTestId('split-divider').boundingBox()

  await page.mouse.move(divider.x + 2, divider.y + divider.height / 2)
  await page.mouse.down()
  await page.mouse.move(divider.x + 2 + 100, divider.y + divider.height / 2, { steps: 10 })
  await page.mouse.up()

  const after = (await page.getByTestId('pane').first().boundingBox()).width
  expect(after).toBeGreaterThan(before + 60)
})

test('分屏：拖拽标题栏交换左右内容', { tag: ['@F-21'] }, async ({ page }) => {
  await seed(page)
  await page.goto('/')
  await openDefaultTabs(page)
  await splitByDrag(page, '贝叶斯优化')
  await expect(page.getByTestId('pane-title').first()).toContainText('贝叶斯优化')

  const handle = await page.getByTestId('pane-handle').last().boundingBox()
  const container = await page.getByTestId('pane').first().boundingBox()

  await page.mouse.move(handle.x + 40, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(container.x + 60, handle.y + handle.height / 2, { steps: 12 })
  await page.mouse.up()

  await expect(page.getByTestId('pane-title').first()).toContainText('高斯过程')
})

// ---------------------------------------------------------------- 输入与错误

test('输入：空内容不发送，回车发送，生成中禁用', { tag: ['@F-23'] }, async ({ page }) => {
  await seed(page)
  let calls = 0
  await page.route('**/api/chat', async route => {
    calls += 1
    await new Promise(r => setTimeout(r, 500))
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: '收到' } }] })}\n\ndata: [DONE]\n\n`,
    })
  })
  await page.goto('/')
  await openDefaultTabs(page)

  const before = await page.getByTestId('msg-user').count()
  await page.getByTestId('send').click()
  await page.waitForTimeout(200)
  expect(calls).toBe(0)
  expect(await page.getByTestId('msg-user').count()).toBe(before)

  await page.getByTestId('chat-input').fill('回车发送测试')
  await page.getByTestId('chat-input').press('Enter')

  await expect(page.getByTestId('send')).toBeDisabled()
  await expect(page.getByTestId('chat-input')).toBeDisabled()
  await expect(page.getByTestId('send')).toContainText('生成中')

  await expect(page.getByTestId('msg-ai').last()).toContainText('收到')
  await expect(page.getByTestId('send')).toBeEnabled()
  await expect(page.getByTestId('send')).toContainText('发送')
})

test('渲染：区间波浪号不被误判为删除线，成对 ~~ 仍生效', { tag: ['@F-37'] }, async ({ page }) => {
  const state = {
    version: 1,
    outline: [{
      id: 'a', name: '渲染', children: [],
      messages: [{ role: 'ai', text: '实践建议：写严谨代码/公式要低温度（0.1~0.3），写广告文案/故事要高温度（0.7~1.0）。覆盖 30~70% 的场景。\n\n~~这条结论已过时~~' }],
    }],
    openTabs: ['a'],
    panes: [{ id: 'pane-1', tabId: 'a' }],
    activePaneId: 'pane-1',
    splitRatio: 50,
    highlights: [],
  }
  await seed(page, { state })
  await page.goto('/')

  const body = page.getByTestId('msg-ai').first()
  await expect(body).toContainText('（0.1~0.3）')
  await expect(body).toContainText('（0.7~1.0）')
  await expect(body).toContainText('30~70%')

  // 区间不应产生任何删除线，成对的 ~~ 仍然渲染
  await expect(body.locator('del')).toHaveCount(1)
  await expect(body.locator('del')).toHaveText('这条结论已过时')
})

test('渲染：数学公式用 KaTeX 排版，不再原样露出 $ 定界符', { tag: ['@F-69'] }, async ({ page }) => {
  const state = {
    version: 1,
    outline: [{
      id: 'math', name: '公式', children: [],
      messages: [{
        role: 'ai',
        text: [
          '行内公式 $a^2+b^2=c^2$ 应该排出来。',
          '$$A = PDP^{-1}, \\qquad D = \\operatorname{diag}(\\lambda_1,\\dots,\\lambda_n)$$',
          '方括号写法 \\[ \\sum_{k=1}^{n} k = \\frac{n(n+1)}{2} \\] 也要认。',
          '写错的 $\\undefinedcmd{x}$ 只在这一处标红，不影响整段渲染。',
          '代码块里的示例保持原样：\n\n```latex\n$$x$$\n```',
        ].join('\n\n'),
      }],
    }],
    openTabs: ['math'],
    panes: [{ id: 'pane-1', tabId: 'math' }],
    activePaneId: 'pane-1',
    splitRatio: 50,
    highlights: [],
  }
  await seed(page, { state })
  await page.goto('/')

  const body = page.getByTestId('msg-ai').first()
  // 行内公式与两处块级公式都产出了 KaTeX 结构（单行 $$...$$ 也要按块级居中）
  await expect(body.locator('.katex').first()).toBeVisible()
  await expect(body.locator('.katex-display')).toHaveCount(2)
  // 定界符与 LaTeX 源码不再出现在正文里
  await expect(body).not.toContainText('$a^2+b^2=c^2$')
  await expect(body).not.toContainText('\\operatorname{diag}')
  await expect(body).not.toContainText('\\sum_{k=1}^{n}')
  // 代码块不被当成公式改写
  await expect(body.locator('pre')).toContainText('$$x$$')
  // KaTeX 样式表确实加载了（字体名来自 katex.min.css）
  const fontFamily = await body.locator('.katex').first().evaluate(el => getComputedStyle(el).fontFamily)
  expect(fontFamily).toContain('KaTeX')
  // 单条公式写错时不抛错、不白屏：这一处渲染成红字，后面的正文照常显示
  const broken = body.locator('.katex').last()
  await expect(broken).toContainText('undefinedcmd')
  const brokenColor = await broken.evaluate(el => {
    const colored = el.querySelector('[style*="color"]')
    return colored ? getComputedStyle(colored).color : ''
  })
  expect(brokenColor).toBe('rgb(220, 38, 38)')
  await expect(body).toContainText('不影响整段渲染')
})

test('请求失败：显示错误气泡并区分原因', { tag: ['@F-24'] }, async ({ page }) => {
  await seed(page)
  let reply = { status: 500, body: { error: 'mock 服务端炸了' } }
  await page.route('**/api/chat', route => route.fulfill({
    status: reply.status,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(reply.body),
  }))
  await page.goto('/')
  await openDefaultTabs(page)

  const ask = async text => {
    await page.getByTestId('chat-input').fill(text)
    await page.getByTestId('send').click()
  }

  // 500 是服务端问题：只报原因，不该让用户去检查 Key
  await ask('这次会失败')
  let bubble = page.getByTestId('msg-ai').last()
  await expect(bubble).toContainText('❌ 请求失败：服务端出错：mock 服务端炸了')
  await expect(bubble).not.toContainText('API Key')

  // 429 是限流：提示稍后重试，也不该甩给 Key
  reply = { status: 429, body: { error: 'rate limit exceeded' } }
  await ask('再试一次')
  bubble = page.getByTestId('msg-ai').last()
  await expect(bubble).toContainText('限流')
  await expect(bubble).not.toContainText('API Key')

  // 402 才提示余额/额度
  reply = { status: 402, body: { error: 'Insufficient Balance' } }
  await ask('第三次')
  bubble = page.getByTestId('msg-ai').last()
  await expect(bubble).toContainText('余额或额度不足')

  // 401 才是真的 Key 问题
  reply = { status: 401, body: { error: 'Invalid token' } }
  await ask('第四次')
  bubble = page.getByTestId('msg-ai').last()
  await expect(bubble).toContainText('API Key 无效或已过期')
  await expect(bubble).not.toContainText('余额')
})

// ---------------------------------------------------------------- 划词标记

async function selectInAnswer(page, needle, nth = 0) {
  // 存档是在 useEffect 里恢复的，先等 hydrate 完成，避免还停在示例大纲上
  await page.waitForFunction(() => document.querySelector('[data-hydrated="true"]'))
  await page.evaluate(({ text, n }) => {
    const host = document.querySelector('[data-testid="msg-ai"]')
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT)
    let node
    let seen = 0
    while ((node = walker.nextNode())) {
      const content = node.textContent
      let from = 0
      while (true) {
        const idx = content.indexOf(text, from)
        if (idx === -1) break
        if (seen === n) {
          const range = document.createRange()
          range.setStart(node, idx)
          range.setEnd(node, idx + text.length)
          const sel = window.getSelection()
          sel.removeAllRanges()
          sel.addRange(range)
          host.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
          return
        }
        seen++
        from = idx + text.length
      }
    }
    throw new Error(`回答里找不到第 ${n + 1} 个「${text}」`)
  }, { text: needle, n: nth })
}

// 在任意容器里选中第一处文字（文档阅读区复用同一套划词逻辑）
async function selectText(locator, needle) {
  await locator.evaluate((host, text) => {
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT)
    let node
    while ((node = walker.nextNode())) {
      const idx = node.textContent.indexOf(text)
      if (idx === -1) continue
      const range = document.createRange()
      range.setStart(node, idx)
      range.setEnd(node, idx + text.length)
      const sel = window.getSelection()
      sel.removeAllRanges()
      sel.addRange(range)
      host.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
      return
    }
    throw new Error(`容器里找不到「${text}」`)
  }, needle)
}

// 选中从 a 到 b 的整段（允许跨粗体等行内节点）
async function selectAcross(page, startNeedle, endNeedle) {
  await page.waitForFunction(() => document.querySelector('[data-hydrated="true"]'))
  await page.evaluate(({ a, b }) => {
    const host = document.querySelector('[data-testid="msg-ai"]')
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT)
    const nodes = []
    let n
    while ((n = walker.nextNode())) nodes.push(n)
    const full = nodes.map(x => x.data).join('')
    const s = full.indexOf(a)
    const e = full.indexOf(b, s) + b.length
    if (s < 0 || e <= s) throw new Error('选区锚点未找到')
    const locate = (idx, isEnd) => {
      let off = 0
      for (const node of nodes) {
        const len = node.data.length
        if (isEnd ? idx <= off + len : idx < off + len) return [node, idx - off]
        off += len
      }
      const last = nodes[nodes.length - 1]
      return [last, last.data.length]
    }
    const [sn, so] = locate(s, false)
    const [en, eo] = locate(e, true)
    const range = document.createRange()
    range.setStart(sn, so)
    range.setEnd(en, eo)
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(range)
    host.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  }, { a: startNeedle, b: endNeedle })
}

// 高亮元素对应的序号：它在整段可见文本里是第几个该词
async function highlightedOrdinals(page, needle) {
  return page.evaluate((text) => {
    const root = document.querySelector('[data-testid="msg-ai"] .markdown-body')
    return [...root.querySelectorAll('.hl-term')].map(el => {
      const r = document.createRange()
      r.setStart(root, 0)
      r.setEndBefore(el)
      return r.toString().split(text).length - 1
    })
  }, needle)
}

test('划词：选中文字出现复制与四色浮条，点颜色高亮该词', { tag: ['@F-27'] }, async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await seed(page)
  await page.goto('/')
  await openDefaultTabs(page)

  await selectInAnswer(page, 'Markdown')
  const bar = page.getByTestId('marker-bar')
  await expect(bar).toBeVisible()
  // 浮条只有「复制」和四个颜色圆点，不再有 🏷️ 或「标记」字样
  await expect(bar).not.toContainText('🏷️')
  await expect(bar).not.toContainText('标记')
  await expect(page.getByTestId('marker-copy')).toHaveText('复制')
  await expect(page.getByTestId('marker-btn')).toBeVisible()

  // 复制：把选中原文写入剪贴板，浮条收起，正文不受影响
  await page.getByTestId('marker-copy').click()
  await expect(page.getByTestId('marker-btn')).toBeHidden()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Markdown')
  await expect(page.locator('.hl-term')).toHaveCount(0)

  // 再选一次，点黄色圆点照常高亮
  await selectInAnswer(page, 'Markdown')
  await expect(page.getByTestId('marker-btn')).toBeVisible()
  await page.getByTestId('marker-btn').click()

  await expect(page.getByTestId('marker-btn')).toBeHidden()
  await expect(page.locator('.hl-term', { hasText: 'Markdown' })).toHaveCount(1)
})

test('划词：标点与箭头只高亮选中的那一处', { tag: ['@F-27'] }, async ({ page }) => {
  const state = {
    version: 1,
    outline: [{ id: 'a', name: '标点', children: [], messages: [{ role: 'ai', text: 'A->B，然后 C->D，最后 -> 结束。' }] }],
    openTabs: ['a'],
    panes: [{ id: 'pane-1', tabId: 'a' }],
    activePaneId: 'pane-1',
    splitRatio: 50,
    highlights: [],
  }
  await seed(page, { state })
  await page.goto('/')

  const answer = page.getByTestId('msg-ai').first()

  // 标第二处箭头：只亮这一处
  await selectInAnswer(page, '->', 1)
  await page.getByTestId('marker-btn').click()
  await expect(page.locator('.hl-term')).toHaveCount(1)
  expect(await highlightedOrdinals(page, '->')).toEqual([1])

  // 再标第三处，两处分别高亮
  await selectInAnswer(page, '->', 2)
  await page.getByTestId('marker-btn').click()
  await expect(page.locator('.hl-term')).toHaveCount(2)
  expect(await highlightedOrdinals(page, '->')).toEqual([1, 2])

  // 删除也一对一：删掉第一处，另一处保留
  await page.locator('.hl-term', { hasText: '->' }).first().click({ button: 'right' })
  await page.getByTestId('hl-remove').click()
  await expect(page.locator('.hl-term')).toHaveCount(1)
  expect(await highlightedOrdinals(page, '->')).toEqual([2])

  // 位置信息随存档保存，刷新后仍只亮那一处
  await page.waitForTimeout(600)
  await page.reload()
  await expect(page.locator('.hl-term')).toHaveCount(1)
  expect(await highlightedOrdinals(page, '->')).toEqual([2])

  // 以标点开头的片段同样精确命中，且不残留 **
  await selectInAnswer(page, '，然后')
  await page.getByTestId('marker-btn').click()
  await expect(page.locator('.hl-term', { hasText: '，然后' })).toHaveCount(1)
  await expect(answer).not.toContainText('**')

  // 删掉「，然后」不影响剩下的箭头
  await page.locator('.hl-term', { hasText: '，然后' }).click({ button: 'right' })
  await page.getByTestId('hl-remove').click()
  await expect(page.locator('.hl-term')).toHaveCount(1)
  expect(await highlightedOrdinals(page, '->')).toEqual([2])
})

test('划词：长选区与跨格式选区都能完整标记', { tag: ['@F-27'] }, async ({ page }) => {
  const long = '这是一段用于验证字数上限的说明文字，'.repeat(12)
  const state = {
    version: 1,
    outline: [{ id: 'a', name: '长选区', children: [], messages: [{ role: 'ai', text: `这是**重点内容**结尾。${long}完` }] }],
    openTabs: ['a'],
    panes: [{ id: 'pane-1', tabId: 'a' }],
    activePaneId: 'pane-1',
    splitRatio: 50,
    highlights: [],
  }
  await seed(page, { state })
  await page.goto('/')
  const answer = page.getByTestId('msg-ai').first()

  // 跨粗体边界：粗体里的「重点内容」+ 外部的「结尾」
  await selectAcross(page, '重点内容', '结尾')
  await page.getByTestId('marker-btn').click()
  await expect(answer.locator('.hl-term')).toHaveCount(2)
  await expect(answer.locator('.hl-term').first()).toHaveText('重点内容')
  await expect(answer.locator('.hl-term').last()).toHaveText('结尾')

  // 两段之间不能有缝隙：无横向内边距，且首段右边界正好贴住次段左边界
  const boxes = await answer.locator('.hl-term').evaluateAll(els => els.map(e => {
    const r = e.getBoundingClientRect()
    return { left: r.left, right: r.right, padLeft: getComputedStyle(e).paddingLeft }
  }))
  expect(boxes[0].padLeft).toBe('0px')
  expect(boxes[0].right).toBeCloseTo(boxes[1].left, 0)

  // 点击其中一段，菜单对应整段选区，删除会整组移除
  await answer.locator('.hl-term').first().click({ button: 'right' })
  await expect(page.getByTestId('hl-menu')).toContainText('重点内容结尾')
  await page.getByTestId('hl-remove').click()
  await expect(answer.locator('.hl-term')).toHaveCount(0)

  // 长选区（240 字）不受字数限制
  await selectInAnswer(page, long.slice(0, 240))
  await page.getByTestId('marker-btn').click()
  await expect(answer.locator('.hl-term')).toHaveCount(1)
  await expect(answer.locator('.hl-term')).toHaveText(long.slice(0, 240))
})

test('划词：四种颜色可选，可换色且刷新后保持', { tag: ['@F-38'] }, async ({ page }) => {
  const state = {
    version: 1,
    outline: [{ id: 'a', name: '颜色', children: [], messages: [{ role: 'ai', text: '甲乙丙丁戊己' }] }],
    openTabs: ['a'],
    panes: [{ id: 'pane-1', tabId: 'a' }],
    activePaneId: 'pane-1',
    splitRatio: 50,
    highlights: [],
  }
  await seed(page, { state })
  await page.goto('/')
  const answer = page.getByTestId('msg-ai').first()

  await selectInAnswer(page, '甲')
  await expect(page.getByTestId('marker-bar')).toBeVisible()
  await expect(page.getByTestId('marker-bar')).not.toContainText('🏷️')
  await expect(page.getByTestId('marker-copy')).toBeVisible()
  for (const id of ['marker-btn', 'marker-blue', 'marker-pink', 'marker-green']) {
    await expect(page.getByTestId(id)).toBeVisible()
  }
  await page.getByTestId('marker-btn').click()
  await selectInAnswer(page, '丁')
  await page.getByTestId('marker-blue').click()

  await expect(answer.locator('.hl-term[data-color="yellow"]')).toHaveCount(1)
  await expect(answer.locator('.hl-term[data-color="blue"]')).toHaveCount(1)

  // 点已有高亮换色，不影响另一处
  await answer.locator('.hl-term[data-color="yellow"]').click({ button: 'right' })
  await page.getByTestId('hl-color-green').click()
  await expect(answer.locator('.hl-term[data-color="yellow"]')).toHaveCount(0)
  await expect(answer.locator('.hl-term[data-color="green"]')).toHaveCount(1)
  await expect(answer.locator('.hl-term[data-color="blue"]')).toHaveCount(1)

  await page.waitForTimeout(600)
  await page.reload()
  await expect(answer.locator('.hl-term[data-color="green"]')).toHaveCount(1)
  await expect(answer.locator('.hl-term[data-color="blue"]')).toHaveCount(1)
})

test('划词：同一个词重复标记只保留一次', { tag: ['@F-28'] }, async ({ page }) => {
  await seed(page)
  await page.goto('/')
  await openDefaultTabs(page)

  await selectInAnswer(page, 'Markdown')
  await page.getByTestId('marker-btn').click()
  await expect(page.locator('.hl-term')).toHaveCount(1)

  await selectInAnswer(page, 'Markdown')
  await page.getByTestId('marker-btn').click()
  await page.waitForTimeout(600)

  await expect(page.locator('.hl-term')).toHaveCount(1)
  const saved = await page.evaluate(k => JSON.parse(localStorage.getItem(k)).highlights, STORAGE_KEY)
  expect(saved).toHaveLength(1)
})

// ---------------------------------------------------------------- 知识图谱

test('知识图谱：按学科层级排成框架图', { tag: ['@F-29'] }, async ({ page }) => {
  // 图谱只认大纲里的名词，所以先让这几个概念真的出现在大纲里
  await seed(page, {
    state: graphState([
      {
        id: '1', name: '机器学习', messages: [], children: [
          {
            id: '2', name: '监督学习', messages: [], children: [
              { id: '3', name: '贝叶斯优化', messages: [], children: [] },
              { id: '4', name: '高斯过程', messages: [], children: [] },
              { id: '5', name: '采集函数', messages: [], children: [] },
            ],
          },
        ],
      },
    ]),
  })

  const payload = {
    root: {
      label: '机器学习',
      note: '让模型从数据中学习规律。',
      children: [
        {
          label: '监督学习',
          note: '用带标签的数据训练模型。',
          children: [
            { label: '贝叶斯优化', note: '在不确定目标函数上做全局优化的方法。' },
            { label: '高斯过程', note: '用先验分布给目标函数建模。' },
            { label: '采集函数', note: '决定下一个采样点选哪里。' },
          ],
        },
      ],
    },
  }
  await mockChat(page, [JSON.stringify(payload)])
  await page.goto('/')

  await page.getByTestId('generate-graph').click()

  // 真正的层级图：节点按 depth 对齐，父子之间才连线，而不是一堆自由连边
  const canvas = page.getByTestId('graph-canvas')
  await expect(canvas).toBeVisible()
  await expect(page.getByTestId('graph-node')).toHaveCount(5)
  await expect(page.getByTestId('graph-edge')).toHaveCount(4)
  await expect(page.getByTestId('graph-modal')).toContainText('5 个节点 · 3 层')

  await expect(page.locator('[data-testid="graph-node"][data-depth="0"]')).toHaveCount(1)
  await expect(page.locator('[data-testid="graph-node"][data-depth="1"]')).toHaveCount(1)
  await expect(page.locator('[data-testid="graph-node"][data-depth="2"]')).toHaveCount(3)
  // 根没有父节点，其余每个节点都挂在一个父节点下
  await expect(page.locator('[data-testid="graph-node"][data-depth="0"][data-parent=""]')).toHaveCount(1)
  await expect(page.locator('[data-testid="graph-node"][data-parent=""]')).toHaveCount(1)

  // 点节点看解释
  await page.locator('[data-testid="graph-node"][data-label="高斯过程"] rect').click()
  await expect(page.getByTestId('graph-detail')).toContainText('高斯过程')
  await expect(page.getByTestId('graph-detail')).toContainText('先验分布')
  await expect(page.getByTestId('graph-detail')).toContainText('第 3 层')

  // 重新生成不应丢节点
  await page.getByTestId('graph-relayout').click()
  await expect(page.getByTestId('graph-node')).toHaveCount(5)
})

test('知识图谱：模型返回自由连边时也能补成单根树', { tag: ['@F-29'] }, async ({ page }) => {
  await seed(page)

  // 兼容旧格式：只有 nodes + edges，没有 children/parent
  const payload = {
    nodes: [
      { id: 'n1', label: '贝叶斯优化', note: '全局优化方法。' },
      { id: 'n2', label: '高斯过程', note: '目标函数的先验。' },
      { id: 'n3', label: '采集函数', note: '决定采样位置。' },
    ],
    edges: [
      { source: 'n1', target: 'n2' },
      { source: 'n1', target: 'n3' },
    ],
  }
  await mockChat(page, [JSON.stringify(payload)])
  await page.goto('/')

  await page.getByTestId('generate-graph').click()

  await expect(page.getByTestId('graph-canvas')).toBeVisible()
  await expect(page.getByTestId('graph-node')).toHaveCount(3)
  await expect(page.getByTestId('graph-edge')).toHaveCount(2)
  const root = page.locator('[data-testid="graph-node"][data-depth="0"]')
  await expect(root).toHaveCount(1)
  await expect(root).toContainText('贝叶斯优化')
})

test('知识图谱：无意义的占位节点飘在框架外', { tag: ['@F-29'] }, async ({ page }) => {
  await seed(page, {
    state: graphState([
      {
        id: '1', name: '机器学习', messages: [], children: [
          {
            id: '2', name: '监督学习', messages: [], children: [
              { id: '3', name: '线性回归', messages: [], children: [] },
              { id: '4', name: '聚类', messages: [], children: [] },
            ],
          },
        ],
      },
    ]),
  })

  // 模型想不出内容时会吐「新分支」「未分类」，不该把它们当成层级节点
  const payload = {
    root: {
      label: '机器学习',
      note: '让模型从数据中学习规律。',
      children: [
        {
          label: '监督学习',
          note: '用带标签的数据训练模型。',
          children: [
            { label: '新分支', note: '' },
            { label: '线性回归', note: '用一条直线拟合数据。' },
          ],
        },
        { label: '未分类', note: '', children: [{ label: '聚类', note: '按相似度把样本分组。' }] },
      ],
    },
  }
  await mockChat(page, [JSON.stringify(payload)])
  await page.goto('/')

  await page.getByTestId('generate-graph').click()

  // 占位词不进层级，主树只剩真实概念
  await expect(page.getByTestId('graph-node')).toHaveCount(4)
  await expect(page.locator('[data-testid="graph-node"][data-label="新分支"]')).toHaveCount(0)
  await expect(page.locator('[data-testid="graph-node"][data-label="未分类"]')).toHaveCount(0)
  // 「未分类」下面挂着真概念，就把真概念提升到上一层
  await expect(page.locator('[data-testid="graph-node"][data-label="聚类"]')).toHaveAttribute('data-depth', '1')

  // 空占位节点留在漂浮区：不连边，点开显示「未归类」
  const floater = page.getByTestId('graph-floater')
  await expect(floater).toHaveCount(1)
  await expect(floater).toContainText('新分支')
  await floater.click()
  await expect(page.getByTestId('graph-detail')).toContainText('未归类')

  await expect(page.getByTestId('graph-modal')).toContainText('4 个节点 · 3 层')
  await expect(page.getByTestId('graph-modal')).toContainText('1 个未归类')
})

test('知识图谱：不展示大纲里没有的名词', { tag: ['@F-29'] }, async ({ page }) => {
  // 默认大纲：贝叶斯优化 / 高斯过程 / 代理函数 / 采集函数 / 神经网络基础
  await seed(page)

  // 模型自作主张补了「机器学习 → 神经网络 → 反向传播」这串大纲里没有的上位概念
  const payload = {
    root: {
      label: '机器学习',
      note: '模型补的上位概念。',
      children: [
        { label: '贝叶斯优化', note: '大纲里的名词。' },
        {
          label: '神经网络',
          note: '模型补的上位概念。',
          children: [
            {
              label: '反向传播',
              note: '模型补的上位概念。',
              children: [{ label: '高斯过程', note: '大纲里的名词。' }],
            },
          ],
        },
      ],
    },
  }
  await mockChat(page, [JSON.stringify(payload)])
  await page.goto('/')

  await page.getByTestId('generate-graph').click()

  // 编出来的名次一个都不画，哪怕它有真实的子节点
  for (const name of ['机器学习', '神经网络', '反向传播']) {
    await expect(page.locator(`[data-testid="graph-node"][data-label="${name}"]`)).toHaveCount(0)
  }
  await expect(page.getByTestId('graph-modal')).not.toContainText('机器学习')
  await expect(page.getByTestId('graph-modal')).not.toContainText('神经网络')

  // 大纲里的名词保留：父链被删掉后自己上提成顶层
  await expect(page.locator('[data-testid="graph-node"][data-label="贝叶斯优化"]')).toHaveCount(1)
  await expect(page.locator('[data-testid="graph-node"][data-label="高斯过程"]')).toHaveCount(1)

  // 两个顶层由一个程序生成的结构标题收拢，它不是模型编的名词
  await expect(page.getByTestId('graph-node')).toHaveCount(3)
  await expect(page.getByTestId('graph-edge')).toHaveCount(2)
  await expect(page.locator('[data-testid="graph-node"][data-depth="0"]')).toHaveCount(1)
  await expect(page.locator('[data-testid="graph-node"][data-depth="0"]')).toContainText('知识框架')
})

test('知识图谱：模型只改写括号注释时仍认得出大纲名词', { tag: ['@F-29'] }, async ({ page }) => {
  await seed(page, {
    state: graphState([
      { id: '1', name: '贝叶斯优化', messages: [], children: [
        { id: '2', name: '高斯过程（GP）', messages: [], children: [] },
        { id: '3', name: '采集函数', messages: [], children: [] },
      ] },
    ]),
  })

  const payload = {
    root: {
      label: '贝叶斯优化',
      note: '大纲里的名词。',
      children: [
        { label: '高斯过程', note: '去掉了括号注释。' },
        { label: '采集函数', note: '原样返回。' },
      ],
    },
  }
  await mockChat(page, [JSON.stringify(payload)])
  await page.goto('/')

  await page.getByTestId('generate-graph').click()

  // 图上显示大纲里的原始写法，而不是模型改写后的
  await expect(page.locator('[data-testid="graph-node"][data-label="高斯过程（GP）"]')).toHaveCount(1)
  await expect(page.locator('[data-testid="graph-node"][data-label="高斯过程"]')).toHaveCount(0)
  await expect(page.getByTestId('graph-node')).toHaveCount(3)
})

test('知识图谱：代理模型与副本序号自动合并成一个节点', { tag: ['@F-29'] }, async ({ page }) => {
  const requests = []
  await seed(page, {
    state: graphState([
      { id: '1', name: '贝叶斯优化是什么？', messages: [], children: [
        { id: '2', name: '代理模型', messages: [], children: [] },
        { id: '3', name: '代理模型（1）', messages: [], children: [] },
        { id: '4', name: '采集函数', messages: [], children: [] },
      ] },
    ]),
  })
  await page.route('**/api/chat', async route => {
    let body
    try { body = route.request().postDataJSON() } catch {}
    if (body) requests.push(body)
    const payload = {
      root: {
        label: '贝叶斯优化是什么？', note: '在不确定目标上做全局优化。', children: [
          { label: '代理模型', note: '对目标函数建模。', children: [
            { label: '代理模型（1）', note: '同一概念的副本。' },
          ] },
          { label: '采集函数', note: '决定下一个采样点。' },
        ],
      },
      relations: [
        { from: '代理模型', to: '代理模型（1）', type: '相关', note: '重复概念，应随合并消失。' },
        { from: '代理模型（1）', to: '采集函数', type: '前置', note: '合并后改指代理模型。' },
      ],
    }
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(payload) } }] })}\n\ndata: [DONE]\n\n`,
    })
  })
  await page.goto('/')

  await page.getByTestId('generate-graph').click()

  // 发给模型的词表已经去掉副本序号
  const sent = requests[0].messages.at(-1).content
  expect(sent).toContain('代理模型')
  expect(sent).not.toContain('代理模型（1）')

  // 图上只剩一个「代理模型」，副本节点与它自己的关系消失
  await expect(page.locator('[data-testid="graph-node"][data-label="代理模型"]')).toHaveCount(1)
  await expect(page.locator('[data-testid="graph-node"][data-label="代理模型（1）"]')).toHaveCount(0)
  await expect(page.getByTestId('graph-node')).toHaveCount(3)
  await expect(page.getByTestId('graph-relation')).toHaveCount(1)
  await expect(page.locator('[data-testid="graph-relation"][data-type="前置"]')).toHaveCount(1)
})

test('知识图谱：模型返回非结构化内容时降级为文本', { tag: ['@F-29'] }, async ({ page }) => {
  await seed(page)
  await mockChat(page, ['## 主题\n\n- **高斯过程** 属于贝叶斯优化。'])
  await page.goto('/')

  await page.getByTestId('generate-graph').click()

  await expect(page.getByTestId('graph-fallback')).toContainText('降级为文本')
  await expect(page.getByTestId('graph-canvas')).toHaveCount(0)
  await expect(page.getByTestId('graph-modal')).toContainText('高斯过程')
})

// ---------------------------------------------------------------- 高亮词操作菜单

test('高亮词：右键可换色、复制、加入大纲或删除标记', { tag: ['@F-30'] }, async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await seed(page)
  await page.goto('/')
  await openDefaultTabs(page)

  await selectInAnswer(page, 'Markdown')
  await page.getByTestId('marker-btn').click()
  const term = page.locator('.hl-term', { hasText: 'Markdown' })
  await expect(term).toHaveCount(1)

  // 右键高亮词 → 出现颜色与三个操作
  await term.click({ button: 'right' })
  await expect(page.getByTestId('hl-menu')).toBeVisible()
  await expect(page.getByTestId('hl-copy')).toContainText('复制')
  await expect(page.getByTestId('hl-add')).toContainText('加入大纲')
  await expect(page.getByTestId('hl-remove')).toContainText('删除标记')

  // 复制：原文进剪贴板，菜单收起，高亮保留
  await page.getByTestId('hl-copy').click()
  await expect(page.getByTestId('hl-menu')).toBeHidden()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Markdown')
  await expect(term).toHaveCount(1)

  // 点空白处关闭
  await term.click({ button: 'right' })
  await page.mouse.click(640, 520)
  await expect(page.getByTestId('hl-menu')).toBeHidden()

  // 加入大纲：生成对应子节点
  await term.click({ button: 'right' })
  await page.getByTestId('hl-add').click()
  await expect(node(page, 'Markdown')).toHaveCount(1)

  // 删除标记：高亮消失，但大纲节点保留
  await page.locator('.hl-term', { hasText: 'Markdown' }).click({ button: 'right' })
  await page.getByTestId('hl-remove').click()
  await expect(page.locator('.hl-term')).toHaveCount(0)
  await expect(node(page, 'Markdown')).toHaveCount(1)

  await page.waitForTimeout(600)
  const saved = await page.evaluate(k => JSON.parse(localStorage.getItem(k)).highlights, STORAGE_KEY)
  expect(saved).toHaveLength(0)
})

// ---------------------------------------------------------------- 新建空白分支

test('大纲：右键可新建空白子节点并直接命名', { tag: ['@F-31'] }, async ({ page }) => {
  await seed(page)
  await page.goto('/')

  await node(page, '代理函数').click({ button: 'right' })
  // 右键菜单只用纯文字，不带 emoji
  await expect(page.getByTestId('menu-rename')).toHaveText('重命名')
  await expect(page.getByTestId('menu-new-branch')).toHaveText('新建空白分支')
  await expect(page.getByTestId('menu-delete')).toHaveText('删除')

  await page.getByTestId('menu-new-branch').click()

  // 新建后立即进入重命名，输入的默认名是「新分支」
  const input = page.locator('[data-testid="outline-node"] input')
  await expect(input).toBeVisible()
  await expect(input).toHaveValue('新分支')
  await input.fill('采集策略')
  await input.press('Enter')

  await expect(node(page, '采集策略')).toHaveCount(1)
  await expect.poll(async () =>
    page.getByTestId('outline-node').evaluateAll(els => els.map(e => e.getAttribute('data-node-name')))
  ).toEqual(['贝叶斯优化', '高斯过程', '代理函数', '采集策略', '采集函数', '神经网络基础'])

  // 同时打开该分支的标签，是一个空对话
  await expect(page.locator('[data-testid="tab"][data-tab-name="采集策略"]')).toHaveCount(1)
  await expect(page.getByTestId('messages')).toContainText('还没有对话')
})

// ---------------------------------------------------------------- 大纲层级收起

test('大纲：有子节点的层级可收起展开，状态随存档保留', { tag: ['@F-32'] }, async ({ page }) => {
  await seed(page)
  await page.goto('/')
  await openDefaultTabs(page)
  await expect(node(page, '高斯过程')).toHaveCount(1)

  const toggle = node(page, '贝叶斯优化').locator('[data-testid="node-toggle"]')
  await expect(toggle).toHaveCount(1)

  // 收起：子节点隐藏，父节点仍在，且不会误切标签
  await toggle.click()
  await expect(node(page, '高斯过程')).toHaveCount(0)
  await expect(node(page, '代理函数')).toHaveCount(0)
  await expect(node(page, '贝叶斯优化')).toHaveCount(1)
  await expect(page.getByTestId('tab')).toHaveCount(2)

  // 展开：子节点回来
  await toggle.click()
  await expect(node(page, '高斯过程')).toHaveCount(1)

  // 叶子节点没有折叠箭头
  await expect(node(page, '高斯过程').locator('[data-testid="node-toggle"]')).toHaveCount(0)

  // 收起状态写入存档，刷新后保持
  await toggle.click()
  await page.waitForTimeout(700)
  await page.reload()
  await expect(node(page, '高斯过程')).toHaveCount(0)

  // 在被收起的父节点下新建分支时，自动展开以便看到新节点
  await node(page, '贝叶斯优化').click({ button: 'right' })
  await page.getByTestId('menu-new-branch').click()
  await expect(node(page, '新分支')).toHaveCount(1)
})

// ---------------------------------------------------------------- 搜索

test('搜索：可查节点名称与聊天记录并定位', { tag: ['@F-33'] }, async ({ page }) => {
  await seed(page)
  await page.goto('/')
  await openDefaultTabs(page)
  const input = page.getByTestId('search-input')

  // 节点名称命中：回车打开第一条，并清空搜索
  await input.fill('采集函数')
  await expect(page.getByTestId('search-result')).toHaveCount(1)
  await expect(page.getByTestId('search-result').first()).toHaveAttribute('data-result-type', 'node')
  await input.press('Enter')
  await expect(page.getByTestId('tab')).toHaveCount(3)
  await expect(page.getByTestId('pane-title')).toContainText('采集函数')
  await expect(input).toHaveValue('')

  // 聊天记录命中：显示层级路径与片段，点击后描边该条消息
  await input.fill('生活中的例子')
  const msgHit = page.locator('[data-testid="search-result"][data-result-type="message"]').first()
  await expect(msgHit).toContainText('贝叶斯优化')
  await expect(msgHit).toContainText('高斯过程')
  await expect(msgHit.locator('mark')).toContainText('生活中的例子')
  await msgHit.click()
  await expect(page.locator('[data-msg-id][data-focus="true"]')).toHaveCount(1)
  await expect(input).toHaveValue('')

  // 无匹配 → 空态；Esc 清空
  await input.fill('不存在的词')
  await expect(page.getByTestId('search-empty')).toBeVisible()
  await expect(page.getByTestId('search-result')).toHaveCount(0)
  await input.press('Escape')
  await expect(input).toHaveValue('')

  // 快捷键聚焦
  await page.locator('body').click({ position: { x: 700, y: 400 } })
  await page.keyboard.press('Control+k')
  await expect(input).toBeFocused()
})

// ---------------------------------------------------------------- 搜索分层与分页

test('搜索：结果多时占满侧栏并分页加载', { tag: ['@F-34'] }, async ({ page }) => {
  const messages = Array.from({ length: 45 }, (_, i) => ({
    role: i % 2 ? 'ai' : 'user',
    text: `第 ${i + 1} 条 密集采样 记录，用来验证分页。`,
  }))
  await seed(page, { state: {
    version: 1,
    outline: [
      { id: '1', name: '大节点', children: [], messages: [] },
      { id: '2', name: '高斯过程', children: [], messages },
    ],
    openTabs: ['1'], panes: [{ id: 'p1', tabId: '1' }], activePaneId: 'p1', splitRatio: 0.5,
    highlights: [], outlineWidth: 280, outlineCollapsed: false, collapsedIds: [],
  }})
  await page.goto('/')
  await expect(node(page, '大节点')).toHaveCount(1)

  await page.getByTestId('search-input').fill('密集采样')
  await expect(page.getByTestId('search-panel')).toBeVisible()
  // 结果装不下时，面板占满侧栏，把提纲压到 0（而不是把它挤出滚动区）
  const box = await page.getByTestId('search-panel').boundingBox()
  expect(box.height).toBeGreaterThan(300)
  const outlineBox = await page.getByTestId('outline-scroll').boundingBox()
  expect(outlineBox.height).toBeLessThan(5)
  await expect(page.getByTestId('search-progress')).toHaveAttribute('data-scrollable', 'true')

  await expect(page.getByTestId('search-count')).toContainText('45')
  await expect(page.getByTestId('search-result')).toHaveCount(20)
  await expect(page.getByTestId('search-progress')).toBeVisible()

  await page.getByTestId('search-more').click()
  await expect(page.getByTestId('search-result')).toHaveCount(40)
  await page.getByTestId('search-more').click()
  await expect(page.getByTestId('search-result')).toHaveCount(45)
  await expect(page.getByTestId('search-more')).toHaveCount(0)

  await page.getByTestId('search-back').click()
  await expect(node(page, '大节点')).toHaveCount(1)
  await expect(page.getByTestId('search-input')).toHaveValue('')
})

test('搜索：面板高度随结果自适应，点击搜索外区域退出', { tag: ['@F-35'] }, async ({ page }) => {
  const messages = Array.from({ length: 45 }, (_, i) => ({
    role: i % 2 ? 'ai' : 'user',
    text: `第 ${i + 1} 条 密集采样 记录，用来验证自适应高度。`,
  }))
  await seed(page, { state: {
    version: 1,
    outline: [
      { id: '1', name: '大节点', children: [], messages: [] },
      { id: '2', name: '高斯过程', children: [], messages },
    ],
    openTabs: ['1'], panes: [{ id: 'p1', tabId: '1' }], activePaneId: 'p1', splitRatio: 0.5,
    highlights: [], outlineWidth: 280, outlineCollapsed: false, collapsedIds: [],
  }})
  await page.goto('/')

  // 1 条命中：面板只占内容高度，下方提纲照常显示
  await page.getByTestId('search-input').fill('第 1 条')
  await expect(page.getByTestId('search-result')).toHaveCount(1)
  const small = await page.getByTestId('search-panel').boundingBox()
  expect(small.height).toBeLessThan(200)
  const outlineBelow = await page.getByTestId('outline-scroll').boundingBox()
  expect(outlineBelow.height).toBeGreaterThan(100)

  // 点输入框本身不算“外部”，搜索保持
  await page.getByTestId('search-input').click()
  await expect(page.getByTestId('search-panel')).toBeVisible()

  // 点聊天区：退出搜索，回到大纲
  await page.locator('[data-testid="messages"]').click({ position: { x: 60, y: 80 } })
  await expect(page.getByTestId('search-panel')).toHaveCount(0)
  await expect(page.getByTestId('search-input')).toHaveValue('')
  await expect(page.getByTestId('outline-scroll')).toBeVisible()

  // 多条命中：面板撑到侧栏上限，进度条出现
  await page.getByTestId('search-input').fill('密集采样')
  await expect(page.getByTestId('search-result')).toHaveCount(20)
  const tall = await page.getByTestId('search-panel').boundingBox()
  expect(tall.height).toBeGreaterThan(small.height + 100)
  await expect(page.getByTestId('search-progress')).toBeVisible()
})

// ---------------------------------------------------------------- 服务商配置

test('模型：可切换服务商预设或自定义兼容接口', { tag: ['@F-36'] }, async ({ page }) => {
  // 不带 Key：首屏自动弹设置窗
  await seed(page, { apiKey: null })
  const requests = await mockChat(page)
  await page.goto('/')

  // 默认 DeepSeek
  await expect(page.getByTestId('provider-select')).toHaveValue('deepseek')
  await expect(page.getByTestId('model-input')).toHaveValue('deepseek-chat')

  // 选预设自动回填地址与模型
  await page.getByTestId('provider-select').selectOption('moonshot')
  await expect(page.getByTestId('base-url-input')).toHaveValue('https://api.moonshot.cn/v1')
  await expect(page.getByTestId('model-input')).toHaveValue('moonshot-v1-8k')
  await page.getByTestId('key-input').fill('sk-moon')
  await page.getByTestId('save-key').click()
  await expect(page.getByTestId('settings-modal')).toBeHidden()
  await node(page, '高斯过程').click()

  // 配置写入本地，并随请求发到后端
  const savedCfg = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), 'nonlinear_llm_config_v1')
  expect(savedCfg).toMatchObject({ provider: 'moonshot', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' })
  await page.getByTestId('chat-input').fill('你好')
  await page.getByTestId('send').click()
  await expect(page.getByTestId('msg-ai').last()).toContainText('测试回答')
  expect(requests.at(-1)).toMatchObject({ baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' })

  // 自定义：缺地址时拒绝保存
  await page.getByRole('button', { name: /API 已配置/ }).click()
  await page.getByTestId('provider-select').selectOption('custom')
  await page.getByTestId('base-url-input').fill('')
  await page.getByTestId('save-key').click()
  await expect(page.getByTestId('config-error')).toContainText('接口地址')
  await expect(page.getByTestId('settings-modal')).toBeVisible()

  // 填合法地址后保存，刷新仍保留
  await page.getByTestId('base-url-input').fill('http://127.0.0.1:11434/v1')
  await page.getByTestId('model-input').fill('qwen2.5')
  await page.getByTestId('save-key').click()
  await expect(page.getByTestId('settings-modal')).toBeHidden()
  await page.reload()
  await page.getByRole('button', { name: /API 已配置/ }).click()
  await expect(page.getByTestId('provider-select')).toHaveValue('custom')
  await expect(page.getByTestId('base-url-input')).toHaveValue('http://127.0.0.1:11434/v1')
  await expect(page.getByTestId('model-input')).toHaveValue('qwen2.5')

  // 本地 Ollama：允许空 Key，仍可直接对话
  await page.getByTestId('provider-select').selectOption('ollama')
  await expect(page.getByTestId('base-url-input')).toHaveValue('http://localhost:11434/v1')
  await page.getByTestId('key-input').fill('')
  await page.getByTestId('save-key').click()
  await expect(page.getByTestId('settings-modal')).toBeHidden()
  await expect(page.getByRole('button', { name: /API 已配置/ })).toBeVisible()
})

test('模型：非法接口地址被后端拒绝，不会发起转发', { tag: ['@F-36'] }, async ({ request }) => {
  const res = await request.post('/api/chat', {
    data: { apiKey: 'sk-x', messages: [{ role: 'user', content: 'hi' }], baseUrl: 'ftp://example.com/v1', model: 'm' },
  })
  expect(res.status()).toBe(400)
  expect((await res.json()).error).toContain('http')

  // 本地地址允许不带 Key：通过校验，只在上游连不上时返回 502
  const local = await request.post('/api/chat', {
    data: { apiKey: '', messages: [{ role: 'user', content: 'hi' }], baseUrl: 'http://127.0.0.1:1/v1', model: 'm' },
  })
  expect(local.status()).toBe(502)
})

test('导出：把知识图谱下载成 SVG 框架图', { tag: ['@F-42'] }, async ({ page }) => {
  await seed(page, {
    state: {
      version: 1,
      outline: [
        {
          id: 'r1',
          name: '机器学习',
          children: [
            {
              id: 'c1',
              name: '监督学习',
              children: [
                { id: 'c2', name: '贝叶斯优化', children: [] },
                { id: 'c3', name: 'A & B', children: [] },
              ],
            },
          ],
        },
      ],
      openTabs: ['r1'],
      panes: [{ id: 'pane-1', tabId: 'r1' }],
      activePaneId: 'pane-1',
      welcome: false,
    },
  })

  const payload = {
    root: {
      label: '机器学习',
      note: '让模型从数据中学习规律。',
      children: [
        {
          label: '监督学习',
          note: '用带标签的数据训练模型。',
          children: [
            { label: '贝叶斯优化', note: '全局优化方法。' },
            { label: 'A & B', note: '特殊字符要转义。' },
            { label: '新分支', note: '' },
          ],
        },
      ],
    },
  }
  await mockChat(page, [JSON.stringify(payload)])
  await page.goto('/')

  // 导出口只在图谱弹窗里，大纲侧栏不再有入口
  await expect(page.getByTestId('export-svg')).toHaveCount(0)

  await page.getByTestId('generate-graph').click()
  await expect(page.getByTestId('graph-export')).toBeVisible()

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('graph-export').click(),
  ])

  expect(download.suggestedFilename()).toMatch(/机器学习 知识图谱 \d{4}-\d{2}-\d{2}\.svg$/)
  const svg = fs.readFileSync(await download.path(), 'utf8')

  // 是矢量图，且层级节点都在里面
  expect(svg.startsWith('<svg')).toBe(true)
  expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"')
  expect(svg).toContain('机器学习')
  expect(svg).toContain('监督学习')
  expect(svg).toContain('贝叶斯优化')

  // 结构：4 个节点、3 层、父子连线 3 条
  expect(svg.match(/class="node"/g)).toHaveLength(4)
  expect(svg.match(/data-depth="0"/g)).toHaveLength(1)
  expect(svg.match(/data-depth="1"/g)).toHaveLength(1)
  expect(svg.match(/data-depth="2"/g)).toHaveLength(2)
  expect(svg.match(/<path /g)).toHaveLength(3)

  // 占位节点不进层级，但要在导出图里以漂浮标签保留
  expect(svg.match(/data-float="true"/g)).toHaveLength(1)
  expect(svg).toContain('新分支')

  // 特殊字符要转义，否则 SVG 直接解析失败
  expect(svg).toContain('A &amp; B')
  expect(svg).not.toContain('A & B')
})

test('知识图谱：跨分支关系画成虚线并在详情里列出', { tag: ['@F-44'] }, async ({ page }) => {
  // 默认大纲：贝叶斯优化 / 高斯过程 / 代理函数 / 采集函数 / 神经网络基础
  await seed(page)

  const payload = {
    root: {
      label: '贝叶斯优化',
      note: '全局优化方法。',
      children: [
        { label: '高斯过程', note: '代理模型。' },
        { label: '代理函数', note: '近似目标函数。' },
        { label: '采集函数', note: '决定下一个采样点。' },
      ],
    },
    relations: [
      { from: '高斯过程', to: '采集函数', type: '相关', note: '共同决定采样策略。' },
      { from: '代理函数', to: '采集函数', type: '前置', note: '先有代理函数才能算采集值。' },
      { from: '贝叶斯优化', to: '机器学习', type: '应用', note: '大纲里没有，丢弃。' },
      { from: '高斯过程', to: '高斯过程', type: '相关', note: '自环丢弃。' },
      { from: '采集函数', to: '高斯过程', type: '对比', note: '反向重复，丢弃。' },
    ],
  }
  await mockChat(page, [JSON.stringify(payload)])
  await page.goto('/')

  await page.getByTestId('generate-graph').click()

  // 只有 2 条合法关系：大纲外、自环、反向重复都被丢掉
  await expect(page.getByTestId('graph-relation')).toHaveCount(2)
  await expect(page.locator('[data-testid="graph-relation"][data-type="前置"]')).toHaveCount(1)
  await expect(page.locator('[data-testid="graph-relation"][data-type="相关"]')).toHaveCount(1)

  // 关系线是虚线，和层级实线区分开
  const relationLines = page.getByTestId('graph-relation-line')
  await expect(relationLines).toHaveCount(2)
  await expect(relationLines.first()).toHaveAttribute('stroke-dasharray', '5 4')

  // 点「采集函数」：详情按方向列出两条关系
  await page.locator('[data-testid="graph-node"][data-label="采集函数"]').click()
  await expect(page.getByTestId('graph-relation-item')).toHaveCount(2)
  await expect(page.getByTestId('graph-detail')).toContainText('前置')
  await expect(page.getByTestId('graph-detail')).toContainText('代理函数')
  await expect(page.getByTestId('graph-detail')).toContainText('相关')
  await expect(page.getByTestId('graph-detail')).toContainText('高斯过程')

  // 导出的 SVG 同样带虚线和类型标签
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('graph-export').click(),
  ])
  const svg = fs.readFileSync(await download.path(), 'utf8')
  expect(svg.match(/class="relation"/g)).toHaveLength(2)
  expect(svg).toContain('stroke-dasharray="5 4"')
  expect(svg).toContain('前置')
})

test('知识图谱：拖动节点后连线跟着走，刷新后位置还在', { tag: ['@F-45'] }, async ({ page }) => {
  await seed(page)

  const payload = {
    root: {
      label: '贝叶斯优化',
      note: '全局优化方法。',
      children: [
        { label: '高斯过程', note: '代理模型。' },
        { label: '代理函数', note: '近似目标函数。' },
        { label: '采集函数', note: '决定下一个采样点。' },
      ],
    },
  }
  await mockChat(page, [JSON.stringify(payload)])
  await page.goto('/')
  await page.getByTestId('generate-graph').click()

  const node = page.locator('[data-testid="graph-node"][data-label="高斯过程"]')
  await expect(node).toBeVisible()
  const edgePaths = () => page.locator('[data-testid="graph-edge"]').evaluateAll(els => els.map(el => el.getAttribute('d')).join('|'))
  const edgesBefore = await edgePaths()
  const before = await node.boundingBox()

  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await page.mouse.down()
  await page.mouse.move(before.x + before.width / 2 + 70, before.y + before.height / 2 + 45, { steps: 10 })
  await page.mouse.up()

  // 节点真的挪了，指向它的父子连线也跟着重画
  await expect.poll(async () => Math.round((await node.boundingBox()).y - before.y)).toBeGreaterThan(20)
  expect(await edgePaths()).not.toBe(edgesBefore)

  // 拖完松手不能被当成一次点击
  await expect(page.getByTestId('graph-detail')).toHaveCount(0)
  // 紧接着的正常点击仍然有效，不会因为刚拖过就被吞掉
  await node.click()
  await expect(page.getByTestId('graph-detail')).toContainText('高斯过程')
  await node.click()

  const moved = await node.boundingBox()
  const movedCanvas = await page.getByTestId('graph-canvas').boundingBox()
  // 等防抖把存档写进 localStorage
  await page.waitForTimeout(500)
  await page.reload()
  await page.getByTestId('generate-graph').click()

  // 复用上次的图会多一条提示条，比较节点相对画布的位置而不是绝对屏幕坐标
  const restored = await page.locator('[data-testid="graph-node"][data-label="高斯过程"]').boundingBox()
  const restoredCanvas = await page.getByTestId('graph-canvas').boundingBox()
  expect(Math.abs((restored.y - restoredCanvas.y) - (moved.y - movedCanvas.y))).toBeLessThanOrEqual(2)
  expect(Math.abs((restored.x - restoredCanvas.x) - (moved.x - movedCanvas.x))).toBeLessThanOrEqual(2)
})

test('知识图谱：拖动虚线调整弯曲，刷新后仍保持', { tag: ['@F-46'] }, async ({ page }) => {
  await seed(page)

  const payload = {
    root: {
      label: '贝叶斯优化',
      note: '全局优化方法。',
      children: [
        { label: '高斯过程', note: '代理模型。' },
        { label: '代理函数', note: '近似目标函数。' },
        { label: '采集函数', note: '决定下一个采样点。' },
      ],
    },
    relations: [
      { from: '高斯过程', to: '采集函数', type: '相关', note: '共同决定采样策略。' },
      { from: '代理函数', to: '采集函数', type: '前置', note: '先有代理函数才能算采集值。' },
    ],
  }
  await mockChat(page, [JSON.stringify(payload)])
  await page.goto('/')
  await page.getByTestId('generate-graph').click()

  const relation = page.getByTestId('graph-relation').first()
  const line = relation.getByTestId('graph-relation-line')
  const before = await line.getAttribute('d')
  const startBefore = before.slice(0, before.indexOf('C'))

  // 从线中点的类型标签按住往下拖
  const label = await relation.locator('text').boundingBox()
  await page.mouse.move(label.x + label.width / 2, label.y + label.height / 2)
  await page.mouse.down()
  await page.mouse.move(label.x + label.width / 2 + 30, label.y + label.height / 2 + 60, { steps: 10 })
  await page.mouse.up()

  const after = await line.getAttribute('d')
  expect(after).not.toBe(before)
  // 只是把线拉弯，两端仍然连在原节点上
  expect(after.slice(0, after.indexOf('C'))).toBe(startBefore)

  // 等防抖写盘，刷新后形状一致
  await page.waitForTimeout(500)
  await page.reload()
  await page.getByTestId('generate-graph').click()
  await expect(page.getByTestId('graph-relation')).toHaveCount(2)
  expect(await page.getByTestId('graph-relation-line').first().getAttribute('d')).toBe(after)
})

test('知识图谱：图谱内容和拖动结果写进存档，刷新后可直接打开', { tag: ['@F-47'] }, async ({ page }) => {
  await seed(page)

  const payload = {
    root: {
      label: '贝叶斯优化',
      note: '全局优化方法。',
      children: [
        { label: '高斯过程', note: '代理模型。' },
        { label: '代理函数', note: '近似目标函数。' },
        { label: '采集函数', note: '决定下一个采样点。' },
        { label: '新分支', note: '占位词，应该飘在外面。' },
      ],
    },
    relations: [{ from: '高斯过程', to: '采集函数', type: '相关', note: '共同决定采样策略。' }],
  }
  await mockChat(page, [JSON.stringify(payload)])
  await page.goto('/')
  await page.getByTestId('generate-graph').click()
  await expect(page.getByTestId('graph-node')).toHaveCount(4)
  await page.getByTestId('graph-close').click()

  await page.waitForTimeout(500)
  await page.reload()

  // 刷新后不用再调模型，点一下就能看到上次的图
  await page.getByTestId('generate-graph').click()
  await expect(page.getByTestId('graph-node')).toHaveCount(4)
  await expect(page.getByTestId('graph-relation')).toHaveCount(1)
  await expect(page.getByTestId('graph-floater')).toHaveCount(1)
  await expect(page.getByTestId('graph-floater')).toHaveAttribute('data-label', '新分支')

  // 损坏的图谱字段不应该拖垮大纲
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('nonlinear-outline-v1'))
    raw.graph = { tree: '坏了', floaters: 3, relations: 'x' }
    localStorage.setItem('nonlinear-outline-v1', JSON.stringify(raw))
  })
  await page.reload()
  // 损坏的图谱按「没有图谱」处理：按钮回到生成态，大纲照常可用
  await expect(page.getByTestId('graph-hint')).toContainText('按这一枝生成')
  await expect(page.getByTestId('graph-node')).toHaveCount(0)
  await expect(page.locator('[data-testid="outline-node"]').first()).toBeVisible()
})

test('知识图谱：大纲没变化时沿用上次图谱，不再请求模型', { tag: ['@F-48'] }, async ({ page }) => {
  await seed(page)

  const payload = {
    root: {
      label: '贝叶斯优化',
      note: '全局优化方法。',
      children: [
        { label: '高斯过程', note: '代理模型。' },
        { label: '代理函数', note: '近似目标函数。' },
        { label: '采集函数', note: '决定下一个采样点。' },
      ],
    },
    relations: [{ from: '高斯过程', to: '采集函数', type: '相关', note: '共同决定采样策略。' }],
  }
  let calls = 0
  await page.route('**/api/chat', async route => {
    calls += 1
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(payload) } }] })}\n\ndata: [DONE]\n\n`,
    })
  })

  await page.goto('/')
  await page.getByTestId('generate-graph').click()
  await expect(page.getByTestId('graph-node')).toHaveCount(4)
  expect(calls).toBe(1)

  // 大纲没动：第二次点只是把上次的图打开，不再请求模型
  await page.getByTestId('graph-close').click()
  await page.getByTestId('generate-graph').click()
  await expect(page.getByTestId('graph-node')).toHaveCount(4)
  await expect(page.getByTestId('graph-notice')).toContainText('沿用上次')
  expect(calls).toBe(1)

  // 重新生成按钮仍然强制重跑
  await page.getByTestId('graph-relayout').click()
  await expect.poll(() => calls).toBe(2)
  await expect(page.getByTestId('graph-node')).toHaveCount(4)
  await expect(page.getByTestId('graph-notice')).toHaveCount(0)

  // 大纲里真的多了一个有名字的节点，才值得再花一次 token
  await page.waitForTimeout(500)
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('nonlinear-outline-v1'))
    raw.outline[0].children.push({ id: 'n9', name: '汤普森采样', children: [], messages: [] })
    localStorage.setItem('nonlinear-outline-v1', JSON.stringify(raw))
  })
  await page.reload()
  await page.getByTestId('generate-graph').click()
  await expect.poll(() => calls).toBe(3)
})

test('知识图谱：折叠节点后隐藏子树，刷新后保持', { tag: ['@F-49'] }, async ({ page }) => {
  await seed(page, {
    state: graphState([
      {
        id: 'r1',
        name: '贝叶斯优化',
        children: [
          {
            id: 'c1',
            name: '高斯过程',
            children: [
              { id: 'c11', name: '核函数', children: [] },
              { id: 'c12', name: '超参数优化', children: [] },
            ],
          },
          { id: 'c2', name: '代理函数', children: [] },
          { id: 'c3', name: '采集函数', children: [] },
        ],
      },
    ]),
  })

  const payload = {
    root: {
      label: '贝叶斯优化',
      note: '全局优化方法。',
      children: [
        {
          label: '高斯过程',
          note: '代理模型。',
          children: [
            { label: '核函数', note: '度量相似度。' },
            { label: '超参数优化', note: '调核函数参数。' },
          ],
        },
        { label: '代理函数', note: '近似目标函数。' },
        { label: '采集函数', note: '决定下一个采样点。' },
      ],
    },
    relations: [
      { from: '核函数', to: '采集函数', type: '相关', note: '都影响采样位置。' },
      { from: '代理函数', to: '采集函数', type: '前置', note: '先有代理函数才能算采集值。' },
    ],
  }
  await mockChat(page, [JSON.stringify(payload)])
  await page.goto('/')
  await page.getByTestId('generate-graph').click()

  // 根 + 高斯过程 + 核函数 + 超参数优化 + 代理函数 + 采集函数
  await expect(page.getByTestId('graph-node')).toHaveCount(6)
  await expect(page.getByTestId('graph-relation')).toHaveCount(2)
  await expect(page.getByTestId('graph-collapse')).toHaveCount(2)

  // 收起「高斯过程」：两个子节点和指向它们的关系线一起隐藏
  const collapse = page.locator('[data-testid="graph-collapse"][data-node="高斯过程"]')
  await collapse.click()
  await expect(page.getByTestId('graph-node')).toHaveCount(4)
  await expect(page.getByTestId('graph-relation')).toHaveCount(1)
  await expect(page.locator('[data-testid="graph-node"][data-label="核函数"]')).toHaveCount(0)
  await expect(collapse).toHaveAttribute('data-collapsed', 'true')
  await expect(collapse).toContainText('+2')

  // 再点展开，子树回来
  await collapse.click()
  await expect(page.getByTestId('graph-node')).toHaveCount(6)
  await expect(page.getByTestId('graph-relation')).toHaveCount(2)

  // 折叠后写进存档，刷新并打开上次的图，仍是收起状态
  await collapse.click()
  await expect(page.getByTestId('graph-node')).toHaveCount(4)
  await page.waitForTimeout(500)
  await page.reload()
  await page.getByTestId('generate-graph').click()
  await expect(page.getByTestId('graph-node')).toHaveCount(4)
  await expect(page.locator('[data-testid="graph-collapse"][data-node="高斯过程"]')).toHaveAttribute('data-collapsed', 'true')

  // 导出跟屏幕一致：隐藏的节点不出现在 SVG 里
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('graph-export').click(),
  ])
  const svg = fs.readFileSync(await download.path(), 'utf8')
  expect(svg).toContain('高斯过程')
  expect(svg).not.toContain('核函数')
  expect(svg).not.toContain('超参数优化')
  expect(svg.match(/class="node"/g)).toHaveLength(4)
})

test('快捷提问：点短语按钮自动带节点名发送', { tag: ['@F-50'] }, async ({ page }) => {
  await seed(page, {
    state: {
      version: 1,
      outline: [{ id: 'a', name: '贝叶斯优化', children: [], messages: [] }],
      openTabs: ['a'],
      panes: [{ id: 'pane-1', tabId: 'a' }],
      activePaneId: 'pane-1',
      splitRatio: 50,
    },
  })
  const requests = await mockChat(page)
  await page.goto('/')

  // 默认四条短语，顺序固定
  await expect(page.getByTestId('prompt-chip')).toHaveCount(4)
  await expect(page.getByTestId('prompt-chip').first()).toHaveText('是什么')

  // 栏首是附件按钮，栏尾紧跟最后一个短语的是编辑提示词库的 ＋
  const firstChip = await page.getByTestId('prompt-chip').first().boundingBox()
  const lastChip = await page.getByTestId('prompt-chip').last().boundingBox()
  const attachBox = await page.getByTestId('attach-button').boundingBox()
  const addBox = await page.getByTestId('prompt-manage').boundingBox()
  expect(attachBox.x + attachBox.width).toBeLessThan(firstChip.x)
  expect(addBox.x).toBeGreaterThan(lastChip.x + lastChip.width)
  expect(addBox.x - (lastChip.x + lastChip.width)).toBeLessThan(20)

  // 点一下直接发送，不用先在输入框打字
  await page.locator('[data-testid="prompt-chip"][data-prompt-title="是什么"]').click()
  await expect(page.getByTestId('msg-user')).toHaveText('贝叶斯优化是什么？')
  await expect.poll(() => requests.length).toBe(1)
  const sent = requests[0].messages
  expect(sent[sent.length - 1]).toEqual({ role: 'user', content: '贝叶斯优化是什么？' })
  await expect(page.getByTestId('chat-input')).toHaveValue('')
})

test('提示词库：自定义模板跨窗口复用，发送时替换节点名', { tag: ['@F-51'] }, async ({ page }) => {
  await seed(page, {
    state: {
      version: 1,
      outline: [{ id: 'a', name: '贝叶斯优化', children: [], messages: [] }],
      openTabs: ['a'],
      panes: [{ id: 'pane-1', tabId: 'a' }],
      activePaneId: 'pane-1',
      splitRatio: 50,
    },
  })
  const requests = await mockChat(page)
  await page.goto('/')

  await page.getByTestId('prompt-manage').click()
  await expect(page.getByTestId('prompt-modal')).toBeVisible()

  // 新增一条，并点「插入节点名」把占位积木放进模板
  await page.getByTestId('prompt-add').click()
  const titleInput = page.getByTestId('prompt-title-input').last()
  const tplInput = page.getByTestId('prompt-template-input').last()
  await titleInput.fill('三步走')
  await tplInput.fill('用三步解释')
  await page.getByTestId('prompt-insert-node').last().click()
  await expect(tplInput).toHaveValue('用三步解释{{节点}}')
  // 等插入节点名后的重渲染落定再改写；否则受控组件的回写会打断 fill 的全选，变成末尾追加
  await page.waitForTimeout(150)
  await tplInput.fill('用三步解释{{节点}}。')
  await expect(tplInput).toHaveValue('用三步解释{{节点}}。')

  // 预览里占位显示成当前节点名
  await expect(page.getByTestId('prompt-preview').last()).toContainText('用三步解释贝叶斯优化。')

  // 关闭后快捷栏多出这一条，点它发出的文本已替换好节点名
  await page.getByTestId('prompt-close').click()
  const chip = page.locator('[data-testid="prompt-chip"][data-prompt-title="三步走"]')
  await expect(chip).toBeVisible()
  await chip.click()
  await expect(page.getByTestId('msg-user')).toHaveText('用三步解释贝叶斯优化。')
  await expect.poll(() => requests.length).toBe(1)

  // 写进 localStorage：刷新后仍在，同一浏览器的其它窗口共用这份
  await expect.poll(() => page.evaluate(k => localStorage.getItem(k), 'nonlinear-prompts-v1')).toContain('三步走')
  await page.reload()
  await expect(page.locator('[data-testid="prompt-chip"][data-prompt-title="三步走"]')).toBeVisible()

  // 删掉之后不再出现
  await page.getByTestId('prompt-manage').click()
  await page.getByTestId('prompt-remove').last().click()
  await page.getByTestId('prompt-close').click()
  await expect(page.locator('[data-testid="prompt-chip"][data-prompt-title="三步走"]')).toHaveCount(0)
})

test('图谱范围：只按当前这一枝生成，别的主题不混进来', { tag: ['@F-52'] }, async ({ page }) => {
  await seed(page, {
    state: graphState([
      {
        id: 'bayes', name: '贝叶斯优化', messages: [], children: [
          { id: 'gp', name: '高斯过程', messages: [], children: [] },
          { id: 'acq', name: '采集函数', messages: [], children: [] },
        ],
      },
      {
        id: 'nn', name: '神经网络基础', messages: [], children: [
          { id: 'key', name: 'API Key', messages: [], children: [] },
          { id: 'bp', name: '反向传播', messages: [], children: [] },
          { id: 'gd', name: '梯度下降', messages: [], children: [] },
        ],
      },
    ], 'bayes'),
  })

  // 按请求顺序给不同的图：第一次是贝叶斯优化那一枝，第二次是神经网络那一枝
  const requests = []
  await page.route('**/api/chat', async route => {
    requests.push(route.request().postDataJSON())
    const payload = requests.length === 1
      ? {
          root: {
            label: '贝叶斯优化', note: '在不确定目标上做全局优化。', children: [
              { label: '高斯过程', note: '给目标函数建先验。' },
              { label: '采集函数', note: '决定下一个采样点。' },
            ],
          },
        }
      : {
          root: {
            label: '神经网络基础', note: '用反向传播训练的网络。', children: [
              { label: 'API Key', note: '访问模型的凭证。' },
              { label: '反向传播', note: '从误差往回算梯度。' },
              { label: '梯度下降', note: '沿梯度方向更新参数。' },
            ],
          },
        }
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(payload) } }] })}\n\ndata: [DONE]\n\n`,
    })
  })
  await page.goto('/')

  // 范围跟着当前打开的节点走：只有这一枝的 3 个名词
  const hint = page.getByTestId('graph-hint')
  await expect(hint).toHaveAttribute('data-scope', 'bayes')
  await expect(hint).toHaveAttribute('data-terms', '3')
  await expect(hint).toContainText('范围：贝叶斯优化')

  await page.getByTestId('generate-graph').click()
  await expect(page.getByTestId('graph-node')).toHaveCount(3)
  await expect(page.getByTestId('graph-scope')).toContainText('范围：贝叶斯优化')

  // 发给模型的名词只来自这一枝，另一个顶层主题没被带进来
  const sent = requests[0].messages[requests[0].messages.length - 1].content
  expect(sent).toContain('高斯过程')
  expect(sent).not.toContain('API Key')
  expect(sent).not.toContain('神经网络基础')

  // 切到叶子节点：范围退回所属顶层主题，直接沿用刚才那份图，不再请求模型
  await page.getByTestId('graph-close').click()
  await node(page, '高斯过程').click()
  await expect(hint).toHaveAttribute('data-scope', 'bayes')
  await page.getByTestId('generate-graph').click()
  await expect(page.getByTestId('graph-node')).toHaveCount(3)
  await expect(page.getByTestId('graph-notice')).toContainText('还没有子概念')
  expect(requests.length).toBe(1)

  // 换一个顶层主题：这个范围没生成过，才真的请求一次模型
  await page.getByTestId('graph-close').click()
  await node(page, '神经网络基础').click()
  await expect(hint).toHaveAttribute('data-scope', 'nn')
  await expect(hint).toHaveAttribute('data-terms', '4')
  await page.getByTestId('generate-graph').click()
  await expect(page.getByTestId('graph-node')).toHaveCount(4)
  await expect(page.getByTestId('graph-scope')).toContainText('范围：神经网络基础')
  expect(requests.length).toBe(2)
  const sent2 = requests[1].messages[requests[1].messages.length - 1].content
  expect(sent2).toContain('API Key')
  expect(sent2).not.toContain('高斯过程')

  // 切回贝叶斯优化：每个范围各存一份，直接打开那一份
  await page.getByTestId('graph-close').click()
  await node(page, '贝叶斯优化').click()
  await page.getByTestId('generate-graph').click()
  await expect(page.getByTestId('graph-node')).toHaveCount(3)
  await expect(page.getByTestId('graph-scope')).toContainText('范围：贝叶斯优化')
  expect(requests.length).toBe(2)
})

test('图谱范围：模型漏掉当前主题时也要把主题画进图里', { tag: ['@F-52'] }, async ({ page }) => {
  await seed(page, {
    state: graphState([
      {
        id: 'bayes', name: '贝叶斯优化', messages: [], children: [
          { id: 'gp', name: '高斯过程', messages: [], children: [] },
          { id: 'sur', name: '代理函数', messages: [], children: [] },
          { id: 'acq', name: '采集函数', messages: [], children: [] },
        ],
      },
    ]),
  })
  // 模型自作主张把「代理函数」当根，漏掉了范围主题「贝叶斯优化」
  await mockChat(page, [JSON.stringify({
    root: {
      label: '代理函数', note: '对目标函数建模的近似。', children: [
        { label: '高斯过程', note: '给目标函数建先验。' },
        { label: '采集函数', note: '决定下一个采样点。' },
      ],
    },
  })])
  await page.goto('/')

  await page.getByTestId('generate-graph').click()

  // 主题必须自己出现在图上，并顶替原根；原框架整体降为它的子树
  await expect(page.locator('[data-testid="graph-node"][data-label="贝叶斯优化"]')).toHaveCount(1)
  await expect(page.locator('[data-testid="graph-node"][data-label="贝叶斯优化"][data-depth="0"]')).toHaveCount(1)
  await expect(page.locator('[data-testid="graph-node"][data-label="代理函数"][data-depth="1"]')).toHaveCount(1)
  await expect(page.getByTestId('graph-node')).toHaveCount(4)
  await expect(page.getByTestId('graph-modal')).toContainText('4 个节点 · 3 层')
})

/** F-70 用：点云图默认 4 个词，词表增删改后按新词表出图 */
function graphTermsState() {
  return graphState([
    {
      id: 'bayes', name: '贝叶斯优化', messages: [], children: [
        { id: 'gp', name: '高斯过程', messages: [], children: [] },
        { id: 'acq', name: '采集函数', messages: [], children: [] },
        { id: 'sur', name: '代理函数', messages: [], children: [] },
      ],
    },
  ])
}

function graphTreePayload(labels) {
  return {
    root: {
      label: labels[0], note: '最概括的概念。',
      children: labels.slice(1).map(label => ({ label, note: `${label}的说明。` })),
    },
  }
}

test('图谱：选词表可增删改并按此生成，加词改词不写回大纲', { tag: ['@F-70'] }, async ({ page }) => {
  const requests = []
  await seed(page, { state: graphTermsState() })
  let turn = 0
  await page.route('**/api/chat', async route => {
    let body
    try { body = route.request().postDataJSON() } catch {}
    if (body) requests.push(body)
    turn += 1
    // 第一次出原词表；第二次按改后的词表出，含手加的「马氏距离」和改名的「GP」
    const labels = turn === 1
      ? ['贝叶斯优化', '高斯过程', '采集函数', '代理函数']
      : ['贝叶斯优化', 'GP', '马氏距离']
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(graphTreePayload(labels)) } }] })}\n\ndata: [DONE]\n\n`,
    })
  })
  await page.goto('/')

  // 点侧栏直接出图，默认停在图谱视图，词表默认来自这一枝的大纲名词
  await page.getByTestId('generate-graph').click()
  await expect(page.getByTestId('graph-canvas')).toBeVisible()
  await expect(page.getByTestId('graph-view-chart')).toHaveAttribute('data-active', 'true')
  await expect(page.getByTestId('graph-node')).toHaveCount(4)
  expect(requests.length).toBe(1)
  expect(requests[0].messages.at(-1).content).toContain('高斯过程')

  // 切到词表视图：图谱不在，表格列出 4 个词，图谱节点暂时看不见
  await page.getByTestId('graph-view-terms').click()
  await expect(page.getByTestId('graph-view-terms')).toHaveAttribute('data-active', 'true')
  await expect(page.getByTestId('graph-term-table')).toBeVisible()
  await expect(page.getByTestId('graph-canvas')).toHaveCount(0)
  await expect(page.getByTestId('graph-term-row')).toHaveCount(4)
  await expect(page.locator('[data-testid="graph-term-input"]').nth(1)).toHaveValue('高斯过程')

  // 改一个词、删一行、加一行；编辑过程不发请求
  await page.locator('[data-testid="graph-term-input"]').nth(1).fill('GP')
  await page.getByTestId('graph-term-remove').nth(2).click()
  await page.getByTestId('graph-term-add').click()
  await page.locator('[data-testid="graph-term-input"]').last().fill('马氏距离')
  await expect(page.getByTestId('graph-term-row')).toHaveCount(4)
  expect(requests.length).toBe(1)

  // 按此生成：按新词表请求，出图后自动切回图谱视图
  await page.getByTestId('graph-apply-terms').click()
  await expect(page.getByTestId('graph-view-chart')).toHaveAttribute('data-active', 'true')
  await expect(page.getByTestId('graph-canvas')).toBeVisible()
  await expect(page.locator('[data-testid="graph-node"][data-label="GP"]')).toHaveCount(1)
  await expect(page.locator('[data-testid="graph-node"][data-label="马氏距离"]')).toHaveCount(1)
  await expect(page.locator('[data-testid="graph-node"][data-label="代理函数"]')).toHaveCount(0)
  expect(requests.length).toBe(2)
  const sent = requests[1].messages.at(-1).content
  expect(sent).toContain('GP')
  expect(sent).toContain('马氏距离')
  expect(sent).not.toContain('采集函数')

  // 加词改词不写回大纲
  await page.getByTestId('graph-close').click()
  await expect(node(page, 'GP')).toHaveCount(0)
  await expect(node(page, '马氏距离')).toHaveCount(0)
  await expect(node(page, '高斯过程')).toHaveCount(1)
})

test('图谱：词表按范围存档，变化后不沿用旧图，可恢复默认', { tag: ['@F-70'] }, async ({ page }) => {
  const requests = []
  await seed(page, { state: graphTermsState() })
  let turn = 0
  await page.route('**/api/chat', async route => {
    let body
    try { body = route.request().postDataJSON() } catch {}
    if (body) requests.push(body)
    turn += 1
    const labels = turn === 1
      ? ['贝叶斯优化', '高斯过程', '采集函数', '代理函数']
      : ['贝叶斯优化', '高斯过程', '马氏距离']
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(graphTreePayload(labels)) } }] })}\n\ndata: [DONE]\n\n`,
    })
  })
  await page.goto('/')
  await page.getByTestId('generate-graph').click()
  await expect(page.getByTestId('graph-node')).toHaveCount(4)
  expect(requests.length).toBe(1)

  // 改词表 → 词表变了，再点侧栏生成不能沿用旧图，要按新词表重跑
  await page.getByTestId('graph-view-terms').click()
  await page.locator('[data-testid="graph-term-input"]').last().fill('马氏距离')
  await page.getByTestId('graph-close').click()
  await page.getByTestId('generate-graph').click()
  await expect(page.locator('[data-testid="graph-node"][data-label="马氏距离"]')).toHaveCount(1)
  expect(requests.length).toBe(2)

  // 等存档落盘（写盘有 400ms 节流），再刷新
  await expect.poll(async () => page.evaluate(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('nonlinear-outline-v1') || '{}')
      return saved.graph?.termSets?.bayes?.includes('马氏距离') ? 'saved' : ''
    } catch { return '' }
  })).toBe('saved')

  // 刷新后词表还在，图也按上次的词表直接打开，不再请求
  await page.reload()
  await page.getByTestId('generate-graph').click()
  await expect(page.locator('[data-testid="graph-node"][data-label="马氏距离"]')).toHaveCount(1)
  await expect(page.getByTestId('graph-notice')).toContainText('沿用上次')
  await page.getByTestId('graph-view-terms').click()
  await expect(page.locator('[data-testid="graph-term-input"]').last()).toHaveValue('马氏距离')

  // 恢复默认：回到这一枝大纲里现有的名词
  await page.getByTestId('graph-term-reset').click()
  await expect(page.locator('[data-testid="graph-term-input"]').last()).toHaveValue('代理函数')
  expect(requests.length).toBe(2)
})

test('图谱：选词表不足 3 个词时按此生成不发请求', { tag: ['@F-70'] }, async ({ page }) => {
  await seed(page, { state: graphTermsState() })
  const requests = []
  await page.route('**/api/chat', async route => {
    let body
    try { body = route.request().postDataJSON() } catch {}
    if (body) requests.push(body)
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(graphTreePayload(['贝叶斯优化', '高斯过程', '采集函数', '代理函数'])) } }] })}\n\ndata: [DONE]\n\n`,
    })
  })
  await page.goto('/')
  await page.getByTestId('generate-graph').click()
  await expect(page.getByTestId('graph-node')).toHaveCount(4)

  await page.getByTestId('graph-view-terms').click()
  await page.getByTestId('graph-term-remove').nth(0).click()
  await page.getByTestId('graph-term-remove').nth(0).click()
  await expect(page.getByTestId('graph-term-row')).toHaveCount(2)
  await page.getByTestId('graph-apply-terms').click()
  await expect(page.getByTestId('graph-notice')).toContainText('至少要有 3 个')
  await expect(page.getByTestId('graph-view-terms')).toHaveAttribute('data-active', 'true')
  expect(requests.length).toBe(1)
})

// ---------------------------------------------------------------- 支线记忆

test('对话：子节点提问带上整条支线的父节点记忆', { tag: ['@F-53'] }, async ({ page }) => {
  await seed(page, {
    state: graphState([{
      id: 'bayes', name: '贝叶斯优化', messages: [
        { role: 'user', text: '贝叶斯优化适合什么问题？' },
        { role: 'ai', text: '适合目标函数很贵、评估次数有限的场景。' },
      ], children: [{
        id: 'gp', name: '高斯过程', messages: [
          { role: 'user', text: '高斯过程的核函数怎么选？' },
          { role: 'ai', text: '先按平滑性选：平方指数核最平滑，Matern 更灵活。' },
        ], children: [{ id: 'kernel', name: '核函数', messages: [], children: [] }],
      }],
    }], 'kernel'),
  })
  const requests = await mockChat(page)
  await page.goto('/')

  // 提问前就能看到这条支线带上了哪些上级节点
  const brief = page.getByTestId('branch-memory')
  await expect(brief).toBeVisible()
  await expect(brief).toContainText('贝叶斯优化 › 高斯过程')
  await expect(brief).toContainText('2 段原文')

  await page.getByTestId('chat-input').fill('核函数怎么保证正定？')
  await page.getByTestId('send').click()
  await expect(page.getByTestId('msg-ai').last()).toContainText('这是测试回答。')

  // 两条上级对话原样带上：短对话不额外调用模型压缩，只发本次提问这一个请求
  await expect.poll(() => requests.length).toBe(1)
  const sent = requests[0].messages
  expect(sent[0].role).toBe('system')
  expect(sent[1].role).toBe('system')
  expect(sent[1].content).toContain('学习路径：贝叶斯优化 › 高斯过程 › 核函数')
  expect(sent[1].content).toContain('适合目标函数很贵')
  expect(sent[1].content).toContain('平方指数核最平滑')
  // 顺序从远到近，近的父节点排在后面
  expect(sent[1].content.indexOf('贝叶斯优化」')).toBeLessThan(sent[1].content.indexOf('高斯过程」'))
  expect(sent[sent.length - 1]).toEqual({ role: 'user', content: '核函数怎么保证正定？' })
})

test('对话：上级对话太长时先压成要点，改动前不重复压缩', { tag: ['@F-53'] }, async ({ page }) => {
  // 父节点聊了 6 轮、每轮都有大段推导，合计远超 800 字，必须压缩
  const verbose = Array.from({ length: 6 }, (_, i) => ([
    { role: 'user', text: `第 ${i + 1} 个问题：核函数的平滑性怎么影响后验？` },
    { role: 'ai', text: `第 ${i + 1} 轮回答：${'这里是一大段啰嗦的推导过程，用来把父节点对话撑长。'.repeat(20)}` },
  ])).flat()
  await seed(page, {
    state: graphState([{
      id: 'bayes', name: '贝叶斯优化', messages: verbose,
      children: [{ id: 'gp', name: '高斯过程', messages: [], children: [] }],
    }], 'gp'),
  })

  const requests = []
  await page.route('**/api/chat', async route => {
    const body = route.request().postDataJSON()
    requests.push(body)
    const digesting = String(body.messages?.[0]?.content || '').includes('【记忆压缩】')
    const chunks = digesting ? ['要点：', '核函数决定后验的平滑性。'] : ['这是回答。']
    const sse = chunks
      .map(c => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`)
      .join('') + 'data: [DONE]\n\n'
    await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: sse })
  })
  await page.goto('/')

  await expect(page.getByTestId('branch-memory')).toContainText('1 段压缩')
  await page.getByTestId('chat-input').fill('第一个问题')
  await page.getByTestId('send').click()
  await expect(page.getByTestId('msg-ai').last()).toContainText('这是回答。')

  // 先压成要点，再用压缩结果提问
  await expect.poll(() => requests.length).toBe(2)
  expect(requests[0].messages[0].content).toContain('【记忆压缩】')
  const sent = requests[1].messages
  const joined = sent.map(m => m.content).join('\n')
  expect(joined).toContain('核函数决定后验的平滑性')
  // 父节点的原文没有塞进提问请求
  expect(joined).not.toContain('啰嗦的推导过程')

  // 父节点对话没变：再问一次直接用缓存，不再压缩
  await page.getByTestId('chat-input').fill('第二个问题')
  await page.getByTestId('send').click()
  await expect(page.getByTestId('msg-ai')).toHaveCount(2)
  await expect.poll(() => requests.length).toBe(3)
  expect(requests[2].messages[0].content).toContain('内置导师')
  expect(requests[2].messages.map(m => m.content).join('\n')).toContain('核函数决定后验的平滑性')
})

test('对话：父节点对话较长时仍保留原文，不急着压缩', { tag: ['@F-53'] }, async ({ page }) => {
  // 约 1600 字：旧规则 800 字就会压缩，新规则父节点 2000 字内原样带上
  const long = Array.from({ length: 2 }, (_, i) => ([
    { role: 'user', text: `第 ${i + 1} 问：我为什么要把平滑性放在第一位？` },
    { role: 'ai', text: `第 ${i + 1} 答：${'核函数的平滑性决定了后验的形状，也决定了我们敢不敢外推。'.repeat(12)}` },
  ])).flat()
  await seed(page, {
    state: graphState([{
      id: 'bayes', name: '贝叶斯优化', messages: long,
      children: [{ id: 'gp', name: '高斯过程', messages: [], children: [] }],
    }], 'gp'),
  })
  const requests = await mockChat(page)
  await page.goto('/')

  await page.getByTestId('chat-input').fill('继续')
  await page.getByTestId('send').click()
  await expect(page.getByTestId('msg-ai').last()).toContainText('这是测试回答。')

  // 没有额外的压缩请求，父节点原文直接进上下文
  await expect.poll(() => requests.length).toBe(1)
  const joined = requests[0].messages.map(m => m.content).join('\n')
  expect(joined).toContain('我为什么要把平滑性放在第一位')
  expect(joined).toContain('核函数的平滑性决定了后验的形状')
})

test('对话：整条延伸线先保原文再保要点，不会一超预算就只留名字', { tag: ['@F-53'] }, async ({ page }) => {
  const seg = label => Array.from({ length: 3 }, (_, i) => ([
    { role: 'user', text: `${label} 第 ${i + 1} 问：我卡在这里，想继续往下走。` },
    { role: 'ai', text: `${label} 第 ${i + 1} 答：${'这一段解释说明为什么这个方向值得继续。'.repeat(24)}` },
  ])).flat()
  // 三层祖先各约 1400 字：最近的父层给原文，更远的两层压要点，谁都不直接消失
  await seed(page, {
    state: graphState([{
      id: 'a', name: '根', messages: seg('根'),
      children: [{
        id: 'b', name: '父', messages: seg('父'),
        children: [{
          id: 'c', name: '子', messages: seg('子'),
          children: [{ id: 'd', name: '当前', messages: [], children: [] }],
        }],
      }],
    }], 'd'),
  })

  const requests = []
  await page.route('**/api/chat', async route => {
    const body = route.request().postDataJSON()
    requests.push(body)
    const digesting = String(body.messages?.[0]?.content || '').includes('【记忆压缩】')
    const chunks = digesting ? ['要点：', '核函数与平滑性的取舍。'] : ['这是回答。']
    const sse = chunks
      .map(c => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`)
      .join('') + 'data: [DONE]\n\n'
    await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: sse })
  })
  await page.goto('/')

  await page.getByTestId('chat-input').fill('接着往下问')
  await page.getByTestId('send').click()
  await expect(page.getByTestId('msg-ai').last()).toContainText('这是回答。')

  // 两次压缩（父、根各一次）+ 一次提问
  await expect.poll(() => requests.length).toBe(3)
  const asked = requests[requests.length - 1].messages.map(m => m.content).join('\n')
  // 最近的父层保留原文，能看出用户是在什么情境下往下走的
  expect(asked).toContain('子 第 1 问：我卡在这里')
  // 更远的两层是压缩要点，而不是只剩名字
  expect(asked).toContain('核函数与平滑性的取舍')
  expect(asked).not.toContain('只记名字')
})

test('对话：长对话只带最近若干轮原文，更早的部分压成要点', { tag: ['@F-63'] }, async ({ page }) => {
  const long = Array.from({ length: 20 }, (_, i) => ([
    { role: 'user', text: `第 ${i + 1} 问：${'我想弄清楚这个概念的边界。'.repeat(8)}` },
    { role: 'ai', text: `第 ${i + 1} 答：${'这里是一段较长的解释，确认结论并给出例子。'.repeat(12)}` },
  ])).flat()
  await seed(page, {
    state: graphState([{ id: 'topic', name: '长对话', messages: long, children: [] }], 'topic'),
  })

  const requests = []
  await page.route('**/api/chat', async route => {
    const body = route.request().postDataJSON()
    requests.push(body)
    const digesting = String(body.messages?.[0]?.content || '').includes('【早期讨论】')
    const chunks = digesting ? ['早期要点：', '一直在澄清概念的边界与适用条件。'] : ['这是回答。']
    const sse = chunks
      .map(c => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`)
      .join('') + 'data: [DONE]\n\n'
    await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: sse })
  })
  await page.goto('/')

  await page.getByTestId('chat-input').fill('继续问')
  await page.getByTestId('send').click()
  await expect(page.getByTestId('msg-ai').last()).toContainText('这是回答。')

  // 先压早期对话，再带着「早期要点 + 最近原文」提问
  await expect.poll(() => requests.length).toBe(2)
  expect(requests[0].messages[0].content).toContain('【早期讨论】')
  const sent = requests[1].messages
  const joined = sent.map(m => String(m.content)).join('\n')
  expect(joined).toContain('【本节点早期讨论】')
  expect(joined).toContain('一直在澄清概念的边界与适用条件')
  // 最早的原文不再逐条发送
  expect(joined).not.toContain('第 1 问：我想弄清楚')
  // 最近几轮仍然原样带上
  expect(joined).toContain('第 20 问')
  // 40 条历史被压到窗口以内（窗口上限 24 条 + system 与本次提问）
  expect(sent.length).toBeLessThan(30)
  expect(sent.length).toBeLessThan(long.length)
  // 界面告诉用户早期讨论已经压过
  await expect(page.getByTestId('branch-memory')).toContainText('早期讨论已压成要点')

  // 再问一次：早期对话没变，复用要点，不再压缩
  await page.getByTestId('chat-input').fill('再问一句')
  await page.getByTestId('send').click()
  await expect(page.getByTestId('msg-ai').last()).toContainText('这是回答。')
  await expect.poll(() => requests.length).toBe(3)
  expect(requests[2].messages[0].content).toContain('内置导师')
})

// ---------------------------------------------------------------- 高亮词：单击解释 / 双击跳转

test('高亮词：左键单击弹解释，右键才是操作菜单', { tag: ['@F-54'] }, async ({ page }) => {
  await seed(page)
  const requests = await mockChat(page, ['Markdown 是一种轻量标记语言，用符号表达格式。'])
  await page.goto('/')
  await openDefaultTabs(page)

  await selectInAnswer(page, 'Markdown')
  await page.getByTestId('marker-btn').click()
  const term = page.locator('.hl-term', { hasText: 'Markdown' })
  await expect(term).toHaveCount(1)

  // 左键单击：直接出解释卡片，不弹操作菜单
  await term.click()
  await expect(page.getByTestId('term-tip')).toBeVisible()
  await expect(page.getByTestId('term-tip-body')).toContainText('轻量标记语言')
  await expect(page.getByTestId('hl-menu')).toHaveCount(0)
  await expect.poll(() => requests.length).toBe(1)
  expect(requests[0].messages[0].content).toContain('术语解释')
  expect(requests[0].messages[requests[0].messages.length - 1].content).toContain('Markdown')

  // 同一个词再点：走缓存，不再请求模型
  await page.mouse.click(640, 520)
  await expect(page.getByTestId('term-tip')).toBeHidden()
  await term.click()
  await expect(page.getByTestId('term-tip-body')).toContainText('轻量标记语言')
  expect(requests.length).toBe(1)

  // 右键：才是换色 / 加入大纲 / 删除标记
  await term.click({ button: 'right' })
  await expect(page.getByTestId('hl-menu')).toBeVisible()
  await expect(page.getByTestId('hl-color-green')).toHaveCount(1)
  await expect(page.getByTestId('hl-add')).toContainText('加入大纲')
  await expect(page.getByTestId('hl-remove')).toContainText('删除标记')
  expect(requests.length).toBe(1)
})

test('高亮词：双击已建节点跳转，未建节点双击无反应', { tag: ['@F-55'] }, async ({ page }) => {
  const state = {
    version: 1,
    outline: [
      { id: 'a', name: '根话题', children: [], messages: [{ role: 'ai', text: '这里讲贝叶斯优化和梯度下降。' }] },
      { id: 'x', name: '贝叶斯优化', children: [], messages: [{ role: 'ai', text: '已有节点的内容。' }] },
    ],
    openTabs: ['a'],
    panes: [{ id: 'pane-1', tabId: 'a' }],
    activePaneId: 'pane-1',
    splitRatio: 50,
    highlights: [{ text: '贝叶斯优化' }, { text: '梯度下降' }],
  }
  await seed(page, { state })
  const requests = await mockChat(page)
  await page.goto('/')

  // 双击已建节点的词：直接跳过去，不弹解释
  await page.locator('.hl-term', { hasText: '贝叶斯优化' }).dblclick()
  await expect(page.getByTestId('pane-title')).toContainText('贝叶斯优化')
  await expect(page.getByTestId('messages')).toContainText('已有节点的内容。')
  await expect(page.getByTestId('term-tip')).toHaveCount(0)
  expect(requests.length).toBe(0)

  // 双击没有对应节点的词：什么都不发生
  await node(page, '根话题').click()
  await expect(page.getByTestId('pane-title')).toContainText('根话题')
  await page.locator('.hl-term', { hasText: '梯度下降' }).dblclick()
  await page.waitForTimeout(400)
  await expect(page.getByTestId('pane-title')).toContainText('根话题')
  await expect(page.getByTestId('term-tip')).toHaveCount(0)
  expect(requests.length).toBe(0)
})

test('高亮词：解释卡片右下角箭头可跳转已有节点或新建子节点', { tag: ['@F-57'] }, async ({ page }) => {
  const state = {
    version: 1,
    outline: [
      { id: 'a', name: '根话题', children: [], messages: [{ role: 'ai', text: '这里讲贝叶斯优化和梯度下降。' }] },
      { id: 'x', name: '贝叶斯优化', children: [], messages: [{ role: 'ai', text: '已有节点的内容。' }] },
    ],
    openTabs: ['a'],
    panes: [{ id: 'pane-1', tabId: 'a' }],
    activePaneId: 'pane-1',
    splitRatio: 50,
    highlights: [{ text: '贝叶斯优化' }, { text: '梯度下降' }],
  }
  await seed(page, { state })
  const requests = await mockChat(page, ['一句话解释。'])
  await page.goto('/')

  // 已有同名节点：箭头默认收起，点开两项都在
  await page.locator('.hl-term', { hasText: '贝叶斯优化' }).click()
  const tip = page.getByTestId('term-tip')
  await expect(tip).toBeVisible()
  await expect(page.getByTestId('term-tip-actions')).toHaveCount(0)
  await page.getByTestId('term-tip-more').click()
  const actions = page.getByTestId('term-tip-actions')
  await expect(actions).toBeVisible()
  await expect(page.getByTestId('term-tip-jump')).toContainText('跳到已有节点')
  await expect(page.getByTestId('term-tip-add')).toContainText('新建为子节点')
  expect(requests.length).toBe(1)

  // 「跳到已有节点」：直接切到那个节点的标签，卡片关闭
  await page.getByTestId('term-tip-jump').click()
  await expect(page.getByTestId('pane-title')).toContainText('贝叶斯优化')
  await expect(page.getByTestId('messages')).toContainText('已有节点的内容。')
  await expect(tip).toHaveCount(0)

  // 没有同名节点：只剩「新建为子节点」
  await node(page, '根话题').click()
  await expect(page.getByTestId('pane-title')).toContainText('根话题')
  await page.locator('.hl-term', { hasText: '梯度下降' }).click()
  await expect(tip).toBeVisible()
  await page.getByTestId('term-tip-more').click()
  await expect(page.getByTestId('term-tip-jump')).toHaveCount(0)
  await page.getByTestId('term-tip-add').click()
  await expect(node(page, '梯度下降')).toHaveCount(1)
  await expect(page.getByTestId('pane-title')).toContainText('梯度下降')
  await expect(tip).toHaveCount(0)
  // 新建的是「根话题」的子节点：在侧栏里缩进到下一层
  const parentBox = await node(page, '根话题').boundingBox()
  const childBox = await node(page, '梯度下降').boundingBox()
  expect(childBox.x).toBeGreaterThan(parentBox.x + 8)
})

test('大纲：节点右侧的 ⋯ 按钮打开操作菜单', { tag: ['@F-58'] }, async ({ page }) => {
  const state = {
    version: 1,
    outline: [
      { id: 'a', name: '根话题', children: [], messages: [{ role: 'ai', text: '第一个话题。' }] },
      { id: 'b', name: '另一个话题', children: [], messages: [{ role: 'ai', text: '第二个话题。' }] },
    ],
    openTabs: ['a'],
    panes: [{ id: 'pane-1', tabId: 'a' }],
    activePaneId: 'pane-1',
    splitRatio: 50,
  }
  await seed(page, { state })
  await mockChat(page)
  await page.goto('/')

  const row = node(page, '另一个话题')
  const more = row.locator('[data-testid="outline-more"]')
  await expect(more).toHaveCount(1)
  // 平时淡出，悬停到这一行才显形
  expect(await more.evaluate(el => getComputedStyle(el).opacity)).toBe('0')
  await row.hover()
  await expect.poll(() => more.evaluate(el => getComputedStyle(el).opacity)).toBe('0.75')

  // 点开就是那三个操作，挂在按钮下方
  await more.click()
  await expect(page.getByTestId('menu-rename')).toBeVisible()
  await expect(page.getByTestId('menu-new-branch')).toBeVisible()
  await expect(page.getByTestId('menu-delete')).toBeVisible()
  const menuBox = await page.getByTestId('menu-rename').boundingBox()
  const btnBox = await more.boundingBox()
  expect(menuBox.y).toBeGreaterThan(btnBox.y + btnBox.height - 1)
  // 点 ⋯ 只开菜单，不切换当前标签
  await expect(page.getByTestId('pane-title')).toContainText('根话题')

  // 菜单作用于这一行的节点；删除同样要先确认
  await page.getByTestId('menu-delete').click()
  await expect(page.getByTestId('delete-node-dialog')).toBeVisible()
  await page.getByTestId('delete-node-confirm').click()
  await expect(node(page, '另一个话题')).toHaveCount(0)
  await expect(node(page, '根话题')).toHaveCount(1)

  // 右键入口仍然等价可用
  await node(page, '根话题').click({ button: 'right' })
  await expect(page.getByTestId('menu-rename')).toBeVisible()
})

// ---------------------------------------------------------------- 提问框高度
test('提问框：输入多行自动长高，可拖拽手柄调整并记住高度', { tag: ['@F-59'] }, async ({ page }) => {
  const state = {
    version: 1,
    outline: [{ id: 'a', name: '根话题', children: [], messages: [{ role: 'ai', text: '先聊点什么。' }] }],
    openTabs: ['a'],
    panes: [{ id: 'pane-1', tabId: 'a' }],
    activePaneId: 'pane-1',
    splitRatio: 50,
  }
  await seed(page, { state })
  await mockChat(page, ['收到。'])
  await page.goto('/')

  const ta = page.getByTestId('chat-input')
  // 多行输入框（textarea），不是单行 input
  expect(await ta.evaluate(el => el.tagName)).toBe('TEXTAREA')

  const base = (await ta.boundingBox()).height
  // 自动增高：内容变多就变高
  await ta.fill('这是很长的一句提问。'.repeat(20))
  await expect.poll(async () => (await ta.boundingBox()).height).toBeGreaterThan(base + 20)
  // 删空后回落到单行
  await ta.fill('')
  await expect.poll(async () => (await ta.boundingBox()).height).toBeLessThan(base + 3)

  // Shift+Enter 换行不发出去
  await ta.fill('第一行')
  await ta.press('Shift+Enter')
  await ta.type('第二行')
  expect(await ta.inputValue()).toContain('\n')
  await expect(page.getByTestId('msg-user')).toHaveCount(0)

  // 拖动手柄向上：输入框变高
  const handle = page.getByTestId('input-resize')
  const hb = await handle.boundingBox()
  const before = (await ta.boundingBox()).height
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2)
  await page.mouse.down()
  await page.mouse.move(hb.x + hb.width / 2, hb.y - 70, { steps: 8 })
  await page.mouse.up()
  const dragged = (await ta.boundingBox()).height
  expect(dragged).toBeGreaterThan(before + 40)
  await ta.fill('')
  await expect.poll(async () => (await ta.boundingBox()).height).toBeGreaterThan(dragged - 4)

  // 记住高度：刷新后还是拖过的高度
  await page.reload()
  await expect(page.getByTestId('chat-input')).toBeVisible()
  const afterReload = (await page.getByTestId('chat-input').boundingBox()).height
  expect(afterReload).toBeGreaterThan(dragged - 6)

  // Enter 发送仍然可用
  await page.getByTestId('chat-input').fill('回车发送')
  await page.getByTestId('chat-input').press('Enter')
  await expect(page.getByTestId('msg-user')).toContainText('回车发送')
})

test('搜索：命中消息时停在那一行，不落在对话末尾', { tag: ['@F-33'] }, async ({ page }) => {
  // 一条很长的回答，命中词藏在中间：按消息顶部定位的话它会被推到视口外
  const longAnswer = Array.from({ length: 20 }, (_, k) => `第 ${k} 段：这里是一些解释性的长内容，用来把这一条回答撑得很高。`)
    .map((t, k) => (k === 16 ? '第 16 段：这里出现 定位词 这个词，它藏在一段很长的回答中间。' : t))
    .join('\n\n')
  const msgs = []
  for (let i = 0; i < 14; i++) {
    msgs.push({ role: 'user', id: 'u' + i, text: `第 ${i} 个问题：这一条写长一点，把对话撑到可以滚动。` })
    msgs.push({ role: 'ai', id: 'a' + i, text: i === 2 ? longAnswer : `第 ${i} 个回答：继续展开细节，让消息区足够长。` })
  }
  const otherMsgs = []
  for (let i = 0; i < 14; i++) {
    otherMsgs.push({ role: 'user', id: 'v' + i, text: `另一条对话的第 ${i} 个问题，同样写长一点以便滚动。` })
    otherMsgs.push({ role: 'ai', id: 'w' + i, text: `另一条对话的第 ${i} 个回答：也展开一些细节。` })
  }
  const state = {
    version: 1,
    outline: [
      { id: 'a', name: '长对话', children: [], messages: msgs },
      { id: 'b', name: '另一个对话', children: [], messages: otherMsgs },
    ],
    openTabs: ['a', 'b'],
    panes: [{ id: 'pane-1', tabId: 'b' }],
    activePaneId: 'pane-1',
    splitRatio: 50,
  }
  await seed(page, { state })
  await page.goto('/')

  // 在长对话里翻到末尾
  await node(page, '长对话').click()
  await page.getByTestId('messages').evaluate(el => { el.scrollTop = el.scrollHeight })
  await expect.poll(() => page.getByTestId('messages').evaluate(el => Math.round(el.scrollTop))).toBeGreaterThan(300)

  // 切到另一条对话：从开头显示，不继承上一个标签的末尾位置
  await node(page, '另一个对话').click()
  await expect.poll(() => page.getByTestId('messages').evaluate(el => el.scrollTop)).toBe(0)

  // 对话命中：点开后那条消息就在可视区里
  await page.getByTestId('search-input').fill('定位词')
  await page.locator('[data-testid="search-result"][data-result-type="message"]').first().click()
  await expect(page.getByTestId('pane-title')).toContainText('长对话')
  // 命中的那一行落在消息区上方三分之一处（不是消息顶部，也不是末尾）
  await expect.poll(() => page.evaluate(() => {
    const c = document.querySelector('[data-testid="messages"]')
    const el = document.querySelector('[data-msg-id][data-focus="true"]')
    if (!el || !c) return 'missing'
    const kw = '定位词'
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let n
    while ((n = w.nextNode())) {
      const i = n.nodeValue.toLowerCase().indexOf(kw)
      if (i === -1) continue
      const r = document.createRange()
      r.setStart(n, i); r.setEnd(n, i + kw.length)
      const rel = Math.round(r.getBoundingClientRect().top - c.getBoundingClientRect().top)
      return Math.abs(rel - Math.round(c.clientHeight / 3)) <= 26 ? 'ok' : 'rel:' + rel + ' view:' + c.clientHeight
    }
    return 'no-keyword'
  }), { timeout: 1400 }).toBe('ok')
  // 不是停在末尾
  expect(await page.getByTestId('messages').evaluate(el => el.scrollTop + el.clientHeight >= el.scrollHeight - 2)).toBe(false)

  // 节点名命中：从对话开头显示
  await page.getByTestId('messages').evaluate(el => { el.scrollTop = el.scrollHeight })
  await page.getByTestId('search-input').fill('另一个对话')
  await page.locator('[data-testid="search-result"][data-result-type="node"]').first().click()
  await expect(page.getByTestId('pane-title')).toContainText('另一个对话')
  await expect.poll(() => page.getByTestId('messages').evaluate(el => el.scrollTop)).toBe(0)
})

// ---------------------------------------------------------------- 附件
function attachState() {
  return {
    version: 1,
    outline: [{ id: 'a', name: '资料阅读', children: [], messages: [] }],
    openTabs: ['a'],
    panes: [{ id: 'pane-1', tabId: 'a' }],
    activePaneId: 'pane-1',
    splitRatio: 50,
  }
}

test('附件：txt / docx / pdf 解析成文本，随提问发给模型', { tag: ['@F-60'] }, async ({ page }) => {
  await seed(page, { state: attachState() })
  const requests = await mockChat(page, ['读完了。'])
  await page.goto('/')

  const bar = page.getByTestId('attachment-bar')
  const meta = page.getByTestId('attachment-meta')

  // 纯文本
  await page.getByTestId('file-input').setInputFiles('tests/fixtures/sample.txt')
  await expect(bar).toHaveAttribute('data-attach-status', 'ready')
  await expect(page.getByTestId('attachment-name')).toHaveText('sample.txt')
  await expect(meta).toContainText('字')

  // Word：正文里表格文字也能读出来
  await page.getByTestId('file-input').setInputFiles('tests/fixtures/sample.docx')
  await expect(bar).toHaveAttribute('data-attach-status', 'ready')
  await expect(page.getByTestId('attachment-name')).toHaveText('sample.docx')

  // PDF
  await page.getByTestId('file-input').setInputFiles('tests/fixtures/sample.pdf')
  await expect(bar).toHaveAttribute('data-attach-status', 'ready')
  await expect(page.getByTestId('attachment-name')).toHaveText('sample.pdf')

  // 发送：附件正文进请求，气泡里留一条附件条
  await page.getByTestId('chat-input').fill('解释这份文件')
  await page.getByTestId('send').click()
  await expect(page.getByTestId('msg-user')).toContainText('解释这份文件')
  await expect(page.getByTestId('msg-attachment')).toHaveAttribute('data-attachment-name', 'sample.pdf')
  await expect(bar).toHaveCount(0)

  expect(requests.length).toBe(1)
  const userMsg = requests[0].messages.filter(m => m.role === 'user').pop()
  expect(userMsg.content).toContain('解释这份文件')
  expect(userMsg.content).toContain('【附件：sample.pdf】')
  expect(userMsg.content).toContain('Attachment keyword lives here')
})

test('附件：欢迎页能直接上传文件，作为第一个问题发出去', { tag: ['@F-60'] }, async ({ page }) => {
  await seed(page, { state: null })
  const requests = await mockChat(page, ['读完了。'])
  await page.goto('/')

  // 空大纲的欢迎页同样有回形针，不必先建节点
  await expect(page.getByTestId('welcome')).toBeVisible()
  await expect(page.getByTestId('welcome-attach')).toBeVisible()
  await expect(page.getByTestId('tab')).toHaveCount(0)

  const bar = page.getByTestId('attachment-bar')
  await page.getByTestId('file-input').setInputFiles('tests/fixtures/sample.txt')
  await expect(bar).toHaveAttribute('data-attach-status', 'ready')
  await expect(page.getByTestId('attachment-name')).toHaveText('sample.txt')

  // 只选文件不写字：自动追一句提问，并在根部建出节点
  await page.getByTestId('welcome-send').click()
  await expect(page.getByTestId('welcome')).toBeHidden()
  await expect(page.getByTestId('tab')).toHaveCount(1)
  await expect(page.getByTestId('msg-attachment')).toHaveAttribute('data-attachment-name', 'sample.txt')

  expect(requests.length).toBe(1)
  const userMsg = requests[0].messages.filter(m => m.role === 'user').pop()
  expect(userMsg.content).toContain('读一下附件《sample.txt》')
  expect(userMsg.content).toContain('【附件：sample.txt】')
  expect(userMsg.content).toContain('这是一份附件测试文本')
})

test('附件：可移除，也能只发文件不写字', { tag: ['@F-60'] }, async ({ page }) => {
  await seed(page, { state: attachState() })
  const requests = await mockChat(page, ['收到。'])
  await page.goto('/')

  const bar = page.getByTestId('attachment-bar')
  await page.getByTestId('file-input').setInputFiles('tests/fixtures/sample.txt')
  await expect(bar).toHaveAttribute('data-attach-status', 'ready')
  await page.getByTestId('attachment-remove').click()
  await expect(bar).toHaveCount(0)

  // 只选文件、不写字，直接发送
  await page.getByTestId('file-input').setInputFiles('tests/fixtures/sample.txt')
  await expect(bar).toHaveAttribute('data-attach-status', 'ready')
  await page.getByTestId('send').click()
  await expect(page.getByTestId('msg-attachment')).toHaveAttribute('data-attachment-name', 'sample.txt')
  expect(requests.length).toBe(1)
  const userMsg = requests[0].messages.filter(m => m.role === 'user').pop()
  expect(userMsg.content).toContain('读一下附件《sample.txt》')
  expect(userMsg.content).toContain('支线记忆')
})

test('附件：视觉模型直接看原图，按多模态消息发出', { tag: ['@F-61'] }, async ({ page }) => {
  await seed(page, {
    state: attachState(),
    llmConfig: JSON.stringify({ provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' }),
  })
  const requests = await mockChat(page, ['图里是一只猫。'])
  await page.goto('/')

  await page.getByTestId('file-input').setInputFiles('tests/fixtures/sample.png')
  const bar = page.getByTestId('attachment-bar')
  await expect(bar).toHaveAttribute('data-attach-status', 'ready')
  await expect(bar).toHaveAttribute('data-attach-mode', 'vision')
  // 压缩后给出尺寸，而不是 OCR 字数
  await expect(page.getByTestId('attachment-meta')).toContainText('×')
  await expect(page.getByTestId('attachment-meta')).not.toContainText('字')

  await page.getByTestId('chat-input').fill('这张图里有什么？')
  await page.getByTestId('chat-input').press('Enter')
  await expect(page.getByTestId('msg-ai')).toContainText('图里是一只猫。')

  expect(requests.length).toBe(1)
  const last = requests[0].messages[requests[0].messages.length - 1]
  expect(Array.isArray(last.content)).toBe(true)
  const textPart = last.content.find(p => p.type === 'text')
  const imgPart = last.content.find(p => p.type === 'image_url')
  expect(textPart.text).toContain('这张图里有什么？')
  expect(imgPart.image_url.url.startsWith('data:image/jpeg;base64,')).toBe(true)
  expect(imgPart.image_url.url.length).toBeGreaterThan(2000)
})

test('附件：模型不能看图时退回本机 OCR', { tag: ['@F-61'] }, async ({ page }) => {
  // 掐掉识别引擎，只看走的是哪条路径
  await page.route('**/*.traineddata.gz', route => route.abort())
  await page.route('**/tesseract-core*', route => route.abort())
  await page.route('**/cdn.jsdelivr.net/**', route => route.abort())

  await seed(page, { state: attachState() })
  await page.goto('/')

  await page.getByTestId('file-input').setInputFiles('tests/fixtures/sample.png')
  const bar = page.getByTestId('attachment-bar')
  await expect(bar).toHaveAttribute('data-attach-mode', 'ocr')
  await expect(bar).toHaveAttribute('data-attach-status', 'error', { timeout: 45000 })
})

test('附件：图片只留缩略图，原图不进本地存档', { tag: ['@F-61'] }, async ({ page }) => {
  await seed(page, {
    state: attachState(),
    llmConfig: JSON.stringify({ provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' }),
  })
  await mockChat(page, ['看到了。'])
  await page.goto('/')

  await page.getByTestId('file-input').setInputFiles('tests/fixtures/sample.png')
  await expect(page.getByTestId('attachment-bar')).toHaveAttribute('data-attach-status', 'ready')
  await page.getByTestId('chat-input').fill('存一下这张图')
  await page.getByTestId('chat-input').press('Enter')
  await expect(page.getByTestId('msg-ai')).toContainText('看到了。')
  // 等防抖写盘
  await page.waitForTimeout(700)

  const saved = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), 'nonlinear-outline-v1')
  const msg = saved.outline[0].messages.find(m => m.attachment)
  expect(msg.attachment.name).toBe('sample.png')
  expect(msg.attachment.dataUrl).toBeUndefined()
  expect(msg.attachment.thumbUrl).toMatch(/^data:image\/jpeg;base64,/)
  // 整份存档不因为一张图膨胀
  const size = JSON.stringify(saved).length
  expect(size).toBeLessThan(300000)
})

test('附件：图片走本机 OCR，跑不起来时给出提示', { tag: ['@F-61'] }, async ({ page }) => {
  // 不依赖外网：把识别引擎和语言包请求全部掐掉，验证降级提示
  await page.route('**/*.traineddata.gz', route => route.abort())
  await page.route('**/tesseract-core*', route => route.abort())
  await page.route('**/cdn.jsdelivr.net/**', route => route.abort())

  await seed(page, { state: attachState() })
  await mockChat(page, ['好。'])
  await page.goto('/')

  await page.getByTestId('file-input').setInputFiles('tests/fixtures/sample.png')
  const bar = page.getByTestId('attachment-bar')
  await expect(bar).toHaveAttribute('data-attach-status', 'error', { timeout: 45000 })
  await expect(page.getByTestId('attachment-meta')).toContainText('语言包')
  await page.getByTestId('attachment-remove').click()
  await expect(bar).toHaveCount(0)
  // 图片解析失败不影响正常打字提问
  await page.getByTestId('chat-input').fill('还是接着聊')
  await page.getByTestId('chat-input').press('Enter')
  await expect(page.getByTestId('msg-user')).toContainText('还是接着聊')
})

// ---------------------------------------------------------------- 部署安全
test('公网部署：接口地址被限制在白名单与 https', { tag: ['@F-62'] }, async () => {
  const { guardEndpoint, isPrivateOrReservedHost, parseAllowedHosts } = await import('../lib/endpoint-guard.mjs')

  // 共享托管平台：只放行 https + 白名单
  expect(() => guardEndpoint('http://api.deepseek.com/v1/chat/completions', { restricted: true })).toThrow(/https/)
  expect(() => guardEndpoint('https://169.254.169.254/latest/meta-data', { restricted: true })).toThrow(/内网或本机/)
  expect(() => guardEndpoint('https://127.0.0.1/v1/chat/completions', { restricted: true })).toThrow(/内网或本机/)
  expect(() => guardEndpoint('https://evil.example.com/v1/chat/completions', { restricted: true })).toThrow(/允许列表/)
  expect(() => guardEndpoint('https://api.deepseek.com/v1/chat/completions', { restricted: true })).not.toThrow()
  // 白名单可追加自建网关
  expect(() => guardEndpoint('https://gw.example.com/v1/chat/completions', { restricted: true, allowedHosts: parseAllowedHosts('api.deepseek.com, gw.example.com') })).not.toThrow()

  // 本地/自建部署不收紧：局域网 Ollama 照常可用
  expect(() => guardEndpoint('http://127.0.0.1:11434/v1/chat/completions', { restricted: false })).not.toThrow()
  expect(() => guardEndpoint('http://192.168.1.20:11434/v1/chat/completions', { restricted: false })).not.toThrow()

  // 私有与保留地址识别
  for (const h of ['localhost', '127.0.0.1', '10.0.0.5', '172.20.1.1', '192.168.0.2', '169.254.169.254', '[::1]', 'nas.local']) {
    expect(isPrivateOrReservedHost(h), h).toBe(true)
  }
  expect(isPrivateOrReservedHost('api.deepseek.com')).toBe(false)
})

// ---------------------------------------------------------------- 文档阅读

test('文档：导入后在对话区顶部出现卡片，且不发给模型', { tag: ['@F-64'] }, async ({ page }) => {
  await seed(page, { state: graphState([{ id: 'attn', name: '注意力机制', messages: [], children: [] }], 'attn') })
  const requests = await mockChat(page)
  await page.goto('/')

  // 文档入口和附件是分开的两个按钮
  await expect(page.getByTestId('doc-button')).toBeVisible()
  await expect(page.getByTestId('attach-button')).toBeVisible()

  await page.getByTestId('doc-file-input').setInputFiles('tests/fixtures/article.md')
  await expect(page.getByTestId('doc-card')).toBeVisible()
  await expect(page.getByTestId('doc-card')).toContainText('article.md')
  await expect(page.getByTestId('doc-card')).toContainText('字')

  // 文档是学习材料，不进入对话、也不请求模型
  await expect(page.getByTestId('msg-ai')).toHaveCount(0)
  expect(requests.length).toBe(0)
})

test('文档：欢迎页导入会自动新建根节点', { tag: ['@F-64'] }, async ({ page }) => {
  await seed(page, { state: graphState([], null) })
  await page.goto('/')

  await expect(page.getByTestId('welcome')).toBeVisible()
  await page.getByTestId('doc-file-input').setInputFiles('tests/fixtures/article.html')
  // 文件名去掉扩展名成为新的根节点
  await expect(page.locator('[data-node-name="article"]')).toBeVisible()
  await expect(page.getByTestId('doc-card')).toContainText('article.html')

  // html 转成可读正文：保留标题与列表，脚本被丢掉（导入后默认展开）
  await expect(page.getByTestId('doc-reader')).toContainText('贝叶斯优化的直觉')
  await expect(page.getByTestId('doc-reader')).toContainText('代理模型给出均值和方差')
  await expect(page.getByTestId('doc-reader')).not.toContainText('__bad')
})

test('文档：点开卡片在置顶栏展开阅读，不随对话滚走，刷新后仍在', { tag: ['@F-65'] }, async ({ page }) => {
  // 先造一段长对话，才有「对话已经翻到下面」的场景
  const longMessages = Array.from({ length: 30 }, (_, i) => ({
    role: i % 2 ? 'ai' : 'user',
    text: `第 ${i + 1} 条消息：${'注意力机制的细节。'.repeat(8)}`,
  }))
  await seed(page, { state: graphState([{ id: 'attn', name: '注意力机制', messages: longMessages, children: [] }], 'attn') })
  await page.goto('/')

  await page.getByTestId('doc-file-input').setInputFiles('tests/fixtures/article.md')

  // 导入后直接进入阅读状态
  const reader = page.getByTestId('doc-reader')
  await expect(reader).toBeVisible()
  // markdown 的标题与正文都渲染出来了
  await expect(reader).toContainText('注意力的机制')
  await expect(reader).toContainText('自注意力')
  await expect(reader.locator('h1')).toContainText('注意力的机制')

  // 像聊天置顶栏：对话滚到底，卡片仍固定在原处、随时能点开
  const card = page.getByTestId('doc-card')
  const cardBefore = await card.boundingBox()
  const messages = page.getByTestId('messages')
  await messages.evaluate(el => { el.scrollTop = el.scrollHeight })
  await expect.poll(() => messages.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  const cardAfter = await card.boundingBox()
  expect(Math.abs(cardAfter.y - cardBefore.y)).toBeLessThan(1)
  await expect(card).toBeVisible()
  await expect(reader).toBeVisible()

  // 刷新后卡片与展开状态都还在
  // 收起再展开，状态跟着走
  await card.click()
  await expect(reader).toHaveCount(0)
  await card.click()
  await expect(reader).toBeVisible()

  // 存档是 400ms 防抖写入，刷新前等它落盘（这里没有 UI 信号可等）
  await page.waitForTimeout(600)
  await page.reload()
  await expect(page.getByTestId('doc-card')).toContainText('article.md')
  await expect(page.getByTestId('doc-reader')).toBeVisible()
  await expect(page.getByTestId('doc-reader')).toContainText('自注意力')
})

test('文档：选中正文文字可以高亮并加入大纲', { tag: ['@F-66'] }, async ({ page }) => {
  await seed(page, { state: graphState([{ id: 'attn', name: '注意力机制', messages: [], children: [] }], 'attn') })
  await page.goto('/')

  await page.getByTestId('doc-file-input').setInputFiles('tests/fixtures/article.md')
  await expect(page.getByTestId('doc-reader')).toBeVisible()

  const reader = page.getByTestId('doc-reader')
  await selectText(reader, '自注意力')
  await expect(page.getByTestId('marker-btn')).toBeVisible()
  await page.getByTestId('marker-btn').click()

  const mark = reader.locator('.hl-term', { hasText: '自注意力' })
  await expect(mark).toHaveCount(1)

  // 右键把高亮词加入大纲，新建的是当前节点的子节点
  await mark.click({ button: 'right' })
  await expect(page.getByTestId('hl-add')).toBeVisible()
  await page.getByTestId('hl-add').click()
  await expect(page.locator('[data-node-name="自注意力"]')).toBeVisible()
})
