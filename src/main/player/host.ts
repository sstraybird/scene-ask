import { app, BrowserWindow, MessageChannelMain, ipcMain, type MessagePortMain } from 'electron'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import { fileURLToPath } from 'node:url'
import type { PlayerFrame, PlayerStatus } from '../../shared/player'

interface Ack {
  type: 'ack'
  id: number
  error?: string
}

interface StatusMessage extends PlayerStatus {
  type: 'status'
}

interface FrameMessage extends PlayerFrame {
  type: 'frame'
}

type WorkerMessage = Ack | StatusMessage | FrameMessage | { type: 'ready' } | { type: 'fatal'; message: string }

let worker: Worker | null = null
let windowRef: BrowserWindow | null = null
let framePort: MessagePortMain | null = null
let latestFrame: PlayerFrame | null = null
let fatal = ''
let nextId = 1
const pending = new Map<number, { resolve: () => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>()

let status: PlayerStatus = { position: 0, duration: 0, paused: true, error: '' }

export function detachPlayer(event?: { preventDefault: () => void }): boolean {
  const current = worker
  if (!current) return false
  event?.preventDefault()
  worker = null
  const timer = setTimeout(() => {
    void current.terminate()
    app.quit()
  }, 1500)
  current.once('exit', () => {
    clearTimeout(timer)
    app.quit()
  })
  current.postMessage({ type: 'dispose' })
  return true
}

export function attachPlayer(win: BrowserWindow): void {
  windowRef = win
  ensureWorker()
  win.webContents.on('did-finish-load', () => publishPort())
  if (!win.webContents.isLoading()) publishPort()
  win.on('closed', () => {
    if (windowRef === win) windowRef = null
  })
}

export function playerDllPath(): string {
  return process.env.SCENE_ASK_LIBMPV || path.join(app.getAppPath(), 'resources', 'win32', 'libmpv-2.dll')
}

function ensureWorker(): void {
  if (worker) return
  registerHandlers()
  const dllPath = playerDllPath()
  if (!existsSync(dllPath)) {
    fatal = `找不到 libmpv：${dllPath}。先运行 npm run libmpv。`
    status = { ...status, error: fatal }
    return
  }
  const workerPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'player.js')
  worker = new Worker(workerPath, { workerData: { dllPath } })
  worker.on('message', (message: WorkerMessage) => onWorkerMessage(message))
  worker.on('error', (error) => {
    fatal = error.message
    status = { ...status, error: fatal }
    publishStatus()
    rejectAll(fatal)
  })
  worker.on('exit', (code) => {
    if (code !== 0 && !fatal) {
      fatal = '播放器已退出'
      status = { ...status, error: fatal }
      publishStatus()
      rejectAll(fatal)
    }
    worker = null
  })
}

function registerHandlers(): void {
  ipcMain.handle('player:open', async (_event, filePath: string, seek: number | null) => {
    if (fatal) throw new Error(fatal)
    latestFrame = null
    status = { position: 0, duration: 0, paused: true, error: '' }
    await request({ type: 'open', filePath, seek: typeof seek === 'number' && Number.isFinite(seek) ? seek : null })
  })
  ipcMain.handle('player:pause', async (_event, paused: boolean) => {
    worker?.postMessage({ type: 'pause', paused: Boolean(paused) })
  })
  ipcMain.handle('player:seek', async (_event, seconds: number) => {
    worker?.postMessage({ type: 'seek', seconds: Number(seconds) })
  })
  ipcMain.handle('player:resize', async (_event, width: number, height: number) => {
    worker?.postMessage({ type: 'resize', width: Number(width), height: Number(height) })
  })
  ipcMain.handle('player:volume', async (_event, volume: number) => {
    worker?.postMessage({ type: 'volume', volume: Number(volume) })
  })
  ipcMain.on('player:repaint', () => postFrame())
  if (process.env.SCENE_ASK_E2E === '1') {
    ipcMain.handle('e2e:seek', async (_event, seconds: number) => {
      const target = Number(seconds)
      worker?.postMessage({ type: 'seek', seconds: target })
      const started = Date.now()
      while (Date.now() - started < 5000) {
        if (Math.abs(status.position - target) < 0.15) return
        await delay(40)
      }
      throw new Error(`没有跳到 ${target} 秒，停在 ${status.position.toFixed(2)}`)
    })
  }
}

function request(message: { type: 'open'; filePath: string; seek: number | null }): Promise<void> {
  if (!worker) return Promise.reject(new Error(fatal || '播放器没有启动'))
  const id = nextId
  nextId += 1
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error('播放器没有响应'))
    }, 20000)
    pending.set(id, { resolve, reject, timer })
    worker?.postMessage({ ...message, id })
  })
}

function onWorkerMessage(message: WorkerMessage): void {
  if (message.type === 'ready') return
  if (message.type === 'fatal') {
    fatal = message.message
    status = { ...status, error: fatal }
    publishStatus()
    rejectAll(fatal)
    return
  }
  if (message.type === 'ack') {
    const waiter = pending.get(message.id)
    if (!waiter) return
    clearTimeout(waiter.timer)
    pending.delete(message.id)
    if (message.error) waiter.reject(new Error(message.error))
    else waiter.resolve()
    return
  }
  if (message.type === 'status') {
    status = { position: message.position, duration: message.duration, paused: message.paused, error: status.error }
    publishStatus()
    return
  }
  if (message.type === 'frame') {
    latestFrame = { width: message.width, height: message.height, buffer: message.buffer }
    postFrame()
    worker?.postMessage({ type: 'frame-ack' })
  }
}

function publishStatus(): void {
  if (windowRef && !windowRef.isDestroyed()) windowRef.webContents.send('player:status', status)
}

function publishPort(): void {
  if (!windowRef || windowRef.isDestroyed()) return
  framePort?.close()
  const channel = new MessageChannelMain()
  framePort = channel.port2
  framePort.start()
  windowRef.webContents.postMessage('player:port', null, [channel.port1])
  postFrame()
}

function postFrame(): void {
  if (!framePort || !latestFrame) return
  framePort.postMessage({
    width: latestFrame.width,
    height: latestFrame.height,
    buffer: latestFrame.buffer.slice(0)
  })
}

function rejectAll(message: string): void {
  for (const waiter of pending.values()) {
    clearTimeout(waiter.timer)
    waiter.reject(new Error(message))
  }
  pending.clear()
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
