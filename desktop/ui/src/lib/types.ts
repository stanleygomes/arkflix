// Espelho das structs do Go (internal/core, settings, saves...). Mudou lá, muda aqui.

export interface Palette {
  bg: string
  surface: string
  accent: string
  accent2: string
  text: string
  muted: string
}

export interface System {
  slug: string
  name: string
  short: string
  maker: string
  year: number
  media: 'cartridge' | 'disc' | 'umd' | 'card' | 'arcade'
  exts: string[]
  emulator: string
  core?: string
  palette: Palette
}

export interface Game {
  id: string
  system: string
  title: string
  fileName: string
  folder: string
  root: string
  local: boolean
  size: number
  added: number
  name: string
  summary: string
  year: number
  genres: string[]
  players: string
  cover: string
  snap: string
  titleShot: string
  manual?: string
  video?: string
  favorite: boolean
  hidden?: boolean
  lastPlayed: number
  playTime: number
  plays: number
  hasSaves: boolean
  completed?: boolean
  rating?: number
  broken?: boolean
  developer?: string
  edited?: boolean
  kidsOk?: boolean
  remote?: boolean
  /** está no servidor RomM (baixado ou não) */
  onServer?: boolean
}

/** O que apagar o jogo libera (GameSize). */
export interface GameSizeInfo {
  size: number
  files: number
  server: boolean // está no servidor: volta como "no servidor"
}

/** Configuração de um jogo no RetroArch (vazio = padrão). */
export interface GameSettings {
  core: string
  image: '' | 'sharp' | 'smooth' | 'crt'
  aspect: '' | '4:3' | 'full'
}

export interface GameConfigInfo {
  supported: boolean
  settings: GameSettings
  cores: { id: string; name: string; default: boolean }[]
  crt: boolean
}

export interface ScreensaverSettings {
  enabled: boolean
  minutes: number
  mode: 'snake' | 'showcase'
  rest: number // minutos de protetor até o descanso (0 = nunca)
}


export interface MediaItem {
  src: string
  caption: string
  kind: 'image' | 'pdf' | 'video'
}

export interface LibraryDir {
  path: string
  label: string
  writable: boolean
}

export interface Accessibility {
  fontScale: number
  highContrast: boolean
  reduceMotion: boolean
  scanlines: boolean
  pixelTitles: boolean
  sounds: boolean
  soundVolume: number
  music: boolean
  musicVolume: number
  videos: boolean
  videoSound: boolean
}

export interface EmulatorPaths {
  retroarch: string
  cores: string
  ppsspp: string
  pcsx2: string
}

export interface SaveDirs {
  retroarchSaves: string
  retroarchStates: string
  ppssppSaveData: string
  ppssppStates: string
  pcsx2Memcards: string
  pcsx2States: string
}

export interface Covers {
  enabled: boolean
  images: string
  db: string
}

export interface StorageInfo {
  disk: string
  total: number
  free: number
  games: number
  gameCount: number
  saves: number
  app: number
  cache: number
  byConsole: { system: string; name: string; bytes: number; count: number; roots: string[] }[]
  saveDirs: { label: string; path: string; bytes: number }[]
  remote: number
  remoteCount: number
}

/** Pasta da biblioteca pra onde dá pra mover os jogos de um console. */
export interface MoveTarget {
  path: string
  label: string
  free: number
  size: number
  count: number
  sameDisk: boolean
  fits: boolean
}

export interface RemoteInfo {
  connected: boolean
  base: string
  user: string
  owner: string
  mine: boolean
  games: number
  updated: number
}

export interface EmulatorInfo {
  id: string
  name: string
  installed: boolean
  path: string
  version: string
}

export interface CoreInfo {
  id: string
  systems: string[]
  installed: boolean
}

export interface EmulatorsInfo {
  platform: string
  canInstall: boolean
  reason?: string
  emulators: EmulatorInfo[]
  cores: CoreInfo[]
  coresDir: string
  busy: boolean
}

export interface BiosFile {
  file: string
  md5?: string
  note?: string
}

export interface BiosInfo {
  system: string
  name: string
  required: boolean
  ok: boolean
  found: string[]
  missing: BiosFile[]
  warnings: string[]
  dir: string
  fallback?: string // joga sem a BIOS (PS1: core que imita ela)
}

export interface BTDevice {
  address: string
  name: string
  paired: boolean
  connected: boolean
  trusted: boolean
  gamepad: boolean
  battery: number // -1 = não sabe
}

export interface BTInfo {
  supported: boolean
  powered: boolean
  scanning: boolean
  reason?: string
  devices: BTDevice[]
}

export interface CheevosInfo {
  connected: boolean
  user: string
  hardcore: boolean
  since?: number
}

export interface Cheevo {
  id: number
  title: string
  description: string
  points: number
  badgeUrl: string
  unlocked: boolean
  hardcore: boolean
}

export interface GameCheevos {
  connected: boolean
  supported: boolean
  reason?: string
  raGameId: number
  title: string
  total: number
  unlocked: number
  points: number
  pointsUnlocked: number
  list: Cheevo[] | null
}

export interface UpdateInfo {
  current: string
  latest: string
  available: boolean
  notes: string
  url: string
  asset: string
  size: number
  state: 'idle' | 'downloading' | 'ready' | 'restarting' | 'error'
  progress: number
  error?: string
  checked: number // última consulta (unix; 0 = nunca)
  restart: boolean // reinicia sozinho quando terminar de baixar
}

export interface GuideInfo {
  game: string // jogo aberto ('' = nenhum)
  commands: boolean // salvar/carregar/capturar pelo guia
  started: number // quando abriu (unix)
  recording: boolean
  note: string
}

export interface MediaFile {
  id: string
  kind: 'image' | 'video'
  at: number
  name: string
}

export interface TaskEvent {
  id: string
  label: string
  /** queued (na fila), waiting (esperando a madrugada) e paused: só downloads. */
  state: 'running' | 'queued' | 'waiting' | 'paused' | 'done' | 'error' | 'cancelled'
  progress: number
  message?: string
}

export interface Settings {
  libraryDirs: LibraryDir[]
  importDir: string
  fullscreen: boolean
  esdeDir: string
  covers: Covers
  ui: { sort: Record<string, string> | null; filters: Record<string, string[]> | null }
  a11y: Accessibility
  screensaver: ScreensaverSettings
  saves: SaveDirs
  emulators: EmulatorPaths
  autoUpdate: boolean
  downloads: DownloadOptions
}

/** Jogos do servidor: velocidade máxima (0 = sem limite) e só de madrugada. */
export interface DownloadOptions {
  limitKBps: number
  nightOnly: boolean
}

export interface Mapping {
  pad: Record<string, string>
  keys: Record<string, string>
}

export interface RetroPadButton {
  id: string
  label: string
}

export type Family = 'xbox' | 'playstation' | '8bitdo' | 'nintendo' | 'generic' | 'keyboard'

export interface Pad {
  index: number
  name: string
  family: Family
}

export interface PadEvent {
  pad: number
  name: string
  family: Family
  button: string
  pressed: boolean
  source?: string
}

export interface MetaFields {
  name: string
  summary: string
  year: number
  genres: string[] | null
  players: string
  developer: string
}

export interface MetaEdit {
  name?: string
  summary?: string
  developer?: string
  players?: string
  year?: number
  genres?: string[]
  cover?: string
  rating: number
  completed: boolean
  broken: boolean
  kidsOk?: boolean
}

export interface MetaInfo {
  auto: MetaFields
  autoCover: boolean
  edit: MetaEdit
}

/** O que a busca no Wikidata/Wikipedia achou (vazio = a fonte não tinha). */
export interface WikiResult {
  entity: string
  title: string
  summary: string
  year: number
  genres: string[]
  source: string
}

export interface Stats {
  period: string
  totalSeconds: number
  plays: number
  sessions: number
  gamesPlayed: number
  libraryGames: number
  byGame: { id: string; name: string; system: string; seconds: number; plays: number; last: number }[]
  bySystem: { system: string; seconds: number; plays: number; games: number; played: number }[]
  byWeekday: number[]
  byDay: { date: string; seconds: number }[]
  bestDay: { date: string; seconds: number }
}

export interface GameList {
  id: string
  name: string
  games: string[]
  created: number
  /** Lista automática: o conteúdo sai da regra (games fica vazio). */
  rule?: ListRule | null
}

export interface ListRule {
  source: string
  filters: string[]
  sort: string
}

export interface Boot {
  version: string
  mode: 'desktop' | 'web'
  systems: System[]
  games: Game[]
  settings: Settings
  input: Mapping
  retroPad: RetroPadButton[]
  pads: Pad[]
  running: string
  lists: GameList[]
  profile: ProfileState
  nativePads: boolean
  platform: string
  watch: WatchInfo
  music: MusicInfo
}

export interface Profile {
  id: string
  name: string
  avatar: string
  color: string
  kids: boolean
  hasPIN: boolean
  main: boolean
  dailyMinutes: number // perfil infantil: minutos por dia (0 = sem limite)
  bedtime: string // "HH:MM" ("" = sem hora de dormir)
  kind?: string // arkflix, jellyfin, navidrome, romm ("" = perfil local)
  username?: string
}

export interface SignInResult {
  profile: Profile
  apps: string[] // games, cinema, music
  created: boolean
}

/** Tempo de jogo do perfil infantil hoje. */
export interface KidsTimeInfo {
  limited: boolean
  minutesLeft: number
  bedtime: string
  playedToday: number
  reason: string // por que não dá pra jogar ("" = dá)
}

/** Aviso do vigia do perfil infantil (evento "limit"). */
export interface LimitEvent {
  game: string
  minutesLeft: number
  message: string
}

export interface ProfileState {
  profiles: Profile[]
  current: string
  choose: boolean
  setup: boolean
  avatars: string[]
  colors: string[]
}

export interface GameEvent {
  state: 'running' | 'exited'
  id: string
  name: string
  seconds?: number
  code?: number
  error?: string
}

export interface SaveState {
  id: string
  slot: number
  label: string
  modified: number
  thumb: boolean
}

export interface SaveFile {
  path: string
  name: string
  size: number
  modified: number
  shared: boolean
}

export interface Listing {
  states: SaveState[]
  files: SaveFile[]
  note?: string
}

export interface ImportItem {
  source: string
  name: string
  title: string
  system: string
  candidates: string[] | null
  extract: boolean
  size: number
  problem?: string
}

export interface ImportResult extends ImportItem {
  dest?: string
  ok: boolean
}

export interface ScriptsInfo {
  dir: string
  log: string
  events: Record<string, string[]>
}

export interface InputResult {
  mapping: Mapping
  conflicts: string[]
}

// Filmes e séries (Jellyfin, conta por perfil)
export interface WatchInfo {
  connected: boolean
  base: string
  user: string
  server: string
}

export interface Accounts {
  jellyfin: WatchInfo
  music: MusicInfo
  romm: { connected: boolean; base: string; user: string; mine: boolean; owner: string }
}

export interface WatchItem {
  id: string
  type: 'Movie' | 'Series' | 'Season' | 'Episode'
  name: string
  overview: string
  year: number
  genres: string[]
  rating: string
  score: number
  runtime: number
  position: number
  played: boolean
  favorite: boolean
  unplayed: number
  seriesId: string
  seriesName: string
  seasonId: string
  season: number
  episode: number
  poster: string
  backdrop: string
  logo: string
  thumb: string
  progress: number
}

export interface WatchHome {
  resume: WatchItem[]
  nextUp: WatchItem[]
  movies: WatchItem[]
  series: WatchItem[]
  favorites: WatchItem[]
}

export interface WatchPage {
  items: WatchItem[]
  total: number
}

export interface WatchDetails {
  item: WatchItem
  seasons: WatchItem[]
  next: WatchItem | null
}

export interface WatchTrack {
  index: number
  label: string
  language: string
  default: boolean
  url?: string
}

export interface WatchStream {
  url: string
  hls: boolean
  session: string
  source: string
  duration: number
  audio: WatchTrack[]
  subtitles: WatchTrack[]
  audioIndex: number
  start: number
  item: WatchItem
  next: WatchItem | null
}

/** O arkflix-server do perfil (detectado pelo /info do Jellyfin ou do RomM). */
export interface ArkInfo {
  found: boolean
  name: string
  version: string
  base: string
  writable: boolean
  features: string[]
  source: 'jellyfin' | 'romm' | ''
  user: string
  /** a conta é admin e o perfil é adulto: o painel aparece */
  admin: boolean
  lists: boolean
  /** dá pra pôr filmes e séries (conta do Jellyfin no servidor) */
  videos: boolean
  /** dá pra pôr jogos (o RomM do app é este servidor) */
  games: boolean
  error?: string
}

export interface ArkLibrary {
  id: string
  name: string
  path: string
  count: number
  episodes?: number
  albums?: number
  artists?: number
  platforms?: number
  online: boolean
}

export interface ArkStatus {
  version: string
  writable: boolean
  startedAt: string
  libraries: ArkLibrary[]
  scan: { running: boolean; startedAt: string; finishedAt: string; count: number; error: string }
  metadata: { enabled: boolean; tmdb: boolean; running: boolean; pending: number; error: string }
  sessions: { user: string; client: string; device: string; lastSeen: string }[]
}

export interface ArkUser {
  id: string
  rid: number
  name: string
  admin: boolean
  createdAt: string
  lastLogin: string
}

export interface ArkPlatform {
  slug: string
  name: string
}

/** Lista do servidor: filmes/séries como WatchItem, jogos como ids da biblioteca. */
export interface ArkList {
  id: string
  name: string
  count: number
  kinds: string[]
  updatedAt: string
  videos: WatchItem[]
  games: string[]
  has: boolean
}

export type ArkKind = 'watch' | 'game'
export type ArkUploadKind = 'movie' | 'episode' | 'rom' | 'bios' | 'music' | 'subtitle'

// Músicas (Subsonic/Navidrome): capas e áudio já vêm com o endereço do proxy.
export interface MusicInfo {
  connected: boolean
  base: string
  user: string
  server: string // navidrome, arkflix...
  version: string
}

export interface MusicServer extends MusicInfo {
  admin: boolean
  ark: boolean
  arkPanel: boolean
  upload: boolean
  error?: string
}

export interface MusicTrack {
  id: string
  title: string
  album: string
  albumId: string
  artist: string
  artistId: string
  track: number
  disc: number
  year: number
  duration: number
  cover: string
  starred: boolean
  suffix: string
  contentType: string
  size: number
  local: boolean
}

export interface MusicAlbum {
  id: string
  name: string
  artist: string
  artistId: string
  year: number
  genre: string
  songs: number
  duration: number
  cover: string
  starred: boolean
  local: boolean
}

export interface MusicArtist {
  id: string
  name: string
  albums: number
  cover: string
  starred: boolean
}

export interface MusicPlaylist {
  id: string
  name: string
  owner: string
  mine: boolean
  songs: number
  duration: number
  cover: string
  changed: string
  local: boolean
  tracks: MusicTrack[]
  offline: boolean
}

export interface MusicHome {
  newest: MusicAlbum[]
  frequent: MusicAlbum[]
  recent: MusicAlbum[]
  random: MusicAlbum[]
  starred: MusicAlbum[]
}

export interface MusicIndex {
  name: string
  artists: MusicArtist[]
}

export interface MusicFound {
  artists: MusicArtist[]
  albums: MusicAlbum[]
  tracks: MusicTrack[]
}

export interface MusicLocalSet {
  kind: 'album' | 'playlist'
  id: string
  name: string
  artist: string
  year: number
  songs: number
  cover: string
}

export interface MusicStream {
  url: string
  fallback: string
  local: boolean
}

export interface MusicUser {
  username: string
  email: string
  adminRole: boolean
  streamRole: boolean
  downloadRole: boolean
  playlistRole: boolean
}


export interface CastDevice {
  id: string
  name: string
  host: string
  port: number
}

export interface CastTrack {
  id: number
  name: string
  language: string
}

export interface CastMedia {
  state: 'IDLE' | 'PLAYING' | 'PAUSED' | 'BUFFERING'
  idleReason: string
  time: number
  at: number // ms (unix) em que `time` foi medido
  duration: number
  activeTrack: number
  title: string
  subtitle: string
  poster: string
  tracks: CastTrack[] | null
}

export interface CastState {
  active: boolean
  reconnecting: boolean
  device: string
  volume: number
  muted: boolean
  media: CastMedia | null
  item: { id: string } | null
}
