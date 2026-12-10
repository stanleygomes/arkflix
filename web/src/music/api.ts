// Arkflix Music: cliente do Navidrome (API Subsonic), direto do navegador.
// Nenhum servidor no código: quem entra informa o endereço na tela de login.
// A senha não fica guardada: só o token Subsonic (md5 de senha+sal) que o
// próprio Navidrome devolve no login, junto com o endereço digitado.
import { md5 } from '../lib/md5'

const CLIENT = 'arkflix-music'
const API_VERSION = '1.16.1'
const SESSION_KEY = 'arkflix-music-session'

export interface MusicSession {
  server: string
  /** JWT da API nativa do Navidrome (admin: usuários, players). Renova a cada resposta. */
  jwt?: string
  isAdmin?: boolean
  username: string
  name: string
  token: string
  salt: string
}

export interface Song {
  id: string
  title: string
  album?: string
  albumId?: string
  artist?: string
  artistId?: string
  coverArt?: string
  duration?: number
  track?: number
  discNumber?: number
  year?: number
  genre?: string
  starred?: string
  playCount?: number
  bitRate?: number
  suffix?: string
  userRating?: number
  /** rádio online: toca esta URL em vez do stream do Navidrome */
  radioUrl?: string
}

export interface Album {
  id: string
  name: string
  artist?: string
  artistId?: string
  coverArt?: string
  songCount?: number
  duration?: number
  year?: number
  genre?: string
  starred?: string
  playCount?: number
  created?: string
  userRating?: number
  song?: Song[]
}

export interface Artist {
  id: string
  name: string
  coverArt?: string
  albumCount?: number
  starred?: string
  userRating?: number
  album?: Album[]
}

export interface Playlist {
  id: string
  name: string
  comment?: string
  owner?: string
  songCount?: number
  duration?: number
  coverArt?: string
  changed?: string
  public?: boolean
  readonly?: boolean
  entry?: Song[]
}

export interface ArtistInfo {
  biography?: string
  similarArtist?: Artist[]
}

export class MusicError extends Error {
  readonly code: number
  constructor(message: string, code: number) {
    super(message)
    this.code = code
  }
}

// ---------- sessão ----------

type Listener = () => void
const listeners = new Set<Listener>()
let cached: MusicSession | null | undefined

export function getSession(): MusicSession | null {
  if (cached !== undefined) return cached
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    const parsed = raw ? (JSON.parse(raw) as MusicSession) : null
    cached = parsed?.server && parsed.token && parsed.salt && parsed.username ? parsed : null
  } catch {
    cached = null
  }
  return cached
}

function setSession(next: MusicSession | null) {
  cached = next
  try {
    if (next) localStorage.setItem(SESSION_KEY, JSON.stringify(next))
    else localStorage.removeItem(SESSION_KEY)
  } catch {
    /* modo privado: fica só na memória */
  }
  listeners.forEach((fn) => fn())
}

export function subscribeSession(fn: Listener): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** "musica.exemplo.com" -> "https://musica.exemplo.com"; só a origem (+ caminho base). */
export function normalizeServer(input: string): string {
  const raw = input.trim()
  if (!raw) throw new MusicError('Informe o endereço do servidor.', 0)
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    throw new MusicError('Endereço do servidor inválido.', 0)
  }
  const local = ['localhost', '127.0.0.1'].includes(url.hostname)
  if (url.protocol !== 'https:' && !local) {
    throw new MusicError('Use um endereço https:// (o navegador bloqueia http aqui).', 0)
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}

export async function login(serverInput: string, username: string, password: string): Promise<MusicSession> {
  const server = normalizeServer(serverInput)
  let res: Response
  try {
    res = await fetch(`${server}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ username, password }),
      cache: 'no-store',
    })
  } catch {
    throw new MusicError('Não deu pra falar com esse servidor. Confira o endereço.', 0)
  }
  if (res.status === 401 || res.status === 403) throw new MusicError('Usuário ou senha incorretos.', 40)
  // sem /auth/login (arkflix-server, outro servidor Subsonic): login pela API Subsonic
  if (res.status === 404) return loginSubsonic(server, username, password)
  if (res.status >= 500) throw new MusicError('Servidor de música indisponível.', res.status)
  if (!res.ok) throw new MusicError(`Falha no login (HTTP ${res.status}).`, res.status)
  const data = (await res.json()) as {
    username?: string
    name?: string
    subsonicToken?: string
    subsonicSalt?: string
    token?: string
    isAdmin?: boolean
  }
  if (!data.subsonicToken || !data.subsonicSalt) throw new MusicError('Resposta inesperada do servidor.', 0)
  const session: MusicSession = {
    server,
    jwt: data.token,
    isAdmin: !!data.isAdmin,
    username: data.username || username,
    name: data.name || username,
    token: data.subsonicToken,
    salt: data.subsonicSalt,
  }
  setSession(session)
  return session
}

/**
 * Login no Subsonic puro (arkflix-server e afins): sem a API nativa do Navidrome,
 * o token é md5(senha + sal), calculado aqui; a senha não é guardada.
 */
export async function loginSubsonic(serverInput: string, username: string, password: string): Promise<MusicSession> {
  const server = normalizeServer(serverInput)
  const salt = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')
  const token = md5(password + salt)
  const qs = new URLSearchParams({ u: username, t: token, s: salt, v: API_VERSION, c: CLIENT, f: 'json' })
  let res: Response
  try {
    res = await fetch(`${server}/rest/ping?${qs.toString()}`, { cache: 'no-store', headers: { Accept: 'application/json' } })
  } catch {
    throw new MusicError('Não deu pra falar com esse servidor. Confira o endereço.', 0)
  }
  if (!res.ok) throw new MusicError(`Servidor de música indisponível (HTTP ${res.status}).`, res.status)
  const body = (await res.json().catch(() => null)) as { 'subsonic-response'?: { status?: string; error?: { code?: number } } } | null
  const payload = body?.['subsonic-response']
  if (!payload) throw new MusicError('Resposta inesperada do servidor.', 0)
  if (payload.status !== 'ok') {
    throw new MusicError(payload.error?.code === 40 ? 'Usuário ou senha incorretos.' : 'O servidor recusou o login.', payload.error?.code ?? 0)
  }
  const session: MusicSession = { server, username, name: username, token, salt }
  setSession(session)
  return session
}

export function logout() {
  setSession(null)
}

// ---------- chamadas ----------

function authParams(session: MusicSession): URLSearchParams {
  return new URLSearchParams({
    u: session.username,
    t: session.token,
    s: session.salt,
    v: API_VERSION,
    c: CLIENT,
  })
}

type Params = Record<string, string | number | boolean | undefined | Array<string>>

function buildUrl(method: string, params: Params = {}, session = getSession()): string {
  if (!session) throw new MusicError('Sem sessão.', 10)
  const qs = authParams(session)
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue
    if (Array.isArray(value)) value.forEach((v) => qs.append(key, v))
    else qs.set(key, String(value))
  }
  return `${session.server}/rest/${method}?${qs.toString()}`
}

export async function rest<T>(method: string, params: Params = {}, signal?: AbortSignal): Promise<T> {
  const url = buildUrl(method, { ...params, f: 'json' })
  let res: Response
  try {
    res = await fetch(url, { cache: 'no-store', signal, headers: { Accept: 'application/json' } })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new MusicError('Sem conexão com o servidor de música.', 0)
  }
  if (!res.ok) throw new MusicError(`HTTP ${res.status}`, res.status)
  const body = (await res.json()) as { 'subsonic-response'?: Record<string, unknown> & { status: string; error?: { code: number; message: string } } }
  const payload = body['subsonic-response']
  if (!payload) throw new MusicError('Resposta inválida.', 0)
  if (payload.status !== 'ok') {
    const code = payload.error?.code ?? 0
    // 40 = credencial errada, 41/44 = token inválido: a sessão morreu
    if (code === 40 || code === 41 || code === 44) setSession(null)
    throw new MusicError(payload.error?.message || 'Erro no servidor.', code)
  }
  return payload as T
}

export function coverUrl(coverArt: string | undefined, size = 300): string | null {
  if (!coverArt || !getSession()) return null
  return buildUrl('getCoverArt', { id: coverArt, size })
}

export function streamUrl(id: string): string {
  return buildUrl('stream', { id })
}

// ---------- endpoints ----------

export type AlbumListType = 'newest' | 'recent' | 'frequent' | 'random' | 'alphabeticalByName' | 'starred'

export async function getAlbumList(type: AlbumListType, size = 30, offset = 0): Promise<Album[]> {
  const r = await rest<{ albumList2?: { album?: Album[] } }>('getAlbumList2', { type, size, offset })
  return r.albumList2?.album ?? []
}

export async function getAlbum(id: string): Promise<Album> {
  const r = await rest<{ album: Album }>('getAlbum', { id })
  return r.album
}

export async function getArtists(): Promise<Artist[]> {
  const r = await rest<{ artists?: { index?: Array<{ artist?: Artist[] }> } }>('getArtists')
  return (r.artists?.index ?? []).flatMap((i) => i.artist ?? [])
}

export async function getArtist(id: string): Promise<Artist> {
  const r = await rest<{ artist: Artist }>('getArtist', { id })
  return r.artist
}

export async function getArtistInfo(id: string): Promise<ArtistInfo> {
  const r = await rest<{ artistInfo2?: ArtistInfo }>('getArtistInfo2', { id, count: 12 })
  return r.artistInfo2 ?? {}
}

export async function getTopSongs(artist: string): Promise<Song[]> {
  const r = await rest<{ topSongs?: { song?: Song[] } }>('getTopSongs', { artist, count: 10 })
  return r.topSongs?.song ?? []
}

export async function getPlaylists(): Promise<Playlist[]> {
  const r = await rest<{ playlists?: { playlist?: Playlist[] } }>('getPlaylists')
  return r.playlists?.playlist ?? []
}

export async function getPlaylist(id: string): Promise<Playlist> {
  const r = await rest<{ playlist: Playlist }>('getPlaylist', { id })
  return r.playlist
}

export async function getStarred(): Promise<{ song: Song[]; album: Album[]; artist: Artist[] }> {
  const r = await rest<{ starred2?: { song?: Song[]; album?: Album[]; artist?: Artist[] } }>('getStarred2')
  return { song: r.starred2?.song ?? [], album: r.starred2?.album ?? [], artist: r.starred2?.artist ?? [] }
}

export interface SearchResult {
  artist: Artist[]
  album: Album[]
  song: Song[]
}

export async function search(
  query: string,
  counts: { artist?: number; album?: number; song?: number } = {},
  signal?: AbortSignal,
): Promise<SearchResult> {
  const r = await rest<{ searchResult3?: Partial<SearchResult> }>(
    'search3',
    {
      query,
      artistCount: counts.artist ?? 20,
      albumCount: counts.album ?? 20,
      songCount: counts.song ?? 50,
    },
    signal,
  )
  return {
    artist: r.searchResult3?.artist ?? [],
    album: r.searchResult3?.album ?? [],
    song: r.searchResult3?.song ?? [],
  }
}

/** Todas as músicas: o search3 com busca vazia devolve a biblioteca inteira (Navidrome). */
export async function getAllSongs(): Promise<Song[]> {
  const pageSize = 500
  const all: Song[] = []
  for (let offset = 0; offset < 20_000; offset += pageSize) {
    const r = await rest<{ searchResult3?: { song?: Song[] } }>('search3', {
      query: '',
      artistCount: 0,
      albumCount: 0,
      songCount: pageSize,
      songOffset: offset,
    })
    const page = r.searchResult3?.song ?? []
    all.push(...page)
    if (page.length < pageSize) break
  }
  return all
}

export async function setStar(id: string, starred: boolean): Promise<void> {
  await rest(starred ? 'star' : 'unstar', { id })
}

export async function scrobble(id: string, submission: boolean): Promise<void> {
  await rest('scrobble', { id, submission, time: Date.now() })
}

// ---------- formatação ----------

export const UNKNOWN_ALBUM = '[Unknown Album]'

export function albumTitle(name: string | undefined, fallback = 'Sem álbum'): string {
  return !name || name === UNKNOWN_ALBUM ? fallback : name
}

export function formatTime(seconds: number | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return '0:00'
  const s = Math.floor(seconds)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`
}

export function formatLong(seconds: number | undefined): string {
  if (!seconds) return ''
  const m = Math.round(seconds / 60)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const rest = m % 60
  return rest ? `${h} h ${rest} min` : `${h} h`
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/** Biografia do Last.fm vem com HTML (link "Read more"): só o texto, sem tag nenhuma. */
export function plainText(html: string | undefined): string {
  if (!html) return ''
  return html
    .replace(/<a\b[^>]*>.*?<\/a>/gis, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

export interface LyricLine {
  start?: number
  value: string
}

export interface Lyrics {
  synced: boolean
  lines: LyricLine[]
}

/** OpenSubsonic (Navidrome): letra sincronizada quando existe, senão texto puro. */
export async function getLyrics(id: string): Promise<Lyrics | null> {
  const r = await rest<{
    lyricsList?: { structuredLyrics?: Array<{ synced: boolean; line?: LyricLine[] }> }
  }>('getLyricsBySongId', { id })
  const all = r.lyricsList?.structuredLyrics ?? []
  const best = all.find((l) => l.synced && l.line?.length) ?? all.find((l) => l.line?.length)
  return best ? { synced: best.synced, lines: best.line ?? [] } : null
}

// ---------- gestão (tudo grava direto no banco do Navidrome) ----------

export function canEdit(playlist: Playlist | undefined, session = getSession()): boolean {
  return !!playlist && !!session && playlist.owner === session.username && !playlist.readonly
}

export async function createPlaylist(name: string, songIds: string[] = []): Promise<Playlist> {
  const r = await rest<{ playlist: Playlist }>('createPlaylist', { name, songId: songIds })
  return r.playlist
}

export async function updatePlaylist(
  id: string,
  changes: { name?: string; comment?: string; public?: boolean; add?: string[]; removeIndexes?: number[] },
): Promise<void> {
  await rest('updatePlaylist', {
    playlistId: id,
    name: changes.name,
    comment: changes.comment,
    public: changes.public,
    songIdToAdd: changes.add,
    songIndexToRemove: changes.removeIndexes?.map(String),
  })
}

/** Reescreve a lista inteira (ordem nova). API padrão: nome, descrição e público ficam. */
export async function setPlaylistSongs(id: string, songIds: string[]): Promise<void> {
  await rest('createPlaylist', { playlistId: id, songId: songIds })
}

export async function deletePlaylist(id: string): Promise<void> {
  await rest('deletePlaylist', { id })
}

export async function starMany(ids: string[], starred: boolean): Promise<void> {
  if (ids.length) await rest(starred ? 'star' : 'unstar', { id: ids })
}

/** 0 tira a nota. */
export async function setRating(id: string, rating: number): Promise<void> {
  await rest('setRating', { id, rating })
}

export interface Share {
  id: string
  url: string
  description?: string
  created?: string
  expires?: string
  visitCount?: number
  entry?: Song[]
}

export async function createShare(ids: string[], description?: string): Promise<Share> {
  const r = await rest<{ shares?: { share?: Share[] } }>('createShare', { id: ids, description })
  const share = r.shares?.share?.[0]
  if (!share) throw new MusicError('O servidor não devolveu o link.', 0)
  return share
}

export async function getShares(): Promise<Share[]> {
  const r = await rest<{ shares?: { share?: Share[] } }>('getShares')
  return r.shares?.share ?? []
}

export async function deleteShare(id: string): Promise<void> {
  await rest('deleteShare', { id })
}

export interface RadioStation {
  id: string
  name: string
  streamUrl: string
  homePageUrl?: string
}

export async function getRadios(): Promise<RadioStation[]> {
  const r = await rest<{ internetRadioStations?: { internetRadioStation?: RadioStation[] } }>('getInternetRadioStations')
  return r.internetRadioStations?.internetRadioStation ?? []
}

export async function saveRadio(station: Omit<RadioStation, 'id'> & { id?: string }): Promise<void> {
  const params = { streamUrl: station.streamUrl, name: station.name, homepageUrl: station.homePageUrl || undefined }
  if (station.id) await rest('updateInternetRadioStation', { id: station.id, ...params })
  else await rest('createInternetRadioStation', params)
}

export async function deleteRadio(id: string): Promise<void> {
  await rest('deleteInternetRadioStation', { id })
}

export interface ScanStatus {
  scanning: boolean
  count?: number
  folderCount?: number
  lastScan?: string
}

export async function getScanStatus(): Promise<ScanStatus> {
  const r = await rest<{ scanStatus: ScanStatus }>('getScanStatus')
  return r.scanStatus
}

export async function startScan(full = false): Promise<ScanStatus> {
  const r = await rest<{ scanStatus: ScanStatus }>('startScan', { fullScan: full || undefined })
  return r.scanStatus
}

/** Apaga o arquivo do disco (music-admin no servidor; só admin). O scan tira da lista. */
export async function deleteSongFile(id: string): Promise<void> {
  await nd(`/arkflix/songs/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function isAdmin(): Promise<boolean> {
  const session = getSession()
  if (!session) return false
  const r = await rest<{ user?: { adminRole?: boolean } }>('getUser', { username: session.username })
  return !!r.user?.adminRole
}

export interface Bookmark {
  position: number
  comment?: string
  changed?: string
  entry: Song
}

export async function getBookmarks(): Promise<Bookmark[]> {
  const r = await rest<{ bookmarks?: { bookmark?: Bookmark[] } }>('getBookmarks')
  return r.bookmarks?.bookmark ?? []
}

/** posição em segundos (a API guarda em ms) */
export async function saveBookmark(id: string, seconds: number): Promise<void> {
  await rest('createBookmark', { id, position: Math.round(seconds * 1000) })
}

export async function deleteBookmark(id: string): Promise<void> {
  await rest('deleteBookmark', { id })
}

// ---------- administração (API nativa do Navidrome, só admin) ----------

export interface NdUser {
  id: string
  userName: string
  name: string
  email?: string
  isAdmin: boolean
  lastLoginAt?: string
  lastAccessAt?: string
  createdAt?: string
}

export interface NdPlayer {
  id: string
  name: string
  client: string
  userName?: string
  userAgent?: string
  ip?: string
  lastSeen?: string
  maxBitRate?: number
  transcodingId?: string
  scrobbleEnabled?: boolean
  reportRealPath?: boolean
  [key: string]: unknown
}

export interface NdLibrary {
  id: number
  name: string
  path: string
  lastScanAt?: string
  totalSongs?: number
  totalAlbums?: number
  totalArtists?: number
  totalFiles?: number
  totalMissingFiles?: number
  totalSize?: number
}

export interface NdTranscoding {
  id: string
  name: string
  targetFormat: string
  defaultBitRate?: number
}

export async function nd<T>(path: string, opts: { method?: string; json?: unknown } = {}): Promise<T> {
  const s = getSession()
  if (!s) throw new MusicError('Sem sessão.', 10)
  if (!s.jwt) throw new MusicError('Saia e entre de novo pra liberar a administração.', 401)
  let res: Response
  try {
    res = await fetch(`${s.server}${path}`, {
      method: opts.method ?? 'GET',
      headers: {
        'x-nd-authorization': `Bearer ${s.jwt}`,
        Accept: 'application/json',
        ...(opts.json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined,
      cache: 'no-store',
    })
  } catch {
    throw new MusicError('Sem conexão com o servidor de música.', 0)
  }
  // o Navidrome devolve o token renovado em toda resposta
  const fresh = res.headers.get('x-nd-authorization')
  if (fresh) {
    const token = fresh.replace(/^Bearer\s+/i, '')
    if (token && token !== s.jwt) setSession({ ...s, jwt: token })
  }
  if (res.status === 401) throw new MusicError('Sessão de admin venceu: saia e entre de novo.', 401)
  if (res.status === 403) throw new MusicError('Só admin do Navidrome pode fazer isso.', 403)
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    let detail = ''
    try {
      const j = JSON.parse(text) as { error?: string; errors?: Record<string, string> }
      detail = j.error || Object.values(j.errors ?? {}).join(', ')
    } catch {
      detail = text.slice(0, 160)
    }
    throw new MusicError(detail || `HTTP ${res.status}`, res.status)
  }
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

export const getNdUsers = () => nd<NdUser[]>('/api/user?_sort=userName&_order=ASC')
export const createNdUser = (u: { userName: string; name: string; email: string; password: string; isAdmin: boolean }) =>
  nd<{ id: string }>('/api/user', { method: 'POST', json: u })
/** Manda o usuário inteiro (o Navidrome ignora campo que falta); senha só se preenchida. */
export const updateNdUser = (u: NdUser, changes: { name?: string; email?: string; isAdmin?: boolean; password?: string }) =>
  nd<NdUser>(`/api/user/${u.id}`, {
    method: 'PUT',
    json: {
      id: u.id,
      userName: u.userName,
      name: changes.name ?? u.name,
      email: changes.email ?? u.email ?? '',
      isAdmin: changes.isAdmin ?? u.isAdmin,
      ...(changes.password ? { password: changes.password, changePassword: true } : {}),
    },
  })
export const deleteNdUser = (id: string) => nd(`/api/user/${id}`, { method: 'DELETE' })
export const getPlayers = () => nd<NdPlayer[]>('/api/player?_sort=lastSeen&_order=DESC')
export const updatePlayer = (p: NdPlayer) => nd<NdPlayer>(`/api/player/${p.id}`, { method: 'PUT', json: p })
export const deletePlayer = (id: string) => nd(`/api/player/${id}`, { method: 'DELETE' })
export const getLibraries = () => nd<NdLibrary[]>('/api/library')
export const getTranscodings = () => nd<NdTranscoding[]>('/api/transcoding')

export async function getServerVersion(): Promise<string> {
  const r = await rest<{ serverVersion?: string; version?: string }>('ping')
  return r.serverVersion ?? r.version ?? ''
}
