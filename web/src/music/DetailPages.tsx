import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ArrowUpDown, Check, CircleMinus, GripVertical, LoaderCircle, Pencil, Play, Shuffle, Trash } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  albumTitle,
  canEdit,
  coverUrl,
  deletePlaylist,
  formatTime,
  setPlaylistSongs,
  type Playlist,
  formatLong,
  getAlbum,
  getArtist,
  getArtistInfo,
  getPlaylist,
  getTopSongs,
  plainText,
  plural,
  type Song,
} from './api'
import { playAlbum } from './HomePage'
import { useNd } from '../lib/useArk'
import { confirmAction, invalidatePlaylists, openPlaylistForm, Rating } from './manage'
import { toast } from './toast'
import { MusicLayout } from './MusicLayout'
import { playList } from './store'
import { AlbumCard, ArtistCard, Cover, ErrorBox, PlayActions, RowSkeletons, Shelf, SongList, StarButton } from './ui'

function totalDuration(songs: Song[]): number {
  return songs.reduce((sum, s) => sum + (s.duration || 0), 0)
}

function DetailHero({
  art,
  kicker,
  title,
  subtitle,
  meta,
  songs,
  starId,
  extra,
  below,
}: {
  art?: string
  kicker: string
  title: string
  subtitle?: React.ReactNode
  meta?: string
  songs: Song[]
  starId?: string
  extra?: React.ReactNode
  below?: React.ReactNode
}) {
  const wash = coverUrl(art, 300)
  return (
    <section className="am-hero">
      <div className="am-hero__wash" aria-hidden="true">{wash && <img src={wash} alt="" />}</div>
      <Cover art={art} size={800} eager alt={`Capa de ${title}`} className="am-hero-art aspect-square w-[min(260px,70vw)] mx-auto sm:w-full" />
      <div className="space-y-3 text-center sm:text-left">
        <p className="am-kicker m-0">{kicker}</p>
        <h1 className="font-display text-[34px] sm:text-[46px] font-medium leading-[1.04] tracking-tight m-0 [text-wrap:balance]">{title}</h1>
        {subtitle && <div className="text-[19px] font-medium text-accent-dark">{subtitle}</div>}
        {meta && <p className="m-0 text-sm text-soft">{meta}</p>}
        {below}
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2 sm:justify-start">
          <PlayActions songs={songs} label={title} />
          {starId && <StarButton id={starId} label={title} className="!h-11 !w-11 border border-outline bg-card" />}
          {extra}
        </div>
      </div>
    </section>
  )
}

function Footer({ songs, extra }: { songs: Song[]; extra?: string }) {
  return (
    <p className="m-0 pt-1 text-sm text-soft">
      {plural(songs.length, 'música', 'músicas')}, {formatLong(totalDuration(songs))}
      {extra ? ` · ${extra}` : ''}
    </p>
  )
}

// ---------- álbum ----------

export function AlbumPage() {
  const { id = '' } = useParams()
  const q = useQuery({ queryKey: ['music', 'album', id], queryFn: () => getAlbum(id) })
  const album = q.data
  const songs = useMemo(() => album?.song ?? [], [album])
  const title = album ? albumTitle(album.name, songs[0]?.title ?? 'Sem álbum') : 'Álbum'
  const more = useQuery({
    queryKey: ['music', 'artist', album?.artistId],
    queryFn: () => getArtist(album!.artistId!),
    enabled: !!album?.artistId,
  })
  const others = (more.data?.album ?? []).filter((a) => a.id !== id)
  const discs = new Set(songs.map((s) => s.discNumber || 1))

  return (
    <MusicLayout title={title}>
      {q.isError && <ErrorBox error={q.error} />}
      {!album && q.isError ? null : q.isLoading || !album ? (
        <div className="am-hero">
          <span className="skel-shimmer block aspect-square w-[min(260px,70vw)] rounded-[10px] mx-auto sm:w-full" />
          <div className="space-y-3">
            <span className="skel-shimmer block h-10 w-2/3 rounded" />
            <span className="skel-shimmer block h-5 w-1/3 rounded" />
          </div>
        </div>
      ) : (
        <>
          <DetailHero
            art={album.coverArt}
            kicker={songs.length === 1 ? 'Single' : 'Álbum'}
            title={title}
            subtitle={
              album.artistId ? (
                <Link to={`/music/artista/${album.artistId}`} className="text-inherit no-underline hover:underline">
                  {album.artist}
                </Link>
              ) : (
                album.artist
              )
            }
            meta={[album.genre, album.year].filter(Boolean).join(' · ')}
            songs={songs}
            starId={album.id}
            below={
              <div className="flex justify-center sm:justify-start">
                <Rating id={album.id} initial={album.userRating} label={title} />
              </div>
            }
          />
          <section className="space-y-2">
            {[...discs].length > 1 ? (
              [...discs].sort().map((d) => (
                <div key={d} className="space-y-1">
                  <p className="am-kicker m-0 pt-3">Disco {d}</p>
                  <SongList songs={songs.filter((s) => (s.discNumber || 1) === d)} variant="album" />
                </div>
              ))
            ) : (
              <SongList songs={songs} variant="album" />
            )}
            <Footer songs={songs} extra={album.year ? String(album.year) : undefined} />
          </section>
        </>
      )}
      {others.length > 0 && (
        <Shelf title={`Mais de ${album?.artist}`} href={`/music/artista/${album?.artistId}`}>
          {others.map((a) => (
            <AlbumCard key={a.id} album={a} onPlay={() => void playAlbum(a)} />
          ))}
        </Shelf>
      )}
    </MusicLayout>
  )
}

// ---------- playlist ----------

export function PlaylistPage() {
  const nd = useNd()
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['music', 'playlist', id], queryFn: () => getPlaylist(id) })
  const pl = q.data
  const songs = useMemo(() => pl?.entry ?? [], [pl])
  const editable = canEdit(pl)
  const [editing, setEditing] = useState(false)
  const [filter, setFilter] = useState('')
  const shown = useMemo(() => {
    const t = filter.trim().toLowerCase()
    if (!t) return songs
    return songs.filter((s) => `${s.title} ${s.artist} ${s.album}`.toLowerCase().includes(t))
  }, [songs, filter])

  const iconBtn = 'am-icon-btn !h-11 !w-11 border border-outline bg-card text-soft'

  return (
    <MusicLayout title={pl?.name ?? 'Playlist'}>
      {q.isError && <ErrorBox error={q.error} />}
      {!pl && q.isError ? null : q.isLoading || !pl ? (
        <RowSkeletons />
      ) : (
        <>
          <DetailHero
            art={pl.coverArt}
            kicker={pl.public ? 'Playlist pública' : 'Playlist'}
            title={pl.name}
            subtitle={pl.owner ? <span className="text-soft">de {pl.owner}</span> : undefined}
            meta={pl.comment || `Atualizada em ${pl.changed ? new Date(pl.changed).toLocaleDateString('pt-BR') : '—'}`}
            songs={songs}
            extra={
              <>
                {editable && (
                  <>
                    <button type="button" className={iconBtn} title="Editar nome e descrição" aria-label="Editar nome e descrição" onClick={() => openPlaylistForm(pl)}>
                      <Pencil className="h-[18px] w-[18px]" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={`${iconBtn} hover:!text-[var(--danger)]`}
                      title="Excluir playlist"
                      aria-label="Excluir playlist"
                      onClick={() =>
                        confirmAction(
                          'Excluir playlist?',
                          `“${pl.name}” some ${nd.do}. As músicas continuam na biblioteca.`,
                          'Excluir',
                          async () => {
                            await deletePlaylist(pl.id)
                            invalidatePlaylists(qc)
                            toast(`“${pl.name}” excluída.`)
                            navigate('/music/playlists', { replace: true })
                          },
                        )
                      }
                    >
                      <Trash className="h-[18px] w-[18px]" aria-hidden="true" />
                    </button>
                  </>
                )}
              </>
            }
          />
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {songs.length > 12 && !editing ? (
                <input
                  type="search"
                  className="input w-full sm:w-[320px]"
                  placeholder="Filtrar nesta playlist"
                  aria-label="Filtrar nesta playlist"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              ) : (
                <span />
              )}
              {editable && songs.length > 0 && (
                <button
                  type="button"
                  className={`am-btn !min-w-0 !min-h-[38px] !px-3.5 !text-[14px] ${editing ? 'am-btn--ink' : ''}`}
                  onClick={() => {
                    setFilter('')
                    setEditing((v) => !v)
                  }}
                >
                  {editing ? <Check className="h-4 w-4" aria-hidden="true" /> : <ArrowUpDown className="h-4 w-4" aria-hidden="true" />}
                  {editing ? 'Concluir' : 'Ordenar e remover'}
                </button>
              )}
            </div>
            {editing ? (
              <EditTracks playlist={pl} songs={songs} />
            ) : (
              // filtrada, a remoção em lote reescreveria a lista só com o filtro: desliga
              <SongList songs={shown} playlist={filter ? undefined : pl} />
            )}
            <Footer songs={songs} />
          </section>
        </>
      )}
    </MusicLayout>
  )
}

/** Modo edição: arrasta (ou setas) pra reordenar, menos pra tirar. Salva sozinho. */
function EditTracks({ playlist, songs }: { playlist: Playlist; songs: Song[] }) {
  const nd = useNd()
  const qc = useQueryClient()
  const [items, setItems] = useState(() => songs.map((s, i) => ({ key: `${s.id}-${i}`, song: s })))
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [dragging, setDragging] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const latest = useRef(items)

  async function flush() {
    window.clearTimeout(timer.current)
    timer.current = undefined
    setState('saving')
    try {
      await setPlaylistSongs(playlist.id, latest.current.map((i) => i.song.id))
      setState('saved')
      invalidatePlaylists(qc, playlist.id)
    } catch {
      setState('error')
      toast('Não deu pra salvar a ordem. Tente de novo.', 'error')
    }
  }

  // sai do modo edição com alteração pendente: grava antes
  useEffect(() => () => {
    if (timer.current !== undefined) void flush()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function commit(next: typeof items) {
    latest.current = next
    setItems(next)
    setState('saving')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void flush(), 700)
  }

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= items.length) return
    const next = items.slice()
    const [it] = next.splice(from, 1)
    next.splice(to, 0, it)
    commit(next)
  }

  return (
    <div className="space-y-2">
      <p className="m-0 flex items-center gap-2 text-[13px] text-soft" role="status">
        {state === 'saving' ? (
          <>
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Salvando {nd.no}…
          </>
        ) : state === 'saved' ? (
          <>
            <Check className="h-3.5 w-3.5 text-moss" aria-hidden="true" /> Salvo
          </>
        ) : state === 'error' ? (
          'Falhou ao salvar.'
        ) : (
          'Arraste pela alça (ou use as setas) e toque no − pra tirar.'
        )}
      </p>
      <ol className="am-list list-none m-0 p-0">
        {items.map(({ key, song }, i) => (
          <li
            key={key}
            className={`am-row am-row--edit ${dragging === i ? 'is-dragging' : ''} ${over === i && dragging !== null && dragging !== i ? (dragging < i ? 'is-over-after' : 'is-over-before') : ''}`}
            draggable
            onDragStart={(e) => {
              setDragging(i)
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', String(i))
            }}
            onDragOver={(e) => {
              e.preventDefault()
              setOver(i)
            }}
            onDragEnd={() => {
              setDragging(null)
              setOver(null)
            }}
            onDrop={(e) => {
              e.preventDefault()
              if (dragging !== null) move(dragging, i)
              setDragging(null)
              setOver(null)
            }}
          >
            <button
              type="button"
              className="am-icon-btn text-[var(--danger)]"
              aria-label={`Tirar ${song.title} da playlist`}
              onClick={() => commit(items.filter((_, j) => j !== i))}
            >
              <CircleMinus className="h-5 w-5" aria-hidden="true" />
            </button>
            <Cover art={song.coverArt} size={96} className="h-11 w-11 shrink-0 rounded-[6px]" />
            <div className="min-w-0 flex-1">
              <p className="am-row__title m-0 truncate">{song.title}</p>
              <p className="m-0 truncate text-[13px] text-soft">{song.artist}</p>
            </div>
            <span className="font-mono text-[12px] tabular-nums text-soft max-sm:hidden">{formatTime(song.duration)}</span>
            <button type="button" className="am-icon-btn text-soft" aria-label={`Subir ${song.title}`} disabled={i === 0} onClick={() => move(i, i - 1)}>
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" className="am-icon-btn text-soft" aria-label={`Descer ${song.title}`} disabled={i === items.length - 1} onClick={() => move(i, i + 1)}>
              <ArrowDown className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="am-grip max-sm:hidden" aria-hidden="true" title="Arraste">
              <GripVertical className="h-5 w-5" />
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

// ---------- artista ----------

export function ArtistPage() {
  const { id = '' } = useParams()
  const q = useQuery({ queryKey: ['music', 'artist', id], queryFn: () => getArtist(id) })
  const info = useQuery({ queryKey: ['music', 'artist-info', id], queryFn: () => getArtistInfo(id), staleTime: 30 * 60_000 })
  const artist = q.data
  const top = useQuery({
    queryKey: ['music', 'top', artist?.name],
    queryFn: () => getTopSongs(artist!.name),
    enabled: !!artist?.name,
  })
  // top do Last.fm costuma vir vazio numa biblioteca pequena: junta as faixas dos álbuns
  const albumSongs = useQuery({
    queryKey: ['music', 'artist-songs', id, artist?.album?.map((a) => a.id).join()],
    queryFn: async () => {
      const albums = await Promise.all((artist?.album ?? []).slice(0, 12).map((a) => getAlbum(a.id)))
      return albums.flatMap((a) => a.song ?? []).filter((s) => s.artistId === id || s.artist === artist?.name)
    },
    enabled: !!artist?.album?.length,
  })
  const songs = (top.data?.length ? top.data : albumSongs.data) ?? []
  const [bioOpen, setBioOpen] = useState(false)
  const bio = plainText(info.data?.biography)
  const similar = (info.data?.similarArtist ?? []).filter((a) => a.id !== id)
  const img = coverUrl(artist?.coverArt, 1200)
  const albums = artist?.album ?? []
  const latest = useMemo(() => [...albums].sort((a, b) => (b.year || 0) - (a.year || 0)), [albums])

  return (
    <MusicLayout title={artist?.name ?? 'Artista'}>
      {q.isError && <ErrorBox error={q.error} />}
      <section className="am-artist-hero">
        <div className="am-artist-hero__img" aria-hidden="true">
          {img && <img src={img} alt="" />}
        </div>
        <div className="space-y-4">
          <p className="am-kicker m-0 !text-white/75">Artista</p>
          <h1 className="font-display text-[44px] sm:text-[64px] font-medium leading-[0.98] tracking-tight m-0 !text-white">
            {artist?.name ?? (q.isError ? 'Artista' : <span className="skel-shimmer inline-block h-14 w-64 rounded" />)}
          </h1>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="am-btn am-btn--ink !bg-white !text-[#1f1e1b] !border-white" disabled={!songs.length} onClick={() => playList(songs, 0, { shuffle: false })}>
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              Tocar
            </button>
            <button type="button" className="am-btn !bg-white/15 !text-white !border-white/30 backdrop-blur" disabled={!songs.length} onClick={() => playList(songs, 0, { shuffle: true })}>
              <Shuffle className="h-4 w-4" aria-hidden="true" />
              Aleatório
            </button>
            {artist && <StarButton id={artist.id} label={artist.name} className="!h-11 !w-11 !text-white bg-white/15 [&[aria-pressed=true]]:!text-[var(--accent)]" />}
            {artist && <Rating id={artist.id} initial={artist.userRating} label={artist.name} tone="light" />}
          </div>
        </div>
      </section>

      {!(q.isError && !artist) && (
        <section className="space-y-3">
          <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Músicas</h2>
          {q.isLoading || albumSongs.isLoading || top.isLoading ? <RowSkeletons count={5} /> : <SongList songs={songs.slice(0, 10)} />}
        </section>
      )}

      {latest.length > 0 && (
        <Shelf title="Álbuns" kicker="Discografia">
          {latest.map((a) => (
            <AlbumCard key={a.id} album={a} onPlay={() => void playAlbum(a)} />
          ))}
        </Shelf>
      )}

      {bio && (
        <section className="space-y-3">
          <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Sobre</h2>
          <div className="rounded-[16px] border border-outline bg-card p-5">
            <p className={`m-0 text-[15px] leading-relaxed text-body ${bioOpen ? '' : 'line-clamp-4'}`}>{bio}</p>
            {bio.length > 320 && (
              <button type="button" className="am-link mt-2 cursor-pointer border-0 bg-transparent p-0" onClick={() => setBioOpen((v) => !v)}>
                {bioOpen ? 'Mostrar menos' : 'Ler mais'}
              </button>
            )}
          </div>
        </section>
      )}

      {similar.length > 0 && (
        <Shelf title="Artistas parecidos" kicker="Na sua biblioteca">
          {similar.map((a) => (
            <ArtistCard key={a.id} artist={a} />
          ))}
        </Shelf>
      )}
    </MusicLayout>
  )
}
