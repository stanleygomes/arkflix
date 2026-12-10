import { Cast, Captions, LoaderCircle, Pause, Play, RotateCcw, RotateCw, Square, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useState, type CSSProperties } from 'react'
import { useArk } from '../../lib/useArk'
import { clock } from '../api'
import { useCastState } from './CastButton'
import { showMini } from './machine'
import { castMute, castPlayPause, castRetry, castSeek, castSkip, castStop, castTrack, castVolume, initCast } from './sdk'

/** Carrega o SDK quando há arkflix-server (uma vez) e mostra a barra enquanto transmite. */
export function CastBar() {
  const { isArk } = useArk()
  const s = useCastState()
  useEffect(() => {
    if (isArk) void initCast()
  }, [isArk])
  // arrastar: só manda o seek ao soltar
  const [drag, setDrag] = useState<number | null>(null)
  const [tracks, setTracks] = useState(false)
  useEffect(() => {
    document.body.classList.toggle('has-castbar', showMini(s))
    return () => document.body.classList.remove('has-castbar')
  }, [s])
  if (!showMini(s) || !s.media) return null
  const m = s.media
  const reconnecting = s.phase === 'reconnecting'
  const failed = s.phase === 'error'
  const busy = s.phase === 'loading' || s.phase === 'buffering'
  const time = drag ?? s.time
  const pct = s.duration ? Math.min(100, (time / s.duration) * 100) : 0
  const playing = s.phase === 'playing' || (reconnecting && s.before === 'playing')
  return (
    <div className="cx-castbar" role="region" aria-label="Transmitindo pro Chromecast">
      <div className="cx-castbar__info">
        {m.poster ? <img src={m.poster} alt="" className="cx-castbar__art" /> : <span className="cx-castbar__art" />}
        <div className="min-w-0">
          <p className="cx-castbar__title">{m.title}</p>
          <p className="cx-castbar__sub">
            <Cast className="inline h-3.5 w-3.5" aria-hidden="true" /> {s.device || 'Chromecast'}
            {m.subtitle ? ` · ${m.subtitle}` : ''}
          </p>
        </div>
      </div>
      <div className="cx-castbar__mid">
        <div className="flex items-center justify-center gap-1">
          <button type="button" className="cx-player__btn" aria-label="Voltar 10 segundos" disabled={reconnecting} onClick={() => castSkip(-10)}>
            <RotateCcw className="h-5 w-5" aria-hidden="true" />
          </button>
          <button type="button" className="cx-player__btn cx-player__btn--big" aria-label={playing ? 'Pausar' : 'Tocar'} disabled={reconnecting} onClick={castPlayPause}>
            {reconnecting || busy ? <LoaderCircle className="h-6 w-6 animate-spin" aria-hidden="true" /> : playing ? <Pause className="h-6 w-6 fill-current" aria-hidden="true" /> : <Play className="h-6 w-6 fill-current" aria-hidden="true" />}
          </button>
          <button type="button" className="cx-player__btn" aria-label="Avançar 10 segundos" disabled={reconnecting} onClick={() => castSkip(10)}>
            <RotateCw className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="tabular-nums">{clock(time)}</span>
          <input
            type="range"
            className="am-range cx-range flex-1"
            min={0}
            max={Math.max(s.duration, 1)}
            step={1}
            value={time}
            disabled={reconnecting || !s.duration}
            aria-label="Progresso"
            aria-valuetext={`${clock(time)} de ${clock(s.duration)}`}
            style={{ '--pct': `${pct}%`, '--buf': `${pct}%` } as CSSProperties}
            onChange={(e) => setDrag(Number(e.target.value))}
            onPointerUp={() => {
              if (drag !== null) castSeek(drag)
              setDrag(null)
            }}
            onKeyUp={(e) => {
              if (drag !== null && (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End')) {
                castSeek(drag)
                setDrag(null)
              }
            }}
            onBlur={() => {
              if (drag !== null) {
                castSeek(drag)
                setDrag(null)
              }
            }}
          />
          <span className="tabular-nums">{clock(s.duration)}</span>
        </div>
        {failed && (
          <p role="alert" className="m-0 text-center text-xs">
            A TV não conseguiu tocar este vídeo.{' '}
            <button type="button" className="underline" onClick={() => void castRetry().catch(() => {})}>
              Tentar de novo
            </button>
          </p>
        )}
        {reconnecting && (
          <p role="status" className="m-0 text-center text-xs text-[var(--warn-text,inherit)]">
            Reconectando…
          </p>
        )}
      </div>
      <div className="cx-castbar__end">
        {m.tracks.length > 0 && (
          <div className="relative">
            <button type="button" className={`cx-player__btn ${s.activeTrack !== null ? 'is-on' : ''}`} aria-label="Legendas" aria-expanded={tracks} onClick={() => setTracks((v) => !v)}>
              <Captions className="h-5 w-5" aria-hidden="true" />
            </button>
            {tracks && (
              <ul className="cx-castbar__menu" role="menu">
                <li role="none">
                  <button type="button" role="menuitemradio" aria-checked={s.activeTrack === null} onClick={() => (castTrack(null), setTracks(false))}>
                    Sem legenda
                  </button>
                </li>
                {m.tracks.map((t) => (
                  <li key={t.id} role="none">
                    <button type="button" role="menuitemradio" aria-checked={s.activeTrack === t.id} onClick={() => (castTrack(t.id), setTracks(false))}>
                      {t.title || t.language}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <button type="button" className="cx-player__btn" aria-label={s.muted ? 'Ligar som' : 'Silenciar'} onClick={castMute}>
          {s.muted || s.volume === 0 ? <VolumeX className="h-5 w-5" aria-hidden="true" /> : <Volume2 className="h-5 w-5" aria-hidden="true" />}
        </button>
        <input
          type="range"
          className="am-range cx-range w-20 max-sm:hidden"
          min={0}
          max={1}
          step={0.05}
          value={s.muted ? 0 : s.volume}
          aria-label="Volume"
          style={{ '--pct': `${(s.muted ? 0 : s.volume) * 100}%`, '--buf': `${(s.muted ? 0 : s.volume) * 100}%` } as CSSProperties}
          onChange={(e) => castVolume(Number(e.target.value))}
        />
        <button type="button" className="cx-player__btn" aria-label="Parar de transmitir" onClick={castStop}>
          <Square className="h-5 w-5 fill-current" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
