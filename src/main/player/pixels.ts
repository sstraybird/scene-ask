/** Even size, capped so the software renderer stays inside a 720p-class frame. */
export function frameSize(width: number, height: number): { width: number; height: number } {
  const w = Number.isFinite(width) ? width : 0
  const h = Number.isFinite(height) ? height : 0
  const scale = Math.min(1, 1280 / Math.max(w, 1), 720 / Math.max(h, 1))
  return {
    width: Math.max(2, Math.round(w * scale) & ~1),
    height: Math.max(2, Math.round(h * scale) & ~1)
  }
}

/** Bytes per row for mpv's software renderer. The pointer and stride want 64-byte alignment. */
export function bgrStride(width: number): number {
  return (width * 4 + 63) & ~63
}

/**
 * mpv's `bgr0` is B,G,R and an undefined fourth byte, little-endian.
 * Canvas ImageData wants packed RGBA with opaque alpha.
 */
export function bgr0ToRgba(src: Buffer, width: number, height: number, stride: number): ArrayBuffer {
  const out = new ArrayBuffer(width * height * 4)
  const dst = new Uint32Array(out)
  const src32 = new Uint32Array(src.buffer, src.byteOffset, Math.floor(src.byteLength / 4))
  const stridePx = stride >> 2
  let offset = 0
  for (let y = 0; y < height; y += 1) {
    const row = y * stridePx
    for (let x = 0; x < width; x += 1) {
      const pixel = src32[row + x] ?? 0
      dst[offset] = ((pixel & 0xff) << 16) | (pixel & 0x0000ff00) | ((pixel >> 16) & 0xff) | 0xff000000
      offset += 1
    }
  }
  return out
}
