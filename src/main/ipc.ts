import { dialog, ipcMain, type WebContents } from 'electron'
import { AskError, askQuestion } from './ask'
import { SceneDatabase } from './db'
import { fileStat, readFileRange } from './files'
import { GeminiRequestError, generateAnswer, uploadVideoFile } from './gemini'
import {
  listReview,
  loadLocalSubtitle,
  openLocalVideo,
  openSavedCard,
  relinkVideo,
  saveCurrentTurn
} from './library'
import { toPublicSettings } from '../shared/settings'
import type { AskFailure, AskResult, SettingsUpdate } from '../shared/types'
import { SUBTITLE_EXTENSIONS, VIDEO_EXTENSIONS } from '../shared/constants'

let askQueue: Promise<unknown> = Promise.resolve()

export function registerIpc(db: SceneDatabase): void {
  ipcMain.handle('dialog:video', async () => pickFile(VIDEO_EXTENSIONS, '视频'))
  ipcMain.handle('dialog:subtitle', async () => pickFile(SUBTITLE_EXTENSIONS, '字幕'))
  ipcMain.handle('video:open', (_event, filePath: string) => openLocalVideo(db, filePath, Date.now()))
  ipcMain.handle('subtitle:load', (_event, videoId: number, filePath: string) =>
    loadLocalSubtitle(db, videoId, filePath, Date.now())
  )
  ipcMain.handle('settings:get', () => toPublicSettings(db.getSettings()))
  ipcMain.handle('settings:set', (_event, update: SettingsUpdate) => {
    const next = db.updateSettings(update ?? {})
    return toPublicSettings(next)
  })
  ipcMain.handle('review:list', () => listReview(db))
  ipcMain.handle('review:open', (_event, cardId: number) => openSavedCard(db, Number(cardId)))
  ipcMain.handle('video:relink', (_event, videoId: number, filePath: string) => {
    relinkVideo(db, Number(videoId), filePath, Date.now())
  })
  ipcMain.handle('card:save', (_event, videoId: number) => saveCurrentTurn(db, Number(videoId), Date.now()))
  ipcMain.handle('ask:send', (event, input: AskInput) =>
    enqueue(() => sendAsk(db, event.sender, input))
  )

  if (process.env.SCENE_ASK_E2E === '1') {
    ipcMain.handle('e2e:open-video', (_event, filePath: string) => openLocalVideo(db, filePath, Date.now()))
    ipcMain.handle('e2e:load-subtitle', (_event, videoId: number, filePath: string) =>
      loadLocalSubtitle(db, Number(videoId), filePath, Date.now())
    )
    ipcMain.handle('e2e:seed-card', (_event, videoPath: string, subtitlePath: string) => {
      const now = Date.now()
      const opened = openLocalVideo(db, videoPath, now)
      const cues = loadLocalSubtitle(db, opened.videoId, subtitlePath, now)
      const cue = cues[1] ?? cues[0]
      if (!cue) throw new Error('字幕是空的')
      db.appendTurn({
        videoId: opened.videoId,
        user: {
          content: '问题：这句是什么意思',
          question: '这句是什么意思',
          subtitleText: cue.text,
          startMs: cue.startMs,
          endMs: cue.endMs
        },
        answer: '这是在打招呼。',
        createdAt: now
      })
      const card = saveCurrentTurn(db, opened.videoId, now)
      return { cardId: card.id, cueText: cue.text, startMs: cue.startMs }
    })
    ipcMain.handle('e2e:seed-missing', () => {
      const now = Date.now()
      const video = db.upsertVideo('/tmp/scene-ask-missing-video.mp4', '搬走的视频', now)
      db.appendTurn({
        videoId: video.id,
        user: {
          content: '问题：为什么这么说',
          question: '为什么这么说',
          subtitleText: '这句话还在卡片上',
          startMs: 2400,
          endMs: 3000
        },
        answer: '因为想把语气放轻。',
        createdAt: now
      })
      const card = saveCurrentTurn(db, video.id, now)
      return { cardId: card.id }
    })
  }
}

interface AskInput {
  videoPath?: string
  question?: string
  cue?: { text?: string; startMs?: number; endMs?: number }
}

async function sendAsk(
  db: SceneDatabase,
  sender: WebContents,
  input: AskInput
): Promise<AskResult> {
  try {
    return await askQuestion(
      {
        db,
        now: () => Date.now(),
        stat: fileStat,
        readChunk: readFileRange,
        upload: uploadVideoFile,
        generate: generateAnswer,
        confirmLargeUpload: confirmLargeUpload,
        onProgress: (progress) => {
          if (!sender.isDestroyed()) sender.send('ask:progress', progress)
        }
      },
      {
        videoPath: String(input?.videoPath ?? ''),
        question: String(input?.question ?? ''),
        cue: {
          text: String(input?.cue?.text ?? ''),
          startMs: Number(input?.cue?.startMs ?? 0),
          endMs: Number(input?.cue?.endMs ?? 0)
        }
      }
    )
  } catch (error) {
    return toFailure(error)
  }
}

function toFailure(error: unknown): AskFailure {
  if (error instanceof AskError) return { ok: false, code: error.code, error: error.message }
  if (error instanceof GeminiRequestError) return { ok: false, code: 'gemini', error: error.message }
  const message = error instanceof Error ? error.message : '提问失败'
  return { ok: false, code: 'gemini', error: message }
}

async function confirmLargeUpload(sizeBytes: number): Promise<boolean> {
  const gigabytes = (sizeBytes / (1024 * 1024 * 1024)).toFixed(2)
  const result = await dialog.showMessageBox({
    type: 'warning',
    buttons: ['取消', '仍然上传'],
    defaultId: 0,
    cancelId: 0,
    title: '视频超过 2GB',
    message: `这个视频大约 ${gigabytes} GB，超过 2GB。`,
    detail: '继续会把完整视频上传到 Gemini。上传可能较慢，也可能被服务拒绝。如果被拒绝，这里会显示原因，不会悄悄失败。'
  })
  return result.response === 1
}

async function pickFile(extensions: readonly string[], label: string): Promise<{ path: string; name: string } | null> {
  const result = await dialog.showOpenDialog({
    title: `选择${label}`,
    properties: ['openFile'],
    filters: [{ name: label, extensions: [...extensions] }]
  })
  if (result.canceled || !result.filePaths[0]) return null
  const filePath = result.filePaths[0]
  return { path: filePath, name: filePath.split(/[\\/]/).pop() ?? filePath }
}

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = askQueue.then(task, task)
  askQueue = run.then(
    () => undefined,
    () => undefined
  )
  return run
}
