// 把文件变成「可阅读的正文」（不是发给模型的上下文）。
// 和 extract-text.js 的区别：
//   1. 不按 6 万字截断，阅读场景需要完整原文（仍有 30 万字上限防爆内存）
//   2. html / docx 尽量保留标题与段落结构，渲染出来才像文档而不是一坨文字
// 全部在浏览器本地完成，文件不会离开这台机器。

import { extractFile, extOf, kindOf, ExtractError, MAX_BYTES } from './extract-text'

// 单份文档可读字数上限：再长就不适合放在对话流里滚动阅读了
export const DOC_MAX_CHARS = 300000

const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'CANVAS',
  'NAV', 'FOOTER', 'HEAD', 'FORM', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA',
])
const HEADINGS = { H1: '# ', H2: '## ', H3: '### ', H4: '#### ', H5: '##### ', H6: '###### ' }
const BLOCKS = new Set([
  'P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'ASIDE', 'TABLE', 'TR',
  'UL', 'OL', 'DL', 'DT', 'DD', 'FIGURE', 'FIGCAPTION', 'HR',
])

/** html → markdown 风格的纯文本，保留标题层级、列表与段落间隔 */
export function htmlToReadingText(html) {
  const raw = String(html || '')
  if (typeof DOMParser === 'undefined') {
    return raw.replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').trim()
  }
  const doc = new DOMParser().parseFromString(raw, 'text/html')
  const out = []
  const push = s => {
    const t = String(s).replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim()
    if (t) out.push(t)
  }
  const gap = () => {
    if (out.length > 0 && out[out.length - 1] !== '') out.push('')
  }
  const flat = el => String(el.textContent || '').replace(/\s+/g, ' ').trim()
  const hasBlockChild = el => Array.from(el.children || []).some(c =>
    BLOCKS.has(c.tagName) || HEADINGS[c.tagName] || c.tagName === 'LI' || c.tagName === 'PRE')

  function walk(el) {
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType !== 1) continue
      const tag = node.tagName
      if (SKIP_TAGS.has(tag)) continue
      if (tag === 'BR') { gap(); continue }
      if (HEADINGS[tag]) {
        gap(); push(HEADINGS[tag] + flat(node)); gap()
        continue
      }
      if (tag === 'LI') {
        const depth = Math.max(0, ancestorDepth(node, el))
        gap(); push('  '.repeat(depth) + '- ' + flat(node))
        continue
      }
      if (tag === 'PRE') {
        gap()
        out.push('```')
        out.push(String(node.textContent || '').replace(/\s+$/, ''))
        out.push('```')
        gap()
        continue
      }
      if (tag === 'BLOCKQUOTE') {
        gap()
        const lines = String(node.textContent || '').split(/\n+/).map(l => l.trim()).filter(Boolean)
        for (const line of lines) push('> ' + line)
        gap()
        continue
      }
      if (BLOCKS.has(tag)) {
        if (hasBlockChild(node)) {
          gap(); walk(node); gap()
        } else {
          const t = flat(node)
          if (t) { gap(); push(t); gap() }
        }
        continue
      }
      walk(node)
    }
  }

  walk(doc.body || doc.documentElement)
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

function ancestorDepth(node, root) {
  let d = 0
  let p = node.parentElement
  while (p && p !== root) {
    if (p.tagName === 'UL' || p.tagName === 'OL') d++
    p = p.parentElement
  }
  return Math.min(d, 3)
}

/** pdf 每页之间插一条分隔线，方便在长文里找回位置 */
function withPageBreaks(text, pages) {
  const parts = String(text || '').split(/\n{2,}/).map(s => s.trim()).filter(Boolean)
  if (pages <= 1 || parts.length <= pages) return String(text || '').trim()
  const per = Math.ceil(parts.length / pages)
  const out = []
  for (let i = 0; i < parts.length; i += per) {
    out.push(parts.slice(i, i + per).join('\n\n'))
  }
  return out.join('\n\n---\n\n')
}

/**
 * 解析成阅读用正文。
 * 返回 { text, chars, truncated, pages, warning, format }
 */
export async function extractDocument(file, onProgress = () => {}) {
  if (!file) throw new ExtractError('没有选中文件')
  if (file.size > MAX_BYTES) {
    throw new ExtractError(`文件有点大（${(file.size / 1024 / 1024).toFixed(1)}MB），先拆成 20MB 以内再试。`)
  }
  const kind = kindOf(file)
  const ext = extOf(file.name)
  let text = ''
  let pages = 0
  let warning = ''

  if (kind === 'text') {
    const res = await extractFile(file, onProgress)
    text = res.text
    if (ext === 'html' || ext === 'htm') {
      text = htmlToReadingText(text)
    }
  } else if (kind === 'docx') {
    const mod = await import('mammoth/mammoth.browser.js')
    const mammoth = mod.default || mod
    const result = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() })
    text = htmlToReadingText(result.value || '')
    const notes = (result.messages || []).filter(m => m.type === 'warning').length
    if (notes) warning = `文档里有 ${notes} 处格式无法转换，已按文字读取。`
  } else if (kind === 'pdf') {
    const res = await extractFile(file, onProgress)
    pages = res.pages || 0
    text = withPageBreaks(res.text, pages)
    warning = res.warning || ''
  } else if (kind === 'doc-legacy') {
    throw new ExtractError('旧版 .doc 读不了，用 Word 另存为 .docx 再打开。')
  } else {
    throw new ExtractError(`阅读模式暂不支持 .${ext || '该'} 格式，可用 txt / md / docx / pdf / html。`)
  }

  const clean = String(text || '').replace(/\r\n?/g, '\n').trim()
  if (!clean) throw new ExtractError(warning || '没从文件里读到文字。')
  const truncated = clean.length > DOC_MAX_CHARS
  return {
    text: truncated ? clean.slice(0, DOC_MAX_CHARS) : clean,
    chars: clean.length,
    truncated,
    pages,
    warning,
    format: ext || kind,
  }
}
