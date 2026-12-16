export interface PlayerStatus {
  position: number
  duration: number
  paused: boolean
  error: string
}

export interface PlayerFrame {
  width: number
  height: number
  buffer: ArrayBuffer
}
