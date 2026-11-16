// pdf.js 的 worker 必须作为静态文件提供：打包器不会处理它。
// 从 node_modules 复制到 public/，predev / prebuild / pretest 各跑一次，保证版本一致。
import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const from = join(root, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs')
const to = join(root, 'public/pdf.worker.min.mjs')

await mkdir(dirname(to), { recursive: true })
await copyFile(from, to)
console.log('pdf worker ->', to)
