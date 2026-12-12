import { useEffect, useState } from 'react'
import { DEFAULT_MODEL, SUBTITLE_LANGUAGES } from '../../shared/constants'
import type { AnswerLanguage, PublicSettings } from '../../shared/types'
import { errorText } from '../errors'

export function SettingsPage() {
  const [settings, setSettings] = useState<PublicSettings | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [subtitleLanguage, setSubtitleLanguage] = useState<string>(SUBTITLE_LANGUAGES[0])
  const [answerLanguage, setAnswerLanguage] = useState<AnswerLanguage>('zh')
  const [model, setModel] = useState(DEFAULT_MODEL)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    void window.sceneAsk.getSettings().then((current) => {
      setSettings(current)
      setSubtitleLanguage(current.subtitleLanguage)
      setAnswerLanguage(current.answerLanguage)
      setModel(current.model)
    }).catch((caught: unknown) => setError(errorText(caught)))
  }, [])

  async function save(clearKey = false) {
    setError('')
    setNotice('')
    try {
      const next = await window.sceneAsk.setSettings({
        subtitleLanguage,
        answerLanguage,
        model,
        ...(clearKey ? { apiKey: '' } : apiKey.trim() ? { apiKey: apiKey.trim() } : {})
      })
      setSettings(next)
      setApiKey('')
      setNotice(clearKey ? '已从这台电脑清除密钥。' : '已保存在这台电脑。')
    } catch (caught) {
      setError(errorText(caught))
    }
  }

  return (
    <main className="settings">
      <div className="page-intro">
        <h2>设置</h2>
        <p>密钥只写在这台电脑的本地数据库里，不会打进日志，也不会进仓库。</p>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void save(false)
        }}
      >
        <label>
          Gemini API 密钥
          <input
            type="password"
            autoComplete="off"
            value={apiKey}
            placeholder={settings?.hasApiKey ? '已保存。留空则不修改' : '粘贴密钥'}
            onChange={(event) => setApiKey(event.target.value)}
          />
        </label>
        <p className="meta">{settings?.hasApiKey ? '这台电脑已经有密钥。' : '还没有密钥，提问前需要先保存。'}</p>
        <label>
          字幕语言
          <select value={subtitleLanguage} onChange={(event) => setSubtitleLanguage(event.target.value)}>
            {SUBTITLE_LANGUAGES.map((language) => (
              <option key={language} value={language}>
                {language}
              </option>
            ))}
          </select>
        </label>
        <label>
          回答语言
          <select
            value={answerLanguage}
            onChange={(event) => setAnswerLanguage(event.target.value === 'en' ? 'en' : 'zh')}
          >
            <option value="zh">中文</option>
            <option value="en">English</option>
          </select>
        </label>
        <label>
          模型
          <input value={model} onChange={(event) => setModel(event.target.value)} spellCheck={false} />
        </label>
        <p className="meta">需要能看视频的模型。默认是 {DEFAULT_MODEL}。</p>
        {error ? <p className="error" role="alert">{error}</p> : null}
        {notice ? <p className="notice">{notice}</p> : null}
        <div className="actions">
          <button type="submit" className="primary">
            保存设置
          </button>
          <button type="button" disabled={!settings?.hasApiKey} onClick={() => void save(true)}>
            清除密钥
          </button>
        </div>
      </form>
    </main>
  )
}
