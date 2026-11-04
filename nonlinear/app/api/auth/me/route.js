import { NextResponse } from 'next/server'
import { userFromRequest } from '@/lib/auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req) {
  const user = userFromRequest(req)
  return NextResponse.json({ user })
}
