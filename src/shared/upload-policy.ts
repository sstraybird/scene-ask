import { LARGE_VIDEO_BYTES, UPLOAD_TTL_MS } from './constants'

export function uploadIsStale(uploadedAt: number, now: number): boolean {
  return now - uploadedAt > UPLOAD_TTL_MS
}

export function isLargeVideo(sizeBytes: number): boolean {
  return sizeBytes > LARGE_VIDEO_BYTES
}
