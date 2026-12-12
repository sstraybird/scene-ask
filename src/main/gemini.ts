import { UPLOAD_CHUNK_BYTES } from '../shared/constants'
import { isMissingFileError, redactSecrets } from '../shared/gemini-errors'
import type { GeminiContent } from '../shared/prompts'

const API_ROOT = 'https://generativelanguage.googleapis.com'

export class GeminiRequestError extends Error {
  readonly status: number
  readonly missingFile: boolean

  constructor(message: string, status: number, missingFile: boolean) {
    super(message)
    this.name = 'GeminiRequestError'
    this.status = status
    this.missingFile = missingFile
  }
}

export interface UploadedGeminiFile {
  fileName: string
  fileUri: string
  mimeType: string
}

interface GeminiFileResource {
  name?: string
  uri?: string
  mimeType?: string
  state?: string
  error?: { message?: string }
}

export async function uploadVideoFile(options: {
  apiKey: string
  size: number
  mimeType: string
  displayName: string
  readChunk: (start: number, end: number) => Promise<Uint8Array>
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  maxWaitMs?: number
  onProgress?: (loaded: number, total: number) => void
}): Promise<UploadedGeminiFile> {
  const fetchImpl = options.fetchImpl ?? fetch
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)))
  const now = options.now ?? Date.now
  const maxWaitMs = options.maxWaitMs ?? 10 * 60 * 1000
  if (options.size <= 0) throw new GeminiRequestError('视频文件是空的，没有上传。', 0, false)

  const start = await fetchImpl(`${API_ROOT}/upload/v1beta/files?key=${encodeURIComponent(options.apiKey)}`, {
    method: 'POST',
    headers: {
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(options.size),
      'X-Goog-Upload-Header-Content-Type': options.mimeType,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ file: { display_name: options.displayName } })
  })
  if (!start.ok) throw await toGeminiError(start, options.apiKey)
  const uploadUrl = start.headers.get('x-goog-upload-url')
  if (!uploadUrl) throw new GeminiRequestError('Gemini 没有返回上传地址。', start.status, false)

  let offset = 0
  let resource: GeminiFileResource | null = null
  while (offset < options.size) {
    const end = Math.min(offset + UPLOAD_CHUNK_BYTES, options.size)
    const chunk = await options.readChunk(offset, end)
    const isLast = end >= options.size
    const uploaded = await fetchImpl(uploadUrl, {
      method: 'POST',
      headers: {
        'Content-Length': String(chunk.byteLength),
        'Content-Type': options.mimeType,
        'X-Goog-Upload-Offset': String(offset),
        'X-Goog-Upload-Command': isLast ? 'upload, finalize' : 'upload'
      },
      body: chunk
    })
    if (!uploaded.ok) throw await toGeminiError(uploaded, options.apiKey)
    if (isLast) {
      resource = unwrapFile(await uploaded.json())
    } else {
      await uploaded.arrayBuffer()
    }
    offset = end
    options.onProgress?.(offset, options.size)
  }
  if (!resource?.name || !resource.uri) {
    throw new GeminiRequestError('Gemini 没有返回可用的视频文件。', 0, false)
  }

  const deadline = now() + maxWaitMs
  let file = resource
  while (file.state && file.state !== 'ACTIVE') {
    if (file.state === 'FAILED') {
      const detail = file.error?.message ? redactSecrets(file.error.message, [options.apiKey]) : '没有更多说明'
      throw new GeminiRequestError(`Gemini 处理视频失败：${detail}`, 0, false)
    }
    if (now() > deadline) throw new GeminiRequestError('等待 Gemini 处理视频超时。', 0, false)
    await sleep(2000)
    const polled = await fetchImpl(`${API_ROOT}/v1beta/${file.name}?key=${encodeURIComponent(options.apiKey)}`)
    if (!polled.ok) throw await toGeminiError(polled, options.apiKey)
    file = unwrapFile(await polled.json())
  }
  if (!file.name || !file.uri) {
    throw new GeminiRequestError('Gemini 没有返回可用的视频文件。', 0, false)
  }
  return {
    fileName: file.name,
    fileUri: file.uri,
    mimeType: file.mimeType || options.mimeType
  }
}

export type UploadVideoFile = typeof uploadVideoFile
export type GenerateAnswer = typeof generateAnswer

export async function generateAnswer(options: {
  apiKey: string
  model: string
  system: string
  contents: GeminiContent[]
  fetchImpl?: typeof fetch
}): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch
  const response = await fetchImpl(
    `${API_ROOT}/v1beta/models/${encodeURIComponent(options.model)}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': options.apiKey
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: options.system }] },
        contents: options.contents
      })
    }
  )
  if (!response.ok) throw await toGeminiError(response, options.apiKey)
  const body = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }>
    promptFeedback?: { blockReason?: string }
  }
  if (body.promptFeedback?.blockReason) {
    throw new GeminiRequestError(`Gemini 拒绝了这次提问：${body.promptFeedback.blockReason}`, response.status, false)
  }
  const text = (body.candidates ?? [])
    .flatMap((candidate) => candidate.content?.parts ?? [])
    .map((part) => part.text ?? '')
    .join('')
    .trim()
  if (!text) throw new GeminiRequestError('Gemini 没有返回文字回答。', response.status, false)
  return text
}

async function toGeminiError(response: Response, apiKey: string): Promise<GeminiRequestError> {
  const raw = await response.text()
  let message = raw.trim() || response.statusText || '未知错误'
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } }
    if (parsed.error?.message) message = parsed.error.message
  } catch {
    message = raw.trim() || message
  }
  return new GeminiRequestError(
    `Gemini 返回错误（${response.status}）：${redactSecrets(message, [apiKey])}`,
    response.status,
    isMissingFileError(response.status, message)
  )
}

function unwrapFile(body: unknown): GeminiFileResource {
  if (!body || typeof body !== 'object') return {}
  const record = body as { file?: GeminiFileResource }
  return record.file ?? (body as GeminiFileResource)
}
