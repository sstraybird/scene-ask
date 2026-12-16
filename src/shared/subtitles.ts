import type { SubtitleCue } from './types'

export function decodeSubtitle(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const swapped = new Uint8Array(bytes.length - 2)
    for (let index = 2; index + 1 < bytes.length; index += 2) {
      swapped[index - 2] = bytes[index + 1]!
      swapped[index - 1] = bytes[index]!
    }
    return new TextDecoder('utf-16le').decode(swapped)
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3))
  }
  return new TextDecoder('utf-8').decode(bytes)
}

export function parseSubtitles(raw: string): SubtitleCue[] {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (/^\s*WEBVTT\b/i.test(text)) return parseTimedBlocks(text)
  if (/^\[Script Info\]/m.test(text) || /^Dialogue:/m.test(text)) return parseAss(text)
  return parseTimedBlocks(text)
}

export function findCueForCard(
  cues: SubtitleCue[],
  card: { subtitleText: string; startMs: number }
): SubtitleCue | null {
  if (cues.length === 0) return null
  const exact = cues.filter((cue) => cue.text === card.subtitleText)
  const pool = exact.length > 0 ? exact : cues
  let best = pool[0]
  let bestDelta = Math.abs(best.startMs - card.startMs)
  for (const cue of pool.slice(1)) {
    const delta = Math.abs(cue.startMs - card.startMs)
    if (delta < bestDelta) {
      best = cue
      bestDelta = delta
    }
  }
  return best
}

function parseTimedBlocks(text: string): SubtitleCue[] {
  const cues: Array<Omit<SubtitleCue, 'id'>> = []
  for (const block of text.split(/\n\s*\n/)) {
    const lines = block.split('\n').map((line) => line.trimEnd()).filter((line) => line.trim() !== '')
    if (lines.length === 0) continue
    const timingIndex = lines.findIndex((line) => line.includes('-->'))
    if (timingIndex === -1) continue
    const timing = lines[timingIndex]
    if (/^NOTE\b/i.test(lines[0]) || /^STYLE\b/i.test(lines[0]) || /^REGION\b/i.test(lines[0])) continue
    const parsed = parseArrowTiming(timing)
    if (!parsed) continue
    const textLines = lines.slice(timingIndex + 1).filter((line) => !/^\d+$/.test(line.trim()))
    const cueText = cleanCueText(textLines.join('\n'))
    if (!cueText || parsed.endMs <= parsed.startMs) continue
    cues.push({ startMs: parsed.startMs, endMs: parsed.endMs, text: cueText })
  }
  return assignIds(cues)
}

function parseAss(text: string): SubtitleCue[] {
  const cues: Array<Omit<SubtitleCue, 'id'>> = []
  for (const line of text.split('\n')) {
    if (!/^Dialogue:/i.test(line.trim())) continue
    const body = line.trim().replace(/^Dialogue:\s*/i, '')
    const parts = body.split(',')
    if (parts.length < 10) continue
    const startMs = parseAssTime(parts[1] ?? '')
    const endMs = parseAssTime(parts[2] ?? '')
    if (startMs === null || endMs === null || endMs <= startMs) continue
    const cueText = cleanAssText(parts.slice(9).join(','))
    if (!cueText) continue
    cues.push({ startMs, endMs, text: cueText })
  }
  return assignIds(cues)
}

function parseArrowTiming(line: string): { startMs: number; endMs: number } | null {
  const match = line.match(/(\d{1,2}:\d{2}:\d{2}[.,]\d{1,3}|\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[.,]\d{1,3}|\d{1,2}:\d{2}[.,]\d{1,3})/)
  if (!match) return null
  const startMs = parseClock(match[1])
  const endMs = parseClock(match[2])
  if (startMs === null || endMs === null) return null
  return { startMs, endMs }
}

function parseClock(raw: string): number | null {
  const [clock, fraction = '0'] = raw.trim().replace(',', '.').split('.')
  const parts = clock.split(':').map((part) => Number(part))
  if (parts.some((part) => Number.isNaN(part))) return null
  let hours = 0
  let minutes = 0
  let seconds = 0
  if (parts.length === 3) [hours, minutes, seconds] = parts
  else if (parts.length === 2) [minutes, seconds] = parts
  else return null
  const millis = Number(fraction.padEnd(3, '0').slice(0, 3))
  if (Number.isNaN(millis)) return null
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + millis
}

function parseAssTime(raw: string): number | null {
  const match = raw.trim().match(/^(\d+):(\d{2}):(\d{2})\.(\d{1,3})$/)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  const seconds = Number(match[3])
  const fraction = match[4].padEnd(2, '0').slice(0, 2)
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + Number(fraction) * 10
}

function cleanCueText(text: string): string {
  return decodeBasicEntities(
    text
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?[a-z][^>]*>/gi, '')
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function cleanAssText(text: string): string {
  return cleanCueText(
    text
      .replace(/\{[^}]*\}/g, '')
      .replace(/\\[Nn]/g, '\n')
      .replace(/\\h/g, ' ')
  )
}

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
}

function assignIds(cues: Array<Omit<SubtitleCue, 'id'>>): SubtitleCue[] {
  return cues
    .sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs)
    .map((cue, index) => ({ id: index + 1, ...cue }))
}
