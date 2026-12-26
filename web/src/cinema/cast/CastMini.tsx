import { Cast, Captions, List, RotateCcw, RotateCw, SkipBack, SkipForward, Square } from 'lucide-react'
import { useState, type ComponentProps } from 'react'
import { MiniPlayer, MiniProgress, PlayPauseButton, SeekBar, VolumeControl } from '../../components/MiniPlayer'
import { clock } from '../api'
import { useCastState } from './CastButton'
import { Episodes } from './Episodes'
import { castMute, castPlayPause, castRetry, castSeek, castSibling, castSkip, castStop, castTrack, castVolume } from './sdk'
import type { CastState } from './machine'

export const isEpisode = (subtitle: string) => /^T\d+ E\d+/.test(subtitle)

/** O que os controles precisam saber da fase (barra e folha). */
export function castFlags(s: CastState) {
  const reconnecting = s.phase === 'reconnecting'
  return {
    reconnecting,
    failed: s.phase === 'error',
    busy: reconnecting || s.phase === 'loading' || s.phase === 'buffering',
    playing: s.phase === 'playing' || (reconnecting && s.before === 'playing'),
  }
}

/** Menu de legendas (barra e folha). */
export function TracksButton({ className, icon }: { className: string; icon: string }) {
  const s = useCastState()
  const [open, setOpen] = useState(false)
  const tracks = s.media?.tracks ?? []
  if (!tracks.length) return null
  const pick = (id: number | null) => {
    castTrack(id)
    setOpen(false)
  }
  return (
    <div className="relative">
      <button type="button" className={`${className} ${s.activeTrack !== null ? 'is-on' : ''}`} aria-label="Legendas" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Captions className={icon} aria-hidden="true" />
      </button>
      {open && (
        <ul className="cx-cast__menu" role="menu">
          {[{ id: null, title: 'Sem legenda', language: '' }, ...tracks].map((t) => (
            <li key={t.id ?? 'off'} role="none">
              <button type="button" role="menuitemradio" aria-checked={s.activeTrack === t.id} onClick={() => pick(t.id)}>
                {t.title || t.language}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** A barra do Chromecast: a mesma do Music, com os controles de vídeo. */
export function CastMini({ onOpen, ...rest }: { onOpen?: () => void } & Pick<ComponentProps<'div'>, 'ref' | 'hidden' | 'className' | 'onPointerDown'>) {
  const s = useCastState()
  const [eps, setEps] = useState(false)
  const m = s.media
  if (!m) return null
  const { reconnecting, failed, busy, playing } = castFlags(s)
  const isEp = isEpisode(m.subtitle)
  const blocked = reconnecting || failed
  const icon = 'h-[18px] w-[18px]'
  return (
    <MiniPlayer
      {...rest}
      label="Transmitindo pro Chromecast"
      cover={m.poster ? <img src={m.poster} alt="" draggable={false} className="block h-14 w-10 rounded-[8px] bg-muted-bg object-cover" /> : <span className="block h-14 w-10 rounded-[8px] bg-muted-bg" />}
      title={m.title}
      subtitle={
        failed ? (
          <>
            <span role="alert" className="text-[var(--danger)]">
              Não tocou na TV.
            </span>{' '}
            <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-text underline" onClick={() => void castRetry().catch(() => {})}>
              Tentar de novo
            </button>
          </>
        ) : reconnecting ? (
          <span role="status">Reconectando…</span>
        ) : (
          <>
            <Cast className="inline h-3.5 w-3.5" aria-hidden="true" /> {s.device || 'Chromecast'}
            {m.subtitle ? ` · ${m.subtitle}` : ''}
          </>
        )
      }
      onOpen={onOpen}
      openLabel={onOpen && 'Abrir controles do Chromecast'}
      controls={
        <>
          {isEp && (
            <button type="button" className="am-icon-btn text-text max-[859px]:hidden" aria-label="Episódio anterior" disabled={reconnecting} onClick={() => void castSibling(-1).catch(() => {})}>
              <SkipBack className="h-5 w-5 fill-current" aria-hidden="true" />
            </button>
          )}
          <button type="button" className="am-icon-btn text-soft max-[859px]:hidden" aria-label="Voltar 10 segundos" disabled={blocked} onClick={() => castSkip(-10)}>
            <RotateCcw className={icon} aria-hidden="true" />
          </button>
          <PlayPauseButton playing={playing} busy={busy} disabled={blocked} onClick={castPlayPause} />
          <button type="button" className="am-icon-btn text-soft max-[859px]:hidden" aria-label="Avançar 10 segundos" disabled={blocked} onClick={() => castSkip(10)}>
            <RotateCw className={icon} aria-hidden="true" />
          </button>
          {isEp && (
            <button type="button" className="am-icon-btn text-text" aria-label="Próximo episódio" disabled={reconnecting} onClick={() => void castSibling(1).catch(() => {})}>
              <SkipForward className="h-5 w-5 fill-current" aria-hidden="true" />
            </button>
          )}
        </>
      }
      seek={<SeekBar label="Progresso" compact step={1} time={s.time} duration={s.duration} disabled={blocked || !s.duration} format={clock} onSeek={castSeek} />}
      extras={
        <>
          <VolumeControl className="text-soft" step={0.05} volume={s.volume} muted={s.muted} onVolume={castVolume} onMute={castMute} />
          <TracksButton className="am-icon-btn text-soft" icon={icon} />
          {isEp && (
            <div className="relative">
              <button type="button" className={`am-icon-btn text-soft ${eps ? 'is-on' : ''}`} aria-label="Episódios" aria-expanded={eps} onClick={() => setEps((v) => !v)}>
                <List className={icon} aria-hidden="true" />
              </button>
              {eps && (
                <div className="cx-cast__eps">
                  <Episodes itemId={m.itemId} />
                </div>
              )}
            </div>
          )}
          <button type="button" className="am-icon-btn text-soft" aria-label="Parar de transmitir" onClick={castStop}>
            <Square className="h-[17px] w-[17px] fill-current" aria-hidden="true" />
          </button>
        </>
      }
      progress={<MiniProgress value={s.duration ? s.time / s.duration : 0} />}
    />
  )
}
