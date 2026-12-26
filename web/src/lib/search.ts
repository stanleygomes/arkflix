// Busca global: música, jogos, filmes/séries e vídeos ao mesmo tempo, só nos serviços em
// que o usuário está logado, mais atalhos para as telas.
import { getItems, getSession as cinemaSession, posterUrl } from '../cinema/api'
import { assetUrl, getRoms, getSession as gamesSession } from '../games/api'
import { getChannels, getVideos, thumbUrl, videoCard, type Card } from '../videos/api'
import { coverUrl, getSession as musicSession, search as musicSearch } from '../music/api'

export type GroupId = 'telas' | 'music' | 'games' | 'cinema' | 'videos'

export interface Hit {
  group: GroupId
  key: string
  title: string
  sub?: string
  img?: string | null
  href: string
  /** o que a tela de destino recebe (o vídeo leva título e canal) */
  state?: Card
}

export const GROUP_LABEL: Record<GroupId, string> = {
  telas: 'Telas',
  music: 'Music',
  games: 'Games',
  cinema: 'Cinema',
  videos: 'Vídeos',
}

export const GROUP_ORDER: GroupId[] = ['telas', 'music', 'games', 'cinema', 'videos']

export const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

interface Page {
  title: string
  sub: string
  href: string
  app?: Section
}

const PAGES: Page[] = [
  { title: 'Início', sub: 'Entrar e escolher o app', href: '/' },
  { title: 'Ouvir agora', sub: 'Music', href: '/music/', app: 'music' },
  { title: 'Álbuns', sub: 'Music', href: '/music/albuns', app: 'music' },
  { title: 'Artistas', sub: 'Music', href: '/music/artistas', app: 'music' },
  { title: 'Playlists', sub: 'Music', href: '/music/playlists', app: 'music' },
  { title: 'Favoritas', sub: 'Music', href: '/music/favoritas', app: 'music' },
  { title: 'Gerenciar Music', sub: 'Music', href: '/music/gerenciar', app: 'music' },
  { title: 'Games', sub: 'Games', href: '/games/', app: 'games' },
  { title: 'Consoles', sub: 'Games', href: '/games/consoles', app: 'games' },
  { title: 'Coleções de jogos', sub: 'Games', href: '/games/colecoes', app: 'games' },
  { title: 'Jogos favoritos', sub: 'Games', href: '/games/favoritos', app: 'games' },
  { title: 'Filmes', sub: 'Cinema', href: '/cinema/filmes', app: 'cinema' },
  { title: 'Séries', sub: 'Cinema', href: '/cinema/series', app: 'cinema' },
  { title: 'Minha lista', sub: 'Cinema', href: '/cinema/minha-lista', app: 'cinema' },
  { title: 'Feed', sub: 'Vídeos', href: '/videos/', app: 'videos' },
  { title: 'Canais', sub: 'Vídeos', href: '/videos/canais', app: 'videos' },
  { title: 'Playlists de vídeos', sub: 'Vídeos', href: '/videos/playlists', app: 'videos' },
  { title: 'Conta do YouTube', sub: 'Vídeos', href: '/videos/conta', app: 'videos' },
]

/** Atalhos de telas que casam com a busca (vazia = os principais). Só dos apps abertos. */
export function matchPages(query: string, apps: string[], limit = 5): Hit[] {
  const tokens = norm(query).split(/\s+/).filter(Boolean)
  return PAGES.filter((p) => !p.app || apps.includes(p.app))
    .filter((p) => tokens.every((t) => norm(`${p.title} ${p.sub}`).includes(t)))
    .slice(0, tokens.length ? limit : 4)
    .map((p) => ({ group: 'telas', key: `p:${p.href}`, title: p.title, sub: p.sub, href: p.href }))
}

export type Section = 'music' | 'games' | 'cinema' | 'videos'

/** Seção da tela atual (/music, /games, /cinema, /videos); fora delas (início, contas) = null. */
export function sectionOf(pathname: string): Section | null {
  const m = /^\/(music|games|cinema|videos)(\/|$)/.exec(pathname)
  return m ? (m[1] as Section) : null
}

/** Texto da caixa de busca: dentro de uma seção busca só nela. */
export function searchPlaceholder(section: Section | null): string {
  if (section === 'cinema') return 'Buscar filmes e séries…'
  if (section === 'music') return 'Buscar músicas, álbuns e artistas…'
  if (section === 'games') return 'Buscar jogos…'
  if (section === 'videos') return 'Buscar vídeos e canais…'
  return 'Buscar em Music, Games, Cinema e telas…'
}

/** Apps com sessão aberta. Vídeos depende do servidor: quem chama acrescenta (useArk). */
export function openServices(): Array<'music' | 'games' | 'cinema'> {
  const out: Array<'music' | 'games' | 'cinema'> = []
  if (musicSession()) out.push('music')
  if (gamesSession()) out.push('games')
  if (cinemaSession()) out.push('cinema')
  return out
}

async function music(q: string, signal: AbortSignal): Promise<Hit[]> {
  const r = await musicSearch(q, { artist: 2, album: 3, song: 4 }, signal)
  return [
    ...r.artist.map((a) => ({ group: 'music' as const, key: `ma:${a.id}`, title: a.name, sub: 'Artista', img: coverUrl(a.coverArt, 96), href: `/music/artista/${a.id}` })),
    ...r.album.map((a) => ({ group: 'music' as const, key: `ml:${a.id}`, title: a.name, sub: `Álbum${a.artist ? ` · ${a.artist}` : ''}`, img: coverUrl(a.coverArt, 96), href: `/music/album/${a.id}` })),
    ...r.song.map((s) => ({ group: 'music' as const, key: `ms:${s.id}`, title: s.title, sub: [s.artist, s.album].filter(Boolean).join(' · '), img: coverUrl(s.coverArt, 96), href: s.albumId ? `/music/album/${s.albumId}` : '/music/musicas' })),
  ]
}

async function games(q: string, signal: AbortSignal): Promise<Hit[]> {
  const r = await getRoms({ search: q, limit: 5 }, signal)
  return r.items.slice(0, 5).map((g) => ({ group: 'games' as const, key: `g:${g.id}`, title: g.name, sub: g.platform_display_name, img: assetUrl(g.path_cover_small), href: `/games/jogo/${g.id}` }))
}

async function cinema(q: string, signal: AbortSignal): Promise<Hit[]> {
  const r = await getItems({ search: q, types: ['Movie', 'Series'], limit: 5 }, signal)
  return (r.Items ?? []).slice(0, 5).map((i) => ({ group: 'cinema' as const, key: `c:${i.Id}`, title: i.Name, sub: `${i.Type === 'Series' ? 'Série' : 'Filme'}${i.ProductionYear ? ` · ${i.ProductionYear}` : ''}`, img: posterUrl(i, 96), href: `/cinema/titulo/${i.Id}` }))
}

async function videos(q: string): Promise<Hit[]> {
  const [channels, found] = await Promise.all([getChannels(), getVideos({ q, channel: '', page: 1 })])
  return [
    ...channels
      .filter((c) => norm(c.title).includes(norm(q)))
      .slice(0, 3)
      .map((c) => ({ group: 'videos' as const, key: `yc:${c.id}`, title: c.title, sub: 'Canal', href: `/videos/canais/${encodeURIComponent(c.id)}` })),
    ...found.items.slice(0, 8).map((v) => ({ group: 'videos' as const, key: `y:${v.id}`, title: v.title, sub: v.channel, img: thumbUrl(v.id), href: `/videos/assistir/${v.id}`, state: videoCard(v) })),
  ]
}

/** Busca nos serviços abertos ao mesmo tempo (ou só em `apps`); um que falha não derruba os outros. */
export async function searchAll(query: string, signal: AbortSignal, apps: Section[] = openServices()): Promise<Hit[]> {
  const q = query.trim()
  if (!q) return []
  const jobs: Array<Promise<Hit[]>> = []
  if (apps.includes('music')) jobs.push(music(q, signal))
  if (apps.includes('games')) jobs.push(games(q, signal))
  if (apps.includes('cinema')) jobs.push(cinema(q, signal))
  if (apps.includes('videos')) jobs.push(videos(q))
  const done = await Promise.allSettled(jobs)
  return done.flatMap((d) => (d.status === 'fulfilled' ? d.value : []))
}

/** Agrupa na ordem fixa (telas, músicas, jogos, filmes, vídeos), sem grupos vazios. */
export function groupHits(hits: Hit[]): Array<{ id: GroupId; label: string; items: Hit[] }> {
  return GROUP_ORDER.map((id) => ({ id, label: GROUP_LABEL[id], items: hits.filter((h) => h.group === id) })).filter((g) => g.items.length > 0)
}
