'use strict'

// 桌面壳：起一个本机的 Next 服务端进程，再用窗口加载它。
// 之所以不走 file://，是因为应用依赖 /api/chat 做接口白名单与流式转发，
// 直接读静态文件会让对话与附件解析失效。

const { app, BrowserWindow, dialog, nativeTheme, shell } = require('electron')
const { spawn } = require('node:child_process')
const http = require('node:http')
const net = require('node:net')
const path = require('node:path')

const APP_TITLE = '非线性 AI 学习工具'
const DEV_APP_DIR = path.join(__dirname, 'resources', 'app')
const STARTUP_TIMEOUT_MS = 45000

let serverProcess = null
let serverUrl = ''
let mainWindow = null
let quitting = false

function serverDir() {
  return app.isPackaged ? path.join(process.resourcesPath, 'app') : DEV_APP_DIR
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.unref()
    probe.on('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
}

function waitForServer(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get({ host: '127.0.0.1', port, path: '/', timeout: 2000 }, (res) => {
        res.resume()
        if (res.statusCode && res.statusCode < 500) resolve()
        else retry()
      })
      req.on('error', retry)
      req.on('timeout', () => {
        req.destroy()
        retry()
      })
    }
    const retry = () => {
      if (Date.now() > deadline) reject(new Error('本地服务启动超时'))
      else setTimeout(attempt, 250)
    }
    attempt()
  })
}

async function startServer() {
  const dir = serverDir()
  const port = await freePort()
  const tail = []

  serverProcess = spawn(process.execPath, [path.join(dir, 'server.js')], {
    cwd: dir,
    env: {
      ...process.env,
      // 用 Electron 自带的 Node 跑服务端，免去再打包一份 node 运行时
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      PORT: String(port),
      HOSTNAME: '127.0.0.1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  const collect = (chunk) => {
    tail.push(chunk.toString())
    if (tail.length > 40) tail.shift()
  }
  serverProcess.stdout.on('data', collect)
  serverProcess.stderr.on('data', collect)

  serverProcess.on('exit', (code, signal) => {
    serverProcess = null
    if (quitting) return
    dialog.showErrorBox(
      '本地服务已退出',
      `退出码 ${code ?? signal}\n\n${tail.join('').slice(-2000)}`,
    )
    app.quit()
  })

  try {
    await waitForServer(port, STARTUP_TIMEOUT_MS)
  } catch (error) {
    dialog.showErrorBox('启动失败', `${error.message}\n\n${tail.join('').slice(-2000)}`)
    throw error
  }

  return `http://127.0.0.1:${port}`
}

async function createWindow() {
  if (!serverUrl) serverUrl = await startServer()
  console.log('[desktop] server ready:', serverUrl)

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    title: APP_TITLE,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0a081a' : '#f9fafb',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  })

  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  // 站外链接交给系统浏览器，窗口内只留本机页面
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url) && !url.startsWith(serverUrl)) shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(serverUrl)) return
    event.preventDefault()
    if (/^https?:/i.test(url)) shell.openExternal(url)
  })

  mainWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
    console.error('[desktop] did-fail-load', code, description, url)
  })
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[desktop] renderer gone', details)
  })

  await mainWindow.loadURL(serverUrl)
  console.log('[desktop] window loaded:', mainWindow.webContents.getURL())
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.whenReady().then(async () => {
    app.setName(APP_TITLE)
    try {
      await createWindow()
    } catch {
      app.quit()
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    quitting = true
    if (serverProcess) serverProcess.kill()
  })
}
