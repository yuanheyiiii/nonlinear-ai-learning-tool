import { test, expect } from '@playwright/test'

const STORAGE_KEY = 'nonlinear-outline-v1'
const KEY_STORAGE = 'deepseek_api_key'

/**
 * 初始存档注入：在页面脚本执行前写入 localStorage。
 * 这样每个用例都从确定状态开始，不依赖上一个用例的副作用。
 */
async function seed(page, { state, apiKey = 'sk-test-key' } = {}) {
  await page.addInitScript(([k, s, storeKey]) => {
    // 同一标签页只注入一次：reload 后应保留页面的真实存档，而不是被重新覆盖
    if (sessionStorage.getItem('__seeded__')) return
    sessionStorage.setItem('__seeded__', '1')
    if (k) localStorage.setItem('deepseek_api_key', k)
    if (s) localStorage.setItem(storeKey, s)
  }, [apiKey, state ? JSON.stringify(state) : null, STORAGE_KEY])
}

/** 按节点名精确匹配大纲行，避免「贝叶斯优化」误匹配「贝叶斯优化（1）」 */
function node(page, name) {
  return page.locator(`[data-testid="outline-node"][data-node-name="${name}"]`)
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

test('首屏：渲染示例大纲，无 Key 时自动弹出设置窗', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('settings-modal')).toBeVisible()
  await expect(page.getByTestId('outline-node')).toHaveCount(5)
  await expect(page.getByTestId('outline')).toContainText('贝叶斯优化')
  await expect(page.getByTestId('outline')).toContainText('神经网络基础')
})

test('设置 Key：保存后写入 localStorage 并显示已配置', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('key-input').fill('sk-abc123')
  await page.getByTestId('save-key').click()

  await expect(page.getByTestId('settings-modal')).toBeHidden()
  await expect(page.getByRole('button', { name: /API 已配置/ })).toBeVisible()
  expect(await page.evaluate(k => localStorage.getItem(k), KEY_STORAGE)).toBe('sk-abc123')
})

test('大纲点选：点击节点会新增标签页并切换对话区', async ({ page }) => {
  await seed(page)
  await page.goto('/')

  await expect(page.getByTestId('tab')).toHaveCount(2)
  await page.getByTestId('outline-node').filter({ hasText: '代理函数' }).click()

  await expect(page.getByTestId('tab')).toHaveCount(3)
  await expect(page.getByTestId('pane')).toContainText('代理函数')
  await expect(page.getByTestId('messages')).toContainText('还没有对话')
})

// ---------------------------------------------------------------- 对话与流式

test('发送消息：流式渲染回答，并把上下文按 OpenAI 格式提交', async ({ page }) => {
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

// ---------------------------------------------------------------- 持久化

test('持久化：刷新后大纲、对话、标签都还在', async ({ page }) => {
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
  await expect(page.getByTestId('tab')).toHaveCount(2)
  await expect(page.getByTestId('pane')).toContainText('高斯过程')
})

test('持久化：存档版本不匹配时回退到示例数据，而不是白屏', async ({ page }) => {
  await seed(page, {
    state: { version: 999, outline: [{ id: 'z', name: '过期节点', children: [], messages: [] }] },
  })
  await page.goto('/')

  await expect(page.getByTestId('outline-node')).toHaveCount(5)
  await expect(page.getByTestId('outline')).not.toContainText('过期节点')
})

// ---------------------------------------------------------------- 分支与查重

test('查重：点击已存在的词会弹窗，选择跳转到已有节点', async ({ page }) => {
  await seed(page, { state: dupState() })
  await page.goto('/')

  await page.locator('.hl-term', { hasText: '贝叶斯优化' }).click()
  await expect(page.getByTestId('dup-dialog')).toBeVisible()
  await expect(page.getByTestId('dup-dialog')).toContainText('大纲中已存在')

  await page.getByTestId('dup-goto').click()
  await expect(page.getByTestId('dup-dialog')).toBeHidden()
  await expect(page.getByTestId('pane')).toContainText('贝叶斯优化')
  await expect(page.getByTestId('messages')).toContainText('已有节点的内容。')
})

test('查重：选择新建副本会生成「（1）」节点且不覆盖原节点', async ({ page }) => {
  await seed(page, { state: dupState() })
  await page.goto('/')

  await page.locator('.hl-term', { hasText: '贝叶斯优化' }).click()
  await page.getByTestId('dup-create').click()

  await expect(page.getByTestId('dup-dialog')).toBeHidden()
  await expect(node(page, '贝叶斯优化（1）')).toHaveCount(1)
  await expect(node(page, '贝叶斯优化')).toHaveCount(1)
})

test('分支：点击新词直接在大纲生成子节点，不弹查重窗', async ({ page }) => {
  await seed(page, { state: freshTermState() })
  await page.goto('/')

  await page.locator('.hl-term', { hasText: '梯度下降' }).click()

  await expect(page.getByTestId('dup-dialog')).toBeHidden()
  await expect(node(page, '梯度下降')).toHaveCount(1)
})

// ---------------------------------------------------------------- 大纲编辑

test('大纲：右键菜单可以删除节点', async ({ page }) => {
  await seed(page)
  await page.goto('/')

  await expect(page.getByTestId('outline-node')).toHaveCount(5)
  await node(page, '采集函数').click({ button: 'right' })
  await page.getByTestId('menu-delete').click()

  await expect(page.getByTestId('outline-node')).toHaveCount(4)
  await expect(page.getByTestId('outline')).not.toContainText('采集函数')
})

test('大纲：右键菜单可以重命名节点', async ({ page }) => {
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

test('存档：清除本地数据后回到初始示例', async ({ page }) => {
  await seed(page, { state: dupState() })
  await page.goto('/')

  await expect(page.getByTestId('outline-node')).toHaveCount(2)
  await page.getByRole('button', { name: /API 已配置/ }).click()
  page.on('dialog', d => d.accept())
  await page.getByTestId('clear-storage').click()

  await page.waitForLoadState('load')
  await expect(page.getByTestId('outline-node')).toHaveCount(5)
  expect(await page.evaluate(k => localStorage.getItem(k), STORAGE_KEY)).toBeNull()
})

// ---------------------------------------------------------------- 侧边栏折叠与调宽

test('侧边栏：可以折叠成细栏再展开', async ({ page }) => {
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

test('侧边栏：拖拽可调整宽度，双击复位', async ({ page }) => {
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

test('侧边栏：宽度与折叠状态刷新后保持', async ({ page }) => {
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
