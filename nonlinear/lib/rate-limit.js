const buckets = new Map()

/**
 * 极简内存限流：单进程够用，多实例部署时每台各算各的。
 * @returns {boolean} true 表示还在额度内
 */
export function allow(key, limit, windowMs) {
  const now = Date.now()
  const cur = buckets.get(key)
  if (!cur || cur.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return true
  }
  if (cur.count >= limit) return false
  cur.count += 1
  return true
}

export function clientIp(req) {
  const fwd = req?.headers?.get?.('x-forwarded-for')
  if (fwd) return fwd.split(',')[0].trim()
  return req?.headers?.get?.('x-real-ip') || 'local'
}

// 防止 Map 无限增长
setInterval(() => {
  const now = Date.now()
  for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k)
}, 10 * 60_000).unref?.()
