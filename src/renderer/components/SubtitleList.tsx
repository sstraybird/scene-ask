import { useEffect, useRef } from 'react'
import type { SubtitleCue } from '../../shared/types'
import { formatTimestamp } from '../../shared/time'

export function SubtitleList(props: {
  cues: SubtitleCue[]
  activeIds: number[]
  selectedId: number | null
  onSelect: (cue: SubtitleCue) => void
}) {
  const refs = useRef(new Map<number, HTMLButtonElement>())
  const activeKey = props.activeIds.join(',')

  useEffect(() => {
    const id = props.activeIds[0]
    if (id === undefined) return
    refs.current.get(id)?.scrollIntoView({ block: 'nearest' })
  }, [activeKey, props.activeIds])

  if (props.cues.length === 0) {
    return <p className="empty">加载字幕后，句子会跟播放一起滚动。这里不会自动生成字幕。</p>
  }

  return (
    <ol className="cues">
      {props.cues.map((cue) => {
        const active = props.activeIds.includes(cue.id)
        const selected = props.selectedId === cue.id
        return (
          <li key={cue.id}>
            <button
              type="button"
              ref={(node) => {
                if (node) refs.current.set(cue.id, node)
                else refs.current.delete(cue.id)
              }}
              className={['cue', active ? 'active' : '', selected ? 'selected' : ''].filter(Boolean).join(' ')}
              onClick={() => props.onSelect(cue)}
            >
              <time>{formatTimestamp(cue.startMs)}</time>
              <span>{cue.text}</span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}
