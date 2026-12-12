export function mediaUrlFor(filePath: string): string {
  const token = Buffer.from(filePath, 'utf8').toString('base64url')
  return `media://play/${token}`
}

export function filePathFromMediaUrl(urlString: string): string {
  const url = new URL(urlString)
  const token = url.pathname.replace(/^\/+/, '')
  if (!token) throw new Error('缺少视频路径')
  return Buffer.from(decodeURIComponent(token), 'base64url').toString('utf8')
}
