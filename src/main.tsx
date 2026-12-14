import { Sharing } from './Sharing'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AudioLines,
  Link2,
  ChevronRight,
  ChevronLeft,
  Heart,
  Library as Books,
  ListMusic,
  Play,
  Pause,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Repeat1,
  Repeat,
  RefreshCw,
  X,
  ListStart,
  Check,
  LogOut,
} from 'lucide-react'
import type { Library, Song } from '../shared/music'
import { time, load, save, albumId, sync, SignIn, acceptLink, InvalidInvitation } from './client'
import { usePlayer } from './player'
import { curve } from './curve'
import '@fontsource/libre-caslon-display/latin-400.css'
import './noir.css'
import './layout.css'

type Panel = 'Listening link' | 'Search' | 'Library' | 'Play queue'
type Tab = 'Albums' | 'Songs' | 'Favourites'
function Icon({
  label,
  click,
  children,
  pressed,
  className = '',
}: {
  label: string
  click: () => void
  children: ReactNode
  pressed?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      className={'ico ' + className}
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={click}
    >
      {children}
    </button>
  )
}
function Cover({ song, main = false, tile = false }: { song: Song; main?: boolean; tile?: boolean }) {
  const [failed, setFailed] = useState('')
  const show = song.cover && song.cover !== failed
  return (
    <span className={main ? 'sleeve' : 'thumb'} data-curve={main ? '.28' : '.38'} ref={curve}>
      {show ? (
        <img
          alt={main ? song.album : ''}
          className="main-cover"
          src={song.cover!}
          loading={main ? 'eager' : 'lazy'}
          onError={() => setFailed(song.cover!)}
        />
      ) : (
        <span className="monogram" aria-label={song.album}>
          <span>{main || tile ? song.album : '13'}</span>
          {main && <small>{song.albumArtist}</small>}
        </span>
      )}
    </span>
  )
}
function Brand() {
  return (
    <>
      <div className="wordmark">TTPD</div>
      <div className="dept">
        The Tortured
        <br />
        Playlists Department
      </div>
    </>
  )
}
function Player({
  data,
  refresh,
  busy,
  notice,
}: {
  data: Library
  refresh: () => void
  busy: boolean
  notice: string
}) {
  const { songs } = data
  const owner = data.source === 'drive' && !data.guest
  const p = usePlayer(songs)
  const { s } = p
  const [vinyl, setVinyl] = useState(() => load('vinyl', true))
  const [panel, setPanel] = useState<Panel | null>(null)
  const sharing = panel === 'Listening link' && owner
  const [query, search] = useState(''),
    [tab, setTab] = useState<Tab>('Albums'),
    [album, setAlbum] = useState('')
  const [queued, queuedSet] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const next = p.order.slice(p.index + 1)
  const albums = Array.from(new Map(songs.map((t) => [albumId(t), t])).values())
  const matches = songs.filter((t) =>
    [t.title, t.album, t.artist].some((field) =>
      field.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  )
  const list =
    panel === 'Search'
      ? matches
      : panel === 'Play queue'
        ? p.order.slice(p.index)
        : album
          ? songs.filter((t) => albumId(t) === album)
          : tab === 'Favourites'
            ? songs.filter((t) => p.likes.includes(t.id))
            : songs
  const title = album ? list[0]?.album : panel
  const duration = Math.round(s.duration)
  const elapsed = Math.min(s.duration, p.elapsed)
  const open = (name: Panel) => {
    search('')
    setAlbum('')
    setPanel(name)
  }
  const close = () => dialog.current?.close()
  useEffect(() => {
    if (!panel) return
    dialog.current?.showModal()
    if (panel === 'Search') dialog.current?.querySelector('input')?.focus()
  }, [panel])
  useEffect(() => {
    dialog.current?.querySelector('.scroll')?.scrollTo(0, 0)
  }, [query, tab, album])
  useEffect(() => {
    const timeout = setTimeout(() => queuedSet(''), 1800)
    return () => clearTimeout(timeout)
  }, [queued])
  function row(t: Song, compact = false) {
    return (
      <div key={t.id} className="song-row">
        <button
          type="button"
          className={'item ' + (t.id === s.id ? 'active' : '')}
          aria-label={'Play ' + t.title + ' from ' + t.album}
          onClick={() => {
            p.select(
              t,
              compact || panel === 'Play queue' ? undefined : panel === 'Search' ? songs : list,
            )
            close()
          }}
        >
          <Cover song={t} />
          <span className="details" title={t.title}>
            {t.title}
            <small>{compact || album ? t.artist : t.album}</small>
          </span>
          <time>{time(Math.round(t.duration))}</time>
        </button>
        {!compact && t.id !== s.id && (
          <Icon
            label={'Play next · ' + t.title}
            click={() => {
              p.addNext(t)
              queuedSet(t.id)
            }}
          >
            {queued === t.id ? <Check /> : <ListStart />}
          </Icon>
        )}
      </div>
    )
  }
  return (
    <div id="noir-player" className={vinyl ? '' : 'plain'}>
      <div className="shade" />
      <header>
        <Brand />
        <nav aria-label="Music">
          {owner && (
            <Icon label="Listening link" click={() => open('Listening link')}>
              <Link2 />
            </Icon>
          )}
          <Icon label="Search" click={() => open('Search')}>
            <Search />
          </Icon>
          <Icon label="Library" click={() => open('Library')}>
            <Books />
          </Icon>
          <Icon label="Play queue" click={() => open('Play queue')}>
            <ListMusic />
          </Icon>
        </nav>
      </header>
      <div className="playing">
        <div className="turntable">
          <button
            type="button"
            title="Toggle vinyl"
            className="jacket"
            aria-label="Show vinyl"
            aria-pressed={vinyl}
            onClick={() => {
              setVinyl(!vinyl)
              save('vinyl', !vinyl)
            }}
          >
            {vinyl && (
              <span className="record" aria-hidden="true">
                <span className="platter">
                  <span>13</span>
                </span>
              </span>
            )}
            <Cover song={s} main />
          </button>
        </div>
        <div className="info">
          <div className="topline">
            <span className="caption">
              <AudioLines />
              Now playing
            </span>
            <Icon className="heart" label="Favourite" click={p.like} pressed={p.likes.includes(s.id)}>
              <Heart />
            </Icon>
          </div>
          <h1
            className={'song ' + (s.title.length > 22 ? 'long' : s.title.length > 10 ? 'medium' : '')}
            aria-live="polite"
          >
            {s.title}
          </h1>
          <div className="artist">{s.artist}</div>
          <div
            className="scrub"
            style={{ '--progress': (100 * elapsed) / s.duration + '%' } as CSSProperties}
          >
            <div className="track">
              <span />
            </div>
            <input
              type="range"
              min="0"
              max={s.duration}
              step=".1"
              value={elapsed}
              aria-label="Track position"
              aria-valuetext={time(elapsed) + ' of ' + time(duration)}
              onChange={(e) => p.seek(e.target.valueAsNumber)}
            />
            <div className="clock">
              <span>{time(elapsed)}</span>
              <span>{time(duration)}</span>
            </div>
          </div>
          <div className="transport">
            <Icon label="Shuffle" click={p.toggleShuffle} pressed={p.shuffle}>
              <Shuffle />
            </Icon>
            <Icon label="Previous track" click={p.previous} className="step">
              <SkipBack />
            </Icon>
            <button
              type="button"
              className="play"
              data-curve=".5"
              ref={curve}
              aria-label={p.playing ? 'Pause' : 'Play'}
              onClick={p.toggle}
            >
              {p.playing ? <Pause /> : <Play />}
            </button>
            <Icon label="Next track" click={p.next} className="step">
              <SkipForward />
            </Icon>
            <Icon label="Repeat track" click={p.toggleRepeat} pressed={p.repeat}>
              {p.repeat ? <Repeat1 /> : <Repeat />}
            </Icon>
          </div>
          <div className="quality" title={'Original FLAC · ' + s.channels + ' channels'}>
            <b>FLAC</b>
            <span>
              {s.bits}-bit · {s.rate / 1000} kHz
            </span>
          </div>
          {p.error && <div role="alert">{p.error}</div>}
        </div>
      </div>
      <footer>
        <div className="nexthead">
          <span>Up next</span>
          <button type="button" onClick={() => open('Play queue')}>
            View queue
            <ChevronRight />
          </button>
        </div>
        <div className="trail">
          {next.length ? (
            next.slice(0, 3).map((t) => row(t, true))
          ) : (
            <button onClick={() => open('Library')}>
              Choose more music <ChevronRight />
            </button>
          )}
        </div>
      </footer>
      <dialog
        ref={dialog}
        onClose={() => setPanel(null)}
        aria-label={title || 'Music'}
        onClick={(e) => {
          if (e.target === dialog.current) close()
        }}
      >
        <div className={sharing ? 'sheet share-sheet' : 'sheet'}>
          <div className="panel-top">
            {album && (
              <Icon label="Back to albums" click={() => setAlbum('')}>
                <ChevronLeft />
              </Icon>
            )}
            <span>{title}</span>
            {panel === 'Library' && !album && !data.guest && (
              <Icon
                label="Sync library"
                click={() => {
                  if (!busy) refresh()
                }}
                className={busy ? 'busy' : ''}
              >
                <RefreshCw />
              </Icon>
            )}
            <Icon label="Close" click={close}>
              <X />
            </Icon>
          </div>
          {sharing ? (
            <div className="scroll">
              <Sharing />
            </div>
          ) : (
            <>
              {panel === 'Search' && (
                <input
                  className="query"
                  type="search"
                  placeholder="Search songs, albums and artists"
                  aria-label="Search music"
                  value={query}
                  onChange={(e) => search(e.currentTarget.value)}
                />
              )}
              {panel === 'Library' && !album && (
                <div className="tabs">
                  {(['Albums', 'Songs', 'Favourites'] as Tab[]).map((t) => (
                    <button key={t} aria-pressed={t === tab} onClick={() => setTab(t)}>
                      {t}
                    </button>
                  ))}
                </div>
              )}
              {panel === 'Library' && notice && (
                <div className="note" role="status">
                  {notice}
                </div>
              )}
              <div className="scroll">
                {panel === 'Library' && tab === 'Albums' && !album ? (
                  <div className="albums">
                    {albums.map((t) => (
                      <button key={albumId(t)} className="tile" onClick={() => setAlbum(albumId(t))}>
                        <Cover song={t} tile />
                        <span>{t.album}</span>
                        <small>
                          {t.albumArtist}
                          {t.year ? ' · ' + t.year : ''}
                        </small>
                      </button>
                    ))}
                  </div>
                ) : (
                  <>
                    {album && !!list.length && (
                      <button
                        className="album-action"
                        onClick={() => {
                          p.select(list[0], list)
                          close()
                        }}
                      >
                        <Play />
                        Play album
                      </button>
                    )}
                    {panel && list.map((t) => row(t))}
                    {!list.length && (
                      <p>
                        {tab === 'Favourites' && panel === 'Library'
                          ? 'Tap the heart on a song to save it here.'
                          : 'No matching songs.'}
                      </p>
                    )}
                  </>
                )}
              </div>
              <div className="note bottom">
                <span>
                  {panel === 'Library' && !album
                    ? albums.length +
                      ' albums · ' +
                      songs.length +
                      ' songs · ' +
                      (data.guest ? 'Guest' : data.source === 'drive' ? 'Google Drive' : 'Local files')
                    : list.length + ' tracks'}
                  {queued ? ' · Queued next' : ''}
                </span>
                {data.source === 'drive' && (
                  <button onClick={signOut}>
                    <LogOut /> {data.guest ? 'Leave' : 'Sign out'}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </dialog>
    </div>
  )
}
async function signOut() {
  const res = await fetch('/api/logout', { method: 'POST', headers: { 'X-TTPD': '1' } })
  if (res.ok) {
    localStorage.removeItem('noir.session')
    localStorage.removeItem('noir.likes')
    location.replace('/')
  }
}
function App() {
  const [data, setData] = useState<Library>(),
    [notice, setNotice] = useState('Opening your library…'),
    [busy, setBusy] = useState(true),
    [login, setLogin] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const [revision, rev] = useState(0)
  async function refresh(update = false) {
    setBusy(true)
    setNotice(update ? 'Syncing library…' : 'Opening your library…')
    try {
      await acceptLink()
      const next = await sync(update, setNotice)
      setData(next)
      setNotice(
        next.skipped
          ? next.skipped + ' files or folders could not be read.'
          : next.songs.length
            ? update
              ? 'Your library is up to date.'
              : ''
            : next.guest
              ? 'No music is available yet.'
              : next.source === 'drive'
                ? 'Sync your shared Music folder to begin.'
                : 'Choose your FLAC folders in music.local.json, then sync.',
      )
      if (update && JSON.stringify(data?.songs) !== JSON.stringify(next.songs)) rev((n) => n + 1)
    } catch (err) {
      if (err instanceof InvalidInvitation) {
        setInvalid(true)
        setLogin(true)
      } else if (err instanceof SignIn) setLogin(true)
      else setNotice(err instanceof Error ? err.message : 'Library unavailable.')
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    void refresh()
    // Opening a new invitation in an existing tab can be a same-document navigation.
    const rejoin = () => {
      if (location.hash.startsWith('#listen=')) location.reload()
    }
    window.addEventListener('hashchange', rejoin)
    return () => window.removeEventListener('hashchange', rejoin)
  }, [])
  if (!login && data?.songs.length)
    return (
      <Player key={revision} data={data} busy={busy} refresh={() => refresh(true)} notice={notice} />
    )
  return (
    <div id="noir-player" className="gate">
      <div className="shade" />
      <Brand />
      {login ? (
        <>
          {invalid && (
            <p>This listening link is invalid or has been turned off. Ask the owner for a new one.</p>
          )}
          {location.search.includes('denied') && <p>Sign-in failed. Use the owner account.</p>}
          <a href="/auth/login">Sign in with Google</a>
        </>
      ) : (
        <>
          <p role="status">{notice}</p>
          {!busy && !data?.guest && (
            <button
              className="album-action"
              onClick={() => refresh(!location.hash.startsWith('#listen='))}
            >
              <RefreshCw />
              {location.hash.startsWith('#listen=') ? 'Retry' : 'Sync library'}
            </button>
          )}
        </>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
