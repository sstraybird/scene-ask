export type AnswerLanguage = 'zh' | 'en'
export type MessageRole = 'user' | 'model'

export interface SubtitleCue {
  id: number
  startMs: number
  endMs: number
  text: string
}

export interface Settings {
  apiKey: string
  subtitleLanguage: string
  answerLanguage: AnswerLanguage
  model: string
}

export interface PublicSettings {
  hasApiKey: boolean
  subtitleLanguage: string
  answerLanguage: AnswerLanguage
  model: string
}

export interface SettingsUpdate {
  apiKey?: string
  subtitleLanguage?: string
  answerLanguage?: AnswerLanguage
  model?: string
}

export interface StoredMessage {
  id: number
  videoId: number
  role: MessageRole
  content: string
  question: string | null
  subtitleText: string | null
  startMs: number | null
  endMs: number | null
  createdAt: number
}

export interface VideoRecord {
  id: number
  path: string
  title: string
  subtitlePath: string | null
  createdAt: number
  updatedAt: number
}

export interface UploadRecord {
  videoId: number
  fileName: string
  fileUri: string
  mimeType: string
  sizeBytes: number
  uploadedAt: number
}

export interface ReviewCard {
  id: number
  videoId: number
  videoPath: string
  videoTitle: string
  subtitleText: string
  startMs: number
  endMs: number | null
  question: string
  answer: string
  conversationBefore: StoredMessage[]
  savedAt: number
}

export interface ReviewGroup {
  videoId: number
  title: string
  path: string
  cards: ReviewCard[]
}

export interface OpenedVideo {
  videoId: number
  path: string
  title: string
  sizeBytes: number
  mediaUrl: string
  messages: StoredMessage[]
}

export interface OpenedCard {
  missingFile: boolean
  videoId: number
  videoPath: string
  videoTitle: string
  mediaUrl: string | null
  cues: SubtitleCue[] | null
  card: ReviewCard
  messages: StoredMessage[]
}

export interface AskProgress {
  phase: 'uploading' | 'processing' | 'asking' | 'reupload'
  loaded?: number
  total?: number
}

export interface AskSuccess {
  ok: true
  answer: string
  reuploaded: boolean
  videoId: number
  messages: StoredMessage[]
}

export interface AskFailure {
  ok: false
  code: 'no-key' | 'cancelled' | 'missing-video' | 'gemini' | 'bad-input'
  error: string
}

export type AskResult = AskSuccess | AskFailure
