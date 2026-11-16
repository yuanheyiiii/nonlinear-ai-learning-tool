// 公网部署时的接口地址守卫。
// 本地/Docker 自建默认不收紧：用户可能连自己局域网里的 Ollama。
// 一旦跑到共享的托管平台（Vercel 等），/api/chat 就成了任何人都能调用的转发器，
// 必须禁止它被用来请求内网、云元数据地址或任意第三方站点。

export const DEFAULT_ALLOWED_HOSTS = ['api.deepseek.com']

const RESERVED_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  '::1',
  '0.0.0.0',
  'metadata.google.internal',
  'metadata',
])

export function isPrivateOrReservedHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (!host) return true
  if (RESERVED_HOSTS.has(host)) return true
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) return true

  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 169 && b === 254) return true          // 云厂商元数据
    if (a === 172 && b >= 16 && b <= 31) return true // 私有网段
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true // CGNAT
    return false
  }

  // IPv6 环回与链路本地
  if (host === '::' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return true
  return false
}

// restricted=false 时只做「协议合法」这一层（已由调用方完成），这里直接放行
export function guardEndpoint(endpoint, { restricted = false, allowedHosts = [] } = {}) {
  if (!restricted) return
  const url = new URL(endpoint)
  if (url.protocol !== 'https:') throw new Error('公网部署时接口地址必须是 https://')
  if (isPrivateOrReservedHost(url.hostname)) throw new Error('公网部署时接口地址不能指向内网或本机')
  const allowed = allowedHosts && allowedHosts.length ? allowedHosts : DEFAULT_ALLOWED_HOSTS
  if (!allowed.includes(url.hostname)) {
    throw new Error(`公网部署时接口地址必须在允许列表里（${allowed.join('、')}）`)
  }
}

export function parseAllowedHosts(raw) {
  return String(raw || '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean)
}
