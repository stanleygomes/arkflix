// Cast Web Sender (Chrome/Edge): fala com o Default Media Receiver. O estado
// todo mora em machine.ts; aqui só se liga o SDK nele e se mandam os comandos.
import { ark } from '../../lib/ark'
import { getEpisodes, getItem, getSession, reportProgress, reportStart, reportStopped, TICKS, type Item, type PlaybackReport } from '../api'
import { openSheetIfMobile } from './sheet'
import { castReducer, initialCast, type CastEvent, type CastMedia, type CastState } from './machine'

const SDK_URL = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1'

interface CastLink {
  token: string
  mode: 'direct' | 'hls'
  contentType: string
  mediaPath: string
  posterPath: string
  subtitles: Array<{ index: number; language: string; title: string; path: string }>
  title: string
  subtitle: string
  duration: number
}

interface CustomData {
  itemId: string
  mediaSourceId: string
  playSessionId: string
  mode: 'direct' | 'hls'
}

// ---------- store ----------

let state: CastState = initialCast()
let ready = false
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((fn) => fn())

export const getCast = () => state
export const subscribeCast = (fn: () => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
/** O SDK carregou e o navegador sabe transmitir? (sem isso o botão some) */
/** Só pra testes: volta tudo ao começo. */
export function resetCastForTests() {
  state = initialCast()
  ready = false
  last = null
  started = ''
  stopping = false
  lastIdle = ''
  if (timer !== undefined) clearInterval(timer)
  timer = undefined
  clearInterval(ticker)
  ticker = undefined
  current = null
}

export const isCastReady = () => ready
export const subscribeReady = subscribeCast

export function dispatch(e: CastEvent) {
  const next = castReducer(state, e)
  if (next === state) return
  const before = state
  state = next
  progressFor(before, next)
  notify()
}

// ---------- log no servidor ----------

/**
 * Manda um evento do cast pro log do arkflix-server (POST /cast/log): o
 * servidor não vê a conversa celular ↔ TV, só o que a TV pede depois. Nunca
 * derruba nada: servidor de terceiros ou rede fora = só o console.
 */
export function castLog(event: string, itemId = '', data: Record<string, unknown> = {}) {
  const payload = { event, itemId, data: { ...data, phase: state.phase } }
  console.info('[cast]', event, itemId, payload.data)
  void ark('/cast/log', { method: 'POST', json: payload }).catch(() => {})
}

/** O SDK rejeita com chrome.cast.Error ({code, description, details}), não string. */
export function castErrorInfo(e: unknown): { code: string; description: string; details: string } {
  if (typeof e === 'string') return { code: e, description: '', details: '' }
  if (e && typeof e === 'object') {
    const o = e as { code?: unknown; description?: unknown; details?: unknown; message?: unknown }
    let details = ''
    try {
      details = o.details === undefined || o.details === null ? '' : JSON.stringify(o.details)
    } catch {
      details = String(o.details)
    }
    return {
      code: String(o.code ?? (e instanceof Error ? e.name : 'desconhecido')),
      description: String(o.description ?? o.message ?? ''),
      details,
    }
  }
  return { code: String(e), description: '', details: '' }
}

/** Retrato da sessão pro log: aparelho, id, estado e o app aberto na TV. */
function sessionInfo(session: cast.framework.CastSession | null | undefined): Record<string, unknown> {
  if (!session) return { session: null }
  const s = session as Partial<cast.framework.CastSession>
  return {
    device: session.getCastDevice?.()?.friendlyName ?? '',
    sessionId: s.getSessionId?.() ?? '',
    sessionState: s.getSessionState?.() ?? '',
    appStatus: s.getApplicationStatus?.() ?? '',
  }
}

// ---------- SDK ----------

const supported = () => /Chrome\/|Edg\//.test(navigator.userAgent) && !/OPR\/|SamsungBrowser/.test(navigator.userAgent)

let loading: Promise<void> | null = null
let player: cast.framework.RemotePlayer | null = null
let controller: cast.framework.RemotePlayerController | null = null
let lifecycleBound = false

/** Sincroniza estado ao voltar pra aba ou recuperar rede (evita ficar preso em "reconnecting"). */
function syncSession() {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
  if (typeof cast === 'undefined') return
  const ctx = cast.framework.CastContext.getInstance()
  const session = ctx.getCurrentSession()
  if (!session) {
    if (state.phase !== 'off' && state.phase !== 'connecting') dispatch({ type: 'session-ended' })
    return
  }
  snapshot()
}

/** Carrega o SDK uma vez (só no Chrome/Edge). Idempotente. */
export function initCast(): Promise<void> {
  if (!supported()) return Promise.resolve()
  loading ??= new Promise<void>((resolve) => {
    window.__onGCastApiAvailable = (available: boolean) => {
      if (available) attachFramework()
      resolve()
    }
    const s = document.createElement('script')
    s.src = SDK_URL
    s.async = true
    s.onerror = () => resolve()
    document.head.appendChild(s)
  })
  return loading
}

/** Liga o framework já carregado (e os testes, com um receptor falso). */
export function attachFramework() {
  const ctx = cast.framework.CastContext.getInstance()
  ctx.setOptions({
    receiverApplicationId: chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
    // recarregar, abrir outra aba ou voltar horas depois reencontra a sessão
    autoJoinPolicy: chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
    resumeSavedSession: true,
    language: 'pt-BR',
  })
  player = new cast.framework.RemotePlayer()
  controller = new cast.framework.RemotePlayerController(player)

  const S = cast.framework.SessionState
  ctx.addEventListener(cast.framework.CastContextEventType.SESSION_STATE_CHANGED, (e) => {
    const device = ctx.getCurrentSession()?.getCastDevice().friendlyName ?? ''
    const failed = e.sessionState === S.SESSION_START_FAILED
    castLog(failed ? 'session-failed' : 'session', state.media?.itemId ?? '', {
      sessionState: e.sessionState,
      errorCode: e.errorCode ?? '',
      ...sessionInfo(ctx.getCurrentSession()),
    })
    switch (e.sessionState) {
      case S.SESSION_STARTING:
        dispatch({ type: 'session-starting' })
        break
      case S.SESSION_STARTED:
      case S.SESSION_RESUMED:
        dispatch({ type: 'session-started', device })
        snapshot()
        break
      case S.SESSION_START_FAILED:
      case S.SESSION_ENDED:
        dispatch({ type: 'session-ended' })
        break
    }
  })
  controller.addEventListener(cast.framework.RemotePlayerEventType.ANY_CHANGE, snapshot)
  if (!lifecycleBound && typeof document !== 'undefined' && typeof window !== 'undefined') {
    lifecycleBound = true
    document.addEventListener('visibilitychange', syncSession)
    window.addEventListener('online', syncSession)
  }
  ready = true
  notify()
  // sessão guardada (resumeSavedSession) já pode ter chegado antes do listener
  if (ctx.getCurrentSession()) {
    castLog('session-restored', '', sessionInfo(ctx.getCurrentSession()))
    dispatch({ type: 'session-started', device: ctx.getCurrentSession()!.getCastDevice().friendlyName })
    snapshot()
  }
}

type Media = chrome.cast.media.Media
/** a mídia mais nova que a sessão já teve */
let current: { session: string; ms: Media } | null = null
let ticker: ReturnType<typeof setInterval> | undefined

/**
 * A mídia que a TV toca agora. O RemotePlayer só troca de mídia quando a
 * anterior avisa que acabou, e no Android esse aviso pode não vir: ele fica
 * preso no episódio antigo. A lista da sessão tem as duas, e vale a mais nova.
 * Depois que ela acaba, continua valendo: a antiga nunca volta.
 */
function currentMedia(session: cast.framework.CastSession): { ms: Media | null; over: boolean } {
  const obj = session.getSessionObj?.() as chrome.cast.Session | undefined
  const alive = (obj?.media ?? []).filter((m) => !m.idleReason)
  if (current && current.session !== obj?.sessionId) current = null
  const newest = alive.reduce<Media | null>((a, m) => (!a || m.mediaSessionId > a.mediaSessionId ? m : a), null)
  if (newest && (!current || newest.mediaSessionId >= current.ms.mediaSessionId)) {
    if (current?.ms !== newest) {
      current = { session: obj!.sessionId, ms: newest }
      newest.addUpdateListener(snapshot)
    }
    return { ms: newest, over: false }
  }
  if (current) return { ms: current.ms, over: true }
  return { ms: session.getMediaSession(), over: false }
}

const playId = (info: chrome.cast.media.MediaInfo | null | undefined) => (info?.customData as CustomData | null | undefined)?.playSessionId

/** O RemotePlayer está cego ou preso na mídia anterior? Então quem manda é a mídia da sessão. */
const playerLags = (ms: Media | null) => !!ms?.media && (!player?.isMediaLoaded || playId(player.mediaInfo) !== playId(ms.media))

/** Receptor → máquina. Chamado a cada evento do RemotePlayerController e da mídia atual. */
function snapshot() {
  const ctx = cast.framework.CastContext.getInstance()
  const session = ctx.getCurrentSession()
  // sem o relógio do RemotePlayer, o tempo anda por aqui (só enquanto toca)
  clearInterval(ticker)
  ticker = undefined
  if (!player || !session) return
  if (!player.isConnected) {
    dispatch({ type: 'connection', connected: false })
    return
  }
  dispatch({ type: 'connection', connected: true })
  const { ms, over } = currentMedia(session)
  const fromMs = !over && playerLags(ms)
  const playerState = (over ? 'IDLE' : fromMs ? ms?.playerState : player.playerState) ?? 'IDLE'
  if (fromMs && playerState === 'PLAYING') ticker = setInterval(snapshot, 1000)
  watchIdle(playerState, ms?.idleReason ?? null, session)
  const duration = (over || fromMs ? ms?.media?.duration : player.duration) || 0
  dispatch({
    type: 'player',
    p: {
      playerState: playerState as 'IDLE' | 'PLAYING' | 'PAUSED' | 'BUFFERING',
      idleReason: (ms?.idleReason as 'FINISHED' | 'CANCELLED' | 'INTERRUPTED' | 'ERROR' | null | undefined) ?? null,
      mediaLoaded: !over && (player.isMediaLoaded || fromMs),
      time: fromMs ? (ms?.getEstimatedTime?.() ?? ms?.currentTime ?? 0) : player.currentTime,
      duration,
      volume: player.volumeLevel,
      muted: player.isMuted,
      activeTrack: ms?.activeTrackIds?.[0] ?? null,
      media: mediaFrom(over || fromMs ? ms?.media : player.mediaInfo, duration),
    },
  })
}

/** Quanto esperar a TV responder ao "toca isso" antes de desistir. */
export const LOAD_TIMEOUT_MS = 30_000

/** A TV não respondeu nem mandou estado: reconfere e, se seguir preso, vira erro. */
function loadTimedOut(itemId: string, session: cast.framework.CastSession) {
  snapshot()
  if (state.phase !== 'loading' || state.media?.itemId !== itemId) return
  const { ms } = currentMedia(session)
  castLog('load-timeout', itemId, {
    playerState: player?.playerState ?? '',
    mediaLoaded: player?.isMediaLoaded ?? false,
    msState: ms?.playerState ?? '',
    msItem: (ms?.media?.customData as CustomData | undefined)?.itemId ?? '',
    ...sessionInfo(session),
  })
  dispatch({ type: 'load-timeout' })
}

let lastIdle = ''

/** A TV parou sozinha (IDLE com ERROR/INTERRUPTED): é o erro que só ela vê. */
function watchIdle(playerState: string | null, idleReason: string | null, session: cast.framework.CastSession) {
  const key = playerState === 'IDLE' && idleReason ? idleReason : ''
  if (key === lastIdle) return
  lastIdle = key
  if (!key) return
  const m = state.media
  castLog(key === 'ERROR' || key === 'INTERRUPTED' ? 'idle-error' : 'idle', m?.itemId ?? '', {
    idleReason: key,
    time: Math.round(state.time),
    duration: Math.round(state.duration),
    ...sessionInfo(session),
  })
}

function mediaFrom(info: chrome.cast.media.MediaInfo | null | undefined, duration: number): CastMedia | null {
  const c = info?.customData as CustomData | null | undefined
  if (!info || !c?.itemId) return null // sessão de outro app ou aparelho
  const md = info.metadata as { title?: string; subtitle?: string; images?: Array<{ url: string }> } | undefined
  return {
    itemId: c.itemId,
    mediaSourceId: c.mediaSourceId,
    playSessionId: c.playSessionId,
    title: md?.title ?? '',
    subtitle: md?.subtitle ?? '',
    poster: md?.images?.[0]?.url ?? '',
    duration: duration || info.duration || 0,
    tracks: (info.tracks ?? []).filter((t) => t.type === 'TEXT').map((t) => ({ id: t.trackId, title: t.name ?? '', language: t.language ?? '' })),
  }
}

// ---------- comandos ----------

/** Abre o seletor de aparelhos do Chrome. */
export async function chooseDevice() {
  await initCast()
  await cast.framework.CastContext.getInstance().requestSession()
}

const castBase = () => {
  const s = getSession()
  if (!s) throw new Error('Entre no Cinema primeiro.')
  return s.server
}

const QUEUE_LIMIT = 10

async function buildCastMedia(item: Item, base: string, compatible = false) {
  const link = await ark<CastLink>(`/items/${item.Id}/cast${compatible ? '?mode=hls' : ''}`, { method: 'POST' })
  castLog('link', item.Id, { mode: link.mode, contentType: link.contentType, mediaPath: link.mediaPath, duration: link.duration, subs: link.subtitles.length, base })
  const custom: CustomData = { itemId: item.Id, mediaSourceId: item.MediaSources?.[0]?.Id ?? item.Id, playSessionId: crypto.randomUUID(), mode: link.mode }
  const info = new chrome.cast.media.MediaInfo(base + link.mediaPath, link.contentType)
  info.streamType = chrome.cast.media.StreamType.BUFFERED
  info.duration = link.duration || null
  info.customData = custom
  const md = item.Type === 'Episode' ? new chrome.cast.media.TvShowMediaMetadata() : new chrome.cast.media.MovieMediaMetadata()
  ;(md as { title?: string }).title = link.title
  ;(md as { subtitle?: string }).subtitle = link.subtitle
  md.images = [new chrome.cast.Image(base + link.posterPath)]
  info.metadata = md
  info.tracks = link.subtitles.map((t) => {
    const tr = new chrome.cast.media.Track(t.index + 1, chrome.cast.media.TrackType.TEXT)
    tr.trackContentId = base + t.path
    tr.trackContentType = 'text/vtt'
    tr.subtype = chrome.cast.media.TextTrackType.SUBTITLES
    tr.name = t.title || t.language || `Legenda ${t.index}`
    tr.language = t.language || 'und'
    return tr
  })
  const media: CastMedia = {
    ...custom,
    title: link.title,
    subtitle: link.subtitle,
    poster: base + link.posterPath,
    duration: link.duration,
    tracks: (info.tracks ?? []).map((t) => ({ id: t.trackId, title: t.name ?? '', language: t.language ?? '' })),
  }
  return { link, info, media }
}

async function upcomingEpisodes(item: Item, limit = QUEUE_LIMIT - 1): Promise<Item[]> {
  if (item.Type !== 'Episode' || !item.SeriesId) return []
  try {
    const eps = (await getEpisodes(item.SeriesId)).Items
    const i = eps.findIndex((e) => e.Id === item.Id)
    return i >= 0 ? eps.slice(i + 1, i + 1 + limit) : []
  } catch {
    return []
  }
}

/** Manda o item pro Chromecast (abre o seletor se ainda não há sessão). */
export async function castItem(item: Item, startSeconds = 0, compatible = false, onSent?: () => void): Promise<void> {
  await initCast()
  const ctx = cast.framework.CastContext.getInstance()
  const hadSession = !!ctx.getCurrentSession()
  castLog('cast-start', item.Id, { name: item.Name ?? '', type: item.Type ?? '', startSeconds, compatible, hadSession, ...sessionInfo(ctx.getCurrentSession()) })
  if (!hadSession) {
    try {
      await ctx.requestSession()
    } catch (e) {
      // fechar o seletor também cai aqui (code "cancel")
      castLog('session-request-failed', item.Id, castErrorInfo(e))
      throw e
    }
  }
  const session = ctx.getCurrentSession()
  if (!session) throw new Error('Nenhum Chromecast escolhido.')
  const base = castBase()
  if (!base.startsWith('https://')) throw new Error('O Chromecast só alcança servidor com https público.')

  const first = await buildCastMedia(item, base, compatible)
  // os próximos episódios vão junto: a TV avança sozinha, mesmo com o celular bloqueado ou a página fechada
  const nextEps = await upcomingEpisodes(item)
  const nextBuilt = nextEps.length
    ? (await Promise.all(nextEps.map((ep) => buildCastMedia(ep, base, false).catch(() => null)))).filter((x): x is NonNullable<typeof x> => x !== null)
    : []

  dispatch({ type: 'load', media: first.media, time: startSeconds })
  openSheetIfMobile()
  // a TV já recebeu o pedido: o player local para agora, não quando ela responder
  onSent?.()
  const t0 = Date.now()
  const watchdog = setTimeout(() => loadTimedOut(item.Id, session), LOAD_TIMEOUT_MS)
  try {
    const req = new chrome.cast.media.LoadRequest(first.info)
    req.autoplay = true
    req.currentTime = startSeconds
    if (nextBuilt.length > 0) {
      const qItems = [first, ...nextBuilt].map((entry, idx) => {
        const qi = new chrome.cast.media.QueueItem(entry.info)
        qi.autoplay = true
        qi.preloadTime = 15
        qi.startTime = idx === 0 ? startSeconds : 0
        return qi
      })
      // a fila vai dentro do loadMedia (queueData): CastSession não tem queueLoad. Os tipos ainda não conhecem QueueData
      const { QueueData } = chrome.cast.media as unknown as { QueueData: new (id?: string, name?: string, description?: string, repeatMode?: string, items?: unknown[], startIndex?: number, startTime?: number) => unknown }
      ;(req as unknown as { queueData: unknown }).queueData = new QueueData(undefined, undefined, undefined, 'REPEAT_OFF', qItems, 0, startSeconds)
    }
    await session.loadMedia(req)
    castLog('load-ok', item.Id, { mode: first.link.mode, queued: nextBuilt.length, ms: Date.now() - t0, ...sessionInfo(session) })
  } catch (e) {
    const err = castErrorInfo(e)
    castLog('load-failed', item.Id, { ...err, mode: first.link.mode, contentType: first.link.contentType, startSeconds, ms: Date.now() - t0, ...sessionInfo(session) })
    dispatch({ type: 'load-failed' })
    if (err.code === 'session_error') ctx.endCurrentSession(false)
    throw new Error(`O Chromecast não abriu o vídeo (${err.code}${err.description ? `: ${err.description}` : ''}).`)
  } finally {
    clearTimeout(watchdog)
  }
  // a resposta chegou: confere o estado sem esperar o próximo evento
  snapshot()
}

/** A TV recusou o arquivo direto: pede de novo no modo compatível (HLS). */
export async function castRetry() {
  const m = state.media
  if (!m) return
  castLog('retry-hls', m.itemId, { time: Math.round(state.time) })
  await castItem(await getItem(m.itemId), Math.floor(state.time), true)
}

/** A mídia atual, quando o RemotePlayer mandaria os comandos pra anterior. */
function laggingMedia(): Media | null {
  const session = cast.framework.CastContext.getInstance().getCurrentSession()
  if (!session) return null
  const { ms, over } = currentMedia(session)
  return !over && playerLags(ms) ? ms : null
}

export function castPlayPause() {
  if (!controller || !player) return
  const ms = laggingMedia()
  const paused = ms ? ms.playerState === 'PAUSED' : player.isPaused
  dispatch({ type: paused ? 'opt-play' : 'opt-pause' })
  if (!ms) return controller.playOrPause()
  if (paused) ms.play(new chrome.cast.media.PlayRequest(), snapshot, snapshot)
  else ms.pause(new chrome.cast.media.PauseRequest(), snapshot, snapshot)
}

/** Só ao soltar a barra: um seek só. */
export function castSeek(seconds: number) {
  if (!controller || !player) return
  dispatch({ type: 'opt-seek', time: seconds })
  const ms = laggingMedia()
  if (ms) {
    const req = new chrome.cast.media.SeekRequest()
    req.currentTime = seconds
    ms.seek(req, snapshot, snapshot)
    return
  }
  player.currentTime = seconds
  controller.seek()
}

export function castSkip(delta: number) {
  castSeek(Math.max(0, state.time + delta))
}

export function castVolume(v: number) {
  if (!controller || !player) return
  dispatch({ type: 'opt-volume', volume: v })
  player.volumeLevel = v
  controller.setVolumeLevel()
}

export function castMute() {
  if (!controller || !player) return
  dispatch({ type: 'opt-mute', muted: !player.isMuted })
  controller.muteOrUnmute()
}

export function castTrack(id: number | null) {
  const session = cast.framework.CastContext.getInstance().getCurrentSession()
  const ms = session && currentMedia(session).ms
  if (!ms) return
  dispatch({ type: 'opt-track', id })
  ms.editTracksInfo(new chrome.cast.media.EditTracksInfoRequest(id === null ? [] : [id]), () => {}, () => {})
}

/** Parar: encerra a mídia e a sessão com o aparelho. */
export function castStop() {
  stopping = true
  controller?.stop()
  cast.framework.CastContext.getInstance().endCurrentSession(true)
}

// ---------- progresso (continuar assistindo) ----------

function reportOf(m: CastMedia, seconds: number, paused: boolean): PlaybackReport {
  return { itemId: m.itemId, mediaSourceId: m.mediaSourceId, playSessionId: m.playSessionId, positionSeconds: seconds, isPaused: paused, direct: true }
}

let last: { media: CastMedia; time: number } | null = null
let timer: ReturnType<typeof setInterval> | undefined
let started = ''
/** a pessoa mandou parar: o fim da mídia não chama o próximo */
let stopping = false

/** Quem observa as transições: salva o progresso e abre o próximo episódio. */
function progressFor(before: CastState, now: CastState) {
  if (now.media) last = { media: now.media, time: now.time }
  if (now.phase === 'loading' || now.phase === 'playing') stopping = false
  const playing = now.phase === 'playing'
  if (playing && timer === undefined) {
    timer = setInterval(() => {
      if (state.phase === 'playing' && state.media) void reportProgress(reportOf(state.media, state.time, false)).catch(() => {})
    }, 10_000)
  } else if (!playing && timer !== undefined) {
    clearInterval(timer)
    timer = undefined
  }
  const advanced = before.media && now.media && before.media.playSessionId !== now.media.playSessionId && before.phase !== 'ended' && before.phase !== 'loading'
  if (advanced && before.media) {
    // a TV emendou o próximo: o anterior foi até o fim. A pessoa trocou: parou onde estava
    const at = now.phase === 'loading' ? before.time : before.duration || before.time
    void reportStopped(reportOf(before.media, at, true)).catch(() => {})
  }
  if (now.media && playing && started !== now.media.playSessionId) {
    started = now.media.playSessionId
    void reportStart(reportOf(now.media, now.time, false)).catch(() => {})
  }
  if (before.phase === 'playing' && now.phase === 'paused' && now.media) void reportProgress(reportOf(now.media, now.time, true)).catch(() => {})
  const finished = now.phase === 'ended' && before.phase !== 'ended'
  const gone = before.media && !now.media && last
  if (finished && now.media) {
    void reportStopped(reportOf(now.media, now.duration, true)).catch(() => {})
    playNextIfStopped(now.media)
  } else if (gone && last) {
    void reportStopped(reportOf(last.media, last.time, true)).catch(() => {})
    // no fim, a TV pode sumir com a mídia sem dizer FINISHED: vale como terminou
    const length = before.duration || last.media.duration
    if (now.phase === 'idle' && !stopping && length > 0 && last.time >= length - 15) playNextIfStopped(last.media)
    last = null
    started = ''
  }
}

/** Episódio vizinho na ordem da série (atravessa temporadas); undefined no começo/fim. */
export async function siblingEpisode(itemId: string, delta: 1 | -1): Promise<Item | undefined> {
  const cur = await getItem(itemId)
  if (cur.Type !== 'Episode' || !cur.SeriesId) return undefined
  const eps = (await getEpisodes(cur.SeriesId)).Items
  const i = eps.findIndex((e) => e.Id === cur.Id)
  return i >= 0 ? eps[i + delta] : undefined
}

/** Anterior/próximo episódio: troca o que está na TV. */
export async function castSibling(delta: 1 | -1) {
  const m = state.media
  if (!m) return
  const next = await siblingEpisode(m.itemId, delta)
  if (next) await castItem(await getItem(next.Id), 0)
}

/** Toca esse episódio na TV (lista de episódios). */
export async function castEpisode(id: string) {
  await castItem(await getItem(id), 0)
}

/** Fim do episódio: com fila, a TV já emenda o próximo. Só entra se, passado um instante, ela seguir parada. */
export const NEXT_GRACE_MS = 3000
function playNextIfStopped(m: CastMedia) {
  setTimeout(() => {
    const same = !state.media || state.media.playSessionId === m.playSessionId
    if (same && !stopping && (state.phase === 'ended' || state.phase === 'idle')) void playNext(m)
  }, NEXT_GRACE_MS)
}

async function playNext(m: CastMedia) {
  try {
    const next = await siblingEpisode(m.itemId, 1)
    castLog('next', m.itemId, { next: next?.Id ?? '' })
    if (next) await castItem(await getItem(next.Id), 0)
  } catch (e) {
    // sem próximo ou falhou: fica no "terminou"
    castLog('next-failed', m.itemId, castErrorInfo(e))
  }
}

export const resumeSeconds = (item: Item) => (item.UserData?.PlaybackPositionTicks ?? 0) / TICKS

/** Há uma TV conectada agora? */
export const isCasting = () => ready && state.phase !== 'off' && state.phase !== 'connecting'

/** Toca na TV já conectada, de onde parou. Se já é o que está nela, só tira da pausa. */
export async function castResume(id: string) {
  if (state.media?.itemId === id && ['playing', 'paused', 'buffering', 'loading'].includes(state.phase)) {
    if (state.phase === 'paused') castPlayPause()
    openSheetIfMobile()
    return
  }
  const item = await getItem(id)
  await castItem(item, resumeSeconds(item))
}
