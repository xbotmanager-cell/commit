import { createClient } from '@supabase/supabase-js'

// Public (publishable) config only. Override via .env — see .env.example.
export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://zvydjqjgiarmnzxxtidv.supabase.co'
export const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'sb_publishable_l3IWFmQ1iRX57D9imCV7sA_QbhZZI9Z'
export const CLOUDINARY_CLOUD =
  import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || 'ggbxh9lq'
export const CLOUDINARY_PRESET =
  import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || 'lupinverse_unsigned'

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

// Cloudinary thumbnail helper: insert transform after /upload/
export function thumb(url, w = 600) {
  if (!url) return url
  if (url.includes('res.cloudinary.com') && url.includes('/upload/')) {
    return url.replace('/upload/', `/upload/f_auto,q_auto,w_${w}/`)
  }
  return url
}

export async function uploadToCloudinary(file, resourceType = 'image') {
  const fd = new FormData()
  fd.append('file', file)
  fd.append('upload_preset', CLOUDINARY_PRESET)
  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD}/${resourceType}/upload`,
    { method: 'POST', body: fd }
  )
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.secure_url) {
    throw new Error(
      data?.error?.message ||
        'Upload failed. Hakikisha Cloudinary upload preset "lupinverse_unsigned" (Unsigned) imetengenezwa — angalia README.'
    )
  }
  return data.secure_url
}

// No local seed/fake games: app shows only real rows from Supabase.
export const SEED_GAMES = []

export const CATEGORIES = ['All', 'Games', 'Apps', 'Mods', 'PPSSPP']
export const FORM_CATEGORIES = ['Games', 'Apps', 'Mods', 'PPSSPP', 'Action', 'Adventure', 'RPG', 'Puzzle', 'Racing', 'Sports', 'Simulation', 'Strategy']

export function fmtCount(n) {
  n = Number(n) || 0
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M+'
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K'
  return String(n)
}

// Trailers: direct video files play in LUPIVERSE's own clean player;
// a YouTube link plays through the official embedded player in a glass
// frame. Other external video pages are rejected with a friendly note.
const OTHER_VIDEO_PAGE = /(?:vimeo\.com|dailymotion\.com|facebook\.com\/watch|tiktok\.com)/i
const DIRECT_VIDEO = /\.(mp4|webm|mov)(\?|#|$)/i
export function youtubeId(url) {
  if (!url) return null
  const m = String(url).trim().match(
    /(?:youtube\.com\/(?:watch\?[^#]*v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{6,})/)
  return m ? m[1] : null
}
export function isDirectVideo(url) {
  if (!url) return false
  const u = String(url).trim()
  return DIRECT_VIDEO.test(u) || /res\.cloudinary\.com\/[^/]+\/video\/upload\//.test(u)
}
/** 'direct' | 'youtube' | null */
export function trailerKind(url) {
  if (!url || !String(url).trim()) return null
  if (isDirectVideo(url)) return 'direct'
  if (youtubeId(url)) return 'youtube'
  return null
}
export function validateTrailerUrl(url) {
  const u = String(url || '').trim()
  if (!u) return { ok: true, value: '' }
  if (trailerKind(u) && !OTHER_VIDEO_PAGE.test(u)) return { ok: true, value: u }
  return { ok: false, value: u, error: 'Please upload a video file or paste a direct MP4/WebM or YouTube link' }
}

// ---- Downloads history (localStorage) ----
const DL_KEY = 'lupinverse_downloads'
const FAV_KEY = 'lupinverse_favourites'
export function getDownloads() {
  try { return JSON.parse(localStorage.getItem(DL_KEY)) || [] } catch { return [] }
}
export function recordDownload(game) {
  const list = getDownloads().filter((d) => d.slug !== game.slug)
  list.unshift({ slug: game.slug, title: game.title, cover_url: game.cover_url, size: game.size, at: Date.now() })
  try { localStorage.setItem(DL_KEY, JSON.stringify(list.slice(0, 50))) } catch {}
  return list
}
export function clearDownloads() { try { localStorage.removeItem(DL_KEY) } catch {} }
export function getFavourites() {
  try { return JSON.parse(localStorage.getItem(FAV_KEY)) || [] } catch { return [] }
}
export function toggleFavourite(slug) {
  let favs = getFavourites()
  favs = favs.includes(slug) ? favs.filter((s) => s !== slug) : [...favs, slug]
  try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)) } catch {}
  return favs
}

/* ---------- Share link (editable in Control Settings) ---------- */
export const DEFAULT_SHARE_BASE = 'https://games.lupinverse.site'
const SHARE_KEY = 'lupinverse_share_base'
export function cachedShareBase() {
  try { return localStorage.getItem(SHARE_KEY) || DEFAULT_SHARE_BASE } catch { return DEFAULT_SHARE_BASE }
}
export const cleanShareBase = (v) =>
  String(v || '').trim().replace(/\/+$/, '') || DEFAULT_SHARE_BASE
export async function fetchShareBase() {
  try {
    const { data, error } = await supabase
      .from('settings').select('value').eq('key', 'share_base_url').maybeSingle()
    if (!error && data?.value) {
      const base = cleanShareBase(data.value)
      try { localStorage.setItem(SHARE_KEY, base) } catch {}
      return base
    }
  } catch { /* settings table not created yet: use cached/default */ }
  return cachedShareBase()
}
export async function saveShareBase(value) {
  const base = cleanShareBase(value)
  const { error } = await supabase.from('settings')
    .upsert({ key: 'share_base_url', value: base, updated_at: new Date().toISOString() })
  if (error) throw error
  try { localStorage.setItem(SHARE_KEY, base) } catch {}
  return base
}
export const shareUrlFor = (game, base = cachedShareBase()) =>
  `${cleanShareBase(base)}/game/${encodeURIComponent(game.slug)}`

/** 1200x630 share/metadata image: cover + gradient + title + LUPIVERSE. */
export async function buildShareImage(game) {
  const W = 1200, H = 630
  const canvas = document.createElement('canvas')
  canvas.width = W; canvas.height = H
  const ctx = canvas.getContext('2d')
  const grad = ctx.createLinearGradient(0, 0, W, H)
  grad.addColorStop(0, '#e9e4fb'); grad.addColorStop(0.55, '#cfe9f7'); grad.addColorStop(1, '#c9f2e4')
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H)
  const cover = thumb(game.cover_url, 1200)
  if (cover) {
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image()
        i.crossOrigin = 'anonymous'
        i.onload = () => resolve(i); i.onerror = reject; i.src = cover
      })
      const scale = Math.max(W / img.width, H / img.height)
      const w = img.width * scale, h = img.height * scale
      ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h)
    } catch { /* cover blocked by CORS: gradient card still shares fine */ }
  }
  const shade = ctx.createLinearGradient(0, H * 0.45, 0, H)
  shade.addColorStop(0, 'rgba(20,24,48,0)'); shade.addColorStop(1, 'rgba(20,24,48,0.82)')
  ctx.fillStyle = shade; ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#ffffff'
  ctx.font = '700 34px system-ui, sans-serif'
  ctx.fillText('LUPIVERSE', 56, 84)
  ctx.font = '600 26px system-ui, sans-serif'
  ctx.globalAlpha = 0.9
  ctx.fillText('Games • Apps • Mods', 56, 122)
  ctx.globalAlpha = 1
  ctx.font = '800 64px system-ui, sans-serif'
  const title = String(game.title || 'LUPIVERSE')
  const words = title.split(/\s+/)
  const lines = []
  let line = ''
  for (const w of words) {
    if (ctx.measureText(line + ' ' + w).width > W - 112 && line) { lines.push(line); line = w }
    else line = line ? line + ' ' + w : w
    if (lines.length === 2) break
  }
  if (line && lines.length < 2) lines.push(line)
  lines.slice(0, 2).forEach((l, i) => ctx.fillText(l, 56, H - 130 + i * 72))
  ctx.font = '600 30px system-ui, sans-serif'
  const meta = [game.size, game.version, game.category].filter(Boolean).join('  •  ')
  if (meta) ctx.fillText(meta, 56, H - 48)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}

/** Share a game: metadata image file + deep link when the device allows. */
export async function shareGame(game, base) {
  const url = shareUrlFor(game, base)
  const text = `${game.title} — LUPIVERSE`
  try {
    const blob = await buildShareImage(game)
    if (blob && navigator.canShare) {
      const file = new File([blob], `${game.slug}-lupinverse.png`, { type: 'image/png' })
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: game.title, text: `${text}\n${url}`, url })
        return 'shared-image'
      }
    }
  } catch (e) {
    if (e?.name === 'AbortError') return 'cancelled'
  }
  try {
    if (navigator.share) { await navigator.share({ title: game.title, text, url }); return 'shared' }
  } catch (e) {
    if (e?.name === 'AbortError') return 'cancelled'
  }
  await navigator.clipboard.writeText(url)
  return 'copied'
}

/* ---------- Bot API keys (plain key shown once, hash stored) ---------- */
export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
export function generateApiKey() {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  const body = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `lupi_${body}`
}

/* ---------- App settings (share base + feature toggles) ---------- */
export const DEFAULT_SETTINGS = {
  shareBase: DEFAULT_SHARE_BASE, reportsEnabled: true, commentsEnabled: true,
}
export async function fetchAppSettings() {
  const out = { ...DEFAULT_SETTINGS, shareBase: cachedShareBase() }
  try {
    const { data, error } = await supabase.from('settings').select('key,value')
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        if (row.key === 'share_base_url' && row.value) out.shareBase = cleanShareBase(row.value)
        if (row.key === 'reports_enabled') out.reportsEnabled = row.value !== 'false'
        if (row.key === 'comments_enabled') out.commentsEnabled = row.value !== 'false'
      }
      try { localStorage.setItem(SHARE_KEY, out.shareBase) } catch {}
    }
  } catch { /* settings table not created yet: defaults */ }
  return out
}
export async function saveSetting(key, value) {
  const { error } = await supabase.from('settings')
    .upsert({ key, value: String(value), updated_at: new Date().toISOString() })
  if (error) throw error
}

/* ---------- Reports + comments ---------- */
export const REPORT_REASONS = [
  'Download link haifanyi kazi',
  'Version si sahihi',
  'Game hai-install',
  'Maelezo / picha si sahihi',
  'Trailer haichezi',
  'Nyingine (andika chini)',
]
const COMMENT_NAME_KEY = 'lupinverse_comment_name'
export const storedCommentName = () => {
  try { return localStorage.getItem(COMMENT_NAME_KEY) || '' } catch { return '' }
}
export const rememberCommentName = (name) => {
  try { localStorage.setItem(COMMENT_NAME_KEY, name) } catch {}
}
