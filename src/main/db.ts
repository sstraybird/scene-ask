import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import initSqlJs, { type Database, type SqlValue } from 'sql.js'
import { applySettingsUpdate, defaultSettings } from '../shared/settings'
import type {
  ReviewCard,
  ReviewGroup,
  Settings,
  SettingsUpdate,
  StoredMessage,
  UploadRecord,
  VideoRecord
} from '../shared/types'

type SqlParam = string | number | null

let sqlPromise: ReturnType<typeof initSqlJs> | null = null

function loadSql(): ReturnType<typeof initSqlJs> {
  if (!sqlPromise) {
    const require = createRequire(import.meta.url)
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm')
    sqlPromise = initSqlJs({ wasmBinary: fs.readFileSync(wasmPath) })
  }
  return sqlPromise
}

export class SceneDatabase {
  private constructor(
    private readonly database: Database,
    private readonly filePath: string
  ) {}

  static async open(filePath: string): Promise<SceneDatabase> {
    const SQL = await loadSql()
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    const database = fs.existsSync(filePath)
      ? new SQL.Database(fs.readFileSync(filePath))
      : new SQL.Database()
    const scene = new SceneDatabase(database, filePath)
    scene.migrate()
    scene.persist()
    return scene
  }

  close(): void {
    this.persist()
    this.database.close()
  }

  getSettings(): Settings {
    const defaults = defaultSettings()
    return {
      apiKey: this.setting('api_key') ?? defaults.apiKey,
      subtitleLanguage: this.setting('subtitle_language') ?? defaults.subtitleLanguage,
      answerLanguage: this.setting('answer_language') === 'en' ? 'en' : defaults.answerLanguage,
      model: this.setting('model') ?? defaults.model
    }
  }

  updateSettings(update: SettingsUpdate): Settings {
    const next = applySettingsUpdate(this.getSettings(), update)
    this.setSetting('api_key', next.apiKey)
    this.setSetting('subtitle_language', next.subtitleLanguage)
    this.setSetting('answer_language', next.answerLanguage)
    this.setSetting('model', next.model)
    this.persist()
    return next
  }

  upsertVideo(filePath: string, title: string, now: number): VideoRecord {
    const existing = this.videoByPath(filePath)
    if (existing) {
      this.run('UPDATE videos SET updated_at = ? WHERE id = ?', [now, existing.id])
      this.persist()
      return { ...existing, updatedAt: now }
    }
    this.run(
      'INSERT INTO videos (path, title, subtitle_path, created_at, updated_at) VALUES (?, ?, NULL, ?, ?)',
      [filePath, title, now, now]
    )
    this.persist()
    const created = this.videoByPath(filePath)
    if (!created) throw new Error('保存视频记录失败')
    return created
  }

  videoById(id: number): VideoRecord | null {
    return this.oneVideo('SELECT * FROM videos WHERE id = ?', [id])
  }

  videoByPath(filePath: string): VideoRecord | null {
    return this.oneVideo('SELECT * FROM videos WHERE path = ?', [filePath])
  }

  setSubtitlePath(videoId: number, subtitlePath: string, now: number): void {
    this.run('UPDATE videos SET subtitle_path = ?, updated_at = ? WHERE id = ?', [subtitlePath, now, videoId])
    this.persist()
  }

  updateVideoPath(videoId: number, filePath: string, now: number): VideoRecord {
    const other = this.videoByPath(filePath)
    if (other && other.id !== videoId) {
      throw new Error('这个文件已经关联到另一部视频，卡片内容没有改。')
    }
    this.run('UPDATE videos SET path = ?, updated_at = ? WHERE id = ?', [filePath, now, videoId])
    this.persist()
    const video = this.videoById(videoId)
    if (!video) throw new Error('找不到这部视频')
    return video
  }

  listMessages(videoId: number): StoredMessage[] {
    return this.rows('SELECT * FROM messages WHERE video_id = ? ORDER BY id ASC', [videoId]).map(mapMessage)
  }

  appendTurn(input: {
    videoId: number
    user: {
      content: string
      question: string
      subtitleText: string
      startMs: number
      endMs: number | null
    }
    answer: string
    createdAt: number
  }): StoredMessage[] {
    this.database.run('BEGIN')
    try {
      this.run(
        `INSERT INTO messages (video_id, role, content, question, subtitle_text, start_ms, end_ms, created_at)
         VALUES (?, 'user', ?, ?, ?, ?, ?, ?)`,
        [
          input.videoId,
          input.user.content,
          input.user.question,
          input.user.subtitleText,
          input.user.startMs,
          input.user.endMs,
          input.createdAt
        ]
      )
      this.run(
        `INSERT INTO messages (video_id, role, content, question, subtitle_text, start_ms, end_ms, created_at)
         VALUES (?, 'model', ?, NULL, NULL, NULL, NULL, ?)`,
        [input.videoId, input.answer, input.createdAt]
      )
      this.database.run('COMMIT')
    } catch (error) {
      this.database.run('ROLLBACK')
      throw error
    }
    this.persist()
    return this.listMessages(input.videoId)
  }

  getUpload(videoId: number): UploadRecord | null {
    const row = this.one('SELECT * FROM gemini_uploads WHERE video_id = ?', [videoId])
    if (!row) return null
    return {
      videoId: asNumber(row.video_id),
      fileName: asString(row.file_name),
      fileUri: asString(row.file_uri),
      mimeType: asString(row.mime_type),
      sizeBytes: asNumber(row.size_bytes),
      uploadedAt: asNumber(row.uploaded_at)
    }
  }

  saveUpload(record: UploadRecord): void {
    this.run(
      `INSERT INTO gemini_uploads (video_id, file_name, file_uri, mime_type, size_bytes, uploaded_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(video_id) DO UPDATE SET
         file_name = excluded.file_name,
         file_uri = excluded.file_uri,
         mime_type = excluded.mime_type,
         size_bytes = excluded.size_bytes,
         uploaded_at = excluded.uploaded_at`,
      [record.videoId, record.fileName, record.fileUri, record.mimeType, record.sizeBytes, record.uploadedAt]
    )
    this.persist()
  }

  insertCard(input: {
    videoId: number
    subtitleText: string
    startMs: number
    endMs: number | null
    question: string
    answer: string
    conversationBefore: StoredMessage[]
    savedAt: number
  }): ReviewCard {
    this.run(
      `INSERT INTO review_cards
        (video_id, subtitle_text, start_ms, end_ms, question, answer, conversation_before, saved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.videoId,
        input.subtitleText,
        input.startMs,
        input.endMs,
        input.question,
        input.answer,
        JSON.stringify(input.conversationBefore),
        input.savedAt
      ]
    )
    this.persist()
    const id = this.lastId()
    const card = this.cardById(id)
    if (!card) throw new Error('保存复习卡片失败')
    return card
  }

  cardById(id: number): ReviewCard | null {
    const row = this.one(
      `SELECT c.*, v.path AS video_path, v.title AS video_title
       FROM review_cards c JOIN videos v ON v.id = c.video_id
       WHERE c.id = ?`,
      [id]
    )
    return row ? mapCard(row) : null
  }

  listReviewGroups(): ReviewGroup[] {
    const cards = this.rows(
      `SELECT c.*, v.path AS video_path, v.title AS video_title
       FROM review_cards c JOIN videos v ON v.id = c.video_id
       ORDER BY v.title COLLATE NOCASE ASC, c.saved_at DESC, c.id DESC`
    ).map(mapCard)
    const groups: ReviewGroup[] = []
    for (const card of cards) {
      const last = groups[groups.length - 1]
      if (!last || last.videoId !== card.videoId) {
        groups.push({ videoId: card.videoId, title: card.videoTitle, path: card.videoPath, cards: [card] })
      } else {
        last.cards.push(card)
      }
    }
    return groups
  }

  private migrate(): void {
    this.database.run('PRAGMA foreign_keys = ON')
    this.database.run(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS videos (
        id INTEGER PRIMARY KEY,
        path TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        subtitle_path TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY,
        video_id INTEGER NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        question TEXT,
        subtitle_text TEXT,
        start_ms INTEGER,
        end_ms INTEGER,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (video_id) REFERENCES videos(id)
      );
      CREATE TABLE IF NOT EXISTS review_cards (
        id INTEGER PRIMARY KEY,
        video_id INTEGER NOT NULL,
        subtitle_text TEXT NOT NULL,
        start_ms INTEGER NOT NULL,
        end_ms INTEGER,
        question TEXT NOT NULL,
        answer TEXT NOT NULL,
        conversation_before TEXT NOT NULL,
        saved_at INTEGER NOT NULL,
        FOREIGN KEY (video_id) REFERENCES videos(id)
      );
      CREATE TABLE IF NOT EXISTS gemini_uploads (
        video_id INTEGER PRIMARY KEY,
        file_name TEXT NOT NULL,
        file_uri TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        uploaded_at INTEGER NOT NULL,
        FOREIGN KEY (video_id) REFERENCES videos(id)
      );
    `)
  }

  private setting(key: string): string | null {
    const row = this.one('SELECT value FROM settings WHERE key = ?', [key])
    return row ? asString(row.value) : null
  }

  private setSetting(key: string, value: string): void {
    this.run(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [key, value]
    )
  }

  private oneVideo(sql: string, params: SqlParam[]): VideoRecord | null {
    const row = this.one(sql, params)
    return row ? mapVideo(row) : null
  }

  private rows(sql: string, params: SqlParam[] = []): Array<Record<string, SqlValue>> {
    const statement = this.database.prepare(sql)
    statement.bind(params)
    const result: Array<Record<string, SqlValue>> = []
    while (statement.step()) result.push(statement.getAsObject())
    statement.free()
    return result
  }

  private one(sql: string, params: SqlParam[] = []): Record<string, SqlValue> | null {
    return this.rows(sql, params)[0] ?? null
  }

  private run(sql: string, params: SqlParam[] = []): void {
    const statement = this.database.prepare(sql)
    statement.bind(params)
    statement.step()
    statement.free()
  }

  private lastId(): number {
    const row = this.one('SELECT last_insert_rowid() AS id')
    return row ? asNumber(row.id) : 0
  }

  private persist(): void {
    const temporary = `${this.filePath}.tmp`
    fs.writeFileSync(temporary, Buffer.from(this.database.export()))
    fs.renameSync(temporary, this.filePath)
  }
}

function mapVideo(row: Record<string, SqlValue>): VideoRecord {
  return {
    id: asNumber(row.id),
    path: asString(row.path),
    title: asString(row.title),
    subtitlePath: row.subtitle_path == null ? null : asString(row.subtitle_path),
    createdAt: asNumber(row.created_at),
    updatedAt: asNumber(row.updated_at)
  }
}

function mapMessage(row: Record<string, SqlValue>): StoredMessage {
  const role = asString(row.role)
  if (role !== 'user' && role !== 'model') throw new Error('未知的对话角色')
  return {
    id: asNumber(row.id),
    videoId: asNumber(row.video_id),
    role,
    content: asString(row.content),
    question: row.question == null ? null : asString(row.question),
    subtitleText: row.subtitle_text == null ? null : asString(row.subtitle_text),
    startMs: row.start_ms == null ? null : asNumber(row.start_ms),
    endMs: row.end_ms == null ? null : asNumber(row.end_ms),
    createdAt: asNumber(row.created_at)
  }
}

function mapCard(row: Record<string, SqlValue>): ReviewCard {
  const raw = asString(row.conversation_before)
  let conversationBefore: StoredMessage[] = []
  try {
    const parsed = JSON.parse(raw) as StoredMessage[]
    if (Array.isArray(parsed)) conversationBefore = parsed
  } catch {
    conversationBefore = []
  }
  return {
    id: asNumber(row.id),
    videoId: asNumber(row.video_id),
    videoPath: asString(row.video_path),
    videoTitle: asString(row.video_title),
    subtitleText: asString(row.subtitle_text),
    startMs: asNumber(row.start_ms),
    endMs: row.end_ms == null ? null : asNumber(row.end_ms),
    question: asString(row.question),
    answer: asString(row.answer),
    conversationBefore,
    savedAt: asNumber(row.saved_at)
  }
}

function asNumber(value: SqlValue | undefined): number {
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'string' && value.trim() !== '') return Number(value)
  return 0
}

function asString(value: SqlValue | undefined): string {
  if (value == null) return ''
  return String(value)
}
