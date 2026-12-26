// Máquina de estados do Cast (só lógica, sem navegador). A única fonte de
// verdade é o que o receptor conta (eventos do RemotePlayerController): os
// botões mexem na tela na hora (otimista) e o evento seguinte confirma.
// Perder o sinal vira "reconnecting", nunca some; só o fim da sessão zera.

export type CastPhase = 'off' | 'connecting' | 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error' | 'reconnecting'

export interface CastTrack {
  id: number
  title: string
  language: string
}

export interface CastMedia {
  itemId: string
  mediaSourceId: string
  playSessionId: string
  title: string
  subtitle: string
  poster: string
  duration: number
  tracks: CastTrack[]
}

export interface CastState {
  phase: CastPhase
  device: string
  media: CastMedia | null
  time: number
  duration: number
  volume: number
  muted: boolean
  activeTrack: number | null
  /** fase antes de perder o sinal (volta pra ela se a mídia seguir igual) */
  before: CastPhase | null
}

export const initialCast = (): CastState => ({ phase: 'off', device: '', media: null, time: 0, duration: 0, volume: 1, muted: false, activeTrack: null, before: null })

export type PlayerSnapshot = {
  playerState: 'IDLE' | 'PLAYING' | 'PAUSED' | 'BUFFERING' | ''
  idleReason?: 'FINISHED' | 'CANCELLED' | 'INTERRUPTED' | 'ERROR' | null
  mediaLoaded: boolean
  time: number
  duration: number
  volume: number
  muted: boolean
  activeTrack: number | null
  /** o que o receptor está tocando (vem do customData, volta após recarregar a página) */
  media: CastMedia | null
}

export type CastEvent =
  | { type: 'session-starting' }
  | { type: 'session-started'; device: string }
  | { type: 'session-ended' }
  | { type: 'connection'; connected: boolean }
  | { type: 'player'; p: PlayerSnapshot }
  | { type: 'load'; media: CastMedia; time: number }
  | { type: 'load-failed' }
  | { type: 'load-timeout' }
  | { type: 'opt-play' }
  | { type: 'opt-pause' }
  | { type: 'opt-seek'; time: number }
  | { type: 'opt-volume'; volume: number }
  | { type: 'opt-mute'; muted: boolean }
  | { type: 'opt-track'; id: number | null }

const PLAYING_PHASES: CastPhase[] = ['playing', 'paused', 'buffering', 'loading', 'ended']

/** O mini player aparece com sessão e mídia: inclusive "Reconectando…". */
export const showMini = (s: CastState) => s.phase !== 'off' && s.phase !== 'connecting' && s.media !== null

export function castReducer(s: CastState, e: CastEvent): CastState {
  switch (e.type) {
    case 'session-starting':
      return s.phase === 'off' ? { ...s, phase: 'connecting' } : s
    case 'session-started':
      // sessão (nova ou retomada ao recarregar): idle até o receptor dizer o que toca
      return { ...s, phase: s.media ? s.phase : 'idle', device: e.device || s.device, before: null }
    case 'session-ended':
      return initialCast()
    case 'connection':
      if (s.phase === 'off' || s.phase === 'connecting') return s
      if (!e.connected) return s.phase === 'reconnecting' ? s : { ...s, phase: 'reconnecting', before: s.phase }
      return s.phase === 'reconnecting' ? { ...s, phase: s.before && s.before !== 'reconnecting' ? s.before : 'idle', before: null } : s
    case 'load':
      return { ...s, phase: 'loading', media: e.media, time: e.time, duration: e.media.duration, activeTrack: null }
    case 'load-timeout':
      // a TV não respondeu: mostra o erro com "tentar de novo" em vez de girar pra sempre
      return s.phase === 'loading' ? { ...s, phase: 'error', before: null } : s
    case 'load-failed':
      return s.media ? { ...s, phase: s.before ?? 'idle' } : { ...s, phase: 'idle' }
    case 'player': {
      if (s.phase === 'off') return s
      const p = e.p
      const base = { ...s, volume: p.volume, muted: p.muted }
      // trocando de mídia: o que ainda chega da anterior não volta pra tela
      if (s.phase === 'loading' && s.media && p.media && p.media.playSessionId !== s.media.playSessionId) return base
      // a TV recusou o vídeo: a barra fica, avisa e oferece tentar de novo
      if (p.playerState === 'IDLE' && p.idleReason === 'ERROR' && (p.media ?? s.media)) {
        return { ...base, phase: 'error', media: p.media ?? s.media, time: p.time || s.time, before: null }
      }
      // carregando: ignora o "IDLE" que sobra da mídia anterior até a nova entrar
      if (s.phase === 'loading' && !p.mediaLoaded) return base
      if (p.playerState === 'IDLE') {
        if (!p.mediaLoaded && p.idleReason !== 'FINISHED') {
          // nada tocando no receptor (parou, ou outro app): zera a mídia
          return { ...base, phase: s.phase === 'reconnecting' ? 'reconnecting' : 'idle', media: null, time: 0, duration: 0, activeTrack: null }
        }
        if (p.idleReason === 'FINISHED') return { ...base, phase: 'ended', time: p.duration || s.duration, media: p.media ?? s.media }
        return { ...base, phase: 'idle', media: null, time: 0, duration: 0 }
      }
      const phase: CastPhase = p.playerState === 'PLAYING' ? 'playing' : p.playerState === 'PAUSED' ? 'paused' : 'buffering'
      return {
        ...base,
        phase: s.phase === 'reconnecting' ? 'reconnecting' : phase,
        before: s.phase === 'reconnecting' ? phase : null,
        media: p.media ?? s.media,
        time: p.time,
        duration: p.duration || p.media?.duration || s.duration,
        activeTrack: p.activeTrack,
      }
    }
    case 'opt-play':
      return PLAYING_PHASES.includes(s.phase) && s.phase !== 'ended' ? { ...s, phase: 'playing' } : s
    case 'opt-pause':
      return s.phase === 'playing' || s.phase === 'buffering' ? { ...s, phase: 'paused' } : s
    case 'opt-seek':
      return s.media ? { ...s, time: Math.max(0, Math.min(e.time, s.duration || e.time)) } : s
    case 'opt-volume':
      return { ...s, volume: Math.max(0, Math.min(1, e.volume)), muted: false }
    case 'opt-mute':
      return { ...s, muted: e.muted }
    case 'opt-track':
      return { ...s, activeTrack: e.id }
  }
}
