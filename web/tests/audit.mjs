// LUPIVERSE v1.2 button audit + screenshots (headless Chromium via playwright-core).
// Usage: npm run build && node tests/audit.mjs
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const dist = path.join(here, '..', 'dist')
const shotsDir = path.join(here, '..', '..', 'screenshots')
fs.mkdirSync(shotsDir, { recursive: true })
fs.copyFileSync(path.join(here, 'fixtures', 'trailer.mp4'), path.join(dist, 'trailer.mp4'))

let chromium
try { ({ chromium } = await import('playwright-core')) } catch {
  const npx = path.join(os.homedir(), '.npm', '_npx')
  const dir = fs.readdirSync(npx).find((d) =>
    fs.existsSync(path.join(npx, d, 'node_modules', 'playwright-core', 'index.mjs')))
  ;({ chromium } = await import(path.join(npx, dir, 'node_modules', 'playwright-core', 'index.mjs')))
}
const server = http.createServer((req, res) => { res.writeHead(404); res.end() })
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = 'file://' + dist
console.log('serving', origin)

let pass = 0, fail = 0
const failures = []
async function check(name, fn) {
  try { await fn(); pass++; console.log('  ✓', name) }
  catch (e) { fail++; failures.push(name); console.log('  ✗', name, '—', String(e.message).split('\n')[0]) }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg || 'assert') }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await chromium.launch({
  executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
  args: ['--no-sandbox', '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required'],
})
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {})
const page = await ctx.newPage()
page.setDefaultTimeout(7000)
const popups = []
page.on('popup', async (p) => { popups.push(p.url()); await p.close().catch(() => {}) })
page.on('dialog', (d) => d.accept())

const G = (slug, title, extra = {}) => ({
  id: 'id-' + slug, slug, title, category: 'Games', platform: 'Android', genre: 'Action',
  developer: 'LUPIVERSE', cover_url: 'covers/ppsspp.jpg', screenshots: [],
  description: `${title} — maelezo marefu ya game hii kwa ajili ya kuchagua maneno na kusoma. ` +
    'Ina levels nyingi, graphics nzuri na inacheza vizuri kwenye simu za kawaida kabisa.',
  instructions: '1. Download the APK file.\n2. Open the file and install.\n3. Launch and play.',
  version: 'v1.0', size: '120 MB', rating: 4.6, downloads_count: 100, views_count: 250,
  direct_link: 'https://files.test/' + slug + '.apk', trailer_url: '', featured: false, ...extra,
})
let gamesRows = [
  G('zanzibar-legends', 'Zanzibar Legends', {
    featured: true, genre: 'Adventure', size: '480 MB', downloads_count: 1234, views_count: 5678,
    direct_link: 'https://gofile.io/d/TESTPAGE', trailer_url: 'trailer.mp4',
    screenshots: ['og-image.png', 'covers/ppsspp.jpg', 'og-image.png'],
  }),
  G('dar-drift-kings', 'Dar Drift Kings', { genre: 'Racing', direct_link: '', downloads_count: 300, views_count: 900 }),
  G('bongo-stars-24', 'Bongo Stars 24', { genre: 'Sports', category: 'Mods' }),
  G('ppsspp-emulator', 'PPSSPP - Emulator', { category: 'PPSSPP', genre: 'Emulator', size: '23 MB', direct_link: 'https://www.ppsspp.org/download/' }),
  G('photo-editor-pro', 'Photo Editor Pro', { category: 'Apps', genre: 'Tools' }),
  G('mtaani-puzzle', 'Mtaani Puzzle', { genre: 'Puzzle' }),
]
let deleteCalled = false
let viewsRpc = 0
let apiKeysRows = []
let settingsValue = 'https://games.lupinverse.site'
let reportsEnabled = true
let commentsEnabled = true
let reportsRows = [{ id: 'rep-1', game_slug: 'dar-drift-kings', game_title: 'Dar Drift Kings',
  reason: 'Game hai-install', message: 'Inafeli ku-install kwenye simu yangu', status: 'open',
  created_at: new Date().toISOString() }]
let commentsRows = [{ id: 'com-1', game_slug: 'zanzibar-legends', name: 'Amina',
  body: 'Game nzuri sana!', created_at: new Date().toISOString() }]
const jwt = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url') + '.' +
  Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, sub: 'u1', role: 'authenticated' })).toString('base64url') + '.sig'
const fakeUser = { id: 'u1', aud: 'authenticated', role: 'authenticated', email: 'x@lupinverse.site', user_metadata: {}, app_metadata: {} }
await page.route('**://*.supabase.co/**', async (route) => {
  const req = route.request(); const u = req.url()
  const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  if (u.includes('/auth/v1/token')) {
    const body = JSON.parse(req.postData() || '{}')
    if (body.password === 'wrong-password') return json(400, { error: 'invalid_grant', error_description: 'Invalid login credentials' })
    return json(200, { access_token: jwt, token_type: 'bearer', expires_in: 3600, refresh_token: 'r1', user: fakeUser })
  }
  if (u.includes('/auth/v1/user')) return json(200, fakeUser)
  if (u.includes('/rest/v1/rpc/increment_views')) { viewsRpc++; return route.fulfill({ status: 204, body: '' }) }
  if (u.includes('/rest/v1/rpc/')) return route.fulfill({ status: 204, body: '' })
  if (u.includes('/rest/v1/settings')) {
    if (req.method() === 'GET') return json(200, [
      { key: 'share_base_url', value: settingsValue },
      { key: 'reports_enabled', value: String(reportsEnabled) },
      { key: 'comments_enabled', value: String(commentsEnabled) },
    ])
    const body = JSON.parse(req.postData() || '{}')
    if (body.key === 'share_base_url') settingsValue = body.value
    if (body.key === 'reports_enabled') reportsEnabled = body.value !== 'false'
    if (body.key === 'comments_enabled') commentsEnabled = body.value !== 'false'
    return json(201, [body])
  }
  if (u.includes('/rest/v1/reports')) {
    if (req.method() === 'GET') return json(200, reportsRows)
    if (req.method() === 'POST') {
      const body = JSON.parse(req.postData() || '{}')
      reportsRows.unshift({ id: 'rep-' + Date.now(), status: 'open', created_at: new Date().toISOString(), ...body })
      return json(201, [])
    }
    if (req.method() === 'PATCH') {
      const body = JSON.parse(req.postData() || '{}')
      reportsRows = reportsRows.map((r) => ({ ...r, status: body.status ?? r.status }))
      return route.fulfill({ status: 204, body: '' })
    }
    if (req.method() === 'DELETE') { reportsRows = []; return route.fulfill({ status: 204, body: '' }) }
  }
  if (u.includes('/rest/v1/comments')) {
    if (req.method() === 'GET') return json(200, commentsRows)
    if (req.method() === 'POST') {
      const body = JSON.parse(req.postData() || '{}')
      const row = { id: 'com-' + Date.now(), created_at: new Date().toISOString(), ...body }
      commentsRows.unshift(row)
      return json(201, [row])
    }
    if (req.method() === 'DELETE') { commentsRows = commentsRows.slice(1); return route.fulfill({ status: 204, body: '' }) }
  }
  if (u.includes('/rest/v1/api_keys')) {
    if (req.method() === 'GET') return json(200, apiKeysRows)
    if (req.method() === 'POST') {
      const body = JSON.parse(req.postData() || '{}')
      apiKeysRows.unshift({ id: 'key-' + apiKeysRows.length, name: body.name, key_prefix: body.key_prefix,
        enabled: true, last_used_at: null, created_at: new Date().toISOString() })
      return json(201, [])
    }
    if (req.method() === 'PATCH') {
      const body = JSON.parse(req.postData() || '{}')
      apiKeysRows = apiKeysRows.map((k) => ({ ...k, enabled: body.enabled ?? k.enabled }))
      return route.fulfill({ status: 204, body: '' })
    }
    return json(200, [])
  }
  if (u.includes('/rest/v1/games')) {
    if (req.method() === 'DELETE') { deleteCalled = true; return route.fulfill({ status: 204, body: '' }) }
    if (req.method() === 'GET') return json(200, gamesRows)
    return json(201, [{ id: 'new-game-id' }])
  }
  return json(200, {})
})
await page.route('**://api.cloudinary.com/**', (route) =>
  route.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ secure_url: 'https://res.cloudinary.com/ggbxh9lq/image/upload/v1/test-cover.jpg' }) }))
await page.route(/gofile\.io|ppsspp\.org|res\.cloudinary\.com|slow\.test|youtube\.com|youtube-nocookie\.com|ytimg\.com|files\.test/, (route) => route.abort())

const hash = () => page.evaluate(() => location.hash)
const gotoHash = async (h) => { await page.evaluate((x) => { location.hash = x }, h); await sleep(350) }

await page.goto(origin + '/index.html#/', { waitUntil: 'load' })
await sleep(700)

console.log('HOME')
await page.screenshot({ path: path.join(shotsDir, 'v3-home.png') })
await check('home renders featured + cards', async () => {
  assert(await page.locator('.featured').count() === 1)
  assert(await page.locator('.card').count() >= 4)
})
await check('no banned visible words on home', async () => {
  const text = (await page.locator('body').innerText()).toLowerCase()
  for (const w of ['admin', 'mcl', 'micknella', 'youtube', 'msl']) assert(!text.includes(w), w)
})
for (const cat of ['Games', 'Apps', 'Mods', 'PPSSPP', 'All']) {
  await check(`chip ${cat}`, async () => {
    await page.locator('.chip', { hasText: cat }).first().click(); await sleep(250)
    assert(await page.locator('.chip.active').innerText().then((t) => t.includes(cat)))
  })
}
await check('home search filters + clear button', async () => {
  await page.locator('.searchbar input').fill('zanzibar'); await sleep(300)
  assert((await page.locator('.card').count()) === 1)
  await page.getByLabel('Clear search').click(); await sleep(250)
  assert((await page.locator('.card').count()) >= 4)
})
await check('filter button opens search page', async () => {
  await page.getByLabel('Filters').click(); await sleep(350)
  assert((await hash()) === '#/search')
  await gotoHash('#/')
})
await check('featured heart toggles favourite', async () => {
  const heart = page.locator('.heart-btn')
  await heart.click(); await sleep(200)
  assert(await heart.evaluate((el) => el.classList.contains('fav')))
  await heart.click(); await sleep(200)
  assert(!(await heart.evaluate((el) => el.classList.contains('fav'))))
})
await check('card down-arrow opens game details (not download)', async () => {
  const before = popups.length
  await page.getByLabel('Open Dar Drift Kings').click(); await sleep(500)
  assert((await hash()) === '#/game/dar-drift-kings', await hash())
  assert(popups.length === before, 'must not download')
  await gotoHash('#/')
})
await check('featured download opens external page + records browser item', async () => {
  const before = popups.length
  await page.locator('.download-pill').click(); await sleep(700)
  assert(popups.length > before, 'no popup')
  const item = await page.evaluate(() => window.__lupinverseDownloads.get('zanzibar-legends'))
  assert(item?.kind === 'external' && item?.status === 'external')
})
await check('See All opens games listing', async () => {
  await page.locator('.see-all', { hasText: 'See All' }).click(); await sleep(350)
  assert((await hash()) === '#/games')
})
await check('listing search + clear', async () => {
  await page.locator('.searchbar input').fill('bongo'); await sleep(300)
  assert((await page.locator('.card').count()) === 1)
  await page.getByLabel('Clear').click(); await sleep(250)
  assert((await page.locator('.card').count()) >= 4)
})
for (const [label, h] of [['Search', '#/search'], ['Downloads', '#/downloads'], ['Games', '#/games'], ['Home', '#/']]) {
  await check(`bottom nav ${label}`, async () => {
    await page.locator('.bottom-nav a', { hasText: label }).click(); await sleep(350)
    assert((await hash()) === h, await hash())
  })
}
await check('bell + avatar open downloads', async () => {
  await page.locator('.topbar .circle-btn').click(); await sleep(350)
  assert((await hash()) === '#/downloads'); await gotoHash('#/')
  await page.locator('.avatar').click(); await sleep(350)
  assert((await hash()) === '#/downloads'); await gotoHash('#/')
})
await check('brand click goes home', async () => {
  await gotoHash('#/games')
  await page.locator('.brand-wrap').click(); await sleep(350)
  assert((await hash()) === '#/')
})

console.log('GAME')
await gotoHash('#/')
await check('featured cover opens game page + views counted', async () => {
  await page.locator('.featured .cover-wrap a').click(); await sleep(600)
  assert((await hash()) === '#/game/zanzibar-legends')
  assert(viewsRpc >= 1, 'increment_views not called')
})
await page.screenshot({ path: path.join(shotsDir, 'v3-game.png') })
await check('game page real views/downloads, no hardcoded install words', async () => {
  const text = await page.locator('body').innerText()
  assert(text.includes('Views') && text.includes('Downloads'))
  for (const w of ['1.09 GB', 'Install & Open', 'Allow install from browser', 'Play Mtaani', 'Create your squad', 'Wi-Fi recommended'])
    assert(!text.includes(w), w)
  assert(text.includes('Download the APK file.'), 'instructions from game data')
  assert(text.includes('https://games.lupinverse.site/game/zanzibar-legends'), 'share deep link')
})
await check('carousel dots + auto-play + swipe', async () => {
  assert((await page.locator('.carousel-dots button').count()) === 4)
  await page.locator('.carousel-dots button').nth(2).click(); await sleep(600)
  let t = await page.locator('.carousel-track').evaluate((el) => el.style.transform)
  assert(t.includes('-200%'), t)
  await page.mouse.move(10, 820); await sleep(3400)
  t = await page.locator('.carousel-track').evaluate((el) => el.style.transform)
  assert(!t.includes('-200%'), 'did not auto-advance: ' + t)
  const box = await page.locator('.carousel').boundingBox()
  const before = t
  await page.mouse.move(box.x + box.width - 40, box.y + 80)
  await page.mouse.down(); await page.mouse.move(box.x + 40, box.y + 80, { steps: 8 }); await page.mouse.up()
  await sleep(600)
  const after = await page.locator('.carousel-track').evaluate((el) => el.style.transform)
  assert(before !== after, `${before} -> ${after}`)
})
await check('heart + read more toggle', async () => {
  const h = page.locator('.heart-static'); await h.click(); await sleep(200)
  assert(await h.evaluate((el) => el.classList.contains('fav')))
  await h.click(); await sleep(150)
  await page.locator('button', { hasText: 'Read more' }).click(); await sleep(200)
  assert(await page.locator('button', { hasText: 'Show less' }).count() === 1)
  await page.locator('button', { hasText: 'Show less' }).click(); await sleep(150)
})
await check('share button copies deep link with slug', async () => {
  await page.evaluate(() => { try { delete navigator.share } catch {} })
  await page.getByLabel('Share', { exact: true }).click(); await sleep(900)
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '')
  const toast = await page.locator('.toast').innerText().catch(() => '')
  assert(clip.includes('games.lupinverse.site/game/zanzibar-legends') || toast.length > 0,
    'clip=' + clip + ' toast=' + toast)
})
await page.evaluate(() => window.scrollTo(0, 700)); await sleep(400)
await page.screenshot({ path: path.join(shotsDir, 'v3-game-share.png') })
await page.evaluate(() => window.scrollTo(0, 0)); await sleep(300)
await check('report button: premade reason + custom text submits', async () => {
  await page.locator('button', { hasText: 'Report a problem' }).click(); await sleep(500)
  assert((await page.locator('.report-sheet').count()) === 1)
  await page.locator('.report-reasons button', { hasText: 'Version si sahihi' }).click(); await sleep(200)
  await page.locator('.report-sheet textarea').fill('Version ni ya zamani, tafadhali update')
  await page.screenshot({ path: path.join(shotsDir, 'v3-report.png') })
  await page.locator('button', { hasText: 'Tuma Report' }).click(); await sleep(700)
  assert((await page.locator('.report-sheet').count()) === 0)
  assert(reportsRows[0].reason === 'Version si sahihi' && reportsRows[0].message.includes('update'),
    JSON.stringify(reportsRows[0]))
})
await check('comments: name once, then comment forever', async () => {
  await page.evaluate(() => document.querySelector('.comments')?.scrollIntoView()); await sleep(400)
  assert((await page.locator('body').innerText()).includes('Amina'))
  await page.locator('input[placeholder="Jina lako (mara moja tu)"]').fill('Juma')
  await page.locator('.comments textarea').fill('Nimeipenda hii game!')
  await page.locator('button', { hasText: 'Post Comment' }).click(); await sleep(800)
  assert((await page.locator('body').innerText()).includes('Nimeipenda hii game!'))
  assert((await page.locator('input[placeholder="Jina lako (mara moja tu)"]').count()) === 0, 'name asked again')
  assert((await page.locator('body').innerText()).includes('Una-comment kama'))
  await page.screenshot({ path: path.join(shotsDir, 'v3-comments.png') })
  await page.evaluate(() => window.scrollTo(0, 0)); await sleep(300)
})
await check('custom selection popup: Copy / Select All / Deselect', async () => {
  await page.evaluate(() => {
    const el = document.querySelector('.desc')
    const range = document.createRange()
    range.setStart(el.firstChild, 0); range.setEnd(el.firstChild, 20)
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range)
  })
  await page.waitForSelector('.selection-popup', { timeout: 4000 })
  const labels = await page.locator('.selection-popup button').allInnerTexts()
  assert(labels.join('|') === 'Copy|Select All|Deselect', labels.join('|'))
  await page.locator('.selection-popup button', { hasText: 'Select All' }).click(); await sleep(500)
  const len = await page.evaluate(() => window.getSelection().toString().length)
  assert(len > 20, 'select all len ' + len)
  await page.waitForSelector('.selection-popup', { timeout: 4000 })
  await page.locator('.selection-popup button', { hasText: 'Deselect' }).click(); await sleep(400)
  assert((await page.locator('.selection-popup').count()) === 0)
})
await check('more button shows toast', async () => {
  await page.getByLabel('More').click(); await sleep(300)
  assert((await page.locator('.toast').innerText()).includes('LUPIVERSE'))
})
await check('trailer own player play/pause/seek/mute/fullscreen/close', async () => {
  await page.locator('.trailer-pill').click(); await sleep(800)
  assert((await page.locator('.trailer-player video').count()) === 1)
  assert((await page.locator('iframe').count()) === 0)
  await page.waitForFunction(() => document.querySelector('.trailer-player video')?.readyState >= 2, null, { timeout: 15000 })
  const big = page.locator('.trailer-bigplay')
  if (await big.count()) await big.click()
  await sleep(1200)
  const st = await page.evaluate(() => { const v = document.querySelector('.trailer-player video'); return { paused: v.paused, t: v.currentTime } })
  assert(!st.paused && st.t > 0.3, JSON.stringify(st))
  await page.mouse.move(195, 200); await sleep(300)
  await page.screenshot({ path: path.join(shotsDir, 'v3-trailer.png') })
  await page.getByLabel('Pause').click(); await sleep(300)
  assert(await page.evaluate(() => document.querySelector('.trailer-player video').paused))
  const range = page.getByLabel('Seek'); await range.focus()
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight')
  await sleep(300)
  assert(await page.evaluate(() => document.querySelector('.trailer-player video').currentTime) > 0.5)
  await page.getByLabel('Mute').click(); await sleep(200)
  assert(await page.evaluate(() => document.querySelector('.trailer-player video').muted))
  await page.getByLabel('Unmute').click(); await sleep(150)
  await page.getByLabel('Fullscreen').click(); await sleep(600)
  assert(await page.evaluate(() => !!document.fullscreenElement))
  await page.evaluate(() => document.exitFullscreen()); await sleep(300)
  await page.mouse.move(195, 200); await sleep(200)
  await page.getByLabel('Close trailer').click(); await sleep(400)
  assert((await page.locator('.carousel').count()) === 1)
})
await check('Download Now (external link) opens browser', async () => {
  const before = popups.length
  await page.locator('.download-now').click(); await sleep(700)
  assert(popups.length > before)
})
await check('related card + back button', async () => {
  await page.locator('.related-card').first().click(); await sleep(450)
  assert((await hash()).startsWith('#/game/') && (await hash()) !== '#/game/zanzibar-legends', await hash())
  await page.getByLabel('Back').click(); await sleep(450)
  assert((await hash()) === '#/game/zanzibar-legends', await hash())
})

console.log('DOWNLOADS')
await page.evaluate(() => {
  const TOTAL = 24 * 1024 * 1024
  const origFetch = window.fetch.bind(window)
  window.fetch = (url, opts = {}) => {
    if (!String(url).includes('slow.test')) return origFetch(url, opts)
    let start = 0
    const m = /bytes=(\d+)-/.exec(opts.headers?.Range || '')
    if (m) start = Number(m[1])
    const signal = opts.signal
    const body = new ReadableStream({
      async pull(controller) {
        if (signal?.aborted) { controller.error(new DOMException('aborted', 'AbortError')); return }
        if (start >= TOTAL) { controller.close(); return }
        await new Promise((r) => setTimeout(r, 100))
        const n = Math.min(192 * 1024, TOTAL - start)
        controller.enqueue(new Uint8Array(n).fill(7)); start += n
      },
    })
    const headers = new Headers({ 'content-length': String(TOTAL - start), 'content-type': 'application/octet-stream' })
    if (m) { headers.set('content-range', `bytes ${start}-${TOTAL - 1}/${TOTAL}`); return Promise.resolve(new Response(body, { status: 206, headers })) }
    return Promise.resolve(new Response(body, { status: 200, headers }))
  }
})
await page.evaluate(() => {
  const dm = window.__lupinverseDownloads
  dm.recordExternal({ slug: 'ppsspp-emulator', title: 'PPSSPP - Emulator', cover_url: 'covers/ppsspp.jpg', size: '23 MB', direct_link: 'https://www.ppsspp.org/download/' })
  dm.items.set('dar-drift-kings', { id: 'dar-drift-kings', slug: 'dar-drift-kings', title: 'Dar Drift Kings',
    cover_url: 'covers/ppsspp.jpg', size_label: '245 MB', url: 'https://slow.test/x.apk', kind: 'file',
    status: 'completed', received: 245 * 1024 * 1024, total: 245 * 1024 * 1024, speed: 0, filename: 'x.apk',
    error: '', createdAt: Date.now() - 86400000, updatedAt: Date.now() - 3600000 })
  dm._emit(true)
  dm.start({ slug: 'zanzibar-legends', title: 'Zanzibar Legends', cover_url: 'covers/ppsspp.jpg',
    size: '24 MB', direct_link: 'https://slow.test/slow-test.apk' })
})
await gotoHash('#/downloads')
await check('downloads live progress MB/total + %', async () => {
  await page.waitForFunction(() => /Inapakua… \d+%/.test(document.body.innerText), null, { timeout: 10000 })
  await page.waitForFunction(() => {
    const m = /([\d.]+) MB \/ 24\.0 MB/.exec(document.body.innerText)
    return m && Number(m[1]) > 6
  }, null, { timeout: 15000 })
  assert((await page.locator('.dl-progress').count()) >= 1)
})
await page.screenshot({ path: path.join(shotsDir, 'v3-downloads.png') })
await check('pause / continue / cancel', async () => {
  await page.locator('button', { hasText: 'Pause' }).click(); await sleep(400)
  const a = await page.evaluate(() => window.__lupinverseDownloads.get('zanzibar-legends').received)
  await sleep(700)
  const b = await page.evaluate(() => window.__lupinverseDownloads.get('zanzibar-legends').received)
  assert(a === b && a > 0, `${a} -> ${b}`)
  await page.locator('button', { hasText: 'Continue' }).click(); await sleep(1200)
  const after = await page.evaluate(() => window.__lupinverseDownloads.get('zanzibar-legends').received)
  assert(after > b, `${b} -> ${after}`)
  await page.locator('button', { hasText: 'Cancel' }).first().click(); await sleep(400)
  const item = await page.evaluate(() => window.__lupinverseDownloads.get('zanzibar-legends'))
  assert(item.status === 'cancelled' && item.received === 0)
})
await check('blocked in-app download auto-opens browser, no error text', async () => {
  const before = popups.length
  await page.evaluate(() => {
    window.__lupinverseDownloads.start({ slug: 'blocked-game', title: 'Blocked Game',
      cover_url: 'covers/ppsspp.jpg', size: '10 MB', direct_link: 'https://files.test/blocked.apk' })
  })
  await sleep(1200)
  const item = await page.evaluate(() => window.__lupinverseDownloads.get('blocked-game'))
  assert(item.status === 'external' && item.error === '', JSON.stringify(item))
  assert(popups.length > before, 'browser did not auto-open')
  assert(!(await page.locator('body').innerText()).includes('hairuhusu'))
})
await check('external row browser, remove, clear history', async () => {
  const before = popups.length
  await page.locator('button', { hasText: 'Fungua browser' }).first().click(); await sleep(700)
  assert(popups.length > before)
  await page.getByLabel('Remove Dar Drift Kings').click(); await sleep(300)
  assert(!(await page.locator('body').innerText()).includes('Dar Drift Kings'))
  await page.locator('button', { hasText: 'Futa historia yote' }).click(); await sleep(300)
  assert((await page.locator('body').innerText()).includes('Bado hujapakua'))
  await page.locator('a', { hasText: 'Rudi Home' }).click(); await sleep(350)
  assert((await hash()) === '#/')
})

console.log('CONTROL')
await check('long-press logo opens control sign-in, no banned words', async () => {
  const box = await page.locator('.brand-wrap').boundingBox()
  await page.mouse.move(box.x + 30, box.y + 24)
  await page.mouse.down(); await sleep(2300); await page.mouse.up(); await sleep(600)
  assert((await hash()) === '#/lupi-control', await hash())
  assert((await page.locator('body').innerText()).includes('Sign in'))
  assert(!(await page.locator('body').innerText()).toLowerCase().includes('admin'))
})
await check('wrong username / wrong password rejected', async () => {
  await page.locator('input[placeholder="Username"]').fill('nobody')
  await page.locator('input[type="password"]').fill('whatever123')
  await page.locator('button', { hasText: 'Sign in' }).click(); await sleep(500)
  assert((await page.locator('.msg.error').innerText()).includes('si sahihi'))
  await page.locator('input[placeholder="Username"]').fill('admin')
  await page.locator('input[type="password"]').fill('wrong-password')
  await page.locator('button', { hasText: 'Sign in' }).click(); await sleep(700)
  assert((await page.locator('.msg.error').innerText()).includes('si sahihi'))
})
await check('sign-in lands Games tab, control nav, exact stats', async () => {
  await page.locator('input[type="password"]').fill('correct-password')
  await page.locator('button', { hasText: 'Sign in' }).click(); await sleep(900)
  const text = await page.locator('body').innerText()
  assert(text.includes('Games & Stats'), text.slice(0, 200))
  assert(text.includes('5,678'), 'exact views in list')
  assert(text.includes('Views halisi') && text.includes('Downloads halisi'))
  const nav = await page.locator('.control-nav').innerText()
  for (const t of ['Games', 'Add', 'API', 'Settings', 'Exit']) assert(nav.includes(t), t)
  assert(!nav.includes('Search'), 'normal nav must be replaced')
})
await page.screenshot({ path: path.join(shotsDir, 'v3-control-games.png') })
await page.screenshot({ path: path.join(shotsDir, 'v3-stats.png') })
await check('control reports list: resolve + delete, comment delete', async () => {
  await page.evaluate(() => {
    [...document.querySelectorAll('h3')].find((h) => h.innerText.includes('Reports'))?.scrollIntoView()
  }); await sleep(400)
  let text = await page.locator('body').innerText()
  assert(text.includes('Version si sahihi') && text.includes('Game hai-install'), 'reports visible')
  assert(text.includes('Comments za karibuni'))
  await page.screenshot({ path: path.join(shotsDir, 'v3-control-reports.png') })
  await page.locator('button', { hasText: 'Resolved' }).first().click(); await sleep(600)
  assert((await page.locator('body').innerText()).includes('Reopen'))
  const beforeComments = commentsRows.length
  await page.evaluate(() => {
    [...document.querySelectorAll('h3')].find((h) => h.innerText.includes('Comments za'))?.scrollIntoView()
  }); await sleep(300)
  await page.locator('.report-mod-row button', { hasText: 'Futa' }).last().click(); await sleep(600)
  assert(commentsRows.length === beforeComments - 1, 'comment not deleted')
  await page.evaluate(() => window.scrollTo(0, 0)); await sleep(300)
})

await check('Add tab validation/fields/chips/toggle/uploads', async () => {
  await page.locator('.control-nav button', { hasText: 'Add' }).click(); await sleep(400)
  assert((await page.locator('body').innerText()).includes('Add New Game'))
  await page.locator('.publish-btn').click(); await sleep(300)
  assert((await page.locator('.msg.error').innerText()).includes('Game Title'))
  await page.locator('input[placeholder="e.g. Game title"]').fill('Audit Game')
  await page.locator('input[placeholder="Genre e.g. Football"]').fill('Football')
  await page.locator('input[placeholder="Developer"]').fill('LUPIVERSE')
  await page.locator('input[placeholder="v2.4.1"]').fill('v1.0')
  await page.locator('input[placeholder="1.8 GB"]').fill('100 MB')
  await page.locator('textarea').first().fill('Maelezo ya audit')
  await page.locator('.cat-chip', { hasText: 'Racing' }).click(); await sleep(200)
  assert(await page.locator('.cat-chip.active').innerText().then((t) => t.includes('Racing')))
  const sw = page.locator('.switch')
  await sw.click(); await sleep(200)
  assert(await sw.evaluate((el) => el.classList.contains('on')))
  await sw.click(); await sleep(150)
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.drop-zone', { hasText: 'Tap to upload new cover' }).click(),
  ])
  await chooser.setFiles(path.join(dist, 'covers', 'ppsspp.jpg')); await sleep(800)
  assert((await page.locator('.cover-preview').count()) === 1)
  await page.getByLabel('Remove cover').click(); await sleep(250)
  assert((await page.locator('.cover-preview').count()) === 0)
  const [chooser2] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.drop-zone', { hasText: 'Tap to upload screenshots' }).click(),
  ])
  await chooser2.setFiles(path.join(dist, 'covers', 'ppsspp.jpg')); await sleep(800)
  assert((await page.locator('.shot-thumb').count()) === 1)
  await page.getByLabel('Remove screenshot 1').click(); await sleep(250)
  assert((await page.locator('.shot-thumb').count()) === 0)
})
await check('trailer validation: other rejected, YouTube embed, upload, direct', async () => {
  const field = page.locator('input[placeholder="…au paste trailer link (MP4/WebM / YouTube)"]')
  await field.fill('https://vimeo.com/123456'); await sleep(300)
  assert((await page.locator('body').innerText())
    .includes('Please upload a video file or paste a direct MP4/WebM or YouTube link'))
  await field.fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ'); await sleep(500)
  assert((await page.locator('.embed-wrap .trailer-bigplay').count()) === 1)
  await page.locator('.embed-wrap .trailer-bigplay').click()
  await page.waitForFunction(() =>
    document.querySelector('.embed-wrap iframe')?.src.includes('youtube-nocookie.com/embed/dQw4w9WgXcQ'),
    null, { timeout: 9000 })
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.drop-zone', { hasText: 'Tap to upload trailer video' }).click(),
  ])
  await chooser.setFiles(path.join(here, 'fixtures', 'trailer.mp4')); await sleep(900)
  assert((await field.inputValue()).includes('cloudinary'))
  await field.fill('trailer.mp4'); await sleep(500)
  assert((await page.locator('.trailer-player video').count()) === 1)
})
await check('publish success returns to Games tab', async () => {
  await page.locator('input[placeholder="https://…/game.apk"]').fill('https://x.test/audit.apk')
  await sleep(250)
  assert((await page.locator('.valid-chip').count()) === 1)
  await page.locator('.publish-btn').click(); await sleep(900)
  assert((await page.locator('.msg.success').innerText()).includes('imechapishwa'))
  assert((await page.locator('body').innerText()).includes('Games & Stats'))
})
await check('edit from Games tab fills Add form, cancel edit', async () => {
  await page.locator('.control-list-row', { hasText: 'Zanzibar Legends' }).locator('button', { hasText: 'Edit' }).click()
  await sleep(400)
  assert((await page.locator('input[placeholder="e.g. Game title"]').inputValue()).includes('Zanzibar'))
  await page.locator('button', { hasText: 'Acha kuhariri' }).click(); await sleep(300)
})
await check('API tab docs + create key once + disable/enable', async () => {
  await page.locator('.control-nav button', { hasText: 'API' }).click(); await sleep(600)
  let text = await page.locator('body').innerText()
  assert(text.includes('Bot API') && text.includes('bot_publish_game') && text.includes('auto-publish'))
  assert(text.includes('p_api_key') && text.includes('direct_link') && text.includes('curl'))
  await page.screenshot({ path: path.join(shotsDir, 'v3-api-docs.png') })
  await page.locator('button', { hasText: 'Tengeneza API Key' }).click(); await sleep(800)
  text = await page.locator('body').innerText()
  assert(/lupi_[0-9a-f]{20,}/.test(text), 'plain key shown once')
  assert(text.includes('Copy key'))
  await page.locator('button', { hasText: 'Disable' }).first().click(); await sleep(600)
  assert((await page.locator('body').innerText()).includes('Disabled'))
  await page.locator('button', { hasText: 'Enable' }).first().click(); await sleep(600)
  assert((await page.locator('body').innerText()).includes('Active'))
})
await check('Settings tab share link + username/password', async () => {
  await page.locator('.control-nav button', { hasText: 'Settings' }).click(); await sleep(500)
  const shareField = page.locator('input[placeholder="https://games.lupinverse.site"]')
  assert((await shareField.inputValue()) === 'https://games.lupinverse.site')
  await shareField.fill('https://games.example.com/')
  await page.locator('button', { hasText: 'Hifadhi Share Link' }).click(); await sleep(700)
  assert((await page.locator('.msg.success').innerText()).includes('games.example.com'))
  assert(settingsValue === 'https://games.example.com', settingsValue)
  await page.screenshot({ path: path.join(shotsDir, 'v3-control-settings.png') })
  await page.getByLabel('Reports toggle').click(); await sleep(600)
  assert(reportsEnabled === false)
  await page.getByLabel('Comments toggle').click(); await sleep(600)
  assert(commentsEnabled === false)
  await gotoHash('#/game/zanzibar-legends'); await sleep(700)
  assert((await page.locator('button', { hasText: 'Report a problem' }).count()) === 0, 'report still visible')
  assert((await page.locator('.comments').count()) === 0, 'comments still visible')
  await gotoHash('#/lupi-control'); await sleep(700)
  await page.locator('.control-nav button', { hasText: 'Settings' }).click(); await sleep(500)
  await page.getByLabel('Reports toggle').click(); await sleep(500)
  await page.getByLabel('Comments toggle').click(); await sleep(500)
  assert(reportsEnabled === true && commentsEnabled === true)
  await page.locator('input[placeholder="Username mpya"]').fill('micki')
  await page.locator('button', { hasText: 'Badilisha Username' }).click(); await sleep(500)
  assert((await page.locator('.msg.success').innerText()).includes('Username imebadilishwa'))
  await page.locator('input[placeholder="Password mpya (herufi 8+)"]').fill('newpassword1')
  await page.locator('input[placeholder="Rudia password mpya"]').fill('different1')
  await page.locator('button', { hasText: 'Badilisha Password' }).click(); await sleep(300)
  assert((await page.locator('.msg.error').innerText()).includes('hazifanani'))
  await page.locator('input[placeholder="Rudia password mpya"]').fill('newpassword1')
  await page.locator('button', { hasText: 'Badilisha Password' }).click(); await sleep(600)
  assert((await page.locator('.msg.success').innerText()).includes('Password imebadilishwa'))
})
await check('share link uses changed base on game page', async () => {
  await gotoHash('#/game/zanzibar-legends'); await sleep(600)
  assert((await page.locator('body').innerText()).includes('https://games.example.com/game/zanzibar-legends'))
  await gotoHash('#/lupi-control'); await sleep(600)
})
await check('logout + sign in with new username', async () => {
  await page.locator('button', { hasText: 'Logout' }).click(); await sleep(600)
  assert((await page.locator('body').innerText()).includes('Sign in'))
  await page.locator('input[placeholder="Username"]').fill('micki')
  await page.locator('input[type="password"]').fill('correct-password')
  await page.locator('button', { hasText: 'Sign in' }).click(); await sleep(900)
  assert((await page.locator('body').innerText()).includes('Games & Stats'))
})
await check('delete game from Games tab', async () => {
  gamesRows = [G('live-game', 'Live Game', { featured: true })]
  await page.reload({ waitUntil: 'load' }); await sleep(1200)
  if (await page.locator('input[placeholder="Username"]').count()) {
    await page.locator('input[placeholder="Username"]').fill('micki')
    await page.locator('input[type="password"]').fill('correct-password')
    await page.locator('button', { hasText: 'Sign in' }).click(); await sleep(900)
  }
  await page.locator('.control-list-row', { hasText: 'Live Game' }).locator('button', { hasText: 'Futa' }).click(); await sleep(700)
  assert(deleteCalled, 'no DELETE')
})
await check('Exit returns to normal tabs', async () => {
  await page.locator('.control-nav a', { hasText: 'Exit' }).click(); await sleep(500)
  assert((await hash()) === '#/')
  const nav = await page.locator('.bottom-nav').innerText()
  assert(nav.includes('Home') && nav.includes('Search') && nav.includes('Downloads'), nav)
  assert((await page.locator('.control-nav').count()) === 0)
})

console.log(`\nAUDIT: ${pass} pass, ${fail} fail`)
if (failures.length) console.log('FAILURES:', failures.join(' | '))
await browser.close()
server.close()
process.exit(fail ? 1 : 0)
