import { LoaderCircle, Pause, Play, Volume1, Volume2, VolumeX } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useDockSlot } from './Dock'
import { useEffect, useState, type ComponentProps, type CSSProperties, type ReactNode } from 'react'

// O player do rodapé, um só pro Music e pro Chromecast do Cinema. Aqui fica a
// estrutura; o estado e os botões próprios de cada um vêm de quem usa. O
// visual (am-bar, am-range…) está em music/music.css. No celular ele entra na
// cápsula das abas (Dock).

/** Abaixo desta largura a barra é compacta: sem barra de tempo, volume e extras. */
export const COMPACT = '(max-width: 859px)'

let mounted = 0
/** Reserva o espaço da barra no fim da página. Conta porque, ao trocar de app, um player sai enquanto o outro entra. */
function useReservedSpace() {
  useEffect(() => {
    const sync = () => document.documentElement.classList.toggle('has-mini-player', mounted > 0)
    mounted++
    sync()
    return () => {
      mounted--
      sync()
    }
  }, [])
}

interface MiniPlayerProps extends Omit<ComponentProps<'div'>, 'title'> {
  label: string
  cover: ReactNode
  title: string
  subtitle: ReactNode
  /** abre a tela cheia (capa e título viram botões) */
  onOpen?: () => void
  openLabel?: string
  /** ao lado do título (ex.: favoritar) */
  aside?: ReactNode
  /** linha acima de tudo (ex.: letra) */
  banner?: ReactNode
  controls: ReactNode
  seek: ReactNode
  extras: ReactNode
  /** andamento de 0 a 1, no traço da barra compacta */
  progress: ReactNode
}

export function MiniPlayer({ label, cover, title, subtitle, onOpen, openLabel, aside, banner, controls, seek, extras, progress, className = '', ...rest }: MiniPlayerProps) {
  useReservedSpace()
  const slot = useDockSlot()
  if (!slot) return null
  return createPortal(
    <div {...rest} className={`am-bar ${className}`} role="region" aria-label={label}>
      {banner}
      <div className="flex min-w-0 items-center gap-3">
        {onOpen ? (
          <button type="button" onClick={onOpen} className="am-bar__cover relative shrink-0 cursor-pointer rounded-[8px] border-0 bg-transparent p-0" aria-label={openLabel}>
            {cover}
          </button>
        ) : (
          <span className="am-bar__cover shrink-0">{cover}</span>
        )}
        <div className="min-w-0">
          {onOpen ? (
            <button type="button" onClick={onOpen} className="block max-w-full cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[15px] font-semibold text-text">
              {title}
            </button>
          ) : (
            <p className="m-0 truncate text-[15px] font-semibold text-text">{title}</p>
          )}
          <p className="m-0 truncate text-[13px] text-soft">{subtitle}</p>
        </div>
        {aside}
      </div>
      <div className="flex items-center justify-end gap-1 min-[860px]:flex-col min-[860px]:items-stretch min-[860px]:gap-0.5">
        <div className="flex items-center justify-center gap-1 min-[860px]:gap-3">{controls}</div>
        <div className="hidden min-[860px]:block">{seek}</div>
      </div>
      <div className="hidden items-center justify-end gap-1 min-[860px]:flex">{extras}</div>
      {progress}
    </div>,
    slot,
  )
}

export function MiniProgress({ value }: { value: number }) {
  return (
    <div className="am-bar__progress" aria-hidden="true">
      <span style={{ transform: `scaleX(${Math.min(1, value)})` }} />
    </div>
  )
}

export function PlayPauseButton({ playing, busy = false, size = 'md', className = 'am-play-btn', ...rest }: { playing: boolean; busy?: boolean; size?: 'md' | 'lg' } & ComponentProps<'button'>) {
  const icon = size === 'lg' ? 'h-7 w-7' : 'h-5 w-5'
  return (
    <button {...rest} type="button" aria-label={playing ? 'Pausar' : 'Tocar'} className={className}>
      {busy ? (
        <LoaderCircle className={`${icon} animate-spin`} aria-hidden="true" />
      ) : playing ? (
        <Pause className={`${icon} fill-current`} aria-hidden="true" />
      ) : (
        <Play className={`${icon} fill-current translate-x-[1px]`} aria-hidden="true" />
      )}
    </button>
  )
}

interface SeekBarProps {
  label: string
  time: number
  duration: number
  buffered?: number
  step?: number
  /** tempos ao lado (barra) ou embaixo (tela cheia) */
  compact?: boolean
  disabled?: boolean
  format: (seconds: number) => string
  onSeek: (seconds: number) => void
}

/** Barra de tempo: arrastar só mostra; o pulo vai ao soltar. */
export function SeekBar({ label, time, duration, buffered = 0, step = 0.5, compact = false, disabled = false, format, onSeek }: SeekBarProps) {
  const [drag, setDrag] = useState<number | null>(null)
  const shown = drag ?? time
  const pct = duration ? Math.min(100, (shown / duration) * 100) : 0
  const buf = duration ? Math.min(100, (buffered / duration) * 100) : 0
  const commit = () => {
    if (drag !== null) onSeek(drag)
    setDrag(null)
  }
  return (
    <div className={`flex w-full items-center gap-2.5 ${compact ? '' : 'flex-col !gap-1'}`}>
      {compact && <span className="min-w-10 text-right font-mono text-[11px] tabular-nums text-soft">{format(shown)}</span>}
      <input
        type="range"
        className="am-range"
        min={0}
        max={duration || 1}
        step={step}
        value={shown}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={`${format(shown)} de ${format(duration)}`}
        style={{ '--pct': `${pct}%`, '--buf': `${Math.max(buf, pct)}%` } as CSSProperties}
        onChange={(e) => setDrag(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      {compact ? (
        <span className="min-w-10 font-mono text-[11px] tabular-nums text-soft">{format(duration)}</span>
      ) : (
        <div className="flex w-full justify-between font-mono text-[11px] tabular-nums text-soft">
          <span>{format(shown)}</span>
          <span>-{format(Math.max(0, duration - shown))}</span>
        </div>
      )}
    </div>
  )
}

interface VolumeProps {
  volume: number
  muted: boolean
  step?: number
  className?: string
  btn?: string
  onVolume: (v: number) => void
  onMute: () => void
}

export function VolumeControl({ volume, muted, step = 0.01, className = '', btn = 'am-icon-btn', onVolume, onMute }: VolumeProps) {
  const v = muted ? 0 : volume
  const Icon = v === 0 ? VolumeX : v < 0.5 ? Volume1 : Volume2
  return (
    <div className={`flex items-center gap-1.5 ${className}`}>
      <button type="button" onClick={onMute} className={btn} aria-label={muted ? 'Ligar som' : 'Silenciar'}>
        <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>
      <input
        type="range"
        className="am-range w-24"
        min={0}
        max={1}
        step={step}
        value={v}
        aria-label="Volume"
        style={{ '--pct': `${v * 100}%`, '--buf': `${v * 100}%` } as CSSProperties}
        onChange={(e) => onVolume(Number(e.target.value))}
      />
    </div>
  )
}
