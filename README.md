# LUPIVERSE

**LUPIVERSE — glass-fluid games, apps & mods download website and app. Free, no ads, one-click downloads.**

LUPIVERSE is a clean, mobile-first downloads platform with a frosted-glass
(glassmorphism) fluid design. Visitors browse game/app/mod cards, open a game
page with auto-playing screenshots and a trailer, and download in one tap —
with live progress (MB / total, %, speed) and Pause / Continue. The same
codebase powers the website and the Android app (Capacitor).

- Website: https://games.lupinverse.site
- Main domain: https://lupinverse.site

## Features

- Glass-fluid home: search, category chips (All / Games / Apps / Mods / PPSSPP),
  featured card, two-column trending cards, floating glass bottom navigation
- Game page: auto-playing screenshot carousel, trailer player (direct video
  file in the built-in clean player, or a YouTube link via the official
  YouTube player), description, How to Install, related games
- Downloads: real progress with MB, %, speed, Pause / Continue / Cancel;
  if a server blocks in-app downloading, the browser opens automatically
  and the download starts there
- Share: per-game share button with a generated share image and a deep link
  (`/game/<slug>`) that opens exactly that game; the share base URL is
  editable in Control settings (default `https://games.lupinverse.site`)
- Real counters: views and downloads per game, with totals in Control
- Reports: users can report a problem (premade reasons + custom text)
- Comments: write your name once, then comment forever
- Reports and comments can each be switched ON/OFF in Control settings
- Custom glass text-selection popup (Copy / Select All / Deselect)

## Control panel

Content is managed from a hidden Control panel (no visible entry point for
visitors). From Control you can:

- Add / edit / delete games (cover and screenshot uploads via Cloudinary)
- See real views/downloads statistics per game
- Read and resolve user reports, moderate comments
- Change the share base link, toggle reports/comments
- Manage bot API keys (create / regenerate / disable)

## Bot API (auto-publish)

A bot can publish games automatically — title, description, cover image URL,
screenshots, direct download link, trailer, category, size, version and
instructions — through a Supabase RPC protected by an API key. Published
games go live immediately (no approval step). Full API documentation
(endpoint, headers, JSON example, curl example, fields and errors) is inside
Control → API. API keys are stored only as SHA-256 hashes and are shown once
at creation; never commit a real key to this repository.

## Tech stack

- **Frontend:** React 18 + Vite 5 (`web/`)
- **Backend:** Supabase (PostgreSQL, Auth, Row Level Security, RPCs)
- **Media uploads:** Cloudinary (unsigned upload preset)
- **Android app:** Capacitor (same web codebase)
- **Hosting:** static hosting with SPA fallback (`web/public/_redirects`)

## Repository layout

```
web/            Website + app frontend (React/Vite)
  src/          App source (App.jsx, lib.js, downloads.js, player.jsx, styles.css)
  public/       _redirects, manifest, service worker
  tests/        Automated button/download audits
supabase/       Database SQL
  schema.sql    Full schema (games, settings, API, reports, comments, grants)
  api.sql       v1.2 additions only (views, settings, bot API, reports, comments)
```

> Note: binary assets (icons, background/cover images, APKs, screenshots)
> are not included in this snapshot; they live with the app build. Add them
> under `web/public/` (icons, covers) and `web/src/assets/` when building
> from a full checkout.

## Setup

```bash
cd web
cp .env.example .env   # fill in your own public values
npm install
npm run dev            # local development
npm run build          # production build -> web/dist
```

### Environment variables

Public (publishable) values only — see `web/.env.example`. **Never** put
secret/service keys in the frontend or in this repository.

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase publishable (anon) key |
| `VITE_CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name |
| `VITE_CLOUDINARY_UPLOAD_PRESET` | Cloudinary unsigned upload preset |

### Database

In the Supabase dashboard open **SQL Editor → New query**, paste
`supabase/schema.sql`, and run it. It creates the tables, RLS policies,
grants and RPCs. For an existing v1 database, `supabase/api.sql` adds only
the v1.2 features. Both files are safe to re-run.

### Deployment

Build with `npm run build` and deploy `web/dist` to any static host
(Cloudflare Pages, Vercel, Netlify). Point **games.lupinverse.site** at the
deployment and keep the SPA fallback (`_redirects`) so deep links like
`/game/<slug>` open the right game. Set the four environment variables above
in the host's settings.

## License

Private project — all rights reserved.
