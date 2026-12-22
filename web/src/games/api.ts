// Arkflix Games: cliente da API de jogos do servidor, direto do navegador.
// Nenhum servidor no código: quem entra digita o endereço, usuário e senha.
// A senha só vai no login (OAuth2 password); guardamos o token de acesso (30 min)
// e o de renovação (7 dias). O servidor precisa liberar a origem do portal (CORS).

const SESSION_KEY = 'arkflix-games-session'
const SCOPES = [
  'me.read',
  'me.write',
  'roms.read',
  'roms.write',
  'roms.user.read',
  'roms.user.write',
  'platforms.read',
  'platforms.write',
  'collections.read',
  'collections.write',
  'assets.read',
  'assets.write',
  'tasks.run',
  'users.read',
  'users.write',
  'devices.read',
  'devices.write',
].join(' ')

// Conta que não é admin: o servidor recusa (403) quem pede escopo de escrita de
// catálogo, de usuários ou de tarefas. Fica só com o que o perfil comum usa.
const USER_SCOPES = [
  'me.read',
  'me.write',
  'roms.read',
  'roms.user.read',
  'roms.user.write',
  'platforms.read',
  'collections.read',
  'collections.write',
  'assets.read',
  'assets.write',
  'devices.read',
  'devices.write',
].join(' ')

export interface GamesSession {
  server: string
  username: string
  role: string
  access: string
  refresh: string
  /** epoch ms em que o access vence */
  expires: number
}

export class GamesError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

// ---------- tipos ----------

export type RomStatus = 'incomplete' | 'finished' | 'completed_100' | 'retired' | 'never_playing'

export interface RomUser {
  id: number
  last_played?: string | null
  backlogged: boolean
  now_playing: boolean
  hidden: boolean
  rating: number
  difficulty: number
  completion: number
  status: RomStatus | null
}

export interface Metadatum {
  genres?: string[]
  franchises?: string[]
  collections?: string[]
  companies?: string[]
  game_modes?: string[]
  age_ratings?: string[]
  player_count?: string
  first_release_date?: number | null
  average_rating?: number | null
}

export interface Rom {
  id: number
  name: string
  slug?: string
  summary?: string | null
  platform_id: number
  platform_slug: string
  /** pasta do console no disco (o app desktop acha o jogo por ela) */
  platform_fs_slug?: string
  platform_display_name: string
  fs_name: string
  fs_size_bytes: number
  path_cover_small?: string | null
  path_cover_large?: string | null
  merged_screenshots?: string[]
  regions?: string[]
  languages?: string[]
  tags?: string[]
  metadatum?: Metadatum | null
  rom_user: RomUser
  created_at?: string
  youtube_video_id?: string | null
  user_collections?: Collection[]
  all_user_notes?: Note[]
  files?: Array<{ file_name: string; file_size_bytes: number }>
}

export interface Platform {
  id: number
  slug: string
  fs_slug: string
  name: string
  display_name: string
  custom_name?: string | null
  family_name?: string | null
  family_slug?: string | null
  generation?: number
  category?: string
  rom_count: number
  fs_size_bytes?: number
  url_logo?: string | null
  /** foto do console, caminho relativo ao servidor (vazio = sem foto) */
  logo_path?: string
  description?: string | null
}

export interface Collection {
  id: number
  name: string
  description?: string
  rom_ids: number[]
  rom_count: number
  path_cover_small?: string | null
  path_covers_small?: string[]
  is_public?: boolean
  is_favorite?: boolean
  is_virtual?: boolean
  owner_username?: string
}

export interface Note {
  id: number
  title: string
  content: string
  is_public: boolean
  username?: string
  updated_at?: string
}

export interface Stats {
  PLATFORMS: number
  ROMS: number
  SAVES: number
  STATES: number
  SCREENSHOTS: number
  TOTAL_FILESIZE_BYTES: number
}

export interface Task {
  task_key?: string
  task_name: string
  task_id?: string
  status: string
  created_at?: string
  ended_at?: string | null
}

// ---------- sessão ----------

type Listener = () => void
const listeners = new Set<Listener>()
let cached: GamesSession | null | undefined

export function getSession(): GamesSession | null {
  if (cached !== undefined) return cached
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    const parsed = raw ? (JSON.parse(raw) as GamesSession) : null
    cached = parsed?.server && parsed.refresh ? parsed : null
  } catch {
    cached = null
  }
  return cached
}

function setSession(next: GamesSession | null) {
  cached = next
  try {
    if (next) localStorage.setItem(SESSION_KEY, JSON.stringify(next))
    else localStorage.removeItem(SESSION_KEY)
  } catch {
    /* modo privado: fica na memória */
  }
  listeners.forEach((fn) => fn())
}

export function subscribeSession(fn: Listener): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function normalizeServer(input: string): string {
  const raw = input.trim()
  if (!raw) throw new GamesError('Informe o endereço do servidor.', 0)
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    throw new GamesError('Endereço do servidor inválido.', 0)
  }
  const local = ['localhost', '127.0.0.1'].includes(url.hostname)
  if (url.protocol !== 'https:' && !local) throw new GamesError('Use um endereço https://.', 0)
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}

interface TokenResponse {
  access_token: string
  refresh_token: string
  expires: number
}

async function tokenRequest(server: string, body: Record<string, string>): Promise<TokenResponse> {
  let res: Response
  try {
    res = await fetch(`${server}/api/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams(body).toString(),
      cache: 'no-store',
    })
  } catch {
    throw new GamesError(
      'Não deu pra falar com esse servidor. Confira o endereço e se o servidor libera este site.',
      0,
    )
  }
  if (res.status === 401 || res.status === 403 || res.status === 400) throw new GamesError('Usuário ou senha incorretos.', res.status)
  if (res.status === 404) throw new GamesError('Não achei um servidor de jogos nesse endereço.', 404)
  if (!res.ok) throw new GamesError(`O servidor respondeu HTTP ${res.status}.`, res.status)
  return (await res.json()) as TokenResponse
}

export async function login(serverInput: string, username: string, password: string): Promise<GamesSession> {
  const server = normalizeServer(serverInput)
  const ask = (scope: string) => tokenRequest(server, { grant_type: 'password', username, password, scope })
  // admin pede tudo; conta comum recebe 403 e tenta de novo só com o dela
  const t = await ask(SCOPES).catch((e: unknown) => {
    if (e instanceof GamesError && e.status === 403) return ask(USER_SCOPES)
    throw e
  })
  const me = await fetch(`${server}/api/users/me`, { headers: { Authorization: `Bearer ${t.access_token}` } })
    .then((r) => (r.ok ? (r.json() as Promise<{ username: string; role: string }>) : null))
    .catch(() => null)
  const session: GamesSession = {
    server,
    username: me?.username || username,
    role: me?.role || 'viewer',
    access: t.access_token,
    refresh: t.refresh_token,
    expires: Date.now() + (t.expires - 30) * 1000,
  }
  setSession(session)
  return session
}

export function logout() {
  setSession(null)
}

/** Perfis: põe (ou tira) a sessão de uma conta guardada, sem passar pelo login. */
export function adoptSession(next: GamesSession | null) {
  setSession(next)
}

let refreshing: Promise<GamesSession | null> | null = null

/** Token de acesso vencido: troca pelo de renovação (um pedido só, mesmo com várias chamadas).
 * Falha de rede ou do servidor lança o erro e mantém a sessão. */
async function freshSession(force = false): Promise<GamesSession | null> {
  const s = getSession()
  if (!s) return null
  if (!force && s.expires > Date.now()) return s
  refreshing ??= tokenRequest(s.server, { grant_type: 'refresh_token', refresh_token: s.refresh })
    .then((t) => {
      const next = { ...s, access: t.access_token, refresh: t.refresh_token || s.refresh, expires: Date.now() + (t.expires - 30) * 1000 }
      setSession(next)
      return next
    })
    .catch((err: unknown) => {
      // só a recusa do servidor desloga; rede caída ou 5xx não apaga a sessão
      if (!(err instanceof GamesError) || ![400, 401, 403].includes(err.status)) throw err
      setSession(null) // renovação venceu (7 dias): volta pro login
      return null
    })
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

// ---------- chamadas ----------

type Query = Record<string, string | number | boolean | undefined | null | Array<string | number>>

function qs(query: Query = {}): string {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue
    if (Array.isArray(v)) v.forEach((x) => p.append(k, String(x)))
    else p.set(k, String(v))
  }
  const s = p.toString()
  return s ? `?${s}` : ''
}

interface CallOptions {
  method?: string
  query?: Query
  json?: unknown
  form?: Record<string, string | undefined>
  /** application/x-www-form-urlencoded (o PUT de usuário do servidor só aceita assim) */
  urlencoded?: Record<string, string>
  signal?: AbortSignal
}

export async function api<T>(path: string, opts: CallOptions = {}, retry = true): Promise<T> {
  const s = await freshSession()
  if (!s) throw new GamesError('Sessão expirada.', 401)
  const headers: Record<string, string> = { Authorization: `Bearer ${s.access}`, Accept: 'application/json' }
  let body: BodyInit | undefined
  if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(opts.json)
  } else if (opts.urlencoded) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded'
    body = new URLSearchParams(opts.urlencoded).toString()
  } else if (opts.form) {
    const fd = new FormData()
    for (const [k, v] of Object.entries(opts.form)) if (v !== undefined) fd.append(k, v)
    body = fd
  }
  let res: Response
  try {
    res = await fetch(`${s.server}${path}${qs(opts.query)}`, { method: opts.method ?? 'GET', headers, body, signal: opts.signal, cache: 'no-store' })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new GamesError('Sem conexão com o servidor.', 0)
  }
  if (res.status === 401 && retry) {
    const again = await freshSession(true)
    if (again) return api<T>(path, opts, false)
  }
  if (!res.ok) {
    let detail = ''
    try {
      const j = (await res.json()) as { detail?: unknown }
      detail = typeof j.detail === 'string' ? j.detail : ''
    } catch {
      /* sem corpo */
    }
    if (res.status === 403) throw new GamesError(detail || 'Sem permissão pra isso.', 403)
    throw new GamesError(detail || `HTTP ${res.status}`, res.status)
  }
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

/** Capa, screenshot e afins: caminho relativo do servidor, público (não precisa de token). */
export function assetUrl(path: string | null | undefined): string | null {
  const s = getSession()
  if (!path || !s) return null
  if (/^https?:\/\//.test(path)) return path
  return `${s.server}${encodeURI(path).replace(/%25/g, '%')}`
}

/** Consoles que têm core no EmulatorJS (mesma lista do play.html do servidor). */
const WEB_CORES = new Set(['nes','famicom','fds','snes','sfam','n64','gb','gbc','gba','nds','psx','ps','psp','genesis','sega-mega-drive','megadrive','sms','gamegear','segacd','sega32','saturn','atari2600','atari7800','lynx','pcengine','tg16','ngp','ngpc','wonderswan','wonderswancolor','virtualboy','arcade','neogeo','mame','3do','jaguar'])
export const canPlayInBrowser = (slug: string) => WEB_CORES.has((slug || '').toLowerCase())

/** O emulador do Arkflix (EmulatorJS, servido pelo próprio servidor). O acesso vai no
 * fragmento (#), que não chega aos logs; a página lê e apaga da barra de endereço. */
export function playUrl(rom: Pick<Rom, 'id' | 'fs_name' | 'name' | 'platform_slug'>): string | null {
  const s = getSession()
  if (!s) return null
  const frag = new URLSearchParams({ api: s.server, token: s.access, refresh: s.refresh, rom: String(rom.id), slug: rom.platform_slug, file: rom.fs_name, name: rom.name })
  return `${new URL(s.server).origin}/emulator/play#${frag}`
}

// ---------- leitura ----------

export interface RomPage {
  items: Rom[]
  total: number
}

export type RomOrder = 'name' | 'created_at' | 'last_played' | 'first_release_date' | 'fs_size_bytes' | 'average_rating'

export interface RomQuery {
  search?: string
  platformId?: number
  collectionId?: number
  virtualCollectionId?: string
  favorite?: boolean
  lastPlayed?: boolean
  genres?: string[]
  statuses?: RomStatus[]
  order?: RomOrder
  dir?: 'asc' | 'desc'
  limit?: number
  offset?: number
}

export async function getRoms(q: RomQuery = {}, signal?: AbortSignal): Promise<RomPage> {
  const r = await api<{ items: Rom[]; total: number }>('/api/roms', {
    signal,
    query: {
      search_term: q.search,
      platform_ids: q.platformId,
      collection_id: q.collectionId,
      virtual_collection_id: q.virtualCollectionId,
      favorite: q.favorite,
      last_played: q.lastPlayed,
      genres: q.genres,
      statuses: q.statuses,
      order_by: q.order ?? 'name',
      order_dir: q.dir ?? (q.order && q.order !== 'name' ? 'desc' : 'asc'),
      limit: q.limit ?? 500,
      offset: q.offset ?? 0,
      with_total: true,
    },
  })
  return { items: r.items ?? [], total: r.total ?? r.items?.length ?? 0 }
}

/** A biblioteca inteira: o servidor devolve no máximo `pageSize` por pedido, então pagina até o total. */
export async function getAllRoms(q: Omit<RomQuery, 'limit' | 'offset'> = {}, pageSize = 500): Promise<RomPage> {
  const items: Rom[] = []
  let total = 0
  // teto de segurança: um servidor que ignora o offset não prende o laço
  for (let page = 0; page < 200; page++) {
    const r = await getRoms({ ...q, limit: pageSize, offset: items.length })
    items.push(...r.items)
    total = r.total
    if (r.items.length < pageSize || items.length >= total) break
  }
  return { items, total: Math.max(total, items.length) }
}

export const getRom = (id: number) => api<Rom>(`/api/roms/${id}`)
export const getPlatforms = () => api<Platform[]>('/api/platforms')
export const getPlatform = (id: number) => api<Platform>(`/api/platforms/${id}`)
export const getCollections = () => api<Collection[]>('/api/collections')
export const getCollection = (id: number) => api<Collection>(`/api/collections/${id}`)
export const getStats = () => api<Stats>('/api/stats')
export const getFilters = () => api<{ genres?: string[]; franchises?: string[] }>('/api/roms/filters')

export async function getVirtualCollections(type: 'franchise' | 'genre' | 'collection' | 'company' = 'franchise'): Promise<Collection[]> {
  return api<Collection[]>('/api/collections/virtual', { query: { type, limit: 60 } })
}

export async function getSimilar(id: number): Promise<Rom[]> {
  const r = await api<Array<{ rom: Rom } | Rom>>(`/api/roms/${id}/similar`)
  return (r ?? []).map((x) => ('rom' in x ? x.rom : x))
}

export async function getTasks(): Promise<Task[]> {
  return (await api<Task[]>('/api/tasks/status')) ?? []
}

// ---------- escrita (tudo grava no banco do servidor) ----------

export type PropsPatch = Partial<Pick<RomUser, 'backlogged' | 'now_playing' | 'hidden' | 'rating' | 'difficulty' | 'completion' | 'status'>>

export async function setProps(id: number, patch: PropsPatch): Promise<RomUser> {
  return api<RomUser>(`/api/roms/${id}/props`, { method: 'PUT', json: patch })
}

export async function editRom(id: number, fields: { name: string; summary: string }): Promise<Rom> {
  return api<Rom>(`/api/roms/${id}`, { method: 'PUT', form: fields })
}

export async function createCollection(name: string, description = '', isPublic = false, favorite = false): Promise<Collection> {
  return api<Collection>('/api/collections', {
    method: 'POST',
    query: { is_public: isPublic, is_favorite: favorite || undefined },
    form: { name, description, url_cover: '' },
  })
}

export async function updateCollection(c: Collection, changes: { name?: string; description?: string; isPublic?: boolean }): Promise<Collection> {
  return api<Collection>(`/api/collections/${c.id}`, {
    method: 'PUT',
    query: { is_public: changes.isPublic ?? c.is_public },
    form: { name: changes.name ?? c.name, description: changes.description ?? c.description ?? '', rom_ids: JSON.stringify(c.rom_ids) },
  })
}

export async function deleteCollection(id: number): Promise<void> {
  await api(`/api/collections/${id}`, { method: 'DELETE' })
}

export async function addToCollection(id: number, romIds: number[]): Promise<void> {
  if (romIds.length) await api(`/api/collections/${id}/roms`, { method: 'POST', json: { rom_ids: romIds } })
}

export async function removeFromCollection(id: number, romIds: number[]): Promise<void> {
  if (romIds.length) await api(`/api/collections/${id}/roms`, { method: 'DELETE', json: { rom_ids: romIds } })
}

/** Favoritos = a coleção marcada is_favorite (criada na primeira vez). */
export async function favoritesCollection(create = false): Promise<Collection | null> {
  const all = await getCollections()
  const fav = all.find((c) => c.is_favorite)
  if (fav || !create) return fav ?? null
  return createCollection('Favoritos', '', false, true)
}

export async function addNote(romId: number, title: string, content: string, isPublic = false): Promise<Note> {
  return api<Note>(`/api/roms/${romId}/notes`, { method: 'POST', json: { title, content, is_public: isPublic, tags: [] } })
}

export async function updateNote(romId: number, noteId: number, changes: { title: string; content: string; is_public: boolean }): Promise<Note> {
  return api<Note>(`/api/roms/${romId}/notes/${noteId}`, { method: 'PUT', json: changes })
}

export async function deleteNote(romId: number, noteId: number): Promise<void> {
  await api(`/api/roms/${romId}/notes/${noteId}`, { method: 'DELETE' })
}

export async function renamePlatform(id: number, customName: string): Promise<Platform> {
  return api<Platform>(`/api/platforms/${id}`, { method: 'PUT', json: { custom_name: customName || null } })
}

export type ScanType = 'quick' | 'update' | 'unmatched' | 'complete'

export async function startScan(type: ScanType, platformIds: number[] = []): Promise<void> {
  await api('/api/tasks/scan', { method: 'POST', json: { type, platforms: platformIds, platform_fs_slugs: [], roms_ids: [], apis: null, launchbox_remote_enabled: false } })
}

// ---------- formatação ----------

export const STATUS_LABEL: Record<RomStatus, string> = {
  incomplete: 'Jogando',
  finished: 'Zerado',
  completed_100: '100%',
  retired: 'Abandonado',
  never_playing: 'Nunca vou jogar',
}

export function formatBytes(bytes: number | undefined): string {
  if (!bytes) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toLocaleString('pt-BR', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[i]}`
}

export function releaseYear(rom: Rom): number | null {
  const ts = rom.metadatum?.first_release_date
  return ts ? new Date(ts).getUTCFullYear() : null
}

export function platformName(p: Pick<Platform, 'custom_name' | 'display_name' | 'name'>): string {
  return p.custom_name || p.display_name || p.name
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

// ---------- administração (admin) ----------

export interface GamesUser {
  id: number
  username: string
  email?: string | null
  enabled: boolean
  role: 'admin' | 'editor' | 'viewer' | 'user' | string
  last_login?: string | null
  last_active?: string | null
  created_at?: string
}

export interface GamesDevice {
  id: string
  user_id: number
  name: string
  platform?: string | null
  client?: string | null
  client_version?: string | null
  ip_address?: string | null
  last_seen?: string | null
}

export interface ClientToken {
  id: number
  name: string
  scopes: string[]
  username?: string
  last_used_at?: string | null
  expires_at?: string | null
  created_at?: string
}

export interface TaskInfo {
  name: string
  title: string
  description?: string
  enabled?: boolean
  manual_run?: boolean
  cron_string?: string | null
}

export interface AuditEvent {
  id: number
  action: string
  category: string
  occurred_at: string
  actor_name?: string | null
  target_type?: string | null
  target_name?: string | null
  ip_address?: string | null
  device_name?: string | null
}

export const getUsers = () => api<GamesUser[]>('/api/users')
export const createUser = (u: { username: string; email: string; password: string; role: string }) => api<GamesUser>('/api/users', { method: 'POST', json: u })
/** Um campo por pedido: o servidor recusa (403) algumas combinações num PUT só. */
export async function updateUser(id: number, changes: Partial<{ username: string; email: string; password: string; role: string; enabled: boolean }>) {
  for (const [k, v] of Object.entries(changes)) {
    if (v === undefined || v === '') continue
    await api<GamesUser>(`/api/users/${id}`, { method: 'PUT', urlencoded: { [k]: String(v) } })
  }
}
export const deleteUser = (id: number) => api(`/api/users/${id}`, { method: 'DELETE' })
export const getDevices = () => api<GamesDevice[]>('/api/devices')
export const deleteDevice = (id: string) => api(`/api/devices/${id}`, { method: 'DELETE' })
export const getClientTokens = () => api<ClientToken[]>('/api/client-tokens/all')
export const revokeClientToken = (id: number) => api(`/api/client-tokens/${id}/admin`, { method: 'DELETE' })
export const getTaskList = () => api<{ scheduled?: TaskInfo[]; manual?: TaskInfo[]; watcher?: TaskInfo[] }>('/api/tasks')
export const runTask = (name: string) => api(`/api/tasks/run/${name}`, { method: 'POST', json: {} })
export async function getAudit(limit = 50): Promise<AuditEvent[]> {
  const r = await api<{ items: AuditEvent[] }>('/api/audit-events', { query: { limit } })
  return r.items ?? []
}
export async function getVersion(): Promise<string> {
  const s = getSession()
  if (!s) return ''
  const r = await fetch(`${s.server}/api/heartbeat`).then((x) => x.json() as Promise<{ SYSTEM?: { VERSION?: string } }>)
  return r.SYSTEM?.VERSION ?? ''
}
