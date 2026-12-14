import type { Library, Song } from '../shared/music'
export const pages = location.hostname.endsWith('.pages.dev')
export const publicOrigin = pages ? 'https://ttpd-noir.b31461668.workers.dev' : ''

async function request<T>(path: string, post = false): Promise<T> {
  const res = await fetch('/api/' + path, { method: post ? 'POST' : 'GET', headers: { 'X-TTPD': '1' } })
  if (!res.ok) {
    const msg = await res.json().catch(() => null)
    throw new Error(msg?.error || 'Could not reach your library. Please try again.')
  }
  return res.json()
}
export async function sync(refresh: boolean, status: (msg: string) => void) {
  if (pages || location.search === '?preview') {
    const res = await fetch(publicOrigin + '/api/public/library', { credentials: 'omit' })
    if (!res.ok) throw new Error('Could not load the music. Please try again.')
    const data: Library = await res.json()
    for (const song of data.songs) if (song.cover) song.cover = publicOrigin + song.cover
    return data
  }
  let data = await request<Library>(refresh ? 'sync' : 'player', refresh)
  if (data.pending.length) {
    const queue = data.pending.slice()
    let done = 0
    const job = async () => {
      let id: string | undefined
      while ((id = queue.shift())) {
        status('Reading FLAC metadata · ' + done + ' / ' + data.pending.length)
        await request('index/' + id, true)
        done++
      }
    }
    await Promise.all([job(), job(), job()])
    data = await request<Library>('library')
  }
  return data
}
export function time(n: number) {
  const s = Math.floor(n || 0)
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}
export function save(key: string, value: unknown) {
  try {
    localStorage.setItem('noir.' + key, JSON.stringify(value))
  } catch {
    /* playback still works in private mode */
  }
}
export function load<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem('noir.' + key) || 'null') ?? fallback
  } catch {
    return fallback
  }
}
export const albumId = (s: Song) => JSON.stringify([s.albumArtist, s.album])
export function firstMix(songs: Song[]) {
  const featured = songs.filter((t) => t.intro !== undefined).sort((a, b) => a.intro! - b.intro!)
  return [...featured, ...songs.filter((t) => t.intro === undefined)]
}
