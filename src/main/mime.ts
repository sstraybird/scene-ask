import path from 'node:path'
import { VIDEO_EXTENSIONS } from '../shared/constants'

const MIME_BY_EXTENSION: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/avi',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
  wmv: 'video/wmv',
  flv: 'video/x-flv',
  '3gp': 'video/3gpp',
  '3gpp': 'video/3gpp'
}

export function extensionOf(filePath: string): string {
  return path.extname(filePath).replace(/^\./, '').toLowerCase()
}

export function isVideoFile(filePath: string): boolean {
  return (VIDEO_EXTENSIONS as readonly string[]).includes(extensionOf(filePath))
}

export function mimeFor(filePath: string): string {
  return MIME_BY_EXTENSION[extensionOf(filePath)] ?? 'application/octet-stream'
}
