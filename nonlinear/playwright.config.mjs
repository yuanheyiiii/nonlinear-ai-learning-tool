import path from 'node:path'
import { defineConfig } from '@playwright/test'

// 测试专用端口，避免和本地正在运行的 3000/3100 冲突
const PORT = 3101

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  expect: { timeout: 6_000 },
  // 共用同一个服务进程与 localStorage 场景，串行执行更稳定
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // 本地直接用本机 Chrome，免下载浏览器；CI 里用 Playwright 自带的 chromium
    channel: process.env.CI ? undefined : 'chrome',
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    // 测试用一个独立的小库，别把开发和演示数据写脏
    env: { DATABASE_PATH: process.env.DATABASE_PATH || path.join(process.cwd(), '.next', 'e2e.db') },
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: true,
    timeout: 180_000,
  },
})
