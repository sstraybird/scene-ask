import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AskError, askQuestion, saveLatestTurn } from './ask'
import { SceneDatabase } from './db'
import { GeminiRequestError, type GenerateAnswer, type UploadVideoFile } from './gemini'
import { UPLOAD_TTL_MS } from '../shared/constants'
import type { GeminiContent } from '../shared/prompts'

const directories: string[] = []

async function createDb(): Promise<SceneDatabase> {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'scene-ask-ask-'))
  directories.push(directory)
  return SceneDatabase.open(path.join(directory, 'scene-ask.sqlite'))
}

afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

function harness(db: SceneDatabase, options?: { size?: number; exists?: boolean }) {
  const uploads: string[] = []
  const requests: GeminiContent[][] = []
  let generateCount = 0
  const upload: UploadVideoFile = async (input) => {
    uploads.push(input.displayName)
    return {
      fileName: `files/${uploads.length}`,
      fileUri: `https://generativelanguage.googleapis.com/v1beta/files/${uploads.length}`,
      mimeType: input.mimeType
    }
  }
  const generate: GenerateAnswer = async (input) => {
    generateCount += 1
    requests.push(input.contents)
    if (generateCount === 1 && options && 'missingOnce' in options) {
      throw new GeminiRequestError('Gemini 返回错误（404）：Requested entity was not found.', 404, true)
    }
    return `回答 ${generateCount}`
  }
  const deps = {
    db,
    now: () => 1_000,
    stat: () => ({ exists: options?.exists ?? true, size: options?.size ?? 100 }),
    readChunk: async () => new Uint8Array([1]),
    upload,
    generate,
    confirmLargeUpload: async () => true,
    onProgress: () => undefined
  }
  return { deps, uploads, requests, get generateCount() { return generateCount } }
}

const cue = { text: 'Hello there', startMs: 1000, endMs: 2000 }

describe('askQuestion', () => {
  it('requires a local api key', async () => {
    const db = await createDb()
    const { deps } = harness(db)
    await expect(askQuestion(deps, { videoPath: '/clip.mp4', cue, question: '这句是什么意思' })).rejects.toBeInstanceOf(AskError)
    db.close()
  })

  it('uploads the full video on the first question and reuses it later with the whole conversation', async () => {
    const db = await createDb()
    db.updateSettings({ apiKey: 'local-key' })
    const first = harness(db)
    const result = await askQuestion(first.deps, { videoPath: '/films/clip.mp4', cue, question: '这句是什么意思' })
    expect(first.uploads).toEqual(['clip.mp4'])
    expect(result.reuploaded).toBe(false)
    expect(result.answer).toBe('回答 1')
    expect(db.getUpload(result.videoId)?.fileUri).toContain('/files/1')

    const second = harness(db)
    const follow = await askQuestion(second.deps, { videoPath: '/films/clip.mp4', cue, question: '为什么这么说' })
    expect(second.uploads).toEqual([])
    expect(follow.messages.map((message) => message.role)).toEqual(['user', 'model', 'user', 'model'])
    const sent = JSON.stringify(second.requests[0])
    expect(sent).toContain('这句是什么意思')
    expect(sent).toContain('为什么这么说')
    expect(sent).toContain('Hello there')
    expect(sent).toContain('/files/1')
    db.close()
  })

  it('re-uploads when the saved file is older than 48 hours and keeps the local conversation', async () => {
    const db = await createDb()
    db.updateSettings({ apiKey: 'local-key' })
    const video = db.upsertVideo('/films/clip.mp4', 'clip', 1)
    db.appendTurn({
      videoId: video.id,
      user: { content: '问题：这句是什么意思', question: '这句是什么意思', subtitleText: 'Hello there', startMs: 1000, endMs: 2000 },
      answer: '旧回答',
      createdAt: 2
    })
    db.saveUpload({
      videoId: video.id,
      fileName: 'files/old',
      fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/old',
      mimeType: 'video/mp4',
      sizeBytes: 100,
      uploadedAt: 5_000 - UPLOAD_TTL_MS - 1
    })
    const { deps, uploads, requests } = harness(db)
    deps.now = () => 5_000
    const result = await askQuestion(deps, { videoPath: '/films/clip.mp4', cue, question: '有没有更常见的说法' })
    expect(uploads).toEqual(['clip.mp4'])
    expect(result.reuploaded).toBe(true)
    expect(db.getUpload(video.id)?.fileUri).toContain('/files/1')
    expect(JSON.stringify(requests[0])).toContain('旧回答')
    expect(JSON.stringify(requests[0])).not.toContain('/files/old')
    db.close()
  })

  it('re-uploads once when Gemini says the file is gone, then continues', async () => {
    const db = await createDb()
    db.updateSettings({ apiKey: 'local-key' })
    const video = db.upsertVideo('/films/clip.mp4', 'clip', 1)
    db.saveUpload({
      videoId: video.id,
      fileName: 'files/gone',
      fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/gone',
      mimeType: 'video/mp4',
      sizeBytes: 100,
      uploadedAt: 1_000
    })
    const { deps, uploads } = harness(db, { missingOnce: true } as { size?: number })
    const result = await askQuestion(deps, { videoPath: '/films/clip.mp4', cue, question: '这句是什么意思' })
    expect(uploads).toEqual(['clip.mp4'])
    expect(result.reuploaded).toBe(true)
    expect(result.messages).toHaveLength(2)
    expect(db.getUpload(video.id)?.fileName).toBe('files/1')
    db.close()
  })

  it('does not upload a video over 2GB when the user cancels', async () => {
    const db = await createDb()
    db.updateSettings({ apiKey: 'local-key' })
    const { deps, uploads } = harness(db, { size: 2 * 1024 * 1024 * 1024 + 10 })
    deps.confirmLargeUpload = async () => false
    await expect(askQuestion(deps, { videoPath: '/films/huge.mp4', cue, question: '这句是什么意思' })).rejects.toMatchObject({
      code: 'cancelled'
    })
    expect(uploads).toEqual([])
    db.close()
  })

  it('uploads a video over 2GB after the user confirms', async () => {
    const db = await createDb()
    db.updateSettings({ apiKey: 'local-key' })
    const { deps, uploads } = harness(db, { size: 2 * 1024 * 1024 * 1024 + 10 })
    let warned = 0
    deps.confirmLargeUpload = async () => {
      warned += 1
      return true
    }
    const result = await askQuestion(deps, { videoPath: '/films/huge.mp4', cue, question: '这句是什么意思' })
    expect(warned).toBe(1)
    expect(uploads).toEqual(['huge.mp4'])
    expect(result.ok).toBe(true)
    db.close()
  })

  it('saves the latest turn and the conversation before it', async () => {
    const db = await createDb()
    const video = db.upsertVideo('/films/clip.mp4', 'clip', 1)
    db.appendTurn({
      videoId: video.id,
      user: { content: '第一问', question: '这句是什么意思', subtitleText: 'A', startMs: 1, endMs: 2 },
      answer: '第一答',
      createdAt: 2
    })
    db.appendTurn({
      videoId: video.id,
      user: { content: '第二问', question: '为什么这么说', subtitleText: 'B', startMs: 3, endMs: 4 },
      answer: '第二答',
      createdAt: 3
    })
    const card = saveLatestTurn(db, video.id, 4)
    expect(card.question).toBe('为什么这么说')
    expect(card.answer).toBe('第二答')
    expect(card.subtitleText).toBe('B')
    expect(card.startMs).toBe(3)
    expect(card.conversationBefore.map((message) => message.content)).toEqual(['第一问', '第一答'])
    db.close()
  })
})
