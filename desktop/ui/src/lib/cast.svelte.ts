// Chromecast: o Go cuida da conexão (heartbeat, reconexão) e manda o estado
// inteiro no evento "cast". Aqui fica só uma cópia reativa, mais o tempo que
// anda sozinho entre um evento e outro (o receptor só conta o tempo de tempos
// em tempos). Os botões mexem na tela na hora e o próximo evento confirma.
import { api, on } from './api'
import type { CastState } from './types'

const empty: CastState = { active: false, reconnecting: false, device: '', volume: 1, muted: false, media: null, item: null }

export const cast = $state<{ s: CastState; now: number; paused: boolean | null }>({ s: empty, now: Date.now(), paused: null })

let started = false

export function startCast() {
  if (started) return
  started = true
  on<CastState>('cast', (st) => {
    cast.s = st ?? empty
    cast.paused = null // o evento confirmou
  })
  setInterval(() => (cast.now = Date.now()), 1000)
  api.castStatus().then((st) => (cast.s = st)).catch(() => {})
  // reabriu o app com o vídeo ainda tocando na TV: a barra volta
  api.castResume().catch(() => {})
}

/** Tem o que mostrar na barra: sessão e mídia nossa (inclusive "Reconectando…"). */
export const castShown = () => cast.s.active && !!cast.s.media && !!cast.s.item

/** Tempo agora: o último do receptor mais o que passou, se está tocando. */
export function castTime(): number {
  const m = cast.s.media
  if (!m) return 0
  const playing = (cast.paused === null ? m.state === 'PLAYING' : !cast.paused) && !cast.s.reconnecting
  const t = playing ? m.time + Math.max(0, cast.now - m.at) / 1000 : m.time
  return m.duration ? Math.min(t, m.duration) : t
}

export const castPlaying = () => (cast.paused === null ? cast.s.media?.state === 'PLAYING' || cast.s.media?.state === 'BUFFERING' : !cast.paused)

export function castToggle() {
  cast.paused = castPlaying()
  api.castCommand(castPlaying() ? 'pause' : 'play').catch(() => (cast.paused = null))
}
