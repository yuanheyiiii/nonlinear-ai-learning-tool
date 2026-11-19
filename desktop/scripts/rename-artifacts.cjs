// electron-builder 的 artifactName 只能拿到 ${arch}（arm64 / x64），
// 装到用户手里看不出「这是 M 系列还是 Intel Mac」。
// 这里在产物全部生成后统一改名，把系统和芯片写进文件名。
//
// 注意：不同 electron-builder 版本传给 afterAllArtifactBuild 的 buildResult
// 不一定带 artifacts 字段（25.x 的 dmg 目标就是 undefined），所以直接扫 outDir。
const fs = require('node:fs')
const path = require('node:path')

const pkg = require('../package.json')

function friendlyName(file) {
  const base = path.basename(file)

  // 只认 electron-builder 自己拼出来的模板名，已经改好的名字原样跳过，
  // 否则第二次构建（x64）会把上一次的 Apple Silicon 包也误认成 Intel。
  if (/-(macOS-)?arm64\.dmg$/.test(base)) {
    return `NonlinearAI-${pkg.version}-macOS-Apple-Silicon.dmg`
  }

  if (/-(macOS-)?x64\.dmg$/.test(base)) {
    return `NonlinearAI-${pkg.version}-macOS-Intel.dmg`
  }

  if (base.endsWith('.exe') && !base.endsWith('-Windows-x64-Setup.exe')) {
    return `NonlinearAI-${pkg.version}-Windows-x64-Setup.exe`
  }

  return null
}

module.exports = async function renameArtifacts(buildResult) {
  const outDir = buildResult.outDir
  if (!outDir || !fs.existsSync(outDir)) return []

  return fs
    .readdirSync(outDir)
    .filter((name) => /\.(dmg|exe)$/.test(name))
    .map((name) => {
      const file = path.join(outDir, name)
      const next = friendlyName(file)
      if (!next) return file

      const target = path.join(outDir, next)
      if (target !== file) {
        fs.renameSync(file, target)
        console.log(`  • renamed       ${name} -> ${next}`)
      }
      return target
    })
}
