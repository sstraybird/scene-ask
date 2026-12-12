import { describe, expect, it } from 'vitest'
import { buildContents, formatUserTurn, resolveModel, systemInstruction } from './prompts'
import type { StoredMessage } from './types'

const prior: StoredMessage = {
  id: 1,
  videoId: 1,
  role: 'user',
  content: '问题：这句是什么意思',
  question: '这句是什么意思',
  subtitleText: 'Hello',
  startMs: 1000,
  endMs: 2000,
  createdAt: 1
}

describe('prompts', () => {
  it('writes the default instruction in Chinese', () => {
    const text = systemInstruction('自动', 'zh')
    expect(text).toContain('请用中文回答')
    expect(text).toContain('字幕语言设置：自动')
  })

  it('writes the English instruction when answer language is English', () => {
    expect(systemInstruction('英语', 'en')).toContain('Answer in English.')
  })

  it('includes the selected line, timestamp, and question', () => {
    const text = formatUserTurn({
      text: 'Hello there',
      startMs: 1000,
      endMs: 4200,
      question: '这句是什么意思'
    })
    expect(text).toContain('00:01–00:04')
    expect(text).toContain('Hello there')
    expect(text).toContain('问题：这句是什么意思')
  })

  it('sends the full history and attaches the file to the new turn', () => {
    const contents = buildContents([prior], '问题：为什么这么说', {
      uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc',
      mimeType: 'video/mp4'
    })
    expect(contents).toHaveLength(2)
    expect(contents[0]?.parts).toEqual([{ text: prior.content }])
    expect(contents[1]?.parts[0]).toEqual({
      fileData: {
        mimeType: 'video/mp4',
        fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/abc'
      }
    })
    expect(contents[1]?.parts[1]).toEqual({ text: '问题：为什么这么说' })
  })

  it('falls back to the default model', () => {
    expect(resolveModel('')).toBe('gemini-4-hydrogen')
    expect(resolveModel('gemini-3.5-flash-lite')).toBe('gemini-3.5-flash-lite')
    expect(resolveModel('bad model')).toBe('gemini-4-hydrogen')
  })
})
