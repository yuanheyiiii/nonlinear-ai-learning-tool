#!/usr/bin/env node
/**
 * 功能清单 ↔ 自动测试 双向一致性校验。
 *
 * 规则：
 *   1. docs/功能规格.md 里登记的每个 F-xx，必须至少被一条测试用 tag '@F-xx' 绑定；
 *   2. 测试里出现的每个 @F-xx，必须在功能清单里有对应行；
 *   3. 同一功能编号不能重复登记。
 *
 * 任何一条不满足都会以非零码退出，`npm test` 因此失败。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..', '..')
const DOC = path.join(ROOT, 'docs', '功能规格.md')
const TESTS_DIR = path.resolve(__dirname, '..', 'tests')

const errors = []

if (!fs.existsSync(DOC)) {
  errors.push(`找不到功能清单：${path.relative(ROOT, DOC)}`)
}
if (!fs.existsSync(TESTS_DIR)) {
  errors.push(`找不到测试目录：${path.relative(ROOT, TESTS_DIR)}`)
}

// ---------- 读功能清单 ----------
const docText = errors.length ? '' : fs.readFileSync(DOC, 'utf8')
const docIds = []
const rowNames = new Map() // id -> 功能名
for (const line of docText.split('\n')) {
  const m = line.match(/^\|\s*(F-\d{2})\s*\|\s*([^|]+)\|/)
  if (!m) continue
  const id = m[1]
  if (rowNames.has(id)) errors.push(`功能清单里 ${id} 重复登记（${rowNames.get(id)} / ${m[2].trim()}）`)
  docIds.push(id)
  rowNames.set(id, m[2].trim())
}

// ---------- 读测试标签 ----------
const specFiles = fs.existsSync(TESTS_DIR)
  ? fs.readdirSync(TESTS_DIR).filter(f => f.endsWith('.spec.mjs') || f.endsWith('.spec.js'))
  : []

if (specFiles.length === 0) errors.push('tests/ 下没有任何 .spec.mjs 测试文件')

const tagCount = new Map() // id -> 出现的测试函数个数
const unknownTags = new Map() // id -> [文件名]
for (const file of specFiles) {
  const text = fs.readFileSync(path.join(TESTS_DIR, file), 'utf8')
  for (const m of text.matchAll(/@F-(\d{2})/g)) {
    const id = `F-${m[1]}`
    tagCount.set(id, (tagCount.get(id) || 0) + 1)
    if (!docIds.includes(id)) {
      const list = unknownTags.get(id) || []
      if (!list.includes(file)) list.push(file)
      unknownTags.set(id, list)
    }
  }
}

// ---------- 比对 ----------
const untested = docIds.filter(id => !tagCount.has(id))

for (const id of untested) {
  errors.push(`功能 ${id}（${rowNames.get(id)}）没有任何自动测试绑定，请在测试里加 { tag: ['@${id}'] }`)
}
for (const [id, files] of unknownTags) {
  errors.push(`测试引用了未登记的功能 ${id}（${files.join('、')}），请先在 docs/功能规格.md 登记`)
}

// ---------- 结果 ----------
const total = docIds.length
const covered = docIds.filter(id => tagCount.has(id)).length
const bindings = [...tagCount.values()].reduce((a, b) => a + b, 0)

if (errors.length) {
  console.error('\n❌ 功能清单与自动测试不一致：\n')
  for (const e of errors) console.error(`   • ${e}`)
  console.error('\n修复方式：在 docs/功能规格.md 登记功能，或给测试补上对应 @F-xx 标签。\n')
  process.exit(1)
}

console.log(`✅ 功能覆盖校验通过：${covered}/${total} 项功能已绑定自动测试（共 ${bindings} 处 tag）`)
