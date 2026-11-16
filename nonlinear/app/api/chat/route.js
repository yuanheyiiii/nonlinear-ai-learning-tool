import { guardEndpoint, parseAllowedHosts } from '../../../lib/endpoint-guard.mjs'

export const runtime = 'nodejs'
// 流式回答可能比默认时限长；Vercel Hobby 最多 60s，其它平台会忽略这个值
export const maxDuration = 60

const DEFAULT_BASE_URL = 'https://api.deepseek.com/v1'
const DEFAULT_MODEL = 'deepseek-chat'
const TIMEOUT_MS = 120000

// 把用户填的 baseURL 归一成 chat/completions 端点：
// - 只接受 http/https，防止 file:/ftp: 之类
// - 拒绝带用户名密码的地址
// - 末尾已经带 /chat/completions 时不重复拼接
function resolveEndpoint(rawBaseUrl) {
  const value = typeof rawBaseUrl === 'string' && rawBaseUrl.trim() ? rawBaseUrl.trim() : DEFAULT_BASE_URL
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error('接口地址格式不正确')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('接口地址只支持 http:// 或 https://')
  }
  if (url.username || url.password) {
    throw new Error('接口地址不能包含用户名或密码')
  }
  const path = url.pathname.replace(/\/+$/, '')
  const endpointPath = /\/chat\/completions$/.test(path) ? path : `${path}/chat/completions`
  return `${url.origin}${endpointPath}${url.search}`
}

export async function POST(request) {
  try {
    const { apiKey, messages, baseUrl, model } = await request.json()
    if (!Array.isArray(messages)) return Response.json({ error: '消息格式不正确' }, { status: 400 })

    let endpoint
    try {
      endpoint = resolveEndpoint(baseUrl)
    } catch (err) {
      return Response.json({ error: err.message }, { status: 400 })
    }
    // 共享托管平台上，这个接口对任何人是开放的：只允许 https + 白名单，挡住 SSRF 与免费代理
    const restricted = process.env.VERCEL === '1' || process.env.RESTRICT_ENDPOINT === '1'
    try {
      guardEndpoint(endpoint, { restricted, allowedHosts: parseAllowedHosts(process.env.ALLOWED_BASE_HOSTS) })
    } catch (err) {
      return Response.json({ error: err.message }, { status: 400 })
    }

    // 本地模型（Ollama 等）通常不需要 Key；远程服务缺少 Key 直接拒绝
    const host = new URL(endpoint).hostname
    const isLocal = ['localhost', '127.0.0.1', '::1', '0.0.0.0'].includes(host)
    if (!apiKey && !isLocal) return Response.json({ error: '缺少 API Key' }, { status: 400 })
    const modelName = typeof model === 'string' && model.trim() ? model.trim() : DEFAULT_MODEL

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    let upstream
    try {
      upstream = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { 'Authorization': `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: modelName,
          messages: messages.map(m => ({ role: m.role, content: m.content })),
          stream: true,
        }),
        signal: controller.signal,
      })
    } catch (err) {
      const msg = err.name === 'AbortError' ? '上游接口超时' : '无法连接接口地址：' + err.message
      return Response.json({ error: msg }, { status: 502 })
    } finally {
      clearTimeout(timer)
    }

    if (!upstream.ok) {
      const raw = await upstream.text()
      let msg = `请求失败 (${upstream.status})`
      try { const j = JSON.parse(raw); msg = j?.error?.message || j?.message || msg } catch {}
      return Response.json({ error: msg }, { status: upstream.status })
    }

    return new Response(upstream.body, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
      },
    })
  } catch (err) {
    return Response.json({ error: '服务器异常：' + err.message }, { status: 500 })
  }
}
