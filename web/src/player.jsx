import React, { useCallback, useEffect, useRef, useState } from 'react'
import { thumb } from './lib.js'

/* ---------- Screenshots carousel: auto-play, swipe/drag, dots ---------- */
export function Carousel({ images, alt = '', interval = 3000, children }) {
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const touch = useRef(null)
  const n = images.length

  useEffect(() => { setIndex(0) }, [images.join('|')])
  useEffect(() => {
    if (paused || n < 2) return
    const t = setInterval(() => setIndex((i) => (i + 1) % n), interval)
    return () => clearInterval(t)
  }, [paused, n, interval])

  const goTo = useCallback((i) => setIndex(((i % n) + n) % n), [n])

  const onDown = (e) => {
    setPaused(true)
    touch.current = { x: e.clientX, y: e.clientY, moved: false }
  }
  const onMove = (e) => {
    if (touch.current && Math.abs(e.clientX - touch.current.x) > 8) touch.current.moved = true
  }
  const onUp = (e) => {
    const t = touch.current
    touch.current = null
    setTimeout(() => setPaused(false), 2500) // resume auto-play shortly after touch
    if (!t) return
    const dx = e.clientX - t.x
    if (Math.abs(dx) > 42) goTo(index + (dx < 0 ? 1 : -1))
  }

  if (!n) return null
  return (
    <div className="carousel glass"
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="carousel-track" style={{ transform: `translateX(-${index * 100}%)` }}>
        {images.map((src, i) => (
          <img key={i} src={thumb(src, 1000)} alt={i === 0 ? alt : `${alt} screenshot ${i}`}
            draggable="false" loading={i === 0 ? 'eager' : 'lazy'} />
        ))}
      </div>
      {n > 1 && (
        <div className="carousel-dots">
          {images.map((_, i) => (
            <button key={i} type="button" aria-label={`Screenshot ${i + 1}`}
              className={i === index ? 'on' : ''}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); goTo(i) }} />
          ))}
        </div>
      )}
      {children}
    </div>
  )
}

/* ---------- Own clean trailer player (direct MP4/WebM only) ---------- */
const fmtTime = (s) => {
  if (!isFinite(s) || s < 0) s = 0
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${String(sec).padStart(2, '0')}`
}

export function TrailerPlayer({ src, poster, title, onClose, autoPlay = false }) {
  const videoRef = useRef(null)
  const wrapRef = useRef(null)
  const hideTimer = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [showUi, setShowUi] = useState(true)
  const [error, setError] = useState(false)

  const poke = useCallback(() => {
    setShowUi(true)
    clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => {
      if (!videoRef.current?.paused) setShowUi(false)
    }, 2800)
  }, [])
  useEffect(() => () => clearTimeout(hideTimer.current), [])

  const toggle = () => {
    const v = videoRef.current
    if (!v) return
    if (v.paused) v.play().catch(() => {})
    else v.pause()
    poke()
  }
  const seek = (e) => {
    const v = videoRef.current
    if (!v || !duration) return
    v.currentTime = Number(e.target.value)
    setTime(v.currentTime)
    poke()
  }
  const fullscreen = () => {
    const el = wrapRef.current
    if (!el) return
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
    else el.requestFullscreen?.().catch(() => videoRef.current?.webkitEnterFullscreen?.())
    poke()
  }

  return (
    <div ref={wrapRef} className={`trailer-player glass ${showUi ? 'ui-on' : 'ui-off'}`}
      onPointerMove={poke} onTouchStart={poke}>
      <video ref={videoRef} src={src} poster={thumb(poster, 1000)} playsInline
        autoPlay={autoPlay} muted={muted} preload="metadata"
        aria-label={`${title} trailer`}
        onClick={toggle}
        onPlay={() => { setPlaying(true); poke() }}
        onPause={() => { setPlaying(false); setShowUi(true) }}
        onTimeUpdate={(e) => setTime(e.target.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.target.duration || 0)}
        onEnded={() => { setPlaying(false); setShowUi(true) }}
        onError={() => setError(true)} />
      {error && <div className="trailer-error">Trailer haikupatikana kwa sasa</div>}
      {!playing && !error && (
        <button type="button" className="trailer-bigplay" aria-label="Play trailer" onClick={toggle}>
          <span>▶</span>
        </button>
      )}
      <div className="trailer-bar">
        <button type="button" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
          {playing ? '❚❚' : '▶'}
        </button>
        <span className="trailer-time">{fmtTime(time)} / {fmtTime(duration)}</span>
        <input type="range" aria-label="Seek" min="0" max={duration || 0} step="0.1"
          value={Math.min(time, duration || 0)} onChange={seek} />
        <button type="button" aria-label={muted ? 'Unmute' : 'Mute'}
          onClick={() => { setMuted(!muted); poke() }}>{muted ? '🔇' : '🔊'}</button>
        <button type="button" aria-label="Fullscreen" onClick={fullscreen}>⛶</button>
        {onClose && (
          <button type="button" aria-label="Close trailer" onClick={onClose}>✕</button>
        )}
      </div>
    </div>
  )
}

/* ---------- Official embedded player + our glass controls ----------
   Poster overlay first (cover art + play). After tap, the official
   IFrame Player API loads with its own controls/branding fully visible;
   our glass bar underneath supplements it (play/pause, progress, mute).
   Nothing obscures the player. No stream extraction. */
let ytApiPromise = null
function loadYtApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (!ytApiPromise) {
    ytApiPromise = new Promise((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady
      window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT) }
      const tag = document.createElement('script')
      tag.src = 'https://www.youtube.com/iframe_api'
      tag.onerror = reject
      document.head.appendChild(tag)
      setTimeout(() => (window.YT?.Player ? resolve(window.YT) : reject(new Error('api timeout'))), 6000)
    })
  }
  return ytApiPromise
}

export function EmbedTrailer({ videoId, poster, title, onClose }) {
  const [loaded, setLoaded] = useState(false)
  const [fallback, setFallback] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const mountRef = useRef(null)
  const playerRef = useRef(null)

  useEffect(() => {
    if (!loaded || fallback) return
    let cancelled = false
    let poll = null
    loadYtApi().then((YT) => {
      if (cancelled || !mountRef.current) return
      playerRef.current = new YT.Player(mountRef.current, {
        videoId,
        playerVars: { autoplay: 1, rel: 0, playsinline: 1 },
        events: {
          onReady: (e) => {
            setDuration(e.target.getDuration() || 0)
            poll = setInterval(() => {
              try {
                setTime(playerRef.current?.getCurrentTime() || 0)
                const d = playerRef.current?.getDuration()
                if (d) setDuration(d)
              } catch { /* player gone */ }
            }, 500)
          },
          onStateChange: (e) => setPlaying(e.data === YT.PlayerState.PLAYING),
          onError: () => { if (!cancelled) setFallback(true) },
        },
      })
    }).catch(() => { if (!cancelled) setFallback(true) })
    return () => {
      cancelled = true
      if (poll) clearInterval(poll)
      try { playerRef.current?.destroy() } catch { /* ignore */ }
      playerRef.current = null
    }
  }, [loaded, fallback, videoId])

  const toggle = () => {
    const p = playerRef.current
    if (!p) return
    if (playing) p.pauseVideo(); else p.playVideo()
  }
  const toggleMute = () => {
    const p = playerRef.current
    if (!p) return
    if (muted) p.unMute(); else p.mute()
    setMuted(!muted)
  }
  const pct = duration ? Math.min(100, (time / duration) * 100) : 0

  return (
    <div className="embed-wrap glass">
      <div className="trailer-player embed-player">
        {fallback ? (
          <iframe className="trailer-embed" title={`${title} trailer`}
            src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0`}
            allow="accelerometer; autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        ) : loaded ? (
          <div ref={mountRef} className="trailer-embed-mount" />
        ) : (
          <>
            <img className="trailer-poster" src={thumb(poster, 1000)} alt={`${title} trailer`} />
            <button type="button" className="trailer-bigplay" aria-label="Play trailer"
              onClick={() => setLoaded(true)}>
              <span>▶</span>
            </button>
          </>
        )}
        {onClose && (
          <button type="button" className="trailer-close glass" aria-label="Close trailer" onClick={onClose}>✕</button>
        )}
      </div>
      {loaded && !fallback && (
        <div className="embed-controls">
          <button type="button" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
            {playing ? '❚❚' : '▶'}
          </button>
          <span className="embed-time">{fmtTime(time)} / {fmtTime(duration)}</span>
          <div className="embed-progress" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
          <button type="button" aria-label={muted ? 'Unmute' : 'Mute'} onClick={toggleMute}>
            {muted ? '🔇' : '🔊'}
          </button>
        </div>
      )}
    </div>
  )
}
