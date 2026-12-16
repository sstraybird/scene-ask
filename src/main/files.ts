import fs from 'node:fs'

export async function readFileRange(filePath: string, start: number, end: number): Promise<Uint8Array> {
  const handle = await fs.promises.open(filePath, 'r')
  try {
    const length = Math.max(0, end - start)
    const buffer = Buffer.alloc(length)
    const { bytesRead } = await handle.read(buffer, 0, length, start)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

export function fileStat(filePath: string): { exists: boolean; size: number } {
  try {
    const stat = fs.statSync(filePath)
    return { exists: stat.isFile(), size: stat.size }
  } catch {
    return { exists: false, size: 0 }
  }
}
