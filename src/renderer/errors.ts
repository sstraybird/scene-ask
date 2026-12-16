import type { AskProgress } from '../shared/types'

export function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : '操作失败'
  const prefix = 'Error invoking remote method'
  if (message.startsWith(prefix)) {
    const marker = message.indexOf(': ')
    if (marker !== -1) return message.slice(marker + 2)
  }
  return message
}

export function progressLabel(progress: AskProgress): string {
  if (progress.phase === 'processing') return '正在等待 Gemini 处理视频…'
  if (progress.phase === 'asking') return '正在结合视频和这句字幕提问…'
  const prefix = progress.phase === 'reupload' ? '上传已失效，正在重新上传完整视频' : '正在上传完整视频'
  if (progress.total && progress.loaded !== undefined) {
    const percent = Math.min(100, Math.round((progress.loaded / progress.total) * 100))
    return `${prefix} ${percent}%`
  }
  return `${prefix}…`
}
