import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { readFile, readdir, open, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve, basename } from 'node:path'
import { inspect } from '../shared/flac.ts'
import { byteRange, catalog, type Indexed } from '../shared/music.ts'

type File = Indexed & { path: string; size: number }
let files = new Map<string, File>(),
  skipped = 0
async function scan() {
  const roots: string[] = process.env.MUSIC_DIR
    ? [process.env.MUSIC_DIR]
    : existsSync('music.local.json')
      ? JSON.parse(await readFile('music.local.json', 'utf8'))
      : []
  const result = new Map<string, File>()
  let bad = 0
  async function walk(path: string) {
    const entries = await readdir(path, { withFileTypes: true }).catch(() => {
      bad++
      return []
    })
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const file = resolve(path, entry.name)
      if (entry.isDirectory()) await walk(file)
      else if (entry.isFile() && /\.flac$/i.test(file)) {
        const id = createHash('sha256').update(file).digest('hex').slice(0, 32)
        try {
          const handle = await open(file, 'r')
          try {
            const { size, mtimeMs } = await handle.stat(),
              version = String(mtimeMs)
            const prev = files.get(id)
            if (prev && prev.version === version) {
              result.set(id, prev)
              continue
            }
            const meta = await inspect(basename(file), size, async (offset, length) => {
              const buffer = Buffer.alloc(length)
              const { bytesRead } = await handle.read(buffer, 0, length, offset)
              return buffer.subarray(0, bytesRead)
            })
            result.set(id, { id, meta, path: file, size, version })
          } finally {
            await handle.close()
          }
        } catch {
          bad++
        }
      }
    }
  }
  for (const root of roots) await walk(root)
  files = result
  skipped = bad
}
let scanning: Promise<void> | undefined
export async function api(req: IncomingMessage, res: ServerResponse) {
  const path = new URL(req.url!, 'http://127.0.0.1').pathname
  const fail = (status: number) => {
    res.statusCode = status
    res.end()
  }
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  if (
    ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'] || '') ||
    !/^127\.0\.0\.1(:\d+)?$/.test(req.headers.host || '')
  )
    return fail(403)
  if (
    ((path === '/api/library' || path === '/api/player') && req.method === 'GET') ||
    (path === '/api/sync' && req.method === 'POST')
  ) {
    if (req.method === 'POST' && !req.headers['x-ttpd']) return fail(403)
    if (!files.size || req.method === 'POST')
      await (scanning ??= scan().finally(() => {
        scanning = undefined
      }))
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(catalog([...files.values()], 'local', skipped)))
    return
  }
  const m = /^\/api\/(audio|art)\/([a-f0-9]+)$/.exec(path)
  const file = m && files.get(m[2])
  if (!file || !['GET', 'HEAD'].includes(req.method || '')) return fail(404)
  const art = m[1] === 'art',
    pic = file.meta.picture
  if (art && !pic) return fail(404)
  const size = art ? pic!.length : file.size
  const span = byteRange(req.headers.range || null, size)
  if (!span) {
    res.setHeader('Content-Range', 'bytes */' + size)
    return fail(416)
  }
  if ((await stat(file.path)).size !== file.size) return fail(409)
  const { start, end, status } = span,
    offset = art ? pic!.offset : 0
  res.setHeader('Content-Type', art ? pic!.type : 'audio/flac')
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('Content-Length', end - start + 1)
  if (art) res.setHeader('Cache-Control', 'private, max-age=86400')
  if (status === 206) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  res.statusCode = status
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  const stream = createReadStream(file.path, { start: start + offset, end: end + offset })
  res.once('close', () => stream.destroy())
  stream.on('error', () => res.destroy()).pipe(res)
}
