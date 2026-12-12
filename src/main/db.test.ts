import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SceneDatabase } from './db'

const directories: string[] = []

async function createDb(): Promise<{ db: SceneDatabase; filePath: string }> {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'scene-ask-'))
  directories.push(directory)
  const filePath = path.join(directory, 'scene-ask.sqlite')
  return { db: await SceneDatabase.open(filePath), filePath }
}

afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

describe('SceneDatabase', () => {
  it('stores settings, messages, cards, and replaces an upload record', async () => {
    const { db, filePath } = await createDb()
    expect(db.getSettings().answerLanguage).toBe('zh')
    expect(db.getSettings().apiKey).toBe('')
    db.updateSettings({ apiKey: 'local-key', answerLanguage: 'en', subtitleLanguage: '日语' })
    expect(db.getSettings()).toMatchObject({ apiKey: 'local-key', answerLanguage: 'en', subtitleLanguage: '日语' })

    const video = db.upsertVideo('/videos/one.mp4', 'one', 10)
    const again = db.upsertVideo('/videos/one.mp4', 'one', 11)
    expect(again.id).toBe(video.id)

    const messages = db.appendTurn({
      videoId: video.id,
      user: { content: 'formatted', question: '这句是什么意思', subtitleText: 'Hello', startMs: 1000, endMs: 2000 },
      answer: '意思是你好。',
      createdAt: 12
    })
    expect(messages).toHaveLength(2)

    const before = messages.slice(0, -2)
    const card = db.insertCard({
      videoId: video.id,
      subtitleText: 'Hello',
      startMs: 1000,
      endMs: 2000,
      question: '这句是什么意思',
      answer: '意思是你好。',
      conversationBefore: before,
      savedAt: 13
    })
    expect(card.conversationBefore).toEqual([])
    expect(card.videoPath).toBe('/videos/one.mp4')

    db.saveUpload({
      videoId: video.id,
      fileName: 'files/old',
      fileUri: 'uri-old',
      mimeType: 'video/mp4',
      sizeBytes: 10,
      uploadedAt: 1
    })
    db.saveUpload({
      videoId: video.id,
      fileName: 'files/new',
      fileUri: 'uri-new',
      mimeType: 'video/mp4',
      sizeBytes: 10,
      uploadedAt: 2
    })
    expect(db.getUpload(video.id)?.fileUri).toBe('uri-new')

    const reopened = await SceneDatabase.open(filePath)
    expect(reopened.getSettings().apiKey).toBe('local-key')
    expect(reopened.listMessages(video.id)).toHaveLength(2)
    db.close()
    reopened.close()
  })

  it('keeps card text when the video path changes', async () => {
    const { db } = await createDb()
    const video = db.upsertVideo('/old/movie.mp4', 'movie', 1)
    db.appendTurn({
      videoId: video.id,
      user: { content: 'q', question: '为什么这么说', subtitleText: 'Because', startMs: 5, endMs: 8 },
      answer: '因为在强调。',
      createdAt: 2
    })
    db.insertCard({
      videoId: video.id,
      subtitleText: 'Because',
      startMs: 5,
      endMs: 8,
      question: '为什么这么说',
      answer: '因为在强调。',
      conversationBefore: [],
      savedAt: 3
    })
    db.updateVideoPath(video.id, '/new/movie.mp4', 4)
    const groups = db.listReviewGroups()
    expect(groups[0]?.cards[0]).toMatchObject({
      videoPath: '/new/movie.mp4',
      videoTitle: 'movie',
      question: '为什么这么说',
      answer: '因为在强调。',
      subtitleText: 'Because'
    })
    expect(() => db.updateVideoPath(video.id, '/new/movie.mp4', 5)).not.toThrow()
    const other = db.upsertVideo('/taken.mp4', 'taken', 6)
    expect(() => db.updateVideoPath(video.id, other.path, 7)).toThrow(/另一部视频/)
    db.close()
  })
})
