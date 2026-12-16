import { parentPort, workerData } from 'node:worker_threads'
import { LibmpvEngine } from './libmpv'

if (!parentPort) throw new Error('播放线程需要父端口')

const port = parentPort
const dllPath = (workerData as { dllPath?: string }).dllPath
if (!dllPath) throw new Error('没有 libmpv 路径')

type Command =
  | { type: 'open'; id: number; filePath: string; seek: number | null }
  | { type: 'pause'; paused: boolean }
  | { type: 'seek'; seconds: number }
  | { type: 'resize'; width: number; height: number }
  | { type: 'volume'; volume: number }
  | { type: 'frame-ack' }
  | { type: 'dispose' }

const queue: Command[] = []
let running = true
let framePending = false
let opening: { id: number; seek: number | null; deadline: number } | null = null
let lastStatusAt = 0
let lastPosition = -1

let engine: LibmpvEngine | null = null
try {
  engine = new LibmpvEngine(dllPath)
} catch (error) {
  port.postMessage({ type: 'fatal', message: error instanceof Error ? error.message : '无法启动播放器' })
}

port.on('message', (message: Command) => {
  if (message.type === 'frame-ack') {
    framePending = false
    return
  }
  queue.push(message)
})

function sendStatus(): void {
  if (!engine) return
  port.postMessage({
    type: 'status',
    position: engine.position,
    duration: engine.duration,
    paused: engine.paused
  })
}

function pushFrame(force: boolean): void {
  if (!engine || (framePending && !force)) return
  const frame = engine.render(force)
  if (!frame) return
  framePending = true
  port.postMessage({ type: 'frame', width: frame.width, height: frame.height, buffer: frame.buffer }, [frame.buffer])
}

function finishOpen(error?: string): void {
  if (!opening) return
  const id = opening.id
  opening = null
  port.postMessage({ type: 'ack', id, error })
  sendStatus()
}

function drain(): void {
  while (queue.length > 0) {
    const command = queue.shift()
    if (!command) return
    if (command.type === 'dispose') {
      running = false
      return
    }
    if (!engine) return
    if (command.type === 'resize') {
      engine.resize(command.width, command.height)
      continue
    }
    if (command.type === 'pause') {
      engine.setPaused(command.paused)
      sendStatus()
      continue
    }
    if (command.type === 'volume') {
      engine.setVolume(command.volume)
      continue
    }
    if (command.type === 'seek') {
      engine.seek(command.seconds)
      continue
    }
    if (command.type !== 'open') return
    if (opening) finishOpen('被另一个视频打断')
    opening = { id: command.id, seek: command.seek, deadline: Date.now() + 15000 }
    engine.open(command.filePath)
  }
}

function loop(): void {
  if (!engine) return
  if (!running) {
    engine.destroy()
    process.exit(0)
  }
  try {
    drain()
    if (!running) {
      engine.destroy()
      process.exit(0)
    }
    if (opening && Date.now() > opening.deadline) finishOpen('打开视频超时')
    const event = engine.wait(engine.paused ? 0.05 : 0.01)
    if (event.kind === 'property') {
      const now = Date.now()
      const jumped = Math.abs(engine.position - lastPosition) > 0.25
      if (jumped || now - lastStatusAt >= 100) {
        lastStatusAt = now
        lastPosition = engine.position
        sendStatus()
      }
    } else if (event.kind === 'file-loaded') {
      if (opening?.seek != null && opening.seek > 0) engine.seek(opening.seek)
      finishOpen()
    } else if (event.kind === 'playback-restart') {
      sendStatus()
      pushFrame(true)
    } else if (event.kind === 'end-file' && event.reason === 4 && opening) {
      finishOpen(event.message || '无法打开这个视频')
    } else if (event.kind === 'shutdown') {
      running = false
    }
    if (!framePending) pushFrame(false)
  } catch (error) {
    const message = error instanceof Error ? error.message : '播放器出错'
    if (opening) finishOpen(message)
    else port.postMessage({ type: 'fatal', message })
  }
  if (running) setImmediate(loop)
}

if (engine) {
  port.postMessage({ type: 'ready' })
  setImmediate(loop)
}
