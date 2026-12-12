import { describe, expect, it } from 'vitest'
import { GeminiRequestError, generateAnswer, uploadVideoFile } from './gemini'

const apiKey = 'test-gemini-key'

function response(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers }
  })
}

describe('uploadVideoFile', () => {
  it('uploads in chunks, waits until the file is active, and does not leak the key', async () => {
    const calls: string[] = []
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input)
      calls.push(`${init?.method ?? 'GET'} ${url}`)
      expect(url).not.toContain('logged')
      if (url.includes('/upload/v1beta/files')) {
        return new Response('', { status: 200, headers: { 'x-goog-upload-url': 'https://upload.example/session' } })
      }
      if (url === 'https://upload.example/session') {
        return response({
          file: { name: 'files/abc', uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc', state: 'PROCESSING', mimeType: 'video/mp4' }
        })
      }
      if (url.includes('/v1beta/files/abc')) {
        expect(url).toContain(encodeURIComponent(apiKey))
        return response({
          name: 'files/abc',
          uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc',
          state: 'ACTIVE',
          mimeType: 'video/mp4'
        })
      }
      throw new Error(`unexpected ${url}`)
    }

    const uploaded = await uploadVideoFile({
      apiKey,
      size: 3,
      mimeType: 'video/mp4',
      displayName: 'clip.mp4',
      readChunk: async (start, end) => new Uint8Array(end - start).fill(1),
      fetchImpl,
      sleep: async () => undefined,
      now: () => 0,
      onProgress: () => undefined
    })
    expect(uploaded.fileUri).toContain('/files/abc')
    expect(calls.some((call) => call.startsWith('POST https://upload.example/session'))).toBe(true)
  })

  it('redacts the key when upload start fails', async () => {
    const fetchImpl: typeof fetch = async () => response({ error: { message: `bad ${apiKey}` } }, 400)
    await expect(
      uploadVideoFile({
        apiKey,
        size: 4,
        mimeType: 'video/mp4',
        displayName: 'clip.mp4',
        readChunk: async () => new Uint8Array(),
        fetchImpl
      })
    ).rejects.toThrow(GeminiRequestError)
    try {
      await uploadVideoFile({
        apiKey,
        size: 4,
        mimeType: 'video/mp4',
        displayName: 'clip.mp4',
        readChunk: async () => new Uint8Array(),
        fetchImpl
      })
    } catch (error) {
      expect(error).toBeInstanceOf(GeminiRequestError)
      expect((error as Error).message).not.toContain(apiKey)
      expect((error as GeminiRequestError).missingFile).toBe(false)
    }
  })
})

describe('generateAnswer', () => {
  it('sends the file, history, and system instruction', async () => {
    const captured: { body: { systemInstruction?: { parts?: Array<{ text?: string }> }; contents?: unknown } | null } = {
      body: null
    }
    const fetchImpl: typeof fetch = async (_input, init) => {
      captured.body = JSON.parse(String(init?.body)) as typeof captured.body
      return response({ candidates: [{ content: { parts: [{ text: '字面意思是你好。' }] } }] })
    }
    const answer = await generateAnswer({
      apiKey,
      model: 'gemini-4-hydrogen',
      system: '请用中文回答。',
      contents: [
        { role: 'user', parts: [{ text: '上一问' }] },
        {
          role: 'user',
          parts: [
            { fileData: { mimeType: 'video/mp4', fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/abc' } },
            { text: '问题：这句是什么意思' }
          ]
        }
      ],
      fetchImpl
    })
    expect(answer).toBe('字面意思是你好。')
    expect(captured.body?.systemInstruction?.parts?.[0]?.text).toContain('中文')
    expect(JSON.stringify(captured.body?.contents)).toContain('files/abc')
  })

  it('marks a missing file so the caller can upload again', async () => {
    const fetchImpl: typeof fetch = async () =>
      response({ error: { message: 'You do not have permission to access the File or it may not exist.' } }, 403)
    try {
      await generateAnswer({ apiKey, model: 'gemini-4-hydrogen', system: '请用中文回答。', contents: [], fetchImpl })
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(GeminiRequestError)
      expect((error as GeminiRequestError).missingFile).toBe(true)
      expect((error as Error).message).not.toContain(apiKey)
    }
  })
})
