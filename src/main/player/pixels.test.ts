import { describe, expect, it } from 'vitest'
import { bgr0ToRgba, bgrStride, frameSize } from './pixels'

describe('frameSize', () => {
  it('keeps small even sizes and caps the long edge', () => {
    expect(frameSize(640, 360)).toEqual({ width: 640, height: 360 })
    expect(frameSize(1920, 1080)).toEqual({ width: 1280, height: 720 })
    expect(frameSize(3, 3)).toEqual({ width: 2, height: 2 })
  })
})

describe('bgr0ToRgba', () => {
  it('swaps blue and red and forces opaque alpha past the stride padding', () => {
    const stride = bgrStride(2)
    const src = Buffer.alloc(stride)
    src[0] = 12
    src[1] = 20
    src[2] = 26
    src[3] = 0
    const rgba = new Uint8Array(bgr0ToRgba(src, 2, 1, stride))
    expect([rgba[0], rgba[1], rgba[2], rgba[3]]).toEqual([26, 20, 12, 255])
    expect(rgba).toHaveLength(8)
  })
})
