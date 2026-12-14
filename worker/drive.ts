import { base64, encoder, tokenEndpoint, type Env } from './auth'
import { inspect } from '../shared/flac'
import { byteRange, catalog, type Metadata } from '../shared/music'

type FileRow = {
  id: string
  name: string
  size: number
  version: string
  metadata: string | null
  failed: number
}
type DriveEntry = { id: string; name: string; mimeType: string; version: string; size?: string }
let cached: { account: string; token: string; expires: number } | undefined
const folderMime = 'application/vnd.google-apps.folder'
export class ServiceError extends Error {}
async function getToken(env: Env) {
  const { client_email, private_key } = JSON.parse(env.DRIVE_SERVICE_ACCOUNT) as {
    client_email: string
    private_key: string
  }
  if (cached?.account === client_email && cached.expires > Date.now()) return cached.token
  const now = Math.floor(Date.now() / 1000)
  const pack = (obj: unknown) => base64(encoder.encode(JSON.stringify(obj)).buffer)
  const payload =
    pack({ alg: 'RS256', typ: 'JWT' }) +
    '.' +
    pack({
      iss: client_email,
      scope: 'https://www.googleapis.com/auth/drive.readonly',
      aud: tokenEndpoint,
      iat: now,
      exp: now + 3600,
    })
  const bytes = Uint8Array.from(atob(private_key.replace(/-----[^-]+-----|\s/g, '')), (char) =>
    char.charCodeAt(0),
  )
  const key = await crypto.subtle.importKey(
    'pkcs8',
    bytes,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(payload))
  const res = await fetch(tokenEndpoint, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: payload + '.' + base64(signature),
    }),
  })
  if (!res.ok)
    throw new ServiceError('Google rejected the Drive service account. Check its Worker secret.')
  const auth = (await res.json()) as { access_token: string; expires_in: number }
  cached = {
    account: client_email,
    token: auth.access_token,
    expires: Date.now() + (auth.expires_in - 90) * 1000,
  }
  return cached.token
}
async function drive(env: Env, path: string, range?: string) {
  // Retry only transient failures, before sending any bytes to the player.
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt)
      await new Promise((resolve) => setTimeout(resolve, 750 * 2 ** (attempt - 1) + Math.random() * 300))
    const headers = new Headers({ Authorization: 'Bearer ' + (await getToken(env)) })
    if (range) headers.set('Range', range)
    let res: Response
    try {
      res = await fetch('https://www.googleapis.com/drive/v3/files' + path, { headers })
    } catch (error) {
      if (error instanceof TypeError) continue
      throw error
    }
    if (res.ok) return res
    if (res.status === 403) {
      const details = (await res.json().catch(() => null)) as {
        error?: { errors?: { reason: string }[] }
      } | null
      if (
        details?.error?.errors?.some(
          ({ reason }) => reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded',
        )
      )
        continue
    } else await res.body?.cancel()
    if (res.status === 429 || res.status >= 500) continue
    if (res.status === 401 && attempt === 0) {
      cached = undefined
      continue
    }
    throw new ServiceError(
      'Drive request failed (' + res.status + '). Check folder sharing and sync again.',
    )
  }
  throw new ServiceError('Google Drive is temporarily unavailable. Try again in a minute.')
}
export async function readSpan(env: Env, file: FileRow, start: number, end: number) {
  const res = await drive(env, '/' + file.id + '?alt=media', 'bytes=' + start + '-' + end)
  const full =
    res.status === 200 &&
    start === 0 &&
    end + 1 === file.size &&
    Number(res.headers.get('Content-Length')) === file.size
  if (
    !full &&
    (res.status !== 206 ||
      res.headers.get('Content-Range') !== 'bytes ' + start + '-' + end + '/' + file.size)
  ) {
    await res.body?.cancel()
    throw new ServiceError('Drive returned an unexpected range. Please sync the library.')
  }
  return res
}
export async function scan(env: Env) {
  if (!/^[a-zA-Z0-9_-]+$/.test(env.DRIVE_FOLDER_ID))
    throw new ServiceError('Use the Drive folder ID, without the URL.')
  const root = (await (
    await drive(env, '/' + env.DRIVE_FOLDER_ID + '?fields=mimeType,trashed')
  ).json()) as { mimeType: string; trashed: boolean }
  if (root.trashed || root.mimeType !== folderMime)
    throw new ServiceError('The selected Drive folder is unavailable.')
  const folders = [env.DRIVE_FOLDER_ID],
    files: Omit<FileRow, 'metadata' | 'failed'>[] = []
  let requests = 0
  while (folders.length) {
    const q =
      'trashed=false and (' +
      folders
        .splice(0, 20)
        .map((id) => "'" + id + "' in parents")
        .join(' or ') +
      ')'
    let pageToken = ''
    do {
      if (++requests > 36)
        throw new ServiceError('Too many nested folders. Choose a smaller Music folder.')
      const params = new URLSearchParams({
        q,
        fields: 'nextPageToken,incompleteSearch,files(id,name,mimeType,size,version)',
        pageSize: '1000',
      })
      if (pageToken) params.set('pageToken', pageToken)
      const result = (await (await drive(env, '?' + params)).json()) as {
        files: DriveEntry[]
        nextPageToken?: string
        incompleteSearch?: boolean
      }
      if (result.incompleteSearch)
        throw new ServiceError('Drive returned a partial folder list. Please retry.')
      for (const f of result.files) {
        if (f.mimeType === folderMime) folders.push(f.id)
        else if (/\.flac$/i.test(f.name) && Number(f.size) > 0)
          files.push({ id: f.id, name: f.name, size: Number(f.size), version: f.version })
      }
      pageToken = result.nextPageToken || ''
    } while (pageToken)
  }
  // Only replace the catalog after every folder has been listed successfully.
  const body = JSON.stringify(files)
  const insert = env.DB.prepare(
    `INSERT INTO tracks (id,name,size,version)
  SELECT value->>'id',value->>'name',value->>'size',value->>'version' FROM json_each(?) WHERE 1
  ON CONFLICT(id) DO UPDATE SET name=excluded.name,size=excluded.size,version=excluded.version,metadata=NULL,failed=0
  WHERE tracks.version!=excluded.version OR tracks.failed=1`,
  ).bind(body)
  await env.DB.batch([
    insert,
    env.DB.prepare("DELETE FROM tracks WHERE id NOT IN (SELECT value->>'id' FROM json_each(?))").bind(
      body,
    ),
  ])
}
export async function library(env: Env) {
  const { results } = await env.DB.prepare('SELECT * FROM tracks').all<FileRow>()
  const pending = results.filter((t) => !t.metadata && !t.failed).map((t) => t.id)
  const tracks = results
    .filter((t) => t.metadata)
    .map((t) => ({ id: t.id, meta: JSON.parse(t.metadata!), version: t.version }))
  return catalog(tracks, 'drive', results.filter((t) => t.failed).length, pending)
}
// Public results use independent identifiers and never include owner-only data.
export async function publicLibrary(env: Env) {
  const { results } = await env.DB.prepare(
    'SELECT public_id AS id, metadata FROM tracks WHERE public_id IS NOT NULL AND metadata IS NOT NULL',
  ).all<{ id: string; metadata: string }>()
  return catalog(
    results.map(({ id, metadata }) => ({
      id,
      meta: JSON.parse(metadata),
      version: id,
    })),
    'public',
  )
}
export async function publishedFile(env: Env, publicId: string) {
  const file = await env.DB.prepare('SELECT * FROM tracks WHERE public_id=? AND metadata IS NOT NULL')
    .bind(publicId)
    .first<FileRow>()
  if (!file) return null
  // A replacement may already exist on Drive, before the next owner sync.
  const current = (await (await drive(env, '/' + file.id + '?fields=version,trashed')).json()) as {
    version: string
    trashed: boolean
  }
  return !current.trashed && current.version === file.version ? file : null
}
export async function fileFor(env: Env, id: string) {
  return env.DB.prepare('SELECT * FROM tracks WHERE id=?').bind(id).first<FileRow>()
}
export async function indexFile(env: Env, file: FileRow) {
  if (file.metadata) return
  let metadata: Metadata | undefined
  try {
    metadata = await inspect(file.name, file.size, async (offset, length) => {
      const response = await readSpan(env, file, offset, offset + length - 1)
      return new Uint8Array(await response.arrayBuffer())
    })
  } catch (err) {
    if (err instanceof ServiceError || err instanceof TypeError) throw err
  }
  await env.DB.prepare('UPDATE tracks SET metadata=?,failed=? WHERE id=? AND version=?')
    .bind(metadata ? JSON.stringify(metadata) : null, metadata ? 0 : 1, file.id, file.version)
    .run()
}
export async function media(env: Env, file: FileRow, request: Request, art: boolean, segment = false) {
  const pic = art && file.metadata ? (JSON.parse(file.metadata) as Metadata).picture : null
  if (art && !pic) return new Response(null, { status: 404 })
  const size = pic?.length ?? file.size,
    offset = pic?.offset ?? 0
  const span = byteRange(request.headers.get('Range'), size)
  if (!span) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } })
  const { start } = span
  // Native players request the next range using the total in Content-Range.
  // Never send an entire public file, even if it is smaller than one segment.
  const length = Math.min(4 * 1024 * 1024, Math.ceil(size / 2))
  const end = segment ? Math.min(span.end, start + length - 1) : span.end
  const status = segment ? 206 : span.status
  const headers = new Headers({
    'Content-Type': pic?.type ?? 'audio/flac',
    'Accept-Ranges': 'bytes',
    'Content-Length': String(end - start + 1),
    'Cache-Control': art ? 'private, max-age=3600' : 'private, no-store',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
  })
  if (status === 206) headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  const body =
    request.method === 'HEAD' ? null : (await readSpan(env, file, start + offset, end + offset)).body
  return new Response(body, { status, headers })
}
