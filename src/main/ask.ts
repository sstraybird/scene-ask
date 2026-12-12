import path from 'node:path'
import { GeminiRequestError, type GenerateAnswer, type UploadVideoFile, type UploadedGeminiFile } from './gemini'
import { mimeFor } from './mime'
import type { SceneDatabase } from './db'
import { buildContents, formatUserTurn, resolveModel, systemInstruction } from '../shared/prompts'
import type { AskProgress, AskSuccess, UploadRecord } from '../shared/types'
import { isLargeVideo, uploadIsStale } from '../shared/upload-policy'

export class AskError extends Error {
  readonly code: 'no-key' | 'cancelled' | 'missing-video' | 'bad-input'

  constructor(code: AskError['code'], message: string) {
    super(message)
    this.name = 'AskError'
    this.code = code
  }
}

export interface AskDeps {
  db: SceneDatabase
  now: () => number
  stat: (filePath: string) => { exists: boolean; size: number }
  readChunk: (filePath: string, start: number, end: number) => Promise<Uint8Array>
  upload: UploadVideoFile
  generate: GenerateAnswer
  confirmLargeUpload: (sizeBytes: number) => Promise<boolean>
  onProgress?: (progress: AskProgress) => void
}

export async function askQuestion(
  deps: AskDeps,
  input: {
    videoPath: string
    cue: { text: string; startMs: number; endMs: number }
    question: string
  }
): Promise<AskSuccess> {
  const question = input.question.trim()
  const subtitleText = input.cue.text.trim()
  if (!input.videoPath || !subtitleText || !question) {
    throw new AskError('bad-input', '请先打开视频，选中一句字幕，再写下问题。')
  }
  const settings = deps.db.getSettings()
  if (!settings.apiKey.trim()) {
    throw new AskError('no-key', '请先在「设置」里保存 Gemini API 密钥。')
  }
  const stat = deps.stat(input.videoPath)
  if (!stat.exists || stat.size <= 0) {
    throw new AskError('missing-video', '找不到视频文件，不能上传或提问。')
  }

  const now = deps.now()
  const video = deps.db.upsertVideo(input.videoPath, titleFromPath(input.videoPath), now)
  const history = deps.db.listMessages(video.id)
  let upload = deps.db.getUpload(video.id)
  let reuploaded = false
  let largeConfirmed = false
  const stale = !upload || uploadIsStale(upload.uploadedAt, now)
  if (stale) {
    const replacing = Boolean(upload)
    upload = await ensureUpload(deps, {
      videoId: video.id,
      videoPath: input.videoPath,
      size: stat.size,
      apiKey: settings.apiKey,
      largeConfirmed,
      phase: replacing ? 'reupload' : 'uploading'
    })
    largeConfirmed = true
    if (replacing) reuploaded = true
  }
  if (!upload) throw new AskError('missing-video', '还没有可用的视频上传记录。')

  const userText = formatUserTurn({
    text: subtitleText,
    startMs: input.cue.startMs,
    endMs: input.cue.endMs,
    question
  })
  const askOnce = () =>
    deps.generate({
      apiKey: settings.apiKey,
      model: resolveModel(settings.model),
      system: systemInstruction(settings.subtitleLanguage, settings.answerLanguage),
      contents: buildContents(history, userText, { uri: upload!.fileUri, mimeType: upload!.mimeType })
    })

  deps.onProgress?.({ phase: 'asking' })
  let answer: string
  try {
    answer = await askOnce()
  } catch (error) {
    if (!(error instanceof GeminiRequestError) || !error.missingFile) throw error
    reuploaded = true
    upload = await ensureUpload(deps, {
      videoId: video.id,
      videoPath: input.videoPath,
      size: stat.size,
      apiKey: settings.apiKey,
      largeConfirmed,
      phase: 'reupload'
    })
    deps.onProgress?.({ phase: 'asking' })
    answer = await askOnce()
  }

  const messages = deps.db.appendTurn({
    videoId: video.id,
    user: {
      content: userText,
      question,
      subtitleText,
      startMs: input.cue.startMs,
      endMs: input.cue.endMs
    },
    answer,
    createdAt: deps.now()
  })
  return { ok: true, answer, reuploaded, videoId: video.id, messages }
}

export function saveLatestTurn(db: SceneDatabase, videoId: number, now: number) {
  const messages = db.listMessages(videoId)
  const answer = messages[messages.length - 1]
  const question = messages[messages.length - 2]
  if (!answer || !question || answer.role !== 'model' || question.role !== 'user') {
    throw new AskError('bad-input', '还没有可以保存的一轮问答。')
  }
  const video = db.videoById(videoId)
  if (!video) throw new AskError('missing-video', '找不到这部视频。')
  return db.insertCard({
    videoId,
    subtitleText: question.subtitleText ?? '',
    startMs: question.startMs ?? 0,
    endMs: question.endMs,
    question: question.question ?? question.content,
    answer: answer.content,
    conversationBefore: messages.slice(0, -2),
    savedAt: now
  })
}

async function ensureUpload(
  deps: AskDeps,
  input: {
    videoId: number
    videoPath: string
    size: number
    apiKey: string
    largeConfirmed: boolean
    phase: 'uploading' | 'reupload'
  }
): Promise<UploadRecord> {
  if (isLargeVideo(input.size) && !input.largeConfirmed) {
    const accepted = await deps.confirmLargeUpload(input.size)
    if (!accepted) throw new AskError('cancelled', '已取消上传。视频还在本地，没有发送。')
  }
  deps.onProgress?.({ phase: input.phase, loaded: 0, total: input.size })
  const uploaded: UploadedGeminiFile = await deps.upload({
    apiKey: input.apiKey,
    size: input.size,
    mimeType: mimeFor(input.videoPath),
    displayName: path.basename(input.videoPath),
    readChunk: (start, end) => deps.readChunk(input.videoPath, start, end),
    onProgress: (loaded, total) => deps.onProgress?.({ phase: input.phase, loaded, total })
  })
  deps.onProgress?.({ phase: 'processing' })
  const record: UploadRecord = {
    videoId: input.videoId,
    fileName: uploaded.fileName,
    fileUri: uploaded.fileUri,
    mimeType: uploaded.mimeType,
    sizeBytes: input.size,
    uploadedAt: deps.now()
  }
  deps.db.saveUpload(record)
  return record
}

export function titleFromPath(filePath: string): string {
  const base = path.basename(filePath)
  const extension = path.extname(base)
  const title = extension ? base.slice(0, -extension.length) : base
  return title || base || '未命名视频'
}
