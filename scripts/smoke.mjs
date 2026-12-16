import { createRequire } from 'node:module'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron } from 'playwright'

const require = createRequire(import.meta.url)
const electronPath = require('electron')
const root = process.cwd()
const artifacts = process.env.SMOKE_ARTIFACTS || path.join(os.tmpdir(), 'scene-ask-smoke')
mkdirSync(artifacts, { recursive: true })

const mediaDir = path.join(artifacts, 'media')
mkdirSync(mediaDir, { recursive: true })
const videoPath = path.join(mediaDir, 'clip.mp4')
const subtitlePath = path.join(mediaDir, 'clip.srt')
const dbPath = path.join(artifacts, 'scene-ask.sqlite')
rmSync(dbPath, { force: true })

const ffmpeg = spawnSync('ffmpeg', [
  '-hide_banner', '-loglevel', 'error', '-y',
  '-f', 'lavfi', '-i', 'color=c=0x1a140c:s=640x360:d=12',
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=12',
  '-shortest',
  '-c:v', 'libx264',
  '-pix_fmt', 'yuv420p',
  '-c:a', 'aac',
  videoPath
], { stdio: 'inherit' })
if (ffmpeg.status !== 0) throw new Error('ffmpeg failed')

writeFileSync(subtitlePath, `1
00:00:00,000 --> 00:00:01,200
第一句你好

2
00:00:01,500 --> 00:00:03,000
第二句再见

${laterCues()}
`)

const app = await electron.launch({
  timeout: 30000,
  executablePath: electronPath,
  cwd: root,
  args: [root, '--no-sandbox', '--disable-gpu', `--user-data-dir=${path.join(artifacts, 'user-data')}`],
  env: {
    ...process.env,
    SCENE_ASK_E2E: '1',
    SCENE_ASK_DB: dbPath
  }
})

const page = await app.firstWindow()
page.on('pageerror', (error) => console.error('PAGEERROR', error))
page.on('console', (message) => {
  if (message.type() === 'error') console.error('CONSOLE', message.text())
})

try {
  await page.getByRole('button', { name: '播放提问' }).waitFor({ timeout: 20000 })
  await page.getByText('打开一个本地视频').waitFor()
  await shot(page, 'play-empty')

  await page.getByRole('button', { name: '设置' }).click()
  await page.getByLabel('Gemini API 密钥').fill('local-test-key')
  await page.getByRole('button', { name: '保存设置' }).click()
  await page.getByText('已保存在这台电脑。').waitFor()
  await page.getByText('这台电脑已经有密钥。').waitFor()
  const keyValue = await page.getByLabel('Gemini API 密钥').inputValue()
  if (keyValue !== '') throw new Error('API key stayed in the field after save')
  await shot(page, 'settings-saved')

  const seeded = await page.evaluate(
    ([video, subtitle]) => window.sceneAsk.e2eSeedCard(video, subtitle),
    [videoPath, subtitlePath]
  )
  if (!seeded.cueText.includes('第二句再见')) throw new Error(`unexpected cue ${seeded.cueText}`)

  await page.getByRole('button', { name: '复习' }).click()
  await page.getByText('这句是什么意思').waitFor()
  await page.getByText('这是在打招呼。').waitFor()
  await page.getByText('第二句再见').waitFor()
  await shot(page, 'review-card')

  await page.getByRole('button', { name: '打开' }).click()
  await page.getByLabel('视频画面').waitFor()
  await page.locator('.cue.active').filter({ hasText: '第二句再见' }).waitFor({ timeout: 20000 })
  try {
    await page.waitForFunction(() => {
      const canvas = document.querySelector('canvas')
      if (!(canvas instanceof HTMLCanvasElement) || canvas.width < 2 || canvas.height < 2) return false
      const ctx = canvas.getContext('2d')
      if (!ctx) return false
      const x = Math.max(0, Math.floor(canvas.width / 2) - 8)
      const y = Math.max(0, Math.floor(canvas.height / 2) - 8)
      const data = ctx.getImageData(x, y, 16, 16).data
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > 8 || data[i + 1] > 8 || data[i + 2] > 8) return true
      }
      return false
    }, undefined, { timeout: 8000 })
  } catch {
    const sample = await page.getByLabel('视频画面').evaluate((canvas) => {
      const ctx = canvas.getContext('2d')
      const x = Math.floor(canvas.width / 2)
      const y = Math.floor(canvas.height / 2)
      const pixel = ctx ? Array.from(ctx.getImageData(x, y, 1, 1).data) : []
      return `${canvas.width}x${canvas.height} ${pixel.join(',')}`
    })
    throw new Error(`画面没有画出来 (${sample})`)
  }
  await page.getByText('已打开').waitFor()
  await page.getByRole('button', { name: /第二句再见/ }).waitFor()
  await shot(page, 'opened-card')

  await page.getByRole('button', { name: /第一句你好/ }).click()
  await page.locator('.cue.active').filter({ hasText: '第一句你好' }).waitFor()
  await page.getByRole('button', { name: /第二句再见/ }).click()
  await page.locator('.cue.active').filter({ hasText: '第二句再见' }).waitFor()
  await page.evaluate((seconds) => window.sceneAsk.e2eSeek(seconds), 1.7)
  await page.locator('.cue.active').filter({ hasText: '第二句再见' }).waitFor()
  await shot(page, 'subtitle-follow')

  await page.evaluate((seconds) => window.sceneAsk.e2eSeek(seconds), 8)
  await page.waitForFunction(() => {
    const list = document.querySelector('.cues')
    const active = document.querySelector('.cue.active')
    if (!(list instanceof HTMLElement) || !(active instanceof HTMLElement)) return false
    if (list.scrollTop < 40) return false
    const listRect = list.getBoundingClientRect()
    const activeRect = active.getBoundingClientRect()
    return activeRect.top >= listRect.top - 2 && activeRect.bottom <= listRect.bottom + 2
  })
  if (await page.getByRole('button', { name: '回到当前句' }).count()) {
    throw new Error('跟随播放时不应该出现「回到当前句」')
  }

  await page.locator('.cues').evaluate((list) => {
    list.scrollTop = 0
  })
  await page.getByRole('button', { name: '回到当前句' }).waitFor()
  await page.evaluate((seconds) => window.sceneAsk.e2eSeek(seconds), 10)
  await page.waitForTimeout(150)
  const parked = await page.locator('.cues').evaluate((list) => list.scrollTop)
  if (parked > 8) throw new Error(`手动滚动后仍在跟随: ${parked}`)

  await page.getByRole('button', { name: '回到当前句' }).click()
  await page.waitForFunction(() => {
    const list = document.querySelector('.cues')
    const active = document.querySelector('.cue.active')
    if (!(list instanceof HTMLElement) || !(active instanceof HTMLElement)) return false
    if (document.querySelector('.follow-current')) return false
    if (list.scrollTop < 20) return false
    const listRect = list.getBoundingClientRect()
    const activeRect = active.getBoundingClientRect()
    return activeRect.top >= listRect.top - 2 && activeRect.bottom <= listRect.bottom + 2
  })
  await shot(page, 'subtitle-scroll')

  await page.evaluate(() => window.sceneAsk.e2eSeedMissingCard())
  await page.getByRole('button', { name: '复习' }).click()
  await page.getByText('搬走的视频').waitFor()
  await page.locator('section.group', { hasText: '搬走的视频' }).getByRole('button', { name: '打开' }).click()
  await page.getByRole('heading', { name: '找不到原来的视频' }).waitFor()
  await page.locator('.missing blockquote').filter({ hasText: '这句话还在卡片上' }).waitFor()
  await shot(page, 'missing-video')

  console.log('smoke ok')
} finally {
  await app.close()
}

function laterCues() {
  const lines = []
  for (let i = 0; i < 18; i += 1) {
    const start = 3000 + i * 450
    lines.push(`${i + 3}\n${srtTime(start)} --> ${srtTime(start + 400)}\n后续第${i + 1}句`)
  }
  return lines.join('\n\n')
}

function srtTime(ms) {
  const pad = (value, width = 2) => String(value).padStart(width, '0')
  const hours = Math.floor(ms / 3600000)
  const minutes = Math.floor(ms / 60000) % 60
  const seconds = Math.floor(ms / 1000) % 60
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(ms % 1000, 3)}`
}

async function shot(page, name) {
  await page.waitForTimeout(400)
  await page.screenshot({ path: path.join(artifacts, `${name}.png`), timeout: 10000 })
}
