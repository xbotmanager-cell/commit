// Unit tests for the download engine: node --test tests/downloads.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DownloadManager, classifyLink, filenameFromUrl } from '../src/downloads.js'

const memStorage = () => {
  const m = new Map()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), _m: m }
}
const game = { slug: 'g1', title: 'Game One', cover_url: 'c.jpg', size: '1 MB', direct_link: 'https://x.test/game.apk' }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Fake range-capable server: serves `total` bytes in drips, honours Range
// unless honourRange=false. Records requests.
function fakeServer({ total = 1000, chunk = 100, delay = 5, honourRange = true } = {}) {
  const requests = []
  const fetchFn = async (url, { headers = {}, signal } = {}) => {
    requests.push({ url, range: headers.Range || null })
    let start = 0
    if (headers.Range && honourRange) start = Number(/bytes=(\d+)-/.exec(headers.Range)[1])
    const body = new ReadableStream({
      async pull(controller) {
        if (signal?.aborted) { controller.error(new DOMException('aborted', 'AbortError')); return }
        if (start >= total) { controller.close(); return }
        await sleep(delay)
        const n = Math.min(chunk, total - start)
        controller.enqueue(new Uint8Array(n).fill(7))
        start += n
      },
    })
    const hdrs = new Headers({ 'content-length': String(total - start), 'content-type': 'application/octet-stream' })
    if (headers.Range && honourRange) {
      hdrs.set('content-range', `bytes ${start}-${total - 1}/${total}`)
      return new Response(body, { status: 206, headers: hdrs })
    }
    return new Response(body, { status: 200, headers: hdrs })
  }
  return { fetchFn, requests }
}

test('classifyLink: file vs external page vs none', () => {
  assert.equal(classifyLink('https://x.test/game.apk'), 'file')
  assert.equal(classifyLink('https://x.test/a.zip?dl=1'), 'file')
  assert.equal(classifyLink('https://res.cloudinary.com/ggbxh9lq/raw/upload/v1/game'), 'file')
  assert.equal(classifyLink('https://gofile.io/d/KHjvMx1Y'), 'external')
  assert.equal(classifyLink('https://www.ppsspp.org/download/'), 'external')
  assert.equal(classifyLink(''), 'none')
  assert.equal(classifyLink(null), 'none')
  assert.equal(filenameFromUrl('https://x.test/files/My%20Game.apk'), 'My Game.apk')
})

test('streams with progress and completes, saving the blob', async () => {
  const { fetchFn } = fakeServer({ total: 1000 })
  let saved = null
  const dm = new DownloadManager({ storage: memStorage(), fetchFn, saveBlob: async (b, name) => { saved = { size: b.size, name } } })
  const seen = []
  dm.subscribe((list) => seen.push(list[0]?.received))
  const item = await dm.start(game)
  assert.equal(item.status, 'completed')
  assert.equal(item.received, 1000)
  assert.equal(item.total, 1000)
  assert.deepEqual(saved, { size: 1000, name: 'game.apk' })
  assert.ok(seen.some((r) => r > 0 && r < 1000), 'progress was reported mid-download')
})

test('pause keeps bytes, resume sends Range and finishes intact', async () => {
  const { fetchFn, requests } = fakeServer({ total: 2000, chunk: 100, delay: 8 })
  let savedSize = 0
  const dm = new DownloadManager({ storage: memStorage(), fetchFn, saveBlob: async (b) => { savedSize = b.size } })
  const run = dm.start(game)
  await sleep(60)
  dm.pause('g1')
  await run
  const pausedAt = dm.get('g1').received
  assert.equal(dm.get('g1').status, 'paused')
  assert.ok(pausedAt > 0 && pausedAt < 2000, `paused mid-way at ${pausedAt}`)
  const item = await dm.resume('g1')
  assert.equal(requests[1].range, `bytes=${pausedAt}-`)
  assert.equal(item.status, 'completed')
  assert.equal(savedSize, 2000)
})

test('server ignoring Range restarts cleanly instead of corrupting', async () => {
  const { fetchFn } = fakeServer({ total: 1500, chunk: 100, delay: 6, honourRange: false })
  let savedSize = 0
  const dm = new DownloadManager({ storage: memStorage(), fetchFn, saveBlob: async (b) => { savedSize = b.size } })
  const run = dm.start(game)
  await sleep(50)
  dm.pause('g1')
  await run
  assert.ok(dm.get('g1').received > 0)
  const item = await dm.resume('g1')
  assert.equal(item.status, 'completed')
  assert.equal(savedSize, 1500)
})

test('cancel stops and clears progress', async () => {
  const { fetchFn } = fakeServer({ total: 5000, chunk: 100, delay: 8 })
  const dm = new DownloadManager({ storage: memStorage(), fetchFn, saveBlob: async () => {} })
  const run = dm.start(game)
  await sleep(50)
  dm.cancel('g1')
  await run
  assert.equal(dm.get('g1').status, 'cancelled')
  assert.equal(dm.get('g1').received, 0)
})

test('external page link records honest state, no progress', () => {
  const dm = new DownloadManager({ storage: memStorage(), fetchFn: async () => { throw new Error('must not fetch') } })
  const item = dm.recordExternal({ ...game, direct_link: 'https://gofile.io/d/abc' })
  assert.equal(item.kind, 'external')
  assert.equal(item.status, 'external')
  assert.equal(item.received, 0)
})

test('network/CORS failure auto-opens browser fallback, no error shown', async () => {
  const dm = new DownloadManager({
    storage: memStorage(),
    fetchFn: async () => { throw new TypeError('Failed to fetch') },
    saveBlob: async () => {},
  })
  let fallbackUrl = null
  dm.onBrowserFallback = (url) => { fallbackUrl = url }
  const item = await dm.start({ slug: 'blocked', title: 'Blocked', direct_link: 'https://x.test/b.apk' })
  assert.equal(item.status, 'external')
  assert.equal(item.kind, 'external')
  assert.equal(item.error, '')
  assert.equal(fallbackUrl, 'https://x.test/b.apk')
})
test('state persists; interrupted download reloads as paused', async () => {
  const storage = memStorage()
  const { fetchFn } = fakeServer({ total: 5000, chunk: 100, delay: 10 })
  const dm = new DownloadManager({ storage, fetchFn, saveBlob: async () => {} })
  const run = dm.start(game)
  await sleep(45)
  const dm2 = new DownloadManager({ storage, fetchFn, saveBlob: async () => {} })
  assert.equal(dm2.get('g1').status, 'paused')
  assert.equal(dm2.get('g1').interrupted, true)
  dm.cancel('g1')
  await run
  dm.remove('g1')
  assert.equal(dm.get('g1'), undefined)
})

test('re-download after external record uses the new direct url', async () => {
  const { fetchFn, requests } = fakeServer({ total: 300 })
  const dm = new DownloadManager({ storage: memStorage(), fetchFn, saveBlob: async () => {} })
  dm.recordExternal({ ...game, direct_link: 'https://gofile.io/d/abc' })
  const item = await dm.start(game)
  assert.equal(item.status, 'completed')
  assert.equal(item.url, 'https://x.test/game.apk')
  assert.equal(requests[0].url, 'https://x.test/game.apk')
})
