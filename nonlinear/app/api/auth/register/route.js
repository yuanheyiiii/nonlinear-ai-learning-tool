import { NextResponse } from 'next/server'
import { createSession, createUser, sessionCookieOptions, validatePassword, validateUsername, SESSION_COOKIE } from '@/lib/auth'
import { allow, clientIp } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req) {
  if (!allow(`register:${clientIp(req)}`, 10, 60 * 60_000)) {
    return NextResponse.json({ error: '注册太频繁了，稍后再试。' }, { status: 429 })
  }

  let body
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: '请求格式不对。' }, { status: 400 })
  }

  const { username, password } = body || {}
  const usernameError = validateUsername(username)
  if (usernameError) return NextResponse.json({ error: usernameError }, { status: 400 })
  const passwordError = validatePassword(password)
  if (passwordError) return NextResponse.json({ error: passwordError }, { status: 400 })

  const result = await createUser(username, password)
  if (result.error) return NextResponse.json({ error: result.error }, { status: 409 })

  const token = createSession(result.user.id)
  const res = NextResponse.json({ user: result.user }, { status: 201 })
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(req))
  return res
}
