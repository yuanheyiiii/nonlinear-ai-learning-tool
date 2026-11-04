import { NextResponse } from 'next/server'
import { userFromRequest } from '@/lib/auth'
import { getDb } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BYTES = 8 * 1024 * 1024

function unauthorized() {
  return NextResponse.json({ error: '请先登录。' }, { status: 401 })
}

function acceptable(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return false
  if (!Array.isArray(state.outline)) return false
  return true
}

export async function GET(req) {
  const user = userFromRequest(req)
  if (!user) return unauthorized()

  const row = getDb().prepare('SELECT data, rev, updated_at FROM saves WHERE user_id = ?').get(user.id)
  if (!row) return NextResponse.json({ state: null, rev: 0, updatedAt: 0 })

  try {
    return NextResponse.json({ state: JSON.parse(row.data), rev: row.rev, updatedAt: row.updated_at })
  } catch {
    // 存档损坏时不要把脏数据塞回前端，让客户端从空档开始重建
    return NextResponse.json({ state: null, rev: row.rev, updatedAt: row.updated_at, corrupted: true })
  }
}

export async function PUT(req) {
  const user = userFromRequest(req)
  if (!user) return unauthorized()

  let body
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: '请求格式不对。' }, { status: 400 })
  }

  const { state, baseRev } = body || {}
  if (!acceptable(state)) return NextResponse.json({ error: '存档格式不对。' }, { status: 400 })

  const data = JSON.stringify(state)
  if (data.length > MAX_BYTES) {
    return NextResponse.json({ error: '存档太大了（超过 8MB），请清理一些长对话。' }, { status: 413 })
  }

  const db = getDb()
  const now = Date.now()
  const row = db.prepare('SELECT rev FROM saves WHERE user_id = ?').get(user.id)

  if (!row) {
    db.prepare('INSERT INTO saves (user_id, data, rev, updated_at) VALUES (?, ?, 1, ?)').run(user.id, data, now)
    return NextResponse.json({ rev: 1, updatedAt: now })
  }

  // 另一个标签页/设备先写过了：把服务端版本还给客户端去合并，避免静默覆盖
  const base = Number.isFinite(baseRev) ? baseRev : row.rev
  if (base !== row.rev) {
    const current = db.prepare('SELECT data, rev, updated_at FROM saves WHERE user_id = ?').get(user.id)
    let stateOnServer = null
    try {
      stateOnServer = JSON.parse(current.data)
    } catch {}
    return NextResponse.json(
      { error: '存档已被其他地方更新。', rev: current.rev, updatedAt: current.updated_at, state: stateOnServer },
      { status: 409 }
    )
  }

  const nextRev = row.rev + 1
  db.prepare('UPDATE saves SET data = ?, rev = ?, updated_at = ? WHERE user_id = ?').run(data, nextRev, now, user.id)
  return NextResponse.json({ rev: nextRev, updatedAt: now })
}
