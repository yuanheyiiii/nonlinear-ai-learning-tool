#!/usr/bin/env node
// 本地重置账号密码。没有邮箱验证，所以只能在服务器上手动跑。
//
//   npm run reset-password -- <用户名>
//   npm run reset-password -- --list
//
// 密码从终端读取（不回显、不进 shell history），也可以用管道：
//   printf 'newpassword\n' | npm run reset-password -- alice
//
// 改完会清掉该账号的所有会话，所有设备需要重新登录。

import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
// 默认指向项目自己的 data/app.db，而不是依赖当前目录
if (!process.env.DATABASE_PATH) {
  process.env.DATABASE_PATH = path.join(here, '..', 'data', 'app.db')
}

function fail(message) {
  console.error(`✗ ${message}`)
  process.exit(1)
}

if (!fs.existsSync(process.env.DATABASE_PATH)) {
  fail(`找不到数据库：${process.env.DATABASE_PATH}\n  如果部署在别处，用 DATABASE_PATH 指定 SQLite 文件。`)
}

const { hashPassword, validatePassword } = await import('../lib/auth.js')
const { getDb } = await import('../lib/db.js')

const db = getDb()
const arg = process.argv[2]

if (!arg || arg === '--help' || arg === '-h') {
  console.log('用法: npm run reset-password -- <用户名>')
  console.log('      npm run reset-password -- --list')
  process.exit(arg ? 0 : 1)
}

if (arg === '--list') {
  const rows = db.prepare('SELECT username, created_at FROM users ORDER BY created_at').all()
  if (!rows.length) console.log('还没有任何账号（打开页面注册一个就行）。')
  for (const row of rows) {
    console.log(`${row.username}\t${new Date(row.created_at).toISOString()}`)
  }
  process.exit(0)
}

const user = db.prepare('SELECT id, username FROM users WHERE username = ? COLLATE NOCASE').get(arg.trim())
if (!user) {
  const names = db.prepare('SELECT username FROM users ORDER BY created_at').all().map(r => r.username)
  fail(`没有用户「${arg}」。现有账号：${names.length ? names.join('、') : '（无）'}`)
}

function askHidden(prompt) {
  return new Promise(resolve => {
    process.stdout.write(prompt)
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    rl._writeToOutput = () => {}
    rl.question('', answer => {
      rl.close()
      process.stdout.write('\n')
      resolve(answer)
    })
  })
}

let password
if (process.stdin.isTTY) {
  const first = await askHidden('新密码（至少 8 位，输入不回显）: ')
  const second = await askHidden('再输一次确认: ')
  if (first !== second) fail('两次输入不一致，没有修改。')
  password = first
} else {
  password = fs.readFileSync(0, 'utf8').split('\n')[0]
  console.log('（从标准输入读取密码，已跳过二次确认）')
}

const invalid = validatePassword(password)
if (invalid) fail(invalid)

const hash = await hashPassword(password)
db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id)
const killed = db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id)

console.log(`✓ 已重置「${user.username}」的密码（数据库：${process.env.DATABASE_PATH}）`)
if (killed.changes) console.log(`  已让 ${killed.changes} 个已登录会话失效，需要重新登录。`)
