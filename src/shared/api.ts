import type {
  AskProgress,
  AskResult,
  OpenedCard,
  OpenedVideo,
  PublicSettings,
  ReviewCard,
  ReviewGroup,
  SettingsUpdate,
  SubtitleCue
} from './types'

export type { AskProgress }

export interface SceneAskApi {
  pickVideo: () => Promise<{ path: string; name: string } | null>
  pickSubtitle: () => Promise<{ path: string; name: string } | null>
  openVideo: (filePath: string) => Promise<OpenedVideo>
  loadSubtitle: (videoId: number, filePath: string) => Promise<SubtitleCue[]>
  getSettings: () => Promise<PublicSettings>
  setSettings: (update: SettingsUpdate) => Promise<PublicSettings>
  listReview: () => Promise<ReviewGroup[]>
  openCard: (cardId: number) => Promise<OpenedCard>
  relinkVideo: (videoId: number, filePath: string) => Promise<void>
  saveCard: (videoId: number) => Promise<ReviewCard>
  ask: (input: {
    videoPath: string
    question: string
    cue: { text: string; startMs: number; endMs: number }
  }) => Promise<AskResult>
  onAskProgress: (callback: (progress: AskProgress) => void) => () => void
  e2eOpenVideo: (filePath: string) => Promise<OpenedVideo>
  e2eLoadSubtitle: (videoId: number, filePath: string) => Promise<SubtitleCue[]>
  e2eSeedCard: (videoPath: string, subtitlePath: string) => Promise<{ cardId: number; cueText: string; startMs: number }>
  e2eSeedMissingCard: () => Promise<{ cardId: number }>
}
