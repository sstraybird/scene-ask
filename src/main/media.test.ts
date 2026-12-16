import { describe, expect, it } from 'vitest'
import { filePathFromMediaUrl, mediaUrlFor } from './media'

describe('media urls', () => {
  it('round-trips paths that contain spaces and punctuation', () => {
    const filePath = '/影片/My Movie (1999).mp4'
    expect(filePathFromMediaUrl(mediaUrlFor(filePath))).toBe(filePath)
  })
})
