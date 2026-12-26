import { useQueryClient } from '@tanstack/react-query'
import { Check, Info, Play, Plus } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { backdropUrl, logoUrl, posterUrl, progressOf, runtime, type Item } from './api'
import { PlayLink } from './cast/PlayLink'
import { markFavorite } from './manage'
import { previewBox } from './details'

/** Espera antes de abrir: passar o mouse por cima, a caminho de outro lugar, não abre nada. */
const OPEN_MS = 350
/** Igual à transição de .cx-peek. */
const CLOSE_MS = 200

/** Abre e fecha a prévia da capa. Só com mouse e tela larga: no toque, a capa leva pro detalhe. */
export function usePosterPreview(item: Item) {
  const [phase, setPhase] = useState<'off' | 'open' | 'closing'>('off')
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const enabled = item.Type === 'Movie' || item.Type === 'Series'
  const close = () => {
    window.clearTimeout(timer.current)
    setPhase((p) => (p === 'off' ? p : 'closing'))
    timer.current = window.setTimeout(() => setPhase('off'), CLOSE_MS)
  }
  return {
    phase,
    close,
    // o painel é filho do card no React (portal): ir da capa pro painel não conta como sair
    onPointerEnter: (e: PointerEvent) => {
      if (!enabled || e.pointerType !== 'mouse' || !window.matchMedia('(min-width: 860px)').matches) return
      window.clearTimeout(timer.current)
      const src = backdropUrl(item, 960)
      if (src) new Image().src = src
      timer.current = window.setTimeout(() => setPhase('open'), OPEN_MS)
    },
    onPointerLeave: close,
  }
}

/** A capa cresce pros lados, vira a imagem larga e mostra o que dá pra fazer. Fica por cima das vizinhas, presa à página. */
export function PosterPreview({ item, anchor, closing, onClose }: { item: Item; anchor: RefObject<HTMLElement | null>; closing: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const el = useRef<HTMLDivElement>(null)
  const [grown, setGrown] = useState(false)
  const [wideReady, setWideReady] = useState(false)
  const [box] = useState(() => {
    const r = anchor.current!.getBoundingClientRect()
    const page = { left: r.left + window.scrollX, top: r.top + window.scrollY, width: r.width, height: r.height }
    return { from: page, to: previewBox(page, document.documentElement.clientWidth) }
  })
  useLayoutEffect(() => {
    void el.current?.offsetWidth // fixa o tamanho da capa como ponto de partida da transição
    setGrown(true)
  }, [])

  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current()
    // a página rola junto com o painel; a fileira rolando de lado tiraria a capa de baixo dele
    const onScroll = (e: Event) => e.target !== document && closeRef.current()
    const onResize = () => closeRef.current()
    window.addEventListener('keydown', onKey)
    document.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  const open = grown && !closing
  const wide = backdropUrl(item, 960)
  const poster = posterUrl(item, 360)
  const logo = logoUrl(item, 400)
  const fav = !!item.UserData?.IsFavorite
  const detail = `/cinema/titulo/${item.Id}`
  const facts = [item.ProductionYear, item.OfficialRating, item.Type === 'Movie' && runtime(item.RunTimeTicks), item.Genres?.[0]].filter(Boolean)
  const style: CSSProperties = open ? box.to : box.from
  return createPortal(
    <div ref={el} className={`cx-peek ${open ? 'is-open' : ''}`} style={style} role="group" aria-label={`Prévia de ${item.Name}`}>
      {poster && <img src={poster} alt="" className="cx-peek__img" />}
      {wide && <img src={wide} alt="" className={`cx-peek__img cx-peek__wide ${wideReady ? 'is-in' : ''}`} onLoad={() => setWideReady(true)} />}
      {/* o resto do painel também leva pro detalhe; no teclado, os botões já dão conta */}
      <Link to={detail} className="cx-peek__link" tabIndex={-1} aria-hidden="true" />
      <div className="cx-peek__body" style={{ width: box.to.width }}>
        {logo ? <img src={logo} alt={item.Name} className="cx-peek__logo" /> : <p className="cx-peek__name">{item.Name}</p>}
        <div className="flex items-center gap-2">
          {item.Type === 'Movie' ? (
            <PlayLink id={item.Id} className="am-btn cx-btn-light no-underline">
              <Play className="h-4 w-4 fill-current" aria-hidden="true" /> {progressOf(item) ? 'Continuar' : 'Assistir'}
            </PlayLink>
          ) : (
            <Link to={detail} className="am-btn cx-btn-light no-underline">
              <Play className="h-4 w-4 fill-current" aria-hidden="true" /> Ver episódios
            </Link>
          )}
          <button
            type="button"
            className="am-icon-btn cx-round"
            aria-label="Minha lista"
            aria-pressed={fav}
            title={fav ? 'Tirar da minha lista' : 'Pôr na minha lista'}
            onClick={() => void markFavorite(qc, [item], !fav)}
          >
            {fav ? <Check className="h-5 w-5" aria-hidden="true" /> : <Plus className="h-5 w-5" aria-hidden="true" />}
          </button>
          {item.Type === 'Movie' && (
            <Link to={detail} className="am-icon-btn cx-round" aria-label="Detalhes" title="Detalhes">
              <Info className="h-5 w-5" aria-hidden="true" />
            </Link>
          )}
        </div>
        {facts.length > 0 && <p className="cx-peek__facts">{facts.join(' · ')}</p>}
      </div>
    </div>,
    document.body,
  )
}
