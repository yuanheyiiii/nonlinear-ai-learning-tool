import { NextResponse } from 'next/server'
import { createSession, findUserByUsername, sessionCookieOptions, verifyPassword, SESSION_COOKIE } from '@/lib/auth'
import { allow, clientIp } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req) {
  if (!allow(`login:${clientIp(req)}`, 10, 5 * 60_000)) {
    return NextResponse.json({ error: '尝试次数太多，请 5 分钟后再试。' }, { status: 429 })
  }

  let body
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: '请求格式不对。' }, { status: 400 })
  }

  const { username, password } = body || {}
  const row = findUserByUsername(username)
  // 用户不存在也照样跑一次哈希校验，避免用响应时间探测用户名
  const ok = row
    ? await verifyPassword(password, row.password_hash)
    : await verifyPassword(password, 'scrypt$0000$00')

  if (!row || !ok) {
    return NextResponse.json({ error: '用户名或密码不对。' }, { status: 401 })
  }

  const token = createSession(row.id)
  const res = NextResponse.json({ user: { id: row.id, username: row.username } })
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(req))
  return res
}
