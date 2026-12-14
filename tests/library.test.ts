import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { generateKeyPairSync } from 'node:crypto'
import { byteRange } from '../shared/music'
import { inspect } from '../shared/flac'
import type { Env } from '../worker/auth'
import worker from '../worker/index'

function u32(n: number, little = false) {
  const b = Buffer.alloc(4)
  if (little) b.writeUInt32LE(n)
  else b.writeUInt32BE(n)
  return b
}
const tag = (s: string) => Buffer.concat([u32(Buffer.byteLength(s), true), Buffer.from(s)])
function fixture() {
  const info = Buffer.alloc(34)
  info.writeUInt32BE(48000 * 4096 + (1 << 9) + (23 << 4), 10)
  info.writeUInt32BE(48000 * 120, 14)
  const tags = Buffer.concat([
    tag('test'),
    u32(3, true),
    tag('TITLE=Été'),
    tag('artist=Example'),
    tag('tracknumber=2/12'),
  ])
  const art = Buffer.concat([
    u32(3),
    u32(10),
    Buffer.from('image/jpeg'),
    Buffer.alloc(20),
    u32(4),
    Buffer.from([255, 216, 255, 217]),
  ])
  return Buffer.concat([
    Buffer.from('fLaC'),
    u32(34),
    info,
    u32((4 << 24) + tags.length),
    tags,
    u32(0x86000000 + art.length),
    art,
    Buffer.alloc(40000, 42),
  ])
}

test('reads comments, stream properties and image location without loading the complete track', async () => {
  const b = fixture()
  const result = await inspect('song.flac', b.length, async (start, n) => {
    assert.ok(n < b.length)
    return b.subarray(start, start + n)
  })
  assert.equal(result.title, 'Été')
  assert.equal(result.artist, 'Example')
  assert.equal(result.number, 2)
  assert.equal(result.bits, 24)
  assert.equal(result.rate, 48000)
  assert.equal(result.duration, 120)
  assert.equal(result.channels, 2)
  assert.equal(b[result.picture!.offset], 255)
  assert.equal(result.picture!.length, 4)
  await assert.rejects(inspect('oops.flac', 32, async () => b))
  await assert.rejects(inspect('oops.flac', 500, async () => Buffer.alloc(500)))
})

test('normal, suffix, open, clamped and unsatisfiable byte ranges', () => {
  assert.deepEqual(byteRange(null, 30), { start: 0, end: 29, status: 200 })
  assert.deepEqual(byteRange('bytes=13-18', 30), { start: 13, end: 18, status: 206 })
  assert.deepEqual(byteRange('bytes=-7', 30), { start: 23, end: 29, status: 206 })
  assert.deepEqual(byteRange('bytes=4-', 30), { start: 4, end: 29, status: 206 })
  assert.deepEqual(byteRange('bytes=0-31', 30), { start: 0, end: 29, status: 206 })
  for (const r of ['bytes=-', 'bytes=-0', 'bytes=2-1', 'bytes=30-', 'bytes=1-2,4-5', 'bad'])
    assert.equal(byteRange(r, 30), null)
})

// Run the production SQL against SQLite and stub only the D1 transport.
function database() {
  const sql = new DatabaseSync(':memory:')
  for (const file of readdirSync('migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort())
    sql.exec(readFileSync('migrations/' + file, 'utf8'))
  return {
    prepare(query: string) {
      const stmt = sql.prepare(query)
      let params: (number | string | null)[] = []
      return {
        bind(...args: typeof params) {
          params = args
          return this
        },
        first: () => stmt.get(...params),
        run: () => stmt.run(...params),
        all: () => ({ results: stmt.all(...params) }),
      }
    },
    batch: (list: { run: () => unknown }[]) => list.map((x) => x.run()),
  } as unknown as Env['DB']
}
const origin = 'https://player.example'
const folder = { mimeType: 'application/vnd.google-apps.folder' }
test('owner-only sign-in, nested Drive indexing, range playback, cover, resync and logout', async (t) => {
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
    format: 'pem',
    type: 'pkcs8',
  })
  const env: Env = {
    DB: database(),
    STREAM_KEY: 'test-only',
    VISITOR_LIMIT: { limit: async () => ({ success: true }) },
    NETWORK_LIMIT: { limit: async () => ({ success: true }) },
    OWNER_EMAIL: 'owner@example.test',
    GOOGLE_CLIENT_ID: 'test',
    GOOGLE_CLIENT_SECRET: 'fake',
    DRIVE_FOLDER_ID: 'root',
    DRIVE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'test@example.test', private_key: key }),
  }
  const bytes = fixture()
  let downloadAttempts = 0
  let email = 'someone@example.test',
    removed = false,
    version = '1'
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const u = new URL(input)
    if (u.host === 'oauth2.googleapis.com')
      return Response.json({ access_token: 'test', expires_in: 3600 })
    if (u.host === 'openidconnect.googleapis.com') return Response.json({ email, email_verified: true })
    const headers = new Headers(init.headers)
    assert.equal(headers.get('Authorization'), 'Bearer test')
    if (u.pathname.endsWith('/root')) return Response.json(folder)
    if (u.pathname.endsWith('/files')) {
      if (u.searchParams.get('q')?.includes("'root'"))
        return Response.json({ files: [{ id: 'inner', ...folder }] })
      return Response.json({
        files: removed
          ? []
          : [
              { id: 'unique', name: 'test.FLAC', version, size: String(bytes.length) },
              { id: 'other', name: 'other.txt' },
            ],
      })
    }
    assert.equal(u.pathname, '/drive/v3/files/unique')
    if (u.searchParams.has('fields')) return Response.json({ version, trashed: false })
    if (++downloadAttempts === 1) return new Response(null, { status: 500 })
    if (downloadAttempts === 2)
      return Response.json({ error: { errors: [{ reason: 'userRateLimitExceeded' }] } }, { status: 403 })
    const r = byteRange(headers.get('Range'), bytes.length)!
    return new Response(bytes.slice(r.start, r.end + 1), {
      status: 206,
      headers: { 'Content-Range': 'bytes ' + r.start + '-' + r.end + '/' + bytes.length },
    })
  })
  let cookie = ''
  const request = (path: string, method = 'GET', headers: Record<string, string> = {}) =>
    worker.fetch(
      new Request(origin + path, {
        method,
        headers: { Cookie: cookie, Origin: origin, 'X-TTPD': '1', ...headers },
      }),
      env,
    )
  const login = async () => {
    const flow = await request('/auth/login')
    cookie = flow.headers.get('Set-Cookie')!.split(';')[0]
    const state = new URL(flow.headers.get('Location')!).searchParams.get('state')
    return request('/auth/callback?code=demo&state=' + state)
  }
  assert.equal((await request('/api/audio/unique')).status, 401)
  const legacy = { Cookie: '__Host-guest=1999999999.' + 'a'.repeat(43) }
  for (const path of ['library', 'audio/unique', 'art/unique', 'sharing']) {
    assert.equal((await request('/api/' + path, 'GET', legacy)).status, 401)
  }
  assert.equal((await request('/api/listen', 'POST', legacy)).status, 401)
  assert.equal(
    (await request('/auth/callback?code=demo&state=oops')).headers.get('Location'),
    '/?denied',
  )
  assert.equal((await login()).headers.get('Location'), '/?denied')
  email = env.OWNER_EMAIL
  const result = await login()
  cookie = result.headers
    .getSetCookie()
    .find((s) => s.startsWith('__Host-session='))!
    .split(';')[0]
  assert.equal((await request('/api/sync', 'POST', { Origin: 'https://other.example' })).status, 403)
  assert.deepEqual((await (await request('/api/sync', 'POST')).json()).pending, ['unique'])
  assert.equal((await request('/api/index/unique', 'POST')).status, 200)
  assert.equal((await (await request('/api/library')).json()).songs[0].title, 'Été')
  assert.equal((await request('/api/audio/other')).status, 404)
  assert.equal(
    (await request('/api/audio/unique', 'HEAD')).headers.get('Content-Length'),
    String(bytes.length),
  )
  const audio = await request('/api/audio/unique', 'GET', { Range: 'bytes=0-3' })
  assert.equal(audio.status, 206)
  assert.equal(await audio.text(), 'fLaC')
  const art = await request('/api/art/unique')
  assert.equal(art.headers.get('content-type'), 'image/jpeg')
  assert.deepEqual([...new Uint8Array(await art.arrayBuffer())], [255, 216, 255, 217])
  assert.equal((await request('/api/audio/unique', 'GET', { Range: 'bytes=90000-' })).status, 416)
  assert.deepEqual((await (await request('/api/sync', 'POST')).json()).pending, [])
  const visitor = { Cookie: '', Origin: origin, 'Sec-Fetch-Site': 'same-origin' }
  const browse = (path: string) => request(path, 'GET', visitor)
  assert.deepEqual((await (await browse('/api/player')).json()).songs, [])
  assert.equal((await browse('/api/public/audio/unique')).status, 404)
  const publicId = 'a'.repeat(32)
  await env.DB.prepare("UPDATE tracks SET public_id=? WHERE id='unique'").bind(publicId).run()
  const published = await browse('/api/public/library')
  assert.equal(published.headers.get('Access-Control-Allow-Origin'), null)
  const sessionCookie = published.headers.get('Set-Cookie')!
  assert.match(sessionCookie, /HttpOnly; SameSite=Strict/)
  visitor.Cookie = sessionCookie.split(';')[0]
  const visible = await published.json()
  assert.equal(visible.source, 'public')
  assert.equal(visible.songs[0].id, publicId)
  assert.equal(visible.songs.length, 1)
  assert.ok(!JSON.stringify(visible).includes('unique'))
  assert.deepEqual(await (await browse('/api/player')).json(), visible)
  assert.equal((await (await request('/api/player')).json()).source, 'drive')
  assert.equal((await request('/api/sync', 'POST', visitor)).status, 401)
  assert.equal((await request('/api/index/unique', 'POST', visitor)).status, 401)
  const path = '/api/public/audio/' + publicId
  assert.equal((await request(path, 'POST', visitor)).status, 404)
  const player = { ...visitor, 'Sec-Fetch-Dest': 'audio', Range: 'bytes=0-3' }
  const start = '/api/public/start/' + publicId
  assert.equal((await request(path, 'GET', player)).status, 403)
  assert.equal((await request(start, 'GET', { ...player, Cookie: '' })).status, 403)
  assert.equal((await request(start, 'GET', { ...player, 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  assert.equal((await request(start, 'GET', { ...player, Origin: 'https://other.example' })).status, 403)
  assert.equal((await request(start, 'GET', { ...player, 'Sec-Fetch-Dest': 'document' })).status, 403)
  assert.equal((await request('/api/public/library', 'GET', { ...visitor, 'X-TTPD': '' })).status, 403)
  const response = await request(start, 'GET', player)
  assert.equal(response.status, 302)
  const signed = response.headers.get('location')!
  assert.ok(signed.startsWith(path + '?'))
  const sample = await request(signed, 'GET', player)
  assert.equal(sample.status, 206)
  assert.equal(await sample.text(), 'fLaC')
  const cover = await request(visible.songs[0].cover, 'GET', { ...visitor, 'Sec-Fetch-Dest': 'image' })
  assert.equal(cover.headers.get('Content-Type'), 'image/jpeg')
  const other = await request('/api/public/library', 'GET', { ...visitor, Cookie: '' })
  const otherCookie = other.headers.get('Set-Cookie')!.split(';')[0]
  assert.equal((await request(signed, 'GET', { ...player, Cookie: otherCookie })).status, 403)
  assert.equal((await request(signed.replace(publicId, 'b'.repeat(32)), 'GET', player)).status, 403)
  assert.equal((await request(signed + 'x', 'GET', player)).status, 403)
  const clock = t.mock.method(
    Date,
    'now',
    () => Number(new URL(origin + signed).searchParams.get('expires')) * 1000,
  )
  assert.equal((await request(signed, 'GET', player)).status, 403)
  clock.mock.restore()
  assert.equal((await request(signed, 'GET', { ...visitor, 'Sec-Fetch-Dest': 'audio' })).status, 416)
  const first = await request(signed, 'GET', { ...player, Range: 'bytes=0-' })
  const chunk = Buffer.from(await first.arrayBuffer())
  assert.equal(chunk.length, Math.ceil(bytes.length / 2))
  const second = await request(signed, 'GET', { ...player, Range: 'bytes=' + chunk.length + '-' })
  assert.deepEqual(Buffer.concat([chunk, Buffer.from(await second.arrayBuffer())]), bytes)
  for (const limiter of [env.VISITOR_LIMIT, env.NETWORK_LIMIT]) {
    const block = t.mock.method(limiter, 'limit', async () => ({ success: false }))
    const denied = await request(signed, 'GET', player)
    assert.equal(denied.status, 429)
    assert.equal(denied.headers.get('Retry-After'), '60')
    block.mock.restore()
  }
  version = '2'
  assert.equal((await request(signed, 'GET', player)).status, 404)
  assert.deepEqual((await (await request('/api/sync', 'POST')).json()).pending, ['unique'])
  assert.equal((await request('/api/index/unique', 'POST')).status, 200)
  assert.deepEqual((await (await browse('/api/public/library')).json()).songs, [])
  assert.equal((await request(signed, 'GET', player)).status, 404)
  removed = true
  assert.equal((await request('/api/sync', 'POST')).status, 200)
  assert.equal((await request('/api/audio/unique')).status, 404)
  assert.equal((await request('/api/logout', 'POST')).status, 200)
  assert.equal((await request('/api/library')).status, 401)
})
