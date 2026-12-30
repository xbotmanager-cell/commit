import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  supabase, SUPABASE_URL, SUPABASE_ANON_KEY, CATEGORIES, FORM_CATEGORIES, fmtCount, thumb,
  uploadToCloudinary, isDirectVideo, validateTrailerUrl, trailerKind, youtubeId,
  getFavourites, toggleFavourite,
  DEFAULT_SHARE_BASE, cachedShareBase, cleanShareBase, fetchShareBase, saveShareBase,
  shareUrlFor, shareGame, sha256Hex, generateApiKey,
  fetchAppSettings, saveSetting, REPORT_REASONS, storedCommentName, rememberCommentName,
} from './lib.js'
import { downloads, classifyLink, fmtMB, fmtSpeed } from './downloads.js'
import { Carousel, TrailerPlayer, EmbedTrailer } from './player.jsx'

if (typeof window !== 'undefined') window.__lupinverseDownloads = downloads

export function openInBrowser(url) {
  if (!url) return
  const opened = window.open(url, '_blank', 'noopener')
  if (!opened) {
    const a = document.createElement('a')
    a.href = url; a.target = '_blank'; a.rel = 'noopener'
    document.body.appendChild(a); a.click(); a.remove()
  }
}
// In-app streaming blocked by a server -> browser opens automatically,
// download starts there, no error message is ever shown.
downloads.onBrowserFallback = (url) => openInBrowser(url)

function useDownloads() {
  const [list, setList] = useState(() => downloads.list())
  useEffect(() => downloads.subscribe(setList), [])
  return list
}

/* ---------- hash routing ---------- */
function useRoute() {
  const [hash, setHash] = useState(() => {
    const m = location.pathname.match(/\/game\/([^/]+)\/?$/)
    if (m && !location.hash) {
      const target = `#/game/${m[1]}`
      history.replaceState(null, '', location.pathname.replace(/\/game\/[^/]+\/?$/, '/') + target)
      return target
    }
    return location.hash || '#/'
  })
  useEffect(() => {
    const on = () => { setHash(location.hash || '#/'); window.scrollTo(0, 0) }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const path = hash.replace(/^#/, '') || '/'
  const [pathname, query] = path.split('?')
  return { pathname, params: new URLSearchParams(query || '') }
}
const go = (p) => { location.hash = p }

/* ---------- data ---------- */
function useGames() {
  const [games, setGames] = useState([])
  const [live, setLive] = useState(false)
  const [loading, setLoading] = useState(true)
  const reload = async () => {
    try {
      const { data, error } = await supabase
        .from('games').select('*').order('featured', { ascending: false })
        .order('downloads_count', { ascending: false })
      if (!error && Array.isArray(data)) { setGames(data); setLive(true) }
      else { setGames([]); setLive(false) }
    } catch { setGames([]); setLive(false) }
    setLoading(false)
  }
  useEffect(() => { reload() }, [])
  return { games, live, loading, reload, setGames }
}

async function doDownload(game, toast) {
  const kind = classifyLink(game.direct_link)
  if (kind === 'none') { toast('Link bado haijawekwa — coming soon!'); return }
  try { supabase.rpc('increment_downloads', { p_slug: game.slug }).then(() => {}, () => {}) } catch {}
  if (kind === 'external') {
    // Page link (file-host landing page etc.): cannot stream in-app.
    downloads.recordExternal(game)
    toast('Inafunguka kwenye browser…')
    openInBrowser(game.direct_link)
    return
  }
  const existing = downloads.get(game.slug)
  if (existing?.status === 'downloading' || existing?.status === 'paused') {
    go('#/downloads')
    return
  }
  toast('Inapakua ndani ya LUPIVERSE…')
  downloads.start(game)
  go('#/downloads')
}

/* ---------- shared bits ---------- */
const I = {
  search: '⌕', sliders: '⚙', bell: '🔔', heart: '♥', star: '★', dl: '↓',
  home: '⌂', game: '🎮', back: '‹', share: '⇪', dots: '···', layers: '▤',
  refresh: '↻', eye: '◉', cloud: '☁', trash: '🗑', upload: '⬆', tag: '🏷',
  image: '🖼', grid: '▦', list: '☰', clip: '📋', link: '🔗', shield: '🛡',
  rocket: '🚀', plus: '+', check: '✓', play: '▶', spark: '✦',
}

const PATHS = {
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" /><path d="M10.3 21a2 2 0 0 0 3.4 0" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>,
  home: <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" /></>,
  game: <><path d="M6 12h4M8 10v4M15 13h.01M18 11h.01" /><path d="M17.3 5H6.7a4.7 4.7 0 0 0-4.6 5.6l.9 5A3 3 0 0 0 7.6 18l2-2h4.8l2 2a3 3 0 0 0 4.6-2.4l.9-5A4.7 4.7 0 0 0 17.3 5z" /></>,
  sliders: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2.2" /><circle cx="9" cy="17" r="2.2" /></>,
  dl: <><path d="M12 3v12m0 0 4.5-4.5M12 15 7.5 10.5" /><path d="M4 19h16" /></>,
  share: <><path d="M12 15V4m0 0L8 8m4-4 4 4" /><path d="M5 13v7h14v-7" /></>,
  eye: <><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  layers: <><path d="m12 3 9 5-9 5-9-5z" /><path d="m3 13 9 5 9-5" /></>,
  refresh: <><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 3v5h-5" /></>,
  link: <><path d="M10 14a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 10a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
}
const Ic = ({ n }) => <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">{PATHS[n]}</svg>

function Stars({ rating }) {
  const full = Math.round(Number(rating) || 0)
  return <span className="stars">{'★'.repeat(full)}{'☆'.repeat(Math.max(0, 5 - full))}</span>
}
function Wordmark() {
  return <h1 className="wordmark">LUPI<span className="grad-v">V</span><span className="grad-rest">ERSE</span></h1>
}
function Header() {
  const timer = useRef(null)
  const start = () => { clearTimeout(timer.current); timer.current = setTimeout(() => go('#/lupi-control'), 2000) }
  const stop = () => clearTimeout(timer.current)
  return (
    <header className="topbar">
      <div className="brand-wrap" role="button" tabIndex={0} aria-label="LUPIVERSE home" title="LUPIVERSE"
        onClick={() => go('#/')} onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => { if (e.key === 'Enter') go('#/') }}
        onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}>
        <span className="logo-badge glass"><img src="icons/wolf.png" alt="LUPIVERSE wolf" draggable="false" /></span>
        <span className="brand">
          <Wordmark />
          <p>GAMES&nbsp;&nbsp;•&nbsp;&nbsp;APPS&nbsp;&nbsp;•&nbsp;&nbsp;MODS</p>
        </span>
      </div>
      <div className="spacer" />
      <a className="circle-btn glass" href="#/downloads" aria-label="Downloads"><Ic n="bell" /><span className="dot" /></a>
      <a className="avatar glass" href="#/downloads" aria-label="Downloads"><img src="icons/wolf.png" alt="" /></a>
    </header>
  )
}
function BottomNav({ active }) {
  const items = [
    ['home', '#/', 'home', 'Home'], ['games', '#/games', 'game', 'Games'],
    ['search', '#/search', 'search', 'Search'], ['downloads', '#/downloads', 'dl', 'Downloads'],
  ]
  return (
    <nav className="bottom-nav glass">
      {items.map(([key, href, icon, label]) => (
        <a key={key} href={href} className={active === key ? 'active' : ''}>
          <span className="nav-icon"><Ic n={icon} /></span>{label}
          {key === 'downloads' && <span className="dot" />}
        </a>
      ))}
    </nav>
  )
}
function GameCard({ game, toast }) {
  return (
    <div className="card glass">
      <a href={`#/game/${game.slug}`}>
        <img className="cover" src={thumb(game.cover_url, 500)} alt={game.title} loading="lazy" />
        <h4>{game.title}</h4>
        <p className="size">{game.size || '—'}</p>
        <p className="rating"><span className="star">{I.star}</span> {Number(game.rating || 0).toFixed(1)}</p>
      </a>
      <button className="dl-fab glass" aria-label={`Open ${game.title}`}
        onClick={() => go(`#/game/${game.slug}`)}>{I.dl}</button>
    </div>
  )
}
function Chips({ value, onChange }) {
  return (
    <div className="chips">
      {CATEGORIES.map((c) => (
        <button key={c} className={`chip glass ${value === c ? 'active' : ''}`} onClick={() => onChange(c)}>
          {c === 'PPSSPP' ? <><Ic n="game" /> PPSSPP</> : c}
        </button>
      ))}
    </div>
  )
}
const matchesCat = (g, cat) =>
  cat === 'All' || g.category === cat || (cat === 'Games' && !['Apps', 'Mods', 'PPSSPP'].includes(g.category))

/* ---------- Home ---------- */
function Home({ games, toast }) {
  const [cat, setCat] = useState('All')
  const [q, setQ] = useState('')
  const [favs, setFavs] = useState(getFavourites())
  const featured = games.find((g) => g.featured) || games[0]
  const list = games.filter((g) => matchesCat(g, cat) &&
    (g.title + ' ' + (g.genre || '') + ' ' + g.category).toLowerCase().includes(q.toLowerCase()))
  const trending = list.filter((g) => g.slug !== featured?.slug)
  return (
    <>
      <Header />
      <div className="searchbar glass">
        <span className="s-icon"><Ic n="search" /></span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search games, apps, mods…" />
        {q
          ? <button className="filter-btn glass" aria-label="Clear search" onClick={() => setQ('')}>✕</button>
          : <button className="filter-btn glass" aria-label="Filters" onClick={() => go('#/search')}><Ic n="sliders" /></button>}
      </div>
      <Chips value={cat} onChange={setCat} />

      {featured && cat === 'All' && !q && (
        <section className="featured glass">
          <div className="cover-wrap">
            <a href={`#/game/${featured.slug}`}>
              <img className="cover" src={thumb(featured.cover_url, 900)} alt={featured.title} />
            </a>
            <span className="featured-badge">{I.spark} FEATURED</span>
            <button className={`heart-btn ${favs.includes(featured.slug) ? 'fav' : ''}`} aria-label="Favourite"
              onClick={() => setFavs(toggleFavourite(featured.slug))}>{I.heart}</button>
          </div>
          <div className="meta">
            <div className="info">
              <h2>{featured.title}</h2>
              <div className="sub">{featured.developer || 'LUPIVERSE'} • {featured.genre || featured.category}</div>
              <div className="stats-line">
                <span><span className="star">{I.star}</span> <b>{Number(featured.rating || 0).toFixed(1)}</b></span>
                <span>• {featured.size}</span><span>• {fmtCount(featured.downloads_count)}+</span>
              </div>
            </div>
            <button className="download-pill grad-btn" onClick={() => doDownload(featured, toast)}>
              Download <span className="dl-circle">{I.dl}</span>
            </button>
          </div>
        </section>
      )}

      <div className="section-head">
        <h3>{q ? 'Results' : cat === 'All' ? 'Trending Now' : cat}</h3>
        <a className="see-all" href="#/games">See All ›</a>
      </div>
      {(q || cat !== 'All' ? list : trending).length ? (
        <div className="grid">
          {(q || cat !== 'All' ? list : trending).map((g) => <GameCard key={g.slug} game={g} toast={toast} />)}
        </div>
      ) : (
        <div className="empty glass"><b>{games.length ? 'Hakuna kilichopatikana' : 'Bado hakuna games'}</b>{games.length ? 'Jaribu jina lingine, au angalia category nyingine.' : 'Games mpya zinakuja hivi karibuni. Karibu tena!'}</div>
      )}
      <p className="footer-note">LUPIVERSE • Games • Apps • Mods</p>
      <BottomNav active="home" />
    </>
  )
}

/* ---------- Games listing / Search ---------- */
function Listing({ games, toast, initialCat = 'All', searchMode = false }) {
  const [cat, setCat] = useState(initialCat)
  const [q, setQ] = useState('')
  const inputRef = useRef(null)
  useEffect(() => { if (searchMode) inputRef.current?.focus() }, [searchMode])
  const list = games.filter((g) => matchesCat(g, cat) &&
    (g.title + ' ' + (g.genre || '') + ' ' + g.category + ' ' + (g.description || ''))
      .toLowerCase().includes(q.toLowerCase()))
  return (
    <>
      <Header />
      <h2 className="page-title">{searchMode ? 'Search' : 'Games & Apps'}</h2>
      <p className="page-sub">{searchMode ? 'Tafuta game, app au mod…' : 'Chagua category, pakua moja kwa moja.'}</p>
      <div className="searchbar glass">
        <span className="s-icon"><Ic n="search" /></span>
        <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search games, apps, mods…" />
        {q && <button className="filter-btn glass" onClick={() => setQ('')} aria-label="Clear">✕</button>}
      </div>
      <Chips value={cat} onChange={setCat} />
      <div style={{ height: 16 }} />
      {list.length ? (
        <div className="grid">{list.map((g) => <GameCard key={g.slug} game={g} toast={toast} />)}</div>
      ) : (
        <div className="empty glass"><b>Hakuna matokeo</b>“{q}” haikupatikana. Jaribu jina lingine.</div>
      )}
      <BottomNav active={searchMode ? 'search' : 'games'} />
    </>
  )
}

/* ---------- Report a problem ---------- */
function ReportSheet({ game, toast, onClose }) {
  const [reason, setReason] = useState(REPORT_REASONS[0])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    const { error } = await supabase.from('reports').insert({
      game_slug: game.slug, game_title: game.title, reason, message: message.trim(),
    })
    setBusy(false)
    if (error) return toast('Report imeshindikana — jaribu tena')
    toast('Asante! Report imetumwa ✓')
    onClose()
  }
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="report-sheet glass" role="dialog" aria-label="Report a problem"
        onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grab" />
        <h3>⚑ Report a problem</h3>
        <p className="api-note">{game.title} — chagua tatizo, au andika lako chini.</p>
        <div className="report-reasons">
          {REPORT_REASONS.map((r) => (
            <button key={r} type="button" className={`cat-chip glass ${reason === r ? 'active' : ''}`}
              onClick={() => setReason(r)}>{r}</button>
          ))}
        </div>
        <textarea className="field" value={message} onChange={(e) => setMessage(e.target.value)}
          placeholder="Andika tatizo unaloona linapaswa kurekebishwa…" maxLength={1000} />
        <button type="button" className="publish-btn grad-btn" disabled={busy} onClick={submit}>
          {busy ? 'Inatuma…' : 'Tuma Report'}
        </button>
        <button type="button" className="text-btn" onClick={onClose}>Ghairi</button>
      </div>
    </div>
  )
}

/* ---------- Comments (name written once, remembered on device) ---------- */
function Comments({ game, toast }) {
  const [list, setList] = useState([])
  const [name, setName] = useState(storedCommentName())
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    let alive = true
    supabase.from('comments').select('*').eq('game_slug', game.slug)
      .order('created_at', { ascending: false }).limit(100)
      .then(({ data, error }) => {
        if (!alive) return
        if (!error && Array.isArray(data)) setList(data)
        setLoaded(true)
      }, () => alive && setLoaded(true))
    return () => { alive = false }
  }, [game.slug])
  const post = async () => {
    const cleanName = name.trim()
    const cleanBody = body.trim()
    if (!cleanName) return toast('Andika jina lako kwanza')
    if (!cleanBody) return toast('Andika comment kwanza')
    setBusy(true)
    rememberCommentName(cleanName)
    const row = { game_slug: game.slug, name: cleanName, body: cleanBody }
    const { data, error } = await supabase.from('comments').insert(row).select()
    setBusy(false)
    if (error) return toast('Comment imeshindikana — jaribu tena')
    setList((l) => [data?.[0] || { ...row, id: 'tmp-' + Date.now(), created_at: new Date().toISOString() }, ...l])
    setBody('')
    toast('Comment imechapishwa ✓')
  }
  return (
    <section className="comments glass">
      <div className="section-head sheet-head"><h3>💬 Comments ({list.length})</h3></div>
      {!storedCommentName() && (
        <input className="field" value={name} onChange={(e) => setName(e.target.value)}
          placeholder="Jina lako (mara moja tu)" maxLength={40} />
      )}
      {storedCommentName() && <p className="api-note">Una-comment kama <b>{name}</b></p>}
      <div style={{ height: 10 }} />
      <textarea className="field" value={body} onChange={(e) => setBody(e.target.value)}
        placeholder="Andika comment yako…" maxLength={1000} />
      <button type="button" className="publish-btn grad-btn" disabled={busy} onClick={post}>
        {busy ? 'Inachapisha…' : 'Post Comment'}
      </button>
      <div className="comment-list">
        {list.map((c) => (
          <div key={c.id} className="comment-row">
            <span className="comment-avatar">{(c.name || '?').slice(0, 1).toUpperCase()}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <b>{c.name}</b>
              <span className="comment-date">{c.created_at ? new Date(c.created_at).toLocaleDateString() : ''}</span>
              <p>{c.body}</p>
            </div>
          </div>
        ))}
        {loaded && !list.length && <p className="api-note">Bado hakuna comments — kuwa wa kwanza!</p>}
      </div>
    </section>
  )
}

/* ---------- Game detail ---------- */
const countedViews = new Set()
function GameDetail({ games, slug, toast, params, shareBase, reportsEnabled = true, commentsEnabled = true }) {
  const game = games.find((g) => g.slug === slug)
  const [favs, setFavs] = useState(getFavourites())
  const [showTrailer, setShowTrailer] = useState(params?.get('trailer') === '1')
  const [expanded, setExpanded] = useState(false)
  const [showReport, setShowReport] = useState(false)
  const dlList = useDownloads()
  useEffect(() => {
    if (!slug || countedViews.has(slug)) return
    countedViews.add(slug)
    try { supabase.rpc('increment_views', { p_slug: slug }).then(() => {}, () => {}) } catch {}
  }, [slug])
  if (!game) return (
    <><div className="detail-top"><a className="circle-btn glass" href="#/" aria-label="Back">{I.back}</a></div>
    <div className="empty glass"><b>Game haikupatikana</b>Rudi nyumbani uchague nyingine.</div>
    <BottomNav active="games" /></>
  )
  const shots = Array.isArray(game.screenshots) ? game.screenshots.filter(Boolean) : []
  const heroImages = [game.cover_url, ...shots].filter(Boolean)
  const related = games.filter((g) => g.slug !== slug).slice(0, 4)
  const tKind = trailerKind(game.trailer_url)
  const hasTrailer = !!tKind
  const dl = dlList.find((d) => d.id === slug)
  const dlPct = dl?.total ? Math.min(100, Math.round((dl.received / dl.total) * 100)) : null
  const share = async () => {
    try {
      const result = await shareGame(game, shareBase)
      if (result === 'copied') toast('Share link imenakiliwa ✓')
      else if (result !== 'cancelled') toast('Imeshare-iwa ✓')
    } catch { toast('Share link: ' + shareUrlFor(game, shareBase)) }
  }
  return (
    <>
      <div className="detail-top">
        <button type="button" className="circle-btn glass" aria-label="Back"
          onClick={() => (window.history.length > 1 ? window.history.back() : go('#/'))}>{I.back}</button>
        <div className="right">
          <button type="button" className="circle-btn glass" onClick={share} aria-label="Share"><Ic n="share" /></button>
          <button type="button" className="circle-btn glass" aria-label="More" onClick={() => toast('LUPIVERSE • Games, Apps, Mods')}>{I.dots}</button>
        </div>
      </div>

      {hasTrailer && showTrailer ? (
        tKind === 'youtube' ? (
          <EmbedTrailer videoId={youtubeId(game.trailer_url)} poster={game.cover_url}
            title={game.title} onClose={() => setShowTrailer(false)} />
        ) : (
          <TrailerPlayer src={game.trailer_url} poster={game.cover_url} title={game.title}
            autoPlay onClose={() => setShowTrailer(false)} />
        )
      ) : (
        <Carousel images={heroImages} alt={game.title}>
          {hasTrailer && (
            <button type="button" className="trailer-pill"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); setShowTrailer(true) }}>{I.play} Trailer</button>
          )}
        </Carousel>
      )}

      <div className="sheet-wrap">
        <section className="sheet glass">
          <h1>{game.title}</h1>
          <button type="button" className={`heart-static glass ${favs.includes(slug) ? 'fav' : ''}`} aria-label="Favourite"
            onClick={() => setFavs(toggleFavourite(slug))}>{I.heart}</button>
          <div className="stars-row">
            <Stars rating={game.rating} />
            <b>{Number(game.rating || 0).toFixed(1)}</b>
            <span className="count">({fmtCount(game.downloads_count)})</span>
          </div>

          <div className="stat-tiles">
            <div className="stat-tile"><div className="tile-icon glass"><Ic n="layers" /></div><b>{game.size || '—'}</b><span>Size</span></div>
            <div className="stat-tile"><div className="tile-icon glass"><Ic n="refresh" /></div><b>{game.version || '—'}</b><span>Version</span></div>
            <div className="stat-tile"><div className="tile-icon glass"><Ic n="dl" /></div><b title={String(game.downloads_count || 0)}>{fmtCount(game.downloads_count)}</b><span>Downloads</span></div>
            <div className="stat-tile"><div className="tile-icon glass"><Ic n="eye" /></div><b title={String(game.views_count || 0)}>{fmtCount(game.views_count)}</b><span>Views</span></div>
          </div>

          <div className="section-head sheet-head"><h3>Description</h3>
            <button type="button" className="see-all text-btn" onClick={() => setExpanded(!expanded)}>
              {expanded ? 'Show less' : 'Read more'}
            </button>
          </div>
          <p className={`desc ${expanded ? '' : 'desc-clamp'}`}>{game.description || '—'}</p>
          {shots.length > 0 && (
            <p className="shots-hint">Screenshots {shots.length} — telezesha picha juu kuona zote</p>
          )}

          {(game.instructions || '').trim() && (<>
            <h3>How to Install</h3>
            <div className="install-list">
              {game.instructions.split('\n').map((l) => l.trim()).filter(Boolean).map((line, i) => (
                <div key={i} className="install-row">
                  <span className="step-num">{i + 1}</span>
                  <span>{line.replace(/^\d+[.)]\s*/, '')}</span>
                </div>
              ))}
            </div>
          </>)}

          <button type="button" className="download-now grad-btn" onClick={() => doDownload(game, toast)}>
            <span className="dl-circle">{I.dl}</span>
            <span className="label">
              {dl?.status === 'downloading' ? `Inapakua… ${dlPct ?? ''}${dlPct != null ? '%' : ''}`
                : dl?.status === 'paused' ? 'Imesimama — endelea'
                : dl?.status === 'completed' ? 'Imepakuliwa ✓ Pakua tena'
                : 'Download Now'}
            </span>
            <span className="size">{game.size}</span>
          </button>
          <button type="button" className="share-row glass" onClick={share}>
            <Ic n="share" /> Share {game.title}
          </button>
          <p className="share-link-note">{shareUrlFor(game, shareBase)}</p>
          {reportsEnabled && (
            <button type="button" className="report-row" onClick={() => setShowReport(true)}>
              ⚑ Report a problem
            </button>
          )}
        </section>
        {commentsEnabled && <Comments game={game} toast={toast} />}
        {showReport && <ReportSheet game={game} toast={toast} onClose={() => setShowReport(false)} />}
      </div>

      <div className="section-head"><h3>Related Games</h3><a className="see-all" href="#/games">See all ›</a></div>
      <div className="related-grid">
        {related.map((g) => (
          <a key={g.slug} className="related-card glass" href={`#/game/${g.slug}`}>
            <img src={thumb(g.cover_url, 300)} alt="" loading="lazy" />
            <div>
              <h4>{g.title}</h4>
              <div className="genre">{g.genre || g.category}</div>
              <div className="rating"><span className="star">{I.star}</span> {Number(g.rating || 0).toFixed(1)}</div>
            </div>
            <span className="plus glass">{I.plus}</span>
          </a>
        ))}
      </div>
      <BottomNav active="games" />
    </>
  )
}

/* ---------- Downloads ---------- */
function DownloadRow({ item, game, toast }) {
  const pct = item.total ? Math.min(100, Math.round((item.received / item.total) * 100)) : null
  const statusText = {
    downloading: pct != null ? `Inapakua… ${pct}%` : 'Inapakua…',
    paused: item.interrupted ? 'Ilisimama — bonyeza Endelea' : 'Imesimama',
    completed: 'Imekamilika ✓',
    cancelled: 'Imefutwa',
    error: item.error || 'Imeshindikana',
    external: 'Inafunguka kwenye browser',
  }[item.status] || item.status
  return (
    <div className="dl-card glass">
      <div className="dl-main">
        <img src={thumb(item.cover_url, 300)} alt="" />
        <div className="dl-info">
          <h4>{item.title}</h4>
          <div className="dl-status">{statusText}</div>
          {item.kind === 'file' && ['downloading', 'paused'].includes(item.status) && (
            <div className="dl-bytes">
              {fmtMB(item.received)}{item.total ? ` / ${fmtMB(item.total)}` : ''}
              {item.status === 'downloading' && item.speed > 0 ? ` • ${fmtSpeed(item.speed)}` : ''}
            </div>
          )}
          {item.kind === 'external' && (
            <div className="dl-bytes">{item.size_label} • {new Date(item.updatedAt).toLocaleDateString()}</div>
          )}
          {item.status === 'completed' && (
            <div className="dl-bytes">{fmtMB(item.total || item.received)} • {new Date(item.updatedAt).toLocaleDateString()}</div>
          )}
        </div>
        <button type="button" className="dl-remove glass" aria-label={`Remove ${item.title}`}
          onClick={() => downloads.remove(item.id)}>✕</button>
      </div>
      {item.kind === 'file' && ['downloading', 'paused'].includes(item.status) && (
        <div className="dl-progress" role="progressbar" aria-valuenow={pct ?? undefined}
          aria-valuemin="0" aria-valuemax="100" aria-label="Download progress">
          <span style={{ width: pct != null ? `${pct}%` : '18%' }} className={pct == null ? 'indeterminate' : ''} />
        </div>
      )}
      <div className="dl-actions">
        {item.status === 'downloading' && (<>
          <button type="button" className="small-btn glass" onClick={() => downloads.pause(item.id)}>❚❚ Pause</button>
          <button type="button" className="small-btn danger glass" onClick={() => downloads.cancel(item.id)}>Cancel</button>
        </>)}
        {item.status === 'paused' && (<>
          <button type="button" className="small-btn grad-btn" onClick={() => downloads.resume(item.id)}>▶ Continue</button>
          <button type="button" className="small-btn danger glass" onClick={() => downloads.cancel(item.id)}>Cancel</button>
        </>)}
        {item.status === 'error' && (<>
          <button type="button" className="small-btn grad-btn" onClick={() => downloads.resume(item.id)}>↻ Jaribu tena</button>
          {item.url && <button type="button" className="small-btn glass"
            onClick={() => openInBrowser(item.url)}>Fungua browser</button>}
        </>)}
        {item.status === 'cancelled' && game && (
          <button type="button" className="small-btn grad-btn" onClick={() => doDownload(game, toast)}>Pakua tena</button>
        )}
        {item.status === 'completed' && game && (
          <button type="button" className="small-btn glass" onClick={() => doDownload(game, toast)}>Pakua tena</button>
        )}
        {item.status === 'external' && item.url && (
          <button type="button" className="small-btn grad-btn"
            onClick={() => openInBrowser(item.url)}>Fungua browser ↗</button>
        )}
        {game && item.status !== 'downloading' && (
          <a className="small-btn glass" href={`#/game/${game.slug}`}>Angalia</a>
        )}
      </div>
    </div>
  )
}

function Downloads({ games, toast }) {
  const list = useDownloads()
  const active = list.filter((d) => ['downloading', 'paused'].includes(d.status))
  const rest = list.filter((d) => !['downloading', 'paused'].includes(d.status))
  return (
    <>
      <Header />
      <h2 className="page-title">Downloads</h2>
      <p className="page-sub">Upakuaji wako — endelea, simamisha au futa.</p>
      {list.length ? (<>
        {active.length > 0 && <div className="section-head"><h3>Inaendelea</h3></div>}
        {active.map((d) => (
          <DownloadRow key={d.id} item={d} game={games.find((g) => g.slug === d.slug)} toast={toast} />
        ))}
        {rest.length > 0 && active.length > 0 && <div className="section-head"><h3>Historia</h3></div>}
        {rest.map((d) => (
          <DownloadRow key={d.id} item={d} game={games.find((g) => g.slug === d.slug)} toast={toast} />
        ))}
        <button type="button" className="text-btn" onClick={() => downloads.clearAll()}>Futa historia yote</button>
      </>) : (
        <div className="empty glass"><b>Bado hujapakua chochote</b>Nenda Home uchague game ya kwanza.<br /><br />
          <a className="see-all" href="#/">← Rudi Home</a></div>
      )}
      <BottomNav active="downloads" />
    </>
  )
}

/* ---------- Control (hidden) ---------- */
const blankForm = {
  id: null, title: '', slug: '', category: 'Games', platform: 'Android', genre: '',
  developer: '', cover_url: '', cover_name: '', screenshots: [], description: '',
  instructions: '1. Download the APK file from the link below.\n2. Open the file and allow installation from unknown sources.\n3. Install and launch the game. Enjoy!',
  version: '', size: '', rating: 4.5, direct_link: '', trailer_url: '', featured: false,
}
const slugify = (s) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

const CONTROL_EMAIL = 'admin@lupinverse.site' // internal mapping only, never shown
const USERNAME_KEY = 'lupinverse_control_username'
const storedUsername = () => {
  try { return localStorage.getItem(USERNAME_KEY) || 'admin' } catch { return 'admin' }
}

function ControlNav({ tab, setTab }) {
  const items = [
    ['games', 'game', 'Games'], ['add', 'plus', 'Add'], ['api', 'link', 'API'],
    ['settings', 'sliders', 'Settings'],
  ]
  return (
    <nav className="bottom-nav glass control-nav">
      {items.map(([key, icon, label]) => (
        <button key={key} type="button" className={tab === key ? 'active' : ''}
          onClick={() => { setTab(key); window.scrollTo(0, 0) }}>
          <span className="nav-icon"><Ic n={icon} /></span>{label}
        </button>
      ))}
      <a href="#/" aria-label="Exit control">
        <span className="nav-icon"><Ic n="home" /></span>Exit
      </a>
    </nav>
  )
}

function Control({ games, live, reload, toast, shareBase, setShareBase, reportsEnabled, commentsEnabled, setFeature }) {
  const [user, setUser] = useState(undefined) // undefined=checking
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [newUsername, setNewUsername] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [tab, setTab] = useState('games')
  const [shareInput, setShareInput] = useState('')
  const [apiKeys, setApiKeys] = useState([])
  const [apiKeysLoaded, setApiKeysLoaded] = useState(false)
  const [plainKey, setPlainKey] = useState('')
  const [reports, setReports] = useState([])
  const [modComments, setModComments] = useState([])
  const [form, setForm] = useState(blankForm)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const coverInput = useRef(null)
  const shotsInput = useRef(null)
  const trailerInput = useRef(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user || null)).catch(() => setUser(null))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => setUser(session?.user || null))
    return () => sub.subscription.unsubscribe()
  }, [])

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const totalDownloads = games.reduce((a, g) => a + (Number(g.downloads_count) || 0), 0)
  const totalViews = games.reduce((a, g) => a + (Number(g.views_count) || 0), 0)
  useEffect(() => { setShareInput(shareBase || DEFAULT_SHARE_BASE) }, [shareBase])
  const loadApiKeys = async () => {
    const { data, error } = await supabase.from('api_keys')
      .select('id,name,key_prefix,enabled,last_used_at,created_at')
      .order('created_at', { ascending: false })
    if (!error && Array.isArray(data)) setApiKeys(data)
    setApiKeysLoaded(true)
    return !error
  }
  useEffect(() => { if (user) loadApiKeys() }, [user])
  const loadModeration = async () => {
    const [r, c] = await Promise.all([
      supabase.from('reports').select('*').order('created_at', { ascending: false }).limit(100),
      supabase.from('comments').select('*').order('created_at', { ascending: false }).limit(50),
    ])
    if (!r.error && Array.isArray(r.data)) setReports(r.data)
    if (!c.error && Array.isArray(c.data)) setModComments(c.data)
  }
  useEffect(() => { if (user) loadModeration() }, [user])
  const resolveReport = async (r) => {
    const next = r.status === 'resolved' ? 'open' : 'resolved'
    const { error } = await supabase.from('reports').update({ status: next }).eq('id', r.id)
    if (error) return setMsg({ type: 'error', text: error.message })
    setReports((l) => l.map((x) => (x.id === r.id ? { ...x, status: next } : x)))
  }
  const deleteReport = async (r) => {
    const { error } = await supabase.from('reports').delete().eq('id', r.id)
    if (error) return setMsg({ type: 'error', text: error.message })
    setReports((l) => l.filter((x) => x.id !== r.id)); toast('Report imefutwa')
  }
  const deleteComment = async (c) => {
    const { error } = await supabase.from('comments').delete().eq('id', c.id)
    if (error) return setMsg({ type: 'error', text: error.message })
    setModComments((l) => l.filter((x) => x.id !== c.id)); toast('Comment imefutwa')
  }
  const toggleFeature = async (key, value, label) => {
    try {
      await saveSetting(key, value ? 'true' : 'false')
      setFeature(key, value)
      setMsg({ type: 'success', text: `${label} ${value ? 'imewashwa ✓' : 'imezimwa ✓'}` })
    } catch (e) {
      setMsg({ type: 'error', text: `Imeshindikana: ${e.message}. Hakikisha supabase/api.sql imerun-iwa.` })
    }
  }
  const createApiKey = async () => {
    setBusy(true); setMsg(null)
    const key = generateApiKey()
    const { error } = await supabase.from('api_keys').insert({
      name: 'Bot key', key_hash: await sha256Hex(key), key_prefix: key.slice(0, 12), enabled: true,
    })
    setBusy(false)
    if (error) return setMsg({ type: 'error', text: `API key imeshindikana: ${error.message}. Hakikisha supabase/api.sql imerun-iwa.` })
    setPlainKey(key); loadApiKeys()
    setMsg({ type: 'success', text: 'API key mpya imetengenezwa ✓ Inakili sasa — haitaonyeshwa tena.' })
  }
  const regenerateApiKey = async () => {
    await supabase.from('api_keys').update({ enabled: false }).eq('enabled', true)
    createApiKey()
  }
  const toggleApiKey = async (k) => {
    const { error } = await supabase.from('api_keys').update({ enabled: !k.enabled }).eq('id', k.id)
    if (error) return setMsg({ type: 'error', text: error.message })
    loadApiKeys()
  }
  const saveShare = async () => {
    setBusy(true); setMsg(null)
    try {
      const base = await saveShareBase(shareInput)
      setShareBase(base); setShareInput(base)
      setMsg({ type: 'success', text: `Share link imebadilishwa ✓ ${base}/game/<slug>` })
    } catch (e) {
      setMsg({ type: 'error', text: `Imeshindikana: ${e.message}. Hakikisha supabase/api.sql imerun-iwa.` })
    }
    setBusy(false)
  }
  const copyText = async (t, label) => {
    try { await navigator.clipboard.writeText(t); toast(`${label} imenakiliwa ✓`) }
    catch { toast(t) }
  }

  const login = async (e) => {
    e.preventDefault(); setBusy(true); setMsg(null)
    if (username.trim().toLowerCase() !== storedUsername().toLowerCase()) {
      setBusy(false)
      return setMsg({ type: 'error', text: 'Username au password si sahihi.' })
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email: CONTROL_EMAIL, password })
    setBusy(false)
    if (error) return setMsg({ type: 'error', text: 'Username au password si sahihi.' })
    const metaName = data?.user?.user_metadata?.username
    if (metaName) { try { localStorage.setItem(USERNAME_KEY, metaName) } catch {} }
    setPassword('')
  }
  const changeUsername = async () => {
    const name = newUsername.trim()
    if (name.length < 3) return setMsg({ type: 'error', text: 'Username iwe na herufi 3 au zaidi.' })
    setBusy(true); setMsg(null)
    try { localStorage.setItem(USERNAME_KEY, name) } catch {}
    try { await supabase.auth.updateUser({ data: { username: name } }) } catch {}
    setBusy(false); setNewUsername('')
    setMsg({ type: 'success', text: 'Username imebadilishwa ✓ Itumie kuingia mara ijayo.' })
  }
  const changePassword = async () => {
    if (newPassword.length < 8) return setMsg({ type: 'error', text: 'Password iwe na herufi 8 au zaidi.' })
    if (newPassword !== confirmPassword) return setMsg({ type: 'error', text: 'Password hazifanani.' })
    setBusy(true); setMsg(null)
    const { error } = await supabase.auth.updateUser({ password: newPassword })
    setBusy(false)
    if (error) return setMsg({ type: 'error', text: `Imeshindikana: ${error.message}` })
    setNewPassword(''); setConfirmPassword('')
    setMsg({ type: 'success', text: 'Password imebadilishwa ✓' })
  }
  const uploadTrailer = async (file) => {
    if (!file) return
    if (!/\.(mp4|webm|mov)$/i.test(file.name) && !file.type.startsWith('video/')) {
      return setMsg({ type: 'error', text: 'Please upload a video file or paste a direct MP4/WebM or YouTube link' })
    }
    setBusy(true); setMsg(null)
    try {
      const url = await uploadToCloudinary(file, 'video')
      set('trailer_url', url)
      toast('Trailer imepakiwa ✓')
    } catch (err) { setMsg({ type: 'error', text: err.message }) }
    setBusy(false)
  }
  const logout = async () => { await supabase.auth.signOut(); setForm(blankForm) }

  const uploadCover = async (file) => {
    if (!file) return
    setBusy(true); setMsg(null)
    try {
      const url = await uploadToCloudinary(file)
      setForm((f) => ({ ...f, cover_url: url, cover_name: file.name }))
      toast('Cover imepakiwa ✓')
    } catch (err) { setMsg({ type: 'error', text: err.message }) }
    setBusy(false)
  }
  const uploadShots = async (files) => {
    setBusy(true); setMsg(null)
    try {
      const urls = []
      for (const file of [...files].slice(0, 6)) urls.push(await uploadToCloudinary(file))
      setForm((f) => ({ ...f, screenshots: [...f.screenshots, ...urls].slice(0, 8) }))
      toast('Screenshots zimepakiwa ✓')
    } catch (err) { setMsg({ type: 'error', text: err.message }) }
    setBusy(false)
  }

  const publish = async () => {
    if (!form.title.trim()) return setMsg({ type: 'error', text: 'Game Title inahitajika.' })
    if (!form.direct_link.trim()) return setMsg({ type: 'error', text: 'Direct Download Link inahitajika.' })
    const trailerCheck = validateTrailerUrl(form.trailer_url)
    if (!trailerCheck.ok) return setMsg({ type: 'error', text: trailerCheck.error })
    setBusy(true); setMsg(null)
    const row = {
      slug: form.slug || slugify(form.title), title: form.title.trim(),
      category: form.category, platform: form.platform || 'Android',
      genre: form.genre, developer: form.developer, cover_url: form.cover_url,
      screenshots: form.screenshots, description: form.description,
      instructions: form.instructions, version: form.version, size: form.size,
      rating: Number(form.rating) || 0, direct_link: form.direct_link.trim(),
      trailer_url: trailerCheck.value, featured: !!form.featured,
    }
    const { data: sess } = await supabase.auth.getSession()
    if (!sess?.session) {
      setBusy(false)
      return setMsg({ type: 'error', text: 'Session imeisha — ingia tena kisha jaribu.' })
    }
    const q = form.id
      ? supabase.from('games').update(row).eq('id', form.id).select()
      : supabase.from('games').insert(row).select()
    const { data: saved, error } = await q
    setBusy(false)
    if (error) return setMsg({ type: 'error', text: `Publish imeshindikana: ${error.message}${error.hint ? ' — ' + error.hint : ''}` })
    if (!saved || !saved.length) return setMsg({ type: 'error', text: 'Publish imeshindikana: database haikurudisha row. Hakikisha schema.sql imerun-iwa Supabase.' })
    setMsg({ type: 'success', text: form.id ? 'Game imebadilishwa ✓' : 'Game imechapishwa LUPIVERSE ✓' })
    setForm(blankForm); reload(); setTab('games')
  }

  const edit = (g) => {
    setForm({ ...blankForm, ...g, cover_name: (g.cover_url || '').split('/').pop() || '',
      screenshots: Array.isArray(g.screenshots) ? g.screenshots : [] })
    setTab('add')
    window.scrollTo(0, 0)
  }
  const remove = async (g) => {
    if (!confirm(`Futa "${g.title}" kabisa?`)) return
    const { error } = await supabase.from('games').delete().eq('id', g.id)
    if (error) setMsg({ type: 'error', text: error.message })
    else { toast('Imefutwa'); reload() }
  }

  const linkValid = /^https?:\/\/.+\..+/.test(form.direct_link.trim())

  return (
    <>
      <div className="control-head">
        <a className="circle-btn glass" href="#/" aria-label="Back">{I.back}</a>
        <a href="#/" className="logo-badge glass" style={{ width: 48, height: 48 }}><img src="icons/wolf.png" alt="" /></a>
        <div>
          <div className="wordmark" style={{ fontSize: 17 }}>LUPI<span className="grad-v">V</span><span className="grad-rest">ERSE</span></div>
          <div style={{ color: '#5b6690', fontSize: 13.5 }}>Control</div>
        </div>
        <div className="spacer" style={{ flex: 1 }} />
        {user && <button className="small-btn glass" onClick={logout}>Logout</button>}
      </div>

      {user === undefined && <div className="empty glass" style={{ marginTop: 24 }}>Inaangalia login…</div>}

      {user === null && (
        <form className="login-card glass" onSubmit={login}>
          <h2 className="control-title" style={{ marginTop: 0 }}>Sign in</h2>
          <p className="page-sub">Ingia kuongeza games, apps na mods.</p>
          {msg && <div className={`msg ${msg.type}`}>{msg.text}</div>}
          <div className="form-section glass" style={{ marginBottom: 12 }}>
            <div className="fs-head"><label className="fs-label">Username</label></div>
            <input className="field" type="text" required value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" autoComplete="username" />
          </div>
          <div className="form-section glass" style={{ marginBottom: 16 }}>
            <div className="fs-head"><label className="fs-label">Password</label></div>
            <input className="field" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" autoComplete="current-password" />
          </div>
          <button className="publish-btn grad-btn" disabled={busy}>{busy ? 'Inaingia…' : 'Sign in ›'}</button>
        </form>
      )}

      {user && (<>
        <h2 className="control-title">
          {tab === 'games' && 'Games & Stats'}
          {tab === 'add' && (form.id ? 'Edit Game' : 'Add New Game')}
          {tab === 'api' && 'Bot API'}
          {tab === 'settings' && 'Settings'}
        </h2>
        <span className="draft-chip glass">{I.cloud} {live ? 'Live' : 'Draft'} <span className="live-dot" /></span>
        <p className="page-sub" style={{ clear: 'both' }}>
          {tab === 'games' && 'Games zote, viewers na downloads halisi.'}
          {tab === 'add' && 'Fill in the details and publish to LUPIVERSE.'}
          {tab === 'api' && 'Bot inaongeza games na zinachapishwa moja kwa moja (auto-publish).'}
          {tab === 'settings' && 'Share link, username na password.'}
        </p>
        {msg && <div className={`msg ${msg.type}`}>{msg.text}</div>}

        {tab === 'games' && (<>
        <div className="stat-cards">
          <div className="stat-card glass"><div className="tile-icon glass"><Ic n="game" /></div><b>{games.length.toLocaleString()}</b><span>Games</span></div>
          <div className="stat-card glass"><div className="tile-icon glass"><Ic n="eye" /></div><b>{totalViews.toLocaleString()}</b><span>Views halisi</span></div>
          <div className="stat-card glass"><div className="tile-icon glass"><Ic n="dl" /></div><b>{totalDownloads.toLocaleString()}</b><span>Downloads halisi</span></div>
        </div>
        <button type="button" className="publish-btn grad-btn" onClick={() => { setForm(blankForm); setTab('add') }}>
          {I.plus} Add New Game
        </button>
        <div style={{ height: 14 }} />
        <div className="section-head"><h3>Games Zilizopo ({games.length})</h3></div>
        {games.map((g) => (
          <div key={g.slug} className="control-list-row glass">
            <img src={thumb(g.cover_url, 300)} alt="" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <h4>{g.title}{g.featured ? ' ★' : ''}</h4>
              <div className="meta">{g.category} • {g.size} • 👁 {Number(g.views_count || 0).toLocaleString()} views • ↓ {Number(g.downloads_count || 0).toLocaleString()} downloads</div>
            </div>
            <button className="small-btn glass" onClick={() => edit(g)}>Edit</button>
            {g.id &&
              <button className="small-btn danger glass" onClick={() => remove(g)}>Futa</button>}
          </div>
        ))}
        <div className="section-head"><h3>⚑ Reports ({reports.filter((r) => r.status !== 'resolved').length} open)</h3></div>
        {reports.map((r) => (
          <div key={r.id} className="control-list-row glass report-mod-row">
            <div style={{ flex: 1, minWidth: 0 }}>
              <h4>{r.game_title || r.game_slug} {r.status === 'resolved' ? '✓' : ''}</h4>
              <div className="meta">{r.reason}{r.created_at ? ` • ${new Date(r.created_at).toLocaleDateString()}` : ''}</div>
              {r.message && <p className="mod-body">{r.message}</p>}
            </div>
            <button className="small-btn glass" onClick={() => resolveReport(r)}>
              {r.status === 'resolved' ? 'Reopen' : 'Resolved'}
            </button>
            <button className="small-btn danger glass" onClick={() => deleteReport(r)}>Futa</button>
          </div>
        ))}
        {!reports.length && <p className="api-note">Hakuna reports bado.</p>}
        <div className="section-head"><h3>💬 Comments za karibuni ({modComments.length})</h3></div>
        {modComments.map((c) => (
          <div key={c.id} className="control-list-row glass report-mod-row">
            <div style={{ flex: 1, minWidth: 0 }}>
              <h4>{c.name} <span className="meta">• {c.game_slug}</span></h4>
              <p className="mod-body">{c.body}</p>
            </div>
            <button className="small-btn danger glass" onClick={() => deleteComment(c)}>Futa</button>
          </div>
        ))}
        {!modComments.length && <p className="api-note">Hakuna comments bado.</p>}
        </>)}

        {tab === 'add' && (<>

        <div className="form-section glass">
          <div className="fs-head"><label className="fs-label">{I.tag} Game Title <span className="req">*</span></label><span className="hint">Required</span></div>
          <input className="field" value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Game title" />
        </div>

        <div className="form-section glass">
          <div className="fs-head"><label className="fs-label">{I.image} Cover Image</label><span className="hint">JPG, PNG • Cloudinary</span></div>
          {form.cover_url && (
            <div className="cover-preview">
              <img src={thumb(form.cover_url, 400)} alt="Cover preview" />
              <div>
                <div className="fname">{form.cover_name || 'cover.jpg'}</div>
                <div className="ready">Ready <span className="ok">{I.check}</span></div>
                <button className="change-btn glass" onClick={() => coverInput.current?.click()}>{I.upload} Change</button>
              </div>
              <button className="icon-trash glass" aria-label="Remove cover" onClick={() => setForm((f) => ({ ...f, cover_url: '', cover_name: '' }))}>{I.trash}</button>
            </div>
          )}
          <button className="drop-zone" onClick={() => coverInput.current?.click()}>
            <div className="cloud">{I.cloud}</div>
            <b>{busy ? 'Inapakia…' : 'Tap to upload new cover'}</b>
            <span>or paste URL below • Max 10 MB</span>
          </button>
          <input ref={coverInput} type="file" accept="image/*" hidden onChange={(e) => uploadCover(e.target.files[0])} />
          <div style={{ height: 10 }} />
          <input className="field" value={form.cover_url} onChange={(e) => set('cover_url', e.target.value)} placeholder="…au paste cover image URL hapa" />
        </div>

        <div className="form-section glass">
          <div className="fs-head"><label className="fs-label">{I.image} Screenshots</label><span className="hint">{form.screenshots.length} / 8</span></div>
          {form.screenshots.length > 0 && (
            <div className="shots">{form.screenshots.map((s, i) => (
              <button type="button" key={i} className="shot-thumb" aria-label={`Remove screenshot ${i + 1}`}
                onClick={() => set('screenshots', form.screenshots.filter((_, j) => j !== i))} title="Tap kufuta">
                <img src={thumb(s, 400)} alt="" />
              </button>
            ))}</div>
          )}
          <button className="drop-zone" onClick={() => shotsInput.current?.click()}>
            <div className="cloud">{I.cloud}</div><b>Tap to upload screenshots</b><span>Tap picha kufuta</span>
          </button>
          <input ref={shotsInput} type="file" accept="image/*" multiple hidden onChange={(e) => uploadShots(e.target.files)} />
        </div>

        <div className="form-section glass">
          <div className="fs-head"><label className="fs-label">{I.grid} Category</label></div>
          <div className="cat-chips">
            {FORM_CATEGORIES.map((c) => (
              <button key={c} className={`cat-chip glass ${form.category === c ? 'active' : ''}`} onClick={() => set('category', c)}>{c}</button>
            ))}
          </div>
          <div style={{ height: 12 }} />
          <div className="two-col">
            <input className="field" value={form.genre} onChange={(e) => set('genre', e.target.value)} placeholder="Genre e.g. Football" />
            <input className="field" value={form.developer} onChange={(e) => set('developer', e.target.value)} placeholder="Developer" />
          </div>
        </div>

        <div className="form-section glass">
          <div className="two-col">
            <div>
              <div className="fs-head"><label className="fs-label">{I.tag} Version</label></div>
              <input className="field" value={form.version} onChange={(e) => set('version', e.target.value)} placeholder="v2.4.1" />
            </div>
            <div>
              <div className="fs-head"><label className="fs-label">{I.layers} Size</label></div>
              <input className="field" value={form.size} onChange={(e) => set('size', e.target.value)} placeholder="1.8 GB" />
            </div>
          </div>
          <div style={{ height: 12 }} />
          <div className="fs-head"><label className="fs-label">{I.star} Rating (0–5)</label><span className="hint">{Number(form.rating).toFixed(1)}</span></div>
          <input className="field" type="number" min="0" max="5" step="0.1" value={form.rating}
            onChange={(e) => set('rating', e.target.value)} />
        </div>

        <div className="form-section glass">
          <div className="fs-head"><label className="fs-label">{I.list} Description</label><span className="hint">{form.description.length} / 500</span></div>
          <textarea className="field" maxLength={2000} value={form.description} onChange={(e) => set('description', e.target.value)}
            placeholder="Write a short, engaging description about the game…" />
        </div>

        <div className="form-section glass">
          <div className="fs-head"><label className="fs-label">{I.clip} Installation Instructions</label></div>
          <textarea className="field" value={form.instructions} onChange={(e) => set('instructions', e.target.value)} />
          <div className="hint" style={{ textAlign: 'right', marginTop: 6 }}>{form.instructions.length} / 1000</div>
        </div>

        <div className="form-section glass">
          <div className="fs-head"><label className="fs-label">{I.play} Trailer Video</label><span className="hint">Optional</span></div>
          <button type="button" className="drop-zone" onClick={() => trailerInput.current?.click()}>
            <div className="cloud">{I.upload}</div>
            <b>{busy ? 'Inapakia…' : 'Tap to upload trailer video'}</b>
            <span>Video file inacheza ndani ya LUPIVERSE</span>
          </button>
          <input ref={trailerInput} type="file" accept="video/mp4,video/webm,video/quicktime" hidden
            onChange={(e) => uploadTrailer(e.target.files[0])} />
          <div style={{ height: 10 }} />
          <input className="field" value={form.trailer_url} onChange={(e) => set('trailer_url', e.target.value)}
            placeholder="…au paste trailer link (MP4/WebM / YouTube)" />
          {form.trailer_url.trim() && !validateTrailerUrl(form.trailer_url).ok && (
            <div className="msg error" style={{ marginTop: 10, marginBottom: 0 }}>
              Please upload a video file or paste a direct MP4/WebM or YouTube link
            </div>
          )}
          {trailerKind(form.trailer_url) === 'direct' && (
            <div style={{ marginTop: 12 }}>
              <TrailerPlayer src={form.trailer_url} poster={form.cover_url} title={form.title || 'Trailer'} />
            </div>
          )}
          {trailerKind(form.trailer_url) === 'youtube' && (
            <div style={{ marginTop: 12 }}>
              <EmbedTrailer videoId={youtubeId(form.trailer_url)} poster={form.cover_url} title={form.title || 'Trailer'} />
            </div>
          )}
        </div>

        <div className="form-section glass">
          <div className="fs-head">
            <label className="fs-label">{I.link} Direct Download Link</label>
            {linkValid && <span className="valid-chip">{I.check} Valid link</span>}
          </div>
          <input className="field" value={form.direct_link} onChange={(e) => set('direct_link', e.target.value)}
            placeholder="https://…/game.apk" />
          <div className="link-note">{I.shield} Secure direct link • Supports resume &amp; speed boost</div>
        </div>

        <div className="form-section glass toggle-row">
          <div className="star-badge">{I.star}</div>
          <div><b>Featured Game</b><span>Show on Home &amp; Featured section</span></div>
          <button className={`switch ${form.featured ? 'on' : ''}`} aria-label="Featured toggle"
            onClick={() => set('featured', !form.featured)} />
        </div>

        <button className="publish-btn grad-btn" disabled={busy} onClick={publish}>
          {I.rocket} {busy ? 'Inachapisha…' : form.id ? 'Save Changes' : 'Publish Game'} ›
        </button>
        {form.id && <button className="text-btn" onClick={() => setForm(blankForm)}>← Acha kuhariri, ongeza mpya</button>}
        <p className="policy-note">By publishing, you agree to LUPIVERSE Content Policy.</p>
        </>)}

        {tab === 'api' && (<>
          <div className="form-section glass">
            <div className="fs-head"><label className="fs-label">🔑 API Key</label>
              <span className="hint">{apiKeys.filter((k) => k.enabled).length} active</span></div>
            <p className="api-note">Bot inatumia key hii kuongeza games. Game inachapishwa
              <b> moja kwa moja (auto-publish)</b> — hakuna approval. Key inaonyeshwa mara moja tu;
              database inahifadhi hash yake. Usimpe mtu usiyemwamini.</p>
            {plainKey && (
              <div className="api-key-box">
                <code>{plainKey}</code>
                <button type="button" className="small-btn grad-btn" onClick={() => copyText(plainKey, 'API key')}>Copy key</button>
              </div>
            )}
            {apiKeys.map((k) => (
              <div key={k.id} className="api-key-row">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b>{k.key_prefix}…</b>
                  <div className="meta">{k.enabled ? 'Active' : 'Disabled'}
                    {k.last_used_at ? ` • last used ${new Date(k.last_used_at).toLocaleString()}` : ' • haijatumika bado'}</div>
                </div>
                <button type="button" className={`small-btn glass ${k.enabled ? 'danger' : ''}`}
                  onClick={() => toggleApiKey(k)}>{k.enabled ? 'Disable' : 'Enable'}</button>
              </div>
            ))}
            {apiKeysLoaded && !apiKeys.length && (
              <p className="api-note">Bado hakuna key. Bonyeza “Tengeneza API Key”.
                Kama inafeli, hakikisha <code>supabase/api.sql</code> imerun-iwa Supabase.</p>
            )}
            <div className="dl-actions">
              <button type="button" className="small-btn grad-btn" disabled={busy} onClick={createApiKey}>🔑 Tengeneza API Key</button>
              {apiKeys.some((k) => k.enabled) && (
                <button type="button" className="small-btn glass" disabled={busy} onClick={regenerateApiKey}>↻ Regenerate (zima za zamani)</button>
              )}
            </div>
          </div>

          <div className="form-section glass api-docs">
            <div className="fs-head"><label className="fs-label">📘 API Docs — Bot Auto-Publish</label></div>
            <p className="api-note"><b>Endpoint (publish game):</b></p>
            <pre>{`POST ${SUPABASE_URL}/rest/v1/rpc/bot_publish_game`}</pre>
            <button type="button" className="small-btn glass" onClick={() => copyText(`${SUPABASE_URL}/rest/v1/rpc/bot_publish_game`, 'Endpoint')}>Copy endpoint</button>
            <p className="api-note"><b>Headers:</b></p>
            <pre>{`apikey: ${SUPABASE_ANON_KEY}
Authorization: Bearer ${SUPABASE_ANON_KEY}
Content-Type: application/json`}</pre>
            <p className="api-note"><b>Body (JSON):</b> <code>p_api_key</code> ni key yako ya juu.
              Lazima: <code>title</code> na <code>direct_link</code>. Nyingine ni hiari.
              Slug ikikosekana inatengenezwa kutoka title. Slug ikirudiwa, game inasasishwa (update).</p>
            <pre>{JSON.stringify({ p_api_key: 'lupi_YOUR_KEY', p_game: {
              title: 'Game Name', slug: 'game-name', category: 'Games', platform: 'Android',
              genre: 'Action', developer: 'Studio', cover_url: 'https://…/cover.jpg',
              screenshots: ['https://…/1.jpg', 'https://…/2.jpg'],
              description: 'Maelezo ya game…',
              instructions: '1. Download APK\\n2. Install\\n3. Play',
              version: 'v1.0', size: '120 MB', rating: 4.5,
              direct_link: 'https://…/game.apk',
              trailer_url: 'https://…/trailer.mp4', featured: false,
            } }, null, 2)}</pre>
            <p className="api-note"><b>Example (curl):</b></p>
            <pre>{`curl -X POST "${SUPABASE_URL}/rest/v1/rpc/bot_publish_game" \\
  -H "apikey: ${SUPABASE_ANON_KEY}" \\
  -H "Authorization: Bearer ${SUPABASE_ANON_KEY}" \\
  -H "Content-Type: application/json" \\
  -d '{"p_api_key":"lupi_YOUR_KEY","p_game":{"title":"Game Name","direct_link":"https://example.com/game.apk","cover_url":"https://example.com/cover.jpg","description":"…","category":"Games","size":"120 MB","version":"v1.0"}}'`}</pre>
            <button type="button" className="small-btn glass" onClick={() => copyText(
              `curl -X POST "${SUPABASE_URL}/rest/v1/rpc/bot_publish_game" -H "apikey: ${SUPABASE_ANON_KEY}" -H "Authorization: Bearer ${SUPABASE_ANON_KEY}" -H "Content-Type: application/json" -d '{"p_api_key":"lupi_YOUR_KEY","p_game":{"title":"Game Name","direct_link":"https://example.com/game.apk"}}'`,
              'curl example')}>Copy curl example</button>
            <p className="api-note"><b>Response (imechapishwa):</b></p>
            <pre>{`{"ok":true,"published":true,"id":"…","slug":"game-name","path":"/game/game-name"}`}</pre>
            <p className="api-note"><b>List games:</b> <code>POST /rest/v1/rpc/bot_list_games</code> na
              body <code>{'{"p_api_key":"lupi_YOUR_KEY"}'}</code> — inarudisha games, views na downloads.</p>
            <p className="api-note"><b>Fields:</b> title*, direct_link*, slug, category
              (Games/Apps/Mods/PPSSPP/…), platform, genre, developer, cover_url (image URL),
              screenshots (array ya image URLs), description, instructions, version, size,
              rating (0–5), trailer_url (MP4/WebM au YouTube link), featured (true/false).</p>
            <p className="api-note"><b>Errors:</b> <code>invalid api key</code> (key mbaya/imezimwa),
              <code> title is required</code>, <code>direct_link is required</code>.</p>
          </div>
        </>)}

        {tab === 'settings' && (<>
          <div className="form-section glass">
            <div className="fs-head"><label className="fs-label">{I.link} Share Link (base)</label>
              <span className="hint">Default: {DEFAULT_SHARE_BASE}</span></div>
            <input className="field" value={shareInput} onChange={(e) => setShareInput(e.target.value)}
              placeholder={DEFAULT_SHARE_BASE} />
            <p className="api-note">Kila game inapata link yake: <b>{cleanShareBase(shareInput)}/game/&lt;slug&gt;</b>.
              Ukibadilisha hapa, share links zote zinatumia base mpya.</p>
            <button type="button" className="small-btn grad-btn" disabled={busy} onClick={saveShare}>Hifadhi Share Link</button>
          </div>
          <div className="form-section glass toggle-row">
            <div className="star-badge">⚑</div>
            <div><b>Reports</b><span>Watumiaji wanaweza ku-report tatizo la game</span></div>
            <button className={`switch ${reportsEnabled ? 'on' : ''}`} aria-label="Reports toggle"
              onClick={() => toggleFeature('reports_enabled', !reportsEnabled, 'Reports')} />
          </div>
          <div className="form-section glass toggle-row">
            <div className="star-badge">💬</div>
            <div><b>Comments</b><span>Watumiaji wanaweza ku-comment kwenye games</span></div>
            <button className={`switch ${commentsEnabled ? 'on' : ''}`} aria-label="Comments toggle"
              onClick={() => toggleFeature('comments_enabled', !commentsEnabled, 'Comments')} />
          </div>
        <div className="section-head"><h3>Account</h3></div>
        <div className="form-section glass">
          <div className="fs-head"><label className="fs-label">Change Username</label><span className="hint">Sasa: {storedUsername()}</span></div>
          <div className="two-col">
            <input className="field" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} placeholder="Username mpya" autoComplete="username" />
            <button type="button" className="small-btn grad-btn" disabled={busy} onClick={changeUsername}>Badilisha Username</button>
          </div>
          <div style={{ height: 14 }} />
          <div className="fs-head"><label className="fs-label">Change Password</label></div>
          <input className="field" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Password mpya (herufi 8+)" autoComplete="new-password" />
          <div style={{ height: 10 }} />
          <input className="field" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Rudia password mpya" autoComplete="new-password" />
          <div style={{ height: 12 }} />
          <button type="button" className="small-btn grad-btn" disabled={busy} onClick={changePassword}>Badilisha Password</button>
        </div>

        </>)}

        {!live && <p className="policy-note">Database bado haijafikiwa — hakikisha schema.sql imerun-iwa Supabase, kisha refresh.</p>}
      </>)}
      {user
        ? <ControlNav tab={tab} setTab={setTab} />
        : <BottomNav active="home" />}
    </>
  )
}

/* ---------- Custom text-selection window (never the native menu) ---------- */
function SelectionPopup({ toast }) {
  const [sel, setSel] = useState(null) // {text, x, y}
  useEffect(() => {
    let timer
    const update = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const selection = window.getSelection()
        const text = selection?.toString() || ''
        const anchor = selection?.anchorNode
        const el = anchor?.nodeType === 1 ? anchor : anchor?.parentElement
        if (!text.trim() || !selection.rangeCount || el?.closest('input, textarea, .selection-popup')) {
          setSel(null); return
        }
        const rect = selection.getRangeAt(0).getBoundingClientRect()
        if (!rect.width && !rect.height) { setSel(null); return }
        setSel({
          text,
          x: Math.min(Math.max(rect.left + rect.width / 2, 110), window.innerWidth - 110),
          y: Math.max(rect.top - 14, 64),
        })
      }, 180)
    }
    document.addEventListener('selectionchange', update)
    const hide = () => setSel(null)
    window.addEventListener('scroll', hide, true)
    return () => {
      document.removeEventListener('selectionchange', update)
      window.removeEventListener('scroll', hide, true)
      clearTimeout(timer)
    }
  }, [])
  if (!sel) return null
  const keep = (e) => e.preventDefault() // keep selection while tapping popup
  return (
    <div className="selection-popup glass" role="menu" aria-label="Text selection"
      style={{ left: sel.x, top: sel.y }} onMouseDown={keep} onTouchStart={keep}>
      <button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(sel.text); toast('Imenakiliwa ✓') } catch {}
        window.getSelection()?.removeAllRanges(); setSel(null)
      }}>Copy</button>
      <button type="button" onClick={() => {
        const selection = window.getSelection()
        const node = selection?.anchorNode
        const el = node?.nodeType === 1 ? node : node?.parentElement
        const block = el?.closest('p, h1, h2, h3, h4, li, .desc, .sheet, .form-section') || document.body
        const range = document.createRange()
        range.selectNodeContents(block)
        selection.removeAllRanges(); selection.addRange(range)
      }}>Select All</button>
      <button type="button" onClick={() => {
        window.getSelection()?.removeAllRanges(); setSel(null)
      }}>Deselect</button>
    </div>
  )
}

/* ---------- App ---------- */
export default function App() {
  const { pathname, params } = useRoute()
  const { games, live, reload } = useGames()
  const [shareBase, setShareBase] = useState(cachedShareBase())
  const [reportsEnabled, setReportsEnabled] = useState(true)
  const [commentsEnabled, setCommentsEnabled] = useState(true)
  useEffect(() => {
    fetchAppSettings().then((cfg) => {
      setShareBase(cfg.shareBase)
      setReportsEnabled(cfg.reportsEnabled)
      setCommentsEnabled(cfg.commentsEnabled)
    })
  }, [])
  const setFeature = (key, value) => {
    if (key === 'reports_enabled') setReportsEnabled(value)
    if (key === 'comments_enabled') setCommentsEnabled(value)
  }
  const [toastText, setToastText] = useState('')
  const toastTimer = useRef(null)
  const toast = (t) => {
    setToastText(t)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToastText(''), 2600)
  }
  let page
  if (pathname === '/' || pathname === '') page = <Home games={games} toast={toast} />
  else if (pathname === '/games') page = <Listing games={games} toast={toast} initialCat={params.get('cat') || 'All'} />
  else if (pathname === '/search') page = <Listing games={games} toast={toast} searchMode />
  else if (pathname.startsWith('/game/')) page = <GameDetail games={games} slug={decodeURIComponent(pathname.slice(6))} toast={toast} params={params} shareBase={shareBase} reportsEnabled={reportsEnabled} commentsEnabled={commentsEnabled} />
  else if (pathname === '/downloads') page = <Downloads games={games} toast={toast} />
  else if (pathname === '/lupi-control') page = <Control games={games} live={live} reload={reload} toast={toast} shareBase={shareBase} setShareBase={setShareBase} reportsEnabled={reportsEnabled} commentsEnabled={commentsEnabled} setFeature={setFeature} />
  else page = <Home games={games} toast={toast} />
  return (
    <div className="app" onContextMenu={(e) => {
      if (!e.target.closest('input, textarea')) e.preventDefault()
    }}>
      {page}
      <SelectionPopup toast={toast} />
      {toastText && <div className="toast">{toastText}</div>}
    </div>
  )
}
