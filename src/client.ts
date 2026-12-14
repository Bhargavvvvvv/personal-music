import type { Library, Song } from '../shared/music'
export class SignIn extends Error {}
export async function request<T>(path: string, post = false): Promise<T> {
  const res = await fetch('/api/' + path, { method: post ? 'POST' : 'GET', headers: { 'X-TTPD': '1' } })
  if (res.status === 401) throw new SignIn()
  if (!res.ok) {
    const msg = await res.json().catch(() => null)
    throw new Error(msg?.error || 'Could not reach your library. Please try again.')
  }
  return res.json()
}
export async function sync(refresh: boolean, status: (msg: string) => void) {
  let data = await request<Library>(refresh ? 'sync' : 'library', refresh)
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
  // Open the approved preview sequence only if those songs exist.
  const featured = ['Fortnight', 'cardigan', 'willow', 'Style', 'Opalite'].flatMap((title) => {
    const track = songs.find((s) => s.title === title && s.albumArtist === 'Taylor Swift')
    return track ? [track] : []
  })
  return featured.concat(songs.filter((song) => !featured.includes(song)))
}

export class InvalidInvitation extends Error {}
export async function acceptLink() {
  if (!location.hash.startsWith('#listen=')) return
  const token = location.hash.slice(8)
  if (!/^[a-zA-Z0-9_-]{43}$/.test(token)) throw new InvalidInvitation()
  const result = await fetch('/api/listen', {
    method: 'POST',
    headers: { 'X-TTPD': '1', 'X-Listening-Link': token },
  })
  if (result.status === 403) throw new InvalidInvitation()
  if (!result.ok) throw Error('Could not open this listening link. Please try again.')
  history.replaceState(null, '', '/')
}
