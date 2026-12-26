import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, Download, LoaderCircle, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw, SkipForward, Volume2, VolumeX } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import './cinema.css'
import {
  backdropUrl,
  canDirectPlay,
  clock,
  downloadUrl,
  episodeLabel,
  playbackFallback,
  getEpisodes,
  getItem,
  loadingLabel,
  reportProgress,
  reportStart,
  reportStopped,
  setPlayed,
  streamUrl,
  TICKS,
  warmStream,
  type Item,
  type PlaybackReport,
} from './api'
import { CastButton } from './cast/CastButton'
import { useCinemaSession } from './CinemaLayout'
import { refreshCinema } from './manage'

const VOLUME_KEY = 'arkflix-cinema-volume'

export function PlayerPage() {
  const session = useCinemaSession()
  const { id = '' } = useParams()
  const q = useQuery({ queryKey: ['cinema', 'play', id], queryFn: () => getItem(id), staleTime: 0, gcTime: 0 })
  if (!session) return <Navigate to={`/?next=${encodeURIComponent(`/cinema/assistir/${id}`)}`} replace />
  if (q.isError) {
    return (
      <div className="cx-player is-idle grid place-items-center text-white">
        <p>{q.error instanceof Error ? q.error.message : 'Não deu pra abrir.'}</p>
      </div>
    )
  }
  if (!q.data) {
    return (
      <div className="cx-player grid place-items-center text-white" role="status">
        <div className="cx-player__loading">
          <LoaderCircle className="h-10 w-10 animate-spin text-white/80" aria-hidden="true" />
          <p className="cx-player__loading-text">Preparando</p>
        </div>
      </div>
    )
  }
  return <Player key={q.data.Id} item={q.data} />
}

function useNextEpisode(item: Item) {
  return useQuery({
    queryKey: ['cinema', 'next-ep', item.Id],
    enabled: item.Type === 'Episode' && !!item.SeriesId,
    queryFn: async () => {
      const eps = await getEpisodes(item.SeriesId!)
      const i = eps.Items.findIndex((e) => e.Id === item.Id)
      return i >= 0 ? (eps.Items[i + 1] ?? null) : null
    },
  })
}

function Player({ item }: { item: Item }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const video = useRef<HTMLVideoElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const source = item.MediaSources?.[0]
  // vira false quando o navegador não abre o arquivo e o Jellyfin passa a converter
  const [direct, setDirect] = useState(() => canDirectPlay(source))
  const resumeAt = params.get('inicio') === '0' ? 0 : (item.UserData?.PlaybackPositionTicks ?? 0) / TICKS
  const duration = (item.RunTimeTicks ?? 0) / TICKS
  const playSession = useMemo(() => crypto.randomUUID(), [])
  const next = useNextEpisode(item).data

  // transcodificado: o arquivo recomeça no ponto pedido; offset soma o que ficou pra trás
  const [offset, setOffset] = useState(direct ? 0 : resumeAt)
  const [src, setSrc] = useState(() => (source ? streamUrl(item.Id, source, direct, direct ? 0 : resumeAt) : ''))
  const [playing, setPlaying] = useState(false)
  const [waiting, setWaiting] = useState(true)
  const [time, setTime] = useState(resumeAt)
  const [buffered, setBuffered] = useState(0)
  const [volume, setVolume] = useState(() => Number(localStorage.getItem(VOLUME_KEY) ?? 1))
  const [muted, setMuted] = useState(false)
  const [full, setFull] = useState(false)
  const [idle, setIdle] = useState(false)
  const [drag, setDrag] = useState<number | null>(null)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  // espera: 0 nada na tela, 1 indicador, 2 "ainda carregando", 3 oferece tentar de novo
  const [waitLevel, setWaitLevel] = useState(0)
  const [seekTo, setSeekTo] = useState<number | null>(null)
  const [attempt, setAttempt] = useState(0)
  const started = useRef(false)
  // posição a retomar quando o arquivo é aberto de novo (tentar de novo)
  const pendingAt = useRef<number | null>(null)
  // última posição conhecida: no desmonte o <video> já sumiu e o "parou" precisa dela
  const lastPos = useRef(resumeAt)

  const report = useCallback(
    (isPaused: boolean): PlaybackReport => ({
      itemId: item.Id,
      mediaSourceId: source?.Id ?? item.Id,
      playSessionId: playSession,
      positionSeconds: video.current ? offset + video.current.currentTime : lastPos.current,
      isPaused,
      direct,
    }),
    [item.Id, source?.Id, playSession, offset, direct],
  )
  const reportRef = useRef(report)
  reportRef.current = report

  // progresso pro Jellyfin a cada 10 s; "parou" ao sair (keepalive chega mesmo fechando a aba)
  useEffect(() => {
    const t = setInterval(() => {
      if (started.current && video.current && !video.current.paused) void reportProgress(reportRef.current(false)).catch(() => {})
    }, 10_000)
    // salvou onde parou: início, série e temporadas mostram o novo ponto
    const stop = () => started.current && void reportStopped(reportRef.current(true)).then(() => refreshCinema(qc), () => {})
    window.addEventListener('pagehide', stop)
    return () => {
      clearInterval(t)
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [qc])

  useEffect(() => {
    const v = video.current
    if (!v) return
    v.volume = volume
    localStorage.setItem(VOLUME_KEY, String(volume))
  }, [volume])

  // controles somem parado
  const idleTimer = useRef<number | undefined>(undefined)
  const bump = useCallback(() => {
    setIdle(false)
    window.clearTimeout(idleTimer.current)
    idleTimer.current = window.setTimeout(() => setIdle(true), 3000)
  }, [])

  const seek = useCallback(
    (to: number) => {
      const v = video.current
      if (!v || !source) return
      const target = Math.max(0, Math.min(to, duration || to))
      setSeekTo(target)
      if (direct) v.currentTime = target
      else {
        setOffset(target)
        setSrc(streamUrl(item.Id, source, false, target))
      }
      setTime(target)
      void reportProgress({ ...reportRef.current(v.paused), positionSeconds: target }).catch(() => {})
    },
    [direct, duration, item.Id, source],
  )

  // uma travadinha curta não pisca nada; a espera longa ganha texto e, depois, um botão
  useEffect(() => {
    if (!waiting) {
      setWaitLevel(0)
      return
    }
    const timers = [
      window.setTimeout(() => setWaitLevel(1), started.current ? 500 : 0),
      window.setTimeout(() => setWaitLevel(2), 8_000),
      window.setTimeout(() => setWaitLevel(3), 25_000),
    ]
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [waiting, src])

  // abre o arquivo de novo no ponto em que parou
  const retry = useCallback(() => {
    if (!source) return
    const at = lastPos.current
    setError(null)
    setWaiting(true)
    setAttempt((n) => n + 1)
    if (direct) {
      pendingAt.current = at
      setSrc(streamUrl(item.Id, source, true))
    } else {
      setOffset(at)
      setSrc(streamUrl(item.Id, source, false, at))
    }
  }, [direct, item.Id, source])

  const toggle = useCallback(() => {
    const v = video.current
    if (!v) return
    if (v.paused) void v.play().catch(() => {})
    else v.pause()
  }, [])

  const toggleFull = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void box.current?.requestFullscreen().catch(() => {})
  }, [])

  // aberto direto (link, aba nova): não há página anterior no app, volta pro título
  const firstPage = useLocation().key === 'default'
  const goBack = useCallback(() => {
    if (firstPage) navigate(`/cinema/titulo/${item.SeriesId ?? item.Id}${item.ParentIndexNumber !== undefined ? `?temporada=${item.ParentIndexNumber}` : ''}`, { replace: true })
    else navigate(-1)
  }, [firstPage, navigate, item.SeriesId, item.Id, item.ParentIndexNumber])

  const goNext = useCallback(() => {
    if (next) navigate(`/cinema/assistir/${next.Id}?inicio=0`, { replace: true })
  }, [next, navigate])

  useEffect(() => {
    const onFs = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement
      if (target.closest('input, textarea, select')) return
      const v = video.current
      if (!v) return
      bump()
      // espaço num botão ou link focado é do próprio botão (avançar, assistido…), não do play
      if (e.key === ' ' && target.closest('button, a')) return
      if (e.key === ' ' || e.key === 'k') {
        e.preventDefault()
        toggle()
      } else if (e.key === 'ArrowLeft' || e.key === 'j') seek(offset + v.currentTime - 10)
      else if (e.key === 'ArrowRight' || e.key === 'l') seek(offset + v.currentTime + 10)
      else if (e.key === 'ArrowUp') setVolume((x) => Math.min(1, x + 0.1))
      else if (e.key === 'ArrowDown') setVolume((x) => Math.max(0, x - 0.1))
      else if (e.key === 'f') toggleFull()
      else if (e.key === 'm') setMuted((m) => !m)
      else if (e.key === 'Escape' && !document.fullscreenElement) goBack()
      else if (e.key === 'n' && next) goNext()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [bump, toggle, seek, toggleFull, goBack, next, goNext, offset])

  // contagem pro próximo episódio
  useEffect(() => {
    if (countdown === null) return
    if (countdown <= 0) {
      goNext()
      return
    }
    const t = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000)
    return () => clearTimeout(t)
  }, [countdown, goNext])

  const total = duration || (video.current?.duration ?? 0) + offset
  // perto do fim, o próximo episódio já fica pronto pra começar
  const nearEnd = !!next && total > 0 && total - time < 120
  useEffect(() => {
    if (nearEnd && next) void getItem(next.Id).then(warmStream, () => {})
  }, [nearEnd, next])
  const shown = drag ?? time
  const pct = total ? (shown / total) * 100 : 0
  const buf = total ? Math.min(100, ((offset + buffered) / total) * 100) : 0
  const title = item.Type === 'Episode' ? item.SeriesName : item.Name
  const sub = item.Type === 'Episode' ? `${episodeLabel(item)} · ${item.Name}` : item.ProductionYear ? String(item.ProductionYear) : ''

  if (!source) return <Navigate to={`/cinema/titulo/${item.Id}`} replace />

  return (
    <div
      ref={box}
      className={`cx-player ${idle && playing ? 'is-idle' : ''}`}
      onMouseMove={bump}
      onTouchStart={bump}
      role="region"
      aria-label={`Player: ${item.Name}`}
    >
      <video
        ref={video}
        src={attempt ? `${src}${src.includes('?') ? '&' : '?'}tentativa=${attempt}` : src}
        className="cx-player__video"
        poster={backdropUrl(item, 1600) ?? undefined}
        autoPlay
        playsInline
        muted={muted}
        preload="auto"
        onClick={toggle}
        onDoubleClick={toggleFull}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget
          if (pendingAt.current !== null) {
            if (direct) v.currentTime = pendingAt.current
            pendingAt.current = null
          } else if (direct && resumeAt > 5 && !started.current) v.currentTime = resumeAt
        }}
        onPlay={() => {
          setPlaying(true)
          if (!started.current) {
            started.current = true
            void reportStart(reportRef.current(false)).catch(() => {})
          }
        }}
        onPause={() => {
          setPlaying(false)
          if (started.current) void reportProgress(reportRef.current(true)).catch(() => {})
        }}
        onWaiting={() => setWaiting(true)}
        onSeeking={() => setWaiting(true)}
        onSeeked={(e) => {
          // o trecho já estava baixado: nenhum outro evento avisa que pode seguir
          if (e.currentTarget.readyState >= 3) {
            setWaiting(false)
            setSeekTo(null)
          }
        }}
        onPlaying={() => {
          setWaiting(false)
          setSeekTo(null)
        }}
        onCanPlay={(e) => {
          setWaiting(false)
          setSeekTo(null)
          if (!started.current && e.currentTarget.paused) void e.currentTarget.play().catch(() => {})
        }}
        onTimeUpdate={(e) => {
          const t = offset + e.currentTarget.currentTime
          lastPos.current = t
          setTime(t)
        }}
        onProgress={(e) => {
          const b = e.currentTarget.buffered
          if (b.length) setBuffered(b.end(b.length - 1))
        }}
        onEnded={() => {
          setPlaying(false)
          if (next) setCountdown(10)
        }}
        onError={() => {
          if (playbackFallback(direct, !!video.current?.error) === 'transcode') {
            // o navegador não decodificou: pede pro Jellyfin converter (uma vez só)
            setDirect(false)
            setError(null)
            const at = time
            setOffset(at)
            setSrc(streamUrl(item.Id, source, false, at))
          } else setError('Não deu pra tocar esse arquivo.')
        }}
      />

      {waitLevel > 0 && !error && (
        <div className={`cx-player__center ${started.current ? '' : 'is-first'}`}>
          <div className="cx-player__loading" role="status" aria-live="polite">
            {!started.current && <p className="cx-player__loading-title">{title}</p>}
            <LoaderCircle className="h-12 w-12 animate-spin text-white/80" aria-hidden="true" />
            <p className="cx-player__loading-text">{loadingLabel({ level: waitLevel, seekTo, started: started.current, resumeAt })}</p>
            {waitLevel >= 3 && (
              <button type="button" className="am-btn cx-btn-glass" onClick={retry}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" /> Tentar de novo
              </button>
            )}
          </div>
        </div>
      )}
      {error && (
        <div className="cx-player__center">
          <div className="cx-player__loading" role="alert">
            <p className="rounded-[10px] bg-black/70 px-4 py-3 text-white">{error}</p>
            <button type="button" className="am-btn cx-btn-glass" onClick={retry}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" /> Tentar de novo
            </button>
          </div>
        </div>
      )}

      <div className="cx-player__top">
        <button type="button" className="cx-player__btn" aria-label="Voltar" onClick={goBack}>
          <ArrowLeft className="h-6 w-6" aria-hidden="true" />
        </button>
        <div className="min-w-0">
          <p className="m-0 truncate font-display text-[22px] font-medium text-white">{title}</p>
          {sub && <p className="m-0 truncate text-[14px] text-white/70">{sub}</p>}
        </div>
        {!direct && <span className="cx-player__badge">Convertendo</span>}
        <PlayerActions item={item} />
      </div>

      {countdown !== null && next && (
        <div className="cx-next">
          <p className="cx-marquee cx-marquee--light m-0">
            <span>Próximo em {countdown}</span>
          </p>
          <p className="m-0 text-[17px] font-semibold text-white">
            {episodeLabel(next)} · {next.Name}
          </p>
          <div className="flex gap-2">
            <button type="button" className="am-btn cx-btn-light" onClick={goNext}>
              <Play className="h-4 w-4 fill-current" aria-hidden="true" /> Assistir agora
            </button>
            <button type="button" className="am-btn cx-btn-glass" onClick={() => setCountdown(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="cx-player__bottom">
        <div className="cx-player__seek">
          <span className="font-mono text-[12px] tabular-nums text-white/80">{clock(shown)}</span>
          <input
            type="range"
            className="am-range cx-range"
            min={0}
            max={total || 1}
            step={1}
            value={shown}
            aria-label="Posição"
            aria-valuetext={`${clock(shown)} de ${clock(total)}`}
            style={{ '--pct': `${pct}%`, '--buf': `${Math.max(buf, pct)}%` } as CSSProperties}
            onChange={(e) => setDrag(Number(e.target.value))}
            onPointerUp={() => {
              if (drag !== null) seek(drag)
              setDrag(null)
            }}
            onKeyUp={() => {
              if (drag !== null) seek(drag)
              setDrag(null)
            }}
          />
          <span className="font-mono text-[12px] tabular-nums text-white/80">-{clock(Math.max(0, total - shown))}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button type="button" className="cx-player__btn cx-player__btn--big" aria-label={playing ? 'Pausar' : 'Tocar'} onClick={toggle}>
              {playing ? <Pause className="h-7 w-7 fill-current" aria-hidden="true" /> : <Play className="h-7 w-7 fill-current" aria-hidden="true" />}
            </button>
            <button type="button" className="cx-player__btn" aria-label="Voltar 10 segundos" onClick={() => seek(time - 10)}>
              <RotateCcw className="h-5 w-5" aria-hidden="true" />
            </button>
            <button type="button" className="cx-player__btn" aria-label="Avançar 10 segundos" onClick={() => seek(time + 10)}>
              <RotateCw className="h-5 w-5" aria-hidden="true" />
            </button>
            <button type="button" className="cx-player__btn" aria-label={muted ? 'Ligar som' : 'Silenciar'} onClick={() => setMuted((m) => !m)}>
              {muted || volume === 0 ? <VolumeX className="h-5 w-5" aria-hidden="true" /> : <Volume2 className="h-5 w-5" aria-hidden="true" />}
            </button>
            <input
              type="range"
              className="am-range cx-range w-24 max-sm:hidden"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              aria-label="Volume"
              style={{ '--pct': `${(muted ? 0 : volume) * 100}%`, '--buf': `${(muted ? 0 : volume) * 100}%` } as CSSProperties}
              onChange={(e) => {
                setMuted(false)
                setVolume(Number(e.target.value))
              }}
            />
          </div>
          <div className="flex items-center gap-1">
            {next && (
              <button type="button" className="cx-player__btn cx-player__btn--text" onClick={goNext} title="Próximo episódio (N)">
                <SkipForward className="h-5 w-5" aria-hidden="true" /> <span className="max-sm:hidden">Próximo</span>
              </button>
            )}
            <CastButton
              item={item}
              className="cx-player__btn"
              from={() => (video.current ? offset + video.current.currentTime : resumeAt)}
              onStarted={() => {
                video.current?.pause()
                navigate(`/cinema/titulo/${item.SeriesId ?? item.Id}`)
              }}
            />
            <button type="button" className="cx-player__btn" aria-label={full ? 'Sair da tela cheia' : 'Tela cheia'} onClick={toggleFull}>
              {full ? <Minimize className="h-5 w-5" aria-hidden="true" /> : <Maximize className="h-5 w-5" aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Ações do título no topo do player: marcar visto e baixar o original. */
function PlayerActions({ item }: { item: Item }) {
  const qc = useQueryClient()
  const [seen, setSeen] = useState(!!item.UserData?.Played)
  const toggle = async () => {
    const next = !seen
    setSeen(next)
    try {
      await setPlayed(item.Id, next)
      // não recarrega o item do player (trocaria o vídeo no meio)
      void qc.invalidateQueries({ queryKey: ['cinema'], predicate: (q) => q.queryKey[1] !== 'play' })
    } catch {
      setSeen(!next)
    }
  }
  return (
    <div className="ml-auto flex flex-none items-center gap-1">
      <button type="button" className={`cx-player__btn ${seen ? 'is-on' : ''}`} aria-pressed={seen} title={seen ? 'Assistido' : 'Marcar como assistido'} aria-label={seen ? 'Marcar como não assistido' : 'Marcar como assistido'} onClick={() => void toggle()}>
        <Check className="h-6 w-6" aria-hidden="true" />
      </button>
      <a href={downloadUrl(item.Id)} download className="cx-player__btn" title="Baixar" aria-label="Baixar">
        <Download className="h-6 w-6" aria-hidden="true" />
      </a>
    </div>
  )
}
