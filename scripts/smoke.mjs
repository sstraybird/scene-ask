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
  '-y',
  '-f', 'lavfi', '-i', 'color=c=0x1a140c:s=640x360:d=3',
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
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
`)

const app = await electron.launch({
  executablePath: electronPath,
  cwd: root,
  args: [root, '--no-sandbox', '--disable-gpu'],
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
  await page.locator('video').waitFor()
  await page.waitForFunction(() => {
    const video = document.querySelector('video')
    return Boolean(video && video.readyState >= 1 && video.currentTime >= 1.2)
  })
  await page.getByText('已打开').waitFor()
  await page.getByRole('button', { name: /第二句再见/ }).waitFor()
  await shot(page, 'opened-card')

  await page.getByRole('button', { name: /第一句你好/ }).click()
  await page.waitForFunction(() => {
    const video = document.querySelector('video')
    return Boolean(video && video.currentTime < 0.4)
  })
  await page.getByRole('button', { name: /第二句再见/ }).click()
  await page.waitForFunction(() => {
    const video = document.querySelector('video')
    return Boolean(video && video.currentTime >= 1.2 && video.currentTime < 2.2)
  })
  await page.locator('video').evaluate((video) => {
    video.currentTime = 1.7
    video.dispatchEvent(new Event('timeupdate'))
  })
  await page.locator('.cue.active').filter({ hasText: '第二句再见' }).waitFor()
  await shot(page, 'subtitle-follow')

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

async function shot(page, name) {
  await page.waitForTimeout(400)
  await page.screenshot({ path: path.join(artifacts, `${name}.png`) })
}
