import { useQuery } from '@tanstack/react-query'
import {
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Library,
  ListPlus,
  ListMusic,
  LoaderCircle,
  Maximize2,
  MicVocal,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { useNd } from '../lib/useArk'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { albumTitle, coverUrl, formatTime, getLyrics, getSession, saveBookmark, subscribeSession, type LyricLine, type Song } from './api'
import { toast } from './toast'
import './music.css'
import {
  currentSong,
  cycleRepeat,
  getPlayer,
  jumpTo,
  next,
  prev,
  removeFromQueue,
  seek,
  setExpanded,
  setVolume,
  startPlayer,
  toggle,
  toggleMute,
  toggleShuffle,
  usePlayer,
} from './store'
import { ManageHost, openAddToPlaylist, Rating } from './manage'
import { Cover, StarButton } from './ui'

export function useMusicSession() {
  return useSyncExternalStore(subscribeSession, getSession, () => null)
}

// ---------- peças ----------

function Scrubber({ compact = false }: { compact?: boolean }) {
  const live = usePlayer((s) => !!currentSong(s)?.radioUrl)
  if (live) {
    return (
      <div className={`flex w-full items-center gap-2 ${compact ? 'justify-center' : ''}`}>
        <span className="am-live">Ao vivo</span>
      </div>
    )
  }
  return <SeekBar compact={compact} />
}

function SeekBar({ compact }: { compact: boolean }) {
  const time = usePlayer((s) => s.time)
  const duration = usePlayer((s) => s.duration)
  const buffered = usePlayer((s) => s.buffered)
  const [drag, setDrag] = useState<number | null>(null)
  const shown = drag ?? time
  const pct = duration ? (shown / duration) * 100 : 0
  const buf = duration ? Math.min(100, (buffered / duration) * 100) : 0
  return (
    <div className={`flex w-full items-center gap-2.5 ${compact ? '' : 'flex-col !gap-1'}`}>
      {compact && <span className="w-10 text-right font-mono text-[11px] tabular-nums text-soft">{formatTime(shown)}</span>}
      <input
        type="range"
        className="am-range"
        min={0}
        max={duration || 1}
        step={0.5}
        value={shown}
        aria-label="Posição da música"
        aria-valuetext={`${formatTime(shown)} de ${formatTime(duration)}`}
        style={{ '--pct': `${pct}%`, '--buf': `${Math.max(buf, pct)}%` } as CSSProperties}
        onChange={(e) => setDrag(Number(e.target.value))}
        onPointerUp={() => {
          if (drag !== null) seek(drag)
          setDrag(null)
        }}
        onKeyUp={() => {
          if (drag !== null) seek(drag)
          setDrag(null)
        }}
      />
      {compact ? (
        <span className="w-10 font-mono text-[11px] tabular-nums text-soft">{formatTime(duration)}</span>
      ) : (
        <div className="flex w-full justify-between font-mono text-[11px] tabular-nums text-soft">
          <span>{formatTime(shown)}</span>
          <span>-{formatTime(Math.max(0, duration - shown))}</span>
        </div>
      )}
    </div>
  )
}

function VolumeControl({ className = '', btn = 'am-icon-btn' }: { className?: string; btn?: string }) {
  const volume = usePlayer((s) => s.volume)
  const muted = usePlayer((s) => s.muted)
  const v = muted ? 0 : volume
  const Icon = v === 0 ? VolumeX : v < 0.5 ? Volume1 : Volume2
  return (
    <div className={`flex items-center gap-1.5 ${className}`}>
      <button type="button" onClick={toggleMute} className={btn} aria-label={muted ? 'Ligar som' : 'Silenciar'}>
        <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>
      <input
        type="range"
        className="am-range w-24"
        min={0}
        max={1}
        step={0.01}
        value={v}
        aria-label="Volume"
        style={{ '--pct': `${v * 100}%`, '--buf': `${v * 100}%` } as CSSProperties}
        onChange={(e) => setVolume(Number(e.target.value))}
      />
    </div>
  )
}

function PlayPause({ size = 'md', className = '' }: { size?: 'md' | 'lg'; className?: string }) {
  const playing = usePlayer((s) => s.playing)
  const loading = usePlayer((s) => s.loading)
  const icon = size === 'lg' ? 'h-7 w-7' : 'h-5 w-5'
  return (
    <button type="button" onClick={toggle} aria-label={playing ? 'Pausar' : 'Tocar'} className={className}>
      {loading && playing ? (
        <LoaderCircle className={`${icon} animate-spin`} aria-hidden="true" />
      ) : playing ? (
        <Pause className={`${icon} fill-current`} aria-hidden="true" />
      ) : (
        <Play className={`${icon} fill-current translate-x-[1px]`} aria-hidden="true" />
      )}
    </button>
  )
}

function ModeButtons({ btn }: { btn: string }) {
  const shuffle = usePlayer((s) => s.shuffle)
  const repeat = usePlayer((s) => s.repeat)
  return {
    shuffle: (
      <button type="button" onClick={toggleShuffle} aria-pressed={shuffle} aria-label="Aleatório" title="Aleatório" className={btn}>
        <Shuffle className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>
    ),
    repeat: (
      <button
        type="button"
        onClick={cycleRepeat}
        aria-pressed={repeat !== 'off'}
        aria-label={repeat === 'one' ? 'Repetir esta' : repeat === 'all' ? 'Repetir tudo' : 'Repetir desligado'}
        title={repeat === 'one' ? 'Repetir esta' : repeat === 'all' ? 'Repetir tudo' : 'Repetir'}
        className={btn}
      >
        {repeat === 'one' ? (
          <Repeat1 className="h-[18px] w-[18px]" aria-hidden="true" />
        ) : (
          <Repeat className="h-[18px] w-[18px]" aria-hidden="true" />
        )}
      </button>
    ),
  }
}

function Modes({ btn, which }: { btn: string; which: 'shuffle' | 'repeat' }) {
  return ModeButtons({ btn })[which]
}

// ---------- mini player (todas as páginas, logado e com fila) ----------

const MINI_LYRICS_KEY = 'am:mini-lyrics'

function readMiniLyrics(): boolean {
  try {
    return localStorage.getItem(MINI_LYRICS_KEY) === '1'
  } catch {
    return false
  }
}

function activeLyricIndex(lines: LyricLine[], timeSeconds: number): number {
  const ms = timeSeconds * 1000
  let active = -1
  for (let i = 0; i < lines.length; i++) {
    if ((lines[i].start ?? 0) <= ms) active = i
    else break
  }
  return active
}

function MiniLyrics({ song }: { song: Song }) {
  const { data } = useQuery({
    queryKey: ['music', 'lyrics', song.id],
    queryFn: () => getLyrics(song.id),
    staleTime: Infinity,
  })
  const time = usePlayer((s) => s.time)
  if (!data?.synced || !data.lines.length) return null
  const active = activeLyricIndex(data.lines, time)
  if (active < 0) return null
  const text = data.lines[active]?.value?.trim() || '♪'
  return (
    <button
      type="button"
      className="am-bar__lyric"
      onClick={() => setExpanded(true)}
      title="Abrir letra completa"
    >
      <MicVocal className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
      <span>{text}</span>
    </button>
  )
}

export function PlayerBar() {
  const session = useMusicSession()
  const song = usePlayer((s) => currentSong(s))
  const expanded = usePlayer((s) => s.expanded)
  const inApp = useLocation().pathname.startsWith('/music')
  const error = usePlayer((s) => s.error)
  const [miniLyrics, setMiniLyrics] = useState(readMiniLyrics)

  function toggleMiniLyrics() {
    setMiniLyrics((prevState) => {
      const nextState = !prevState
      try {
        localStorage.setItem(MINI_LYRICS_KEY, nextState ? '1' : '0')
      } catch {
        // localStorage indisponível
      }
      return nextState
    })
  }

  useEffect(() => {
    startPlayer()
  }, [])

  const visible = !!session && !!song
  useEffect(() => {
    document.documentElement.classList.toggle('has-music-player', visible)
    return () => document.documentElement.classList.remove('has-music-player')
  }, [visible])

  // espaço = play/pause (fora de campo de texto e de botão focado)
  useEffect(() => {
    if (!visible) return
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null
      if (t && (t.closest('input, textarea, select, button, a, [contenteditable="true"]') || t.isContentEditable)) return
      if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        toggle()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [visible])

  if (!session) return null
  if (!visible || !song) return <ManageHost />

  return (
    <>
      <ManageHost />
      <div className="am-bar" role="region" aria-label="Player do Arkflix Music">
        {miniLyrics && !expanded && <MiniLyrics song={song} />}
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="relative shrink-0 cursor-pointer rounded-[8px] border-0 bg-transparent p-0"
            aria-label="Abrir tocando agora"
          >
            <Cover art={song.coverArt} size={160} className="h-14 w-14 rounded-[8px]" eager />
          </button>
          <div className="min-w-0">
            {!inApp && (
              <Link to="/music/" className="am-bar__app" title="Voltar pro Arkflix Music">
                Arkflix Music <ChevronRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            )}
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="block max-w-full cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[15px] font-semibold text-text"
            >
              {song.title}
            </button>
            <p className="m-0 truncate text-[13px] text-soft">
              {error ? (
                <span className="text-[var(--danger)]">{error}</span>
              ) : song.artistId ? (
                <Link to={`/music/artista/${song.artistId}`} className="text-inherit no-underline hover:underline">
                  {song.artist}
                </Link>
              ) : (
                song.artist
              )}
            </p>
          </div>
          <StarButton id={song.id} label={song.title} className="hidden sm:inline-grid" />
        </div>

        <div className="flex items-center justify-end gap-1 min-[860px]:flex-col min-[860px]:items-stretch min-[860px]:gap-0.5">
          <div className="flex items-center justify-center gap-1 min-[860px]:gap-3">
            <span className="hidden min-[860px]:inline-flex">
              <Modes btn="am-icon-btn text-soft" which="shuffle" />
            </span>
            <button type="button" onClick={prev} className="am-icon-btn text-text hidden sm:inline-grid" aria-label="Anterior">
              <SkipBack className="h-5 w-5 fill-current" aria-hidden="true" />
            </button>
            <PlayPause className="am-play-btn" />
            <button type="button" onClick={next} className="am-icon-btn text-text" aria-label="Próxima">
              <SkipForward className="h-5 w-5 fill-current" aria-hidden="true" />
            </button>
            <span className="hidden min-[860px]:inline-flex">
              <Modes btn="am-icon-btn text-soft" which="repeat" />
            </span>
            <button
              type="button"
              onClick={toggleMiniLyrics}
              aria-pressed={miniLyrics}
              aria-label="Letra no miniplayer"
              title="Letra no miniplayer"
              className="am-icon-btn text-soft min-[860px]:hidden"
            >
              <MicVocal className="h-[17px] w-[17px]" aria-hidden="true" />
            </button>
          </div>
          <div className="hidden min-[860px]:block">
            <Scrubber compact />
          </div>
        </div>

        <div className="hidden items-center justify-end gap-1 min-[860px]:flex">
          <VolumeControl className="text-soft" />
          {!inApp && (
            <Link to="/music/" className="am-icon-btn text-soft" aria-label="Abrir o Arkflix Music" title="Abrir o Arkflix Music">
              <Library className="h-[17px] w-[17px]" aria-hidden="true" />
            </Link>
          )}
          <button
            type="button"
            onClick={toggleMiniLyrics}
            aria-pressed={miniLyrics}
            aria-label="Letra no miniplayer"
            title="Letra no miniplayer"
            className="am-icon-btn text-soft"
          >
            <MicVocal className="h-[17px] w-[17px]" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => setExpanded(true)} className="am-icon-btn text-soft" aria-label="Tocando agora e fila">
            <Maximize2 className="h-[17px] w-[17px]" aria-hidden="true" />
          </button>
        </div>

        <MiniProgress />
      </div>
      {expanded && <NowPlaying />}
    </>
  )
}

function MiniProgress() {
  const pct = usePlayer((s) => (s.duration ? s.time / s.duration : 0))
  return (
    <div className="am-bar__progress" aria-hidden="true">
      <span style={{ transform: `scaleX(${pct})` }} />
    </div>
  )
}

// ---------- tocando agora ----------

type Panel = 'none' | 'queue' | 'lyrics'

function NowPlaying() {
  const song = usePlayer((s) => currentSong(s))
  const playing = usePlayer((s) => s.playing)
  const [panel, setPanel] = useState<Panel>(() => (window.innerWidth >= 900 ? 'queue' : ('none')))
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  if (!song) return null
  const bg = coverUrl(song.coverArt, 300)
  const icon = 'am-now__icon'

  return (
    <div className="am-now" role="dialog" aria-modal="true" aria-label={`Tocando agora: ${song.title}`}>
      <div className="am-now__bg" aria-hidden="true">
        {bg && <img src={bg} alt="" />}
      </div>
      <div className="am-now__shade" aria-hidden="true" />
      <div className="am-now__body">
        <div className="flex items-center justify-between">
          <button ref={closeRef} type="button" onClick={() => setExpanded(false)} className={icon} aria-label="Fechar tocando agora">
            <ChevronDown className="h-6 w-6" aria-hidden="true" />
          </button>
          <p className="am-kicker m-0 !text-white/70">Tocando agora</p>
          <div className="flex gap-1">
            <button
              type="button"
              className={icon}
              aria-pressed={panel === 'lyrics'}
              aria-label="Letra"
              onClick={() => setPanel((p) => (p === 'lyrics' ? ('none') : 'lyrics'))}
            >
              <MicVocal className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={icon}
              aria-pressed={panel === 'queue'}
              aria-label="Fila"
              onClick={() => setPanel((p) => (p === 'queue' ? ('none') : 'queue'))}
            >
              <ListMusic className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="am-now__main overflow-y-auto">
          <div className={`grid gap-6 ${panel === 'queue' || panel === 'lyrics' ? 'max-[899px]:hidden' : ''}`}>
            <Cover
              art={song.coverArt}
              size={800}
              eager
              alt={`Capa de ${albumTitle(song.album, song.title)}`}
              className={`am-now__art aspect-square ${playing ? '' : 'is-paused'}`}
            />
            <div className="mx-auto grid w-full max-w-[520px] gap-5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="m-0 truncate text-[22px] font-bold leading-tight !text-white">{song.title}</h2>
                  <p className="m-0 truncate text-[17px] text-white/70">
                    {song.artistId ? (
                      <Link to={`/music/artista/${song.artistId}`} onClick={() => setExpanded(false)} className="text-inherit no-underline hover:underline">
                        {song.artist}
                      </Link>
                    ) : (
                      song.artist
                    )}
                    {song.albumId && albumTitle(song.album, '') && (
                      <>
                        {' — '}
                        <Link to={`/music/album/${song.albumId}`} onClick={() => setExpanded(false)} className="text-inherit no-underline hover:underline">
                          {albumTitle(song.album, '')}
                        </Link>
                      </>
                    )}
                  </p>
                </div>
                {!song.radioUrl && (
                  <StarButton id={song.id} label={song.title} className="!text-white hover:!bg-white/15 [&[aria-pressed=true]]:!text-[var(--accent)]" />
                )}
              </div>
              {!song.radioUrl && <NowExtras song={song} />}
              <Scrubber />
              <div className="flex items-center justify-between">
                <Modes btn={icon} which="shuffle" />
                <button type="button" onClick={prev} className={`${icon} !h-14 !w-14`} aria-label="Anterior">
                  <SkipBack className="h-7 w-7 fill-current" aria-hidden="true" />
                </button>
                <PlayPause size="lg" className={`${icon} am-now__big`} />
                <button type="button" onClick={next} className={`${icon} !h-14 !w-14`} aria-label="Próxima">
                  <SkipForward className="h-7 w-7 fill-current" aria-hidden="true" />
                </button>
                <Modes btn={icon} which="repeat" />
              </div>
              <VolumeControl btn={icon} className="justify-center [&_.am-range]:w-full [&_.am-range]:max-w-[300px]" />
            </div>
          </div>

          {(panel === 'queue' || panel === 'lyrics') && (
            <div className="min-w-0">
              {/* fila e letra se trocam pelos ícones do topo; no celular, o X volta pra capa */}
              <div className="mb-2 flex justify-end min-[900px]:hidden">
                <button type="button" className={icon} aria-label="Voltar à capa" onClick={() => setPanel('none')}>
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              {panel === 'queue' ? <QueuePanel /> : <LyricsPanel song={song} />}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function QueuePanel() {
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const listRef = useRef<HTMLOListElement>(null)
  const upcoming = useMemo(() => queue.slice(index + 1, index + 101), [queue, index])

  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 })
  }, [index])

  return (
    <div className="am-now__panel">
      <p className="am-kicker m-0 mb-2 !text-white/60">
        A seguir · {queue.length - index - 1} {queue.length - index - 1 === 1 ? 'música' : 'músicas'}
      </p>
      {upcoming.length ? (
        <ol ref={listRef} className="list-none m-0 p-0">
          {upcoming.map((s, i) => (
            <QueueRow key={`${s.id}-${index + 1 + i}`} song={s} at={index + 1 + i} />
          ))}
        </ol>
      ) : (
        <p className="text-white/60 text-sm">Nada na fila depois desta.</p>
      )}
    </div>
  )
}

function QueueRow({ song, at }: { song: Song; at: number }) {
  return (
    <li className="am-row group">
      <button
        type="button"
        onClick={() => jumpTo(at)}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 border-0 bg-transparent p-0 text-left text-inherit"
        aria-label={`Tocar ${song.title}`}
      >
        <Cover art={song.coverArt} size={96} className="h-11 w-11 shrink-0 rounded-[6px]" />
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-medium">{song.title}</span>
          <span className="block truncate text-[13px] text-soft">{song.artist}</span>
        </span>
      </button>
      <span className="font-mono text-[12px] tabular-nums text-soft">{formatTime(song.duration)}</span>
      <button type="button" onClick={() => removeFromQueue(at)} className="am-now__icon !h-8 !w-8 opacity-60 hover:opacity-100" aria-label={`Tirar ${song.title} da fila`}>
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </li>
  )
}

function LyricsPanel({ song }: { song: Song }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['music', 'lyrics', song.id],
    queryFn: () => getLyrics(song.id),
    staleTime: Infinity,
  })
  const time = usePlayer((s) => s.time)
  const boxRef = useRef<HTMLDivElement>(null)
  const lines = data?.lines ?? []
  const active = data?.synced ? activeLyricIndex(lines, time) : -1

  useEffect(() => {
    if (active < 0 || !boxRef.current) return
    const el = boxRef.current.querySelector<HTMLElement>(`[data-line="${active}"]`)
    if (el) boxRef.current.scrollTo({ top: el.offsetTop - boxRef.current.clientHeight / 3, behavior: 'smooth' })
  }, [active])

  if (isLoading) return <p className="text-white/60">Buscando a letra…</p>
  if (isError || !lines.length) {
    return (
      <div className="am-now__panel grid place-items-center py-16 text-center">
        <p className="m-0 text-lg font-semibold">Sem letra pra esta.</p>
        <p className="m-0 mt-1 text-sm text-white/60">O servidor não tem a letra desta música.</p>
      </div>
    )
  }
  return (
    <div ref={boxRef} className="am-now__panel relative pr-2">
      {lines.map((l, i) => (
        <p
          key={i}
          data-line={i}
          className={`am-lyric ${!data?.synced ? '!text-white/85 !text-[18px] !font-medium !cursor-default' : i === active ? 'is-on' : i < active ? 'is-past' : ''}`}
          onClick={() => data?.synced && l.start !== undefined && seek(l.start / 1000)}
        >
          {l.value || '♪'}
        </p>
      ))}
    </div>
  )
}

function NowExtras({ song }: { song: Song }) {
  const nd = useNd()
  const [saved, setSaved] = useState(false)
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Rating id={song.id} initial={song.userRating} label={song.title} size="sm" tone="light" />
      <div className="flex gap-1">
        <button type="button" className="am-now__chip" onClick={() => openAddToPlaylist([song])}>
          <ListPlus className="h-4 w-4" aria-hidden="true" /> Playlist
        </button>
        <button
          type="button"
          className="am-now__chip"
          title={`Guarda este ponto ${nd.no} (Gerenciar › Marcadores)`}
          onClick={async () => {
            try {
              await saveBookmark(song.id, getPlayer().time)
              setSaved(true)
              toast(`Marcado em ${formatTime(getPlayer().time)}.`)
              setTimeout(() => setSaved(false), 2000)
            } catch {
              toast('Não deu pra salvar o marcador.', 'error')
            }
          }}
        >
          {saved ? <Check className="h-4 w-4" aria-hidden="true" /> : <BookmarkPlus className="h-4 w-4" aria-hidden="true" />} Marcar
        </button>
      </div>
    </div>
  )
}
