import { useEffect, useRef, useState } from 'react'
import { findCueForCard } from '../../shared/subtitles'
import type { OpenedCard, ReviewCard, StoredMessage, SubtitleCue } from '../../shared/types'
import { QaPanel } from '../components/QaPanel'
import { SubtitleList } from '../components/SubtitleList'
import { errorText, progressLabel } from '../errors'

export function PlayPage(props: { launch: OpenedCard | null }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const pendingSeek = useRef<number | null>(null)
  const [videoId, setVideoId] = useState<number | null>(null)
  const [videoPath, setVideoPath] = useState('')
  const [title, setTitle] = useState('')
  const [mediaUrl, setMediaUrl] = useState('')
  const [cues, setCues] = useState<SubtitleCue[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [activeIds, setActiveIds] = useState<number[]>([])
  const [messages, setMessages] = useState<StoredMessage[]>([])
  const [banner, setBanner] = useState<ReviewCard | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [asking, setAsking] = useState(false)
  const [savedMessageId, setSavedMessageId] = useState<number | null>(null)

  useEffect(() => window.sceneAsk.onAskProgress((progress) => setStatus(progressLabel(progress))), [])

  useEffect(() => {
    const launch = props.launch
    if (!launch || launch.missingFile || !launch.mediaUrl) return
    setVideoId(launch.videoId)
    setVideoPath(launch.videoPath)
    setTitle(launch.videoTitle)
    setMediaUrl(launch.mediaUrl)
    setCues(launch.cues ?? [])
    setMessages(launch.messages)
    setBanner(launch.card)
    setError('')
    setNotice('')
    const match = launch.cues ? findCueForCard(launch.cues, launch.card) : null
    setSelectedId(match?.id ?? null)
    pendingSeek.current = (match?.startMs ?? launch.card.startMs) / 1000
  }, [props.launch])

  const selected = cues.find((cue) => cue.id === selectedId) ?? null
  const lastMessage = messages[messages.length - 1]
  const canSave = Boolean(videoId && lastMessage?.role === 'model' && lastMessage.id !== savedMessageId)

  async function openVideo() {
    setError('')
    const picked = await window.sceneAsk.pickVideo()
    if (!picked) return
    try {
      const opened = await window.sceneAsk.openVideo(picked.path)
      setVideoId(opened.videoId)
      setVideoPath(opened.path)
      setTitle(opened.title)
      setMediaUrl(opened.mediaUrl)
      setMessages(opened.messages)
      setCues([])
      setSelectedId(null)
      setActiveIds([])
      setBanner(null)
      setNotice('')
      pendingSeek.current = null
    } catch (caught) {
      setError(errorText(caught))
    }
  }

  async function openSubtitle() {
    if (!videoId) return
    setError('')
    const picked = await window.sceneAsk.pickSubtitle()
    if (!picked) return
    try {
      setCues(await window.sceneAsk.loadSubtitle(videoId, picked.path))
      setSelectedId(null)
    } catch (caught) {
      setError(errorText(caught))
    }
  }

  function selectCue(cue: SubtitleCue) {
    setSelectedId(cue.id)
    const video = videoRef.current
    if (video) video.currentTime = cue.startMs / 1000
  }

  function onTimeUpdate() {
    const video = videoRef.current
    if (!video) return
    const timeMs = video.currentTime * 1000
    const next = cues.filter((cue) => timeMs >= cue.startMs && timeMs < cue.endMs).map((cue) => cue.id)
    setActiveIds((current) => (current.join(',') === next.join(',') ? current : next))
  }

  async function ask(question: string) {
    if (!videoPath || !selected) return
    setAsking(true)
    setError('')
    setNotice('')
    setStatus('正在准备提问…')
    try {
      const result = await window.sceneAsk.ask({
        videoPath,
        question,
        cue: { text: selected.text, startMs: selected.startMs, endMs: selected.endMs }
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setVideoId(result.videoId)
      setMessages(result.messages)
      if (result.reuploaded) setNotice('已重新上传视频，并沿用这台电脑上保存的对话。')
    } catch (caught) {
      setError(errorText(caught))
    } finally {
      setAsking(false)
      setStatus('')
    }
  }

  async function save() {
    if (!videoId) return
    setError('')
    try {
      await window.sceneAsk.saveCard(videoId)
      setSavedMessageId(lastMessage?.id ?? null)
      setNotice('已保存到复习。')
    } catch (caught) {
      setError(errorText(caught))
    }
  }

  return (
    <main className="play">
      <section className="stage-wrap">
        <div className="toolbar">
          <button type="button" className="primary" onClick={() => void openVideo()}>
            打开视频
          </button>
          <button type="button" disabled={!videoId} onClick={() => void openSubtitle()}>
            加载字幕
          </button>
          <strong className="video-title">{title || '还没有打开视频'}</strong>
        </div>
        <div className="stage">
          {mediaUrl ? (
            <video
              key={mediaUrl}
              ref={videoRef}
              src={mediaUrl}
              controls
              onTimeUpdate={onTimeUpdate}
              onLoadedMetadata={() => {
                const video = videoRef.current
                if (video && pendingSeek.current !== null) {
                  video.currentTime = pendingSeek.current
                  pendingSeek.current = null
                }
              }}
            />
          ) : (
            <div className="stage-empty">
              <p>打开一个本地视频，再加载已经有的字幕文件。</p>
              <p>字幕不会自动生成，视频也不会被剪辑。</p>
            </div>
          )}
        </div>
      </section>
      <section className="side">
        <div className="subtitles">
          <header>
            <h2>字幕</h2>
          </header>
          <SubtitleList cues={cues} activeIds={activeIds} selectedId={selectedId} onSelect={selectCue} />
        </div>
        <QaPanel
          messages={messages}
          banner={banner}
          status={status}
          error={error}
          notice={notice}
          asking={asking}
          canAsk={Boolean(selected) && !asking}
          canSave={canSave}
          onAsk={(question) => void ask(question)}
          onSave={() => void save()}
        />
      </section>
    </main>
  )
}
