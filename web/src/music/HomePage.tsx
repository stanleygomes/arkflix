import { useQueries, useQuery } from '@tanstack/react-query'
import { Pause, Play } from 'lucide-react'
import { Link } from 'react-router-dom'
import { SketchArrow } from '../components/Sketch'
import { albumTitle, coverUrl, getAlbum, getAlbumList, getPlaylist, getPlaylists, getStarred, type Album, type Playlist } from './api'
import { MusicLayout } from './MusicLayout'
import { useMusicSession } from './PlayerBar'
import { currentSong, playList, setExpanded, toggle, usePlayer } from './store'
import { AlbumCard, CardSkeletons, Cover, ErrorBox, PlaylistCard, Shelf, SongList } from './ui'

export async function playAlbum(album: Album) {
  const full = await getAlbum(album.id)
  playList(full.song ?? [], 0, { shuffle: false })
}

export async function playPlaylist(playlist: Playlist) {
  const full = await getPlaylist(playlist.id)
  playList(full.entry ?? [], 0, { shuffle: false })
}

function greeting(): string {
  const h = new Date().getHours()
  if (h < 5) return 'Boa madrugada'
  if (h < 12) return 'Bom dia'
  if (h < 18) return 'Boa tarde'
  return 'Boa noite'
}

/** Primeiro nome pra saudação: e-mail vira só a parte antes do @ ("music@x" → "Music"). */
export function firstName(name = ''): string {
  const first = name.split('@')[0].split(/[\s._-]+/)[0] ?? ''
  return first.charAt(0).toUpperCase() + first.slice(1)
}

type ShelfType = 'recent' | 'newest' | 'frequent' | 'random'
const SHELVES: ShelfType[] = ['recent', 'newest', 'frequent', 'random']
const shelfQuery = (type: ShelfType) => ({ queryKey: ['music', 'albums', type], queryFn: () => getAlbumList(type, 15) })

function AlbumShelf({ type, title, kicker }: { type: ShelfType; title: string; kicker?: string }) {
  const q = useQuery(shelfQuery(type))
  // com erro a página mostra um aviso só (não uma prateleira vazia por tipo)
  if ((q.isSuccess && !q.data.length) || (q.isError && !q.data)) return null
  return (
    <Shelf title={title} kicker={kicker} href={type === 'random' ? undefined : `/music/albuns?ordem=${type}`}>
      {q.isLoading ? <CardSkeletons count={5} /> : q.data?.map((a) => <AlbumCard key={a.id} album={a} onPlay={() => void playAlbum(a)} />)}
    </Shelf>
  )
}

function NowCard() {
  const song = usePlayer((s) => currentSong(s))
  const playing = usePlayer((s) => s.playing)
  if (!song) return null
  const bg = coverUrl(song.coverArt, 300)
  return (
    <section className="am-hero !items-center" aria-label="Continuar ouvindo">
      <div className="am-hero__wash" aria-hidden="true">{bg && <img src={bg} alt="" />}</div>
      <button type="button" onClick={() => setExpanded(true)} className="cursor-pointer border-0 bg-transparent p-0" aria-label="Abrir tocando agora">
        <Cover art={song.coverArt} size={600} className="am-hero-art aspect-square w-[180px] sm:w-full" eager />
      </button>
      <div className="space-y-4 sm:space-y-5">
        <div className="space-y-2">
          <p className="am-kicker m-0">{playing ? 'Tocando agora' : 'Continuar de onde parou'}</p>
          <h2 className="font-display text-[34px] sm:text-[42px] font-medium leading-[1.08] tracking-tight m-0">{song.title}</h2>
          <p className="m-0 pt-0.5 text-[17px] text-soft">
            {song.artist}
            {albumTitle(song.album, '') && ` · ${albumTitle(song.album, '')}`}
          </p>
        </div>
        <button type="button" onClick={toggle} className="am-btn am-btn--ink">
          {playing ? <Pause className="h-4 w-4 fill-current" aria-hidden="true" /> : <Play className="h-4 w-4 fill-current" aria-hidden="true" />}
          {playing ? 'Pausar' : 'Continuar'}
        </button>
      </div>
    </section>
  )
}

export function MusicHomePage() {
  const session = useMusicSession()
  const playlists = useQuery({ queryKey: ['music', 'playlists'], queryFn: getPlaylists })
  const starred = useQuery({ queryKey: ['music', 'starred'], queryFn: getStarred })
  const favorites = starred.data?.song ?? []
  const shelfError = useQueries({
    queries: SHELVES.map(shelfQuery),
    combine: (rs) => rs.find((r) => r.isError && !r.data)?.error,
  })
  const error = shelfError ?? (playlists.isError && !playlists.data ? playlists.error : null)

  return (
    <MusicLayout title="Ouvir agora">
      <header className="space-y-1">
        <p className="am-kicker m-0">{new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <h1 className="font-display text-[40px] sm:text-[52px] font-medium leading-[1.02] tracking-tight m-0">
          {greeting()}, <span className="giz giz--sublinhado">{firstName(session?.name)}</span>
        </h1>
      </header>

      <NowCard />

      {error && <ErrorBox error={error} />}

      <AlbumShelf type="recent" title="Continue ouvindo" />

      {(playlists.isLoading || (playlists.data?.length ?? 0) > 0) && (
        <Shelf title="Playlists" href="/music/playlists">
          {playlists.isLoading ? (
            <CardSkeletons count={5} />
          ) : (
            playlists.data?.map((p) => <PlaylistCard key={p.id} playlist={p} onPlay={() => void playPlaylist(p)} />)
          )}
        </Shelf>
      )}

      {favorites.length > 0 && (
        <section className="space-y-3">
          <header className="flex items-end justify-between gap-4">
            <div>
              <p className="am-kicker m-0">Do coração</p>
              <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Favoritas</h2>
            </div>
            <Link to="/music/favoritas" className="am-link inline-flex items-center shrink-0">
              Ver tudo
              <SketchArrow />
            </Link>
          </header>
          <SongList songs={favorites.slice(0, 6)} />
        </section>
      )}

      <AlbumShelf type="newest" title="Novidades" />
      <AlbumShelf type="frequent" title="Mais tocados" kicker="Seus repetecos" />
      <AlbumShelf type="random" title="Pra descobrir" kicker="Aleatório" />
    </MusicLayout>
  )
}
