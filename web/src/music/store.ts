// Player do Arkflix Music: um <audio> só, fora do React, vivo durante toda a
// navegação do SPA. Componentes leem fatias do estado com usePlayer(selector)
// e só re-renderizam quando a fatia muda (o tempo muda 4x/s; a lista, não).
// Estado salvo no localStorage: F5 volta na mesma música e no mesmo segundo.
// O aleatório não é salvo: ligado escondido de uma sessão antiga, embaralhava
// a playlist seguinte sem a pessoa saber.

import { useSyncExternalStore } from 'react'
import {
  coverUrl,
  getSession,
  getStarred,
  scrobble,
  setRating as apiSetRating,
  starMany,
  streamUrl,
  subscribeSession,
  type Song,
} from './api'
import { toast } from './toast'

export type Repeat = 'off' | 'all' | 'one'

export interface PlayerState {
  queue: Song[]
  /** ordem original, guardada enquanto o aleatório está ligado */
  original: Song[] | null
  index: number
  playing: boolean
  loading: boolean
  time: number
  duration: number
  buffered: number
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: Repeat
  error: string | null
  expanded: boolean
  starred: Record<string, boolean>
  /** notas mudadas nesta sessão (a da API vem no próprio item) */
  ratings: Record<string, number>
}

const STORAGE_KEY = 'arkflix-music-player'
const MAX_SAVED = 400

let state: PlayerState = {
  queue: [],
  original: null,
  index: 0,
  playing: false,
  loading: false,
  time: 0,
  duration: 0,
  buffered: 0,
  volume: 0.9,
  muted: false,
  shuffle: false,
  repeat: 'off',
  error: null,
  expanded: false,
  starred: {},
  ratings: {},
}

const listeners = new Set<() => void>()

function set(patch: Partial<PlayerState>) {
  state = { ...state, ...patch }
  listeners.forEach((fn) => fn())
  if (!Object.keys(patch).every((k) => VOLATILE.has(k))) scheduleSave()
}

/** muda o tempo todo: salvar fica por conta do timeupdate (a cada 4 s) */
const VOLATILE = new Set(['time', 'buffered', 'loading', 'duration', 'playing', 'error', 'expanded'])

export function getPlayer(): PlayerState {
  return state
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function usePlayer<T>(selector: (s: PlayerState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state), () => selector(state))
}

export function currentSong(s: PlayerState = state): Song | null {
  return s.queue[s.index] ?? null
}

// ---------- persistência ----------

interface Saved {
  queue: Song[]
  index: number
  time: number
  volume: number
  muted: boolean
  repeat: Repeat
}

let saveTimer: number | undefined

function save() {
  saveTimer = undefined
  if (!getSession()) return
  // fila gigante: guarda uma janela em volta da atual
  const start = Math.max(0, Math.min(state.index - 50, state.queue.length - MAX_SAVED))
  const data: Saved = {
    queue: state.queue.slice(start, start + MAX_SAVED).map(slim),
    index: state.index - start,
    time: audio ? audio.currentTime : state.time,
    volume: state.volume,
    muted: state.muted,
    repeat: state.repeat,
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    /* sem espaço: segue sem salvar */
  }
}

function scheduleSave() {
  if (saveTimer === undefined) saveTimer = window.setTimeout(save, 400)
}

function slim(s: Song): Song {
  return {
    id: s.id,
    title: s.title,
    album: s.album,
    albumId: s.albumId,
    artist: s.artist,
    artistId: s.artistId,
    coverArt: s.coverArt,
    duration: s.duration,
  }
}

function restore() {
  if (!getSession()) return
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return
    const saved = JSON.parse(raw) as Saved
    if (!Array.isArray(saved.queue) || !saved.queue.length) {
      set({ volume: saved.volume ?? state.volume, muted: !!saved.muted })
      return
    }
    const index = Math.min(Math.max(0, saved.index | 0), saved.queue.length - 1)
    set({
      queue: saved.queue,
      index,
      time: saved.time || 0,
      duration: saved.queue[index]?.duration || 0,
      volume: saved.volume ?? state.volume,
      muted: !!saved.muted,
      repeat: saved.repeat || 'off',
    })
    load(saved.time || 0, false)
    // salvo já depois do ponto do scrobble: esse play foi contado antes do F5
    const d = saved.queue[index]?.duration || 0
    if (d && (saved.time || 0) >= Math.min(240, d / 2)) scrobbled = true
  } catch {
    /* estado salvo quebrado: começa do zero */
  }
}

// ---------- áudio ----------

let audio: HTMLAudioElement | null = null
let scrobbled = false
let pendingSeek = 0
let lastPosition = 0

function el(): HTMLAudioElement {
  if (audio) return audio
  const a = new Audio()
  a.preload = 'auto'
  a.volume = state.volume
  a.muted = state.muted
  a.addEventListener('timeupdate', () => {
    const t = a.currentTime
    if (Math.abs(t - state.time) >= 0.25) set({ time: t })
    maybeScrobble(t)
    if (Date.now() - lastPosition > 4000) {
      lastPosition = Date.now()
      updatePosition()
      save()
    }
  })
  a.addEventListener('durationchange', () => {
    set({ duration: Number.isFinite(a.duration) ? a.duration : 0 })
  })
  a.addEventListener('loadedmetadata', () => {
    if (pendingSeek > 0 && pendingSeek < (a.duration || Infinity)) a.currentTime = pendingSeek
    pendingSeek = 0
  })
  a.addEventListener('progress', () => {
    if (a.buffered.length) set({ buffered: a.buffered.end(a.buffered.length - 1) })
  })
  a.addEventListener('play', () => set({ playing: true, error: null }))
  a.addEventListener('pause', () => set({ playing: false }))
  a.addEventListener('waiting', () => set({ loading: true }))
  a.addEventListener('playing', () => set({ loading: false }))
  a.addEventListener('canplay', () => set({ loading: false }))
  a.addEventListener('ended', onEnded)
  a.addEventListener('error', () => {
    if (!a.src) return
    set({ loading: false, playing: false, error: 'Não deu pra tocar essa faixa.' })
  })
  audio = a
  return a
}

function load(at = 0, autoplay = true) {
  const song = currentSong()
  const a = el()
  if (!song) {
    a.removeAttribute('src')
    a.load()
    return
  }
  scrobbled = !!song.radioUrl // rádio não conta play
  pendingSeek = song.radioUrl ? 0 : at
  a.src = song.radioUrl ?? streamUrl(song.id)
  set({ time: pendingSeek, duration: song.duration || 0, buffered: 0, error: null, loading: autoplay })
  updateMediaSession(song)
  if (autoplay) {
    void a.play().catch(() => set({ playing: false, loading: false }))
    if (!song.radioUrl) void scrobble(song.id, false).catch(() => {})
  }
}

function maybeScrobble(t: number) {
  const song = currentSong()
  if (scrobbled || !song) return
  const d = state.duration || song.duration || 0
  if (d && t >= Math.min(240, d / 2)) {
    scrobbled = true
    void scrobble(song.id, true).catch(() => {})
  }
}

function onEnded() {
  if (state.repeat === 'one') {
    // cada volta é um play novo: conta de novo no histórico
    const song = currentSong()
    scrobbled = !!song?.radioUrl
    el().currentTime = 0
    void el().play().catch(() => set({ playing: false }))
    if (song && !song.radioUrl) void scrobble(song.id, false).catch(() => {})
    return
  }
  if (state.index < state.queue.length - 1) {
    set({ index: state.index + 1 })
    load()
  } else if (state.repeat === 'all' && state.queue.length) {
    set({ index: 0 })
    load()
  } else {
    set({ playing: false, time: 0 })
    el().currentTime = 0
  }
}

// ---------- ações ----------

function shuffled<T>(items: T[]): T[] {
  const out = items.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function playList(songs: Song[], start = 0, opts: { shuffle?: boolean } = {}) {
  if (!songs.length) return
  const shuffle = opts.shuffle ?? state.shuffle
  if (shuffle) {
    const first = opts.shuffle && start === 0 ? songs[Math.floor(Math.random() * songs.length)] : songs[start]
    const rest = shuffled(songs.filter((s) => s !== first))
    set({ queue: [first, ...rest], original: songs, index: 0, shuffle: true })
  } else {
    set({ queue: songs, original: null, index: Math.min(start, songs.length - 1), shuffle: false })
  }
  load()
}

export function playSong(song: Song) {
  playList([song], 0, { shuffle: false })
}

/** Posição de uma faixa da fila na ordem original (a mesma referência; senão o id). */
function originalIndex(original: Song[], song: Song | null | undefined): number {
  if (!song) return -1
  const same = original.indexOf(song)
  return same >= 0 ? same : original.findIndex((s) => s.id === song.id)
}

export function playNext(songs: Song[]) {
  if (!state.queue.length) return playList(songs)
  const queue = state.queue.slice()
  queue.splice(state.index + 1, 0, ...songs)
  // com o aleatório ligado, a ordem original também ganha as faixas (senão somem ao desligar)
  let original = state.original
  if (original) {
    original = original.slice()
    original.splice(originalIndex(original, currentSong()) + 1, 0, ...songs)
  }
  set({ queue, original })
}

export function addToQueue(songs: Song[]) {
  if (!state.queue.length) return playList(songs)
  set({ queue: [...state.queue, ...songs], original: state.original && [...state.original, ...songs] })
}

export function jumpTo(index: number) {
  if (index < 0 || index >= state.queue.length) return
  set({ index })
  load()
}

export function removeFromQueue(index: number) {
  if (index === state.index || index < 0 || index >= state.queue.length) return
  const queue = state.queue.slice()
  const [removed] = queue.splice(index, 1)
  let original = state.original
  const at = original ? originalIndex(original, removed) : -1
  if (original && at >= 0) original = original.filter((_, i) => i !== at)
  set({ queue, original, index: index < state.index ? state.index - 1 : state.index })
}

export function pause() {
  if (audio && !audio.paused) audio.pause()
}

export function toggle() {
  const a = el()
  if (!currentSong()) return
  if (!a.src) load(state.time)
  if (a.paused) void a.play().catch(() => set({ playing: false }))
  else a.pause()
}

export function next() {
  if (!state.queue.length) return
  if (state.index < state.queue.length - 1) set({ index: state.index + 1 })
  else if (state.repeat === 'all') set({ index: 0 })
  else return
  load()
}

export function prev() {
  const a = el()
  if (a.currentTime > 3 || state.index === 0) {
    a.currentTime = 0
    set({ time: 0 })
    return
  }
  set({ index: state.index - 1 })
  load()
}

export function seek(seconds: number) {
  const a = el()
  const d = state.duration || a.duration || 0
  const t = Math.max(0, Math.min(seconds, d || seconds))
  if (a.readyState === 0) pendingSeek = t
  else a.currentTime = t
  set({ time: t })
  updatePosition()
}

export function setVolume(volume: number) {
  const v = Math.max(0, Math.min(1, volume))
  el().volume = v
  el().muted = v === 0
  set({ volume: v, muted: v === 0 })
}

export function toggleMute() {
  const muted = !state.muted
  el().muted = muted
  if (!muted && state.volume === 0) setVolume(0.5)
  set({ muted })
}

export function toggleShuffle() {
  const song = currentSong()
  if (!song) {
    set({ shuffle: !state.shuffle })
    return
  }
  if (!state.shuffle) {
    const original = state.queue
    const rest = shuffled(state.queue.filter((_, i) => i !== state.index))
    set({ shuffle: true, original, queue: [song, ...rest], index: 0 })
  } else {
    const original = state.original ?? state.queue
    const index = Math.max(0, originalIndex(original, song))
    set({ shuffle: false, original: null, queue: original, index })
  }
}

export function cycleRepeat() {
  const order: Repeat[] = ['off', 'all', 'one']
  set({ repeat: order[(order.indexOf(state.repeat) + 1) % order.length] })
}

export function setExpanded(expanded: boolean) {
  set({ expanded })
}

export function stopAndClear() {
  const a = el()
  a.pause()
  a.removeAttribute('src')
  a.load()
  set({ queue: [], original: null, index: 0, time: 0, duration: 0, playing: false, expanded: false, starred: {}, ratings: {} })
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

// ---------- favoritos ----------

export async function loadStarred() {
  if (!getSession()) return
  try {
    const s = await getStarred()
    const starred: Record<string, boolean> = {}
    for (const item of [...s.song, ...s.album, ...s.artist]) starred[item.id] = true
    set({ starred })
  } catch {
    /* sem favoritos: segue */
  }
}

export function isStarred(id: string, s: PlayerState = state): boolean {
  return !!s.starred[id]
}

const starListeners = new Set<() => void>()

export function onStarChange(fn: () => void): () => void {
  starListeners.add(fn)
  return () => {
    starListeners.delete(fn)
  }
}

export async function toggleStar(id: string) {
  await setStarred([id], !state.starred[id])
}

/** Favorita (ou tira) várias de uma vez: uma chamada só pro Navidrome. */
export async function setStarred(ids: string[], starred: boolean) {
  const before = state.starred
  const next = { ...before }
  for (const id of ids) next[id] = starred
  set({ starred: next })
  try {
    await starMany(ids, starred)
    starListeners.forEach((fn) => fn())
  } catch {
    set({ starred: before })
    toast('Não deu pra salvar nos favoritos.', 'error')
  }
}

export function ratingOf(id: string, fallback: number | undefined, s: PlayerState = state): number {
  return s.ratings[id] ?? fallback ?? 0
}

// uma nota por vez por item: com as setas as notas saem em sequência e a
// última precisa chegar por último no servidor
const sending = new Map<string, Promise<unknown>>()

export async function rate(id: string, rating: number) {
  const before = state.ratings
  set({ ratings: { ...before, [id]: rating } })
  const send = (sending.get(id) ?? Promise.resolve()).catch(() => {}).then(() => apiSetRating(id, rating))
  sending.set(id, send)
  try {
    await send
  } catch {
    set({ ratings: before })
    toast('Não deu pra salvar a nota.', 'error')
  }
}

// ---------- Media Session (tela de bloqueio, fone, teclado) ----------

function updateMediaSession(song: Song) {
  if (!('mediaSession' in navigator)) return
  const art = coverUrl(song.coverArt, 512)
  navigator.mediaSession.metadata = new MediaMetadata({
    title: song.title,
    artist: song.artist || '',
    album: song.album || '',
    artwork: art ? [{ src: art, sizes: '512x512' }] : [],
  })
}

function updatePosition() {
  if (!('mediaSession' in navigator) || !audio) return
  const d = audio.duration
  if (!Number.isFinite(d) || d <= 0) return
  try {
    navigator.mediaSession.setPositionState({
      duration: d,
      position: Math.min(audio.currentTime, d),
      playbackRate: audio.playbackRate,
    })
  } catch {
    /* navegador sem suporte */
  }
}

function bindMediaSession() {
  if (!('mediaSession' in navigator)) return
  const ms = navigator.mediaSession
  const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
    // play e pause são ações distintas: alternar tocava de novo quem já estava parado
    ['play', () => audio?.paused !== false && toggle()],
    ['pause', () => pause()],
    ['previoustrack', () => prev()],
    ['nexttrack', () => next()],
    ['seekto', (d) => d.seekTime !== undefined && seek(d.seekTime)],
    ['seekbackward', (d) => seek(state.time - (d.seekOffset || 10))],
    ['seekforward', (d) => seek(state.time + (d.seekOffset || 10))],
  ]
  for (const [action, handler] of handlers) {
    try {
      ms.setActionHandler(action, handler)
    } catch {
      /* ação não suportada */
    }
  }
}

// ---------- início ----------

let started = false

export function startPlayer() {
  if (started || typeof window === 'undefined') return
  started = true
  bindMediaSession()
  restore()
  void loadStarred()
  window.addEventListener('pagehide', save)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save()
  })
  let hadSession = !!getSession()
  subscribeSession(() => {
    const has = !!getSession()
    if (hadSession && !has) stopAndClear()
    if (!hadSession && has) void loadStarred()
    hadSession = has
  })
}
