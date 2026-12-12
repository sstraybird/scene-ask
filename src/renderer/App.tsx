import { useState } from 'react'
import type { OpenedCard } from '../shared/types'
import { PlayPage } from './pages/PlayPage'
import { ReviewPage } from './pages/ReviewPage'
import { SettingsPage } from './pages/SettingsPage'

type Page = 'play' | 'review' | 'settings'

const NAV: Array<{ id: Page; label: string }> = [
  { id: 'play', label: '播放提问' },
  { id: 'review', label: '复习' },
  { id: 'settings', label: '设置' }
]

export function App() {
  const [page, setPage] = useState<Page>('play')
  const [launch, setLaunch] = useState<OpenedCard | null>(null)

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="mark" aria-hidden="true" />
          <div>
            <strong>场景提问</strong>
            <p>对着一句字幕，问这段视频</p>
          </div>
        </div>
        <nav>
          {NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              className={page === item.id ? 'nav current' : 'nav'}
              aria-current={page === item.id ? 'page' : undefined}
              onClick={() => setPage(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>
      {page === 'play' ? <PlayPage launch={launch} /> : null}
      {page === 'review' ? (
        <ReviewPage
          onOpen={(opened) => {
            setLaunch(opened)
            setPage('play')
          }}
        />
      ) : null}
      {page === 'settings' ? <SettingsPage /> : null}
    </div>
  )
}
