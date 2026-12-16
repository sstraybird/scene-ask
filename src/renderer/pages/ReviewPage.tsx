import { useEffect, useState } from 'react'
import type { OpenedCard, ReviewGroup } from '../../shared/types'
import { formatSavedAt, formatTimestamp } from '../../shared/time'
import { errorText } from '../errors'

export function ReviewPage(props: { onOpen: (opened: OpenedCard) => void }) {
  const [groups, setGroups] = useState<ReviewGroup[]>([])
  const [error, setError] = useState('')
  const [missing, setMissing] = useState<OpenedCard | null>(null)

  async function refresh() {
    setGroups(await window.sceneAsk.listReview())
  }

  useEffect(() => {
    void refresh().catch((caught: unknown) => setError(errorText(caught)))
  }, [])

  async function openCard(cardId: number) {
    setError('')
    try {
      const opened = await window.sceneAsk.openCard(cardId)
      if (opened.missingFile) {
        setMissing(opened)
        return
      }
      setMissing(null)
      props.onOpen(opened)
    } catch (caught) {
      setError(errorText(caught))
    }
  }

  async function relink() {
    if (!missing) return
    const picked = await window.sceneAsk.pickVideo()
    if (!picked) return
    try {
      await window.sceneAsk.relinkVideo(missing.videoId, picked.path)
      const opened = await window.sceneAsk.openCard(missing.card.id)
      if (opened.missingFile) {
        setMissing(opened)
        setError('选中的文件仍然打不开。')
        return
      }
      setMissing(null)
      props.onOpen(opened)
    } catch (caught) {
      setError(errorText(caught))
    }
  }

  return (
    <main className="review">
      <div className="page-intro">
        <h2>复习</h2>
        <p>按视频收着保存下来的问答。打开后会回到那一句。</p>
      </div>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {missing ? (
        <section className="missing">
          <h3>找不到原来的视频</h3>
          <p>
            「{missing.videoTitle}」的文件不在 {missing.videoPath}。这张卡片上的字幕、问题和回答都还在，请重新选择视频文件。
          </p>
          <blockquote>{missing.card.subtitleText}</blockquote>
          <button type="button" className="primary" onClick={() => void relink()}>
            重新选择视频
          </button>
        </section>
      ) : null}
      {groups.length === 0 ? (
        <p className="empty page-empty">还没有保存的问答。在播放页选中一句字幕，提问后点「保存这轮问答」。</p>
      ) : (
        groups.map((group) => (
          <section key={group.videoId} className="group">
            <header>
              <h3>{group.title}</h3>
              <p>{group.path}</p>
            </header>
            <div className="cards">
              {group.cards.map((card) => (
                <article key={card.id} className="card">
                  <time>{formatSavedAt(card.savedAt)} · {formatTimestamp(card.startMs)}</time>
                  <p className="quote">{card.subtitleText}</p>
                  <p>
                    <span>问</span>
                    {card.question}
                  </p>
                  <p>
                    <span>答</span>
                    {card.answer}
                  </p>
                  <button type="button" onClick={() => void openCard(card.id)}>
                    打开
                  </button>
                </article>
              ))}
            </div>
          </section>
        ))
      )}
    </main>
  )
}
