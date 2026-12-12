import { describe, expect, it } from 'vitest'
import { decodeSubtitle, findCueForCard, parseSubtitles } from './subtitles'

const srt = `1
00:00:01,000 --> 00:00:04,200
Hello <i>there</i>

2
00:00:05,500 --> 00:00:08,000
See you
later
`

describe('parseSubtitles', () => {
  it('parses srt cues and strips tags', () => {
    const cues = parseSubtitles(srt)
    expect(cues).toEqual([
      { id: 1, startMs: 1000, endMs: 4200, text: 'Hello there' },
      { id: 2, startMs: 5500, endMs: 8000, text: 'See you\nlater' }
    ])
  })

  it('parses webvtt cues without an hour and with settings', () => {
    const vtt = `WEBVTT

00:01.000 --> 00:04.000 align:start
你好

00:01:02.500 --> 00:01:04.000
Next line
`
    expect(parseSubtitles(vtt)).toEqual([
      { id: 1, startMs: 1000, endMs: 4000, text: '你好' },
      { id: 2, startMs: 62500, endMs: 64000, text: 'Next line' }
    ])
  })

  it('parses ass dialogue and keeps commas in the text', () => {
    const ass = `[Script Info]
ScriptType: v4.00+

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.50,0:00:03.00,Default,,0,0,0,,Hello, {\\i1}world
`
    expect(parseSubtitles(ass)).toEqual([
      { id: 1, startMs: 1500, endMs: 3000, text: 'Hello, world' }
    ])
  })

  it('decodes utf-16 le subtitles', () => {
    const text = '1\n00:00:01,000 --> 00:00:02,000\n早\n'
    const encoded = new Uint8Array(text.length * 2 + 2)
    encoded[0] = 0xff
    encoded[1] = 0xfe
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index)
      encoded[2 + index * 2] = code & 0xff
      encoded[3 + index * 2] = code >> 8
    }
    const cues = parseSubtitles(decodeSubtitle(encoded))
    expect(cues[0]?.text).toBe('早')
  })
})

describe('findCueForCard', () => {
  const cues = parseSubtitles(srt)

  it('prefers the cue with the same text', () => {
    expect(findCueForCard(cues, { subtitleText: 'See you\nlater', startMs: 5400 })?.id).toBe(2)
  })
})
