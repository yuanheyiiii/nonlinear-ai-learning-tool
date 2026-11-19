// 把 nonlinear 的 standalone 产物整理成桌面版可直接运行的目录：
// resources/app/{server.js, .next/static, public, node_modules}
import { cp, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const desktopDir = path.dirname(scriptDir)
const sourceDir = path.join(desktopDir, '..', 'nonlinear')
const targetDir = path.join(desktopDir, 'resources', 'app')

console.log('[1/4] 构建 Next standalone 产物…')
execFileSync('npm', ['run', 'build'], {
  cwd: sourceDir,
  stdio: 'inherit',
  // Windows 上 npm 是 npm.cmd，必须借 shell 才能调起
  shell: process.platform === 'win32',
  env: {
    ...process.env,
    BUILD_STANDALONE: '1',
    NEXT_TELEMETRY_DISABLED: '1',
  },
})

console.log('[2/4] 清空旧资源…')
await rm(targetDir, { recursive: true, force: true })

console.log('[3/4] 复制 server.js 与依赖…')
await cp(path.join(sourceDir, '.next', 'standalone'), targetDir, { recursive: true })

console.log('[4/4] 复制静态资源…')
await cp(path.join(sourceDir, '.next', 'static'), path.join(targetDir, '.next', 'static'), {
  recursive: true,
})
await cp(path.join(sourceDir, 'public'), path.join(targetDir, 'public'), { recursive: true })

console.log('完成：', targetDir)
