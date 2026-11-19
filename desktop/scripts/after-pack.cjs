'use strict'

// 没有开发者证书时给 macOS 包做 ad-hoc 签名：
// Apple Silicon 上未签名的包会被系统直接拒绝启动（提示「已损坏」）。
// 有了 CSC_LINK / CSC_NAME 就交给 electron-builder 用真实证书签。
const { execFileSync } = require('node:child_process')
const path = require('node:path')

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return
  if (process.env.CSC_LINK || process.env.CSC_NAME) return

  const appPath = path.join(
    context.appOutDir,
    `${context.packager.appInfo.productFilename}.app`,
  )
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' })
  console.log('ad-hoc 签名完成：', appPath)
}
