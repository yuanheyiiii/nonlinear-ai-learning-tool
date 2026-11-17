// 把用户选的文件变成纯文本。全过程都在浏览器里，文件不会离开这台机器。
// 重解析器（pdf.js / mammoth / tesseract）都在用到时才动态 import，首屏不背它们的体积。

const TEXT_EXT = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'js', 'jsx', 'ts', 'tsx',
  'py', 'java', 'c', 'h', 'cpp', 'hpp', 'go', 'rs', 'rb', 'php',
  'html', 'htm', 'css', 'scss', 'xml', 'yaml', 'yml', 'toml', 'ini', 'log', 'sql', 'sh', 'bash',
])
const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'bmp'])

// 单份文件最多带这么多字进对话：再多模型也吃不消，也烧钱
export const MAX_CHARS = 60000
// 单个文件大小上限，纯文本读 20MB 已经足够
export const MAX_BYTES = 20 * 1024 * 1024

export class ExtractError extends Error {}

export function extOf(name) {
  const parts = String(name || '').toLowerCase().split('.')
  return parts.length > 1 ? parts.pop() : ''
}

export function kindOf(file) {
  const ext = extOf(file?.name)
  if (TEXT_EXT.has(ext)) return 'text'
  if (ext === 'docx') return 'docx'
  if (ext === 'doc') return 'doc-legacy'
  if (ext === 'pdf') return 'pdf'
  if (IMAGE_EXT.has(ext)) return 'image'
  return 'unknown'
}

function clampText(raw, limit = MAX_CHARS) {
  const text = String(raw || '').replace(/\r\n?/g, '\n').trim()
  if (text.length <= limit) return { text, truncated: false }
  return { text: text.slice(0, limit), truncated: true }
}

async function readPlain(file) {
  const buf = await file.arrayBuffer()
  let text = new TextDecoder('utf-8').decode(buf)
  // GBK 存的中文 txt 按 UTF-8 读会碎成一堆 U+FFFD，退回 GBK 再试一次
  const bad = (text.match(/\uFFFD/g) || []).length
  if (bad > 0 && bad > text.length / 200) {
    try {
      text = new TextDecoder('gbk').decode(buf)
    } catch {}
  }
  return { text, pages: 0 }
}

async function readDocx(file) {
  const mod = await import('mammoth/mammoth.browser.js')
  const mammoth = mod.default || mod
  const arrayBuffer = await file.arrayBuffer()
  const result = await mammoth.extractRawText({ arrayBuffer })
  const notes = (result.messages || []).filter(m => m.type === 'warning').length
  return { text: result.value || '', pages: 0, warning: notes ? `文档里有 ${notes} 处格式无法转换，已按纯文本读取。` : '' }
}

async function readPdf(file, onProgress) {
  const pdfjs = await import('pdfjs-dist/build/pdf.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
  const data = new Uint8Array(await file.arrayBuffer())
  const task = pdfjs.getDocument({ data, isEvalSupported: false })
  const doc = await task.promise
  const parts = []
  for (let i = 1; i <= doc.numPages; i++) {
    onProgress({ stage: 'pdf', done: i - 1, total: doc.numPages })
    const page = await doc.getPage(i)
    const content = await page.getTextContent()
    const line = content.items.map(it => (it.str || '') + (it.hasEOL ? '\n' : '')).join('')
    if (line.trim()) parts.push(line.trim())
    page.cleanup()
  }
  onProgress({ stage: 'pdf', done: doc.numPages, total: doc.numPages })
  await task.destroy()
  const text = parts.join('\n\n')
  const warning = text.trim() ? '' : '这个 PDF 没有可提取的文字，可能是扫描件，换图片模式识别试试。'
  return { text, pages: doc.numPages, warning }
}

async function readImage(file, onProgress) {
  const { createWorker } = await import('tesseract.js')
  let worker = null
  try {
    onProgress({ stage: 'ocr', label: '正在加载识别引擎…', progress: 0 })
    worker = await createWorker('chi_sim+eng', 1, {
      logger: m => {
        if (m.status === 'loading tesseract core' || m.status === 'loading language traineddata') {
          onProgress({ stage: 'ocr', label: '正在下载识别语言包（首次较慢）…', progress: Math.round((m.progress || 0) * 40) })
        } else if (m.status === 'recognizing text') {
          onProgress({ stage: 'ocr', label: '正在识别图片里的文字…', progress: 40 + Math.round((m.progress || 0) * 60) })
        }
      },
    })
    const { data } = await worker.recognize(file)
    return { text: data.text || '', pages: 1, warning: data.text?.trim() ? '' : '这张图片里没识别到文字，换个清晰点的截图试试。' }
  } catch {
    throw new ExtractError('图片识别没跑起来：首次使用要联网下载识别语言包（约 30MB），检查网络后重试；实在不行就把图片转成 PDF 或复制文字贴进来。')
  } finally {
    if (worker) { try { await worker.terminate() } catch {} }
  }
}

// 返回 { text, truncated, pages, warning }
export async function extractFile(file, onProgress = () => {}, options = {}) {
  const limit = Number.isFinite(options.limit) && options.limit > 0 ? options.limit : MAX_CHARS
  if (!file) throw new ExtractError('没有选中文件')
  if (file.size > MAX_BYTES) {
    throw new ExtractError(`文件有点大（${(file.size / 1024 / 1024).toFixed(1)}MB），先拆成 20MB 以内再试。`)
  }
  const kind = kindOf(file)
  let raw
  if (kind === 'text') raw = await readPlain(file)
  else if (kind === 'docx') raw = await readDocx(file)
  else if (kind === 'pdf') raw = await readPdf(file, onProgress)
  else if (kind === 'image') raw = await readImage(file, onProgress)
  else if (kind === 'doc-legacy') throw new ExtractError('旧版 .doc 读不了，用 Word 另存为 .docx 再传。')
  else throw new ExtractError(`暂不支持 .${extOf(file.name) || '该'} 格式，试试 txt / md / pdf / docx / 图片。`)

  const { text, truncated } = clampText(raw.text, limit)
  if (!text) throw new ExtractError(raw.warning || '没从文件里读到文字。')
  return { text, truncated, pages: raw.pages || 0, warning: raw.warning || '' }
}
