'use client'

import { useState, useRef, useEffect, useMemo } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'

// 本地存档键名与版本；结构不兼容时递增版本即可让旧存档自然失效
const STORAGE_KEY = 'nonlinear-outline-v1'
const STORAGE_VERSION = 1

// 侧边栏宽度约束：太窄放不下树形缩进，太宽会把对话区挤没
const SIDEBAR_DEFAULT = 280

// 提问框高度：0 表示纯自动（从一行起步），手动拖过就记住像素值
const INPUT_HEIGHT_KEY = 'nonlinear-input-height-v1'
const INPUT_MIN_H = 36
const INPUT_MAX_H = 240
const SIDEBAR_MIN = 200
const SIDEBAR_MAX = 560
const SIDEBAR_COLLAPSED = 32

// 快捷提问：提示词库存在本地，所有窗口共用一份；模板里的占位发送时换成当前节点名
const ACCEPT_DOC = '.txt,.md,.markdown,.docx,.pdf,.html,.htm'
const ACCEPT_FILES = '.txt,.md,.markdown,.csv,.tsv,.json,.js,.jsx,.ts,.tsx,.py,.java,.c,.h,.cpp,.hpp,.go,.rs,.rb,.php,.html,.htm,.css,.scss,.xml,.yaml,.yml,.toml,.ini,.log,.sql,.sh,.bash,.pdf,.docx,.png,.jpg,.jpeg,.webp,.bmp'

const PROMPT_STORAGE_KEY = 'nonlinear-prompts-v1'
// 主题偏好单独存放：不写进大纲存档，换存档也不影响外观
const THEME_STORAGE_KEY = 'nonlinear-theme-v1'
const PROMPT_NODE_TOKEN = '{{节点}}'
const PROMPT_TITLE_MAX = 8
const PROMPT_TEMPLATE_MAX = 300
const PROMPT_LIMIT = 24
const DEFAULT_PROMPTS = [
  { id: 'p-default-what', title: '是什么', template: '{{节点}}是什么？' },
  { id: 'p-default-why', title: '为什么重要', template: '{{节点}}为什么重要？' },
  { id: 'p-default-example', title: '举个例子', template: '举个具体例子说明{{节点}}。' },
  { id: 'p-default-confuse', title: '容易混淆', template: '{{节点}}容易和什么混淆？怎么区分？' },
]

/** 把模板里的占位换成分在用的节点名；没有节点名就返回空串，调用方据此跳过发送 */
function renderPrompt(template, nodeName) {
  const name = (nodeName || '').trim()
  if (!name) return ''
  return String(template).split(PROMPT_NODE_TOKEN).join(name).split('{{name}}').join(name)
}

/** 预览用：把模板切成普通文字与占位积木两段 */
function promptSegments(template) {
  const segs = []
  String(template || '').split(PROMPT_NODE_TOKEN).forEach((part, i) => {
    if (i > 0) segs.push({ token: true })
    if (part) segs.push({ text: part })
  })
  return segs
}

/** 读取存档里的提示词库；结构不对就返回 null，交给调用方用默认值兜底 */
function normalizePrompts(raw) {
  if (!Array.isArray(raw)) return null
  const seen = new Set()
  const list = []
  for (const item of raw) {
    if (!item || typeof item.title !== 'string' || typeof item.template !== 'string') continue
    const title = item.title.trim().slice(0, PROMPT_TITLE_MAX)
    const template = item.template.slice(0, PROMPT_TEMPLATE_MAX)
    if (!title || !template.trim()) continue
    let id = typeof item.id === 'string' && item.id ? item.id : 'p-' + list.length
    while (seen.has(id)) id = id + '-1'
    seen.add(id)
    list.push({ id, title, template })
    if (list.length >= PROMPT_LIMIT) break
  }
  return list
}

/* ============================================================
   全局样式（Markdown 渲染 + 划词高亮）
   ============================================================ */
const GLOBAL_CSS = `
/* 主题变量：浅色为默认值，html[data-theme="dark"] 只换这一组颜色 */
:root{
  color-scheme:light;
  --bg-app:#f9fafb;--bg-card:#ffffff;--bg-muted:#f3f4f6;--bg-subtle:#fafafa;
  --border:#e5e7eb;--border-strong:#d1d5db;
  --text-strong:#111827;--text-body:#374151;--text-soft:#4b5563;--text-secondary:#6b7280;--text-muted:#9ca3af;--link:#2563eb;
  --ok-bg:#ecfdf5;--ok-border:#a7f3d0;--ok-text:#059669;
  --danger-bg:#fef2f2;--danger-border:#fecaca;--danger-text:#dc2626;
  --warn-bg:#fffbeb;--warn-border:#fde68a;--warn-text:#b45309;--warn-strong:#92400e;
  --accent-bg:#eff6ff;--accent-border:#bfdbfe;--accent-text:#1d4ed8;
  --purple-bg:#f5f3ff;--purple-border:#ede9fe;--purple-text:#6d28d9;
}
html[data-theme="dark"]{
  color-scheme:dark;
  /* 底色取自参考图的深蓝紫近黑；文字统一偏白，保证小字也看得清 */
  --bg-app:#0a081a;--bg-card:#131024;--bg-muted:#1b1730;--bg-subtle:#0f0c1f;
  --border:#2b2740;--border-strong:#3d3856;
  --text-strong:#ffffff;--text-body:#f5f3fc;--text-soft:#eae6f8;--text-secondary:#ded9ee;--text-muted:#cdc9de;--link:#9fdcff;
  --ok-bg:#10281f;--ok-border:#1e4d3a;--ok-text:#7ff0c4;
  --danger-bg:#3a1620;--danger-border:#6b2436;--danger-text:#ffb3c0;
  --warn-bg:#2e2512;--warn-border:#5c4a1d;--warn-text:#ffd479;--warn-strong:#ffe3a3;
  --accent-bg:#1b2440;--accent-border:#2f3f6b;--accent-text:#bfdbfe;
  --purple-bg:#241b3f;--purple-border:#3d2f63;--purple-text:#d8ccff;
}
body{background:var(--bg-app)}
input::placeholder,textarea::placeholder{color:var(--text-muted);opacity:1}
.sidebar-resizer:hover{background-color:#dbeafe !important}
.markdown-body{font-size:13px;line-height:1.75;color:var(--text-strong);word-break:break-word}
.doc-reader .markdown-body{font-size:14.5px;line-height:1.95}
.doc-reader .markdown-body p{margin:0 0 14px}
.doc-reader .markdown-body h1{font-size:22px;margin:4px 0 14px}
.doc-reader .markdown-body h2{font-size:18px;margin:22px 0 10px}
.doc-reader .markdown-body h3{font-size:15.5px;margin:18px 0 8px}
.doc-reader .markdown-body li{margin:4px 0}
.markdown-body>*:first-child{margin-top:0}
.markdown-body>*:last-child{margin-bottom:0}
.markdown-body p{margin:0 0 10px}
.markdown-body h1,.markdown-body h2,.markdown-body h3,.markdown-body h4{margin:16px 0 8px;font-weight:700;line-height:1.35}
.markdown-body h1{font-size:19px}
.markdown-body h2{font-size:17px;border-bottom:1px solid var(--border);padding-bottom:4px}
.markdown-body h3{font-size:15px}
.markdown-body h4{font-size:14px}
.markdown-body ul,.markdown-body ol{margin:8px 0;padding-left:22px}
.markdown-body li{margin:4px 0}
.markdown-body li>ul,.markdown-body li>ol{margin:2px 0}
.markdown-body strong{font-weight:700;color:var(--text-strong)}
.markdown-body em{font-style:italic}
.markdown-body hr{border:none;border-top:1px solid var(--border);margin:14px 0}
.markdown-body blockquote{margin:10px 0;padding:6px 12px;border-left:3px solid var(--border-strong);background:var(--bg-app);color:var(--text-soft)}
.markdown-body code{background:var(--bg-muted);padding:2px 5px;border-radius:4px;font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.markdown-body pre{background:#0f172a;color:#e5e7eb;padding:12px;border-radius:8px;overflow:auto;margin:10px 0}
.markdown-body pre code{background:transparent;color:inherit;padding:0;font-size:12px}
.markdown-body table{border-collapse:collapse;margin:10px 0;font-size:12px;display:block;overflow:auto;max-width:100%}
.markdown-body th,.markdown-body td{border:1px solid var(--border);padding:6px 10px;text-align:left}
.markdown-body th{background:var(--bg-app);font-weight:600}
.markdown-body a{color:var(--link);text-decoration:underline}
/* 公式：KaTeX 输出 HTML，长公式在气泡内横向滚动，不撑破布局 */
.markdown-body .katex{font-size:1.05em}
.markdown-body .katex-display{margin:10px 0;overflow-x:auto;overflow-y:hidden;padding:2px 1px}
.markdown-body .katex-display>.katex{display:block}
.markdown-body .katex-error{color:var(--danger-text);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
.hl-term{background:#fef08a;color:#92400e;padding:1px 0;border-radius:0;cursor:pointer;font-weight:600}
.hl-term:hover{filter:brightness(0.94)}
.hl-term[data-color="blue"]{background:#bfdbfe;color:#1e3a8a}
.hl-term[data-color="pink"]{background:#fbcfe8;color:#9d174d}
.hl-term[data-color="green"]{background:#bbf7d0;color:#14532d}
.input-grip{background:var(--border-strong);transition:background .12s ease}
[data-testid="input-resize"]:hover .input-grip{background:var(--text-muted)}
[data-testid="input-resize"]:active .input-grip{background:#2563eb}
.outline-more{opacity:0;transition:opacity .12s ease}
.outline-row:hover .outline-more,.outline-more:focus-visible{opacity:.75}
.outline-more:hover{opacity:1!important;background:var(--border)}
@media (hover:none){.outline-more{opacity:.5}}
.msg-action{border:none;background:transparent;color:var(--text-secondary);font-size:11px;line-height:1;padding:4px 5px;border-radius:5px;cursor:pointer;white-space:nowrap}
.msg-action:hover{background:var(--bg-muted);color:var(--text-body)}
.msg-action[data-danger="1"]:hover{background:var(--danger-bg);color:var(--danger-text)}
`

/* 系统提示词（想改 AI 人设就改这里） */
const SYSTEM_PROMPT = `你是"非线性 AI 学习工具"的内置导师，基于 DeepSeek 大模型。

回答要求：
1. 先给结论或核心判断，再展开分析；
2. 默认充分详尽——除非用户明确要求"简短/一句话"，否则主动解释背景、机制、取舍与边界；
3. 结构清晰：复杂问题用分点、小标题、表格或类比辅助理解，但不死套模板；
4. 技术概念讲清"是什么—为什么—怎么用—和其他方案差异"；
5. 举例具体、可感知，适当做通俗类比；
6. 承认不确定性：资料不足时说明"这取决于…"，不编造引用；
7. 代码、命令、数据格式用对应代码块包裹；
8. 保持中立专业，不输出空洞套话。

【重要】必须使用 Markdown 格式输出：用 ## / ### 做标题，- 做列表，**加粗**标注关键术语，需要对比时用表格。
用户用中文提问就用中文回答，用英文就用英文回答。`

const SEARCH_PAGE_SIZE = 20

// 模型服务商预设：全部走 OpenAI 兼容协议（/chat/completions + SSE）
const PROVIDERS = [
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', keyHint: 'sk- 开头' },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', keyHint: 'sk- 开头' },
  { id: 'moonshot', label: 'Kimi（Moonshot）', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k', keyHint: 'sk- 开头' },
  { id: 'zhipu', label: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash', keyHint: '平台生成的 Key' },
  { id: 'qwen', label: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', keyHint: 'sk- 开头' },
  { id: 'ollama', label: 'Ollama（本地）', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1', keyHint: '本地通常留空' },
  { id: 'custom', label: '自定义（OpenAI 兼容）', baseUrl: '', model: '', keyHint: '按服务商要求填写' },
]

const LLM_CONFIG_KEY = 'nonlinear_llm_config_v1'
const DEFAULT_LLM_CONFIG = { provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' }

// 支持图片输入的模型：名字里带这些标记就按多模态处理（大小写不敏感）
const VISION_MODEL_RE = /(gpt-4o|gpt-4\.1|gpt-5|claude-3|claude-4|gemini|qwen.{0,6}vl|qvq|glm-4(\.\d)?v|llava|minicpm-v|internvl|doubao.{0,6}vision|step-1v|yi-vision)/i

function modelSupportsVision(model) {
  return VISION_MODEL_RE.test(String(model || ''))
}

function providerPreset(id) {
  return PROVIDERS.find(p => p.id === id) || null
}

// 读取旧配置时容错：字段缺失/类型不对都回落到默认值
function normalizeLlmConfig(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const provider = providerPreset(input.provider) ? input.provider : 'deepseek'
  const preset = providerPreset(provider)
  const baseUrl = typeof input.baseUrl === 'string' && input.baseUrl.trim() ? input.baseUrl.trim() : (preset?.baseUrl || '')
  const model = typeof input.model === 'string' && input.model.trim() ? input.model.trim() : (preset?.model || '')
  return { provider, baseUrl, model }
}

/* ============================================================
   工具函数（模块级）
   ============================================================ */
function displayPathName(name) {
  const clean = plainName(name).replace(/^[\p{Extended_Pictographic}\uFE0F\s]+/u, '')
  return clean || plainName(name)
}

function plainName(name) {
  return String(name || '').replace('✨ ', '').trim()
}

// 把 React children 递归拍平成纯文本
function nodeToText(node) {
  if (node == null || node === false || node === true) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeToText).join('')
  if (node.props && node.props.children !== undefined) return nodeToText(node.props.children)
  return ''
}

// 划词高亮：在渲染树上切分文本节点，而不是往 Markdown 源文本里插 **。
// 直接插 ** 会踩 CommonMark 的 flanking 规则：标点/箭头紧邻时 ** 不构成强调，
// 于是正文里残留字面 **，而上下文恰好合法的其他出现处反而被渲染成高亮。
const HIGHLIGHT_SKIP_TAGS = new Set(['code', 'pre', 'script', 'style'])

// 只切出「被标记的那一处」：marks = [{ text, index }]，index 是该词在本条消息
// 可见文本里的序号；index 为 null 时退化为标记全部出现（兼容旧存档）。
function splitTextByTerms(value, terms, counters, plan, allowWrap) {
  let parts = [{ type: 'text', value }]
  for (const term of terms) {
    const next = []
    for (const part of parts) {
      if (part.type !== 'text') { next.push(part); continue }
      let rest = part.value
      let idx = rest.indexOf(term)
      while (idx !== -1) {
        if (idx > 0) next.push({ type: 'text', value: rest.slice(0, idx) })
        const seen = counters.get(term) || 0
        counters.set(term, seen + 1)
        const want = plan.get(term)
        const mark = want && (want.all ? { text: term } : want.byIndex.get(seen))
        const props = { 'data-term': term }
        if (mark) {
          props['data-label'] = mark.label || term
          props['data-color'] = mark.color || 'yellow'
          if (mark.groupId) props['data-hid'] = mark.groupId
          if (typeof mark.index === 'number') {
            props['data-idx'] = String(mark.index)
            if (mark.msgId) props['data-mid'] = mark.msgId
            if (mark.nodeId) props['data-nid'] = mark.nodeId
          }
        }
        next.push(allowWrap && mark ? {
          type: 'element',
          tagName: 'span',
          properties: props,
          children: [{ type: 'text', value: term }],
        } : { type: 'text', value: term })
        rest = rest.slice(idx + term.length)
        idx = rest.indexOf(term)
      }
      if (rest) next.push({ type: 'text', value: rest })
    }
    parts = next
  }
  return parts
}

function rehypeHighlightTerms(options) {
  const marks = ((options && options.marks) || []).filter(m => m && m.text)
  if (marks.length === 0) return () => {}
  const plan = new Map()
  for (const m of marks) {
    let entry = plan.get(m.text)
    if (!entry) { entry = { all: false, byIndex: new Map() }; plan.set(m.text, entry) }
    if (typeof m.index === 'number') entry.byIndex.set(m.index, m)
    else entry.all = true
  }
  const terms = [...plan.keys()].sort((a, b) => b.length - a.length)
  const counters = new Map()

  return (tree) => {
    const walk = (node, allowWrap) => {
      if (!node.children) return
      const cls = node.properties && Array.isArray(node.properties.className) ? node.properties.className.join(' ') : ''
      const skip = (node.tagName && HIGHLIGHT_SKIP_TAGS.has(node.tagName)) || /(^|\s)(math|katex)/.test(cls)
      const childWrap = allowWrap && !skip
      const next = []
      for (const child of node.children) {
        if (child.type === 'text') next.push(...splitTextByTerms(child.value, terms, counters, plan, childWrap))
        else {
          walk(child, childWrap)
          next.push(child)
        }
      }
      node.children = next
    }
    walk(tree, true)
  }
}

const HIGHLIGHT_COLORS = {
  yellow: { bg: '#fef08a', border: '#f59e0b', label: '黄' },
  blue: { bg: '#bfdbfe', border: '#3b82f6', label: '蓝' },
  pink: { bg: '#fbcfe8', border: '#ec4899', label: '粉' },
  green: { bg: '#bbf7d0', border: '#22c55e', label: '绿' },
}

// 两条高亮记录是否是同一处：新记录按分组（一次划词可能切成多段），
// 旧记录按 (消息, 节点, 序号) 一对一，最老的按词。
function sameHighlight(a, b) {
  if (!a || !b) return false
  const at = a.display || a.text
  const bt = b.display || b.text
  if (at !== bt) return false
  if (b.groupId) return a.groupId === b.groupId
  if (b.msgId != null) {
    return a.msgId === b.msgId && a.nodeId === b.nodeId && a.index === b.index && a.text === b.text
  }
  return a.msgId == null
}

// 一次划词可能跨越多个文本节点（粗体、行内代码、换行），按节点切成若干片段，
// 每段记录它在整条消息里的出现序号。这样不限字数，也不必整段落在同一个节点里。
function resolveSelectionCtx(range) {
  try {
    const startNode = range.startContainer
    const startEl = startNode.nodeType === 1 ? startNode : startNode.parentElement
    const host = startEl && startEl.closest('[data-msg-id]')
    if (!host) return null
    const full = host.textContent || ''
    const pre = document.createRange()
    pre.setStart(host, 0)
    pre.setEnd(range.startContainer, range.startOffset)
    const rawSel = range.toString()
    const total = rawSel.length
    if (total <= 0) return null
    const base = pre.toString().length
    const startAbs = base + (total - rawSel.trimStart().length)
    const endAbs = base + total - (total - rawSel.trimEnd().length)

    const fragments = []
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT)
    let node
    let offset = 0
    while ((node = walker.nextNode())) {
      const len = node.data.length
      const nodeStart = offset
      offset += len
      const from = Math.max(nodeStart, startAbs)
      const to = Math.min(nodeStart + len, endAbs)
      if (from >= to) continue
      const piece = node.data.slice(from - nodeStart, to - nodeStart)
      if (!piece.trim()) continue
      const before = full.slice(0, from)
      fragments.push({ text: piece, index: before.split(piece).length - 1 })
    }
    if (fragments.length === 0) return null
    return {
      msgId: host.getAttribute('data-msg-id'),
      nodeId: host.getAttribute('data-node-id'),
      fragments,
    }
  } catch (err) {
    return null
  }
}

// 递归：在某个节点下追加消息
function appendMessages(nodes, nodeId, msgs) {
  return nodes.map(n => {
    let next = n
    if (n.id === nodeId) next = { ...n, messages: [...n.messages, ...msgs] }
    if (n.children && n.children.length > 0) {
      next = { ...next, children: appendMessages(n.children, nodeId, msgs) }
    }
    return next
  })
}

// 递归：更新某个节点里某条消息（流式追加文本用）
function updateNodeMessage(nodes, nodeId, msgId, updater) {
  return nodes.map(n => {
    let next = n
    if (n.id === nodeId) {
      next = { ...n, messages: n.messages.map(m => (m.id === msgId ? updater(m) : m)) }
    }
    if (n.children && n.children.length > 0) {
      next = { ...next, children: updateNodeMessage(n.children, nodeId, msgId, updater) }
    }
    return next
  })
}

// 递归：按序号改/删某条消息。旧存档里的消息可能没有 id，单条操作靠位置更稳
function updateNodeMessageAt(nodes, nodeId, index, updater) {
  return nodes.map(n => {
    let next = n
    if (n.id === nodeId) {
      next = {
        ...n,
        messages: updater
          ? n.messages.map((m, i) => (i === index ? updater(m) : m))
          : n.messages.filter((_, i) => i !== index),
      }
    }
    if (n.children && n.children.length > 0) {
      next = { ...next, children: updateNodeMessageAt(n.children, nodeId, index, updater) }
    }
    return next
  })
}

function removeNodeMessageAt(nodes, nodeId, index) {
  return updateNodeMessageAt(nodes, nodeId, index, null)
}

// 复制到剪贴板：优先用 navigator.clipboard，失败时退回临时 textarea
async function copyTextToClipboard(text) {
  const value = String(text || '')
  if (!value) return false
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {}
  try {
    const ta = document.createElement('textarea')
    ta.value = value
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.left = '-9999px'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

// 递归查找节点 messages
function findMessages(nodes, id) {
  if (!id) return []
  for (const n of nodes) {
    if (n.id === id) return n.messages
    if (n.children && n.children.length > 0) {
      const f = findMessages(n.children, id)
      // 注意：空数组也是真值，必须按长度判断，否则遇到第一个带子节点的节点就提前返回
      if (f.length > 0) return f
    }
  }
  return []
}

function findNodeName(nodes, id) {
  if (!id) return ''
  for (const n of nodes) {
    if (n.id === id) return n.name
    if (n.children && n.children.length > 0) {
      const f = findNodeName(n.children, id)
      if (f) return f
    }
  }
  return ''
}

function findNodeById(nodes, id) {
  for (const n of nodes) {
    if (n.id === id) return n
    if (n.children && n.children.length > 0) {
      const f = findNodeById(n.children, id)
      if (f) return f
    }
  }
  return null
}

// 收集一棵子树里所有节点 id：删除节点时标签、分屏要跟着整枝一起关
function collectSubtreeIds(node, acc = []) {
  if (!node) return acc
  acc.push(node.id)
  for (const child of node.children || []) collectSubtreeIds(child, acc)
  return acc
}

// 搜索结果片段：截取命中词前后一小段，压掉换行
function makeSnippet(text, kw) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim()
  if (!raw) return ''
  const idx = raw.toLowerCase().indexOf(kw.toLowerCase())
  if (idx < 0) return raw.slice(0, 60)
  const start = Math.max(0, idx - 16)
  const end = Math.min(raw.length, idx + kw.length + 38)
  return (start > 0 ? '…' : '') + raw.slice(start, end) + (end < raw.length ? '…' : '')
}

// 大纲搜索：同时匹配节点名称与聊天记录，结果保留层级路径便于区分同名节点
function searchOutline(nodes, query, limit = 80) {
  const kw = String(query || '').trim().toLowerCase()
  if (!kw) return []
  const results = []
  function walk(ns, path) {
    for (const n of ns) {
      if (results.length >= limit) return
      const name = plainName(n.name)
      const nodePath = [...path, name]
      if (name.toLowerCase().includes(kw)) {
        results.push({ key: 'n-' + n.id, type: 'node', nodeId: n.id, msgId: null, role: null, path: nodePath, snippet: '' })
      }
      for (let mi = 0; mi < (n.messages || []).length; mi++) {
        if (results.length >= limit) return
        const m = n.messages[mi]
        const text = String(m.text || '')
        if (text.toLowerCase().includes(kw)) {
          // 老消息没有 id：用节点内下标兜底，渲染端使用同一规则
          const msgId = m.id || ('i' + mi)
          results.push({ key: 'm-' + n.id + '-' + msgId + '-' + results.length, type: 'message', nodeId: n.id, msgId, role: m.role, path: nodePath, snippet: makeSnippet(text, kw) })
        }
      }
      if (n.children && n.children.length > 0) walk(n.children, nodePath)
    }
  }
  walk(nodes, [])
  return results
}

// 发给模型的内容：附件正文跟在提问后面，历史消息同样带正文，后续追问才接得上
/** 附件进消息与存档前的精简：丢掉原图 dataUrl，只留能持久化的字段 */
function storedAttachment(att) {
  if (!att || att.status !== 'ready') return null
  return {
    kind: att.kind || 'text',
    mode: att.mode || 'text',
    name: String(att.name || '附件'),
    text: typeof att.text === 'string' ? att.text : '',
    thumbUrl: att.thumbUrl || '',
    chars: att.chars || 0,
    pages: att.pages || 0,
    truncated: !!att.truncated,
    warning: att.warning || '',
    width: att.width || 0,
    height: att.height || 0,
  }
}

/** 只发附件不写字时补的提问；图片按「看图」还是「读文字」分别措辞 */
function defaultAttachmentAsk(att) {
  if (!att) return ''
  return att.mode === 'vision'
    ? `看看这张图《${att.name}》，说说你看到了什么，再挑重点讲讲。`
    : `读一下附件《${att.name}》，先概括要点，再讲讲可以怎么拆成学习支线。`
}

function messageContent(m) {
  const text = String(m?.text || '')
  const att = m?.attachment
  if (!att) return text
  // 原图不存档，历史里的图片消息只能作为文件名回放
  if (att.kind === 'image' && att.mode === 'vision') return `${text}\n\n【图片：${att.name}】`
  if (typeof att.text === 'string' && att.text) return `${text}\n\n【附件：${att.name}】\n${att.text}`
  return text
}

// 在渲染好的消息里找关键词第一处所在的位置：命中词可能藏在很长回答的中间
function findKeywordRect(root, keyword) {
  const kw = String(keyword || '').trim().toLowerCase()
  if (!kw) return null
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node
  while ((node = walker.nextNode())) {
    const idx = node.nodeValue.toLowerCase().indexOf(kw)
    if (idx === -1) continue
    const range = document.createRange()
    range.setStart(node, idx)
    range.setEnd(node, idx + kw.length)
    const rect = range.getBoundingClientRect()
    if (rect && rect.height > 0) return rect
  }
  return null
}

// 把一段文本按关键词切成命中/未命中片段，便于 <mark> 渲染
function splitByKeyword(text, kw) {
  const raw = String(text || '')
  const k = String(kw || '').trim()
  if (!k) return [{ text: raw, hit: false }]
  const parts = []
  const lower = raw.toLowerCase()
  const target = k.toLowerCase()
  let i = 0
  while (i < raw.length) {
    const idx = lower.indexOf(target, i)
    if (idx < 0) { parts.push({ text: raw.slice(i), hit: false }); break }
    if (idx > i) parts.push({ text: raw.slice(i, idx), hit: false })
    parts.push({ text: raw.slice(idx, idx + k.length), hit: true })
    i = idx + k.length
  }
  return parts
}

function isDescendant(nodes, ancId, maybeDescId) {
  const anc = findNodeById(nodes, ancId)
  if (!anc) return false
  function check(n) {
    if (!n.children) return false
    for (const c of n.children) {
      if (c.id === maybeDescId) return true
      if (check(c)) return true
    }
    return false
  }
  return check(anc)
}

/* 把请求错误翻译成「下一步该做什么」：只有鉴权/余额问题才提 API Key */
function explainChatError(err) {
  const status = Number(err?.status) || 0
  const raw = (err?.message || '').trim()
  const text = raw.toLowerCase()

  if (/缺少 api key/.test(text)) return '还没有配置 API Key，请到左下角「设置」里填写。'
  if (status === 401 || status === 403 || /invalid token|unauthorized|authentication|invalid api[ _-]?key|鉴权/.test(text)) {
    return 'API Key 无效或已过期，请到「设置」里重新填写。'
  }
  if (status === 402 || /insufficient|balance|quota|欠费|余额|额度|配额/.test(text)) {
    return '账户余额或额度不足，请充值后再试。'
  }
  if (status === 429 || /rate limit|too many requests|限流|频率/.test(text)) {
    return '请求太频繁被服务商限流，等几秒再试。'
  }
  if (status === 404 || /model.*(not found|不存在)|no such model/.test(text)) {
    return '接口或模型不存在，请到「设置」里核对 Base URL 与模型名。'
  }
  if (/超时|timeout|timed out/.test(text)) {
    return '等待模型响应超时，稍后重试或把问题拆短一些。'
  }
  if (!status && /failed to fetch|network|econnrefused|enotfound|fetch failed/.test(text)) {
    return '连不上服务，请检查网络，或确认接口地址可以访问。'
  }
  if (status === 400) return '请求被服务商拒绝：' + (raw || '参数不正确')
  if (status >= 500) return '服务端出错' + (raw ? `：${raw}` : '') + '，稍后重试。'
  return raw || '未知错误，请稍后重试。'
}

/* 流式读取 SSE：把 DeepSeek 增量文本一段段交给 onDelta */
async function streamChat(messages, apiKey, onDelta, config = DEFAULT_LLM_CONFIG) {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey, messages, baseUrl: config.baseUrl, model: config.model }),
  })

  if (!res.ok) {
    let msg = `请求失败 (${res.status})`
    try { const j = await res.json(); msg = j.error || msg } catch {}
    const err = new Error(msg)
    err.status = res.status
    throw err
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buf = ''

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop() || ''
    for (const line of lines) {
      const t = line.trim()
      if (!t.startsWith('data:')) continue
      const payload = t.slice(5).trim()
      if (payload === '[DONE]') return
      try {
        const json = JSON.parse(payload)
        const delta = json.choices?.[0]?.delta?.content || ''
        if (delta) onDelta(delta)
      } catch {}
    }
  }
}

/* ============================================================
   支线记忆：子节点提问时带上父节点对话，长对话先压成核心要点
   ============================================================ */
// 离当前节点越近，情境预算越大：父节点是「从哪来的」，压太狠就丢了追问的理由
const BRANCH_TIERS = [
  { maxDepth: 1, raw: 2000, digest: 700 },   // 来源段落
  { maxDepth: 2, raw: 1200, digest: 450 },   // 来源的来源
  { maxDepth: 4, raw: 800, digest: 300 },
  { maxDepth: Infinity, raw: 400, digest: 180 }, // 更早的只留轮廓
]
const BRANCH_MEMORY_MAX = 1200     // 单条压缩结果最多存这么多字，防止模型啰嗦
const BRANCH_TOTAL_LIMIT = 4000    // 整条支线记忆的总字数预算
const BRANCH_MAX_ANCESTORS = 8     // 最多回溯几层上级，再往上的只记名字
const DIGEST_INPUT_LIMIT = 4000    // 送去压缩的对话最多取多少字（超了取最近的部分）
const DIGEST_TIMEOUT_MS = 20000    // 压缩最多等多久，超时就改用本地抽取

// 单节点长对话：最近这些字直接发原文，更早的压成早期要点
const HISTORY_RECENT_CHARS = 6000
const HISTORY_RECENT_MAX_MESSAGES = 24
const HISTORY_MEMORY_LIMIT = 500   // 早期要点目标字数
const HISTORY_MEMORY_MAX = 800     // 存下来的硬上限
const HISTORY_MIN_KEEP = 4         // 无论多长，最近 4 条消息一定保留

// 单击高亮词的即时解释：短、直接、贴着上下文
const TERM_CLICK_DELAY = 240       // 等这么久没有第二下，才当成单击
const TERM_EXPLAIN_PROMPT = `【术语解释】解释用户给出的术语，用 3-5 句话，200 字以内。
要求：
1. 第一句直接给定义，不要任何开场白；
2. 再给一个具体例子或直观类比；
3. 如果给了它出现的上下文，就贴着上下文讲，不要泛泛而谈；
4. 纯文字，不要标题、不要列表、不要总结段。`

const DIGEST_PROMPT_BRANCH = `【记忆压缩】把下面这段父话题的对话压成要点，供子话题继续往下探索时参考。
要求：
1. 先说清用户在讨论什么、为什么往这个方向追问，保留他卡住或好奇的点；
2. 保留已经确认的定义、结论、公式与取舍；
3. 丢掉寒暄、重复和过程性的推导废话；
4. 用陈述句，不要「用户问 / AI 答」的格式，不要输出标题或开场白；
5. 只输出要点本身。`

const DIGEST_PROMPT = `【记忆压缩】把下面这段学习对话压成 200 字以内的核心要点，供后续子话题参考。
要求：
1. 保留已经确认的定义、结论、公式、取舍与用户关注点；
2. 丢掉寒暄、重复和过程性的推导废话；
3. 用陈述句，不要「用户问 / AI 答」的格式，不要输出标题或开场白；
4. 只输出要点本身。`

const HISTORY_DIGEST_PROMPT = `【早期讨论】把下面这个节点里较早的对话压成要点，后面会接上最近的原文继续聊。
要求：
1. 保留讨论的主题、已经确认的结论与定义、用户关心的问题和明确过的偏好；
2. 丢掉寒暄、重复和冗长的推导过程；
3. 用陈述句，不要「用户问 / AI 答」的格式，不要标题；
4. 只输出要点本身。`

// 只取已经说完的消息：加载中、出错、流式中的都不算历史
function completedTurns(node) {
  return (Array.isArray(node?.messages) ? node.messages : [])
    .filter(m => m && !m.loading && !m.error && !m.streaming && typeof m.text === 'string' && m.text.trim())
    .map(m => ({ role: m.role === 'ai' ? 'assistant' : 'user', text: m.text.trim() }))
}

// 对话指纹：条数 + 每轮长度 + 尾部文字，用来判断压缩结果是否还能用
function messagesSignature(turns) {
  let hash = 5381
  for (const t of turns) {
    const s = `${t.role}:${t.text.length}:${t.text.slice(-24)}`
    for (let i = 0; i < s.length; i++) hash = ((hash << 5) + hash + s.charCodeAt(i)) | 0
  }
  return `${turns.length}:${hash}`
}

function transcriptText(turns, limit = DIGEST_INPUT_LIMIT) {
  const out = turns.map(t => `${t.role === 'assistant' ? '导师' : '用户'}：${t.text}`).join('\n')
  if (out.length <= limit) return out
  // 太长就留最近的，开头说明前文略过
  return `（前文略）\n${out.slice(out.length - limit)}`
}

// 压缩失败时的兜底：抽每轮的问题和回答里第一个有内容的段落
function extractDigest(turns, limit = 300) {
  const parts = []
  for (const t of turns) {
    if (t.role === 'user') {
      const q = t.text.replace(/\s+/g, ' ').trim()
      if (q) parts.push(`问：${q.slice(0, 40)}`)
      continue
    }
    const para = t.text.split(/\n{2,}/)
      .map(s => s.replace(/^[#>\-*\s]+/, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim())
      .find(s => s.length > 12)
    if (para) parts.push(`答：${para.slice(0, 90)}`)
  }
  const text = parts.join('；')
  return text.length > limit * 2 ? `${text.slice(0, limit * 2)}…` : text
}

/** 摘要输入用：早期对话既保留开头（主题）也保留结尾（临界的上下文） */
function transcriptTextBalanced(turns, limit = DIGEST_INPUT_LIMIT) {
  const out = turns.map(t => `${t.role === 'assistant' ? '导师' : '用户'}：${t.text}`).join('\n')
  if (out.length <= limit) return out
  const head = Math.floor(limit * 0.55)
  const tail = limit - head
  return `${out.slice(0, head)}\n（中间略）\n${out.slice(out.length - tail)}`
}

/** 根到当前节点这条支线上，当前节点以上的所有祖先（由远到近） */
function branchAncestors(outline, nodeId) {
  const found = findNodeWithPath(outline, nodeId)
  if (!found) return { ancestors: [], pathNames: [] }
  return {
    ancestors: found.path.slice(0, -1).slice(-BRANCH_MAX_ANCESTORS),
    pathNames: found.path.map(n => plainName(n.name)),
  }
}

/**
 * 支线记忆计划（纯计算，不发请求）：
 * 由近到远给每个有对话的祖先分配预算，短的用原文、长的用压缩、超预算的只留名字。
 */
function branchTier(depth) {
  return BRANCH_TIERS.find(t => depth <= t.maxDepth) || BRANCH_TIERS[BRANCH_TIERS.length - 1]
}

function branchMemoryPlan(outline, nodeId) {
  const { ancestors, pathNames } = branchAncestors(outline, nodeId)
  const candidates = []
  // ancestors 由远到近；离当前节点越近 depth 越小（父节点 = 1）
  for (let i = 0; i < ancestors.length; i++) {
    const node = ancestors[i]
    const depth = ancestors.length - i
    const turns = completedTurns(node)
    if (turns.length === 0) continue
    const chars = turns.reduce((n, t) => n + t.text.length, 0)
    const tier = branchTier(depth)
    candidates.push({
      nodeId: node.id,
      name: plainName(node.name),
      depth,
      chars,
      turns,
      tier,
      memory: node.memory && typeof node.memory.text === 'string' ? node.memory : null,
    })
  }

  // 三轮分配：先让尽量多的祖先用原文，再给要点，实在放不下才只留名字
  const items = candidates.map(c => ({ ...c, mode: 'name-only', turns: [] }))
  const byDepth = [...candidates].sort((a, b) => a.depth - b.depth)
  let budget = BRANCH_TOTAL_LIMIT

  for (const c of byDepth) {
    if (c.chars > c.tier.raw || c.chars > budget) continue
    const item = items.find(i => i.nodeId === c.nodeId)
    budget -= c.chars
    item.mode = 'raw'
    item.turns = c.turns
  }
  for (const c of byDepth) {
    const item = items.find(i => i.nodeId === c.nodeId)
    if (item.mode !== 'name-only' || c.tier.digest > budget) continue
    budget -= c.tier.digest
    item.mode = 'digest'
    item.turns = c.turns
  }

  // 输出时由远到近，读起来就是一条延伸线
  items.sort((a, b) => b.depth - a.depth)
  return { pathNames, items }
}

/** 长对话窗口：从最近往前收原文，剩下的留给早期要点 */
function planHistoryWindow(messages) {
  let chars = 0
  const recent = []
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    const len = String(m.text || '').length
    if (recent.length >= HISTORY_MIN_KEEP &&
      (chars + len > HISTORY_RECENT_CHARS || recent.length >= HISTORY_RECENT_MAX_MESSAGES)) break
    recent.push(m)
    chars += len
  }
  recent.reverse()
  const early = messages.slice(0, messages.length - recent.length)
  const earlyTurns = early
    .map(m => ({ role: m.role === 'ai' ? 'assistant' : 'user', text: String(m.text || '').trim() }))
    .filter(t => t.text)
  return { recent, earlyTurns }
}

/** 把计划拼成给模型看的一段 system 文本 */
function buildBranchMemoryBlock(plan, digests = {}) {
  if (!plan || plan.items.length === 0) return ''
  const lines = plan.items.map(item => {
    if (item.mode === 'name-only') return `- 「${item.name}」：更早的上级，只记名字`
    if (item.mode === 'raw') return `- 「${item.name}」（原对话）：${transcriptText(item.turns)}`
    const text = digests[item.nodeId] || item.memory?.text || extractDigest(item.turns)
    return `- 「${item.name}」（压缩要点）：${text}`
  })
  return [
    '【这条支线的记忆】',
    `学习路径：${plan.pathNames.join(' › ')}`,
    '以下内容来自上级节点的对话。回答时沿用其中已经确认的定义、结论和约定，不要重复解释；若与本节点自己的讨论冲突，以本节点为准。',
    ...lines,
  ].join('\n')
}

// 存档放不下时：先把文档正文剥掉，保留卡片、字数与高亮，正文需要重新导入
function stripDocText(nodes) {
  return nodes.map(n => ({
    ...n,
    doc: n.doc ? { ...n.doc, text: '', lost: true } : null,
    children: stripDocText(n.children || []),
  }))
}

function patchNodeDoc(nodes, nodeId, patch) {
  return nodes.map(n => {
    let next = n
    if (n.id === nodeId) {
      const prev = n.doc || null
      next = { ...n, doc: typeof patch === 'function' ? patch(prev) : { ...prev, ...patch } }
    }
    if (n.children && n.children.length > 0) {
      next = { ...next, children: patchNodeDoc(n.children, nodeId, patch) }
    }
    return next
  })
}

function setNodeHistoryMemory(nodes, nodeId, memory) {
  return nodes.map(n => {
    let next = n
    if (n.id === nodeId) next = { ...n, historyMemory: memory }
    if (n.children && n.children.length > 0) {
      next = { ...next, children: setNodeHistoryMemory(n.children, nodeId, memory) }
    }
    return next
  })
}

function setNodeMemory(nodes, nodeId, memory) {
  return nodes.map(n => {
    let next = n
    if (n.id === nodeId) next = { ...n, memory }
    if (n.children && n.children.length > 0) {
      next = { ...next, children: setNodeMemory(n.children, nodeId, memory) }
    }
    return next
  })
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('等待超时')), ms)
    promise.then(
      v => { clearTimeout(timer); resolve(v) },
      e => { clearTimeout(timer); reject(e) }
    )
  })
}

// 用模型把一段对话压成要点（走同一个代理接口，收集流式结果）
async function digestConversation(turns, apiKey, config, { prompt = DIGEST_PROMPT, balanced = false } = {}) {
  let text = ''
  await streamChat([
    { role: 'system', content: prompt },
    { role: 'user', content: balanced ? transcriptTextBalanced(turns) : transcriptText(turns) },
  ], apiKey, delta => { text += delta }, config)
  return text.trim()
}

/* ============================================================
   Markdown 视图组件（方案二：自定义 strong 渲染器）
   ============================================================ */

// 模型输出公式的定界符并不统一：$...$、$$...$$、\(...\)、\[...\] 都会出现。
// remark-math 只认前两种，而且单行 $$x$$ 会被当成行内公式，
// 所以先统一成它认识的写法，再交给 KaTeX 排版。
// 代码块与行内代码原样跳过，避免把示例里的 LaTeX 也改写掉。
function normalizeMathDelimiters(text) {
  if (!text || !/[\\$]/.test(text)) return text
  const codes = []
  const masked = text.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`/g, (m) => {
    codes.push(m)
    return `\u0000${codes.length - 1}\u0000`
  })
  const normalized = masked
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, body) => `$$${body}$$`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, body) => `$${body}$`)
    // 单行 $$...$$ 补成独占一行的块级公式；跨行的本来就是块级，不会被这条匹配
    .replace(/\$\$[ \t]*([^\n$]+?)[ \t]*\$\$/g, (_, body) => `\n\n$$\n${body}\n$$\n\n`)
  return normalized.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[Number(i)] || '')
}

function MarkdownView({ text, highlights, onTermClick, onTermContextMenu, onTermDoubleClick }) {
  const source = useMemo(() => normalizeMathDelimiters(text), [text])
  const marks = useMemo(
    () => (highlights || [])
      .filter(h => h && h.text)
      .map(h => ({
        text: h.text,
        index: typeof h.index === 'number' ? h.index : null,
        msgId: h.msgId || null,
        nodeId: h.nodeId || null,
        color: h.color || 'yellow',
        groupId: h.groupId || null,
        label: h.display || h.text,
      })),
    [highlights]
  )
  // 公式先由 rehype-katex 转成 HTML，后续的高亮插件靠 .katex 类跳过公式内部。
  // output:'html' 不生成隐藏的 MathML 副本：这份副本会混进 textContent，
  // 让划词高亮按字符位置计算的序号整体错位。
  const rehypePlugins = useMemo(
    () => [
      [rehypeKatex, { throwOnError: false, strict: false, output: 'html', errorColor: '#dc2626' }],
      ...(marks.length > 0 ? [[rehypeHighlightTerms, { marks }]] : []),
    ],
    [marks]
  )

  const components = useMemo(() => ({
    span: ({ node, children, ...props }) => {
      const p = (node && node.properties) || {}
      const term = p['data-term']
      if (term) {
        const idx = p['data-idx']
        const mark = {
          text: p['data-label'] || term,
          term,
          groupId: p['data-hid'] || null,
          msgId: p['data-mid'] || null,
          nodeId: p['data-nid'] || null,
          index: idx === undefined || idx === null || idx === '' ? null : Number(idx),
          color: p['data-color'] || 'yellow',
        }
        return (
          <strong className="hl-term" data-color={mark.color}
            title="单击看解释，双击跳到同名节点；右键可换色、加入大纲或删除标记"
            onClick={(e) => { e.stopPropagation(); onTermClick && onTermClick(mark, e) }}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onTermContextMenu && onTermContextMenu(mark, e) }}
            onDoubleClick={(e) => { e.stopPropagation(); onTermDoubleClick && onTermDoubleClick(mark, e) }}>
            {children}
          </strong>
        )
      }
      return <span {...props}>{children}</span>
    },
  }), [onTermClick, onTermContextMenu, onTermDoubleClick])

  return (
    <div className="markdown-body">
      <ReactMarkdown remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkMath]} rehypePlugins={rehypePlugins} components={components}>
        {source}
      </ReactMarkdown>
    </div>
  )
}

/* ============================================================
   导出：把大纲画成 SVG 思维导图
   ============================================================ */

const SVG_FONT = "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Segoe UI', sans-serif"
// 导出到独立 SVG 文件，颜色必须写死：文件离开页面后没有 CSS 变量可用
const SVG_NODE_STYLES = [
  { fill: '#1d4ed8', stroke: '#1e40af', text: '#ffffff' },
  { fill: '#eff6ff', stroke: '#bfdbfe', text: '#1e3a8a' },
  { fill: '#f5f3ff', stroke: '#ddd6fe', text: '#5b21b6' },
  { fill: '#ecfdf5', stroke: '#a7f3d0', text: '#065f46' },
  { fill: '#fffbeb', stroke: '#fde68a', text: '#92400e' },
  { fill: '#fdf2f8', stroke: '#fbcfe8', text: '#9d174d' },
]

function escapeXml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  }[ch]))
}

/** 估算文本宽度：中文/全角按 1 个字号宽，emoji 略宽，西文窄一些 */
function textWidth(text, fontSize) {
  let width = 0
  for (const ch of String(text)) {
    if (/\p{Extended_Pictographic}/u.test(ch)) width += fontSize * 1.15
    else if (/\p{Script=Han}/u.test(ch) || /[\u3000-\u303f\uff00-\uffef]/.test(ch)) width += fontSize
    else if (ch === ' ') width += fontSize * 0.32
    else width += fontSize * 0.58
  }
  return width
}

/* ============================================================
   知识图谱：把模型返回的名词按学科层级排成框架图
   ============================================================ */

const TREE_MAX_NODES = 34
const TREE_MAX_DEPTH = 5
const TREE_PAD = 40
const TREE_GAP_X = 62
const TREE_GAP_Y = 12
// 漂浮区：模型想不出内容时会吐「新分支」这类占位词，把它们挪出框架，飘在图的空白处
const FLOAT_LIMIT = 8
const FLOAT_H = 30
const FLOAT_GAP_X = 12
const FLOAT_ROW_GAP = 12
const FLOAT_BAND_GAP = 22

// 拖动画布：右侧和底部留一点空白，节点拖过去不会被视图边界切掉
const DRAG_ROOM_X = 96
const DRAG_ROOM_Y = 72
const EMPTY_OBJECT = {}

const PLACEHOLDER_LABEL = /^(?:新分支|新节点|新概念|新主题|新词条|新名词|未命名|未分类|未归类|其他|其它|待定|待补充|补充|暂无|无|none|n\/a|na|[-—–…]+)(?:\s*\d{1,2})?(?:\s*[（(][^）)]{0,12}[）)])?$/i

function isPlaceholderLabel(label) {
  return PLACEHOLDER_LABEL.test(String(label ?? '').trim())
}

/** 把占位节点从树里摘掉：有真子节点的上提，没子节点的收进漂浮区 */
function splitPlaceholders(root) {
  const floaters = []
  const seen = new Set()

  function noteFloater(node) {
    if (seen.has(node.label) || floaters.length >= FLOAT_LIMIT) return
    seen.add(node.label)
    floaters.push({ id: `f${node.id}`, label: node.label, note: node.note || '' })
  }

  function reduce(node) {
    if (isPlaceholderLabel(node.label)) {
      const promoted = []
      for (const child of node.children || []) promoted.push(...reduce(child))
      if (!promoted.length) noteFloater(node)
      return promoted
    }
    const children = []
    for (const child of node.children || []) children.push(...reduce(child))
    node.children = children
    return [node]
  }

  const top = reduce(root)
  if (!top.length) return null
  const tree = top.length === 1 ? top[0] : { id: 'root', label: '知识框架', note: '', children: top }
  return { tree, floaters }
}

/**
 * 名词归一：全角转半角、去掉所有空白与引号、忽略大小写，尾部括号注释可选剥离。
 * 模型常把「高斯过程」写成「高斯过程（GP）」，归一后才能认出是同一个词。
 */
function normalizeTerm(label, stripParen = false) {
  let text = String(label ?? '')
    .replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\s+/g, '')
    .replace(/[「」『』“”"'《》]/g, '')
    .toLowerCase()
  if (stripParen) text = text.replace(/[（(][^）)]{0,16}[）)]$/, '')
  return text
}

/** 大纲名词索引：先按完整名称精确匹配，匹配不到再忽略尾部括号注释 */
function buildTermIndex(terms) {
  const exact = new Map()
  const loose = new Map()
  for (const term of terms) {
    const name = String(term ?? '').trim()
    if (!name) continue
    const key = normalizeTerm(name)
    if (!exact.has(key)) exact.set(key, name)
    const looseKey = normalizeTerm(name, true)
    if (!loose.has(looseKey)) loose.set(looseKey, name)
  }
  return { exact, loose }
}

function matchOutlineTerm(index, label) {
  if (!index) return null
  return index.exact.get(normalizeTerm(label))
    ?? index.loose.get(normalizeTerm(label, true))
    ?? null
}

/** 选词表校验：只认非空字符串，去空白、限长、去重、限条数，坏数据不让页面白屏 */
function normalizeTermList(raw) {
  if (!Array.isArray(raw)) return []
  const seen = new Set()
  const out = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const text = item.trim().slice(0, 40)
    if (!text || seen.has(text)) continue
    seen.add(text)
    out.push(text)
    if (out.length >= 60) break
  }
  return out
}

/** 尾部括号注释或副本序号（「代理模型（1）」）算同一个词，优先保留不带括号的写法 */
function dedupeTermList(raw) {
  const groups = new Map()
  for (const term of Array.isArray(raw) ? raw : []) {
    const name = String(term ?? '').trim()
    if (!name) continue
    const key = normalizeTerm(name, true)
    const bare = !/[（(][^）)]{0,16}[）)]$/.test(name)
    const found = groups.get(key)
    if (!found) {
      groups.set(key, { name, bare })
    } else if (bare && !found.bare) {
      found.name = name
      found.bare = true
    }
  }
  return [...groups.values()].map(item => item.name)
}

/** 各范围各存一份词表；存档里坏掉的范围直接丢掉 */
function normalizeTermsByScope(raw) {
  if (!raw || typeof raw !== 'object') return {}
  const out = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!key || key.length > 64) continue
    const terms = normalizeTermList(value)
    if (terms.length) out[key] = terms
  }
  return out
}

/**
 * 只保留大纲里真实出现过的名词：模型自己补的「上位概念」直接删掉，
 * 它的子节点上提到祖父，结构不断裂。删完有多棵顶层时用一个程序生成的
 * 「知识框架」收拢——这个标题是结构名，不算模型编造的名词。
 */
function keepOutlineTerms(root, index) {
  if (!index || !index.exact.size) return root

  function reduce(node) {
    const kept = []
    for (const child of node.children || []) kept.push(...reduce(child))
    const hit = matchOutlineTerm(index, node.label)
    if (!hit) return kept
    // 用大纲里的原始写法覆盖，避免模型改写后图上的字和左侧对不上
    node.label = hit
    node.children = kept
    return [node]
  }

  const top = reduce(root)
  if (!top.length) return null
  if (top.length === 1) return top[0]
  return { id: 'root', label: '知识框架', note: '', children: top }
}

/** 图谱里同一个概念只画一次：重复节点（含副本序号）的子节点上提到保留节点 */
function dedupeGraphTree(root) {
  const mainByKey = new Map()
  function walk(node) {
    const key = normalizeTerm(node.label, true)
    // 处理子节点前先看保留节点是否已在别处出现：若主节点就在当前子树里，要把它上提，
    // 否则删掉重复节点时会连主节点一起丢掉（代理模型 → 代理模型（1）就是这种情况）
    const mainElsewhere = mainByKey.has(key)
    const children = []
    for (const child of node.children || []) {
      const kept = walk(child)
      if (kept) children.push(kept)
    }
    const main = mainByKey.get(key)
    if (main && main !== node) {
      for (const child of children) {
        if (child === main) continue
        const childKey = normalizeTerm(child.label, true)
        if (main.children.some(c => normalizeTerm(c.label, true) === childKey)) continue
        main.children.push(child)
      }
      return mainElsewhere ? null : main
    }
    mainByKey.set(key, node)
    node.children = children
    return node
  }
  return walk(root)
}

/** 数一棵子树里有多少个后代，折叠标记上的 +N 用它 */
function countTreeNodes(node) {
  let total = 0
  for (const child of node.children || []) total += 1 + countTreeNodes(child)
  return total
}

/** 折叠某节点时把它整棵子树摘掉，只留 hidden 计数给折叠标记用 */
function pruneTree(node, collapsed) {
  if (!node) return null
  const children = node.children || []
  if (collapsed.has(node.id)) {
    return { ...node, children: [], hidden: countTreeNodes(node) }
  }
  return { ...node, children: children.map(child => pruneTree(child, collapsed)).filter(Boolean) }
}

/**
 * 横向层级布局：根在左，逐层向右。
 * 先按层量出最大宽度对齐列，再自底向上算每棵子树的高度，父节点垂直居中于子树。
 * 返回绝对坐标，屏幕渲染和导出 SVG 共用同一份几何，保证所见即所得。
 */
function layoutTree(root, floaters = []) {
  const items = []
  let maxDepth = 0

  function walk(node, depth, parent) {
    if (!node || items.length >= TREE_MAX_NODES || depth > TREE_MAX_DEPTH) return
    const fontSize = depth === 0 ? 16 : 14
    const item = {
      id: node.id,
      label: node.label,
      note: node.note || '',
      depth,
      parentId: parent ? parent.id : null,
      fontSize,
      w: Math.min(232, Math.max(72, Math.round(textWidth(node.label, fontSize)) + 32)),
      h: depth === 0 ? 44 : 34,
      hidden: node.hidden || 0,
      children: [],
    }
    items.push(item)
    if (parent) parent.children.push(item)
    for (const child of node.children || []) walk(child, depth + 1, item)
    maxDepth = Math.max(maxDepth, depth)
  }
  walk(root, 0, null)
  if (!items.length) return null

  const colWidth = new Array(maxDepth + 1).fill(0)
  for (const item of items) colWidth[item.depth] = Math.max(colWidth[item.depth], item.w)
  const colX = new Array(maxDepth + 1).fill(0)
  for (let d = 1; d <= maxDepth; d++) colX[d] = colX[d - 1] + colWidth[d - 1] + TREE_GAP_X

  function measure(item) {
    if (!item.children.length) {
      item.subH = item.h
      return item.subH
    }
    const kids = item.children.reduce((sum, child) => sum + measure(child), 0) + TREE_GAP_Y * (item.children.length - 1)
    item.subH = Math.max(item.h, kids)
    return item.subH
  }

  function place(item, top) {
    item.x = TREE_PAD + colX[item.depth]
    item.cy = top + item.subH / 2
    if (!item.children.length) return
    const kidsH = item.children.reduce((sum, child) => sum + child.subH, 0) + TREE_GAP_Y * (item.children.length - 1)
    let cursor = item.cy - kidsH / 2
    for (const child of item.children) {
      place(child, cursor)
      cursor += child.subH + TREE_GAP_Y
    }
  }

  measure(items[0])
  place(items[0], TREE_PAD)

  const baseWidth = Math.round(TREE_PAD * 2 + colX[maxDepth] + colWidth[maxDepth])
  const baseHeight = Math.round(Math.max(140, TREE_PAD * 2 + items[0].subH))
  const layout = {
    items,
    byId: new Map(items.map(item => [item.id, item])),
    root: items[0],
    levels: maxDepth + 1,
    width: baseWidth,
    height: baseHeight,
    floatItems: [],
  }
  if (!floaters.length) return layout

  // 漂浮区放在框架下方，横向排开；奇偶错开几像素，看起来是随手贴上去的，不参与层级
  const wrapRight = Math.max(baseWidth - TREE_PAD, TREE_PAD + 520)
  let cursorX = TREE_PAD
  let bandTop = baseHeight - TREE_PAD + FLOAT_BAND_GAP
  let usedRight = baseWidth
  for (let i = 0; i < floaters.length; i++) {
    const floater = floaters[i]
    const fontSize = 13
    const w = Math.min(240, Math.max(64, Math.round(textWidth(floater.label, fontSize)) + 28))
    if (cursorX > TREE_PAD && cursorX + w > wrapRight) {
      cursorX = TREE_PAD
      bandTop += FLOAT_H + FLOAT_ROW_GAP
    }
    const drift = i % 2 === 1 ? 7 : 0
    layout.floatItems.push({
      id: floater.id,
      label: floater.label,
      note: floater.note,
      fontSize,
      w,
      h: FLOAT_H,
      x: cursorX,
      cy: bandTop + drift + FLOAT_H / 2,
    })
    cursorX += w + FLOAT_GAP_X
    usedRight = Math.max(usedRight, cursorX - FLOAT_GAP_X + TREE_PAD)
  }
  layout.width = Math.round(Math.max(baseWidth, usedRight))
  layout.height = Math.round(bandTop + FLOAT_H + TREE_PAD + 8)
  return layout
}

/** 父子之间用肘形贝塞尔，比直线更容易看出从属关系 */
function treeEdgePath(parent, item) {
  const x1 = parent.x + parent.w
  const y1 = parent.cy
  const x2 = item.x
  const y2 = item.cy
  const bend = Math.max(22, (x2 - x1) * 0.5)
  return `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`
}

function cubicPointAt(p0, p1, p2, p3, t) {
  const mt = 1 - t
  const a = mt * mt * mt
  const b = 3 * mt * mt * t
  const c = 3 * mt * t * t
  const d = t * t * t
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  }
}

/** 跨分支关系：不同列的节点走 S 形，同列节点从右边缘绕出去；spread 让同一列的多条关系层层错开，curve 是手动拖出来的弯曲量 */
function relationPath(a, b, spread = 0, curve = null) {
  let p0, p1, p2, p3
  if (b.x >= a.x + a.w) {
    p0 = { x: a.x + a.w, y: a.cy }
    p3 = { x: b.x, y: b.cy }
    const bend = Math.max(30, (p3.x - p0.x) * 0.45)
    p1 = { x: p0.x + bend, y: p0.y }
    p2 = { x: p3.x - bend, y: p3.y }
  } else if (a.x >= b.x + b.w) {
    p0 = { x: a.x, y: a.cy }
    p3 = { x: b.x + b.w, y: b.cy }
    const bend = Math.max(30, (p0.x - p3.x) * 0.45)
    p1 = { x: p0.x - bend, y: p0.y }
    p2 = { x: p3.x + bend, y: p3.y }
  } else {
    // 同一列的节点：从右边缘绕出去，标签落在列右侧的空白里
    const top = a.cy <= b.cy ? a : b
    const bottom = a.cy <= b.cy ? b : a
    p0 = { x: top.x + top.w, y: top.cy + top.h / 2 }
    p3 = { x: bottom.x + bottom.w, y: bottom.cy - bottom.h / 2 }
    const reach = 48 + spread
    p1 = { x: p0.x + reach, y: p0.y + 14 }
    p2 = { x: p3.x + reach, y: p3.y - 14 }
  }
  // 拖动时整段控制点同向平移：两端仍钉在节点上，中间被拉弯
  if (curve && (curve.dx || curve.dy)) {
    p1 = { x: p1.x + curve.dx, y: p1.y + curve.dy }
    p2 = { x: p2.x + curve.dx, y: p2.y + curve.dy }
  }
  return {
    d: `M ${p0.x} ${p0.y} C ${p1.x} ${p1.y}, ${p2.x} ${p2.y}, ${p3.x} ${p3.y}`,
    mid: cubicPointAt(p0, p1, p2, p3, 0.5),
    // 曲线最右点：画布要按它向右扩，否则关系标签会被切掉
    maxX: Math.max(p0.x, p1.x, p2.x, p3.x),
  }
}

/** 关系线伸出画布右边的距离，用来给 viewBox 补白 */
function relationOverflow(layout, relations, curves = {}) {
  let maxX = 0
  relations.forEach((rel, index) => {
    const from = layout.byId.get(rel.fromId)
    const to = layout.byId.get(rel.toId)
    if (!from || !to) return
    maxX = Math.max(maxX, relationPath(from, to, index * 18, curves[rel.id]).maxX)
  })
  return Math.max(0, Math.ceil(maxX + 18 - layout.width))
}

/** 导出：把同一份布局（含手动拖动过的位置与弯曲）渲染成独立 SVG 文件 */
function buildGraphSvg(root, floaters = [], relations = [], view = {}) {
  const collapsed = new Set(Array.isArray(view.collapsed) ? view.collapsed : [])
  const visibleRoot = collapsed.size ? pruneTree(root, collapsed) : root
  if (!visibleRoot) return null
  const layout = layoutTree(visibleRoot, floaters)
  if (!layout) return null
  const offsets = view.nodeOffsets || {}
  const curves = view.relationCurves || {}
  const items = layout.items.map(item => {
    const off = offsets[item.id]
    return off ? { ...item, x: item.x + off.dx, cy: item.cy + off.dy } : item
  })
  const byId = new Map(items.map(item => [item.id, item]))
  const edges = []
  const links = []
  const boxes = []
  let width = layout.width + relationOverflow({ ...layout, items, byId }, relations, curves)
  let height = layout.height
  for (const item of items) {
    width = Math.max(width, item.x + item.w + 24)
    height = Math.max(height, item.cy + item.h / 2 + 24)
  }
  relations.forEach((rel, index) => {
    const from = byId.get(rel.fromId)
    const to = byId.get(rel.toId)
    if (!from || !to) return
    const geo = relationPath(from, to, index * 18, curves[rel.id])
    links.push(
      `<g class="relation" data-type="${escapeXml(rel.type)}" data-from="${escapeXml(from.label)}" data-to="${escapeXml(to.label)}">` +
        `<path d="${geo.d}" fill="none" stroke="${rel.color}" stroke-width="1.4" stroke-dasharray="5 4" opacity="0.85"/>` +
        `<rect x="${geo.mid.x - 17}" y="${geo.mid.y - 9}" width="34" height="18" rx="9" fill="#ffffff" stroke="${rel.color}" stroke-width="1"/>` +
        `<text x="${geo.mid.x}" y="${geo.mid.y}" text-anchor="middle" dominant-baseline="central" font-size="11" fill="${rel.color}">${escapeXml(rel.type)}</text>` +
      `</g>`
    )
  })
  for (const item of items) {
    const parent = item.parentId ? byId.get(item.parentId) : null
    if (parent) {
      edges.push(`<path d="${treeEdgePath(parent, item)}" fill="none" stroke="#94a3b8" stroke-width="1.8"/>`)
    }
    const style = SVG_NODE_STYLES[Math.min(item.depth, SVG_NODE_STYLES.length - 1)]
    boxes.push(
      `<g class="node" data-depth="${item.depth}" data-name="${escapeXml(item.label)}">` +
        `<rect x="${item.x}" y="${item.cy - item.h / 2}" width="${item.w}" height="${item.h}" rx="8" fill="${style.fill}" stroke="${style.stroke}" stroke-width="1.4"/>` +
        `<text x="${item.x + item.w / 2}" y="${item.cy}" text-anchor="middle" dominant-baseline="central" font-size="${item.fontSize}" font-weight="${item.depth === 0 ? 700 : 500}" fill="${style.text}">${escapeXml(item.label)}</text>` +
      `</g>`
    )
  }
  const marks = []
  for (const item of items) {
    if (!item.children.length && !item.hidden) continue
    const isCollapsed = collapsed.has(item.id)
    const bx = item.x + item.w + 10
    const by = item.cy - item.h / 2 + 2
    marks.push(
      `<g class="collapse"><circle cx="${bx}" cy="${by}" r="9" fill="#ffffff" stroke="#c4b5fd" stroke-width="1.2"/>` +
        `<text x="${bx}" y="${by}" text-anchor="middle" dominant-baseline="central" font-size="${isCollapsed ? 8 : 12}" fill="#7c3aed">${isCollapsed ? `+${item.hidden}` : '-'}</text></g>`
    )
  }
  const floats = (layout.floatItems || []).map(item =>
    `<g class="floater" data-float="true" data-name="${escapeXml(item.label)}">` +
      `<rect x="${item.x}" y="${item.cy - item.h / 2}" width="${item.w}" height="${item.h}" rx="${item.h / 2}" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.2" stroke-dasharray="4 3"/>` +
      `<text x="${item.x + item.w / 2}" y="${item.cy}" text-anchor="middle" dominant-baseline="central" font-size="${item.fontSize}" font-weight="400" fill="#64748b">${escapeXml(item.label)}</text>` +
    `</g>`
  )
  const title = root.label || '知识图谱'
  width = Math.ceil(width)
  height = Math.ceil(height)
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${SVG_FONT}">`,
    `<title>${escapeXml(title)}</title>`,
    `<rect width="100%" height="100%" fill="#ffffff"/>`,
    ...edges,
    ...links,
    ...boxes,
    ...marks,
    ...floats,
    `</svg>`,
  ].join('\n')
  return { svg, title, width, height }
}

/* ============================================================
   从本地存档恢复图谱：只认结构完整的字段，坏数据按「没有图谱」处理
   ============================================================ */

const GRAPH_VIEW_LIMIT = 3000

function normalizeOffsetMap(raw) {
  const out = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [id, value] of Object.entries(raw)) {
    if (!id || !value || typeof value !== 'object') continue
    const dx = Number(value.dx)
    const dy = Number(value.dy)
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) continue
    out[id] = {
      dx: Math.max(-GRAPH_VIEW_LIMIT, Math.min(GRAPH_VIEW_LIMIT, dx)),
      dy: Math.max(-GRAPH_VIEW_LIMIT, Math.min(GRAPH_VIEW_LIMIT, dy)),
    }
  }
  return out
}

function normalizeGraphView(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    nodeOffsets: normalizeOffsetMap(source.nodeOffsets),
    relationCurves: normalizeOffsetMap(source.relationCurves),
    collapsed: Array.isArray(source.collapsed)
      ? source.collapsed.filter(id => typeof id === 'string' && id).slice(0, TREE_MAX_NODES)
      : [],
  }
}

function restoreGraphTree(raw, depth = 0) {
  if (!raw || typeof raw !== 'object' || depth > TREE_MAX_DEPTH) return null
  const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 40) : ''
  if (!label) return null
  const children = []
  for (const child of Array.isArray(raw.children) ? raw.children : []) {
    if (children.length >= 16) break
    const node = restoreGraphTree(child, depth + 1)
    if (node) children.push(node)
  }
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 24) : `saved-${depth}-${label}`,
    label,
    note: typeof raw.note === 'string' ? raw.note.slice(0, 150) : '',
    children,
  }
}

/** 大纲签名：只看有名字的节点（id + 名字，按树的顺序），空白节点不算变化 */
function outlineGraphSignature(nodes) {
  const parts = []
  const walk = list => {
    for (const node of Array.isArray(list) ? list : []) {
      if (!node) continue
      const name = typeof node.name === 'string' ? node.name.trim() : ''
      if (name) parts.push(`${node.id}:${name}`)
      if (Array.isArray(node.children)) walk(node.children)
    }
  }
  walk(nodes)
  return parts.join('|')
}

/** 图谱签名：范围 + 大纲 + 词表，词表一改就不再复用旧图 */
function graphSignature(scopeKey, nodes, terms) {
  return `${scopeKey}|${outlineGraphSignature(nodes)}|${Array.isArray(terms) ? terms.join('~') : ''}`
}

/** 找到节点，连同从顶层到它的路径一起返回 */
function findNodeWithPath(nodes, id) {
  for (const node of Array.isArray(nodes) ? nodes : []) {
    if (!node) continue
    if (node.id === id) return { node, path: [node] }
    if (Array.isArray(node.children) && node.children.length > 0) {
      const sub = findNodeWithPath(node.children, id)
      if (sub) return { node: sub.node, path: [node, ...sub.path] }
    }
  }
  return null
}

/**
 * 图谱范围：只按当前打开的这一枝生成，别把别的主题混进来。
 * 当前节点有子节点就取它自己；是叶子就退到所属顶层主题；没打开节点才用整个大纲。
 */
function graphScopeFor(outline, activeNodeId) {
  const all = { key: 'all', nodes: outline, label: '整个大纲', fellBack: false, leafName: '' }
  if (!activeNodeId) return all
  const found = findNodeWithPath(outline, activeNodeId)
  if (!found) return all
  const { node, path } = found
  const name = plainName(node.name)
  if (Array.isArray(node.children) && node.children.length > 0) {
    return { key: node.id, nodes: [node], label: name || '当前节点', fellBack: false, leafName: '' }
  }
  const top = path[0]
  if (!top || top.id === node.id) {
    return { key: node.id, nodes: [node], label: name || '当前节点', fellBack: false, leafName: '' }
  }
  return { key: top.id, nodes: [top], label: plainName(top.name) || '当前主题', fellBack: true, leafName: name }
}

/** 校验并还原单份图谱（一个范围一份） */
function restoreGraphEntry(raw) {
  if (!raw || typeof raw !== 'object') return null
  const tree = restoreGraphTree(raw.tree)
  if (!tree) return null
  const layout = layoutTree(tree)
  if (!layout) return null
  const floaters = (Array.isArray(raw.floaters) ? raw.floaters : [])
    .filter(item => item && typeof item.label === 'string' && item.label.trim())
    .slice(0, FLOAT_LIMIT)
    .map((item, index) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `saved-float-${index}`,
      label: item.label.trim().slice(0, 40),
      note: typeof item.note === 'string' ? item.note.slice(0, 150) : '',
    }))
  const relations = (Array.isArray(raw.relations) ? raw.relations : [])
    .filter(item => item && typeof item.fromId === 'string' && typeof item.toId === 'string')
    .slice(0, RELATION_LIMIT)
    .map((item, index) => {
      const type = relationTypeOf(item.type)
      return {
        id: typeof item.id === 'string' && item.id ? item.id : `saved-rel-${index}`,
        fromId: item.fromId,
        toId: item.toId,
        type: type.key,
        color: type.color,
        note: typeof item.note === 'string' ? item.note.slice(0, 150) : '',
      }
    })
    .filter(rel => layout.byId.has(rel.fromId) && layout.byId.has(rel.toId))
  return {
    tree,
    floaters,
    relations,
    count: layout.items.length,
    levels: layout.levels,
    view: normalizeGraphView(raw.view),
    signature: typeof raw.signature === 'string' ? raw.signature.slice(0, 4000) : '',
  }
}

/** 每个范围各存一份图：当前这份放顶层，其余按范围 key 收在 cache 里 */
function restoreGraph(raw) {
  const current = restoreGraphEntry(raw)
  if (!current) return null
  const savedScope = typeof raw.scope === 'string' ? raw.scope : ''
  const scope = savedScope || 'all'
  // 老存档没有范围概念，签名也没有前缀：按「整个大纲」补上，升级后不用白重跑一次
  if (!savedScope && current.signature && !current.signature.includes('|')) {
    current.signature = `all|${current.signature}`
  }
  const cache = {}
  if (raw.cache && typeof raw.cache === 'object') {
    for (const key of Object.keys(raw.cache).slice(0, 40)) {
      const entry = restoreGraphEntry(raw.cache[key])
      if (entry) cache[key] = entry
    }
  }
  // 内存里当前这份也进 cache，复用判断就只有一条路径；写盘时再把重复的那份去掉
  cache[scope] = current
  const termSets = normalizeTermsByScope(raw.termSets)
  return { ...current, scope, cache, termSets }
}

/* ============================================================
   图谱解析：模型只要给出一棵树，前端不做「自由连边」
   ============================================================ */

const GRAPH_MAX_NODES = 28
const RELATION_LIMIT = 6

// 关系类型固定成这几种，模型写别的（包括英文）都归到「相关」
const RELATION_TYPES = [
  { key: '前置', match: /前置|先修|预备|依赖|prerequisite/i, color: '#f59e0b' },
  { key: '包含', match: /包含|组成|属于|contain|part of/i, color: '#10b981' },
  { key: '对比', match: /对比|比较|区别|易混|辨析|versus|\bvs\b/i, color: '#ec4899' },
  { key: '应用', match: /应用|用于|实践|场景|apply/i, color: '#0ea5e9' },
  { key: '相关', match: /相关|关联|联系|有关|relat/i, color: '#8b5cf6' },
]

function relationTypeOf(raw) {
  const text = String(raw ?? '').trim()
  return RELATION_TYPES.find(type => type.match.test(text)) ?? RELATION_TYPES[RELATION_TYPES.length - 1]
}

/** 树里出现过的名词 → 节点，同名只取第一个 */
function indexTreeLabels(root) {
  const map = new Map()
  ;(function walk(node) {
    const key = normalizeTerm(node.label)
    if (!map.has(key)) map.set(key, node)
    for (const child of node.children || []) walk(child)
  })(root)
  return map
}

/**
 * 跨分支关系：两端都必须是大纲名词，并且真的画进了这棵树。
 * 自环、同一对节点（正反都算）、大纲外的名字一律丢掉，最多留 6 条。
 */
function parseRelations(raw, tree, termIndex) {
  if (!Array.isArray(raw) || !raw.length) return []
  const nodes = indexTreeLabels(tree)
  const seen = new Set()
  const out = []
  for (const item of raw) {
    if (out.length >= RELATION_LIMIT) break
    if (!item || typeof item !== 'object') continue
    const fromName = matchOutlineTerm(termIndex, item.from ?? item.source ?? item.a)
    const toName = matchOutlineTerm(termIndex, item.to ?? item.target ?? item.b)
    if (!fromName || !toName) continue
    const from = nodes.get(normalizeTerm(fromName))
    const to = nodes.get(normalizeTerm(toName))
    if (!from || !to || from === to) continue
    const key = [from.id, to.id].sort().join('|')
    if (seen.has(key)) continue
    seen.add(key)
    const type = relationTypeOf(item.type ?? item.relation ?? item.label)
    out.push({
      id: `rel${out.length + 1}`,
      fromId: from.id,
      toId: to.id,
      type: type.key,
      color: type.color,
      note: cleanNote(item.note ?? item.description ?? item.reason),
    })
  }
  return out
}

function cleanLabel(value, max = 22) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function cleanNote(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 150)
}

/** 嵌套结构：{label, note, children:[...]} */
function nestedTree(node, seq, depth = 0) {
  if (!node || typeof node !== 'object' || depth > TREE_MAX_DEPTH) return null
  const label = cleanLabel(node.label ?? node.name ?? node.title ?? node.id)
  if (!label) return null
  const children = []
  for (const raw of Array.isArray(node.children) ? node.children : []) {
    const child = nestedTree(raw, seq, depth + 1)
    if (child) children.push(child)
  }
  // id 只用于 React key 和父子引用，模型给的 id 可能重复，这里统一重发
  return { id: `g${seq.next++}`, label, note: cleanNote(node.note ?? node.description ?? node.summary), children }
}

/** 扁平结构：nodes + parent（或 edges 推断父子），兼容模型少写 children 的情况 */
function flatTree(rawNodes, rawEdges) {
  const list = []
  const byKey = new Map()
  for (const raw of rawNodes) {
    if (!raw || typeof raw !== 'object') continue
    const label = cleanLabel(raw.label ?? raw.name ?? raw.title ?? raw.id)
    if (!label) continue
    const id = String(raw.id ?? `n${list.length + 1}`)
    if (byKey.has(id)) continue
    const node = {
      id,
      label,
      note: cleanNote(raw.note ?? raw.description ?? raw.summary),
      children: [],
      parentKey: raw.parent ?? raw.parentId ?? raw.parent_id ?? null,
    }
    list.push(node)
    byKey.set(id, node)
    if (!byKey.has(label)) byKey.set(label, node)
  }
  if (!list.length) return null

  for (const edge of rawEdges) {
    const source = byKey.get(String(edge?.source ?? edge?.from ?? ''))
    const target = byKey.get(String(edge?.target ?? edge?.to ?? ''))
    if (!source || !target || source === target) continue
    if (target.parentKey == null) target.parentKey = source.id
  }

  const roots = []
  for (const node of list) {
    const parent = node.parentKey != null ? byKey.get(String(node.parentKey)) : null
    if (parent && parent !== node) parent.children.push(node)
    else roots.push(node)
  }

  // 成环的节点从根走不到，断开父引用后提升为根，避免整块丢失
  const reachable = new Set()
  const stack = [...roots]
  while (stack.length) {
    const node = stack.pop()
    if (reachable.has(node)) continue
    reachable.add(node)
    stack.push(...node.children)
  }
  for (const node of list) {
    if (reachable.has(node)) continue
    node.children = node.children.filter(child => child !== node)
    roots.push(node)
  }

  if (roots.length === 1) return roots[0]
  if (!roots.length) return null
  return { id: 'root', label: '知识框架', note: '', children: roots }
}

/** 限制节点数与深度，同一父节点下同名概念只保留第一次出现的 */
function capTree(root) {
  let budget = GRAPH_MAX_NODES

  function walk(node, depth) {
    if (budget <= 0) return null
    budget--
    const seen = new Set()
    const children = []
    if (depth < TREE_MAX_DEPTH) {
      for (const child of node.children || []) {
        if (budget <= 0) break
        if (seen.has(child.label)) continue
        seen.add(child.label)
        const built = walk(child, depth + 1)
        if (built) children.push(built)
      }
    }
    return { ...node, children }
  }

  const tree = walk(root, 0)
  if (!tree) return null
  let count = 0
  ;(function countNodes(node) {
    count++
    for (const child of node.children) countNodes(child)
  })(tree)
  return count >= 3 ? { tree, count } : null
}

/**
 * 模型可能返回纯 JSON、```json 代码块，或前后夹一段解释。
 * 只接受「单根树」：嵌套 children，或 nodes + parent/edges。
 * 结构不对就返回 null，由调用方降级成文本。
 */
function parseGraphPayload(raw, termIndex = null) {
  if (!raw) return null
  let text = String(raw).trim()
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) text = fenced[1].trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null

  let data
  try {
    data = JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }

  const seq = { next: 1 }
  const nested = data?.root ?? data?.tree ?? data?.graph ?? (data?.nodes && !Array.isArray(data.nodes) ? data.nodes : null)
  let tree = null
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
    tree = nestedTree(nested, seq)
  } else if (Array.isArray(data?.nodes)) {
    const edges = Array.isArray(data?.edges) ? data.edges : Array.isArray(data?.links) ? data.links : []
    tree = flatTree(data.nodes, edges)
  }
  if (!tree) return null

  // 先把「新分支」这类占位节点摘出去，别让它们占层级预算
  const split = splitPlaceholders(tree)
  if (!split) return null
  // 再按大纲名词白名单过一遍：模型补的上位概念直接删，子节点上提
  const kept = keepOutlineTerms(split.tree, termIndex)
  if (!kept) return null
  // 「代理模型」和「代理模型（1）」是同一个概念，图上只留一个节点
  const deduped = dedupeGraphTree(kept)
  if (!deduped) return null
  const capped = capTree(deduped)
  if (!capped) return null
  const layout = layoutTree(capped.tree, split.floaters)
  if (!layout) return null
  const relations = parseRelations(data?.relations, capped.tree, termIndex)
  return { tree: capped.tree, floaters: split.floaters, count: capped.count, levels: layout.levels, relations }
}

/** 树里是否已经有这个词（模型偶尔会把当前主题整个漏掉） */
function treeHasTerm(tree, label) {
  if (!tree) return false
  if (normalizeTerm(tree.label) === normalizeTerm(label)) return true
  return (tree.children || []).some(child => treeHasTerm(child, label))
}

/** 范围主题兜底：漏了就顶成根，原框架整体降为它的子树，关系线引用的 id 不变 */
function ensureScopeRoot(parsed, label) {
  if (!parsed || !label || treeHasTerm(parsed.tree, label)) return parsed
  const tree = {
    id: 'scope-root',
    label,
    note: `围绕「${label}」整理出的知识框架。`,
    children: [parsed.tree],
  }
  const layout = layoutTree(tree, parsed.floaters)
  if (!layout) return parsed
  return { ...parsed, tree, count: layout.items.length, levels: layout.levels }
}

/** 知识图谱画布：固定层级布局，节点和关系线都可以拖动，悬停高亮整条路径，点节点看解释 */
function KnowledgeGraph({ tree, floaters = [], relations = [], view, onViewChange }) {
  const [hoverId, setHoverId] = useState(null)
  const [selectedId, setSelectedId] = useState(null)
  const [collapsed, setCollapsed] = useState(() => new Set(view?.collapsed || []))
  const collapsedRef = useRef(collapsed)
  // 折叠只是把子树摘掉再重新布局，几何仍然走同一套 layoutTree
  const visibleTree = useMemo(() => (tree ? pruneTree(tree, collapsed) : null), [tree, collapsed])
  const layout = useMemo(() => (visibleTree ? layoutTree(visibleTree) : null), [visibleTree])
  const [nodeOffsets, setNodeOffsets] = useState(() => view?.nodeOffsets || {})
  const [relationCurves, setRelationCurves] = useState(() => view?.relationCurves || {})
  const [drag, setDrag] = useState(null)
  const svgRef = useRef(null)
  const dragRef = useRef(null)
  const lastDragId = useRef(null)
  // 只在拖动这类事件里读写 ref；重新生成图谱时父组件用新的 key 重挂组件，
  // 两个 state 会按新的 view 重新初始化，不需要 effect 同步
  const nodeOffsetsRef = useRef(nodeOffsets)
  const relationCurvesRef = useRef(relationCurves)

  const positioned = useMemo(() => {
    if (!layout) return null
    const items = layout.items.map(item => {
      const off = nodeOffsets[item.id]
      return off ? { ...item, x: item.x + off.dx, cy: item.cy + off.dy } : item
    })
    return { items, byId: new Map(items.map(item => [item.id, item])) }
  }, [layout, nodeOffsets])

  const liveRelations = useMemo(
    () => (layout ? relations.filter(rel => layout.byId.has(rel.fromId) && layout.byId.has(rel.toId)) : []),
    [layout, relations]
  )
  // 关系标签落在图右侧，画布要跟着变宽，不然会被裁掉；
  // 拖动某一根线时先不把它的弯曲计入，避免画布边拖边缩放
  const draggingRelationId = drag?.kind === 'relation' ? drag.id : null
  const padRight = useMemo(
    () => (layout ? relationOverflow(layout, liveRelations, draggingRelationId ? EMPTY_OBJECT : relationCurves) : 0),
    [layout, liveRelations, relationCurves, draggingRelationId]
  )

  function pointerScale() {
    const el = svgRef.current
    if (!el) return 1
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) return 1
    const canvasWidth = layout.width + padRight + DRAG_ROOM_X
    const canvasHeight = layout.height + DRAG_ROOM_Y
    return Math.min(rect.width / canvasWidth, rect.height / canvasHeight) || 1
  }

  function beginDrag(e, kind, id) {
    if (typeof e.button === 'number' && e.button !== 0) return
    e.stopPropagation()
    const base = kind === 'node' ? nodeOffsetsRef.current[id] : relationCurvesRef.current[id]
    dragRef.current = {
      kind,
      id,
      scale: pointerScale(),
      startX: e.clientX,
      startY: e.clientY,
      base: base || { dx: 0, dy: 0 },
      moved: false,
    }
    lastDragId.current = null
    setDrag({ kind, id })
    if (kind === 'node') setHoverId(null)
    try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch {}
  }

  function handlePointerMove(e) {
    const current = dragRef.current
    if (!current) return
    const dx = (e.clientX - current.startX) / current.scale
    const dy = (e.clientY - current.startY) / current.scale
    if (!current.moved && Math.hypot(dx, dy) > 2.5) current.moved = true
    if (!current.moved) return
    if (current.kind === 'node') {
      const next = { ...nodeOffsetsRef.current, [current.id]: { dx: current.base.dx + dx, dy: current.base.dy + dy } }
      nodeOffsetsRef.current = next
      setNodeOffsets(next)
    } else {
      const next = { ...relationCurvesRef.current, [current.id]: { dx: current.base.dx + dx, dy: current.base.dy + dy } }
      relationCurvesRef.current = next
      setRelationCurves(next)
    }
  }

  function commitView(overrides) {
    onViewChange?.({
      nodeOffsets: overrides?.nodeOffsets ?? nodeOffsetsRef.current,
      relationCurves: overrides?.relationCurves ?? relationCurvesRef.current,
      collapsed: overrides?.collapsed ?? [...collapsedRef.current],
    })
  }

  function toggleCollapse(id) {
    const next = new Set(collapsedRef.current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    collapsedRef.current = next
    setCollapsed(next)
    setSelectedId(null)
    setHoverId(null)
    commitView({ collapsed: [...next] })
  }

  function handlePointerUp() {
    const current = dragRef.current
    if (!current) return
    dragRef.current = null
    setDrag(null)
    if (!current.moved) return
    // 紧跟着的那次 click 属于拖动收尾，不算点击；下一次 pointerdown 会清掉这个标记，
    // 所以不会连累之后的真实点击
    lastDragId.current = current.id
    commitView()
  }

  const childrenOf = useMemo(() => {
    const map = new Map()
    for (const item of layout?.items || []) {
      if (!item.parentId) continue
      if (!map.has(item.parentId)) map.set(item.parentId, [])
      map.get(item.parentId).push(item.id)
    }
    return map
  }, [layout])

  const active = useMemo(() => {
    if (!hoverId || !layout) return null
    const set = new Set([hoverId])
    let cursor = layout.byId.get(hoverId)
    while (cursor?.parentId) {
      const parent = layout.byId.get(cursor.parentId)
      if (!parent) break
      set.add(parent.id)
      cursor = parent
    }
    const stack = [hoverId]
    while (stack.length) {
      const id = stack.pop()
      for (const childId of childrenOf.get(id) || []) {
        if (set.has(childId)) continue
        set.add(childId)
        stack.push(childId)
      }
    }
    return set
  }, [hoverId, layout, childrenOf])

  const allById = useMemo(() => {
    const map = new Map(layout?.byId || [])
    for (const item of floaters) map.set(item.id, item)
    return map
  }, [layout, floaters])

  if (!layout || !positioned) return null
  const selected = selectedId ? allById.get(selectedId) : null
  const canvasWidth = layout.width + padRight + DRAG_ROOM_X
  const canvasHeight = layout.height + DRAG_ROOM_Y
  const selectedRelations = selected
    ? liveRelations.filter(rel => rel.fromId === selected.id || rel.toId === selected.id)
    : []

  return (
    <div>
      <div style={{ border: '1px solid var(--border)', borderRadius: '10px', backgroundColor: '#fcfdff', overflow: 'auto', maxHeight: '58vh' }}>
        <svg
          ref={svgRef}
          data-testid="graph-canvas"
          viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
          preserveAspectRatio="xMidYMid meet"
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{ display: 'block', width: '100%', maxWidth: `${canvasWidth}px`, height: 'auto', maxHeight: '58vh', margin: '0 auto', userSelect: 'none', touchAction: 'none' }}
        >
          {positioned.items.map(item => {
            const parent = item.parentId ? positioned.byId.get(item.parentId) : null
            if (!parent) return null
            const onPath = active ? active.has(item.id) && active.has(parent.id) : false
            return (
              <path
                key={`edge-${item.id}`}
                data-testid="graph-edge"
                data-from={parent.id}
                data-to={item.id}
                d={treeEdgePath(parent, item)}
                fill="none"
                stroke={onPath ? '#475569' : 'var(--text-secondary)'}
                strokeWidth={onPath ? 2 : 1.5}
                opacity={active && !onPath ? 0.3 : 1}
              />
            )
          })}

          {liveRelations.map((rel, index) => {
            const from = positioned.byId.get(rel.fromId)
            const to = positioned.byId.get(rel.toId)
            if (!from || !to) return null
            const geo = relationPath(from, to, index * 18, relationCurves[rel.id])
            const dim = selected ? selected.id !== rel.fromId && selected.id !== rel.toId : false
            const isDragging = drag?.kind === 'relation' && drag.id === rel.id
            return (
              <g
                key={rel.id}
                data-testid="graph-relation"
                data-from={from.label}
                data-to={to.label}
                data-type={rel.type}
                data-dragging={isDragging ? 'true' : 'false'}
                opacity={dim ? 0.12 : 1}
                style={{ cursor: isDragging ? 'grabbing' : 'grab' }}
                onPointerDown={e => beginDrag(e, 'relation', rel.id)}
              >
                <title>{`${rel.type}：${from.label} → ${to.label}${rel.note ? `（${rel.note}）` : ''}`}</title>
                <path
                  data-testid="graph-relation-line"
                  d={geo.d}
                  fill="none"
                  stroke={rel.color}
                  strokeWidth={isDragging ? 2.6 : selected && !dim ? 2 : 1.4}
                  strokeDasharray="5 4"
                  opacity="0.85"
                />
                {/* 透明加粗的命中层：细虚线不好按住，拖它就能把线拉弯 */}
                <path data-testid="graph-relation-hit" d={geo.d} fill="none" stroke="transparent" strokeWidth={16} style={{ pointerEvents: 'stroke' }} />
                <g transform={`translate(${geo.mid.x}, ${geo.mid.y})`} style={{ pointerEvents: 'all' }}>
                  <rect x={-17} y={-9} width={34} height={18} rx={9} fill="var(--bg-card)" stroke={rel.color} strokeWidth="1" opacity="0.95" />
                  <text textAnchor="middle" dominantBaseline="central" fontSize="11" fill={rel.color}>{rel.type}</text>
                </g>
              </g>
            )
          })}

          {positioned.items.map(item => {
            const style = SVG_NODE_STYLES[Math.min(item.depth, SVG_NODE_STYLES.length - 1)]
            const faded = active ? !active.has(item.id) : false
            const isSelected = selectedId === item.id
            const isDragging = drag?.kind === 'node' && drag.id === item.id
            const offset = nodeOffsets[item.id]
            return (
              <g
                key={item.id}
                data-testid="graph-node"
                data-label={item.label}
                data-depth={item.depth}
                data-parent={item.parentId || ''}
                data-offset-x={offset ? Math.round(offset.dx) : 0}
                data-offset-y={offset ? Math.round(offset.dy) : 0}
                opacity={faded ? 0.24 : 1}
                style={{ cursor: isDragging ? 'grabbing' : 'grab' }}
                onPointerDown={e => beginDrag(e, 'node', item.id)}
                onPointerEnter={() => { if (!drag) setHoverId(item.id) }}
                onPointerLeave={() => setHoverId(prev => (prev === item.id ? null : prev))}
                onClick={() => {
                  if (lastDragId.current === item.id) { lastDragId.current = null; return }
                  setSelectedId(prev => (prev === item.id ? null : item.id))
                }}
              >
                <rect
                  x={item.x}
                  y={item.cy - item.h / 2}
                  width={item.w}
                  height={item.h}
                  rx="8"
                  fill={style.fill}
                  stroke={isSelected ? '#0f172a' : style.stroke}
                  strokeWidth={isSelected ? 2 : 1.4}
                />
                <text
                  x={item.x + item.w / 2}
                  y={item.cy}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={item.fontSize}
                  fontWeight={item.depth === 0 ? 700 : 500}
                  fill={style.text}
                  style={{ pointerEvents: 'none' }}
                >
                  {item.label}
                </text>
              </g>
            )
          })}

          {positioned.items.map(item => {
            if (!item.children.length && !item.hidden) return null
            const isCollapsed = collapsed.has(item.id)
            const bx = item.x + item.w + 10
            const by = item.cy - item.h / 2 + 2
            return (
              <g
                key={`collapse-${item.id}`}
                data-testid="graph-collapse"
                data-node={item.label}
                data-collapsed={isCollapsed ? 'true' : 'false'}
                style={{ cursor: 'pointer' }}
                onPointerDown={e => e.stopPropagation()}
                onClick={e => { e.stopPropagation(); toggleCollapse(item.id) }}
              >
                <title>{isCollapsed ? `展开 ${item.hidden} 个子节点` : '收起这棵子树'}</title>
                <circle cx={bx} cy={by} r={9} fill="var(--bg-card)" stroke="#c4b5fd" strokeWidth="1.2" />
                <text
                  x={bx}
                  y={by}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={isCollapsed ? 8 : 12}
                  fill="#7c3aed"
                  style={{ pointerEvents: 'none' }}
                >
                  {isCollapsed ? `+${item.hidden}` : '−'}
                </text>
              </g>
            )
          })}
        </svg>
      </div>

      {floaters.length > 0 && (
        <div data-testid="graph-floaters" style={{ marginTop: '10px', display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>没归入层级：</span>
          {floaters.map(item => (
            <span
              key={item.id}
              data-testid="graph-floater"
              data-label={item.label}
              onClick={() => setSelectedId(prev => (prev === item.id ? null : item.id))}
              style={{
                cursor: 'pointer',
                padding: '4px 12px',
                borderRadius: '999px',
                border: `1px dashed ${selectedId === item.id ? '#475569' : 'var(--text-muted)'}`,
                backgroundColor: selectedId === item.id ? '#eef2f7' : 'var(--bg-subtle)',
                color: 'var(--text-secondary)',
                fontSize: '13px',
                lineHeight: 1.5,
              }}
            >
              {item.label}
            </span>
          ))}
        </div>
      )}

      {selected ? (
        <div data-testid="graph-detail" style={{ marginTop: '10px', padding: '12px 14px', backgroundColor: 'var(--bg-subtle)', border: '1px solid #e2e8f0', borderRadius: '10px', display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
          <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: selected.depth == null ? 'var(--text-secondary)' : SVG_NODE_STYLES[Math.min(selected.depth, SVG_NODE_STYLES.length - 1)].stroke, marginTop: '6px', flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-strong)' }}>
              {selected.label}
              <span style={{ marginLeft: '8px', fontSize: '11px', fontWeight: 500, color: 'var(--text-secondary)' }}>
                {selected.depth == null ? '未归类' : `第 ${selected.depth + 1} 层`}
              </span>
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-soft)', marginTop: '3px', lineHeight: 1.7 }}>{selected.note || '模型没有给这个名词写解释。'}</div>
            {selectedRelations.length > 0 && (
              <div data-testid="graph-relations" style={{ marginTop: 6, display: 'grid', gap: '3px' }}>
                {selectedRelations.map(rel => {
                  const outgoing = rel.fromId === selected.id
                  const other = allById.get(outgoing ? rel.toId : rel.fromId)
                  return (
                    <div key={rel.id} data-testid="graph-relation-item" style={{ fontSize: '12px', color: 'var(--text-soft)' }}>
                      <span style={{ color: rel.color, fontWeight: 600 }}>{rel.type}</span>
                      <span style={{ margin: '0 5px', color: 'var(--text-secondary)' }}>{outgoing ? '→' : '←'}</span>
                      <span style={{ fontWeight: 500 }}>{other?.label || ''}</span>
                      {rel.note ? <span style={{ color: 'var(--text-muted)' }}>：{rel.note}</span> : null}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div style={{ marginTop: '8px', fontSize: '11px', color: 'var(--text-muted)' }}>
          拖动节点摆位置，按住虚线拖动可以把它拉弯，点节点右上角的小圆收起子树；点节点看解释。
          {liveRelations.length > 0 && '彩色虚线是额外的概念关系，点节点看关系说明。'}
          {floaters.length > 0 && '虚线框里的词没有归入层级，模型没想好放哪，先让它们飘在外面。'}
        </div>
      )}
    </div>
  )
}

/* ============================================================
   主组件
   ============================================================ */
export default function Home() {
  // 新用户从零开始：不发示例数据，也不替别人建好节点
  const [outline, setOutline] = useState([])

  // ===== API Key =====
  const [apiKey, setApiKey] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const [keyInput, setKeyInput] = useState('')
  const [testStatus, setTestStatus] = useState(null)
  const [testError, setTestError] = useState('')
  const [llmConfig, setLlmConfig] = useState(DEFAULT_LLM_CONFIG)
  const [configInput, setConfigInput] = useState(DEFAULT_LLM_CONFIG)
  const [configError, setConfigError] = useState('')

  // ===== 快捷提问：提示词库 =====
  const [prompts, setPrompts] = useState(DEFAULT_PROMPTS)
  const [showPrompts, setShowPrompts] = useState(false)

  useEffect(() => {
    try {
      const savedPrompts = normalizePrompts(JSON.parse(localStorage.getItem(PROMPT_STORAGE_KEY) || 'null'))
      if (savedPrompts) setPrompts(savedPrompts)
    } catch {}
    // 其它窗口改了库，这里跟着更新，保证共用同一份
    function onStorage(e) {
      if (e.key !== PROMPT_STORAGE_KEY) return
      try {
        const next = normalizePrompts(JSON.parse(e.newValue || 'null'))
        if (next) setPrompts(next)
      } catch {}
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      try { localStorage.setItem(PROMPT_STORAGE_KEY, JSON.stringify(prompts)) } catch {}
    }, 300)
    return () => clearTimeout(timer)
  }, [prompts])

  useEffect(() => {
    // 密钥只保存在用户自己的浏览器 localStorage 中，不进入构建产物
    const saved = localStorage.getItem('deepseek_api_key') || ''
    setApiKey(saved)
    setKeyInput(saved)
    try {
      const raw = JSON.parse(localStorage.getItem(LLM_CONFIG_KEY) || 'null')
      if (raw) {
        const cfg = normalizeLlmConfig(raw)
        setLlmConfig(cfg)
        setConfigInput(cfg)
      }
    } catch {}
    if (!saved) setShowSettings(true)
  }, [])

  // 每次打开设置窗，都用已保存的配置回填，避免看到上一次没保存的草稿
  useEffect(() => {
    if (!showSettings) return
    setConfigInput(llmConfig)
    setKeyInput(apiKey)
    setConfigError('')
    setTestStatus(null)
  }, [showSettings, apiKey, llmConfig])

  function saveKey() {
    const k = keyInput.trim()
    const cfg = normalizeLlmConfig(configInput)
    if (!cfg.baseUrl || !cfg.model) { setConfigError('请先填写接口地址和模型名'); return }
    if (!/^https?:\/\//i.test(cfg.baseUrl)) { setConfigError('接口地址需要以 http:// 或 https:// 开头'); return }
    setConfigError('')
    localStorage.setItem('deepseek_api_key', k)
    localStorage.setItem(LLM_CONFIG_KEY, JSON.stringify(cfg))
    setApiKey(k)
    setLlmConfig(cfg)
    setConfigInput(cfg)
    setShowSettings(false)
    setTestStatus(null)
  }

  function clearLocalData() {
    if (!window.confirm('确定清空本机保存的大纲、对话和分屏布局吗？此操作不可撤销。')) return
    try { localStorage.removeItem(STORAGE_KEY) } catch {}
    window.location.reload()
  }

  async function testKey() {
    const k = keyInput.trim()
    if (!k && normalizeLlmConfig(configInput).provider !== 'ollama') {
      setTestError('还没有填写 API Key。')
      setTestStatus('fail')
      return
    }
    setTestStatus('testing')
    setTestError('')
    try {
      let got = ''
      await streamChat([{ role: 'user', content: '说"连接成功"四个字' }], k, d => { got += d }, normalizeLlmConfig(configInput))
      setTestStatus(got.length > 0 ? 'ok' : 'fail')
      if (!got.length) setTestError('接口有响应但没有返回内容，请确认模型名是否正确。')
    } catch (err) {
      setTestError(explainChatError(err))
      setTestStatus('fail')
    }
  }

  // ===== 标签页 / 分屏 =====
  const [openTabs, setOpenTabs] = useState([])
  const [panes, setPanes] = useState([{ id: 'pane-1', tabId: null }])
  const [activePaneId, setActivePaneId] = useState('pane-1')
  // 欢迎页：没有打开任何标签时展示；点节点或发消息后进入对话
  const [welcome, setWelcome] = useState(true)
  const [welcomeInput, setWelcomeInput] = useState('')
  const [splitRatio, setSplitRatio] = useState(50)
  // 提问框：手动拖过的高度，两个分屏共用；0 = 纯自动
  const [inputHeight, setInputHeight] = useState(0)

  useEffect(() => {
    try {
      const saved = parseInt(localStorage.getItem(INPUT_HEIGHT_KEY) || '', 10)
      if (Number.isFinite(saved) && saved > 0) setInputHeight(Math.min(Math.max(saved, INPUT_MIN_H), INPUT_MAX_H))
    } catch {}
  }, [])

  function changeInputHeight(h) {
    const next = Math.min(Math.max(Math.round(h), INPUT_MIN_H), INPUT_MAX_H)
    setInputHeight(next)
    try { localStorage.setItem(INPUT_HEIGHT_KEY, String(next)) } catch {}
  }

  // ===== 大纲侧边栏：宽度可拖拽、可折叠 =====
  const [outlineWidth, setOutlineWidth] = useState(SIDEBAR_DEFAULT)
  const [outlineCollapsed, setOutlineCollapsed] = useState(false)
  const [resizingSidebar, setResizingSidebar] = useState(false)

  // ===== 划词标记 =====
  const [highlights, setHighlights] = useState([])
  // 学习文档：正在读取的文件名 / 最近一次读取的错误或提示
  const [docBusy, setDocBusy] = useState('')
  const [docError, setDocError] = useState('')
  const [termMenu, setTermMenu] = useState(null)
  // 单击高亮词的即时解释卡片：{ term, x, y, content, loading, error }
  const [termTip, setTermTip] = useState(null)
  const termClickTimer = useRef(null)
  const explainCacheRef = useRef(new Map())
  const [collapsedIds, setCollapsedIds] = useState([])
  // 搜索：输入即查，命中的聊天记录定位后短暂高亮
  const [searchQuery, setSearchQuery] = useState('')
  const [searchLimit, setSearchLimit] = useState(SEARCH_PAGE_SIZE)
  const [searchScroll, setSearchScroll] = useState({ top: 0, height: 1, view: 1 })
  const [focusMsg, setFocusMsg] = useState(null)
  const searchInputRef = useRef(null)
  const searchPanelRef = useRef(null)
  const searchListRef = useRef(null)
  const searchResults = useMemo(() => searchOutline(outline, searchQuery), [outline, searchQuery])
  const visibleResults = useMemo(() => searchResults.slice(0, searchLimit), [searchResults, searchLimit])
  const isSearching = searchQuery.trim().length > 0
  const [markerPos, setMarkerPos] = useState(null)
  const [selectedText, setSelectedText] = useState('')
  const [selectionCtx, setSelectionCtx] = useState(null)

  // ===== 右键菜单 / 查重弹窗 / 知识图谱 =====
  const [contextMenu, setContextMenu] = useState(null)
  const [dupDialog, setDupDialog] = useState(null)
  // 删除单条聊天记录前先弹确认，避免误点常显的「删除」直接丢内容
  const [deleteConfirm, setDeleteConfirm] = useState(null)
  // 删除节点（整棵子树）前同样先确认
  const [deleteNodeConfirm, setDeleteNodeConfirm] = useState(null)
  useEffect(() => {
    if (!deleteConfirm && !deleteNodeConfirm) return
    const onKey = e => {
      if (e.key !== 'Escape') return
      setDeleteConfirm(null)
      setDeleteNodeConfirm(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [deleteConfirm, deleteNodeConfirm])
  const [graph, setGraph] = useState({ open: false, tab: 'chart', text: '', loading: false, error: '', tree: null, floaters: [], relations: [], count: 0, levels: 0, received: 0, view: { nodeOffsets: {}, relationCurves: {}, collapsed: [] }, signature: '', notice: '', scope: 'all', scopeLabel: '', cache: {}, termSets: {}, terms: [] })
  // 重新生成图谱时换 key，让画布丢掉上一张图的拖动坐标
  const [graphViewKey, setGraphViewKey] = useState(0)

  // ===== 持久化 =====
  // 纯本地：大纲、对话、界面状态都写在 localStorage，不经过任何服务端。
  // API Key 同样只留在浏览器，不进存档也不上传。
  const [hydrated, setHydrated] = useState(false)

  // ===== 亮暗主题 =====
  // 默认跟随系统；点按钮按「跟随系统 → 亮色 → 深色」循环，选择只留在浏览器本地。
  const [themeMode, setThemeMode] = useState('system')
  const [systemDark, setSystemDark] = useState(false)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY)
      if (saved === 'light' || saved === 'dark' || saved === 'system') setThemeMode(saved)
    } catch {}
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const sync = () => setSystemDark(mq.matches)
    sync()
    if (mq.addEventListener) {
      mq.addEventListener('change', sync)
      return () => mq.removeEventListener('change', sync)
    }
    mq.addListener(sync)
    return () => mq.removeListener(sync)
  }, [])
  const darkTheme = themeMode === 'dark' || (themeMode === 'system' && systemDark)
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', darkTheme ? 'dark' : 'light')
  }, [darkTheme])
  function cycleTheme() {
    const next = themeMode === 'system' ? 'light' : themeMode === 'light' ? 'dark' : 'system'
    setThemeMode(next)
    try { localStorage.setItem(THEME_STORAGE_KEY, next) } catch {}
  }
  const themeIcon = themeMode === 'system' ? '🖥️' : themeMode === 'light' ? '☀️' : '🌙'
  const themeLabel = themeMode === 'system' ? '跟随系统' : themeMode === 'light' ? '亮色模式' : '深色模式'

  function normalizeTree(list) {
  if (!Array.isArray(list)) return []
  return list.map(node => ({
    ...node,
    name: String(node?.name ?? '未命名'),
    messages: Array.isArray(node?.messages)
      ? node.messages.map(m => (m && m.attachment && (typeof m.attachment.text !== 'string' || typeof m.attachment.name !== 'string'))
        ? { ...m, attachment: null }
        : m)
      : [],
    // 学习文档：卡片挂在节点上，正文是原文，不进入对话消息
    doc: node?.doc && typeof node.doc.text === 'string' && (node.doc.text.trim() || node.doc.lost)
      ? {
          id: String(node.doc.id || ''),
          name: String(node.doc.name || '文档'),
          text: node.doc.text,
          chars: Number.isFinite(node.doc.chars) ? node.doc.chars : node.doc.text.length,
          truncated: !!node.doc.truncated,
          pages: Number.isFinite(node.doc.pages) ? node.doc.pages : 0,
          open: !!node.doc.open,
          lost: !!node.doc.lost,
          addedAt: Number.isFinite(node.doc.addedAt) ? node.doc.addedAt : 0,
        }
      : null,
    // 支线记忆的压缩结果：只认 { sig, text }，坏数据当没有，别让旧存档把页面弄白
    memory: node?.memory && typeof node.memory.text === 'string' && typeof node.memory.sig === 'string'
      ? { sig: node.memory.sig, text: node.memory.text.slice(0, BRANCH_MEMORY_MAX) }
      : null,
    // 本节点早期对话的要点：同样是 { sig, text }
    historyMemory: node?.historyMemory && typeof node.historyMemory.text === 'string' && typeof node.historyMemory.sig === 'string'
      ? {
          sig: node.historyMemory.sig,
          text: node.historyMemory.text.slice(0, HISTORY_MEMORY_MAX),
          count: Number.isFinite(node.historyMemory.count) ? node.historyMemory.count : 0,
          tail: typeof node.historyMemory.tail === 'string' ? node.historyMemory.tail : '',
        }
      : null,
    children: normalizeTree(node?.children),
  }))
}

function applySavedState(saved) {
    if (!saved || saved.version !== STORAGE_VERSION) return false
    const nodes = normalizeTree(saved.outline)
    setOutline(nodes)

    // 只恢复仍然存在的节点，避免删掉节点后留下悬空标签
    const validTabs = Array.isArray(saved.openTabs)
      ? saved.openTabs.filter(id => !!findNodeById(nodes, id))
      : []
    setOpenTabs(validTabs)
    setWelcome(typeof saved.welcome === 'boolean' ? saved.welcome : validTabs.length === 0)

    const rawPanes = Array.isArray(saved.panes) ? saved.panes : []
    const validPanes = rawPanes.map(p => ({
      ...p,
      tabId: p.tabId && findNodeById(nodes, p.tabId) ? p.tabId : null,
    }))
    let savedActivePaneId = 'pane-1'
    if (validPanes.length > 0) {
      setPanes(validPanes)
      const validActive = validPanes.some(p => p.id === saved.activePaneId)
      savedActivePaneId = validActive ? saved.activePaneId : validPanes[0].id
      setActivePaneId(savedActivePaneId)
    } else {
      setPanes([{ id: 'pane-1', tabId: null }])
      setActivePaneId('pane-1')
    }

    if (typeof saved.splitRatio === 'number') setSplitRatio(saved.splitRatio)
    if (Array.isArray(saved.highlights)) setHighlights(saved.highlights)
    if (typeof saved.outlineWidth === 'number') {
      setOutlineWidth(Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, saved.outlineWidth)))
    }
    if (typeof saved.outlineCollapsed === 'boolean') setOutlineCollapsed(saved.outlineCollapsed)
    setCollapsedIds(
      Array.isArray(saved.collapsedIds)
        ? saved.collapsedIds.filter(id => typeof id === 'string' && findNodeById(nodes, id))
        : []
    )

    // 上次的图谱：结构和拖动结果都还原，坏数据就当没有，别把页面弄白
    const restoredGraph = restoreGraph(saved.graph)
    if (restoredGraph) {
      const scope = graphScopeFor(nodes, validPanes.find(p => p.id === savedActivePaneId)?.tabId)
      const savedTerms = restoredGraph.termSets?.[scope.key]
      setGraph(g => ({
        ...g, ...restoredGraph,
        terms: savedTerms || Array.from(collectAllNames(scope.nodes)).filter(Boolean),
      }))
    }
    return true
  }

  function snapshot() {
    return {
      version: STORAGE_VERSION,
      outline, openTabs, panes, activePaneId, splitRatio, highlights,
      outlineWidth, outlineCollapsed, collapsedIds, welcome,
      graph: graph.tree
        ? {
            tree: graph.tree, floaters: graph.floaters, relations: graph.relations,
            view: graph.view, signature: graph.signature,
            scope: graph.scope,
            termSets: graph.termSets || {},
            // 当前范围的那份已经在顶层，cache 里只留别的范围，别让存档翻倍
            cache: Object.fromEntries(
              Object.entries(graph.cache || {}).filter(([key]) => key !== graph.scope)
            ),
          }
        : null,
    }
  }

  useEffect(() => {
    let localSaved = null
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      localSaved = raw ? JSON.parse(raw) : null
    } catch {}
    if (localSaved) applySavedState(localSaved)
    setHydrated(true)
    // 只在挂载时读一次本地存档
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!hydrated) return
    // 流式回答会高频触发，节流后再写，避免每 token 一次同步写盘
    const timer = setTimeout(() => {
      const data = snapshot()
      const json = JSON.stringify(data)
      try {
        localStorage.setItem(STORAGE_KEY, json)
        return
      } catch {}
      // 多半是文档正文把配额撑满了：剥掉正文再存一次，至少别让大纲整个丢失
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...data, outline: stripDocText(data.outline) }))
        setDocError(prev => prev || '本地存档放不下文档正文，刷新后需要重新打开这份文档。')
      } catch {}
    }, 400)
    return () => clearTimeout(timer)
    // snapshot 读取的是本次渲染的值，不需要进依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, outline, openTabs, panes, activePaneId, splitRatio, highlights, outlineWidth, outlineCollapsed, collapsedIds, welcome, graph])

  const menuRef = useRef(null)
  const tabsBarRef = useRef(null)
  const splitContainerRef = useRef(null)
  const renameInputRef = useRef(null)

  const [tabDrag, setTabDrag] = useState(null)
  const [draggingDivider, setDraggingDivider] = useState(false)
  const [paneDrag, setPaneDrag] = useState(null)

  // ===== 右键菜单关闭 =====
  useEffect(() => {
    function handleClickOutside(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) setContextMenu(null)
    }
    if (contextMenu) document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [contextMenu])

  function handleRightClick(e, nodeId) {
    e.preventDefault(); e.stopPropagation()
    setContextMenu({ x: e.clientX, y: e.clientY, nodeId })
  }

  // 行右侧的 ⋯ 按钮：菜单贴着按钮弹出，右边缘对齐，别跑出视口
  function handleNodeMenu(e, nodeId) {
    e.preventDefault(); e.stopPropagation()
    const r = e.currentTarget.getBoundingClientRect()
    const x = Math.max(8, Math.min(r.right - 132, window.innerWidth - 136))
    const y = Math.min(r.bottom + 4, window.innerHeight - 132)
    setContextMenu({ x, y, nodeId })
  }

  // ===== 重命名 =====
  const [renamingId, setRenamingId] = useState(null)
  const [renameValue, setRenameValue] = useState('')

  function startRename(nodeId, currentName) {
    setContextMenu(null)
    setRenamingId(nodeId)
    setRenameValue(plainName(currentName))
    requestAnimationFrame(() => { renameInputRef.current?.focus(); renameInputRef.current?.select() })
  }

  function confirmRename() {
    if (!renamingId) return
    const newName = renameValue.trim()
    if (newName) {
      setOutline(prev => {
        function rename(nodes) {
          return nodes.map(n => n.id === renamingId ? { ...n, name: newName } :
            n.children && n.children.length > 0 ? { ...n, children: rename(n.children) } : n)
        }
        return rename(prev)
      })
    }
    setRenamingId(null); setRenameValue('')
  }

  // ===== 删除节点 =====
  // 右键点「删除」先统计这棵子树，确认后才真正移除
  function askDeleteNode(targetId) {
    const target = findNodeById(outline, targetId)
    setContextMenu(null)
    if (!target) return
    let nodeCount = 0
    let msgCount = 0
    ;(function walk(n) {
      nodeCount += 1
      msgCount += (n.messages || []).length
      for (const child of n.children || []) walk(child)
    })(target)
    setDeleteNodeConfirm({
      id: targetId,
      name: target.name,
      nodeCount,
      childCount: (target.children || []).length,
      childNames: (target.children || []).slice(0, 4).map(c => c.name),
      msgCount,
    })
  }

  function deleteNode(targetId) {
    const ids = new Set(collectSubtreeIds(findNodeById(outline, targetId)))
    setOutline(prev => {
      function remove(nodes) {
        return nodes.filter(n => n.id !== targetId)
          .map(n => ({ ...n, children: n.children && n.children.length > 0 ? remove(n.children) : [] }))
      }
      return remove(prev)
    })
    // 整枝的标签与分屏一起关闭，避免留下指向已删节点的空标签
    setOpenTabs(prev => prev.filter(t => !ids.has(t)))
    const remaining = panes.filter(p => !ids.has(p.tabId))
    const nextPanes = remaining.length > 0 ? remaining : [{ id: 'pane-1', tabId: null }]
    setPanes(nextPanes)
    if (!nextPanes.some(p => p.id === activePaneId)) setActivePaneId(nextPanes[0].id)
    setContextMenu(null)
  }

  // ===== 标签 / pane 开关 =====
  function openInPane(nodeId, paneId = activePaneId) {
    setWelcome(false)
    expandAncestors(nodeId)
    setOpenTabs(prev => prev.includes(nodeId) ? prev : [...prev, nodeId])
    setPanes(prev => prev.map(p => p.id === paneId ? { ...p, tabId: nodeId } : p))
    setActivePaneId(paneId)
  }

  function closeTab(tabId, e) {
    e.stopPropagation()
    setOpenTabs(prev => prev.filter(t => t !== tabId))
    setPanes(prev => {
      const filtered = prev.filter(p => p.tabId !== tabId)
      if (filtered.length === 0) return [{ id: 'pane-1', tabId: openTabs.filter(t => t !== tabId)[0] || null }]
      return filtered
    })
  }

  function closePane(paneId) {
    setPanes(prev => {
      const filtered = prev.filter(p => p.id !== paneId)
      return filtered.length > 0 ? filtered : [{ id: 'pane-1', tabId: null }]
    })
    if (activePaneId === paneId) setActivePaneId(panes.find(p => p.id !== paneId)?.id || null)
  }

  function splitPane(tabId, side) {
    setPanes(prev => {
      if (prev.length === 1) {
        const newPane = { id: 'pane-' + Date.now(), tabId }
        return side === 'left' ? [newPane, prev[0]] : [prev[0], newPane]
      }
      const copy = [...prev]
      if (side === 'left') copy[0] = { ...copy[0], tabId }
      else copy[1] = { ...copy[1], tabId }
      return copy
    })
    setOpenTabs(prev => prev.includes(tabId) ? prev : [...prev, tabId])
  }

  // ===== 标签拖拽（排序 / 下拖分屏） =====
  function handleTabMouseDown(e, tabId) {
    e.preventDefault()
    setTabDrag({ tabId, startX: e.clientX, startY: e.clientY, mode: 'pending', dropSide: null, moved: false })
  }

  useEffect(() => {
    if (!tabDrag) return
    function onMove(e) {
      const dx = e.clientX - tabDrag.startX
      const dy = e.clientY - tabDrag.startY
      let mode = tabDrag.mode
      let dropSide = tabDrag.dropSide
      if (mode === 'pending') {
        if (dy > 25) mode = 'split'
        else if (Math.abs(dx) > 5) mode = 'sort'
      }
      if (mode === 'sort' && tabsBarRef.current) {
        const children = Array.from(tabsBarRef.current.children)
        let targetIndex = openTabs.length - 1
        for (let i = 0; i < children.length; i++) {
          const r = children[i].getBoundingClientRect()
          if (e.clientX < r.left + r.width / 2) { targetIndex = i; break }
          targetIndex = i + 1
        }
        setOpenTabs(prev => {
          const without = prev.filter(t => t !== tabDrag.tabId)
          const idx = Math.min(targetIndex, without.length)
          return [...without.slice(0, idx), tabDrag.tabId, ...without.slice(idx)]
        })
      }
      if (mode === 'split' && splitContainerRef.current) {
        const r = splitContainerRef.current.getBoundingClientRect()
        dropSide = e.clientX < r.left + r.width / 2 ? 'left' : 'right'
      }
      setTabDrag(prev => prev ? { ...prev, mode, dropSide, moved: true } : null)
    }
    function onUp() {
      if (tabDrag.mode === 'split' && tabDrag.dropSide) splitPane(tabDrag.tabId, tabDrag.dropSide)
      else if (tabDrag.mode === 'pending' && !tabDrag.moved) openInPane(tabDrag.tabId)
      setTabDrag(null)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    return () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp) }
  }, [tabDrag, openTabs])

  // ===== 分屏 pane 拖拽换位 =====
  function handlePaneDragStart(e, paneId) {
    if (e.target.closest('.pane-close')) return
    if (panes.length !== 2) return
    setPaneDrag({ dragId: paneId, overId: null, startX: e.clientX, startY: e.clientY, active: false })
  }

  useEffect(() => {
    if (!paneDrag) return
    function onMove(e) {
      const dx = Math.abs(e.clientX - paneDrag.startX)
      const dy = Math.abs(e.clientY - paneDrag.startY)
      const active = dx > 5 || dy > 5
      let overId = null
      if (active && splitContainerRef.current && panes.length === 2) {
        const r = splitContainerRef.current.getBoundingClientRect()
        const midX = r.left + r.width * (splitRatio / 100)
        overId = e.clientX < midX ? panes[0].id : panes[1].id
      }
      setPaneDrag(prev => prev ? { ...prev, active: prev.active || active, overId } : null)
    }
    function onUp() {
      if (paneDrag.active && paneDrag.overId && paneDrag.overId !== paneDrag.dragId) {
        swapPanes(paneDrag.dragId, paneDrag.overId)
      }
      setPaneDrag(null)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    return () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp) }
  }, [paneDrag, panes, splitRatio])

  function swapPanes(idA, idB) {
    setPanes(prev => {
      const i = prev.findIndex(p => p.id === idA)
      const j = prev.findIndex(p => p.id === idB)
      if (i === -1 || j === -1) return prev
      const copy = [...prev]
      const tmp = copy[i]; copy[i] = copy[j]; copy[j] = tmp
      return copy
    })
    setSplitRatio(r => 100 - r)
    setActivePaneId(idA)
  }

  // ===== 分隔条拖拽 =====
  function handleDividerDown(e) {
    e.preventDefault()
    setDraggingDivider(true)
  }

  useEffect(() => {
    if (!draggingDivider) return
    function onMove(e) {
      if (!splitContainerRef.current) return
      const r = splitContainerRef.current.getBoundingClientRect()
      let ratio = ((e.clientX - r.left) / r.width) * 100
      ratio = Math.max(20, Math.min(80, ratio))
      setSplitRatio(ratio)
    }
    function onUp() { setDraggingDivider(false) }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    return () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp) }
  }, [draggingDivider])

  // ===== 侧边栏宽度拖拽 =====
  useEffect(() => {
    if (!resizingSidebar) return
    function onMove(e) {
      setOutlineWidth(clampSidebarWidth(e.clientX))
    }
    function onUp() { setResizingSidebar(false) }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    return () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [resizingSidebar])

  // 窗口变窄时不要让大纲吃掉半屏以上
  function clampSidebarWidth(w) {
    const max = Math.min(SIDEBAR_MAX, Math.round(window.innerWidth * 0.5))
    return Math.max(SIDEBAR_MIN, Math.min(max, w))
  }

  // ===== 高亮词操作菜单 =====
  useEffect(() => {
    if (!termMenu) return
    function onDown(e) {
      if (e.target.closest('[data-testid="hl-menu"]') || e.target.closest('.hl-term')) return
      setTermMenu(null)
    }
    function onKey(e) { if (e.key === 'Escape') setTermMenu(null) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [termMenu])

  // 单击解释卡片：点空白处或 Esc 关闭
  useEffect(() => {
    if (!termTip) return
    function onDown(e) {
      if (e.target.closest('[data-testid="term-tip"]') || e.target.closest('.hl-term')) return
      setTermTip(null)
    }
    function onKey(e) { if (e.key === 'Escape') setTermTip(null) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [termTip])

  // ===== 高亮词：单击解释 / 右键菜单 / 双击跳转 =====
  // 取术语所在的上下文片段，帮助模型贴着当前内容解释
  function termContextText(mark, parentTabId) {
    if (!mark.msgId) return ''
    const msg = findMessages(outline, parentTabId).find(m => m.id === mark.msgId)
    const raw = String(msg?.text || '')
    if (!raw) return ''
    const plain = raw.replace(/[*_`#>|]/g, '')
    const at = plain.indexOf(mark.term || mark.text)
    if (at < 0) return plain.slice(0, 140)
    return plain.slice(Math.max(0, at - 60), Math.min(plain.length, at + 160))
  }

  async function explainTerm(mark, x, y, parentTabId) {
    const key = String(mark.term || mark.text || '').trim()
    if (!key) return
    if (!apiKey && llmConfig.provider !== 'ollama') { setShowSettings(true); return }

    const left = Math.max(8, Math.min(x, window.innerWidth - 336))
    const top = Math.max(8, Math.min(y + 14, window.innerHeight - 380))
    const cached = explainCacheRef.current.get(key)
    if (cached) {
      setTermTip({ term: key, x: left, y: top, content: cached, loading: false, error: '', parentTabId, menu: false })
      return
    }

    setTermTip({ term: key, x: left, y: top, content: '', loading: true, error: '', parentTabId, menu: false })
    const context = termContextText(mark, parentTabId)
    try {
      let acc = ''
      await streamChat([
        { role: 'system', content: TERM_EXPLAIN_PROMPT },
        { role: 'user', content: context ? `术语：${key}\n\n它出现的上下文：${context}` : `术语：${key}` },
      ], apiKey, delta => {
        acc += delta
        setTermTip(t => (t && t.term === key ? { ...t, content: acc } : t))
      }, llmConfig)
      const text = acc.trim()
      if (text) explainCacheRef.current.set(key, text)
      setTermTip(t => (t && t.term === key ? { ...t, loading: false, content: text } : t))
    } catch (err) {
      setTermTip(t => (t && t.term === key ? { ...t, loading: false, error: explainChatError(err) } : t))
    }
  }

  // 单击要等一小会儿：期间来第二下就交给双击，避免双击时先闪一个解释
  function handleTermClick(mark, e, parentTabId) {
    if (e.detail > 1) return
    if (termClickTimer.current) clearTimeout(termClickTimer.current)
    const { clientX, clientY } = e
    termClickTimer.current = setTimeout(() => {
      termClickTimer.current = null
      explainTerm(mark, clientX, clientY, parentTabId)
    }, TERM_CLICK_DELAY)
  }

  // 高亮词对应的节点：「加入大纲」加在当前节点的子节点里，先看这里，再找整棵大纲
  function findTermNode(term, parentTabId) {
    const key = plainName(term)
    if (!key) return null
    const parent = findNodeById(outline, parentTabId)
    const local = (parent?.children || []).find(c => plainName(c.name) === key)
    return local || findNodeByName(outline, key)
  }

  function handleTermDoubleClick(mark, e, parentTabId) {
    if (termClickTimer.current) {
      clearTimeout(termClickTimer.current)
      termClickTimer.current = null
    }
    const key = plainName(mark.term || mark.text)
    if (!key) return
    const target = findTermNode(key, parentTabId)
    if (!target) return
    setTermTip(null)
    openInPane(target.id)
  }

  function openTermMenu(mark, e, parentTabId) {
    setTermTip(null)
    setTermMenu({ ...mark, x: e.clientX, y: e.clientY, parentTabId })
  }

  // ===== 划词标记 =====
  function handleMouseUp(e) {
    if (e.target.closest('.marker-btn') || e.target.closest('.hl-term')) return
    const sel = window.getSelection()
    const text = sel.toString().trim()
    if (text.length > 0) {
      const range = sel.getRangeAt(0)
      const rect = range.getBoundingClientRect()
      setSelectedText(text)
      setSelectionCtx(resolveSelectionCtx(range))
      setMarkerPos({ x: rect.left + rect.width / 2, y: rect.top - 10 })
    } else { setMarkerPos(null); setSelectionCtx(null) }
  }

  function handleMouseDown(e) {
    if (!e.target.closest('.marker-btn')) { setMarkerPos(null); setSelectionCtx(null) }
  }

  // 划词浮条上的「复制」：只写剪贴板，不改动正文与高亮
  async function copySelection() {
    if (!selectedText) return
    await copyTextToClipboard(selectedText)
    setMarkerPos(null)
    setSelectionCtx(null)
    window.getSelection()?.removeAllRanges()
  }

  // 高亮词右键菜单里的「复制」：复制这段高亮对应的原文，高亮本身不动
  async function copyTermText(text) {
    await copyTextToClipboard(text)
  }

  function markText(color = 'yellow') {
    if (!selectedText) return
    const ctx = selectionCtx
    if (!ctx) {
      // 没有消息上下文（理论上不会发生）：退化为按词标记
      if (!highlights.some(h => h.text === selectedText && !h.msgId)) {
        setHighlights([...highlights, { text: selectedText, color }])
      }
    } else {
      const first = ctx.fragments[0]
      const hit = highlights.find(h => h.msgId === ctx.msgId && h.nodeId === ctx.nodeId && h.index === first.index && h.text === first.text)
      if (hit) {
        // 同一处再次标记 = 换色，不重复添加
        const gid = hit.groupId
        setHighlights(prev => prev.map(h => ((gid ? h.groupId === gid : sameHighlight(h, hit)) ? { ...h, color } : h)))
      } else {
        const groupId = 'hg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
        const records = ctx.fragments.map(f => ({
          text: f.text,
          display: selectedText,
          groupId,
          msgId: ctx.msgId,
          nodeId: ctx.nodeId,
          index: f.index,
          color,
        }))
        setHighlights([...highlights, ...records])
      }
    }
    setMarkerPos(null); setSelectionCtx(null); window.getSelection().removeAllRanges()
  }

  // ===== 查重 / 唯一命名 =====
  function collectAllNames(nodes) {
    const set = new Set()
    function walk(ns) {
      for (const n of ns) {
        set.add(plainName(n.name))
        if (n.children && n.children.length > 0) walk(n.children)
      }
    }
    walk(nodes)
    return set
  }

  function generateUniqueName(nodes, base) {
    const names = collectAllNames(nodes)
    if (!names.has(base)) return base
    let i = 1
    while (names.has(`${base}（${i}）`)) i++
    return `${base}（${i}）`
  }

  function findNodeByName(nodes, name) {
    for (const n of nodes) {
      if (plainName(n.name) === name) return n
      if (n.children && n.children.length > 0) {
        const f = findNodeByName(n.children, name)
        if (f) return f
      }
    }
    return null
  }

  // 导入学习文档：和附件不同，这份原文只给自己读，不进入对话，也不发给模型
  async function importDocument(file, tabId) {
    if (!file) return
    setDocError('')
    setDocBusy(file.name)
    try {
      const { extractDocument } = await import('../lib/read-document.js')
      const parsed = await extractDocument(file)
      const doc = {
        id: 'doc-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        name: file.name,
        text: parsed.text,
        chars: parsed.chars,
        truncated: parsed.truncated,
        pages: parsed.pages,
        open: true,
        addedAt: Date.now(),
      }
      if (parsed.warning) setDocError(parsed.warning)
      if (tabId) {
        setOutline(prev => patchNodeDoc(prev, tabId, doc))
        return
      }
      // 欢迎页导入：文档自己成为一个根节点，名字取文件名去掉扩展名
      const base = file.name.replace(/\.[^.]+$/, '').trim() || '未命名文档'
      const name = generateUniqueName(outline, base)
      const id = 'n-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
      setOutline(prev => [...prev, { id, name, children: [], messages: [], doc }])
      setOpenTabs(prev => (prev.includes(id) ? prev : [...prev, id]))
      setPanes(prev => prev.map(p => (p.id === activePaneId ? { ...p, tabId: id } : p)))
      setWelcome(false)
    } catch (err) {
      setDocError(err?.message || '读取文档失败，换个文件再试。')
    } finally {
      setDocBusy('')
    }
  }

  function toggleDoc(nodeId, open) {
    setOutline(prev => patchNodeDoc(prev, nodeId, d => (d ? { ...d, open } : d)))
  }

  function removeDoc(nodeId) {
    setOutline(prev => patchNodeDoc(prev, nodeId, () => null))
  }

  function addChildToNode(parentTabId, term, focus = false) {
    if (!parentTabId) return
    const existing = findNodeByName(outline, term)
    if (existing) {
      const nextName = generateUniqueName(outline, term)
      setDupDialog({ term, existingNodeId: existing.id, parentTabId, nextName, focus })
      return
    }
    actuallyAddChild(parentTabId, term, focus)
  }

  function actuallyAddChild(parentTabId, term, focus = false) {
    setCollapsedIds(prev => prev.filter(id => id !== parentTabId))
    const finalName = `✨ ${generateUniqueName(outline, term)}`
    const newChild = { id: 'n-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6), name: finalName, children: [], messages: [] }
    setOutline(prev => {
      function insert(nodes) {
        return nodes.map(n => n.id === parentTabId ? { ...n, children: [...n.children, newChild] } :
          n.children && n.children.length > 0 ? { ...n, children: insert(n.children) } : n)
      }
      return insert(prev)
    })
    if (focus) openInPane(newChild.id)
    return newChild
  }

  // 每次改关键词都回到第一页、回到顶部，避免停留在上一次的浏览位置
  function changeSearchQuery(value) {
    setSearchQuery(value)
    setSearchLimit(SEARCH_PAGE_SIZE)
    setSearchScroll({ top: 0, height: 1, view: 1 })
  }

  useEffect(() => {
    if (!isSearching) return
    function onMouseDown(e) {
      if (searchPanelRef.current && searchPanelRef.current.contains(e.target)) return
      if (searchInputRef.current && searchInputRef.current.contains(e.target)) return
      setSearchQuery('')
      setSearchLimit(SEARCH_PAGE_SIZE)
      setSearchScroll({ top: 0, height: 1, view: 1 })
    }
    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [isSearching])

  useEffect(() => {
    const el = searchListRef.current
    if (!el) return
    function measure() {
      setSearchScroll({ top: el.scrollTop, height: el.scrollHeight, view: el.clientHeight })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [visibleResults.length, isSearching])

  function jumpToSearchResult(result) {
    expandAncestors(result.nodeId)
    openInPane(result.nodeId)
    if (result.msgId) setFocusMsg({ id: result.msgId, keyword: searchQuery.trim(), ticket: Date.now() })
    changeSearchQuery('')
    // 结果可能落在很长的树里：把对应行滚进视野
    setTimeout(() => {
      const row = document.querySelector(`[data-testid="outline-node"][data-node-id="${result.nodeId}"]`)
      if (row) row.scrollIntoView({ block: 'nearest' })
    }, 0)
  }

  useEffect(() => {
    function onKey(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOutlineCollapsed(false)
        setTimeout(() => searchInputRef.current?.focus(), 0)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // 命中后由 PaneView 自己把那条消息滚到中间（分屏时也不会滚错标签）；这里只负责 1.6 秒后取消描边
  useEffect(() => {
    if (!focusMsg) return
    const timer = setTimeout(() => setFocusMsg(null), 1600)
    return () => clearTimeout(timer)
  }, [focusMsg])

  function toggleCollapse(nodeId) {
    setCollapsedIds(prev => prev.includes(nodeId) ? prev.filter(id => id !== nodeId) : [...prev, nodeId])
  }

  // 打开某个节点时，把它所有被收起的祖先展开，否则用户看不到当前节点
  function expandAncestors(nodeId) {
    setCollapsedIds(prev => {
      if (prev.length === 0) return prev
      const ancestors = []
      function walk(nodes, path) {
        for (const n of nodes) {
          if (n.id === nodeId) { ancestors.push(...path); return true }
          if (n.children && n.children.length > 0 && walk(n.children, [...path, n.id])) return true
        }
        return false
      }
      walk(outline, [])
      const next = prev.filter(id => !ancestors.includes(id))
      return next.length === prev.length ? prev : next
    })
  }

  // 从右键菜单新建一个空节点：立刻可命名，并直接打开它的标签
  function addEmptyBranch(parentId) {
    setContextMenu(null)
    if (!parentId) return
    const name = generateUniqueName(outline, '新分支')
    const newId = 'n-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)
    const newChild = { id: newId, name, children: [], messages: [] }
    setOutline(prev => {
      function insert(nodes) {
        return nodes.map(n => n.id === parentId ? { ...n, children: [...n.children, newChild] } :
          n.children && n.children.length > 0 ? { ...n, children: insert(n.children) } : n)
      }
      return insert(prev)
    })
    setCollapsedIds(prev => prev.filter(id => id !== parentId))
    openInPane(newId)
    startRename(newId, name)
  }

  // ===== 自由对话：欢迎页开聊，对话落成一个新的根节点 =====
  const welcomeSuggestions = useMemo(() => {
    const names = outline.map(n => plainName(n.name)).filter(Boolean)
    const [a = '这个主题', b = a] = names
    return [
      `用一个生活里的例子解释${a}`,
      `${b}和我正在学的内容有什么关系？`,
      `帮我把${a}拆成一周的学习计划`,
    ]
  }, [outline])

  function startFreeChat(text, attachment = null) {
    const raw = (text || '').trim()
    const att = storedAttachment(attachment)
    // 只丢文件不写字也允许，和节点对话里一致
    const body = raw || defaultAttachmentAsk(att)
    if (!body) return
    if (!apiKey && llmConfig.provider !== 'ollama') { setShowSettings(true); return }

    // 标题取第一行有内容的文字，去掉 Markdown 记号，太长就截断
    const firstLine = body.split('\n').map(l => l.replace(/^[#>*\-\s]+/, '').trim()).find(Boolean) || '新对话'
    const title = firstLine.length > 18 ? firstLine.slice(0, 18) + '…' : firstLine
    const name = generateUniqueName(outline, title)
    const newId = 'n-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)
    const node = { id: newId, name, children: [], messages: [] }

    setOutline(prev => [...prev, node])
    setCollapsedIds(prev => prev.filter(id => id !== newId))
    openInPane(newId)
    setWelcome(false)
    setWelcomeInput('')
    sendMessage(newId, body, attachment)
  }

  // ===== 🤖 发送消息（流式） =====
  // 本节点较早的对话：压成早期要点，缓存按对话指纹判断（纯本地计算 + 必要时一次请求）
  async function ensureHistoryDigest(nodeId, turns) {
    if (turns.length === 0) return ''
    const node = findNodeById(outline, nodeId)
    const old = node?.historyMemory
    const sig = messagesSignature(turns)
    if (old?.sig === sig) return old.text

    const tail = turns[turns.length - 1].text.slice(-24)
    // 早期窗口只是往后滑了几条：把新滑出的内容本地接在旧要点后面，不重复请求模型
    if (old && typeof old.count === 'number' && old.count > 0 && old.count < turns.length &&
      old.tail && turns[old.count - 1]?.text.slice(-24) === old.tail) {
      const added = turns.slice(old.count)
      const addedChars = added.reduce((n, t) => n + t.text.length, 0)
      if (addedChars <= 1200) {
        const extra = extractDigest(added, 200)
        const text = `${old.text}${extra ? `；${extra}` : ''}`.slice(0, HISTORY_MEMORY_MAX)
        const memory = { sig, text, count: turns.length, tail }
        setOutline(prev => setNodeHistoryMemory(prev, nodeId, memory))
        return text
      }
    }

    let text = ''
    try {
      text = await withTimeout(
        digestConversation(turns, apiKey, llmConfig, { prompt: HISTORY_DIGEST_PROMPT, balanced: true }),
        DIGEST_TIMEOUT_MS
      )
    } catch { text = '' }
    if (!text) text = extractDigest(turns, HISTORY_MEMORY_LIMIT)
    const memory = { sig, text: text.slice(0, HISTORY_MEMORY_MAX), count: turns.length, tail }
    setOutline(prev => setNodeHistoryMemory(prev, nodeId, memory))
    return memory.text
  }

  // 需要压缩的上级节点逐个处理；失败就退回本地抽取，绝不阻塞提问
  async function ensureBranchDigests(plan) {
    const results = {}
    const need = plan.items.filter(item =>
      item.mode === 'digest' &&
      (!item.memory || item.memory.sig !== messagesSignature(item.turns))
    )
    if (need.length === 0) return results
    await Promise.all(need.map(async item => {
      let text = ''
      try {
        text = await withTimeout(digestConversation(item.turns, apiKey, llmConfig), DIGEST_TIMEOUT_MS)
      } catch { text = '' }
      if (!text) text = extractDigest(item.turns)
      const memory = { sig: messagesSignature(item.turns), text: text.slice(0, BRANCH_MEMORY_MAX) }
      results[item.nodeId] = memory.text
      setOutline(prev => setNodeMemory(prev, item.nodeId, memory))
    }))
    return results
  }

  // 把「已有对话 + 本次提问」发给模型，流式结果写进 targetMsgId 对应的气泡。
  async function runChat(tabId, { historyMessages = [], userText = '', attachment = null, visionUrl = '', targetMsgId }) {
    // 支线记忆 + 早期要点：长对话先压成要点（有缓存就直接用，不重复调用模型）
    const branchPlan = branchMemoryPlan(outline, tabId)
    const digests = await ensureBranchDigests(branchPlan)
    const memoryBlock = buildBranchMemoryBlock(branchPlan, digests)
    const { recent, earlyTurns } = planHistoryWindow(historyMessages)
    const history = recent.map(m => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: messageContent(m) }))

    const earlyMemo = await ensureHistoryDigest(tabId, earlyTurns)
    const earlyBlock = earlyMemo
      ? `【本节点早期讨论】\n${earlyMemo}\n（以上是更早的对话，最近几轮原文附在后面；两者冲突时以原文为准）`
      : ''

    const messages = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...(memoryBlock ? [{ role: 'system', content: memoryBlock }] : []),
      ...(earlyBlock ? [{ role: 'system', content: earlyBlock }] : []),
      ...history,
      {
        role: 'user',
        content: visionUrl
          ? [
              { type: 'text', text: userText },
              { type: 'image_url', image_url: { url: visionUrl } },
            ]
          : attachment && attachment.text
            ? `${userText}\n\n【附件：${attachment.name}】\n${attachment.text}`
            : userText,
      },
    ]

    try {
      await streamChat(messages, apiKey, delta => {
        setOutline(prev => updateNodeMessage(prev, tabId, targetMsgId, m => ({
          ...m, text: (m.text || '') + delta, loading: false
        })))
      }, llmConfig)
      setOutline(prev => updateNodeMessage(prev, tabId, targetMsgId, m => ({
        ...m, loading: false, streaming: false
      })))
    } catch (err) {
      setOutline(prev => updateNodeMessage(prev, tabId, targetMsgId, m => ({
        ...m, loading: false, streaming: false, error: true,
        text: `❌ 请求失败：${explainChatError(err)}`
      })))
    }
  }

  async function sendMessage(tabId, text, attachment = null) {
    if (!text.trim() || !tabId) return
    if (!apiKey && llmConfig.provider !== 'ollama') { setShowSettings(true); return }

    const userText = text.trim()
    // 进消息的附件不含原图；原图只在这一次请求里用
    const att = storedAttachment(attachment)
    const visionUrl = att && att.mode === 'vision' && attachment?.dataUrl ? attachment.dataUrl : ''
    const tempId = 'tmp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7)
    // 历史上下文：最近几轮原文 + 更早的早期要点，避免长对话无限膨胀
    const completed = findMessages(outline, tabId)
      .filter(m => !m.loading && !m.error && !m.streaming)

    // 立即上屏：用户消息 + 流式占位气泡
    setOutline(prev => appendMessages(prev, tabId, [
      { role: 'user', text: userText, ...(att ? { attachment: att } : {}) },
      { role: 'ai', text: '', loading: true, streaming: true, id: tempId }
    ]))

    await runChat(tabId, { historyMessages: completed, userText, attachment: att, visionUrl, targetMsgId: tempId })
  }

  // 点「删除」先弹出确认，记住要删的是哪一条，确认后再真正移除
  function askDeleteMessage(tabId, index) {
    const msg = findMessages(outline, tabId)[index]
    if (!msg) return
    const raw = (msg.text || '').replace(/\s+/g, ' ').trim()
    setDeleteConfirm({
      tabId, index, role: msg.role,
      preview: raw.length > 80 ? `${raw.slice(0, 80)}…` : raw,
      attachment: msg.attachment?.name || '',
    })
  }

  // 删除单条消息：只移除这一条，并清掉挂在它上面的高亮
  function deleteMessage(tabId, index) {
    const messages = findMessages(outline, tabId)
    const msg = messages[index]
    if (!msg) return
    // 旧存档里的消息可能没有 id，高亮按「i+序号」记录；删掉一条后要把后面的序号前移
    const oldMid = msg.id || ('i' + index)
    const remap = new Map()
    messages.forEach((m, j) => {
      if (j > index && !m.id) remap.set('i' + j, 'i' + (j - 1))
    })
    setHighlights(prev => prev
      .filter(h => h.msgId !== oldMid)
      .map(h => (remap.has(h.msgId) ? { ...h, msgId: remap.get(h.msgId) } : h)))
    setOutline(prev => removeNodeMessageAt(prev, tabId, index))
  }

  // ===== 🕸️ 生成知识图谱：让模型吐结构化 nodes/edges，前端画成关系图 =====
  async function generateGraph(force = false) {
    if (!apiKey) { setShowSettings(true); return }
    // 只按当前打开的这一枝生成，别的主题不混进来
    const scope = graphScopeFor(outline, panes.find(p => p.id === activePaneId)?.tabId)
    const scopeTerm = scope.key === 'all' ? '' : scope.label
    // 词表：优先用这一范围上次编辑过的，没有就用这一枝大纲里的名词
    const fallbackTerms = Array.from(collectAllNames(scope.nodes)).filter(Boolean)
    const terms = dedupeTermList(normalizeTermList(graph.termSets?.[scope.key]?.length ? graph.termSets[scope.key] : fallbackTerms))
    const nextTermSets = { ...(graph.termSets || {}), [scope.key]: terms }
    // 少于 3 个名词画不出层级（解析层也要求至少 3 个节点），先提示别白花一次 token
    if (terms.length < 3) {
      setGraph(g => ({
        ...g, open: true, tab: 'terms', terms, termSets: nextTermSets, error: '', notice:
          terms.length === 0
            ? `「${scope.label}」这一枝还没有词，先在下面的选词表里添几个。`
            : `选词表只有 ${terms.length} 个词，至少要有 3 个才能画出层级图，先多添几个词。`
      }))
      return
    }
    const signature = graphSignature(scope.key, scope.nodes, terms)
    const cached = graph.cache && graph.cache[scope.key]
    // 这一枝没变就直接打开上次的图，省一次模型调用
    if (!force && cached && cached.signature === signature) {
      setGraph(g => ({
        ...g,
        ...cached,
        open: true, tab: 'chart', terms, termSets: nextTermSets,
        error: '',
        scope: scope.key,
        scopeLabel: scope.label,
        cache: { ...(g.cache || {}), [scope.key]: cached },
        notice: scope.fellBack
          ? `「${scope.leafName}」还没有子概念，按上一层主题「${scope.label}」打开上次的图。`
          : `「${scope.label}」没有变化，沿用上次的图；改过节点后才会重新生成。`
      }))
      return
    }
    const termIndex = buildTermIndex(terms)

    setGraphViewKey(k => k + 1)
    setGraph(g => ({
      ...g, open: true, tab: 'chart', text: '', loading: true, error: '', notice: '',
      tree: null, floaters: [], relations: [], count: 0, levels: 0, received: 0,
      view: { nodeOffsets: {}, relationCurves: {}, collapsed: [] },
      signature: '', scope: scope.key, scopeLabel: scope.label, terms, termSets: nextTermSets
    }))

    const messages = [
      { role: 'system', content: '你是学科知识框架构建器。只输出严格 JSON，不要代码块，不要任何解释文字。' },
      {
        role: 'user',
        content: `以下是用户在学习过程中随手记下的名词（顺序是学习顺序，不代表学科结构）：${terms.join('、')}。

请把它们重新整理成一份「学科知识框架」，只输出 JSON，格式：
{"root":{"label":"列表里最概括的名词","note":"一句话说明","children":[{"label":"列表里的名词","note":"一句话说明","children":[{"label":"列表里的名词","note":"一句话说明","children":[]}]}]},"relations":[{"from":"名词A","to":"名词B","type":"相关","note":"一句话说明"}]}

要求：
${scopeTerm && terms.includes(scopeTerm) ? `0. 本图主题是「${scopeTerm}」，它必须出现在框架里，优先作为根节点；\n` : ''}1. 按学科内在的上下位关系分层：领域 → 子领域 → 核心概念 → 具体方法/定理；不要沿用用户的学习顺序，也不要照抄大纲的父子关系；
2. 只有一个根节点；3 到 4 层为宜，最多 5 层；
3. 尽量覆盖上面列出的全部名词，但节点名称必须原样取自该列表，一个字都不要改：禁止新增、翻译、缩写或补充任何未列出的概念；需要上位层级时，从列表里挑一个最能概括的当根；总节点不超过 28 个；
4. 同一层内概念的抽象粒度要一致，同级之间不要重叠或包含；
5. 每个节点（包括根）都写一句不超过 50 字的中文解释；
6. label 用名词短语，不要写句子；
7. 想不出内容的分支直接省略，不要输出「新分支」「新节点」「其他」这类占位词；
8. 再给 3 到 6 条跨分支关系放进 relations：{"from":"名词A","to":"名词B","type":"前置|包含|相关|对比|应用","note":"不超过 30 字的说明"}；from/to 必须原样取自上面的名词列表，同一对节点只写一次，关系要真的成立，不要为了凑数硬编；
9. 只输出 JSON，不要代码块，不要解释文字。`
      }
    ]

    let acc = ''
    try {
      await streamChat(messages, apiKey, delta => {
        acc += delta
        setGraph(g => ({ ...g, text: acc, received: acc.length }))
      }, llmConfig)
      const rawParsed = parseGraphPayload(acc, termIndex)
      // 模型偶尔会漏掉当前范围主题，兜底补成根，别让「在 X 里生成」的图里没有 X
      const parsed = scopeTerm && terms.includes(scopeTerm)
        ? ensureScopeRoot(rawParsed, scopeTerm)
        : rawParsed
      if (parsed) {
        const entry = {
          tree: parsed.tree, floaters: parsed.floaters, relations: parsed.relations,
          count: parsed.count, levels: parsed.levels,
          view: { nodeOffsets: {}, relationCurves: {}, collapsed: [] }, signature
        }
        setGraph(g => ({
          ...g, loading: false, ...entry, scope: scope.key, scopeLabel: scope.label,
          cache: { ...(g.cache || {}), [scope.key]: entry }
        }))
      } else {
        // 模型没按结构返回：降级成文本，至少别让用户看到一坨 JSON 或空白
        setGraph(g => ({ ...g, loading: false }))
      }
    } catch (err) {
      setGraph(g => ({ ...g, loading: false, error: explainChatError(err) }))
    }
  }

  // ===== 选词表编辑：只改词表，不碰大纲；按「按此生成」才出图 =====
  function setGraphTerms(updater) {
    setGraph(g => {
      const raw = typeof updater === 'function' ? updater(g.terms || []) : updater
      // 编辑中保留空串，让用户能清空重打；换行和超长在这里就截掉
      const terms = (Array.isArray(raw) ? raw : []).slice(0, 60)
        .map(t => String(t ?? '').replace(/[\r\n]+/g, ' ').slice(0, 40))
      return {
        ...g, terms, notice: '',
        termSets: { ...(g.termSets || {}), [g.scope]: terms },
      }
    })
  }

  function resetGraphTerms() {
    const scope = graphScopeFor(outline, panes.find(p => p.id === activePaneId)?.tabId)
    setGraphTerms(Array.from(collectAllNames(scope.nodes)).filter(Boolean))
  }

  // 拖动结束才提交一次，拖动过程中由图谱组件自己维护临时坐标
  function commitGraphView(view) {
    // 当前这份要同时更新到它所属的范围，切走再切回来拖动位置才不丢
    setGraph(g => {
      const key = g.scope
      const cache = key && g.cache && g.cache[key]
        ? { ...g.cache, [key]: { ...g.cache[key], view } }
        : g.cache
      return { ...g, view, cache }
    })
  }

  function exportGraphSvg() {
    if (!graph.tree) return
    const result = buildGraphSvg(graph.tree, graph.floaters, graph.relations, graph.view)
    if (!result) return
    const stamp = new Date().toISOString().slice(0, 10)
    const safeTitle = result.title.replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 40) || '知识图谱'
    const blob = new Blob([result.svg], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${safeTitle} 知识图谱 ${stamp}.svg`
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  // ===== 大纲长按拖拽 =====
  const [dragState, setDragState] = useState(null)
  const [isDragging, setIsDragging] = useState(false)
  const longPressTimer = useRef(null)

  function handleDragStart(e, nodeId) {
    if (e.button !== 0) return
    longPressTimer.current = setTimeout(() => {
      setIsDragging(true)
      setDragState({ dragId: nodeId, overId: null, position: null })
    }, 500)
  }

  function handleDragEnd() {
    if (longPressTimer.current) { clearTimeout(longPressTimer.current); longPressTimer.current = null }
  }

  useEffect(() => {
    if (!isDragging) return
    function onUp() {
      if (dragState?.dragId && dragState?.overId && dragState?.position) {
        moveNode(dragState.dragId, dragState.overId, dragState.position)
      }
      setIsDragging(false); setDragState(null)
    }
    window.addEventListener('mouseup', onUp)
    return () => window.removeEventListener('mouseup', onUp)
  }, [isDragging, dragState])

  function moveNode(dragId, overId, position) {
    if (dragId === overId || isDescendant(outline, dragId, overId)) return
    setOutline(prev => {
      let dragged = null
      function extract(nodes) {
        const res = []
        for (const n of nodes) {
          if (n.id === dragId) { dragged = n; continue }
          res.push({ ...n, children: n.children && n.children.length > 0 ? extract(n.children) : [] })
        }
        return res
      }
      let tree = extract(prev)
      if (!dragged) return prev
      function insert(nodes) {
        const res = []
        for (const n of nodes) {
          if (n.id === overId) {
            if (position === 'before') { res.push(dragged); res.push(n) }
            else if (position === 'after') { res.push(n); res.push(dragged) }
            else if (position === 'inside') { res.push({ ...n, children: [...(n.children || []), dragged] }) }
          } else res.push({ ...n, children: n.children && n.children.length > 0 ? insert(n.children) : [] })
        }
        return res
      }
      if (position === 'inside') return insert(tree)
      const res = []; let done = false
      for (const n of tree) {
        if (n.id === overId) {
          if (position === 'before') { res.push(dragged); res.push(n) } else { res.push(n); res.push(dragged) }
          done = true
        } else res.push(n)
      }
      return done ? res : insert(tree)
    })
  }

  function handleDragOver(e, nodeId) {
    if (!isDragging || !dragState || dragState.dragId === nodeId || isDescendant(outline, dragState.dragId, nodeId)) return
    const r = e.currentTarget.getBoundingClientRect()
    const offsetY = e.clientY - r.top
    const pos = offsetY < r.height * 0.25 ? 'before' : offsetY > r.height * 0.75 ? 'after' : 'inside'
    setDragState({ ...dragState, overId: nodeId, position: pos })
  }

  // 图谱范围跟着当前打开的节点走，侧栏按钮下的说明也用这一份
  const graphScope = graphScopeFor(outline, panes.find(p => p.id === activePaneId)?.tabId)
  const graphScopeTerms = collectAllNames(graphScope.nodes).size

  return (
    <div data-hydrated={hydrated ? 'true' : 'false'} style={{ display: 'flex', height: '100vh', backgroundColor: 'var(--bg-app)' }} onMouseDown={handleMouseDown} onMouseUp={handleMouseUp}>
      <style dangerouslySetInnerHTML={{ __html: GLOBAL_CSS }} />

      {/* ===== 左侧大纲 ===== */}
      <aside data-testid="outline" data-collapsed={outlineCollapsed ? 'true' : 'false'} style={{
        width: outlineCollapsed ? SIDEBAR_COLLAPSED : outlineWidth,
        backgroundColor: 'var(--bg-card)',
        borderRight: '1px solid var(--border)',
        display: 'flex', flexDirection: 'column', flexShrink: 0, overflow: 'hidden',
        transition: resizingSidebar ? 'none' : 'width 0.18s ease',
      }}>
        {outlineCollapsed ? (
          <div data-testid="outline-rail" style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: '10px', gap: '10px' }}>
            <button data-testid="sidebar-expand" onClick={() => setOutlineCollapsed(false)} title="展开大纲"
              style={{ width: '22px', height: '22px', padding: 0, border: '1px solid var(--border)', borderRadius: '6px', backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)', fontSize: '12px', lineHeight: 1, cursor: 'pointer' }}>»</button>
            <button data-testid="sidebar-search-open" title="搜索" onClick={() => { setOutlineCollapsed(false); setTimeout(() => searchInputRef.current?.focus(), 0) }}
              style={{ width: '22px', height: '22px', padding: 0, border: '1px solid var(--border)', borderRadius: '6px', backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)', fontSize: '11px', lineHeight: 1, cursor: 'pointer' }}>🔍</button>
            <div style={{ writingMode: 'vertical-rl', fontSize: '11px', color: 'var(--text-muted)', letterSpacing: '0.18em', userSelect: 'none' }}>学习大纲</div>
            <button data-testid="theme-toggle" data-theme-mode={themeMode} onClick={cycleTheme}
              title={`切换外观（当前：${themeLabel}）`}
              style={{ marginTop: 'auto', marginBottom: '10px', width: '24px', height: '24px', padding: 0, border: '1px solid var(--border)', borderRadius: '6px', backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)', fontSize: '12px', lineHeight: 1, cursor: 'pointer' }}>
              {themeIcon}
            </button>
          </div>
        ) : (
        <>
        <div style={{ padding: '16px 8px 0', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', paddingLeft: '8px' }}>
            <h2 style={{ fontSize: '12px', fontWeight: 'bold', color: 'var(--text-secondary)', margin: 0, letterSpacing: '0.05em' }}>学习大纲</h2>
            <button data-testid="sidebar-collapse" onClick={() => setOutlineCollapsed(true)} title="折叠大纲"
              style={{ width: '22px', height: '22px', padding: 0, border: '1px solid var(--border)', borderRadius: '6px', backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)', fontSize: '12px', lineHeight: 1, cursor: 'pointer' }}>«</button>
          </div>

          <button data-testid="new-chat" onClick={() => { setWelcome(true); changeSearchQuery('') }} title="开启一段自由对话"
            style={{
              width: 'calc(100% - 16px)', margin: '0 8px 10px', padding: '8px 12px', boxSizing: 'border-box',
              display: 'flex', alignItems: 'center', gap: '8px',
              border: '1px solid var(--border)', borderRadius: '8px', backgroundColor: welcome ? 'var(--accent-bg)' : 'var(--bg-card)',
              color: welcome ? 'var(--accent-text)' : 'var(--text-body)', fontSize: '13px', fontWeight: 500, cursor: 'pointer', textAlign: 'left'
            }}
            onMouseEnter={e => { if (!welcome) e.currentTarget.style.backgroundColor = 'var(--bg-app)' }}
            onMouseLeave={e => { if (!welcome) e.currentTarget.style.backgroundColor = 'var(--bg-card)' }}>
            <span style={{ fontSize: '15px', lineHeight: 1 }}>＋</span> 新建对话
          </button>

          {/* 搜索框：节点名称 + 聊天记录 */}
          <div style={{ paddingLeft: '8px', paddingRight: '8px', marginBottom: '12px' }}>
            <div style={{ position: 'relative' }}>
              <input ref={searchInputRef} data-testid="search-input" value={searchQuery}
                onChange={e => changeSearchQuery(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Escape') { e.preventDefault(); changeSearchQuery('') }
                  if (e.key === 'Enter' && searchResults.length > 0) { e.preventDefault(); jumpToSearchResult(searchResults[0]) }
                }}
                placeholder="搜索节点或聊天记录…"
                style={{ width: '100%', boxSizing: 'border-box', border: '1px solid var(--border)', borderRadius: '8px', padding: '6px 26px 6px 10px', fontSize: '12px', color: 'var(--text-strong)', backgroundColor: 'var(--bg-app)', outline: 'none' }} />
              {searchQuery ? (
                <span data-testid="search-clear" onClick={() => changeSearchQuery('')} title="清空搜索"
                  style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontSize: '11px', cursor: 'pointer' }}>✕</span>
              ) : (
                <span style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontSize: '10px' }}>⌘K</span>
              )}
            </div>
          </div>
        </div>

        {isSearching && (
          /* 搜索层：高度随结果条数伸缩，装不下时占满侧栏、把提纲压到 0 */
          <div style={{ flex: '0 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column', margin: '0 8px 12px' }}>
          <div ref={searchPanelRef} data-testid="search-panel" style={{
            display: 'flex', flexDirection: 'column', minHeight: 0, maxHeight: '100%',
            border: '1px solid var(--border)', borderRadius: '8px',
            backgroundColor: 'var(--bg-card)', overflow: 'hidden'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 10px', backgroundColor: 'var(--bg-app)', borderBottom: '1px solid var(--bg-muted)', flexShrink: 0 }}>
              <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                <span style={{ fontWeight: 600, color: 'var(--text-body)' }}>搜索结果</span>
                <span data-testid="search-count" style={{ marginLeft: '6px' }}>{searchResults.length} 条</span>
                {searchResults.length > 0 && <span data-testid="search-shown" style={{ marginLeft: '4px', color: 'var(--text-muted)' }}>· 已显示 {visibleResults.length}</span>}
              </div>
              <button data-testid="search-back" onClick={() => changeSearchQuery('')} title="返回大纲"
                style={{ padding: 0, width: '18px', height: '18px', border: 'none', borderRadius: '4px', backgroundColor: 'transparent', color: 'var(--text-muted)', fontSize: '11px', cursor: 'pointer' }}>✕</button>
            </div>

            {searchResults.length === 0 ? (
              <div data-testid="search-empty" style={{ padding: '26px 10px', textAlign: 'center', fontSize: '11px', color: 'var(--text-muted)' }}>没有匹配的内容</div>
            ) : (
              <div style={{ flex: '0 1 auto', minHeight: 0, display: 'flex' }}>
                <div ref={searchListRef} data-testid="search-results" onScroll={e => {
                  const el = e.currentTarget
                  setSearchScroll({ top: el.scrollTop, height: el.scrollHeight, view: el.clientHeight })
                }} style={{ flex: '0 1 auto', minWidth: 0, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
                  {visibleResults.map(r => (
                    <div key={r.key} data-testid="search-result" data-result-type={r.type} data-node-name={r.path[r.path.length - 1]}
                      onClick={() => jumpToSearchResult(r)}
                      style={{ padding: '6px 10px', cursor: 'pointer', borderBottom: '1px solid var(--bg-muted)' }}
                      onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-app)'}
                      onMouseLeave={e => e.currentTarget.style.backgroundColor = 'var(--bg-card)'}>
                      <div style={{ fontSize: '11px', color: 'var(--text-body)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        <span style={{ marginRight: '4px' }}>{r.type === 'node' ? '📄' : r.role === 'user' ? '🙋' : '🤖'}</span>
                        <span style={{ color: 'var(--text-secondary)' }}>{r.path.slice(0, -1).map(x => displayPathName(x) + ' / ').join('')}</span>
                        <span style={{ fontWeight: 600 }}>{displayPathName(r.path[r.path.length - 1])}</span>
                      </div>
                      {r.snippet && (
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5, marginTop: '2px', wordBreak: 'break-word' }}>
                          {splitByKeyword(r.snippet, searchQuery).map((part, i) => part.hit
                            ? <mark key={i} style={{ backgroundColor: '#fef08a', color: '#92400e', padding: '0 1px', borderRadius: '2px' }}>{part.text}</mark>
                            : <span key={i}>{part.text}</span>)}
                        </div>
                      )}
                    </div>
                  ))}
                  {visibleResults.length < searchResults.length && (
                    <button data-testid="search-more" onClick={() => setSearchLimit(n => n + SEARCH_PAGE_SIZE)}
                      style={{ display: 'block', width: '100%', padding: '8px 10px', border: 'none', borderTop: '1px solid var(--bg-muted)', backgroundColor: 'var(--bg-subtle)', color: 'var(--link)', fontSize: '11px', cursor: 'pointer' }}>
                      加载更多（还有 {searchResults.length - visibleResults.length} 条）
                    </button>
                  )}
                </div>

                {/* 右侧竖向进度条：滑块表示当前滚动位置，高度按可视比例 */}
                {searchResults.length > 8 && (
                <div data-testid="search-progress" data-scrollable={searchScroll.height > searchScroll.view + 1 ? 'true' : 'false'} style={{ width: '10px', flexShrink: 0, backgroundColor: '#eef2f7', borderLeft: '1px solid #f1f5f9', position: 'relative' }}>
                  {(() => {
                    const { top, height, view } = searchScroll
                    const scrollable = height > view + 1
                    const thumbH = scrollable ? Math.max(14, (view / height) * view) : view
                    const maxTop = scrollable ? view - thumbH : 0
                    const thumbTop = scrollable ? (top / (height - view)) * maxTop : 0
                    return <div style={{
                      position: 'absolute', left: '2px', right: '2px', top: `${thumbTop}px`, height: `${Math.max(18, thumbH)}px`,
                      borderRadius: '3px', backgroundColor: scrollable ? 'var(--text-secondary)' : '#dde3ea'
                    }} />
                  })()}
                </div>
                )}
              </div>
            )}
          </div>
          </div>
        )}

        <div data-testid="outline-scroll" style={{
          padding: isSearching ? '0 8px' : '4px 8px 16px', boxSizing: 'border-box',
          overflowY: 'auto', flex: 1, minHeight: 0
        }}>
          {outline.length === 0 && !isSearching && (
            <div data-testid="outline-empty" style={{ padding: '16px 10px', fontSize: '12px', lineHeight: 1.9, color: 'var(--text-muted)' }}>
              还没有话题。<br />在右侧输入框里提问，第一条会自动成为大纲的根节点。
            </div>
          )}
          <OutlineTree
            nodes={outline} activeId={panes.find(p => p.id === activePaneId)?.tabId}
            onSelect={(nid) => openInPane(nid)}
            onRightClick={handleRightClick} onOpenMenu={handleNodeMenu} renamingId={renamingId} renameValue={renameValue}
            setRenameValue={setRenameValue} renameInputRef={renameInputRef}
            confirmRename={confirmRename} startRename={startRename}
            dragState={dragState} isDragging={isDragging}
            onDragStart={handleDragStart} onDragEnd={handleDragEnd} onDragOver={handleDragOver}
            collapsedIds={collapsedIds} onToggleCollapse={toggleCollapse}
          />
        </div>
        <div style={{ padding: '12px 8px', borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
            存档只保存在这台浏览器里
          </div>
          <button onClick={() => setShowSettings(true)} style={{
            width: '100%', padding: '9px 16px', backgroundColor: apiKey ? 'var(--ok-bg)' : 'var(--danger-bg)',
            color: apiKey ? 'var(--ok-text)' : 'var(--danger-text)', border: '1px solid', borderRadius: '8px',
            borderColor: apiKey ? 'var(--ok-border)' : 'var(--danger-border)',
            fontSize: '13px', fontWeight: '500', cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px'
          }}>
            {apiKey || llmConfig.provider === 'ollama' ? '✅ API 已配置' : '⚙️ 设置 API Key'}
          </button>
          <button data-testid="generate-graph" onClick={() => generateGraph()} style={{ width: '100%', padding: '10px 16px', backgroundColor: '#7c3aed', color: 'white', border: 'none', borderRadius: '8px', fontSize: '14px', fontWeight: '500', cursor: 'pointer' }}
            onMouseEnter={e => e.target.style.backgroundColor = 'var(--purple-text)'} onMouseLeave={e => e.target.style.backgroundColor = '#7c3aed'}>
            生成知识图谱
          </button>
          <div data-testid="graph-hint" data-scope={graphScope.key} data-terms={graphScopeTerms}
            style={{ fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.6, textAlign: 'center' }}>
            <div>{`范围：${graphScope.label}（${graphScopeTerms} 个名词）`}</div>
            <div style={{ color: 'var(--text-muted)' }}>
              {graph.cache && graph.cache[graphScope.key] ? '没变就直接打开上次的图' : '按这一枝生成层级框架'}
            </div>
          </div>
          {/* 左下角：外观切换，默认跟随系统 */}
          <button data-testid="theme-toggle" data-theme-mode={themeMode} onClick={cycleTheme}
            title={`切换外观（当前：${themeLabel}）`}
            style={{ width: '100%', padding: '7px 12px', backgroundColor: 'var(--bg-card)', color: 'var(--text-soft)',
              border: '1px solid var(--border)', borderRadius: '8px', fontSize: '12px', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
            <span style={{ fontSize: '13px', lineHeight: 1 }}>{themeIcon}</span>
            <span>{themeLabel}</span>
          </button>
        </div>
        </>
        )}
      </aside>

      {/* 大纲宽度拖拽条：双击复位 */}
      {!outlineCollapsed && (
        <div data-testid="sidebar-resizer" role="separator" aria-orientation="vertical" aria-label="调整大纲宽度"
          title="拖拽调整宽度，双击复位"
          onMouseDown={e => { e.preventDefault(); setResizingSidebar(true) }}
          onDoubleClick={() => setOutlineWidth(SIDEBAR_DEFAULT)}
          style={{ width: '5px', flexShrink: 0, cursor: 'col-resize', zIndex: 10, backgroundColor: resizingSidebar ? '#2563eb' : 'transparent' }}
          className="sidebar-resizer" />
      )}

      {/* ===== 右侧主区域 ===== */}
      <main style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {welcome ? (
          <WelcomePanel value={welcomeInput} onChange={setWelcomeInput} onSend={startFreeChat}
            hasKey={!!apiKey || llmConfig.provider === 'ollama'} model={llmConfig.model} suggestions={welcomeSuggestions}
            onDocImport={file => importDocument(file, null)} docBusy={docBusy} docError={docError} />
        ) : (
        <>
        <div ref={tabsBarRef} style={{ display: 'flex', backgroundColor: 'var(--bg-muted)', borderBottom: '1px solid var(--border)', padding: '8px 8px 0 8px', gap: '4px', overflowX: 'auto', flexShrink: 0 }}>
          {openTabs.map(tabId => {
            const name = plainName(findNodeName(outline, tabId))
            const isActive = panes.some(p => p.id === activePaneId && p.tabId === tabId)
            const isDraggingThis = tabDrag?.tabId === tabId
            return (
              <div key={tabId} data-testid="tab" data-tab-name={name} onMouseDown={(e) => handleTabMouseDown(e, tabId)} style={{
                display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 12px', borderRadius: '8px 8px 0 0',
                backgroundColor: isActive ? 'var(--bg-card)' : 'transparent',
                border: isActive ? '1px solid var(--border)' : '1px solid transparent',
                borderBottom: isActive ? '1px solid var(--bg-card)' : '1px solid transparent',
                fontSize: '13px', color: isActive ? 'var(--accent-text)' : 'var(--text-secondary)',
                cursor: isDraggingThis ? 'grabbing' : 'pointer', fontWeight: isActive ? '500' : '400',
                marginTop: isActive ? '0' : '4px', opacity: isDraggingThis ? 0.6 : 1, userSelect: 'none'
              }}>
                <span>{name}</span>
                <span data-testid="tab-close" onClick={(e) => closeTab(tabId, e)} onMouseDown={e => e.stopPropagation()} style={{ fontSize: '14px', color: 'var(--text-muted)', padding: '0 2px', borderRadius: '4px' }}
                  onMouseEnter={e => e.target.style.backgroundColor = 'var(--danger-bg)'} onMouseLeave={e => e.target.style.backgroundColor = 'transparent'}>×</span>
              </div>
            )
          })}
        </div>

        <div ref={splitContainerRef} style={{ position: 'relative', flex: 1, display: 'flex', overflow: 'hidden' }}>
          {panes.map((pane, idx) => (
            <PaneView
              key={pane.id}
              pane={pane}
              paneStyle={panes.length === 2 ? (idx === 0 ? { width: `${splitRatio}%` } : { flex: 1 }) : { width: '100%' }}
              canClose={panes.length > 1}
              isActive={activePaneId === pane.id}
              onFocus={() => setActivePaneId(pane.id)}
              onClose={() => closePane(pane.id)}
              messages={findMessages(outline, pane.tabId)}
              nodeName={plainName(findNodeName(outline, pane.tabId))}
              highlights={highlights}
              onTermClick={(mark, e) => handleTermClick(mark, e, pane.tabId)}
              onTermContextMenu={(mark, e) => openTermMenu(mark, e, pane.tabId)}
              onTermDoubleClick={(mark, e) => handleTermDoubleClick(mark, e, pane.tabId)}
              onSend={(text, attachment) => sendMessage(pane.tabId, text, attachment)}
              onDeleteMessage={index => askDeleteMessage(pane.tabId, index)}
              isPaneDragging={paneDrag?.dragId === pane.id && paneDrag?.active}
              isPaneDropTarget={paneDrag?.active && paneDrag?.overId === pane.id && paneDrag?.dragId !== pane.id}
              onPaneDragStart={handlePaneDragStart}
              hasKey={!!apiKey || llmConfig.provider === 'ollama'}
              focusMsgId={focusMsg?.id} focusKeyword={focusMsg?.keyword}
              prompts={prompts}
              onOpenPrompts={() => setShowPrompts(true)}
              branchPlan={pane.tabId ? branchMemoryPlan(outline, pane.tabId) : null}
              historyMemo={pane.tabId ? (findNodeById(outline, pane.tabId)?.historyMemory?.text || '') : ''}
              inputHeight={inputHeight}
              onInputHeightChange={changeInputHeight}
              model={llmConfig.model}
              doc={pane.tabId ? (findNodeById(outline, pane.tabId)?.doc || null) : null}
              onDocImport={file => importDocument(file, pane.tabId)}
              onDocToggle={toggleDoc}
              onDocRemove={removeDoc}
              docBusy={docBusy}
              docError={docError}
            />
          ))}

          {panes.length === 2 && (
            <div data-testid="split-divider" onMouseDown={handleDividerDown} style={{ width: 4, cursor: 'col-resize', backgroundColor: draggingDivider ? '#2563eb' : 'var(--border)', flexShrink: 0 }} />
          )}

          {tabDrag?.mode === 'split' && (
            <>
              <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: '50%', backgroundColor: tabDrag.dropSide === 'left' ? 'rgba(37,99,235,0.15)' : 'rgba(255,255,255,0.06)', border: tabDrag.dropSide === 'left' ? '2px dashed #2563eb' : 'none', zIndex: 200, pointerEvents: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <span style={{ color: 'var(--accent-text)', fontWeight: 'bold', backgroundColor: 'var(--bg-card)', padding: '4px 10px', borderRadius: '6px' }}>← 放到左侧分屏</span>
              </div>
              <div style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: '50%', backgroundColor: tabDrag.dropSide === 'right' ? 'rgba(37,99,235,0.15)' : 'rgba(255,255,255,0.06)', border: tabDrag.dropSide === 'right' ? '2px dashed #2563eb' : 'none', zIndex: 200, pointerEvents: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <span style={{ color: 'var(--accent-text)', fontWeight: 'bold', backgroundColor: 'var(--bg-card)', padding: '4px 10px', borderRadius: '6px' }}>放到右侧分屏 →</span>
              </div>
            </>
          )}
        </div>
        </>
        )}
      </main>

      {/* 划词浮条：复制 + 四色标记（不再带 🏷️ 文案） */}
      {markerPos && (
        <div className="marker-btn" data-testid="marker-bar" style={{ position: 'fixed', left: Math.max(72, Math.min(markerPos.x, window.innerWidth - 72)), top: markerPos.y, transform: 'translate(-50%, -100%)', display: 'flex', alignItems: 'center', gap: '5px', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '999px', padding: '4px 7px', boxShadow: '0 3px 10px rgba(0,0,0,0.16)', zIndex: 999 }}>
          <button type="button" data-testid="marker-copy" title="复制选中文字" onClick={copySelection}
            style={{ border: 'none', background: 'transparent', color: 'var(--text-soft)', fontSize: '12px', lineHeight: 1, padding: '2px 4px', borderRadius: '999px', cursor: 'pointer' }}
            onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-muted)'}
            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>复制</button>
          <span style={{ width: '1px', height: '14px', backgroundColor: 'var(--border)' }} />
          {Object.entries(HIGHLIGHT_COLORS).map(([key, c], i) => (
            <button key={key} data-testid={i === 0 ? 'marker-btn' : 'marker-' + key} title={'标' + c.label} aria-label={'标' + c.label} onClick={() => markText(key)}
              style={{ width: '18px', height: '18px', borderRadius: '50%', border: '2px solid ' + c.border, backgroundColor: c.bg, cursor: 'pointer', padding: 0 }} />
          ))}
        </div>
      )}

      {/* 单击高亮词的即时解释 */}
      {termTip && (
        <div data-testid="term-tip" onMouseDown={e => e.stopPropagation()}
          style={{
            position: 'fixed', left: termTip.x, top: termTip.y, width: '320px',
            backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '10px',
            boxShadow: '0 10px 30px rgba(0,0,0,0.16)', padding: '10px 12px', zIndex: 3200,
          }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '6px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--purple-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {termTip.term}
            </span>
            <button data-testid="term-tip-close" title="关闭" onClick={() => setTermTip(null)}
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '14px', lineHeight: 1, padding: 0 }}>×</button>
          </div>
          <div data-testid="term-tip-body"
            style={{ fontSize: '12.5px', lineHeight: 1.7, color: termTip.error ? 'var(--danger-text)' : 'var(--text-body)', whiteSpace: 'pre-wrap', maxHeight: '220px', overflowY: 'auto' }}>
            {termTip.loading && !termTip.content ? '正在解释…' : (termTip.error || termTip.content)}
          </div>
          {/* 右下角的小箭头：把解释里的词直接变成一次跳转或一个新节点 */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
            <button data-testid="term-tip-more" title="更多操作" aria-expanded={termTip.menu ? 'true' : 'false'}
              onClick={() => setTermTip(t => (t ? { ...t, menu: !t.menu } : t))}
              onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-muted)'}
              onMouseLeave={e => { if (!termTip.menu) e.currentTarget.style.backgroundColor = 'transparent' }}
              style={{
                border: 'none', background: termTip.menu ? 'var(--bg-muted)' : 'transparent', cursor: 'pointer',
                color: termTip.menu ? 'var(--text-soft)' : 'var(--text-muted)', width: '26px', height: '22px',
                borderRadius: '6px', padding: 0, fontSize: '10px', lineHeight: 1,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>▼</button>
            {termTip.menu && (() => {
              const target = findTermNode(termTip.term, termTip.parentTabId)
              const itemStyle = { padding: '7px 10px', fontSize: '13px', color: 'var(--text-body)', cursor: 'pointer', borderRadius: '4px', whiteSpace: 'nowrap' }
              return (
                <div data-testid="term-tip-actions"
                  style={{
                    position: 'absolute', right: '12px', top: 'calc(100% + 4px)', minWidth: '148px',
                    backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '8px',
                    boxShadow: '0 8px 22px rgba(0,0,0,0.14)', padding: '4px', zIndex: 3201,
                  }}>
                  {target && (
                    <div data-testid="term-tip-jump" title={'跳到「' + plainName(target.name) + '」'}
                      onClick={() => { const id = target.id; setTermTip(null); openInPane(id) }}
                      style={itemStyle}
                      onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-muted)'}
                      onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>跳到已有节点</div>
                  )}
                  <div data-testid="term-tip-add" title={'在「' + (findNodeName(outline, termTip.parentTabId) || '当前节点') + '」下新建'}
                    onClick={() => { const t = termTip; setTermTip(null); addChildToNode(t.parentTabId, plainName(t.term), true) }}
                    style={itemStyle}
                    onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-muted)'}
                    onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>新建为子节点</div>
                </div>
              )
            })()}
          </div>
        </div>
      )}

      {/* 高亮词操作菜单 */}
      {termMenu && (
        <div data-testid="hl-menu" onClick={e => e.stopPropagation()}
          style={{
            position: 'fixed',
            left: Math.max(8, Math.min(termMenu.x, window.innerWidth - 180)),
            top: Math.max(8, Math.min(termMenu.y, window.innerHeight - 96)),
            backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '8px',
            boxShadow: '0 6px 16px rgba(0,0,0,0.14)', padding: '4px', zIndex: 3000, minWidth: '160px',
          }}>
          <div style={{ padding: '4px 10px 6px', fontSize: '11px', color: 'var(--text-muted)', borderBottom: '1px solid var(--bg-muted)', marginBottom: '4px', maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            「{termMenu.text}」
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '2px 10px 8px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>颜色</span>
            {Object.entries(HIGHLIGHT_COLORS).map(([key, c]) => (
              <span key={key} data-testid={'hl-color-' + key} title={'改为' + c.label + '色'}
                onClick={() => { const m = termMenu; setTermMenu(null); setHighlights(prev => prev.map(h => (sameHighlight(h, m) ? { ...h, color: key } : h))) }}
                style={{
                  width: '16px', height: '16px', borderRadius: '50%', cursor: 'pointer',
                  backgroundColor: c.bg, border: '2px solid ' + c.border,
                  boxShadow: termMenu.color === key ? '0 0 0 2px var(--text-strong)' : 'none',
                }} />
            ))}
          </div>
          <div data-testid="hl-copy" onClick={() => { const m = termMenu; setTermMenu(null); copyTermText(m.text) }}
            style={{ padding: '7px 10px', fontSize: '13px', color: 'var(--text-body)', cursor: 'pointer', borderRadius: '4px' }}
            onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-muted)'}
            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>复制</div>
          <div data-testid="hl-add" onClick={() => { const m = termMenu; setTermMenu(null); addChildToNode(m.parentTabId, m.text) }}
            style={{ padding: '7px 10px', fontSize: '13px', color: 'var(--text-body)', cursor: 'pointer', borderRadius: '4px' }}
            onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-muted)'}
            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>加入大纲</div>
          <div data-testid="hl-remove" onClick={() => { const m = termMenu; setTermMenu(null); setHighlights(prev => prev.filter(h => !sameHighlight(h, m))) }}
            style={{ padding: '7px 10px', fontSize: '13px', color: 'var(--danger-text)', cursor: 'pointer', borderRadius: '4px' }}
            onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--danger-bg)'}
            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>删除标记</div>
        </div>
      )}

      {/* 右键菜单 */}
      {contextMenu && (
        <div ref={menuRef} style={{ position: 'fixed', left: contextMenu.x, top: contextMenu.y, backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '8px', boxShadow: '0 4px 12px rgba(0,0,0,0.15)', padding: '4px', zIndex: 2000, minWidth: '120px' }}>
          <div data-testid="menu-rename" onClick={() => { startRename(contextMenu.nodeId, findNodeName(outline, contextMenu.nodeId)) }} style={{ padding: '8px 12px', fontSize: '13px', color: 'var(--text-body)', cursor: 'pointer', borderRadius: '4px' }}
            onMouseEnter={e => e.target.style.backgroundColor = 'var(--bg-muted)'} onMouseLeave={e => e.target.style.backgroundColor = 'transparent'}>重命名</div>
          <div data-testid="menu-new-branch" onClick={() => addEmptyBranch(contextMenu.nodeId)} style={{ padding: '8px 12px', fontSize: '13px', color: 'var(--text-body)', cursor: 'pointer', borderRadius: '4px' }}
            onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-muted)'} onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>新建空白分支</div>
          <div data-testid="menu-delete" onClick={() => askDeleteNode(contextMenu.nodeId)} style={{ padding: '8px 12px', fontSize: '13px', color: 'var(--danger-text)', cursor: 'pointer', borderRadius: '4px' }}
            onMouseEnter={e => e.target.style.backgroundColor = 'var(--danger-bg)'} onMouseLeave={e => e.target.style.backgroundColor = 'transparent'}>删除</div>
        </div>
      )}

      {/* API Key 设置弹窗 */}
      {showPrompts && (
        <PromptLibrary
          prompts={prompts}
          onChange={setPrompts}
          onClose={() => setShowPrompts(false)}
          nodeName={plainName(findNodeName(outline, panes.find(p => p.id === activePaneId)?.tabId))}
        />
      )}

      {showSettings && (
        <div data-testid="settings-modal" onClick={() => (apiKey || llmConfig.provider === 'ollama') && setShowSettings(false)} style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 5000 }}>
          <div onClick={e => e.stopPropagation()} style={{ backgroundColor: 'var(--bg-card)', borderRadius: '14px', padding: '26px', width: '440px', boxShadow: '0 20px 40px rgba(0,0,0,0.25)' }}>
            <h3 style={{ fontSize: '18px', fontWeight: 'bold', color: 'var(--text-strong)', marginBottom: '6px' }}>🔑 配置模型 API</h3>
            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '16px', lineHeight: '1.7' }}>
              支持所有 <b>OpenAI 兼容</b>接口：选一个预设，或自己填地址和模型名。Key 只保存在<b>你自己的浏览器</b>里，不会分享给他人。
            </p>

            <div style={{ marginBottom: '10px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-body)', marginBottom: '6px', fontWeight: '500' }}>服务商</div>
              <select data-testid="provider-select" value={configInput.provider}
                onChange={e => {
                  const id = e.target.value
                  const preset = providerPreset(id)
                  setConfigInput(prev => ({ provider: id, baseUrl: preset?.baseUrl || prev.baseUrl, model: preset?.model || prev.model }))
                  setConfigError('')
                  setTestStatus(null)
                }}
                style={{ width: '100%', border: '1px solid var(--border-strong)', borderRadius: '8px', padding: '9px 12px', fontSize: '13px', outline: 'none', boxSizing: 'border-box', backgroundColor: 'var(--bg-card)', color: 'var(--text-strong)' }}>
                {PROVIDERS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </div>

            <div style={{ marginBottom: '10px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-body)', marginBottom: '6px', fontWeight: '500' }}>接口地址</div>
              <input data-testid="base-url-input" value={configInput.baseUrl}
                onChange={e => { setConfigInput(prev => ({ ...prev, baseUrl: e.target.value })); setConfigError('') }}
                placeholder="https://api.deepseek.com/v1"
                style={{ width: '100%', border: '1px solid var(--border-strong)', borderRadius: '8px', padding: '9px 12px', fontSize: '13px', outline: 'none', boxSizing: 'border-box' }} />
              <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '4px' }}>填到 /v1 即可，末尾的 /chat/completions 会自动补上。</div>
            </div>

            <div style={{ marginBottom: '10px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-body)', marginBottom: '6px', fontWeight: '500' }}>模型名</div>
              <input data-testid="model-input" value={configInput.model}
                onChange={e => { setConfigInput(prev => ({ ...prev, model: e.target.value })); setConfigError('') }}
                placeholder="deepseek-chat"
                style={{ width: '100%', border: '1px solid var(--border-strong)', borderRadius: '8px', padding: '9px 12px', fontSize: '13px', outline: 'none', boxSizing: 'border-box' }} />
              <div data-testid="vision-hint" style={{ fontSize: '10px', marginTop: '4px', color: modelSupportsVision(configInput.model) ? '#047857' : 'var(--text-muted)' }}>
                {modelSupportsVision(configInput.model)
                  ? '这个模型能看图：图片会压缩后按原图发给它。'
                  : '这个模型只读文字：图片会先在本机识别文字再发。'}
              </div>
            </div>

            <div style={{ marginBottom: '10px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-body)', marginBottom: '6px', fontWeight: '500' }}>
                API Key<span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>（{providerPreset(configInput.provider)?.keyHint || '按服务商要求填写'}）</span>
              </div>
              <input type="password" data-testid="key-input" value={keyInput} onChange={e => { setKeyInput(e.target.value); setTestStatus(null) }}
                placeholder="sk-xxxxxxxxxxxxxxxx"
                style={{ width: '100%', border: '1px solid var(--border-strong)', borderRadius: '8px', padding: '10px 12px', fontSize: '13px', outline: 'none', boxSizing: 'border-box' }} />
            </div>

            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '14px', lineHeight: '1.6' }}>
              DeepSeek 的 Key 在 platform.deepseek.com 创建；本地 Ollama 通常不需要 Key。切换服务商会使用该服务商的模型与计费。
            </div>
            {configError && <div data-testid="config-error" style={{ padding: '8px 12px', backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)', borderRadius: '8px', fontSize: '12px', marginBottom: '12px' }}>{configError}</div>}
            {testStatus === 'ok' && <div data-testid="key-test-result" style={{ padding: '8px 12px', backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)', borderRadius: '8px', fontSize: '12px', marginBottom: '12px' }}>✅ 连接成功！API Key 有效</div>}
            {testStatus === 'fail' && <div data-testid="key-test-result" style={{ padding: '8px 12px', backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)', borderRadius: '8px', fontSize: '12px', marginBottom: '12px' }}>❌ 连接失败{testError ? '：' + testError : ''}</div>}
            {testStatus === 'testing' && <div data-testid="key-test-result" style={{ padding: '8px 12px', backgroundColor: 'var(--accent-bg)', color: 'var(--accent-text)', borderRadius: '8px', fontSize: '12px', marginBottom: '12px' }}>⏳ 正在测试连接...</div>}
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', alignItems: 'center' }}>
              <span data-testid="clear-storage" onClick={clearLocalData} style={{ marginRight: 'auto', fontSize: '12px', color: 'var(--text-muted)', cursor: 'pointer', textDecoration: 'underline' }}>
                清除本地存档
              </span>
              <button data-testid="test-key" onClick={testKey} disabled={testStatus === 'testing'}
                style={{ padding: '9px 16px', borderRadius: '8px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-card)', color: 'var(--text-body)', fontSize: '13px', cursor: 'pointer' }}>测试连接</button>
              <button data-testid="save-key" onClick={saveKey}
                style={{ padding: '9px 20px', borderRadius: '8px', border: 'none', backgroundColor: '#2563eb', color: 'white', fontSize: '13px', fontWeight: '500', cursor: 'pointer' }}>保存</button>
            </div>
          </div>
        </div>
      )}

      {/* 删除大纲节点（整棵子树）前的确认弹窗 */}
      {deleteNodeConfirm && (
        <div data-testid="delete-node-dialog" onClick={() => setDeleteNodeConfirm(null)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 4000 }}>
          <div onClick={e => e.stopPropagation()}
            style={{ backgroundColor: 'var(--bg-card)', borderRadius: '12px', padding: '24px', width: '400px', maxWidth: '92vw', boxShadow: '0 10px 30px rgba(0,0,0,0.2)' }}>
            <h3 style={{ fontSize: '16px', fontWeight: 'bold', color: 'var(--text-strong)', marginBottom: '10px', lineHeight: '1.5' }}>
              删除节点「{deleteNodeConfirm.name}」？
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--text-soft)', marginBottom: '14px', lineHeight: '1.7' }}>
              {deleteNodeConfirm.childCount > 0
                ? `这个节点连同下面 ${deleteNodeConfirm.childCount} 个子节点（共 ${deleteNodeConfirm.nodeCount} 个节点）会一起移除`
                : '这个节点会从大纲里移除'}
              {deleteNodeConfirm.msgCount > 0 ? `，其中的 ${deleteNodeConfirm.msgCount} 条聊天记录也会一并删除` : ''}
              ，打开的标签页会同时关闭，删除后无法恢复。
            </p>
            <div data-testid="delete-node-summary"
              style={{ padding: '10px 12px', marginBottom: '18px', borderRadius: '8px', backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border)', color: 'var(--text-body)', fontSize: '12px', lineHeight: '1.8' }}>
              <div>{deleteNodeConfirm.nodeCount} 个节点 · {deleteNodeConfirm.msgCount} 条聊天记录</div>
              {deleteNodeConfirm.childCount > 0 && (
                <div style={{ color: 'var(--text-muted)' }}>
                  包含：{deleteNodeConfirm.childNames.join('、')}
                  {deleteNodeConfirm.childCount > deleteNodeConfirm.childNames.length ? ` 等 ${deleteNodeConfirm.childCount} 个` : ''}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button data-testid="delete-node-cancel" onClick={() => setDeleteNodeConfirm(null)}
                style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-card)', color: 'var(--text-body)', fontSize: '13px', cursor: 'pointer' }}>
                取消
              </button>
              <button data-testid="delete-node-confirm"
                onClick={() => { const target = deleteNodeConfirm; setDeleteNodeConfirm(null); deleteNode(target.id) }}
                style={{ padding: '8px 16px', borderRadius: '8px', border: 'none', backgroundColor: '#dc2626', color: 'white', fontSize: '13px', fontWeight: '500', cursor: 'pointer' }}>
                删除节点
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 删除聊天记录前的确认弹窗 */}
      {deleteConfirm && (
        <div data-testid="delete-dialog" onClick={() => setDeleteConfirm(null)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 4000 }}>
          <div onClick={e => e.stopPropagation()}
            style={{ backgroundColor: 'var(--bg-card)', borderRadius: '12px', padding: '24px', width: '380px', maxWidth: '92vw', boxShadow: '0 10px 30px rgba(0,0,0,0.2)' }}>
            <h3 style={{ fontSize: '16px', fontWeight: 'bold', color: 'var(--text-strong)', marginBottom: '10px' }}>删除这条聊天记录？</h3>
            <p style={{ fontSize: '13px', color: 'var(--text-soft)', marginBottom: '14px', lineHeight: '1.7' }}>
              {deleteConfirm.role === 'user' ? '这条提问' : '这条回答'}会从对话里移除，挂在上面的高亮标记也会一起清除，删除后无法恢复。
            </p>
            <div data-testid="delete-preview"
              style={{ padding: '10px 12px', marginBottom: '18px', borderRadius: '8px', backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border)', color: 'var(--text-body)', fontSize: '12px', lineHeight: '1.7', maxHeight: '96px', overflow: 'hidden' }}>
              {deleteConfirm.preview || '（空消息）'}
              {deleteConfirm.attachment ? <span style={{ color: 'var(--text-muted)' }}> · 附件 {deleteConfirm.attachment}</span> : null}
            </div>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button data-testid="delete-cancel" onClick={() => setDeleteConfirm(null)}
                style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-card)', color: 'var(--text-body)', fontSize: '13px', cursor: 'pointer' }}>
                取消
              </button>
              <button data-testid="delete-confirm"
                onClick={() => { const target = deleteConfirm; setDeleteConfirm(null); deleteMessage(target.tabId, target.index) }}
                style={{ padding: '8px 16px', borderRadius: '8px', border: 'none', backgroundColor: '#dc2626', color: 'white', fontSize: '13px', fontWeight: '500', cursor: 'pointer' }}>
                删除
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 查重弹窗 */}
      {dupDialog && (
        <div data-testid="dup-dialog" onClick={() => setDupDialog(null)} style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 4000 }}>
          <div onClick={e => e.stopPropagation()} style={{ backgroundColor: 'var(--bg-card)', borderRadius: '12px', padding: '24px', width: '360px', boxShadow: '0 10px 30px rgba(0,0,0,0.2)' }}>
            <h3 style={{ fontSize: '16px', fontWeight: 'bold', color: 'var(--text-strong)', marginBottom: '10px' }}>该节点已存在</h3>
            <p style={{ fontSize: '14px', color: 'var(--text-soft)', marginBottom: '22px', lineHeight: '1.7' }}>
              大纲中已存在「<strong style={{ color: 'var(--accent-text)' }}>{dupDialog.term}</strong>」节点，是否跳转到该节点？
              <br />
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>选择“否”将在当前位置下新建为「<strong style={{ color: 'var(--purple-text)' }}>{dupDialog.nextName}</strong>」。</span>
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button data-testid="dup-create" onClick={() => { actuallyAddChild(dupDialog.parentTabId, dupDialog.term, dupDialog.focus); setDupDialog(null) }}
                style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-card)', color: 'var(--text-body)', fontSize: '13px', cursor: 'pointer' }}>
                否，新建为「{dupDialog.nextName}」
              </button>
              <button data-testid="dup-goto" onClick={() => { openInPane(dupDialog.existingNodeId); setDupDialog(null) }}
                style={{ padding: '8px 16px', borderRadius: '8px', border: 'none', backgroundColor: '#2563eb', color: 'white', fontSize: '13px', fontWeight: '500', cursor: 'pointer' }}>是，跳转</button>
            </div>
          </div>
        </div>
      )}

      {/* 知识图谱弹窗 */}
      {graph.open && (
        <div data-testid="graph-modal" onClick={() => setGraph(g => ({ ...g, open: false }))} style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 4500 }}>
          <div onClick={e => e.stopPropagation()} style={{ backgroundColor: 'var(--bg-card)', borderRadius: '14px', width: '900px', maxWidth: '94vw', maxHeight: '88vh', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 40px rgba(0,0,0,0.25)' }}>
            <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 style={{ fontSize: '16px', fontWeight: 'bold', color: 'var(--text-strong)' }}>
                🕸️ 知识图谱
                {graph.scopeLabel && (
                  <span data-testid="graph-scope" style={{ marginLeft: '10px', fontSize: '12px', fontWeight: 400, color: 'var(--purple-text)' }}>
                    范围：{graph.scopeLabel}
                  </span>
                )}
                {graph.tree && (
                  <span style={{ marginLeft: '10px', fontSize: '12px', fontWeight: 400, color: 'var(--text-muted)' }}>
                    {graph.count} 个节点 · {graph.levels} 层
                    {graph.floaters?.length ? ` · ${graph.floaters.length} 个未归类` : ''}
                  </span>
                )}
              </h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                {graph.tree && (
                  <>
                    <button data-testid="graph-export" onClick={exportGraphSvg}
                      style={{ border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--text-soft)', fontSize: '12px', padding: '4px 10px', borderRadius: '6px', cursor: 'pointer' }}>
                      导出 SVG
                    </button>
                    <button data-testid="graph-relayout" onClick={() => generateGraph(true)}
                      style={{ border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--text-soft)', fontSize: '12px', padding: '4px 10px', borderRadius: '6px', cursor: 'pointer' }}>
                      重新生成
                    </button>
                  </>
                )}
                <span data-testid="graph-close" onClick={() => setGraph(g => ({ ...g, open: false }))} style={{ cursor: 'pointer', color: 'var(--text-muted)', fontSize: '18px' }}>×</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0', padding: '0 20px', borderBottom: '1px solid var(--border)' }}>
              <button type="button" data-testid="graph-view-chart" data-active={graph.tab === 'chart' ? 'true' : 'false'} onClick={() => setGraph(g => ({ ...g, tab: 'chart' }))}
                style={{ padding: '9px 14px', border: 'none', borderBottom: graph.tab === 'chart' ? '2px solid var(--purple-text)' : '2px solid transparent', background: 'transparent', color: graph.tab === 'chart' ? 'var(--purple-text)' : 'var(--text-secondary)', fontSize: '13px', fontWeight: graph.tab === 'chart' ? 600 : 400, cursor: 'pointer' }}>
                知识图谱
              </button>
              <button type="button" data-testid="graph-view-terms" data-active={graph.tab === 'terms' ? 'true' : 'false'} onClick={() => setGraph(g => ({ ...g, tab: 'terms' }))}
                style={{ padding: '9px 14px', border: 'none', borderBottom: graph.tab === 'terms' ? '2px solid var(--purple-text)' : '2px solid transparent', background: 'transparent', color: graph.tab === 'terms' ? 'var(--purple-text)' : 'var(--text-secondary)', fontSize: '13px', fontWeight: graph.tab === 'terms' ? 600 : 400, cursor: 'pointer' }}>
                选词表（{(graph.terms || []).filter(Boolean).length}）
              </button>
            </div>
            <div style={{ padding: '16px 20px 20px', overflowY: 'auto', flex: 1 }}>
              {graph.notice && !graph.loading && (
                <div data-testid="graph-notice" style={{ marginBottom: '10px', padding: '8px 12px', borderRadius: '8px', background: 'var(--purple-bg)', color: 'var(--purple-text)', fontSize: '12px' }}>
                  {graph.notice}
                </div>
              )}
              {graph.error && <div style={{ color: 'var(--danger-text)', fontSize: '13px' }}>❌ {graph.error}</div>}
              {graph.tab === 'terms' ? (
                <div data-testid="graph-term-table">
                  <div style={{ display: 'grid', gridTemplateColumns: '36px 1fr 64px', gap: '8px', padding: '0 8px 8px', fontSize: '11px', color: 'var(--text-muted)' }}>
                    <span>#</span><span>词（点一下直接改）</span><span style={{ textAlign: 'right' }}>操作</span>
                  </div>
                  {(graph.terms || []).map((term, i) => (
                    <div key={i} data-testid="graph-term-row" style={{ display: 'grid', gridTemplateColumns: '36px 1fr 64px', gap: '8px', alignItems: 'center', padding: '4px 8px', borderTop: '1px solid var(--border)' }}>
                      <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{i + 1}</span>
                      <input data-testid="graph-term-input" value={term} onChange={e => setGraphTerms(list => list.map((t, idx) => idx === i ? e.target.value : t))}
                        style={{ width: '100%', padding: '5px 8px', border: '1px solid var(--border)', borderRadius: '6px', background: 'var(--bg-card)', color: 'var(--text-body)', fontSize: '13px' }} />
                      <button type="button" data-testid="graph-term-remove" onClick={() => setGraphTerms(list => list.filter((_, idx) => idx !== i))}
                        style={{ border: 'none', background: 'transparent', color: 'var(--danger-text)', fontSize: '12px', cursor: 'pointer' }}>删除</button>
                    </div>
                  ))}
                  <button type="button" data-testid="graph-term-add" onClick={() => setGraphTerms(list => [...list, ''])}
                    style={{ marginTop: '10px', fontSize: '12px' }}>＋ 添加一行</button>
                  <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                    <button type="button" data-testid="graph-term-reset" onClick={resetGraphTerms}
                      style={{ border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--text-soft)', fontSize: '12px', padding: '5px 12px', borderRadius: '6px', cursor: 'pointer' }}>
                      恢复默认
                    </button>
                    <button type="button" data-testid="graph-apply-terms" onClick={() => generateGraph(true)}
                      style={{ border: '1px solid var(--purple-text)', background: 'var(--purple-text)', color: 'white', fontSize: '12px', padding: '6px 14px', borderRadius: '6px', cursor: 'pointer' }}>
                      按此生成 →
                    </button>
                  </div>
                  <div style={{ marginTop: '10px', fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.7 }}>
                    这里的改动只影响这张图，不会改左侧大纲；改完点「按此生成」才重新出图。
                  </div>
                </div>
              ) : (
                <>
                  {graph.loading && (
                    <div style={{ color: 'var(--text-secondary)', fontSize: '13px', padding: '24px 0' }}>
                      ⏳ 正在梳理学科层级…{graph.received ? `已接收 ${graph.received} 字` : ''}
                    </div>
                  )}
                  {graph.tree && <KnowledgeGraph key={graphViewKey} tree={graph.tree} floaters={graph.floaters} relations={graph.relations} view={graph.view} onViewChange={commitGraphView} />}
                  {!graph.loading && !graph.error && !graph.tree && graph.text && (
                    <div>
                      <div data-testid="graph-fallback" style={{ padding: '10px 12px', backgroundColor: 'var(--warn-bg)', border: '1px solid var(--warn-border)', color: 'var(--warn-strong)', borderRadius: '8px', fontSize: '12px', marginBottom: '14px', lineHeight: 1.7 }}>
                        模型没有按「层级结构」返回，已降级为文本。重新生成一次通常就好了。
                      </div>
                      <MarkdownView text={graph.text} highlights={[]} onTermClick={() => {}} />
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 拖拽提示条 */}
      {isDragging && (
        <div style={{ position: 'fixed', top: 12, left: '50%', transform: 'translateX(-50%)', backgroundColor: 'var(--accent-text)', color: 'white', padding: '6px 14px', borderRadius: '9999px', fontSize: '12px', zIndex: 3000, pointerEvents: 'none' }}>
          拖到目标位置松手 · 上/下=排序 · 中间=成为子节点
        </div>
      )}
      {tabDrag?.mode === 'split' && (
        <div style={{ position: 'fixed', top: 12, left: '50%', transform: 'translateX(-50%)', backgroundColor: '#7c3aed', color: 'white', padding: '6px 14px', borderRadius: '9999px', fontSize: '12px', zIndex: 3000, pointerEvents: 'none' }}>
          松手放到{tabDrag.dropSide === 'left' ? '左' : '右'}侧形成分屏
        </div>
      )}
      {paneDrag?.active && (
        <div style={{ position: 'fixed', top: 12, left: '50%', transform: 'translateX(-50%)', backgroundColor: 'var(--ok-text)', color: 'white', padding: '6px 14px', borderRadius: '9999px', fontSize: '12px', zIndex: 3000, pointerEvents: 'none' }}>
          拖到另一个分屏上松手，交换位置
        </div>
      )}
    </div>
  )
}

/** 附件解析：节点对话与欢迎页共用，解析全在这台机器上完成 */
/** 图片压缩：长边 1400 发给模型，另存 200px 缩略图进存档；都在内存里，不落盘 */
async function compressImage(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    // 透明 PNG 转 JPEG 会变黑底，先铺一层白
    ctx.fillStyle = 'var(--bg-card)'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(bitmap, 0, 0, width, height)

    const thumbScale = Math.min(1, 200 / Math.max(width, height))
    const tw = Math.max(1, Math.round(width * thumbScale))
    const th = Math.max(1, Math.round(height * thumbScale))
    const thumb = document.createElement('canvas')
    thumb.width = tw
    thumb.height = th
    const tctx = thumb.getContext('2d')
    tctx.fillStyle = 'var(--bg-card)'
    tctx.fillRect(0, 0, tw, th)
    tctx.drawImage(canvas, 0, 0, tw, th)

    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.82),
      thumbUrl: thumb.toDataURL('image/jpeg', 0.55),
      width,
      height,
    }
  } finally {
    bitmap.close?.()
  }
}

function useAttachment({ vision = false } = {}) {
  const [attach, setAttach] = useState(null)
  const fileRef = useRef(null)

  const track = p => setAttach(a => {
    if (!a || a.status !== 'parsing') return a
    const label = p.stage === 'pdf' ? `正在读取第 ${p.done}/${p.total} 页…` : (p.label || a.label)
    const progress = p.stage === 'pdf' ? Math.round((p.done / Math.max(1, p.total)) * 100) : (p.progress ?? a.progress)
    return { ...a, label, progress }
  })

  async function pickFile(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const isImage = /^image\//.test(file.type || '')

    if (isImage) {
      // 图片：先压缩。模型能看图就直接把原图发过去，否则退回本机 OCR
      setAttach({ status: 'parsing', kind: 'image', mode: vision ? 'vision' : 'ocr', name: file.name, label: '正在压缩图片…', progress: 0 })
      try {
        const img = await compressImage(file)
        if (vision) {
          setAttach({
            status: 'ready', kind: 'image', mode: 'vision', name: file.name,
            dataUrl: img.dataUrl, thumbUrl: img.thumbUrl, width: img.width, height: img.height,
            text: '', chars: 0, kb: Math.max(1, Math.round((img.dataUrl.length * 3) / 4 / 1024)),
          })
          return
        }
        const { extractFile } = await import('../lib/extract-text.js')
        const res = await extractFile(file, track)
        setAttach({
          status: 'ready', kind: 'image', mode: 'ocr', name: file.name,
          thumbUrl: img.thumbUrl, width: img.width, height: img.height,
          text: res.text, chars: res.text.length, truncated: res.truncated,
          warning: res.warning || '', pages: res.pages || 0,
        })
      } catch (err) {
        setAttach({ status: 'error', kind: 'image', mode: vision ? 'vision' : 'ocr', name: file.name, message: err?.message || '这张图没能处理' })
      }
      return
    }

    // 文本类文件：照旧抽取正文
    setAttach({ status: 'parsing', kind: 'text', mode: 'text', name: file.name, label: '正在读取…', progress: 0 })
    try {
      const { extractFile } = await import('../lib/extract-text.js')
      const res = await extractFile(file, track)
      setAttach({
        status: 'ready', kind: 'text', mode: 'text', name: file.name,
        text: res.text, chars: res.text.length, truncated: res.truncated,
        warning: res.warning || '', pages: res.pages || 0,
      })
    } catch (err) {
      setAttach({ status: 'error', kind: 'text', mode: 'text', name: file.name, message: err?.message || '这个文件没能解析出文字' })
    }
  }

  return { attach, setAttach, fileRef, pickFile }
}

/** 附件条：解析中显示进度，失败给出原因，成功后显示字数/页数/截断提示 */
function AttachmentBar({ attach, onRemove }) {
  if (!attach) return null
  return (
    <div data-testid="attachment-bar" data-attach-status={attach.status} data-attach-mode={attach.mode || 'text'}
      style={{
        display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px',
        padding: '5px 9px', borderRadius: '6px', fontSize: '11px', lineHeight: 1.6,
        backgroundColor: attach.status === 'error' ? 'var(--danger-bg)' : attach.status === 'parsing' ? 'var(--bg-app)' : '#f0f9ff',
        border: `1px solid ${attach.status === 'error' ? 'var(--danger-border)' : attach.status === 'parsing' ? 'var(--border)' : '#bae6fd'}`,
        color: attach.status === 'error' ? '#b91c1c' : attach.status === 'parsing' ? 'var(--text-secondary)' : '#0369a1',
      }}>
      <span style={{ flexShrink: 0 }}>📎</span>
      <span data-testid="attachment-name" style={{ fontWeight: 600, maxWidth: '40%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{attach.name}</span>
      <span data-testid="attachment-meta" style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {attach.status === 'parsing'
          ? `${attach.label}${attach.progress ? ` ${attach.progress}%` : ''}`
          : attach.status === 'error'
            ? attach.message
            : attach.mode === 'vision'
              ? `${attach.width}×${attach.height} · 约 ${attach.kb}KB，按原图发给模型`
              : `${attach.chars.toLocaleString('zh-CN')} 字${attach.pages > 1 ? ` · ${attach.pages} 页` : ''}${attach.truncated ? ' · 已截断到上限' : ''}${attach.warning ? ` · ${attach.warning}` : ''}`}
      </span>
      {attach.status !== 'parsing' && (
        <button type="button" data-testid="attachment-remove" onClick={onRemove} title="移除附件"
          style={{ flexShrink: 0, border: 'none', background: 'transparent', cursor: 'pointer', color: 'inherit', opacity: 0.6, fontSize: '13px', padding: '0 2px', lineHeight: 1 }}>×</button>
      )}
    </div>
  )
}

/* ============================================================
   欢迎页：不绑定节点，直接开一段自由对话
   ============================================================ */
function WelcomePanel({ value, onChange, onSend, hasKey, suggestions, model = '', onDocImport, docBusy = '', docError = '' }) {
  const inputRef = useRef(null)
  const docRef = useRef(null)
  const { attach, setAttach, fileRef, pickFile } = useAttachment({ vision: modelSupportsVision(model) })
  const ready = attach && attach.status === 'ready' ? attach : null
  const canSend = !!value.trim() || !!ready

  useEffect(() => { inputRef.current?.focus() }, [])

  function submit() {
    if (!canSend) return
    onSend(value, ready)
  }

  return (
    <div data-testid="welcome" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', backgroundColor: 'var(--bg-app)' }}>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '32px 24px 8px' }}>
        <div style={{ fontSize: '12px', color: 'var(--text-muted)', letterSpacing: '0.18em', marginBottom: '12px' }}>非线性学习</div>
        <h1 style={{ fontSize: '28px', fontWeight: 700, color: 'var(--text-strong)', margin: '0 0 10px', letterSpacing: '-0.01em' }}>今天想搞懂什么？</h1>
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: '0 0 26px', lineHeight: 1.7, textAlign: 'center' }}>
          直接开聊，不用先建节点；这段对话会自动成为左侧大纲里的一个新节点。
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'center', maxWidth: '760px' }}>
          {suggestions.map(text => (
            <button key={text} data-testid="welcome-suggestion" onClick={() => { onChange(text); inputRef.current?.focus() }}
              style={{
                padding: '8px 14px', borderRadius: '999px', border: '1px solid var(--border)', backgroundColor: 'var(--bg-card)',
                color: 'var(--text-body)', fontSize: '13px', cursor: 'pointer', maxWidth: '360px',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
              }}
              onMouseEnter={e => e.currentTarget.style.borderColor = '#bfdbfe'}
              onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--border)'}>{text}</button>
          ))}
        </div>
      </div>

      <div style={{ padding: '0 24px 22px', display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
        <div style={{
          width: '100%', maxWidth: '760px', border: '1px solid var(--border)', borderRadius: '18px',
          backgroundColor: 'var(--bg-card)', boxShadow: '0 10px 28px rgba(15,23,42,0.07)', padding: '10px 14px 12px'
        }}>
          <input ref={fileRef} type="file" data-testid="file-input" onChange={pickFile} style={{ display: 'none' }} accept={ACCEPT_FILES} />
          <input ref={docRef} type="file" data-testid="doc-file-input" accept={ACCEPT_DOC}
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onDocImport && onDocImport(f) }}
            style={{ display: 'none' }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
            <button type="button" data-testid="welcome-attach" onClick={() => fileRef.current?.click()}
              disabled={attach?.status === 'parsing'}
              title="添加文件（txt / md / pdf / docx / 图片）"
              style={{
                flexShrink: 0, width: '24px', height: '24px', lineHeight: 1, borderRadius: '999px', padding: 0,
                border: '1px solid var(--border)',
                backgroundColor: attach?.status === 'parsing' ? 'var(--bg-muted)' : 'var(--bg-card)',
                color: attach?.status === 'parsing' ? 'var(--text-muted)' : 'var(--text-soft)',
                cursor: attach?.status === 'parsing' ? 'default' : 'pointer', fontSize: '13px',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>📎</button>
            <button type="button" data-testid="doc-button" onClick={() => docRef.current?.click()}
              disabled={!!docBusy}
              title="打开文档阅读（txt / md / docx / pdf / html，不发给模型）"
              style={{
                flexShrink: 0, width: '24px', height: '24px', lineHeight: 1, borderRadius: '999px', padding: 0,
                border: '1px solid var(--warn-border)', backgroundColor: docBusy ? '#fef3c7' : 'var(--warn-bg)',
                color: 'var(--warn-text)', cursor: docBusy ? 'default' : 'pointer', fontSize: '13px',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>📄</button>
            <span style={{ fontSize: '11px', color: docError ? 'var(--danger-text)' : 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {docBusy ? `正在读取 ${docBusy}…` : docError ? docError : ready ? '不写字也能直接发，问题会自动补上' : attach?.status === 'parsing' ? '正在解析…' : ''}
            </span>
          </div>
          <AttachmentBar attach={attach} onRemove={() => setAttach(null)} />
          <textarea ref={inputRef} data-testid="welcome-input" rows={2} value={value}
            onChange={e => onChange(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() } }}
            placeholder={hasKey ? '输入你的问题，Enter 发送…' : '先配置模型 API Key，再开始对话'}
            style={{
              width: '100%', boxSizing: 'border-box', border: 'none', outline: 'none', resize: 'none',
              backgroundColor: 'transparent', color: 'var(--text-strong)', fontSize: '14px', lineHeight: 1.7, maxHeight: '180px'
            }} />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '4px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Enter 发送 · Shift + Enter 换行</span>
            <button data-testid="welcome-send" onClick={submit} disabled={!canSend} title="开始对话"
              style={{
                width: '32px', height: '32px', borderRadius: '50%', border: 'none', lineHeight: 1,
                backgroundColor: canSend ? '#2563eb' : 'var(--border)', color: 'white', fontSize: '15px',
                cursor: canSend ? 'pointer' : 'default', transition: 'background-color 0.15s'
              }}>↑</button>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   Pane 组件（每个对话流）
   ============================================================ */
function PaneView({ pane, paneStyle, canClose, isActive, onFocus, onClose, messages, nodeName, highlights, onTermClick, onTermContextMenu, onTermDoubleClick, onSend, onDeleteMessage, isPaneDragging, isPaneDropTarget, onPaneDragStart, hasKey, focusMsgId, focusKeyword = '', prompts = [], onOpenPrompts, branchPlan = null, inputHeight = 0, onInputHeightChange, model = '', historyMemo = '', doc = null, onDocImport, onDocToggle, onDocRemove, docBusy = '', docError = '' }) {
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  // 待发送的附件：与欢迎页共用同一套解析逻辑；图片是否直发取决于当前模型能不能看图
  const { attach, setAttach, fileRef, pickFile } = useAttachment({ vision: modelSupportsVision(model) })
  const docRef = useRef(null)
  const taRef = useRef(null)
  const messagesRef = useRef(null)
  const docReaderRef = useRef(null)

  // 搜索命中：让命中的那一行落在消息区上方三分之一处（长回答里命中词通常在中间，所以按词定位，不按消息顶部）
  // 文档置顶后阅读区不在消息滚动的容器里，命中文档正文时改为滚动阅读区自己
  useEffect(() => {
    if (!focusMsgId) return
    let raf = 0
    let tries = 0
    const tick = () => {
      const c = messagesRef.current
      const reader = docReaderRef.current
      const sel = `[data-msg-id="${CSS.escape(String(focusMsgId))}"]`
      const el = (c && c.querySelector(sel)) || (reader && reader.querySelector(sel))
      const scroller = el && reader && reader.contains(el) ? reader : c
      if (scroller && el) {
        const cr = scroller.getBoundingClientRect()
        const hit = findKeywordRect(el, focusKeyword)
        const top = hit ? hit.top : el.getBoundingClientRect().top
        scroller.scrollTop += (top - cr.top) - Math.round(scroller.clientHeight / 3)
        return
      }
      if (tries++ < 20) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [focusMsgId, focusKeyword, pane.tabId])

  // 上限跟着窗口走：小窗口里别把消息区挤没
  function inputMaxHeight() {
    const h = typeof window === 'undefined' ? INPUT_MAX_H : window.innerHeight * 0.4
    return Math.max(120, Math.min(INPUT_MAX_H, h))
  }

  // 自动增高：内容多长就多高，超过上限改为框内滚动；手动拖过的高度是下限
  useEffect(() => {
    const el = taRef.current
    if (!el) return
    const max = inputMaxHeight()
    el.style.height = 'auto'
    const auto = el.scrollHeight + 2
    const next = Math.min(Math.max(auto, inputHeight || 0), max)
    el.style.height = next + 'px'
    el.style.overflowY = auto > max ? 'auto' : 'hidden'
  }, [input, inputHeight, pane.tabId])

  // 拖输入区上边缘改高度：往上拖变高
  function startInputResize(e) {
    e.preventDefault()
    e.stopPropagation()
    const el = taRef.current
    if (!el) return
    const startY = e.clientY
    const startH = el.getBoundingClientRect().height
    const max = inputMaxHeight()
    function onMove(ev) {
      if (onInputHeightChange) onInputHeightChange(Math.min(startH + (startY - ev.clientY), max))
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  // 支线记忆摘要：告诉用户这次带了哪些上级节点、其中几条是压缩过的
  const memoryParts = []
  if (branchPlan && branchPlan.items.length > 0) {
    const digestCount = branchPlan.items.filter(i => i.mode === 'digest').length
    const rawCount = branchPlan.items.filter(i => i.mode === 'raw').length
    const nameOnly = branchPlan.items.filter(i => i.mode === 'name-only').length
    if (digestCount > 0) memoryParts.push(`${digestCount} 段压缩`)
    if (rawCount > 0) memoryParts.push(`${rawCount} 段原文`)
    if (nameOnly > 0) memoryParts.push(`${nameOnly} 个只记名字`)
  }
  if (historyMemo) memoryParts.push('早期讨论已压成要点')

  async function handleSend() {
    if (sending) return
    const ready = attach && attach.status === 'ready' ? attach : null
    // 只丢文件不写字也允许：当成「帮我读这份文件」
    const text = input.trim() || (ready ? `读一下附件《${ready.name}》，先概括要点，再讲讲可以怎么拆成学习支线。` : '')
    if (!text) return
    setInput('')
    setAttach(null)
    setSending(true)
    await onSend(text, ready)
    setSending(false)
  }

  // 快捷短语：替换节点名后直接发出，不占用输入框
  async function handlePrompt(prompt) {
    if (sending) return
    const text = renderPrompt(prompt.template, nodeName)
    if (!text.trim()) return
    setSending(true)
    await onSend(text)
    setSending(false)
  }

  return (
    <div data-testid="pane" data-pane-id={pane.id} onMouseDown={onFocus} style={{
      ...paneStyle, display: 'flex', flexDirection: 'column', borderLeft: '1px solid var(--border)',
      backgroundColor: isActive ? 'var(--bg-card)' : 'var(--bg-subtle)', overflow: 'hidden', position: 'relative',
      opacity: isPaneDragging ? 0.5 : 1,
      outline: isPaneDropTarget ? '3px dashed #2563eb' : 'none',
      outlineOffset: '-3px'
    }}>
      {/* 标题栏（分屏拖拽把手） */}
      <div data-testid="pane-handle" onMouseDown={(e) => onPaneDragStart(e, pane.id)}
        style={{
          padding: '8px 16px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center',
          justifyContent: 'space-between', backgroundColor: 'var(--bg-app)', flexShrink: 0,
          cursor: isPaneDragging ? 'grabbing' : 'grab', userSelect: 'none'
        }}>
        <span data-testid="pane-title" style={{ fontSize: '13px', fontWeight: '600', color: isActive ? 'var(--accent-text)' : 'var(--text-body)' }}>
          {`⠿ 📂 ${nodeName || '未选择节点'}`}
        </span>
        {canClose && <span className="pane-close" data-testid="pane-close" onClick={onClose} style={{ cursor: 'pointer', color: 'var(--text-muted)', fontSize: '16px', padding: '0 4px' }} title="关闭分屏">×</span>}
      </div>

      {/* 文档置顶栏：像聊天置顶一样常驻在消息区上方，对话滚到哪儿都能直接展开或收起 */}
      {doc && (
        <div data-testid="doc-dock" data-open={doc.open ? '1' : '0'}
          style={{
            flexShrink: 0, padding: '12px 16px', borderBottom: '1px solid var(--border)',
            backgroundColor: isActive ? 'var(--bg-card)' : 'var(--bg-subtle)',
          }}>
          <div data-testid="doc-card" data-open={doc.open ? '1' : '0'} data-doc-name={doc.name}
            onClick={() => onDocToggle && onDocToggle(pane.tabId, !doc.open)}
            title={doc.open ? '点击收起文档' : '点击展开阅读'}
            style={{
              display: 'flex', alignItems: 'center', gap: '10px',
              marginBottom: doc.open && !doc.lost ? '10px' : 0,
              padding: '10px 12px', borderRadius: '10px', backgroundColor: 'var(--warn-bg)',
              border: '1px solid var(--warn-border)', cursor: 'pointer',
            }}>
            <span style={{ fontSize: '16px', flexShrink: 0 }}>📄</span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--warn-strong)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {doc.name}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--warn-text)' }}>
                {doc.lost ? `正文未保存 · 原 ${doc.chars.toLocaleString()} 字，请重新导入` : `${doc.chars.toLocaleString()} 字${doc.pages ? ` · ${doc.pages} 页` : ''}${doc.truncated ? ' · 超出部分未载入' : ''} · 学习材料，不会发给模型`}
              </div>
            </div>
            <span style={{ fontSize: '12px', color: 'var(--warn-strong)', flexShrink: 0 }}>{doc.open ? '收起' : '阅读'}</span>
            <span data-testid="doc-remove" title="移除这份文档"
              onClick={e => { e.stopPropagation(); onDocRemove && onDocRemove(pane.tabId) }}
              style={{ flexShrink: 0, color: 'var(--warn-text)', padding: '0 4px', fontSize: '14px' }}>×</span>
          </div>
          {doc.open && !doc.lost && (
            <div ref={docReaderRef} data-testid="doc-reader" data-msg-id={`doc-${doc.id}`} data-node-id={pane.tabId}
              className="doc-reader"
              style={{
                padding: '22px 26px', borderRadius: '10px',
                backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)',
                maxHeight: 'min(50vh, 600px)', overflowY: 'auto',
              }}>
              <MarkdownView text={doc.text}
                highlights={(highlights || []).filter(h => h.msgId === `doc-${doc.id}` && (!h.nodeId || h.nodeId === pane.tabId))}
                onTermClick={onTermClick} onTermContextMenu={onTermContextMenu} onTermDoubleClick={onTermDoubleClick} />
            </div>
          )}
        </div>
      )}

      {/* 消息区 */}
      <div ref={messagesRef} key={pane.tabId || 'empty'} data-testid="messages" style={{ flex: 1, padding: '16px', overflowY: 'auto' }}>
        {!pane.tabId ? (
          <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '14px', marginTop: '60px' }}>从左侧大纲选择节点</div>
        ) : messages.length === 0 ? (
          doc ? null : (
            <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px', marginTop: '40px' }}>还没有对话，在下方提问开始学习 🎓</div>
          )
        ) : (
          messages.map((msg, i) => {
            const mid = msg.id || ('i' + i)
            const marks = (highlights || []).filter(h => !h.msgId || (h.msgId === mid && (!h.nodeId || h.nodeId === pane.tabId)))
            // 单条消息的删除：鼠标移到这一行才出现；生成中不显示，避免打断流式输出
            const actions = msg.loading ? null : (
              <div className="msg-actions" data-testid="msg-actions" style={{ display: 'flex', marginTop: '3px' }}>
                <button type="button" className="msg-action" data-testid="msg-delete" data-danger="1"
                  title="删除这条消息"
                  onClick={() => onDeleteMessage && onDeleteMessage(i)}>删除</button>
              </div>
            )
            return (
            <div key={i} className="msg-row" data-testid="msg-row" data-role={msg.role}
              style={{
                display: 'flex', flexDirection: 'column',
                alignItems: msg.role === 'user' ? 'flex-end' : 'flex-start', marginBottom: '14px',
                borderRadius: '12px', transition: 'box-shadow 0.2s',
                boxShadow: focusMsgId === mid ? '0 0 0 3px #fbbf24' : 'none',
              }}>
              <div data-testid={msg.role === 'user' ? 'msg-user' : 'msg-ai'} data-msg-id={mid} data-node-id={pane.tabId}
                data-focus={focusMsgId && focusMsgId === mid ? 'true' : undefined} style={{
                backgroundColor: msg.role === 'user' ? '#2563eb' : (msg.error ? 'var(--danger-bg)' : 'var(--bg-card)'),
                color: msg.role === 'user' ? 'white' : (msg.error ? 'var(--danger-text)' : 'var(--text-strong)'),
                border: msg.role === 'ai' && !msg.error ? '1px solid var(--border)' : 'none',
                borderRadius: msg.role === 'user' ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                padding: msg.role === 'user' ? '8px 14px' : '12px 16px',
                maxWidth: msg.role === 'user' ? '80%' : '100%',
                fontSize: '13px', lineHeight: '1.6'
              }}>
                {msg.loading ? (
                  <span style={{ color: 'var(--text-secondary)' }}>⏳ AI 正在思考...</span>
                ) : msg.role === 'ai' ? (
                  <MarkdownView text={msg.text} highlights={marks} onTermClick={onTermClick} onTermContextMenu={onTermContextMenu} onTermDoubleClick={onTermDoubleClick} />
                ) : (
                  <>
                    {msg.attachment && (
                      <div data-testid="msg-attachment" data-attachment-name={msg.attachment.name}
                        data-attachment-kind={msg.attachment.kind || 'text'}
                        title={String(msg.attachment.text || '').slice(0, 800)}
                        style={{
                          display: 'flex', width: 'fit-content', alignItems: 'center', gap: '6px', marginBottom: '6px',
                          padding: '2px 8px', borderRadius: '6px', backgroundColor: 'rgba(255,255,255,0.18)',
                          fontSize: '11px', lineHeight: 1.7, maxWidth: '100%',
                        }}>
                        {msg.attachment.thumbUrl
                          // 缩略图是本地 data URL，体积已经压到几 KB，不值得再走 next/image
                          /* eslint-disable-next-line @next/next/no-img-element */
                          ? <img src={msg.attachment.thumbUrl} alt="" style={{ width: '28px', height: '28px', objectFit: 'cover', borderRadius: '4px', flexShrink: 0 }} />
                          : <span>📎</span>}
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{msg.attachment.name}</span>
                        <span style={{ opacity: 0.75, flexShrink: 0 }}>
                          {msg.attachment.mode === 'vision' ? '原图' : `${(msg.attachment.chars || 0).toLocaleString('zh-CN')} 字`}
                        </span>
                      </div>
                    )}
                    <span style={{ whiteSpace: 'pre-wrap' }}>{msg.text}</span>
                  </>
                )}
              </div>
              {actions}
            </div>
            )
          })
        )}
      </div>

      {/* 输入框 */}
      {pane.tabId && (
        <div style={{ borderTop: '1px solid var(--border)', padding: '12px', backgroundColor: 'var(--bg-card)', flexShrink: 0, position: 'relative' }}>
          {/* 拖上边缘改高度 */}
          <div data-testid="input-resize" title="拖动调整输入框高度" onPointerDown={startInputResize}
            style={{
              position: 'absolute', left: 0, right: 0, top: '-5px', height: '10px',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'ns-resize', touchAction: 'none',
            }}>
            <span className="input-grip" style={{ width: '40px', height: '3px', borderRadius: '999px' }} />
          </div>
          {memoryParts.length > 0 && (
            <div data-testid="branch-memory" data-memory-items={branchPlan?.items.length || 0}
              data-history-memo={historyMemo ? '1' : '0'}
              title="提问时会把这些上级节点的内容一并交给模型，长对话已经压成要点"
              style={{
                display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '8px',
                padding: '4px 9px', borderRadius: '6px', backgroundColor: 'var(--purple-bg)',
                border: '1px solid var(--purple-border)', color: 'var(--purple-text)', fontSize: '11px', lineHeight: 1.6
              }}>
              {branchPlan && branchPlan.items.length > 0 && (
                <>
                  <span>已带上上级记忆：{branchPlan.pathNames.slice(0, -1).join(' › ')}</span>
                  <span style={{ color: '#c4b5fd' }}>·</span>
                </>
              )}
              <span>{memoryParts.join(' · ')}</span>
            </div>
          )}
          <div data-testid="prompt-bar" style={{
            display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px',
            overflowX: 'auto', paddingBottom: '2px'
          }}>
            <input ref={fileRef} type="file" data-testid="file-input" onChange={pickFile} style={{ display: 'none' }}
              accept={ACCEPT_FILES} />
            <input ref={docRef} type="file" data-testid="doc-file-input" accept={ACCEPT_DOC}
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onDocImport && onDocImport(f) }}
              style={{ display: 'none' }} />
            <button type="button" data-testid="attach-button" onClick={() => fileRef.current?.click()}
              disabled={sending || attach?.status === 'parsing'}
              title="添加文件（txt / md / pdf / docx / 图片）"
              style={{
                flexShrink: 0, width: '24px', height: '24px', lineHeight: 1, borderRadius: '999px', padding: 0,
                border: '1px solid var(--border)',
                backgroundColor: (sending || attach?.status === 'parsing') ? 'var(--bg-muted)' : 'var(--bg-card)',
                color: (sending || attach?.status === 'parsing') ? 'var(--text-muted)' : 'var(--text-soft)',
                cursor: (sending || attach?.status === 'parsing') ? 'default' : 'pointer', fontSize: '13px',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>📎</button>
            <button type="button" data-testid="doc-button" onClick={() => docRef.current?.click()}
              disabled={sending || !!docBusy}
              title="打开文档阅读（txt / md / docx / pdf / html，不发给模型）"
              style={{
                flexShrink: 0, width: '24px', height: '24px', lineHeight: 1, borderRadius: '999px', padding: 0,
                border: '1px solid var(--warn-border)',
                backgroundColor: docBusy ? '#fef3c7' : 'var(--warn-bg)',
                color: 'var(--warn-text)',
                cursor: (sending || docBusy) ? 'default' : 'pointer', fontSize: '13px',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>📄</button>
            {(docBusy || docError) && (
              <span data-testid="doc-hint" style={{ fontSize: '11px', color: docError ? 'var(--danger-text)' : 'var(--warn-text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {docBusy ? `正在读取 ${docBusy}…` : docError}
              </span>
            )}
            {prompts.map(p => (
              <button key={p.id} type="button" data-testid="prompt-chip" data-prompt-title={p.title}
                onClick={() => handlePrompt(p)} disabled={sending}
                title={`发送：${renderPrompt(p.template, nodeName) || p.template}`}
                style={{
                  flexShrink: 0, border: '1px solid var(--border)', borderRadius: '999px', padding: '4px 10px',
                  fontSize: '12px', whiteSpace: 'nowrap', lineHeight: 1.5,
                  backgroundColor: sending ? 'var(--bg-muted)' : 'var(--bg-app)',
                  color: sending ? 'var(--text-muted)' : 'var(--text-body)',
                  cursor: sending ? 'default' : 'pointer'
                }}>{p.title}</button>
            ))}
            <button type="button" data-testid="prompt-manage" onClick={onOpenPrompts} title="编辑提示词库"
              style={{
                flexShrink: 0, width: '24px', height: '24px', lineHeight: 1,
                border: '1px dashed var(--border-strong)', borderRadius: '999px', backgroundColor: 'var(--bg-card)',
                color: 'var(--text-secondary)', fontSize: '14px', cursor: 'pointer'
              }}>＋</button>
          </div>
          <AttachmentBar attach={attach} onRemove={() => setAttach(null)} />
          <div style={{ display: 'flex', gap: '6px', alignItems: 'flex-end' }}>
            <textarea ref={taRef} data-testid="chat-input" value={input} rows={1}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); handleSend() } }}
              disabled={sending}
              placeholder={hasKey ? `在"${nodeName}"中提问... ↩` : '请先配置 API Key'}
              style={{
                flex: 1, minWidth: 0, border: '1px solid var(--border-strong)', borderRadius: '8px', padding: '8px 12px',
                fontSize: '13px', lineHeight: 1.6, outline: 'none', resize: 'none', fontFamily: 'inherit',
                minHeight: INPUT_MIN_H, overflowY: 'hidden',
                backgroundColor: sending ? 'var(--bg-muted)' : 'var(--bg-card)', color: 'var(--text-strong)'
              }} />
            <button data-testid="send" onClick={handleSend} disabled={sending} style={{
              backgroundColor: sending ? 'var(--text-muted)' : '#2563eb', color: 'white',
              padding: '8px 14px', borderRadius: '8px', fontSize: '13px', fontWeight: '500',
              border: 'none', cursor: sending ? 'not-allowed' : 'pointer'
            }}>
              {sending ? '生成中' : '发送'}
            </button>
          </div>
        </div>
      )}

      {/* 分屏交换提示 */}
      {isPaneDropTarget && (
        <div style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(37,99,235,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', zIndex: 100 }}>
          <span style={{ backgroundColor: '#2563eb', color: 'white', padding: '6px 14px', borderRadius: '8px', fontSize: '13px', fontWeight: '600' }}>⇄ 交换到此处</span>
        </div>
      )}
    </div>
  )
}

/* ============================================================
   提示词库弹窗：标题 + 模板，模板里插入节点名占位
   ============================================================ */
function PromptLibrary({ prompts, onChange, onClose, nodeName }) {
  const taRefs = useRef({})

  function update(id, patch) {
    onChange(prompts.map(p => (p.id === id ? { ...p, ...patch } : p)))
  }

  function move(id, delta) {
    const idx = prompts.findIndex(p => p.id === id)
    const next = idx + delta
    if (idx < 0 || next < 0 || next >= prompts.length) return
    const list = prompts.slice()
    const tmp = list[idx]
    list[idx] = list[next]
    list[next] = tmp
    onChange(list)
  }

  function insertToken(id) {
    const cur = prompts.find(p => p.id === id)
    const el = taRefs.current[id]
    if (!cur) return
    // 以输入框里的实时内容为准：state 可能还落后于用户刚敲进去的字
    const base = el ? el.value : cur.template
    const focused = el && document.activeElement === el
    const pos = focused ? el.selectionStart : base.length
    const end = focused ? el.selectionEnd : pos
    const next = (base.slice(0, pos) + PROMPT_NODE_TOKEN + base.slice(end)).slice(0, PROMPT_TEMPLATE_MAX)
    update(id, { template: next })
    requestAnimationFrame(() => {
      if (!el) return
      el.focus()
      const caret = Math.min(pos + PROMPT_NODE_TOKEN.length, next.length)
      el.setSelectionRange(caret, caret)
    })
  }

  function addPrompt() {
    if (prompts.length >= PROMPT_LIMIT) return
    onChange([...prompts, {
      id: 'p-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      title: '新提示词',
      template: PROMPT_NODE_TOKEN
    }])
  }

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div data-testid="prompt-modal" onClick={onClose} style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 5000 }}>
      <div onClick={e => e.stopPropagation()} style={{
        backgroundColor: 'var(--bg-card)', borderRadius: '14px', padding: '22px', width: '580px', maxWidth: '92vw',
        maxHeight: '84vh', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 40px rgba(0,0,0,0.25)'
      }}>
        <h3 style={{ fontSize: '18px', fontWeight: 'bold', color: 'var(--text-strong)', margin: '0 0 6px' }}>提示词库</h3>
        <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: '0 0 14px', lineHeight: 1.7 }}>
          改动即时保存。点「插入节点名」把占位积木放进模板，发送时自动换成当前节点名；这一份库在所有窗口和分屏共用。
        </p>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', paddingRight: '2px' }}>
          {prompts.length === 0 && (
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '18px 0', textAlign: 'center' }}>还没有提示词，点下面的「新增一条」开始编。</div>
          )}
          {prompts.map((p, idx) => (
            <div key={p.id} data-testid="prompt-item" data-prompt-id={p.id}
              style={{ border: '1px solid var(--border)', borderRadius: '10px', padding: '10px 12px', backgroundColor: 'var(--bg-subtle)', flexShrink: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
                <input data-testid="prompt-title-input" value={p.title} maxLength={PROMPT_TITLE_MAX}
                  onChange={e => update(p.id, { title: e.target.value })}
                  placeholder="按钮标题"
                  style={{ width: '140px', border: '1px solid var(--border-strong)', borderRadius: '6px', padding: '5px 8px', fontSize: '12px', outline: 'none', backgroundColor: 'var(--bg-card)', color: 'var(--text-strong)', WebkitTextFillColor: 'var(--text-strong)', caretColor: 'var(--text-strong)' }} />
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{p.title.trim().length}/{PROMPT_TITLE_MAX}</span>
                <span style={{ flex: 1 }} />
                <button type="button" data-testid="prompt-move-up" disabled={idx === 0} onClick={() => move(p.id, -1)}
                  title="上移" style={{ border: 'none', background: 'transparent', color: idx === 0 ? 'var(--border-strong)' : 'var(--text-secondary)', cursor: idx === 0 ? 'default' : 'pointer', fontSize: '12px' }}>↑</button>
                <button type="button" data-testid="prompt-move-down" disabled={idx === prompts.length - 1} onClick={() => move(p.id, 1)}
                  title="下移" style={{ border: 'none', background: 'transparent', color: idx === prompts.length - 1 ? 'var(--border-strong)' : 'var(--text-secondary)', cursor: idx === prompts.length - 1 ? 'default' : 'pointer', fontSize: '12px' }}>↓</button>
                <button type="button" data-testid="prompt-remove" onClick={() => onChange(prompts.filter(x => x.id !== p.id))}
                  title="删除这条"
                  style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '14px', padding: '0 2px' }}>×</button>
              </div>

              <textarea data-testid="prompt-template-input" rows={2} value={p.template} maxLength={PROMPT_TEMPLATE_MAX}
                ref={el => { taRefs.current[p.id] = el }}
                onChange={e => update(p.id, { template: e.target.value })}
                placeholder="例如：{{节点}}是什么？"
                style={{ width: '100%', boxSizing: 'border-box', border: '1px solid var(--border-strong)', borderRadius: '6px', padding: '7px 9px', fontSize: '12px', lineHeight: 1.6, outline: 'none', resize: 'vertical', backgroundColor: 'var(--bg-card)', color: 'var(--text-strong)', WebkitTextFillColor: 'var(--text-strong)', caretColor: 'var(--text-strong)', fontFamily: 'inherit' }} />

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
                <button type="button" data-testid="prompt-insert-node" onClick={() => insertToken(p.id)}
                  style={{ border: '1px solid #bfdbfe', backgroundColor: 'var(--accent-bg)', color: 'var(--accent-text)', borderRadius: '6px', padding: '3px 8px', fontSize: '11px', cursor: 'pointer' }}>插入节点名</button>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{p.template.length}/{PROMPT_TEMPLATE_MAX}</span>
              </div>

              <div data-testid="prompt-preview" style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '6px', lineHeight: 1.7, wordBreak: 'break-word' }}>
                预览：
                {promptSegments(p.template).map((seg, i) => seg.token ? (
                  <span key={i} style={{ backgroundColor: '#dbeafe', color: 'var(--accent-text)', borderRadius: '4px', padding: '0 4px', fontWeight: 600 }}>{nodeName || '节点名'}</span>
                ) : (
                  <span key={i}>{seg.text}</span>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '14px', flexShrink: 0 }}>
          <button type="button" data-testid="prompt-add" onClick={addPrompt} disabled={prompts.length >= PROMPT_LIMIT}
            style={{
              border: '1px solid var(--border)', backgroundColor: 'var(--bg-card)', color: prompts.length >= PROMPT_LIMIT ? 'var(--text-muted)' : 'var(--text-body)',
              borderRadius: '8px', padding: '7px 12px', fontSize: '12px', cursor: prompts.length >= PROMPT_LIMIT ? 'default' : 'pointer'
            }}>＋ 新增一条（{prompts.length}/{PROMPT_LIMIT}）</button>
          <span style={{ flex: 1 }} />
          <button type="button" data-testid="prompt-close" onClick={onClose}
            style={{ backgroundColor: '#2563eb', color: 'white', border: 'none', borderRadius: '8px', padding: '7px 18px', fontSize: '13px', fontWeight: '500', cursor: 'pointer' }}>完成</button>
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   大纲递归组件
   ============================================================ */
function OutlineTree({ nodes, activeId, onSelect, onRightClick, onOpenMenu, renamingId, renameValue, setRenameValue, renameInputRef, confirmRename, startRename, dragState, isDragging, onDragStart, onDragEnd, onDragOver, collapsedIds = [], onToggleCollapse, depth = 0 }) {
  return nodes.map(node => {
    const hasChildren = node.children && node.children.length > 0
    const isCollapsed = collapsedIds.includes(node.id)
    const isDragOver = dragState?.overId === node.id
    const showBefore = isDragOver && dragState.position === 'before'
    const showAfter = isDragOver && dragState.position === 'after'
    const inside = isDragOver && dragState.position === 'inside'
    return (
      <div key={node.id}>
        {showBefore && <div style={{ height: 2, backgroundColor: '#2563eb', marginLeft: depth * 16 + 8 }} />}
        <div className="outline-row" data-testid="outline-node" data-node-name={plainName(node.name)} data-node-id={node.id} onClick={() => { if (!isDragging) onSelect(node.id) }}
          onContextMenu={e => onRightClick(e, node.id)}
          onMouseDown={e => onDragStart(e, node.id)} onMouseUp={onDragEnd} onMouseMove={e => onDragOver(e, node.id)}
          onMouseLeave={e => { onDragEnd(); if (node.id !== activeId && !isDragging) e.currentTarget.style.backgroundColor = 'transparent' }}
          style={{
            display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 8px', marginLeft: depth * 16, borderRadius: '6px', fontSize: '14px',
            color: node.id === activeId ? 'var(--accent-text)' : 'var(--text-body)',
            backgroundColor: inside ? '#dbeafe' : (node.id === activeId ? 'var(--accent-bg)' : 'transparent'),
            outline: inside ? '2px solid #2563eb' : 'none',
            opacity: dragState?.dragId === node.id ? 0.4 : 1,
            cursor: isDragging ? 'grabbing' : 'pointer', userSelect: 'none'
          }}
          onMouseEnter={e => { if (node.id !== activeId && !isDragging) e.currentTarget.style.backgroundColor = 'var(--bg-muted)' }}>
          {hasChildren ? (
            <span data-testid="node-toggle" data-node-id={node.id} data-collapsed={isCollapsed ? 'true' : 'false'}
              title={isCollapsed ? '展开子节点' : '收起子节点'}
              onClick={e => { e.stopPropagation(); onToggleCollapse(node.id) }}
              onMouseDown={e => e.stopPropagation()}
              style={{ width: '12px', flexShrink: 0, textAlign: 'center', color: 'var(--text-muted)', fontSize: '9px', cursor: 'pointer' }}>{isCollapsed ? '▶' : '▼'}</span>
          ) : <span style={{ width: '12px', flexShrink: 0 }} />}
          <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>{depth === 0 ? '📚' : '├─'}</span>
          {renamingId === node.id ? (
            <input ref={renameInputRef} value={renameValue} onChange={e => setRenameValue(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') confirmRename() }} onBlur={confirmRename} onClick={e => e.stopPropagation()}
              style={{ flex: 1, fontSize: '14px', border: '1px solid #3b82f6', borderRadius: '4px', padding: '2px 6px', outline: 'none' }} />
          ) : <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{plainName(node.name)}</span>}
          <button type="button" className="outline-more" data-testid="outline-more" data-node-id={node.id} title="节点操作" aria-label="节点操作"
            onClick={e => { e.stopPropagation(); onOpenMenu(e, node.id) }}
            onMouseDown={e => e.stopPropagation()}
            style={{
              marginLeft: 'auto', flexShrink: 0, border: 'none', background: 'transparent', color: 'var(--text-secondary)',
              cursor: 'pointer', width: '22px', height: '20px', borderRadius: '4px', padding: 0,
              fontSize: '13px', lineHeight: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>⋯</button>
        </div>
        {showAfter && <div style={{ height: 2, backgroundColor: '#2563eb', marginLeft: depth * 16 + 8 }} />}
        {hasChildren && !isCollapsed && (
          <OutlineTree nodes={node.children} activeId={activeId} onSelect={onSelect} onRightClick={onRightClick} onOpenMenu={onOpenMenu}
            renamingId={renamingId} renameValue={renameValue} setRenameValue={setRenameValue} renameInputRef={renameInputRef}
            confirmRename={confirmRename} startRename={startRename} dragState={dragState} isDragging={isDragging}
            onDragStart={onDragStart} onDragEnd={onDragEnd} onDragOver={onDragOver}
            collapsedIds={collapsedIds} onToggleCollapse={onToggleCollapse} depth={depth + 1} />
        )}
      </div>
    )
  })
}