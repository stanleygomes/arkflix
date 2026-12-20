// Canais do YouTube (/api/v1/youtube): só existe num arkflix-server com as
// credenciais do Google. Cada usuário vê a conta que ele conectou.
import { ark } from '../lib/ark'

export interface YouTubeStatus {
  connected: boolean
  canLogin: boolean
  running: boolean
  syncedAt: string
  expiresAt: string
  error: string
  channels: number
  failing: number
  videos: number
}

export interface Channel {
  id: string
  title: string
  videos: number
  error: string
}

export interface Video {
  id: string
  channelId: string
  channel: string
  title: string
  description: string
  publishedAt: string
  seconds: number
  views: number
  short: boolean
}

export interface Playlist {
  id: string
  title: string
  count: number
}

export interface PlaylistItem {
  id: string
  title: string
  channel: string
  addedAt: string
}

/** O que um card mostra e a tela do vídeo recebe, venha do feed ou de uma playlist. */
export interface Card {
  id: string
  title: string
  channel: string
  when: string
  badge?: string
  description?: string
}

export const PAGE_SIZE = 24

export interface Filter {
  q: string
  channel: string
  page: number
}

export const getStatus = () => ark<YouTubeStatus>('/youtube')
export const getChannels = () => ark<Channel[]>('/youtube/channels')
export const getPlaylists = () => ark<Playlist[]>('/youtube/playlists')
export const getPlaylist = (id: string) => ark<Playlist & { items: PlaylistItem[] }>(`/youtube/playlists/${encodeURIComponent(id)}`)
export const getVideos = (f: Filter) => ark<{ total: number; items: Video[] }>(`/youtube/videos?${videosQuery(f)}`)
export const startLogin = () => ark<{ url: string }>('/youtube/login', { method: 'POST' })
export const startSync = () => ark('/youtube/sync', { method: 'POST' })
export const disconnect = () => ark('/youtube/account', { method: 'DELETE' })
export const saveVideo = (playlist: string, video: string) =>
  ark<{ added: boolean }>(`/youtube/playlists/${encodeURIComponent(playlist)}/videos`, { method: 'POST', json: { video } })
export const removeVideo = (playlist: string, video: string) =>
  ark(`/youtube/playlists/${encodeURIComponent(playlist)}/videos/${encodeURIComponent(video)}`, { method: 'DELETE' })

export function videosQuery({ q, channel, page }: Filter): string {
  const p = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String((page - 1) * PAGE_SIZE) })
  if (q.trim()) p.set('q', q.trim())
  if (channel) p.set('channel', channel)
  return p.toString()
}

/** Filtro da URL (?q=&canal=&pagina=); página inválida vira 1. */
export function readFilter(p: URLSearchParams): Filter {
  const page = Number(p.get('pagina'))
  return { q: p.get('q') ?? '', channel: p.get('canal') ?? '', page: Number.isInteger(page) && page > 0 ? page : 1 }
}

export const isVideoId = (id: string) => /^[\w-]{11}$/.test(id)
export const thumbUrl = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`
export const playerUrl = (id: string) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`
export const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`

/** 3723 -> "1:02:03"; sem duração (ao vivo) -> "". */
export function clock(seconds: number): string {
  if (!seconds) return ''
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = String(seconds % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

export function ago(iso: string, now = Date.now()): string {
  const at = Date.parse(iso)
  if (Number.isNaN(at)) return ''
  const hours = Math.max(0, (now - at) / 3.6e6)
  if (hours < 1) return 'agora há pouco'
  if (hours < 24) return `há ${Math.floor(hours)} h`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'ontem'
  return days < 7 ? `há ${days} dias` : new Date(at).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' })
}

export const videoCard = (v: Video): Card => ({
  id: v.id,
  title: v.title,
  channel: v.channel,
  when: ago(v.publishedAt),
  badge: v.short ? 'short' : clock(v.seconds),
  description: v.description,
})

export const itemCard = (i: PlaylistItem): Card => ({
  id: i.id,
  title: i.title,
  channel: i.channel,
  when: i.addedAt ? `salvo ${ago(i.addedAt)}` : '',
})

/** Só o Google vale como destino do login. */
export const isGoogleLogin = (url: string) => url.startsWith('https://accounts.google.com/')
