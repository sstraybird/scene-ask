/// <reference types="vite/client" />

import type { SceneAskApi } from '../shared/api'

declare global {
  interface Window {
    sceneAsk: SceneAskApi
  }
}

export {}
