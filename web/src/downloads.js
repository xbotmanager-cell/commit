// LUPIVERSE in-app download manager.
// Direct file links stream inside the app with real progress (fetch +
// ReadableStream), pause / resume (HTTP Range when the server supports it),
// cancel and speed. Page links (e.g. a file-host landing page) cannot be
// streamed honestly, so they are recorded as "opens in browser" items and
// never show fake progress.

export const DL_STATE_KEY = 'lupinverse_downloads_v2'
const LEGACY_KEY = 'lupinverse_downloads'

const FILE_EXT = /\.(apk|xapk|apks|aab|obb|zip|rar|7z|tar|gz|iso|mp4|webm|mov|mp3|pdf|exe|dmg|bin)(\?|#|$)/i

/** 'file' = streamable direct file, 'external' = page link, 'none' = no link */
export function classifyLink(url) {
  if (!url || !String(url).trim()) return 'none'
  const u = String(url).trim()
  if (FILE_EXT.test(u)) return 'file'
  // Cloudinary raw/video delivery URLs are direct files even without extension
  if (/res\.cloudinary\.com\/[^/]+\/(raw|video)\/upload\//.test(u)) return 'file'
  if (/[?&](download|dl)=1(&|$)/.test(u)) return 'file'
  return 'external'
}

export function filenameFromUrl(url, fallbackTitle = 'lupinverse-file') {
  try {
    const path = new URL(url, 'https://lupinverse.site').pathname
    const name = decodeURIComponent(path.split('/').filter(Boolean).pop() || '')
    if (name && /\.[a-z0-9]{2,5}$/i.test(name)) return name
  } catch { /* fall through */ }
  return fallbackTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.apk'
}

export function fmtMB(bytes) {
  if (!bytes && bytes !== 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}
export const fmtSpeed = (bps) => (bps > 0 ? `${fmtMB(bps)}/s` : '')

function browserStorage() {
  try { return window.localStorage } catch { return null }
}

/** Save a finished blob: Capacitor Filesystem when the native plugin is
 *  present in the app build, otherwise a normal browser download. */
export async function saveBlobInBrowser(blob, filename) {
  const fs = typeof window !== 'undefined' && window.Capacitor?.Plugins?.Filesystem
  if (fs?.writeFile) {
    const buf = new Uint8Array(await blob.arrayBuffer())
    const CHUNK = 3 * 1024 * 1024
    let first = true
    for (let i = 0; i < buf.length; i += CHUNK) {
      let bin = ''
      const slice = buf.subarray(i, i + CHUNK)
      for (let j = 0; j < slice.length; j += 8192) {
        bin += String.fromCharCode(...slice.subarray(j, j + 8192))
      }
      const data = btoa(bin)
      if (first) {
        await fs.writeFile({ path: filename, data, directory: 'DOCUMENTS', recursive: true })
        first = false
      } else if (fs.appendFile) {
        await fs.appendFile({ path: filename, data, directory: 'DOCUMENTS' })
      }
    }
    return 'device'
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
  return 'browser'
}

export class DownloadManager {
  constructor({ storage, fetchFn, saveBlob, now } = {}) {
    this.storage = storage === undefined ? browserStorage() : storage
    this.fetchFn = fetchFn || ((...a) => fetch(...a))
    this.saveBlob = saveBlob || saveBlobInBrowser
    this.now = now || (() => Date.now())
    this.items = new Map() // id -> item (persisted shape)
    this.sessions = new Map() // id -> { controller, chunks, stopReason }
    this.listeners = new Set()
    this.onBrowserFallback = null // App sets this: open url in browser silently
    this._lastPersist = 0
    this._load()
  }

  /* ---------- state ---------- */
  _load() {
    let raw = null
    try { raw = this.storage?.getItem(DL_STATE_KEY) } catch { /* ignore */ }
    if (raw) {
      try {
        for (const item of JSON.parse(raw)) {
          // A download that was running when the app closed is paused, not lost.
          if (item.status === 'downloading') { item.status = 'paused'; item.interrupted = true }
          item.speed = 0
          this.items.set(item.id, item)
        }
        return
      } catch { /* corrupted state -> start clean */ }
    }
    // Migrate the old history-only list once.
    try {
      const legacy = JSON.parse(this.storage?.getItem(LEGACY_KEY) || '[]')
      for (const d of legacy) {
        this.items.set(d.slug, {
          id: d.slug, slug: d.slug, title: d.title, cover_url: d.cover_url,
          size_label: d.size || '', url: '', kind: 'external', status: 'external',
          received: 0, total: 0, speed: 0, filename: '', error: '',
          createdAt: d.at || this.now(), updatedAt: d.at || this.now(),
        })
      }
    } catch { /* ignore */ }
  }

  _persist(force = false) {
    const t = this.now()
    if (!force && t - this._lastPersist < 800) return
    this._lastPersist = t
    try {
      this.storage?.setItem(DL_STATE_KEY, JSON.stringify([...this.items.values()]))
    } catch { /* storage full/blocked: keep working in memory */ }
  }

  subscribe(fn) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  _emit(forcePersist = false) {
    this._persist(forcePersist)
    const list = this.list()
    for (const fn of this.listeners) fn(list)
  }
  list() {
    return [...this.items.values()].sort((a, b) => b.updatedAt - a.updatedAt)
  }
  get(id) { return this.items.get(id) }

  _upsert(game, patch) {
    const id = game.slug || game.id
    const prev = this.items.get(id)
    const item = {
      kind: 'file', status: 'paused', received: 0, total: 0, speed: 0,
      filename: '', error: '',
      ...prev,
      id, slug: game.slug || id, title: game.title, cover_url: game.cover_url || prev?.cover_url || '',
      size_label: game.size || game.size_label || prev?.size_label || '',
      url: game.direct_link || game.url || prev?.url || '',
      createdAt: prev?.createdAt || this.now(),
      ...patch, updatedAt: this.now(),
    }
    this.items.set(id, item)
    return item
  }

  /* ---------- actions ---------- */
  /** Record a page link that must open in the browser. No fake progress. */
  recordExternal(game) {
    const item = this._upsert(game, {
      kind: 'external', status: 'external', received: 0, total: 0, speed: 0, error: '',
    })
    this._emit(true)
    return item
  }

  /** Start (or restart) streaming a direct file link. */
  async start(game) {
    const item = this._upsert(game, {
      kind: 'file', status: 'downloading', error: '', interrupted: false,
      filename: filenameFromUrl(game.direct_link || game.url, game.title),
    })
    this.sessions.delete(item.id) // fresh bytes
    item.received = 0
    item.total = 0
    this._emit(true)
    return this._run(item)
  }

  async resume(id) {
    const item = this.items.get(id)
    if (!item || item.status === 'downloading') return item
    item.status = 'downloading'
    item.error = ''
    item.interrupted = false
    // After an app restart the partial bytes are gone, so resume restarts
    // cleanly from 0. Within a session, kept bytes resume via Range.
    if (!this.sessions.get(id)?.chunks?.length) item.received = 0
    this._emit(true)
    return this._run(item)
  }

  pause(id) {
    const s = this.sessions.get(id)
    if (s) { s.stopReason = 'paused'; s.controller.abort() }
    const item = this.items.get(id)
    if (item && item.status === 'downloading') {
      item.status = 'paused'; item.speed = 0; item.updatedAt = this.now()
      this._emit(true)
    }
  }

  cancel(id) {
    const s = this.sessions.get(id)
    if (s) { s.stopReason = 'cancelled'; s.controller.abort() }
    this.sessions.delete(id)
    const item = this.items.get(id)
    if (item) {
      item.status = 'cancelled'; item.speed = 0; item.received = 0; item.updatedAt = this.now()
      this._emit(true)
    }
  }

  remove(id) {
    const s = this.sessions.get(id)
    if (s) { s.stopReason = 'cancelled'; s.controller.abort() }
    this.sessions.delete(id)
    this.items.delete(id)
    this._emit(true)
  }

  clearAll() {
    for (const id of [...this.items.keys()]) {
      const s = this.sessions.get(id)
      if (s) { s.stopReason = 'cancelled'; s.controller.abort() }
    }
    this.sessions.clear()
    this.items.clear()
    this._emit(true)
  }

  /* ---------- streaming ---------- */
  async _run(item) {
    const prev = this.sessions.get(item.id)
    const session = {
      controller: new AbortController(),
      chunks: prev?.chunks || [],
      stopReason: null,
    }
    this.sessions.set(item.id, session)
    let received = session.chunks.reduce((a, c) => a + c.byteLength, 0)
    item.received = received

    const headers = {}
    if (received > 0) headers.Range = `bytes=${received}-`

    let res
    try {
      res = await this.fetchFn(item.url, { headers, signal: session.controller.signal })
    } catch (err) {
      return this._fail(item, session, err)
    }
    if (!res.ok && res.status !== 206) {
      return this._fail(item, session, new Error(`Server imerudisha ${res.status}`))
    }
    if (received > 0 && res.status === 200) {
      // Server ignored Range: restart from zero rather than corrupt the file.
      session.chunks = []
      received = 0
      item.received = 0
    }
    const rangeTotal = /\/(\d+)\s*$/.exec(res.headers.get('content-range') || '')
    const len = Number(res.headers.get('content-length')) || 0
    item.total = rangeTotal ? Number(rangeTotal[1]) : (len ? received + len : item.total || 0)
    this._emit(true)

    if (!res.body?.getReader) {
      // Very old browser without streams: whole-blob fallback, still honest.
      try {
        const blob = await res.blob()
        item.received = blob.size
        item.total = blob.size
        return this._complete(item, session, blob)
      } catch (err) { return this._fail(item, session, err) }
    }

    const reader = res.body.getReader()
    let lastT = this.now()
    let lastBytes = received
    let lastEmit = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (value?.byteLength) {
          session.chunks.push(value)
          received += value.byteLength
          item.received = received
          const t = this.now()
          if (t - lastT >= 400) {
            const inst = ((received - lastBytes) * 1000) / (t - lastT)
            item.speed = item.speed ? item.speed * 0.6 + inst * 0.4 : inst
            lastT = t; lastBytes = received
          }
          if (t - lastEmit >= 150) { lastEmit = t; item.updatedAt = t; this._emit() }
        }
      }
    } catch (err) {
      return this._fail(item, session, err)
    }
    if (session.stopReason) return item // paused/cancelled handled by caller
    if (item.total && received < item.total) {
      return this._fail(item, session, new Error('Mtandao umekatika kabla haijaisha'))
    }
    const blob = new Blob(session.chunks, {
      type: res.headers.get('content-type') || 'application/octet-stream',
    })
    return this._complete(item, session, blob)
  }

  async _complete(item, session, blob) {
    try {
      await this.saveBlob(blob, item.filename || filenameFromUrl(item.url, item.title))
    } catch {
      return this._browserFallback(item)
    }
    this.sessions.delete(item.id)
    item.status = 'completed'
    item.received = blob.size
    item.total = blob.size
    item.speed = 0
    item.error = ''
    item.updatedAt = this.now()
    this._emit(true)
    return item
  }

  _fail(item, session, err) {
    if (session.stopReason === 'paused') {
      item.status = 'paused'; item.speed = 0; item.updatedAt = this.now()
      this._emit(true)
      return item
    }
    if (session.stopReason === 'cancelled' || err?.name === 'AbortError') {
      if (item.status === 'downloading') item.status = 'cancelled'
      if (item.status === 'cancelled') item.received = 0
      item.speed = 0; item.updatedAt = this.now()
      this._emit(true)
      return item
    }
    // Server blocks in-app streaming (CORS / hotlink protection / network):
    // open the browser automatically so the download starts there.
    // No error is shown to the user.
    return this._browserFallback(item)
  }

  _browserFallback(item) {
    this.sessions.delete(item.id)
    item.kind = 'external'
    item.status = 'external'
    item.speed = 0
    item.error = ''
    item.received = 0
    item.total = 0
    item.updatedAt = this.now()
    this._emit(true)
    try { this.onBrowserFallback?.(item.url, item) } catch { /* ignore */ }
    return item
  }
}

export const downloads = new DownloadManager()
