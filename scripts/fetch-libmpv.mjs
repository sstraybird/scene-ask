import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const destDir = path.join(root, 'resources', 'win32')
const dllPath = path.join(destDir, 'libmpv-2.dll')

if (existsSync(dllPath) && statSync(dllPath).size > 1_000_000 && !process.argv.includes('--force')) {
  console.log(`libmpv already present: ${dllPath}`)
  process.exit(0)
}

const releaseUrl = 'https://api.github.com/repos/zhongfly/mpv-winbuild/releases/latest'
const release = await fetch(releaseUrl, {
  headers: { 'User-Agent': 'scene-ask', Accept: 'application/vnd.github+json' }
})
if (!release.ok) throw new Error(`无法获取 libmpv 发布列表 (${release.status})`)
const body = await release.json()
const asset = (body.assets ?? []).find(
  (item) => item.name.startsWith('mpv-dev-x86_64-') && !item.name.includes('-v3-') && item.name.endsWith('.7z')
)
if (!asset) throw new Error('发布列表里没有 Windows x64 的 mpv-dev 压缩包')

mkdirSync(destDir, { recursive: true })
const archive = path.join(destDir, asset.name)
const mirrors = [
  `https://ghfast.top/${asset.browser_download_url}`,
  `https://gh-proxy.com/${asset.browser_download_url}`,
  asset.browser_download_url
]
let downloaded = false
let lastError = null
for (const url of mirrors) {
  try {
    console.log(`downloading ${asset.name} via ${url}`)
    await downloadFile(url, archive)
    downloaded = true
    break
  } catch (error) {
    lastError = error
    rmSync(archive, { force: true })
    console.log(error instanceof Error ? error.message : error)
  }
}
if (!downloaded) throw lastError instanceof Error ? lastError : new Error('下载 libmpv 失败')

const seven = path.join(root, 'node_modules', '7zip-bin', 'win', 'x64', '7za.exe')
const extracted = spawnSync(seven, ['e', '-y', `-o${destDir}`, archive, 'libmpv-2.dll'], { stdio: 'inherit' })
rmSync(archive, { force: true })
if (extracted.status !== 0 || !existsSync(dllPath)) throw new Error('压缩包里没有 libmpv-2.dll')
console.log(`libmpv ready: ${dllPath}`)

function downloadFile(url, dest) {
  const result = spawnSync(
    'curl.exe',
    ['-L', '--fail', '-C', '-', '--connect-timeout', '20', '--max-time', '900', '--retry', '3', '--retry-all-errors', '--retry-delay', '2', '-o', dest, url],
    { stdio: 'inherit' }
  )
  if (result.status !== 0) throw new Error(`下载失败 (${result.status}): ${url}`)
  if (!existsSync(dest) || statSync(dest).size < 1_000_000) throw new Error(`${url} 没有下完整`)
}
