import { useState } from 'react'
import { PRESET_QUESTIONS } from '../../shared/constants'
import type { ReviewCard, StoredMessage } from '../../shared/types'
import { formatSavedAt, formatTimestamp } from '../../shared/time'

export function QaPanel(props: {
  messages: StoredMessage[]
  banner: ReviewCard | null
  status: string
  error: string
  notice: string
  asking: boolean
  canAsk: boolean
  canSave: boolean
  onAsk: (question: string) => void
  onSave: () => void
}) {
  const [draft, setDraft] = useState('')

  return (
    <section className="qa">
      <header>
        <h2>问答</h2>
        {props.banner ? <p className="meta">已打开 {formatSavedAt(props.banner.savedAt)} 保存的一轮</p> : null}
      </header>
      {props.banner ? (
        <article className="saved-turn">
          <p className="quote">{props.banner.subtitleText}</p>
          <p>
            <span>问</span>
            {props.banner.question}
          </p>
          <p>
            <span>答</span>
            {props.banner.answer}
          </p>
          {props.banner.conversationBefore.length > 0 ? (
            <details>
              <summary>保存时，这轮之前的对话</summary>
              {props.banner.conversationBefore.map((message, index) => (
                <p key={`${message.createdAt}-${index}`}>
                  {message.role === 'user' ? message.question ?? message.content : message.content}
                </p>
              ))}
            </details>
          ) : null}
        </article>
      ) : null}
      <div className="thread">
        {props.messages.length === 0 && !props.banner ? (
          <p className="empty">选中一句字幕后提问。第一问会上传完整视频，之后的问题会接着这次对话。</p>
        ) : null}
        {props.messages.map((message) =>
          message.role === 'user' ? (
            <article key={message.id} className="bubble user">
              {message.subtitleText ? <p className="quote">{message.subtitleText}</p> : null}
              <p>{message.question ?? message.content}</p>
              {message.startMs !== null ? <time>{formatTimestamp(message.startMs)}</time> : null}
            </article>
          ) : (
            <article key={message.id} className="bubble model">
              <p>{message.content}</p>
            </article>
          )
        )}
      </div>
      {props.status ? <p className="status">{props.status}</p> : null}
      {props.error ? <p className="error" role="alert">{props.error}</p> : null}
      {props.notice ? <p className="notice">{props.notice}</p> : null}
      <div className="presets">
        {PRESET_QUESTIONS.map((question) => (
          <button key={question} type="button" disabled={!props.canAsk || props.asking} onClick={() => props.onAsk(question)}>
            {question}
          </button>
        ))}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const question = draft.trim()
          if (!question) return
          props.onAsk(question)
          setDraft('')
        }}
      >
        <textarea
          value={draft}
          placeholder="或者写下你自己的问题"
          rows={3}
          disabled={!props.canAsk || props.asking}
          onChange={(event) => setDraft(event.target.value)}
        />
        <div className="actions">
          <button type="submit" className="primary" disabled={!props.canAsk || props.asking || draft.trim() === ''}>
            {props.asking ? '提问中…' : '提问'}
          </button>
          <button type="button" disabled={!props.canSave || props.asking} onClick={props.onSave}>
            保存这轮问答
          </button>
        </div>
      </form>
    </section>
  )
}
