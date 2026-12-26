import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { Plus, Search } from 'lucide-react'
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { hideArkItem } from '../lib/ark'
import { useArk } from '../lib/useArk'
import {
  albumTitle,
  deleteSongFile,
  getAllAlbums,
  getAllSongs,
  getArtists,
  getPlaylists,
  getStarred,
  isAdmin,
  search,
  startScan,
  type AlbumListType,
  type Song,
} from './api'
import { playAlbum, playPlaylist } from './HomePage'
import { confirmAction, openPlaylistForm, SongSelection } from './manage'
import { MusicLayout, PageTitle } from './MusicLayout'
import { playList } from './store'
import { toast } from './toast'
import {
  AlbumCard,
  ArtistCard,
  CardSkeletons,
  Cover,
  Empty,
  ErrorBox,
  Grid,
  PlayActions,
  PlaylistCard,
  RowSkeletons,
  SongList,
  SongRow,
} from './ui'

function norm(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

function FilterInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="relative block w-full sm:w-[280px]">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-soft" aria-hidden="true" />
      <input
        type="search"
        className="input w-full !pl-9"
        placeholder={label}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}

// ---------- álbuns ----------

const ORDERS: Array<[Exclude<AlbumListType, 'random'>, string]> = [
  ['alphabeticalByName', 'A–Z'],
  ['newest', 'Adicionados'],
  ['recent', 'Tocados'],
  ['frequent', 'Mais tocados'],
]

export function AlbumsPage() {
  const [params, setParams] = useSearchParams()
  const order = ORDERS.find(([k]) => k === params.get('ordem'))?.[0] ?? 'alphabeticalByName'
  const q = useQuery({ queryKey: ['music', 'albums', 'all', order], queryFn: () => getAllAlbums(order) })
  const albums = q.data ?? []

  return (
    <MusicLayout title="Álbuns">
      <PageTitle kicker="Biblioteca" title="Álbuns" />
      <div className="am-nav w-fit max-md:w-full" role="group" aria-label="Ordenar">
        {ORDERS.map(([k, label]) => (
          <a
            key={k}
            href={`?ordem=${k}`}
            // no celular só cabem três sem rolar de lado
            className={k === 'recent' ? 'max-md:!hidden' : ''}
            aria-current={order === k ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault()
              setParams({ ordem: k }, { replace: true })
            }}
          >
            {label}
          </a>
        ))}
      </div>
      {q.isError && <ErrorBox error={q.error} />}
      <Grid>
        {q.isLoading ? (
          <CardSkeletons count={10} />
        ) : (
          albums.map((a) => <AlbumCard key={a.id} album={a} onPlay={() => void playAlbum(a)} />)
        )}
      </Grid>
      {q.isSuccess && !albums.length && <Empty title="Nenhum álbum">Nenhum álbum na biblioteca.</Empty>}
    </MusicLayout>
  )
}

// ---------- artistas ----------

export function ArtistsPage() {
  const q = useQuery({ queryKey: ['music', 'artists'], queryFn: getArtists })
  const artists = q.data ?? []
  return (
    <MusicLayout title="Artistas">
      <PageTitle kicker="Biblioteca" title="Artistas" />
      {q.isError && <ErrorBox error={q.error} />}
      <Grid round>
        {q.isLoading ? <CardSkeletons count={10} round /> : artists.map((a) => <ArtistCard key={a.id} artist={a} />)}
      </Grid>
      {q.isSuccess && !artists.length && <Empty title="Nenhum artista">Nenhum artista na biblioteca.</Empty>}
    </MusicLayout>
  )
}

// ---------- playlists ----------

export function PlaylistsPage() {
  const q = useQuery({ queryKey: ['music', 'playlists'], queryFn: getPlaylists })
  return (
    <MusicLayout title="Playlists">
      <PageTitle kicker="Biblioteca" title="Playlists">
        <button type="button" className="am-btn am-btn--ink" onClick={() => openPlaylistForm()}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Nova playlist
        </button>
      </PageTitle>
      {q.isError && <ErrorBox error={q.error} />}
      <Grid>
        {q.isLoading ? (
          <CardSkeletons count={10} />
        ) : (
          q.data?.map((p) => <PlaylistCard key={p.id} playlist={p} onPlay={() => void playPlaylist(p)} />)
        )}
      </Grid>
      {q.isSuccess && !q.data.length && <Empty title="Sem playlists">Crie a primeira no botão “Nova playlist”.</Empty>}
    </MusicLayout>
  )
}

// ---------- músicas (lista virtual) ----------

type SongSort = 'title' | 'artist' | 'recent'

export function SongsPage() {
  const q = useQuery({ queryKey: ['music', 'songs'], queryFn: getAllSongs, staleTime: 5 * 60_000 })
  const admin = useQuery({ queryKey: ['music', 'admin'], queryFn: isAdmin, staleTime: 10 * 60_000 }).data ?? false
  const qc = useQueryClient()
  const ark = useArk()
  const onDelete = useCallback(
    (song: Song) =>
      confirmAction(
        ark.isArk ? 'Esconder da biblioteca?' : 'Apagar do disco?',
        ark.isArk
          ? `“${song.title}” sai da biblioteca e vai pra pasta de escondidos. Dá pra restaurar em Servidor.`
          : `“${song.title}”${song.artist ? ` de ${song.artist}` : ''} some do servidor de vez: o arquivo é apagado, sem lixeira.`,
        ark.isArk ? 'Esconder' : 'Apagar',
        async () => {
          await (ark.isArk ? hideArkItem(song.id) : deleteSongFile(song.id))
          // tira da lista já; o scan rápido tira do Navidrome (playlists, álbum)
          qc.setQueryData<Song[]>(['music', 'songs'], (old) => old?.filter((s) => s.id !== song.id))
          void startScan().catch(() => {})
          toast(`“${song.title}” ${ark.isArk ? 'escondida' : 'apagada'}.`)
        },
      ),
    [qc, ark.isArk],
  )
  const [filter, setFilter] = useState('')
  const [sort, setSort] = useState<SongSort>('title')
  const deferred = useDeferredValue(filter)
  const songs = useMemo(() => {
    const t = norm(deferred.trim())
    let list = q.data ?? []
    if (t) list = list.filter((s) => norm(`${s.title} ${s.artist} ${s.album}`).includes(t))
    const sorted = list.slice()
    if (sort === 'title') sorted.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'))
    if (sort === 'artist') sorted.sort((a, b) => (a.artist || '').localeCompare(b.artist || '', 'pt-BR') || a.title.localeCompare(b.title, 'pt-BR'))
    if (sort === 'recent') sorted.reverse()
    return sorted
  }, [q.data, deferred, sort])

  return (
    <MusicLayout title="Músicas">
      <PageTitle kicker="Biblioteca" title="Músicas" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PlayActions songs={songs} label="todas as músicas" />
        <div className="flex flex-wrap items-center gap-3">
          <div className="am-nav w-fit max-md:w-full" role="group" aria-label="Ordenar">
            {(
              [
                ['title', 'Título'],
                ['artist', 'Artista'],
                ['recent', 'Recentes'],
              ] as Array<[SongSort, string]>
            ).map(([k, label]) => (
              <a
                key={k}
                href="#"
                aria-current={sort === k ? 'page' : undefined}
                onClick={(e) => {
                  e.preventDefault()
                  setSort(k)
                }}
              >
                {label}
              </a>
            ))}
          </div>
          <FilterInput value={filter} onChange={setFilter} label="Filtrar músicas" />
        </div>
      </div>
      {q.isError && <ErrorBox error={q.error} />}
      {q.isLoading ? (
        <RowSkeletons count={10} />
      ) : (
        <SongSelection songs={songs}>
          <VirtualSongs songs={songs} onDelete={admin && (!ark.isArk || ark.info?.writable) ? onDelete : undefined} />
        </SongSelection>
      )}
      {q.isSuccess && (
        <p className="m-0 text-sm text-soft">
          {songs.length} de {q.data.length} músicas
        </p>
      )}
    </MusicLayout>
  )
}

function VirtualSongs({ songs, onDelete }: { songs: Song[]; onDelete?: (song: Song) => void }) {
  const listRef = useRef<HTMLOListElement>(null)
  const [offset, setOffset] = useState(0)
  useEffect(() => {
    setOffset(listRef.current?.offsetTop ?? 0)
  }, [])
  const v = useWindowVirtualizer({
    count: songs.length,
    estimateSize: () => 56,
    overscan: 10,
    scrollMargin: offset,
  })
  return (
    <ol ref={listRef} className="am-list list-none m-0 p-0 relative" style={{ height: v.getTotalSize() }}>
      {v.getVirtualItems().map((item) => (
        <SongRow
          key={item.key}
          song={songs[item.index]}
          index={item.index}
          songs={songs}
          variant="list"
          onDelete={onDelete}
          className="absolute left-0 right-0"
          style={{ transform: `translateY(${item.start - v.options.scrollMargin}px)`, height: item.size }}
        />
      ))}
    </ol>
  )
}

// ---------- favoritas ----------

export function FavoritesPage() {
  const q = useQuery({ queryKey: ['music', 'starred'], queryFn: getStarred })
  const songs = q.data?.song ?? []
  const albums = q.data?.album ?? []
  const artists = q.data?.artist ?? []
  return (
    <MusicLayout title="Favoritas">
      <PageTitle kicker="Do coração" title="Favoritas">
        <PlayActions songs={songs} label="favoritas" />
      </PageTitle>
      {q.isError && <ErrorBox error={q.error} />}
      {q.isLoading ? (
        <RowSkeletons />
      ) : q.isError && !q.data ? null : songs.length + albums.length + artists.length === 0 ? (
        <Empty title="Nenhuma favorita ainda">Toque no coração de uma música e ela vem morar aqui.</Empty>
      ) : (
        <>
          {songs.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Músicas</h2>
              <SongList songs={songs} />
            </section>
          )}
          {albums.length > 0 && (
            <section className="space-y-4">
              <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Álbuns</h2>
              <Grid>
                {albums.map((a) => (
                  <AlbumCard key={a.id} album={a} onPlay={() => void playAlbum(a)} />
                ))}
              </Grid>
            </section>
          )}
          {artists.length > 0 && (
            <section className="space-y-4">
              <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Artistas</h2>
              <Grid round>
                {artists.map((a) => (
                  <ArtistCard key={a.id} artist={a} />
                ))}
              </Grid>
            </section>
          )}
        </>
      )}
    </MusicLayout>
  )
}

// ---------- busca ----------

export function SearchPage() {
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState(params.get('q') ?? '')
  const term = useDeferredValue(text.trim())
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    const t = setTimeout(() => setParams(term ? { q: term } : {}, { replace: true }), 300)
    return () => clearTimeout(t)
  }, [term, setParams])

  const results = useQuery({
    queryKey: ['music', 'search', term],
    queryFn: ({ signal }) => search(term, { artist: 12, album: 15, song: 30 }, signal),
    enabled: term.length >= 2,
    placeholderData: (prev) => prev,
  })
  const playlists = useQuery({ queryKey: ['music', 'playlists'], queryFn: getPlaylists })
  const matchedPlaylists = useMemo(() => {
    const t = norm(term)
    return t.length >= 2 ? (playlists.data ?? []).filter((p) => norm(p.name).includes(t)) : []
  }, [playlists.data, term])

  const r = results.data
  const top = r?.artist[0] ?? null
  const topAlbum = !top ? r?.album[0] : null
  const nothing = term.length >= 2 && results.isSuccess && !r?.song.length && !r?.album.length && !r?.artist.length && !matchedPlaylists.length

  return (
    <MusicLayout title={term ? `Busca: ${term}` : 'Buscar'}>
      <PageTitle kicker="Arkflix Music" title="Buscar" />
      <label className="relative block">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-soft" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          className="input w-full !min-h-[54px] !rounded-[14px] !pl-12 !text-[18px]"
          placeholder="Artistas, músicas, álbuns e playlists"
          aria-label="Buscar artistas, músicas, álbuns e playlists"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>

      {term.length < 2 ? (
        <section className="space-y-4">
          <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Explorar playlists</h2>
          <Grid>
            {playlists.isLoading ? (
              <CardSkeletons count={5} />
            ) : (
              playlists.data?.map((p) => <PlaylistCard key={p.id} playlist={p} onPlay={() => void playPlaylist(p)} />)
            )}
          </Grid>
        </section>
      ) : (
        <>
          {results.isError && <ErrorBox error={results.error} />}
          {results.isLoading && <RowSkeletons count={6} />}
          {nothing && <Empty title="Nada encontrado">Nenhum artista, música, álbum ou playlist com “{term}”.</Empty>}

          {r && (r.song.length > 0 || top || topAlbum) && (
            <div className="grid gap-8 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
              {(top || topAlbum) && (
                <section className="space-y-3">
                  <h2 className="font-display text-[22px] font-medium tracking-tight m-0">Melhor resultado</h2>
                  {top ? (
                    <Link to={`/music/artista/${top.id}`} className="am-hero !grid-cols-1 !gap-4 no-underline text-text">
                      <Cover art={top.coverArt} size={300} round className="aspect-square w-28" />
                      <div>
                        <p className="font-display text-[30px] font-medium leading-tight m-0">{top.name}</p>
                        <p className="am-kicker m-0 mt-1">Artista</p>
                      </div>
                    </Link>
                  ) : topAlbum ? (
                    <div className="max-w-[240px]">
                      <AlbumCard album={topAlbum} onPlay={() => void playAlbum(topAlbum)} />
                    </div>
                  ) : null}
                </section>
              )}
              {r.song.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-end justify-between">
                    <h2 className="font-display text-[22px] font-medium tracking-tight m-0">Músicas</h2>
                    <button type="button" className="am-link cursor-pointer border-0 bg-transparent p-0" onClick={() => playList(r.song, 0, { shuffle: false })}>
                      Tocar todas
                    </button>
                  </div>
                  <SongList songs={r.song.slice(0, 8)} />
                </section>
              )}
            </div>
          )}

          {r && r.artist.length > 0 && (
            <section className="space-y-4">
              <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Artistas</h2>
              <Grid round>
                {r.artist.map((a) => (
                  <ArtistCard key={a.id} artist={a} />
                ))}
              </Grid>
            </section>
          )}
          {r && r.album.length > 0 && (
            <section className="space-y-4">
              <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Álbuns</h2>
              <Grid>
                {r.album.map((a) => (
                  <AlbumCard key={a.id} album={{ ...a, name: albumTitle(a.name, a.artist ?? '') }} onPlay={() => void playAlbum(a)} />
                ))}
              </Grid>
            </section>
          )}
          {matchedPlaylists.length > 0 && (
            <section className="space-y-4">
              <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Playlists</h2>
              <Grid>
                {matchedPlaylists.map((p) => (
                  <PlaylistCard key={p.id} playlist={p} onPlay={() => void playPlaylist(p)} />
                ))}
              </Grid>
            </section>
          )}
          {r && r.song.length > 8 && (
            <section className="space-y-3">
              <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Mais músicas</h2>
              <SongList songs={r.song.slice(8)} />
            </section>
          )}
        </>
      )}
    </MusicLayout>
  )
}
