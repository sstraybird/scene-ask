import { DEFAULT_MODEL } from './constants'
import type { AnswerLanguage, StoredMessage } from './types'
import { formatTimestamp } from './time'

export interface PromptFile {
  uri: string
  mimeType: string
}

export interface GeminiPart {
  text?: string
  fileData?: { mimeType: string; fileUri: string }
}

export interface GeminiContent {
  role: 'user' | 'model'
  parts: GeminiPart[]
}

export function systemInstruction(subtitleLanguage: string, answerLanguage: AnswerLanguage): string {
  if (answerLanguage === 'en') {
    return [
      'You are a language tutor sitting with the user while they watch a video.',
      'Use the uploaded video (picture, tone, and timing) together with the subtitle line they selected.',
      `Subtitle language setting: ${subtitleLanguage}.`,
      'Answer in English.',
      'Explain the literal meaning, why the speaker phrased it that way, and a more common wording when that helps.',
      'Do not invent plot that is not supported by the video. If the picture or audio is not enough, say so.'
    ].join('\n')
  }
  return [
    '你是陪用户看视频的语言老师。',
    '请结合已上传的完整视频（画面、语气、时间）和用户选中的字幕来回答。',
    `字幕语言设置：${subtitleLanguage}。`,
    '请用中文回答。',
    '说明字面意思、说话人为什么这样说，以及在需要时给出更常见的说法。',
    '不要编造视频里没有的情节。如果画面或声音不够判断，就直接说明。'
  ].join('\n')
}

export function formatUserTurn(input: {
  text: string
  startMs: number
  endMs: number | null
  question: string
}): string {
  const end = input.endMs === null ? '' : `–${formatTimestamp(input.endMs)}`
  return [
    `当前字幕（${formatTimestamp(input.startMs)}${end}）：`,
    input.text,
    '',
    `问题：${input.question}`
  ].join('\n')
}

export function buildContents(
  history: StoredMessage[],
  newUserText: string,
  file: PromptFile
): GeminiContent[] {
  const contents: GeminiContent[] = history.map((message) => ({
    role: message.role,
    parts: [{ text: message.content }]
  }))
  contents.push({
    role: 'user',
    parts: [
      { fileData: { mimeType: file.mimeType, fileUri: file.uri } },
      { text: newUserText }
    ]
  })
  return contents
}

export function resolveModel(model: string | null | undefined): string {
  const trimmed = model?.trim() ?? ''
  if (/^[a-zA-Z0-9._:-]{1,80}$/.test(trimmed)) return trimmed
  return DEFAULT_MODEL
}
