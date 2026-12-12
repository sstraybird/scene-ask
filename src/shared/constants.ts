export const PRESET_QUESTIONS = [
  '这句是什么意思',
  '为什么这么说',
  '有没有更常见的说法'
] as const

export const SUBTITLE_LANGUAGES = [
  '自动',
  '中文',
  '英语',
  '日语',
  '韩语',
  '法语',
  '德语',
  '西班牙语',
  '其他'
] as const

export const DEFAULT_SUBTITLE_LANGUAGE = '自动'
export const DEFAULT_ANSWER_LANGUAGE = 'zh' as const
export const DEFAULT_MODEL = 'gemini-4-hydrogen'

export const UPLOAD_TTL_MS = 48 * 60 * 60 * 1000
export const LARGE_VIDEO_BYTES = 2 * 1024 * 1024 * 1024
export const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024

export const VIDEO_EXTENSIONS = [
  'mp4',
  'm4v',
  'mov',
  'webm',
  'mkv',
  'avi',
  'mpeg',
  'mpg',
  'wmv',
  'flv',
  '3gp',
  '3gpp'
] as const

export const SUBTITLE_EXTENSIONS = ['srt', 'vtt', 'ass', 'ssa'] as const
