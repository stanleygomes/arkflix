// Arkflix Cinema: cliente do Jellyfin direto do navegador (o Jellyfin libera CORS).
// Nenhum servidor no código: quem entra digita endereço, usuário e senha.
// A senha só vai no login; guardamos o token de acesso (vale até o Sair).
// Progresso, assistidos e favoritos ficam no próprio Jellyfin: o portal não guarda nada.

const SESSION_KEY = 'arkflix-cinema-session'
const DEVICE_KEY = 'arkflix-cinema-device'
const CLIENT = 'Arkflix Cinema'
const VERSION = '1.0.0'
export const TICKS = 10_000_000 // 1 s em ticks do Jellyfin

export interface CinemaSession {
  server: string
  userId: string
  username: string
  isAdmin: boolean
  token: string
}

export class CinemaError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

// ---------- tipos (só o que a tela usa) ----------

export interface UserData {
  PlaybackPositionTicks?: number
  PlayCount?: number
  IsFavorite?: boolean
  Played?: boolean
  PlayedPercentage?: number
  UnplayedItemCount?: number
  LastPlayedDate?: string
}

export interface MediaStream {
  Type: 'Video' | 'Audio' | 'Subtitle' | string
  Codec?: string
  DisplayTitle?: string
  Language?: string
  DisplayLanguage?: string
  Width?: number
  Height?: number
  Index: number
  IsDefault?: boolean
}

export interface MediaSource {
  Id: string
  Container?: string
  Size?: number
  Bitrate?: number
  Path?: string
  MediaStreams?: MediaStream[]
}

export interface Person {
  Id: string
  Name: string
  Role?: string
  Type?: string
  PrimaryImageTag?: string
}

export interface Item {
  Id: string
  Name: string
  OriginalTitle?: string
  Type: 'Movie' | 'Series' | 'Season' | 'Episode' | 'BoxSet' | 'Playlist' | 'CollectionFolder' | 'Person' | string
  ProductionYear?: number
  PremiereDate?: string
  EndDate?: string
  Overview?: string
  Taglines?: string[]
  Genres?: string[]
  Tags?: string[]
  Studios?: Array<{ Name: string }>
  OfficialRating?: string
  RatingDescriptors?: string[]
  RemoteTrailers?: Array<{ Url: string; Name?: string }>
  CommunityRating?: number
  /** Notas da crítica (OMDb): IMDb 0-10, Rotten Tomatoes %, Metacritic 0-100. */
  ImdbRating?: number
  CriticRating?: number
  Metascore?: number
  RunTimeTicks?: number
  ImageTags?: Record<string, string>
  BackdropImageTags?: string[]
  ParentBackdropItemId?: string
  ParentBackdropImageTags?: string[]
  ParentThumbItemId?: string
  ParentThumbImageTag?: string
  SeriesId?: string
  SeriesName?: string
  SeriesPrimaryImageTag?: string
  SeasonId?: string
  SeasonName?: string
  IndexNumber?: number
  ParentIndexNumber?: number
  ChildCount?: number
  RecursiveItemCount?: number
  UserData?: UserData
  People?: Person[]
  MediaSources?: MediaSource[]
  ProviderIds?: Record<string, string>
  DateCreated?: string
  Status?: string
  CollectionType?: string
  CanDelete?: boolean
  LockData?: boolean
  Path?: string
}

export interface Page<T> {
  Items: T[]
  TotalRecordCount: number
}

export interface UserPolicy {
  IsAdministrator: boolean
  IsDisabled: boolean
  IsHidden: boolean
  EnableAllFolders: boolean
  EnabledFolders: string[]
  EnableContentDeletion: boolean
  EnableContentDownloading: boolean
  EnableRemoteAccess: boolean
  EnableMediaPlayback: boolean
  EnableVideoPlaybackTranscoding: boolean
  EnableCollectionManagement: boolean
  [key: string]: unknown
}

export interface User {
  Id: string
  Name: string
  HasPassword: boolean
  LastLoginDate?: string
  LastActivityDate?: string
  PrimaryImageTag?: string
  Policy: UserPolicy
}

export interface Session {
  Id: string
  UserName?: string
  UserId?: string
  Client: string
  DeviceName: string
  DeviceId?: string
  LastActivityDate: string
  RemoteEndPoint?: string
  SupportsRemoteControl?: boolean
  NowPlayingItem?: Item
  PlayState?: { PositionTicks?: number; IsPaused?: boolean; PlayMethod?: string }
}

export interface Task {
  Id: string
  Name: string
  Description?: string
  Category: string
  State: 'Idle' | 'Running' | 'Cancelling'
  CurrentProgressPercentage?: number
  LastExecutionResult?: { EndTimeUtc?: string; Status?: string; ErrorMessage?: string }
  IsHidden?: boolean
}

export interface VirtualFolder {
  Name: string
  ItemId: string
  CollectionType?: string
  Locations: string[]
  RefreshStatus?: string
  RefreshProgress?: number
}

export interface ActivityEntry {
  Id: number
  Name: string
  ShortOverview?: string
  Type: string
  Date: string
  UserId?: string
  Severity: string
}

export interface Device {
  Id: string
  Name: string
  AppName: string
  AppVersion?: string
  LastUserName?: string
  DateLastActivity?: string
}

export interface SystemInfo {
  ServerName: string
  Version: string
  OperatingSystemDisplayName?: string
  HasPendingRestart?: boolean
  CanSelfRestart?: boolean
  HasUpdateAvailable?: boolean
}

// ---------- sessão ----------

type Listener = () => void
const listeners = new Set<Listener>()
let cached: CinemaSession | null | undefined

export function getSession(): CinemaSession | null {
  if (cached !== undefined) return cached
  try {
    const parsed = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null') as CinemaSession | null
    cached = parsed?.server && parsed.token && parsed.userId ? parsed : null
  } catch {
    cached = null
  }
  return cached
}

function setSession(next: CinemaSession | null) {
  cached = next
  try {
    if (next) localStorage.setItem(SESSION_KEY, JSON.stringify(next))
    else localStorage.removeItem(SESSION_KEY)
  } catch {
    /* modo privado */
  }
  listeners.forEach((fn) => fn())
}

export function subscribeSession(fn: Listener): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY)
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem(DEVICE_KEY, id)
    }
    return id
  } catch {
    return 'arkflix-cinema'
  }
}

function deviceName(): string {
  const ua = navigator.userAgent
  const browser = /Firefox/.test(ua) ? 'Firefox' : /Edg\//.test(ua) ? 'Edge' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Navegador'
  return `${browser} (Arkflix)`
}

function authHeader(token?: string): string {
  const parts = [`Client="${CLIENT}"`, `Device="${deviceName()}"`, `DeviceId="${deviceId()}"`, `Version="${VERSION}"`]
  if (token) parts.push(`Token="${token}"`)
  return `MediaBrowser ${parts.join(', ')}`
}

export function normalizeServer(input: string): string {
  const raw = input.trim()
  if (!raw) throw new CinemaError('Informe o endereço do servidor.', 0)
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    throw new CinemaError('Endereço do servidor inválido.', 0)
  }
  const local = ['localhost', '127.0.0.1'].includes(url.hostname)
  if (url.protocol !== 'https:' && !local) throw new CinemaError('Use um endereço https://.', 0)
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}

export async function login(serverInput: string, username: string, password: string): Promise<CinemaSession> {
  const server = normalizeServer(serverInput)
  let res: Response
  try {
    res = await fetch(`${server}/Users/AuthenticateByName`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authHeader() },
      body: JSON.stringify({ Username: username, Pw: password }),
      cache: 'no-store',
    })
  } catch {
    throw new CinemaError('Não deu pra falar com esse servidor. Confira o endereço.', 0)
  }
  if (res.status === 401 || res.status === 403) throw new CinemaError('Usuário ou senha incorretos.', res.status)
  if (res.status === 404) throw new CinemaError('Não achei um servidor do Cinema nesse endereço.', 404)
  if (!res.ok) throw new CinemaError(`O servidor respondeu HTTP ${res.status}.`, res.status)
  const data = (await res.json()) as { AccessToken: string; User: { Id: string; Name: string; Policy?: { IsAdministrator?: boolean } } }
  const session: CinemaSession = {
    server,
    userId: data.User.Id,
    username: data.User.Name,
    isAdmin: !!data.User.Policy?.IsAdministrator,
    token: data.AccessToken,
  }
  setSession(session)
  return session
}

/** Sair derruba o token no Jellyfin também (some da lista de dispositivos). */
/** Perfis: põe (ou tira) a sessão de uma conta guardada, sem passar pelo login. */
export function adoptSession(next: CinemaSession | null) {
  setSession(next)
}

export async function logout() {
  const s = getSession()
  setSession(null)
  if (s) await fetch(`${s.server}/Sessions/Logout`, { method: 'POST', headers: { Authorization: authHeader(s.token) } }).catch(() => {})
}

// ---------- chamadas ----------

type Query = Record<string, string | number | boolean | undefined | null | string[]>

function qs(query: Query = {}): string {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue
    p.set(k, Array.isArray(v) ? v.join(',') : String(v))
  }
  const s = p.toString()
  return s ? `?${s}` : ''
}

export async function jf<T>(path: string, opts: { method?: string; query?: Query; json?: unknown; signal?: AbortSignal; keepalive?: boolean } = {}): Promise<T> {
  const s = getSession()
  if (!s) throw new CinemaError('Sem sessão.', 401)
  const headers: Record<string, string> = { Authorization: authHeader(s.token), Accept: 'application/json' }
  if (opts.json !== undefined) headers['Content-Type'] = 'application/json'
  let res: Response
  try {
    res = await fetch(`${s.server}${path}${qs(opts.query)}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined,
      signal: opts.signal,
      keepalive: opts.keepalive,
      cache: 'no-store',
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new CinemaError('Sem conexão com o servidor.', 0)
  }
  if (res.status === 401) {
    setSession(null) // token revogado (Sair em outro lugar, senha trocada)
    throw new CinemaError('Sessão expirada. Entre de novo.', 401)
  }
  if (res.status === 403) throw new CinemaError('Sem permissão pra isso no servidor.', 403)
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new CinemaError(text.slice(0, 200) || `HTTP ${res.status}`, res.status)
  }
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const uid = () => getSession()?.userId ?? ''

export const FIELDS = 'Overview,Genres,Taglines,Studios,OfficialRating,RatingDescriptors,RemoteTrailers,CommunityRating,CriticRating,ProductionYear,PremiereDate,People,ProviderIds,MediaSources,DateCreated,Tags,ChildCount,RecursiveItemCount,CanDelete,Path,EndDate,Status'

// ---------- imagens (públicas no Jellyfin) ----------

export type ImageType = 'Primary' | 'Backdrop' | 'Thumb' | 'Logo'

export function imageUrl(id: string | undefined, type: ImageType, opts: { tag?: string; width?: number; index?: number } = {}): string | null {
  const s = getSession()
  if (!s || !id) return null
  const idx = type === 'Backdrop' ? `/${opts.index ?? 0}` : ''
  return `${s.server}/Items/${id}/Images/${type}${idx}${qs({ tag: opts.tag, maxWidth: opts.width, quality: 90 })}`
}

/** Capa vertical (pôster); episódio sem imagem usa a da série. */
export function posterUrl(item: Item, width = 400): string | null {
  if (item.ImageTags?.Primary) return imageUrl(item.Id, 'Primary', { tag: item.ImageTags.Primary, width })
  if (item.SeriesId && item.SeriesPrimaryImageTag) return imageUrl(item.SeriesId, 'Primary', { tag: item.SeriesPrimaryImageTag, width })
  return null
}

/** Imagem larga: fundo do próprio item, do pai (série) ou miniatura. */
export function backdropUrl(item: Item, width = 1600): string | null {
  if (item.BackdropImageTags?.length) return imageUrl(item.Id, 'Backdrop', { tag: item.BackdropImageTags[0], width })
  if (item.ParentBackdropItemId && item.ParentBackdropImageTags?.length) return imageUrl(item.ParentBackdropItemId, 'Backdrop', { tag: item.ParentBackdropImageTags[0], width })
  if (item.ImageTags?.Thumb) return imageUrl(item.Id, 'Thumb', { tag: item.ImageTags.Thumb, width })
  return null
}

/** Miniatura 16:9 (episódio, continuar assistindo). */
export function thumbUrl(item: Item, width = 640): string | null {
  if (item.Type === 'Episode' && item.ImageTags?.Primary) return imageUrl(item.Id, 'Primary', { tag: item.ImageTags.Primary, width })
  if (item.ImageTags?.Thumb) return imageUrl(item.Id, 'Thumb', { tag: item.ImageTags.Thumb, width })
  if (item.ParentThumbItemId && item.ParentThumbImageTag) return imageUrl(item.ParentThumbItemId, 'Thumb', { tag: item.ParentThumbImageTag, width })
  return backdropUrl(item, width)
}

export function logoUrl(item: Item, width = 600): string | null {
  return item.ImageTags?.Logo ? imageUrl(item.Id, 'Logo', { tag: item.ImageTags.Logo, width }) : null
}

export function personUrl(p: Person, width = 240): string | null {
  return p.PrimaryImageTag ? imageUrl(p.Id, 'Primary', { tag: p.PrimaryImageTag, width }) : null
}

// ---------- leitura ----------

export const getViews = () => jf<Page<Item>>('/UserViews', { query: { userId: uid() } })
export const getItem = (id: string) => jf<Item>(`/Items/${id}`, { query: { userId: uid(), fields: FIELDS } })
export const getResume = () => jf<Page<Item>>('/UserItems/Resume', { query: { userId: uid(), limit: 16, mediaTypes: 'Video', fields: 'Overview' } })
export const getNextUp = () => jf<Page<Item>>('/Shows/NextUp', { query: { userId: uid(), limit: 16, fields: 'Overview' } })
export const getLatest = (type: 'Movie' | 'Series', limit = 18) =>
  jf<Item[]>('/Items/Latest', { query: { userId: uid(), includeItemTypes: type, limit, fields: 'Overview,Genres', groupItems: true } })
export const getSimilar = (id: string) => jf<Page<Item>>(`/Items/${id}/Similar`, { query: { userId: uid(), limit: 12 } })
export const getSeasons = (seriesId: string) => jf<Page<Item>>(`/Shows/${seriesId}/Seasons`, { query: { userId: uid(), fields: 'Overview' } })
export const getEpisodes = (seriesId: string, seasonId?: string) =>
  jf<Page<Item>>(`/Shows/${seriesId}/Episodes`, { query: { userId: uid(), seasonId, fields: 'Overview,MediaSources' } })

export interface ItemQuery {
  types: Array<'Movie' | 'Series' | 'Episode' | 'BoxSet'>
  search?: string
  genres?: string[]
  sortBy?: string
  sortOrder?: 'Ascending' | 'Descending'
  isPlayed?: boolean
  isFavorite?: boolean
  parentId?: string
  limit?: number
  startIndex?: number
}

export function getItems(q: ItemQuery, signal?: AbortSignal) {
  return jf<Page<Item>>('/Items', {
    signal,
    query: {
      userId: uid(),
      recursive: true,
      includeItemTypes: q.types,
      searchTerm: q.search,
      genres: q.genres?.join('|'),
      sortBy: q.sortBy ?? 'SortName',
      sortOrder: q.sortOrder ?? 'Ascending',
      isPlayed: q.isPlayed,
      isFavorite: q.isFavorite,
      parentId: q.parentId,
      fields: 'Overview,Genres,DateCreated,CommunityRating,OfficialRating',
      imageTypeLimit: 1,
      limit: q.limit ?? 500,
      startIndex: q.startIndex,
    },
  })
}

/** Todos os itens do filtro, de 500 em 500 até o total (a tela não fica nos primeiros 500). */
export async function getAllItems(q: Omit<ItemQuery, 'limit' | 'startIndex'>, pageSize = 500): Promise<Page<Item>> {
  const items: Item[] = []
  let total = 0
  // teto de segurança: um servidor que ignora o startIndex não prende o laço
  for (let page = 0; page < 200; page++) {
    const r = await getItems({ ...q, limit: pageSize, startIndex: items.length })
    items.push(...(r.Items ?? []))
    total = r.TotalRecordCount ?? items.length
    if ((r.Items?.length ?? 0) < pageSize || items.length >= total) break
  }
  return { Items: items, TotalRecordCount: Math.max(total, items.length) }
}

export async function getGenres(types: string[]): Promise<string[]> {
  const r = await jf<Page<Item>>('/Genres', { query: { userId: uid(), includeItemTypes: types, sortBy: 'SortName' } })
  return r.Items.map((g) => g.Name)
}

export const getCounts = () => jf<{ MovieCount: number; SeriesCount: number; EpisodeCount: number; BoxSetCount: number }>('/Items/Counts', { query: { userId: uid() } })

// ---------- ações do usuário (gravam no Jellyfin) ----------

export async function setPlayed(id: string, played: boolean) {
  await jf(`/UserPlayedItems/${id}`, { method: played ? 'POST' : 'DELETE', query: { userId: uid() } })
}

export async function setFavorite(id: string, favorite: boolean) {
  await jf(`/UserFavoriteItems/${id}`, { method: favorite ? 'POST' : 'DELETE', query: { userId: uid() } })
}

export async function createCollection(name: string, ids: string[]): Promise<{ Id: string }> {
  return jf<{ Id: string }>('/Collections', { method: 'POST', query: { name, ids } })
}

export async function addToCollection(id: string, ids: string[]) {
  await jf(`/Collections/${id}/Items`, { method: 'POST', query: { ids } })
}

export async function removeFromCollection(id: string, ids: string[]) {
  await jf(`/Collections/${id}/Items`, { method: 'DELETE', query: { ids } })
}

// ---------- reprodução ----------

/** O navegador toca este arquivo sem transcodificar? (mp4 h264/av1 + aac, no caso do Arkflix) */
export function canDirectPlay(source: MediaSource | undefined): boolean {
  if (!source) return false
  const v = document.createElement('video')
  const video = source.MediaStreams?.find((s) => s.Type === 'Video')?.Codec ?? ''
  const audio = source.MediaStreams?.find((s) => s.Type === 'Audio')?.Codec ?? ''
  const vmime = video === 'h264' ? 'avc1.640028' : video === 'av1' ? 'av01.0.08M.08' : video === 'hevc' ? 'hvc1.1.6.L120.90' : video === 'vp9' ? 'vp09.00.40.08' : ''
  const amime = audio === 'aac' ? 'mp4a.40.2' : audio === 'mp3' ? 'mp4a.69' : audio === 'opus' ? 'opus' : audio === 'ac3' ? 'ac-3' : ''
  const container = source.Container === 'mkv' || source.Container === 'webm' ? 'webm' : 'mp4'
  if (!vmime || !amime) return false
  return v.canPlayType(`video/${container}; codecs="${vmime}, ${amime}"`) !== ''
}

/**
 * Erro no <video>: arquivo direto que o navegador não decodificou cai pra
 * conversão do Jellyfin; se a conversão também falha, é erro (sem repetir).
 */
export function playbackFallback(direct: boolean, mediaError: boolean): 'transcode' | 'fail' {
  return direct && mediaError ? 'transcode' : 'fail'
}

/** O que o player diz enquanto espera: quanto mais longa a espera, mais direto. */
export function loadingLabel(w: { level: number; seekTo: number | null; started: boolean; resumeAt: number }): string {
  if (w.level >= 3) return 'Está demorando mais que o normal'
  if (w.level === 2) return 'Ainda carregando…'
  if (w.seekTo !== null) return `Indo pra ${clock(w.seekTo)}`
  if (w.started) return 'Carregando'
  return w.resumeAt > 5 ? `Retomando de ${clock(w.resumeAt)}` : 'Preparando'
}

const warmed = new Set<string>()

/**
 * Pede o começo do arquivo e larga: quando o play vier, o servidor já tem ele
 * à mão. Só no direto (a conversão começaria a trabalhar à toa) e uma vez por título.
 */
export function warmStream(item: Item): void {
  const source = item.MediaSources?.[0]
  if (!source || warmed.has(item.Id) || !getSession() || !canDirectPlay(source)) return
  warmed.add(item.Id)
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), 20_000)
  void fetch(streamUrl(item.Id, source, true), { headers: { Range: 'bytes=0-4194303' }, signal: stop.signal })
    .then((r) => r.arrayBuffer())
    .catch(() => warmed.delete(item.Id))
    .finally(() => clearTimeout(timer))
}

/** Link do arquivo original como anexo (filme ou episódio). */
export function downloadUrl(id: string): string {
  const s = getSession()!
  return `${s.server}/Items/${id}/Download${qs({ api_key: s.token })}`
}

export function streamUrl(id: string, source: MediaSource, direct: boolean, startSeconds = 0): string {
  const s = getSession()!
  if (direct) return `${s.server}/Videos/${id}/stream${qs({ static: true, mediaSourceId: source.Id, api_key: s.token, deviceId: deviceId() })}`
  // plano B: o Jellyfin converte pra mp4 h264/aac na hora (seek = recomeçar daquele ponto)
  return `${s.server}/Videos/${id}/stream.mp4${qs({
    mediaSourceId: source.Id,
    api_key: s.token,
    deviceId: deviceId(),
    videoCodec: 'h264',
    audioCodec: 'aac',
    maxWidth: 1920,
    videoBitRate: 8_000_000,
    audioBitRate: 192_000,
    startTimeTicks: Math.floor(startSeconds * TICKS),
    copyTimestamps: false,
  })}`
}

export interface PlaybackReport {
  itemId: string
  mediaSourceId: string
  playSessionId: string
  positionSeconds: number
  isPaused: boolean
  direct: boolean
}

function playbackBody(r: PlaybackReport) {
  return {
    ItemId: r.itemId,
    MediaSourceId: r.mediaSourceId,
    PlaySessionId: r.playSessionId,
    PositionTicks: Math.floor(r.positionSeconds * TICKS),
    IsPaused: r.isPaused,
    CanSeek: true,
    PlayMethod: r.direct ? 'DirectPlay' : 'Transcode',
  }
}

export const reportStart = (r: PlaybackReport) => jf('/Sessions/Playing', { method: 'POST', json: playbackBody(r) })
export const reportProgress = (r: PlaybackReport) => jf('/Sessions/Playing/Progress', { method: 'POST', json: playbackBody(r) })
/** keepalive: chega no servidor mesmo fechando a aba. */
export const reportStopped = (r: PlaybackReport) => jf('/Sessions/Playing/Stopped', { method: 'POST', json: playbackBody(r), keepalive: true })

// ---------- admin ----------

export const getSystemInfo = () => jf<SystemInfo>('/System/Info')
export const getUsers = () => jf<User[]>('/Users')
export const getSessions = () => jf<Session[]>('/Sessions', { query: { activeWithinSeconds: 960 } })
export const getTasks = () => jf<Task[]>('/ScheduledTasks', { query: { isHidden: false } })
export const getFolders = () => jf<VirtualFolder[]>('/Library/VirtualFolders')
export const getActivity = (limit = 40) => jf<Page<ActivityEntry>>('/System/ActivityLog/Entries', { query: { limit, startIndex: 0 } })
export const getDevices = () => jf<Page<Device>>('/Devices')

export const createUser = (name: string, password: string) => jf<User>('/Users/New', { method: 'POST', json: { Name: name, Password: password } })
export const deleteUser = (id: string) => jf(`/Users/${id}`, { method: 'DELETE' })
export const setUserPolicy = (id: string, policy: UserPolicy) => jf(`/Users/${id}/Policy`, { method: 'POST', json: policy })
export const setUserPassword = (id: string, newPassword: string) =>
  jf('/Users/Password', { method: 'POST', query: { userId: id }, json: { NewPw: newPassword, ResetPassword: false } })

export const scanAll = () => jf('/Library/Refresh', { method: 'POST' })
export const refreshItem = (id: string, replaceAll = false) =>
  jf(`/Items/${id}/Refresh`, {
    method: 'POST',
    query: {
      recursive: true,
      metadataRefreshMode: replaceAll ? 'FullRefresh' : 'Default',
      imageRefreshMode: replaceAll ? 'FullRefresh' : 'Default',
      replaceAllMetadata: replaceAll,
      replaceAllImages: replaceAll,
    },
  })
export const runTask = (id: string) => jf(`/ScheduledTasks/Running/${id}`, { method: 'POST' })
export const stopTask = (id: string) => jf(`/ScheduledTasks/Running/${id}`, { method: 'DELETE' })
export const deleteDevice = (id: string) => jf('/Devices', { method: 'DELETE', query: { id } })
export const sendMessage = (sessionId: string, text: string) =>
  jf(`/Sessions/${sessionId}/Message`, { method: 'POST', json: { Header: 'Arkflix', Text: text, TimeoutMs: 8000 } })
export const stopSession = (sessionId: string) => jf(`/Sessions/${sessionId}/Playing/Stop`, { method: 'POST' })
export const restartServer = () => jf('/System/Restart', { method: 'POST' })

/** Edita só os campos da tela: busca o item inteiro e devolve com as mudanças (a API exige o DTO todo). */
export async function editItem(id: string, changes: Partial<Pick<Item, 'Name' | 'OriginalTitle' | 'Overview' | 'ProductionYear' | 'OfficialRating' | 'Genres' | 'Tags' | 'Taglines'>> & { LockData?: boolean }) {
  const full = await jf<Item & Record<string, unknown>>(`/Items/${id}`, { query: { userId: uid() } })
  await jf(`/Items/${id}`, { method: 'POST', json: { ...full, ...changes } })
}

export const deleteItem = (id: string) => jf(`/Items/${id}`, { method: 'DELETE' })

// ---------- formatação ----------

export function runtime(ticks?: number): string {
  if (!ticks) return ''
  // menos de meio minuto arredondava pra "0 min": curtinho vai em segundos
  const sec = Math.round(ticks / TICKS)
  if (sec < 60) return `${Math.max(1, sec)} s`
  const min = Math.round(ticks / TICKS / 60)
  const h = Math.floor(min / 60)
  return h ? `${h}h ${String(min % 60).padStart(2, '0')}min` : `${min} min`
}

export function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const s = Math.floor(seconds)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`
}

export function episodeLabel(item: Item): string {
  const s = item.ParentIndexNumber
  const e = item.IndexNumber
  if (s === undefined && e === undefined) return ''
  return `T${s ?? '?'} · E${e ?? '?'}`
}

export function progressOf(item: Item): number {
  const pct = item.UserData?.PlayedPercentage
  if (pct) return pct
  const pos = item.UserData?.PlaybackPositionTicks ?? 0
  return item.RunTimeTicks && pos ? (pos / item.RunTimeTicks) * 100 : 0
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

export function formatBytes(bytes?: number): string {
  if (!bytes) return '—'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toLocaleString('pt-BR', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${u[i]}`
}
