import { Cast, ChevronDown, LoaderCircle, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward, Square, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { clock } from '../api'
import { useCastState } from './CastButton'
import { CastMini, castFlags, isEpisode, TracksButton } from './CastMini'
import { Episodes } from './Episodes'
import { castMute, castPlayPause, castRetry, castSeek, castSibling, castSkip, castStop, castVolume } from './sdk'
import { follow, setSheet, settle, useSheet, type SheetState } from './sheet'

/** Gesto vertical com inércia: o elemento segue o dedo e, ao soltar, o estado decide.
 *  Só vira arrasto depois de 8 px (um toque num botão continua sendo clique). Ouve
 *  a janela inteira: o dedo (ou o mouse) pode sair do elemento no meio do gesto. */
function useDrag(from: SheetState, el: React.RefObject<HTMLElement | null>, height: () => number) {
  const live = useRef({ from, height })
  live.current = { from, height }
  return {
    onPointerDown(e: RPointerEvent) {
      if ((e.target as HTMLElement).closest('input, select')) return
      const s = { y: e.clientY, lastY: e.clientY, lastT: e.timeStamp, vy: 0, on: false }
      // na cápsula das abas, quem acompanha o dedo é ela inteira (o player não tem fundo próprio)
      const dock = el.current?.closest<HTMLElement>('.dock')
      const moving = dock && getComputedStyle(dock).display !== 'contents' ? dock : el.current
      const reset = () => {
        if (moving) {
          moving.style.transition = ''
          moving.style.transform = ''
        }
      }
      const end = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', cancel)
      }
      const move = (ev: PointerEvent) => {
        if (!moving) return
        if (!s.on) {
          if (Math.abs(ev.clientY - s.y) < 8) return
          s.on = true
          moving.style.transition = 'none'
        }
        const dt = ev.timeStamp - s.lastT
        if (dt > 0) s.vy = (ev.clientY - s.lastY) / dt
        s.lastY = ev.clientY
        s.lastT = ev.timeStamp
        moving.style.transform = `translateY(${follow(live.current.from, ev.clientY - s.y, live.current.height())}px)`
      }
      const up = (ev: PointerEvent) => {
        end()
        if (!s.on) return
        reset()
        const stop = (c: Event) => c.stopPropagation()
        window.addEventListener('click', stop, { capture: true, once: true }) // o arrasto não é clique
        setTimeout(() => window.removeEventListener('click', stop, true), 50)
        setSheet(settle(live.current.from, ev.clientY - s.y, s.vy, live.current.height()))
      }
      const cancel = () => {
        end()
        reset()
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', cancel)
    },
  }
}

/** Tela estreita: a barra + folha cheia (de baixo pra cima), no estilo do iOS. */
export function CastSheet() {
  const s = useCastState()
  const open = useSheet() === 'open'
  const panel = useRef<HTMLDivElement>(null)
  const mini = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const m = s.media
  const itemId = m?.itemId
  // ao começar a transmitir (carregando uma mídia nova), abre a folha
  useEffect(() => {
    if (!itemId) setSheet('min')
  }, [itemId])
  const dragPanel = useDrag('open', panel, () => panel.current?.offsetHeight ?? 0)
  const dragMini = useDrag('min', mini, () => panel.current?.offsetHeight ?? window.innerHeight)
  if (!m) return null
  const { reconnecting, failed, busy, playing } = castFlags(s)
  const time = drag ?? s.time
  const pct = s.duration ? Math.min(100, (time / s.duration) * 100) : 0
  const isEp = isEpisode(m.subtitle)
  const Play2 = busy ? <LoaderCircle className="h-8 w-8 animate-spin" aria-hidden="true" /> : playing ? <Pause className="h-8 w-8 fill-current" aria-hidden="true" /> : <Play className="h-8 w-8 fill-current" aria-hidden="true" />
  return (
    <>
      <CastMini ref={mini} className="cx-cast-mini" hidden={open} onOpen={() => setSheet('open')} {...dragMini} />
      <div className="cx-scrim" data-open={open} onClick={() => setSheet('min')} aria-hidden="true" />
      <div ref={panel} className="cx-sheet" data-open={open} role="dialog" aria-modal="false" aria-label="Controles do Chromecast" aria-hidden={!open} inert={!open}>
        <div className="cx-sheet__top" {...dragPanel}>
          <span className="cx-sheet__grab" aria-hidden="true" />
          <button type="button" className="cx-tap cx-sheet__min" aria-label="Minimizar" onClick={() => setSheet('min')}>
            <ChevronDown className="h-6 w-6" aria-hidden="true" />
          </button>
          <p className="cx-sheet__dev">
            <Cast className="inline h-4 w-4" aria-hidden="true" /> {s.device || 'Chromecast'}
          </p>
        </div>
        <div className="cx-sheet__body">
          {m.poster ? <img className="cx-sheet__art" src={m.poster} alt="" /> : <span className="cx-sheet__art" />}
          <h2>{m.title}</h2>
          <p className="cx-sheet__sub">{m.subtitle}</p>
          {failed && (
            <p role="alert" className="cx-sheet__warn">
              A TV não conseguiu tocar este vídeo.{' '}
              <button type="button" onClick={() => void castRetry().catch(() => {})}>
                Tentar de novo
              </button>
            </p>
          )}
          {reconnecting && (
            <p role="status" className="cx-sheet__warn">
              Reconectando…
            </p>
          )}
          <div className="cx-sheet__seek">
            <input
              type="range"
              className="cx-sheet__range"
              aria-label="Progresso"
              aria-valuetext={`${clock(time)} de ${clock(s.duration)}`}
              min={0}
              max={Math.max(s.duration, 1)}
              step={1}
              value={Math.min(time, Math.max(s.duration, 1))}
              disabled={reconnecting || failed || !s.duration}
              style={{ ['--pct' as string]: `${pct}%` }}
              onChange={(e) => setDrag(Number(e.target.value))}
              onPointerUp={() => {
                if (drag !== null) {
                  castSeek(drag)
                  setDrag(null)
                }
              }}
              onKeyUp={() => {
                if (drag !== null) {
                  castSeek(drag)
                  setDrag(null)
                }
              }}
            />
            <div className="cx-sheet__times tabular-nums">
              <span>{clock(time)}</span>
              <span>-{clock(Math.max(0, s.duration - time))}</span>
            </div>
          </div>
          <div className="cx-sheet__ctl">
            {isEp && (
              <button type="button" className="cx-tap" aria-label="Episódio anterior" disabled={reconnecting} onClick={() => void castSibling(-1).catch(() => {})}>
                <SkipBack className="h-6 w-6 fill-current" aria-hidden="true" />
              </button>
            )}
            <button type="button" className="cx-tap" aria-label="Voltar 10 segundos" disabled={reconnecting || failed} onClick={() => castSkip(-10)}>
              <RotateCcw className="h-7 w-7" aria-hidden="true" />
            </button>
            <button type="button" className="cx-sheet__play" aria-label={playing ? 'Pausar' : 'Tocar'} disabled={reconnecting || failed} onClick={castPlayPause}>
              {Play2}
            </button>
            <button type="button" className="cx-tap" aria-label="Avançar 10 segundos" disabled={reconnecting || failed} onClick={() => castSkip(10)}>
              <RotateCw className="h-7 w-7" aria-hidden="true" />
            </button>
            {isEp && (
              <button type="button" className="cx-tap" aria-label="Próximo episódio" disabled={reconnecting} onClick={() => void castSibling(1).catch(() => {})}>
                <SkipForward className="h-6 w-6 fill-current" aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="cx-sheet__row">
            <button type="button" className="cx-tap" aria-label={s.muted ? 'Ligar o som' : 'Silenciar'} onClick={castMute}>
              {s.muted || s.volume === 0 ? <VolumeX className="h-6 w-6" aria-hidden="true" /> : <Volume2 className="h-6 w-6" aria-hidden="true" />}
            </button>
            <input type="range" className="cx-sheet__range cx-sheet__vol" aria-label="Volume" min={0} max={1} step={0.02} value={s.muted ? 0 : s.volume} style={{ ['--pct' as string]: `${(s.muted ? 0 : s.volume) * 100}%` }} onChange={(e) => castVolume(Number(e.target.value))} />
            <TracksButton className="cx-tap" icon="h-6 w-6" />
            <button type="button" className="cx-tap" aria-label="Parar de transmitir" onClick={castStop}>
              <Square className="h-6 w-6 fill-current" aria-hidden="true" />
            </button>
          </div>
          {open && <Episodes itemId={m.itemId} />}
        </div>
      </div>
    </>
  )
}
