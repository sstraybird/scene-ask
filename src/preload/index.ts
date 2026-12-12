import { contextBridge, ipcRenderer } from 'electron'
import type { AskProgress, SceneAskApi } from '../shared/api'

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
  onAskProgress: (callback) => {
    const listener = (_event: unknown, progress: AskProgress) => callback(progress)
    ipcRenderer.on('ask:progress', listener)
    return () => ipcRenderer.removeListener('ask:progress', listener)
  },
  e2eOpenVideo: (filePath) => ipcRenderer.invoke('e2e:open-video', filePath),
  e2eLoadSubtitle: (videoId, filePath) => ipcRenderer.invoke('e2e:load-subtitle', videoId, filePath),
  e2eSeedCard: (videoPath, subtitlePath) => ipcRenderer.invoke('e2e:seed-card', videoPath, subtitlePath),
  e2eSeedMissingCard: () => ipcRenderer.invoke('e2e:seed-missing')
}

contextBridge.exposeInMainWorld('sceneAsk', api)
