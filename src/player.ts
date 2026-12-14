import { useEffect, useRef, useState } from 'react'
import type { Song } from '../shared/music'
import { firstMix, load, save } from './client'

type Session = { order: string[]; current: string; position: number }
function initial(songs: Song[], scope: string) {
  const saved = load<Session | null>(scope + 'session', null)
  const lookup = new Map(songs.map((s) => [s.id, s]))
  const order = saved?.order.map((id) => lookup.get(id)).filter((s): s is Song => !!s)
  const active = order?.find((t) => t.id === saved?.current)
  if (active && order && saved)
    return {
      order,
      current: active,
      position: Math.max(0, Math.min(saved.position, active.duration - 1)),
    }
  const mix = firstMix(songs)
  return { order: mix, current: mix[0], position: 0 }
}
export function usePlayer(songs: Song[], published: boolean) {
  const scope = published ? 'public.' : ''
  const [state, set] = useState(() => initial(songs, scope))
  const { order, current: s } = state
  const index = order.findIndex((t) => t.id === s.id)
  const [audio] = useState(() => {
    const a = new Audio()
    a.preload = 'metadata'
    return a
  })
  const [playing, setPlaying] = useState(false),
    [elapsed, setElapsed] = useState(state.position)
  const [error, setError] = useState(''),
    [repeat, repeatSet] = useState(false)
  const [shuffle, shuffleSet] = useState(false)
  const before = useRef<Song[]>([])
  const [likes, setLikes] = useState(() => load<string[]>(scope + 'likes', []))
  const lastWrite = useRef(0)
  const audioRoot = location.origin + (published ? '/api/public/start/' : '/api/audio/')
  const source = (song: Song) => audioRoot + song.id
  // Reload before resuming an old redirect. Leave enough time for a full
  // track after a pause, even if the browser keeps its previous media URL.
  const openedAt = useRef(0)
  const stale = () => published && Date.now() - openedAt.current >= 8 * 60_000
  function prepare(song: Song, pos = 0) {
    if (audio.src !== source(song) || audio.error || stale()) {
      openedAt.current = Date.now()
      audio.src = source(song)
    }
    audio.currentTime = pos
  }
  function play() {
    if (stale()) prepare(s, audio.currentTime)
    setError('')
    audio.play().catch((err) => {
      if (err.name !== 'AbortError') setError('Playback failed. Check your connection and try again.')
    })
  }
  function select(song: Song, queue?: Song[]) {
    if (queue) shuffleSet(false)
    const next = queue ?? (order.includes(song) ? order : [...order, song])
    set({ current: song, order: next, position: 0 })
    setElapsed(0)
    prepare(song)
    play()
  }
  function toggle() {
    if (!audio.paused) {
      audio.pause()
      return
    }
    if (!audio.src || audio.error) prepare(s, elapsed)
    play()
  }
  function next() {
    select(order[(index + 1) % order.length])
  }
  function previous() {
    if (audio.currentTime > 4) {
      seek(0)
      return
    }
    select(order[(index + order.length - 1) % order.length])
  }
  function seek(sec: number) {
    const pos = Math.max(0, Math.min(sec, s.duration))
    if (!audio.src || stale() || audio.error) {
      const resume = !audio.paused
      prepare(s, pos)
      if (resume) play()
    } else audio.currentTime = pos
    setElapsed(pos)
  }
  function like() {
    const l = likes.includes(s.id) ? likes.filter((id) => id !== s.id) : likes.concat(s.id)
    save(scope + 'likes', l)
    setLikes(l)
  }
  function toggleShuffle() {
    let list: Song[]
    if (!shuffle) {
      before.current = order
      list = order.filter((t) => t.id !== s.id)
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[list[i], list[j]] = [list[j], list[i]]
      }
      list.unshift(s)
    } else list = before.current
    shuffleSet(!shuffle)
    set({ ...state, order: list })
  }
  function addNext(song: Song) {
    if (song.id === s.id) return
    const list = order.filter((t) => t.id !== song.id)
    list.splice(list.indexOf(s) + 1, 0, song)
    shuffleSet(false)
    set({ ...state, order: list })
  }
  const latest = useRef({ play, toggle, previous, next, seek })
  latest.current = { play, toggle, previous, next, seek }
  useEffect(() => {
    prepare(s, state.position)
    const media = navigator.mediaSession
    if (media) {
      media.setActionHandler('play', () => latest.current.play())
      media.setActionHandler('pause', () => audio.pause())
      media.setActionHandler('nexttrack', () => latest.current.next())
      media.setActionHandler('previoustrack', () => latest.current.previous())
      try {
        media.setActionHandler('seekto', (e) => latest.current.seek(e.seekTime ?? 0))
      } catch {
        /* unsupported */
      }
    }
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('button,input,textarea,select,a')) return
      if (e.code === 'Space') {
        e.preventDefault()
        latest.current.toggle()
      }
      if (e.code === 'ArrowRight') latest.current.seek(audio.currentTime + 10)
      if (e.code === 'ArrowLeft') latest.current.seek(audio.currentTime - 10)
    }
    window.addEventListener('keydown', key)
    return () => {
      audio.pause()
      window.removeEventListener('keydown', key)
    }
  }, [audio])
  useEffect(() => {
    if ('mediaSession' in navigator && 'MediaMetadata' in window)
      navigator.mediaSession.metadata = new MediaMetadata({
        title: s.title,
        album: s.album,
        artist: s.artist,
        artwork: s.cover ? [{ src: s.cover }] : [],
      })
    document.title = s.title + ' · ' + s.artist + ' — TTPD'
  }, [s])
  useEffect(() => {
    function write() {
      if (audio.src === source(s))
        save(scope + 'session', {
          current: s.id,
          order: order.map((t) => t.id),
          position: audio.currentTime,
        })
    }
    audio.ontimeupdate = () => {
      setElapsed(audio.currentTime)
      if (Date.now() - lastWrite.current > 3500) {
        lastWrite.current = Date.now()
        write()
      }
    }
    setPlaying(!audio.paused)
    audio.onplay = () => {
      setPlaying(true)
      setError('')
    }
    audio.onpause = () => {
      setPlaying(false)
      write()
    }
    audio.onended = () => {
      if (repeat) {
        audio.currentTime = 0
        play()
      } else if (index < order.length - 1) next()
      else {
        audio.currentTime = 0
        setPlaying(false)
        write()
      }
    }
    audio.onerror = () => {
      setPlaying(false)
      setError(
        published
          ? 'Playback interrupted. Wait a minute and press play again.'
          : 'Unable to play this FLAC. Retry or refresh the library.',
      )
    }
    write()
    window.addEventListener('pagehide', write)
    return () => {
      write()
      window.removeEventListener('pagehide', write)
    }
  }, [order, s, repeat])
  return {
    s,
    order,
    index,
    elapsed,
    playing,
    error,
    toggle,
    previous,
    next,
    seek,
    select,
    like,
    likes,
    shuffle,
    toggleShuffle,
    repeat,
    toggleRepeat: () => repeatSet(!repeat),
    addNext,
  }
}
