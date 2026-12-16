import { contextBridge, ipcRenderer } from 'electron'
import type { AskProgress, SceneAskApi } from '../shared/api'
import type { PlayerFrame, PlayerStatus } from '../shared/player'

const api: SceneAskApi = {
  pickVideo: () => ipcRenderer.invoke('dialog:video'),
  pickSubtitle: () => ipcRenderer.invoke('dialog:subtitle'),
  openVideo: (filePath) => ipcRenderer.invoke('video:open', filePath),
  loadSubtitle: (videoId, filePath) => ipcRenderer.invoke('subtitle:load', videoId, filePath),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (update) => ipcRenderer.invoke('settings:set', update),
  listReview: () => ipcRenderer.invoke('review:list'),
  openCard: (cardId) => ipcRenderer.invoke('review:open', cardId),
  relinkVideo: (videoId, filePath) => ipcRenderer.invoke('video:relink', videoId, filePath),
  saveCard: (videoId) => ipcRenderer.invoke('card:save', videoId),
  ask: (input) => ipcRenderer.invoke('ask:send', input),
  openPlayer: (filePath, seekSeconds) => ipcRenderer.invoke('player:open', filePath, seekSeconds),
  setPaused: (paused) => ipcRenderer.invoke('player:pause', paused),
  seekPlayer: (seconds) => ipcRenderer.invoke('player:seek', seconds),
  resizePlayer: (width, height) => ipcRenderer.invoke('player:resize', width, height),
  setVolume: (volume) => ipcRenderer.invoke('player:volume', volume),
  onPlayerStatus: (callback) => {
    const listener = (_event: unknown, status: PlayerStatus) => callback(status)
    ipcRenderer.on('player:status', listener)
    return () => ipcRenderer.removeListener('player:status', listener)
  },
  onPlayerFrame: (callback) => {
    frameListener = callback
    ipcRenderer.send('player:repaint')
    return () => {
      if (frameListener === callback) frameListener = null
    }
  },
  onAskProgress: (callback) => {
    const listener = (_event: unknown, progress: AskProgress) => callback(progress)
    ipcRenderer.on('ask:progress', listener)
    return () => ipcRenderer.removeListener('ask:progress', listener)
  },
  e2eOpenVideo: (filePath) => ipcRenderer.invoke('e2e:open-video', filePath),
  e2eLoadSubtitle: (videoId, filePath) => ipcRenderer.invoke('e2e:load-subtitle', videoId, filePath),
  e2eSeedCard: (videoPath, subtitlePath) => ipcRenderer.invoke('e2e:seed-card', videoPath, subtitlePath),
  e2eSeedMissingCard: () => ipcRenderer.invoke('e2e:seed-missing'),
  e2eSeek: (seconds) => ipcRenderer.invoke('e2e:seek', seconds)
}

let frameListener: ((frame: PlayerFrame) => void) | null = null
ipcRenderer.on('player:port', (event) => {
  const port = event.ports[0]
  if (!port) return
  port.onmessage = (message: { data: PlayerFrame }) => frameListener?.(message.data)
  port.start()
})

contextBridge.exposeInMainWorld('sceneAsk', api)
