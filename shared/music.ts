export type Picture = { offset: number; length: number; type: string }
export type Metadata = {
  title: string
  artist: string
  album: string
  albumArtist: string
  number: number
  disc: number
  year: string
  duration: number
  rate: number
  bits: number
  channels: number
  picture?: Picture
}
export type Song = Omit<Metadata, 'picture'> & {
  id: string
  cover: string | null
  intro?: number
}
export type Library = {
  songs: Song[]
  skipped: number
  source: 'local' | 'drive' | 'public'
  pending: string[]
}
export type Indexed = { id: string; meta: Metadata; version: string }
export function catalog(
  items: Indexed[],
  source: Library['source'],
  skipped = 0,
  pending: string[] = [],
): Library {
  const opening = ['Fortnight', 'cardigan', 'willow', 'Style', 'Opalite']
  const artPath = source === 'public' ? '/api/public/art/' : '/api/art/'
  const covers = new Map<string, string>()
  const key = (m: Metadata) => JSON.stringify([m.albumArtist, m.album])
  const cmp = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare
  items.sort(
    (a, b) =>
      cmp(a.meta.albumArtist, b.meta.albumArtist) ||
      cmp(a.meta.album, b.meta.album) ||
      a.meta.disc - b.meta.disc ||
      a.meta.number - b.meta.number ||
      cmp(a.meta.title, b.meta.title),
  )
  for (const { id, meta, version } of items)
    if (meta.picture && !covers.has(key(meta)))
      covers.set(key(meta), artPath + id + '?v=' + encodeURIComponent(version))
  return {
    source,
    skipped,
    pending,
    songs: items.map(({ id, meta: { picture, ...meta } }) => ({
      ...meta,
      ...(meta.albumArtist === 'Taylor Swift' && opening.includes(meta.title)
        ? { intro: opening.indexOf(meta.title) }
        : {}),
      id,
      cover: covers.get(key(meta)) ?? null,
    })),
  }
}
export function byteRange(header: string | null, size: number) {
  if (!header) return { start: 0, end: size - 1, status: 200 }
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m || (!m[1] && !m[2])) return null
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
  const end = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1
  if (!Number.isSafeInteger(start) || start < 0 || start > end) return null
  return { start, end, status: 206 }
}
