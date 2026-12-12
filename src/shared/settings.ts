import { DEFAULT_ANSWER_LANGUAGE, DEFAULT_MODEL, DEFAULT_SUBTITLE_LANGUAGE } from './constants'
import type { AnswerLanguage, PublicSettings, Settings, SettingsUpdate } from './types'

export function defaultSettings(): Settings {
  return {
    apiKey: '',
    subtitleLanguage: DEFAULT_SUBTITLE_LANGUAGE,
    answerLanguage: DEFAULT_ANSWER_LANGUAGE,
    model: DEFAULT_MODEL
  }
}

export function toPublicSettings(settings: Settings): PublicSettings {
  return {
    hasApiKey: settings.apiKey.trim().length > 0,
    subtitleLanguage: settings.subtitleLanguage,
    answerLanguage: settings.answerLanguage,
    model: settings.model
  }
}

export function applySettingsUpdate(current: Settings, update: SettingsUpdate): Settings {
  const next: Settings = { ...current }
  if (typeof update.apiKey === 'string') {
    const apiKey = update.apiKey.trim()
    if (apiKey.length <= 256 && !/[\r\n]/.test(apiKey)) next.apiKey = apiKey
  }
  if (typeof update.subtitleLanguage === 'string') {
    const language = update.subtitleLanguage.trim().slice(0, 40)
    if (language) next.subtitleLanguage = language
  }
  if (update.answerLanguage === 'zh' || update.answerLanguage === 'en') {
    next.answerLanguage = update.answerLanguage
  }
  if (typeof update.model === 'string') {
    const model = update.model.trim()
    if (/^[a-zA-Z0-9._:-]{1,80}$/.test(model)) next.model = model
  }
  return next
}

export function isAnswerLanguage(value: string): value is AnswerLanguage {
  return value === 'zh' || value === 'en'
}
