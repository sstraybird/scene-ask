import { useLayoutEffect, useRef, useState } from 'react'
import type { SubtitleCue } from '../../shared/types'
import { formatTimestamp } from '../../shared/time'

export function SubtitleList(props: {
  cues: SubtitleCue[]
  activeIds: number[]
  selectedId: number | null
  onSelect: (cue: SubtitleCue) => void
}) {
  const listRef = useRef<HTMLOListElement>(null)
  const refs = useRef(new Map<number, HTMLButtonElement>())
  const followRef = useRef(true)
  const pinnedScroll = useRef<number | null>(null)
  const [following, setFollowing] = useState(true)
  const activeId = props.activeIds[0]

  useLayoutEffect(() => {
    if (!followRef.current) return
    scrollActiveCue(listRef.current, activeId === undefined ? undefined : refs.current.get(activeId), pinnedScroll)
  }, [activeId])

  if (props.cues.length === 0) {
    return <p className="empty">加载字幕后，句子会跟播放一起滚动。这里不会自动生成字幕。</p>
  }

  function resume() {
    followRef.current = true
    setFollowing(true)
    scrollActiveCue(listRef.current, activeId === undefined ? undefined : refs.current.get(activeId), pinnedScroll)
  }

  return (
    <div className="cue-scroll">
      <ol
        ref={listRef}
        className="cues"
        onScroll={() => {
          const list = listRef.current
          const pinned = pinnedScroll.current
          if (!list || !followRef.current) return
          if (pinned !== null && Math.abs(list.scrollTop - pinned) <= 2) return
          followRef.current = false
          setFollowing(false)
        }}
      >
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
                onClick={() => {
                  followRef.current = true
                  setFollowing(true)
                  props.onSelect(cue)
                  scrollActiveCue(listRef.current, refs.current.get(cue.id), pinnedScroll)
                }}
              >
                <time>{formatTimestamp(cue.startMs)}</time>
                <span>{cue.text}</span>
              </button>
            </li>
          )
        })}
      </ol>
      {following || activeId === undefined ? null : (
        <button type="button" className="follow-current" onClick={resume}>
          回到当前句
        </button>
      )}
    </div>
  )
}

function scrollActiveCue(
  list: HTMLOListElement | null,
  node: HTMLButtonElement | undefined,
  pinnedScroll: { current: number | null }
) {
  if (!list || !node || list.clientHeight < 1) return
  const delta = node.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight * 0.32
  const max = Math.max(0, list.scrollHeight - list.clientHeight)
  const next = Math.min(max, Math.max(0, list.scrollTop + delta))
  pinnedScroll.current = next
  if (Math.abs(next - list.scrollTop) < 1) return
  list.scrollTop = next
}
