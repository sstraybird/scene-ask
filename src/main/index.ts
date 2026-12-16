import { app, BrowserWindow, protocol } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { SceneDatabase } from './db'
import { registerIpc } from './ipc'
import { attachPlayer, detachPlayer } from './player/host'
import { filePathFromMediaUrl } from './media'
import { isVideoFile, mimeFor } from './mime'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: true
    }
  }
])

app.setName('scene-ask')

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: '场景提问',
    backgroundColor: '#100e0c',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) void win.loadURL(devUrl)
  else void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  return win
}

app.whenReady().then(async () => {
  const dbPath = process.env.SCENE_ASK_DB || path.join(app.getPath('userData'), 'scene-ask.sqlite')
  const db = await SceneDatabase.open(dbPath)
  protocol.handle('media', (request) => serveVideo(request))
  registerIpc(db)
  attachPlayer(createWindow())
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) attachPlayer(createWindow())
  })
  app.on('before-quit', (event) => {
    if (detachPlayer(event)) return
    db.close()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

function serveVideo(request: Request): Response {
  let filePath = ''
  try {
    filePath = filePathFromMediaUrl(request.url)
  } catch {
    return new Response('无法读取视频', { status: 400 })
  }
  if (!isVideoFile(filePath) || !fs.existsSync(filePath)) {
    return new Response('找不到视频', { status: 404 })
  }
  const stat = fs.statSync(filePath)
  const mime = mimeFor(filePath)
  const range = request.headers.get('range')
  if (!range) {
    return fileResponse(request, filePath, mime, 200, 0, stat.size - 1, stat.size)
  }
  const match = /bytes=(\d+)-(\d*)/.exec(range)
  if (!match) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } })
  }
  const start = Number(match[1])
  const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1
  if (!Number.isFinite(start) || start < 0 || start >= stat.size || end < start) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } })
  }
  return fileResponse(request, filePath, mime, 206, start, end, stat.size)
}

function fileResponse(
  request: Request,
  filePath: string,
  mime: string,
  status: 200 | 206,
  start: number,
  end: number,
  size: number
): Response {
  const stream = fs.createReadStream(filePath, { start, end })
  const abort = () => stream.destroy()
  request.signal.addEventListener('abort', abort, { once: true })
  stream.on('close', () => request.signal.removeEventListener('abort', abort))
  const headers = new Headers({
    'Content-Type': mime,
    'Content-Length': String(end - start + 1),
    'Accept-Ranges': 'bytes'
  })
  if (status === 206) headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
  return new Response(Readable.toWeb(stream) as ReadableStream, { status, headers })
}
