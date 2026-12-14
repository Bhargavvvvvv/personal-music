import type { Metadata, Picture } from './music'

export type Reader = (offset: number, length: number) => Promise<Uint8Array>
const decode = new TextDecoder()
const text = (b: Uint8Array) => decode.decode(b)
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)

// The same bounded parser runs on disk and over Drive Range requests.
// Skip large pictures and padding by offset. Never decode or transcode audio.
export async function inspect(name: string, size: number, read: Reader): Promise<Metadata> {
  let base = -1,
    cache: Uint8Array = new Uint8Array()
  async function bytes(at: number, n: number) {
    if (at < 0 || n < 0 || at + n > size || n > 524288) throw Error('Invalid metadata block')
    if (base < 0 || at < base || at + n > base + cache.length) {
      base = at
      cache = await read(at, Math.min(size - at, Math.max(16384, n)))
    }
    const b = cache.subarray(at - base, at - base + n)
    if (b.length !== n) throw Error('Truncated file')
    return b
  }
  const head = await bytes(0, 42)
  if (
    text(head.slice(0, 4)) !== 'fLaC' ||
    (head[4] & 127) !== 0 ||
    view(head).getUint32(4) % 16777216 !== 34
  )
    throw Error('Invalid FLAC stream')
  const info = view(head).getUint32(18)
  const rate = info >>> 12,
    channels = ((info >>> 9) & 7) + 1,
    bits = ((info >>> 4) & 31) + 1
  const samples = (info & 15) * 4294967296 + view(head).getUint32(22)
  if (!rate || !samples || bits < 4) throw Error('Invalid stream info')
  let offset = 42,
    done = !!(head[4] & 128),
    picture: Picture | undefined
  const tags = new Map<string, string>()
  for (let k = 0; !done && k < 64; k++) {
    const block = await bytes(offset, 4),
      type = block[0] & 127,
      length = view(block).getUint32(0) & 0xffffff
    done = !!(block[0] & 128)
    offset += 4
    if (offset + length > size) throw Error('Incomplete file')
    if (type === 4 && length <= 524288) {
      const b = await bytes(offset, length),
        v = view(b)
      let p = 4 + v.getUint32(0, true)
      const count = v.getUint32(p, true)
      p += 4
      for (let j = 0; j < count && j < 4096; j++) {
        const len = v.getUint32(p, true)
        p += 4
        if (p + len > b.length) throw Error('Invalid tag')
        if (len <= 4096) {
          const t = text(b.subarray(p, p + len)),
            split = t.indexOf('='),
            key = t.slice(0, split).toUpperCase(),
            val = t.slice(split + 1).trim()
          if (split > 0 && val && !tags.has(key)) tags.set(key, val.slice(0, 300))
        }
        p += len
      }
    }
    if (type === 6 && length >= 32) {
      const v = view(await bytes(offset, 8)),
        kind = v.getUint32(0),
        n = v.getUint32(4)
      if (n < 100 && n + 32 <= length && (!picture || kind === 3)) {
        const mime = text(await bytes(offset + 8, n)).toLowerCase()
        const desc = view(await bytes(offset + 8 + n, 4)).getUint32(0)
        const start = offset + n + 32 + desc
        if (start <= offset + length) {
          const len = view(await bytes(start - 4, 4)).getUint32(0)
          if (
            len > 0 &&
            start + len <= offset + length &&
            ['image/jpeg', 'image/png', 'image/webp'].includes(mime)
          )
            picture = { offset: start, length: len, type: mime }
        }
      }
    }
    offset += length
  }
  if (!done || offset >= size) throw Error('No audio frames')
  const artist = tags.get('ARTIST') || tags.get('ALBUMARTIST') || 'Unknown artist'
  return {
    bits,
    rate,
    channels,
    duration: samples / rate,
    picture,
    artist,
    title: tags.get('TITLE') || name.replace(/\.flac$/i, ''),
    album: tags.get('ALBUM') || 'Untitled album',
    albumArtist: tags.get('ALBUMARTIST') || tags.get('ALBUM ARTIST') || artist,
    number: parseInt(tags.get('TRACKNUMBER') || name) || 0,
    disc: parseInt(tags.get('DISCNUMBER') || '1') || 1,
    year: (tags.get('DATE') || tags.get('YEAR') || '').match(/(?:19|20)\d{2}/)?.[0] || '',
  }
}
