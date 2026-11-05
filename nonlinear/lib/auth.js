import crypto from 'node:crypto'
import { promisify } from 'node:util'
import { getDb } from './db.js'

const scrypt = promisify(crypto.scrypt)

export const SESSION_COOKIE = 'nonlinear_session'
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000

export const USERNAME_RE = /^[a-zA-Z0-9_-]{3,24}$/

export function normalizeUsername(raw) {
  return String(raw ?? '').trim()
}

export function validateUsername(raw) {
  const name = normalizeUsername(raw)
  if (!name) return '请填写用户名。'
  if (!USERNAME_RE.test(name)) return '用户名需 3–24 位，只能用字母、数字、下划线或短横线。'
  return null
}

export function validatePassword(raw) {
  const pw = String(raw ?? '')
  if (pw.length < 8) return '密码至少 8 位。'
  if (pw.length > 200) return '密码太长了。'
  return null
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const buf = await scrypt(password, salt, 64)
  return `scrypt$${salt}$${buf.toString('hex')}`
}

export async function verifyPassword(password, stored) {
  const [algo, salt, hash] = String(stored ?? '').split('$')
  if (algo !== 'scrypt' || !salt || !hash) return false
  const expected = Buffer.from(hash, 'hex')
  if (!expected.length) return false
  const actual = await scrypt(String(password ?? ''), salt, expected.length)
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
}

export function findUserByUsername(username) {
  return getDb()
    .prepare('SELECT id, username, password_hash FROM users WHERE username = ? COLLATE NOCASE')
    .get(normalizeUsername(username))
}

export function findUserById(id) {
  return getDb().prepare('SELECT id, username FROM users WHERE id = ?').get(id)
}

export async function createUser(username, password) {
  const name = normalizeUsername(username)
  const id = crypto.randomUUID()
  const hash = await hashPassword(password)
  try {
    getDb()
      .prepare('INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)')
      .run(id, name, hash, Date.now())
  } catch (err) {
    // UNIQUE 冲突：注册时用户名已被占用
    if (String(err?.message || '').includes('UNIQUE')) return { error: '这个用户名已经被占用了。' }
    throw err
  }
  return { user: { id, username: name } }
}

export function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url')
  const now = Date.now()
  const db = getDb()
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now)
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(token, userId, now, now + SESSION_TTL_MS)
  return token
}

export function deleteSession(token) {
  if (!token) return
  getDb().prepare('DELETE FROM sessions WHERE token = ?').run(token)
}

/** 从请求 Cookie 解析当前用户；没有或已过期返回 null。 */
export function userFromRequest(req) {
  const token = req?.cookies?.get?.(SESSION_COOKIE)?.value
  if (!token) return null
  const row = getDb()
    .prepare(
      `SELECT u.id, u.username, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token = ?`
    )
    .get(token)
  if (!row) return null
  if (row.expires_at < Date.now()) {
    deleteSession(token)
    return null
  }
  return { id: row.id, username: row.username }
}

/**
 * 只有真正走 HTTPS 时才加 Secure：直接用 http://<ip>:3000 自托管时，
 * 带 Secure 的 Cookie 根本不会被浏览器保存，会表现为“登录成功但立刻掉线”。
 */
export function sessionCookieOptions(req) {
  const forwarded = String(req?.headers?.get?.('x-forwarded-proto') || '').split(',')[0].trim()
  const https = forwarded === 'https' || req?.nextUrl?.protocol === 'https:'
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: https,
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  }
}
