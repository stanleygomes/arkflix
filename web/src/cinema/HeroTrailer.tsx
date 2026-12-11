import { Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

// Trailer de fundo do detalhe: entra mudo, com fade, depois de um instante, sem
// os controles do YouTube (IFrame API). Só a chave do vídeo é guardada.

interface YTPlayer {
  playVideo(): void
  pauseVideo(): void
  mute(): void
  unMute(): void
  destroy(): void
}
interface YTApi {
  Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer
}
declare global {
  interface Window {
    YT?: YTApi
    onYouTubeIframeAPIReady?: () => void
  }
}

const DELAY_MS = 1500
let apiLoading: Promise<YTApi> | null = null

function loadApi(): Promise<YTApi> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  apiLoading ??= new Promise<YTApi>((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      prev?.()
      resolve(window.YT!)
    }
    const s = document.createElement('script')
    s.src = 'https://www.youtube.com/iframe_api'
    s.async = true
    s.onerror = () => {
      apiLoading = null
      reject(new Error('YouTube indisponível'))
    }
    document.head.appendChild(s)
  })
  return apiLoading
}

/** `hold`: algo por cima pede silêncio (modal do trailer aberto). */
export function HeroTrailer({ videoKey, hold, onEnd }: { videoKey: string; hold: boolean; onEnd?: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const mount = useRef<HTMLDivElement>(null)
  const player = useRef<YTPlayer | null>(null)
  const [shown, setShown] = useState(false)
  const [muted, setMuted] = useState(true)
  const [userPaused, setUserPaused] = useState(false)
  const holdRef = useRef(hold)
  const userPausedRef = useRef(userPaused)
  holdRef.current = hold
  userPausedRef.current = userPaused

  useEffect(() => {
    let dead = false
    const stop = () => {
      dead = true
      player.current?.destroy()
      player.current = null
      setShown(false)
      onEnd?.()
    }
    const timer = window.setTimeout(() => {
      loadApi()
        .then((YT) => {
          if (dead || !mount.current) return
          const el = document.createElement('div')
          mount.current.appendChild(el)
          player.current = new YT.Player(el, {
            host: 'https://www.youtube-nocookie.com',
            videoId: videoKey,
            width: '100%',
            height: '100%',
            playerVars: { autoplay: 1, mute: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1, iv_load_policy: 3, modestbranding: 1, loop: 0 },
            events: {
              onReady: () => {
                if (!holdRef.current) player.current?.playVideo()
              },
              onStateChange: (e: { data: number }) => {
                if (e.data === 1) setShown(true) // PLAYING
                if (e.data === 0) stop() // ENDED
              },
              onError: stop,
            },
          })
        })
        .catch(() => undefined)
    }, DELAY_MS)
    const onVisibility = () => document.hidden && stop()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      dead = true
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      player.current?.destroy()
      player.current = null
    }
    // onEnd é estável o bastante: só a chave do vídeo reinicia
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoKey])

  // o modal do trailer (com som) pausa o de fundo
  useEffect(() => {
    const p = player.current
    if (!p || !shown) return
    if (hold) p.pauseVideo()
    else if (!userPaused) p.playVideo()
  }, [hold, shown, userPaused])

  // cobre o destaque inteiro, como object-fit: cover
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      el.style.setProperty('--cw', `${el.clientWidth}px`)
      el.style.setProperty('--ch', `${el.clientHeight}px`)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return (
    <>
      <div ref={box} className={`cx-bgtrailer ${shown ? 'is-on' : ''}`} aria-hidden="true">
        <div ref={mount} className="cx-bgtrailer__frame" />
      </div>
      {shown && (
        <div className="cx-bgtrailer__ctl">
          <button
            type="button"
            className="am-icon-btn cx-round"
            aria-label={muted ? 'Ligar o som do trailer' : 'Desligar o som do trailer'}
            aria-pressed={!muted}
            onClick={() => {
              if (muted) player.current?.unMute()
              else player.current?.mute()
              setMuted(!muted)
            }}
          >
            {muted ? <VolumeX className="h-[18px] w-[18px]" aria-hidden="true" /> : <Volume2 className="h-[18px] w-[18px]" aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="am-icon-btn cx-round"
            aria-label={userPaused ? 'Retomar o trailer' : 'Pausar o trailer'}
            aria-pressed={userPaused}
            onClick={() => setUserPaused(!userPaused)}
          >
            {userPaused ? <Play className="h-[18px] w-[18px]" aria-hidden="true" /> : <Pause className="h-[18px] w-[18px]" aria-hidden="true" />}
          </button>
        </div>
      )}
    </>
  )
}
