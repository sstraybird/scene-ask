import { describe, expect, it } from 'vitest'
import { LARGE_VIDEO_BYTES, UPLOAD_TTL_MS } from './constants'
import { isLargeVideo, uploadIsStale } from './upload-policy'

describe('upload policy', () => {
  it('treats an upload as stale only after 48 hours', () => {
    const uploadedAt = 1_000_000
    expect(uploadIsStale(uploadedAt, uploadedAt + UPLOAD_TTL_MS)).toBe(false)
    expect(uploadIsStale(uploadedAt, uploadedAt + UPLOAD_TTL_MS + 1)).toBe(true)
  })

  it('warns only when the video is over 2GB', () => {
    expect(isLargeVideo(LARGE_VIDEO_BYTES)).toBe(false)
    expect(isLargeVideo(LARGE_VIDEO_BYTES + 1)).toBe(true)
  })
})
