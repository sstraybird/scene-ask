import fs from 'node:fs'
import { decodeSubtitle, parseSubtitles } from '../shared/subtitles'
import type { OpenedCard, OpenedVideo, ReviewGroup, SubtitleCue } from '../shared/types'
import { saveLatestTurn, titleFromPath } from './ask'
import type { SceneDatabase } from './db'
import { mediaUrlFor } from './media'
import { isVideoFile } from './mime'

export function openLocalVideo(db: SceneDatabase, filePath: string, now: number): OpenedVideo {
  if (!isVideoFile(filePath) || !fs.existsSync(filePath)) {
    throw new Error('请选择一个本地视频文件。')
  }
  const stat = fs.statSync(filePath)
  const video = db.upsertVideo(filePath, titleFromPath(filePath), now)
  return {
    videoId: video.id,
    path: video.path,
    title: video.title,
    sizeBytes: stat.size,
    mediaUrl: mediaUrlFor(filePath),
    messages: db.listMessages(video.id)
  }
}

export function loadLocalSubtitle(db: SceneDatabase, videoId: number, filePath: string, now: number): SubtitleCue[] {
  if (!db.videoById(videoId)) throw new Error('请先打开视频。')
  if (!fs.existsSync(filePath)) throw new Error('找不到字幕文件。')
  const cues = parseSubtitles(decodeSubtitle(fs.readFileSync(filePath)))
  if (cues.length === 0) throw new Error('没有解析出字幕。请确认这是 SRT、WebVTT 或 ASS 字幕。')
  db.setSubtitlePath(videoId, filePath, now)
  return cues
}

export function openSavedCard(db: SceneDatabase, cardId: number): OpenedCard {
  const card = db.cardById(cardId)
  if (!card) throw new Error('找不到这张卡片。')
  const video = db.videoById(card.videoId)
  if (!video) throw new Error('找不到这张卡片对应的视频。')
  const messages = db.listMessages(video.id)
  if (!fs.existsSync(video.path)) {
    return {
      missingFile: true,
      videoId: video.id,
      videoPath: video.path,
      videoTitle: video.title,
      mediaUrl: null,
      cues: null,
      card,
      messages
    }
  }
  return {
    missingFile: false,
    videoId: video.id,
    videoPath: video.path,
    videoTitle: video.title,
    mediaUrl: mediaUrlFor(video.path),
    cues: readCuesIfPresent(video.subtitlePath),
    card,
    messages
  }
}

export function relinkVideo(db: SceneDatabase, videoId: number, filePath: string, now: number): void {
  if (!isVideoFile(filePath) || !fs.existsSync(filePath)) throw new Error('请选择一个还在这台电脑上的视频文件。')
  db.updateVideoPath(videoId, filePath, now)
}

export function listReview(db: SceneDatabase): ReviewGroup[] {
  return db.listReviewGroups()
}

export function saveCurrentTurn(db: SceneDatabase, videoId: number, now: number) {
  return saveLatestTurn(db, videoId, now)
}

function readCuesIfPresent(subtitlePath: string | null): SubtitleCue[] | null {
  if (!subtitlePath || !fs.existsSync(subtitlePath)) return null
  try {
    const cues = parseSubtitles(decodeSubtitle(fs.readFileSync(subtitlePath)))
    return cues.length > 0 ? cues : null
  } catch {
    return null
  }
}
