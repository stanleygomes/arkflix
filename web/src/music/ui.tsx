import { Ellipsis, Heart, ListEnd, ListPlus, ListStart, MusicIcon, Pause, Play, Share2, Shuffle, SquareCheck, Trash2 } from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { SketchArrow } from '../components/Sketch'
import { albumTitle, coverUrl, formatTime, type Album, type Artist, type Playlist, type Song } from './api'
import { openAddToPlaylist, Rating, shareSongs, SongSelection, useSelection } from './manage'
import { addToQueue, currentSong, isStarred, playList, playNext, toggle, toggleStar, usePlayer } from './store'

// ---------- capa ----------

export function Cover({
  art,
  size = 300,
  alt = '',
  round = false,
  className = '',
  eager = false,
}: {
  art?: string
  size?: number
  alt?: string
  round?: boolean
  className?: string
  eager?: boolean
}) {
  const src = coverUrl(art, size)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const shape = round ? 'rounded-full' : 'rounded-[10px]'
  return (
    <span
      className={`am-cover relative block overflow-hidden ${shape} bg-muted-bg ${loaded ? '' : 'skel-shimmer'} ${className}`}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
          onLoad={() => setLoaded(true)}
          onError={() => {
            setFailed(true)
            setLoaded(true)
          }}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}
        />
      ) : (
        <span className="absolute inset-0 grid place-items-center text-soft" aria-hidden="true">
          <MusicIcon className="h-1/3 w-1/3 opacity-50" />
        </span>
      )}
    </span>
  )
}

// ---------- equalizador (faixa tocando) ----------

export function Bars({ paused = false }: { paused?: boolean }) {
  return (
    <span className={`am-bars ${paused ? 'is-paused' : ''}`} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  )
}

// ---------- botões ----------

export function StarButton({ id, label, className = '' }: { id: string; label: string; className?: string }) {
  const on = usePlayer((s) => isStarred(id, s))
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        e.preventDefault()
        void toggleStar(id)
      }}
      aria-pressed={on}
      aria-label={on ? `Remover ${label} dos favoritos` : `Favoritar ${label}`}
      title={on ? 'Remover dos favoritos' : 'Favoritar'}
      className={`am-icon-btn ${on ? 'text-accent' : 'text-soft'} ${className}`}
    >
      <Heart className={`h-[18px] w-[18px] ${on ? 'fill-current am-pop' : ''}`} aria-hidden="true" />
    </button>
  )
}

export function PlayActions({ songs, label }: { songs: Song[]; label: string }) {
  const disabled = !songs.length
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <button type="button" disabled={disabled} onClick={() => playList(songs, 0, { shuffle: false })} className="am-btn am-btn--ink">
        <Play className="h-4 w-4 fill-current" aria-hidden="true" />
        Tocar
        <span className="sr-only"> {label}</span>
      </button>
      <button type="button" disabled={disabled} onClick={() => playList(songs, 0, { shuffle: true })} className="am-btn">
        <Shuffle className="h-4 w-4" aria-hidden="true" />
        Aleatório
      </button>
    </div>
  )
}

/** Botão redondo que aparece em cima da capa no hover (estilo Apple Music). */
function CoverPlay({ onPlay, label }: { onPlay: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onPlay()
      }}
      aria-label={`Tocar ${label}`}
      className="am-cover-play"
    >
      <Play className="h-[18px] w-[18px] fill-current translate-x-[1px]" aria-hidden="true" />
    </button>
  )
}

// ---------- menu "..." de uma faixa ----------

function SongMenu({ song, onSelect }: { song: Song; onSelect?: () => void }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; right: number; up: boolean } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)

  // o menu vai pro <body> (portal): dentro da lista virtual cada linha é uma camada
  // própria (transform) e as linhas de baixo pintariam por cima dele
  function place() {
    const r = btn.current?.getBoundingClientRect()
    if (!r) return
    const h = menu.current?.offsetHeight ?? 340
    const up = r.bottom + 4 + h > window.innerHeight - 8 && r.top - 4 - h > 8
    setPos({ top: up ? r.top - 4 - h : r.bottom + 4, right: Math.max(8, window.innerWidth - r.right), up })
  }

  useLayoutEffect(() => {
    if (open) place()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    function close(e: MouseEvent | KeyboardEvent) {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return
      const t = e.target as Node
      if (e instanceof MouseEvent && (menu.current?.contains(t) || btn.current?.contains(t))) return
      setOpen(false)
    }
    const shut = () => setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    window.addEventListener('scroll', shut, true)
    window.addEventListener('resize', shut)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
      window.removeEventListener('scroll', shut, true)
      window.removeEventListener('resize', shut)
    }
  }, [open])
  return (
    <div className="relative">
      <button
        ref={btn}
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          setOpen((v) => !v)
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Mais opções para ${song.title}`}
        className="am-icon-btn text-soft"
      >
        <Ellipsis className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>
      {open &&
        createPortal(
        <div
          ref={menu}
          role="menu"
          className="am-menu am-menu--floating"
          style={{ top: pos?.top ?? -9999, right: pos?.right ?? 0, visibility: pos ? 'visible' : 'hidden' }}
          onClick={(e) => e.stopPropagation()}
        >
          <button role="menuitem" type="button" onClick={() => { playNext([song]); setOpen(false) }}>
            <ListStart className="h-4 w-4" aria-hidden="true" /> Tocar em seguida
          </button>
          <button role="menuitem" type="button" onClick={() => { addToQueue([song]); setOpen(false) }}>
            <ListEnd className="h-4 w-4" aria-hidden="true" /> Adicionar à fila
          </button>
          <button role="menuitem" type="button" onClick={() => { openAddToPlaylist([song]); setOpen(false) }}>
            <ListPlus className="h-4 w-4" aria-hidden="true" /> Adicionar à playlist…
          </button>
          {onSelect && (
            <button role="menuitem" type="button" onClick={() => { onSelect(); setOpen(false) }}>
              <SquareCheck className="h-4 w-4" aria-hidden="true" /> Marcar várias
            </button>
          )}
          <button role="menuitem" type="button" onClick={() => { void shareSongs([song.id], song.title); setOpen(false) }}>
            <Share2 className="h-4 w-4" aria-hidden="true" /> Criar link
          </button>
          <div className="am-menu__rating">
            <span>Nota</span>
            <Rating id={song.id} initial={song.userRating} label={song.title} size="sm" />
          </div>
          <hr />
          {song.albumId && (
            <Link role="menuitem" to={`/music/album/${song.albumId}`} onClick={() => setOpen(false)}>
              Ir para o álbum
            </Link>
          )}
          {song.artistId && (
            <Link role="menuitem" to={`/music/artista/${song.artistId}`} onClick={() => setOpen(false)}>
              Ir para o artista
            </Link>
          )}
        </div>,
          document.body,
        )}
    </div>
  )
}

// ---------- lista de faixas ----------

type Variant = 'album' | 'list'

export const SongRow = memo(function SongRow({
  song,
  index,
  songs,
  variant,
  onDelete,
}: {
  song: Song
  index: number
  songs: Song[]
  variant: Variant
  /** só na lista de Músicas, pra admin: apaga o arquivo do disco */
  onDelete?: (song: Song) => void
}) {
  const isCurrent = usePlayer((s) => currentSong(s)?.id === song.id)
  const playing = usePlayer((s) => isCurrent && s.playing)
  const sel = useSelection()
  const checked = !!sel?.selected.has(index)
  const play = () => (isCurrent ? toggle() : playList(songs, index))
  return (
    <li
      className={`am-row group ${isCurrent ? 'is-current' : ''} ${checked ? 'is-checked' : ''} ${sel?.selecting ? 'is-selecting' : ''}`}
      onDoubleClick={sel?.selecting ? undefined : play}
      onClick={(e) => {
        if (!sel) return
        if ((e.target as HTMLElement).closest('button, a, input, [role="menu"]')) return
        if (sel.selecting || e.ctrlKey || e.metaKey || e.shiftKey) {
          e.preventDefault()
          sel.toggle(index, e.shiftKey)
        }
      }}
    >
      {sel && (
        <label className="am-row__check" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={checked}
            onChange={() => {}}
            onClick={(e) => sel.toggle(index, e.shiftKey)}
            aria-label={`Marcar ${song.title}`}
          />
        </label>
      )}
      <div className="am-row__lead">
        {variant === 'album' ? (
          <span className="am-row__num">{isCurrent ? <Bars paused={!playing} /> : song.track || index + 1}</span>
        ) : (
          <span className="relative block h-11 w-11 shrink-0">
            <Cover art={song.coverArt} size={96} className="h-11 w-11 rounded-[6px]" />
            {isCurrent && (
              <span className="absolute inset-0 grid place-items-center rounded-[6px] bg-black/45 text-white">
                <Bars paused={!playing} />
              </span>
            )}
          </span>
        )}
        <button
          type="button"
          onClick={play}
          aria-label={isCurrent && playing ? `Pausar ${song.title}` : `Tocar ${song.title}`}
          className="am-row__play"
        >
          {isCurrent && playing ? (
            <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4 fill-current" aria-hidden="true" />
          )}
        </button>
      </div>
      <div className="min-w-0 flex-1">
        <p className="am-row__title m-0 truncate">{song.title}</p>
        {variant === 'list' && (
          <p className="m-0 truncate text-[13px] text-soft">
            {song.artistId ? (
              <Link to={`/music/artista/${song.artistId}`} className="text-inherit no-underline hover:underline">
                {song.artist}
              </Link>
            ) : (
              song.artist
            )}
          </p>
        )}
      </div>
      {variant === 'list' && (
        <p className="m-0 hidden min-w-0 flex-1 truncate text-[13px] text-soft md:block">
          {song.albumId ? (
            <Link to={`/music/album/${song.albumId}`} className="text-inherit no-underline hover:underline">
              {albumTitle(song.album, song.title)}
            </Link>
          ) : (
            albumTitle(song.album, '')
          )}
        </p>
      )}
      <StarButton id={song.id} label={song.title} className="am-row__star" />
      {onDelete && (
        <button
          type="button"
          onClick={() => onDelete(song)}
          aria-label={`Apagar ${song.title} do disco`}
          title="Apagar do disco"
          className="am-icon-btn am-row__delete text-soft"
        >
          <Trash2 className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      )}
      <span className="w-11 shrink-0 text-right font-mono text-[12px] tabular-nums text-soft">{formatTime(song.duration)}</span>
      <SongMenu song={song} onSelect={sel ? () => sel.toggle(index) : undefined} />
    </li>
  )
})

export function SongList({
  songs,
  variant = 'list',
  playlist,
  selectable = true,
}: {
  songs: Song[]
  variant?: Variant
  playlist?: Playlist
  selectable?: boolean
}) {
  const list = (
    <ol className="am-list list-none m-0 p-0">
      {songs.map((song, i) => (
        <SongRow key={`${song.id}-${i}`} song={song} index={i} songs={songs} variant={variant} />
      ))}
    </ol>
  )
  return selectable ? (
    <SongSelection songs={songs} playlist={playlist}>
      {list}
    </SongSelection>
  ) : (
    list
  )
}

// ---------- cards ----------

export function AlbumCard({ album, onPlay }: { album: Album; onPlay?: () => void }) {
  const title = albumTitle(album.name, `${album.artist ?? 'Sem álbum'}`)
  return (
    <Link to={`/music/album/${album.id}`} className="am-card group">
      <span className="relative block">
        <Cover art={album.coverArt} size={400} alt="" className="am-card__art aspect-square w-full" />
        {onPlay && <CoverPlay onPlay={onPlay} label={title} />}
      </span>
      <span className="am-card__title">{title}</span>
      <span className="am-card__sub">
        {album.artist}
        {album.year ? ` · ${album.year}` : ''}
      </span>
    </Link>
  )
}

export function ArtistCard({ artist }: { artist: Artist }) {
  return (
    <Link to={`/music/artista/${artist.id}`} className="am-card am-card--artist group">
      <Cover art={artist.coverArt} size={400} round alt="" className="am-card__art aspect-square w-full" />
      <span className="am-card__title text-center">{artist.name}</span>
      {artist.albumCount ? (
        <span className="am-card__sub text-center">
          {artist.albumCount} {artist.albumCount === 1 ? 'álbum' : 'álbuns'}
        </span>
      ) : null}
    </Link>
  )
}

export function PlaylistCard({ playlist, onPlay }: { playlist: Playlist; onPlay?: () => void }) {
  return (
    <Link to={`/music/playlist/${playlist.id}`} className="am-card group">
      <span className="relative block">
        <Cover art={playlist.coverArt} size={400} alt="" className="am-card__art aspect-square w-full" />
        {onPlay && <CoverPlay onPlay={onPlay} label={playlist.name} />}
      </span>
      <span className="am-card__title">{playlist.name}</span>
      <span className="am-card__sub">{playlist.songCount ?? 0} músicas</span>
    </Link>
  )
}

// ---------- prateleira e grade ----------

export function Shelf({
  title,
  href,
  children,
  kicker,
}: {
  title: string
  href?: string
  children: ReactNode
  kicker?: string
}) {
  return (
    <section className="am-shelf">
      <header className="flex items-end justify-between gap-4">
        <div>
          {kicker && <p className="am-kicker m-0">{kicker}</p>}
          <h2 className="font-display text-[26px] font-medium tracking-tight m-0">{title}</h2>
        </div>
        {href && (
          <Link to={href} className="am-link shrink-0 inline-flex items-center">
            Ver tudo
            <SketchArrow />
          </Link>
        )}
      </header>
      <div className="am-shelf__track">{children}</div>
    </section>
  )
}

export function Grid({ children, round = false }: { children: ReactNode; round?: boolean }) {
  return <div className={`am-grid ${round ? 'am-grid--round' : ''}`}>{children}</div>
}

export function CardSkeletons({ count = 6, round = false }: { count?: number; round?: boolean }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="am-card" aria-hidden="true">
          <span className={`skel-shimmer block aspect-square w-full ${round ? 'rounded-full' : 'rounded-[10px]'}`} />
          <span className="skel-shimmer mt-2.5 block h-3.5 w-3/4 rounded" />
          <span className="skel-shimmer mt-1.5 block h-3 w-1/2 rounded" />
        </div>
      ))}
    </>
  )
}

export function RowSkeletons({ count = 8 }: { count?: number }) {
  return (
    <div className="space-y-1" aria-busy="true">
      <span className="sr-only" role="status">Carregando…</span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-2 py-2" aria-hidden="true">
          <span className="skel-shimmer block h-11 w-11 rounded-[6px]" />
          <span className="flex-1 space-y-1.5">
            <span className="skel-shimmer block h-3.5 w-2/5 rounded" />
            <span className="skel-shimmer block h-3 w-1/4 rounded" />
          </span>
        </div>
      ))}
    </div>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-[14px] border border-dashed border-soft p-10 text-center">
      <p className="font-display text-xl text-text m-0">{title}</p>
      {children && <p className="mt-1.5 text-sm text-soft m-0">{children}</p>}
    </div>
  )
}

export function ErrorBox({ error }: { error: unknown }) {
  return (
    <div role="alert" className="rounded-[10px] border border-[var(--error-border)] bg-[var(--error-bg)] p-4 text-sm text-[var(--error-text)]">
      {error instanceof Error ? error.message : 'Algo deu errado.'}
    </div>
  )
}
