import { describe, expect, it } from 'vitest'
import { applySettingsUpdate, defaultSettings, toPublicSettings } from './settings'

describe('settings', () => {
  it('hides the api key from the public view', () => {
    const settings = { ...defaultSettings(), apiKey: 'secret-key' }
    expect(toPublicSettings(settings)).toEqual({
      hasApiKey: true,
      subtitleLanguage: '自动',
      answerLanguage: 'zh',
      model: 'gemini-4-hydrogen'
    })
    expect(JSON.stringify(toPublicSettings(settings))).not.toContain('secret-key')
  })

  it('keeps the answer language on the Chinese default and accepts English', () => {
    expect(defaultSettings().answerLanguage).toBe('zh')
    const english = applySettingsUpdate(defaultSettings(), { answerLanguage: 'en' })
    expect(english.answerLanguage).toBe('en')
  })

  it('rejects a model name that could smuggle a url', () => {
    const next = applySettingsUpdate(defaultSettings(), { model: 'https://evil.example/key' })
    expect(next.model).toBe('gemini-4-hydrogen')
  })
})
