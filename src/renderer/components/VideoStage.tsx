import { useEffect, useRef, useState } from 'react'
import type { PlayerFrame } from '../../shared/player'
import { formatTimestamp } from '../../shared/time'

export function VideoStage(props: {
  paused: boolean
  position: number
  duration: number
  onToggle: () => void
  onSeek: (seconds: number) => void
  onVolume: (volume: number) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const pictureRef = useRef<HTMLDivElement>(null)
  const [volume, setVolume] = useState(100)
  const [drag, setDrag] = useState<number | null>(null)

  useEffect(() => {
    let frame: PlayerFrame | null = null
    let scheduled = false
    const draw = () => {
      scheduled = false
      const canvas = canvasRef.current
      if (!canvas || !frame) return
      if (canvas.width !== frame.width || canvas.height !== frame.height) {
        canvas.width = frame.width
        canvas.height = frame.height
      }
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const pixels = new Uint8ClampedArray(frame.buffer)
      ctx.putImageData(new ImageData(pixels, frame.width, frame.height), 0, 0)
    }
    return window.sceneAsk.onPlayerFrame((next) => {
      frame = next
      if (scheduled) return
      scheduled = true
      requestAnimationFrame(draw)
    })
  }, [])

  useEffect(() => {
    const picture = pictureRef.current
    if (!picture) return
    const send = () => {
      const rect = picture.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      void window.sceneAsk.resizePlayer(Math.round(rect.width * dpr), Math.round(rect.height * dpr))
    }
    send()
    const observer = new ResizeObserver(send)
    observer.observe(picture)
    return () => observer.disconnect()
  }, [])

  const shown = drag ?? props.position
  const duration = props.duration > 0 ? props.duration : 0

  return (
    <div className="picture-wrap">
      <div className="picture" ref={pictureRef}>
        <canvas ref={canvasRef} aria-label="视频画面" />
      </div>
      <div className="transport">
        <button type="button" onClick={props.onToggle}>
          {props.paused ? '播放' : '暂停'}
        </button>
        <input
          aria-label="播放进度"
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={Math.min(shown, duration || 0)}
          disabled={duration <= 0}
          onInput={(event) => setDrag(Number(event.currentTarget.value))}
          onPointerUp={() => {
            if (drag != null) props.onSeek(drag)
            setDrag(null)
          }}
          onKeyUp={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            props.onSeek(Number(event.currentTarget.value))
            setDrag(null)
          }}
          onBlur={() => setDrag(null)}
        />
        <time>
          {formatTimestamp(shown * 1000)} / {formatTimestamp(duration * 1000)}
        </time>
        <input
          aria-label="音量"
          className="volume"
          type="range"
          min={0}
          max={100}
          step={1}
          value={volume}
          onChange={(event) => {
            const next = Number(event.currentTarget.value)
            setVolume(next)
            props.onVolume(next)
          }}
        />
      </div>
    </div>
  )
}
