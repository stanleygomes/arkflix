import { Check, Clapperboard, Play, X } from 'lucide-react'
import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { SketchArrow } from '../components/Sketch'
import { episodeLabel, personUrl, posterUrl, progressOf, thumbUrl, type Item, type Person } from './api'

// ---------- imagem com fade ----------

export function Img({ src, alt = '', className = '', eager = false }: { src: string | null; alt?: string; className?: string; eager?: boolean }) {
  const [state, setState] = useState<'load' | 'ok' | 'fail'>(src ? 'load' : 'fail')
  useEffect(() => setState(src ? 'load' : 'fail'), [src])
  return (
    <span className={`cx-img ${state === 'load' ? 'skel-shimmer' : ''} ${className}`}>
      {src && state !== 'fail' ? (
        <img src={src} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" draggable={false} onLoad={() => setState('ok')} onError={() => setState('fail')} className={state === 'ok' ? 'is-in' : ''} />
      ) : (
        <span className="cx-img__empty" aria-hidden="true">
          <Clapperboard className="h-1/4 w-1/4" />
        </span>
      )}
    </span>
  )
}

// ---------- canhoto de ingresso (metadado) ----------

export function Ticket({ children, tone = 'default' }: { children: ReactNode; tone?: 'default' | 'gold' | 'dark' }) {
  return <span className={`cx-ticket cx-ticket--${tone}`}>{children}</span>
}

export function Marquee({ children }: { children: ReactNode }) {
  return (
    <p className="cx-marquee m-0">
      <span>{children}</span>
    </p>
  )
}

/** Barra na base da capa (estilo Netflix): parcial = parou no meio; cheia = assistido. */
export function ProgressLine({ pct, done = false }: { pct: number; done?: boolean }) {
  if (done) {
    return (
      <span className="cx-progress cx-progress--done" aria-hidden="true">
        <span style={{ width: '100%' }} />
      </span>
    )
  }
  if (!pct || pct >= 99) return null
  return (
    <span className="cx-progress" aria-label={`${Math.round(pct)}% assistido`}>
      <span style={{ width: `${pct}%` }} />
    </span>
  )
}

// ---------- cards ----------

export function PosterCard({ item }: { item: Item }) {
  const sel = useSelection()
  const checked = !!sel?.selected.has(item.Id)
  const played = item.UserData?.Played
  const unplayed = item.UserData?.UnplayedItemCount
  const href = item.Type === 'Episode' ? `/cinema/titulo/${item.SeriesId}` : `/cinema/titulo/${item.Id}`
  return (
    <div className={`cx-card ${played ? 'cx-card--seen' : ''} ${checked ? 'is-checked' : ''} ${sel?.selecting ? 'is-selecting' : ''}`}>
      <Link
        to={href}
        className="cx-card__link"
        title={item.ProductionYear ? `${item.Name} (${item.ProductionYear})` : item.Name}
        onClick={(e) => {
          if (sel && (sel.selecting || e.ctrlKey || e.metaKey || e.shiftKey)) {
            e.preventDefault()
            sel.toggle(item.Id, e.shiftKey)
          }
        }}
      >
        <span className="relative block">
          <Img src={posterUrl(item, 360)} alt="" className="cx-poster" />
          {played ? (
            <span className="cx-flag cx-flag--seen" title="Assistido">
              <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
              <span className="sr-only">Assistido</span>
            </span>
          ) : unplayed ? (
            <span className="cx-flag" title={`${unplayed} não assistidos`}>
              {unplayed}
            </span>
          ) : null}
          {!posterUrl(item, 360) && <span className="cx-card__fallback">{item.Name}</span>}
          <ProgressLine pct={progressOf(item)} done={!!played} />
        </span>
        {/* como nos streamings: só a capa (a arte já traz o nome); o texto fica pro leitor de tela */}
        <span className="sr-only">
          {item.Name}
          {item.ProductionYear ? `, ${item.ProductionYear}` : ''}
        </span>
      </Link>
      {sel && (
        <label className="cx-card__check">
          <input type="checkbox" checked={checked} onChange={() => {}} onClick={(e) => sel.toggle(item.Id, e.shiftKey)} aria-label={`Marcar ${item.Name}`} />
        </label>
      )}
    </div>
  )
}

/** Card largo (continuar / próximo episódio): clica e já toca. */
export function WideCard({ item }: { item: Item }) {
  const isEp = item.Type === 'Episode'
  return (
    <Link to={`/cinema/assistir/${item.Id}`} className="cx-wide group">
      <span className="relative block">
        <Img src={thumbUrl(item, 640)} alt="" className="cx-wide__img" />
        <span className="cx-wide__play" aria-hidden="true">
          <Play className="fill-current" />
        </span>
        <ProgressLine pct={progressOf(item)} />
      </span>
      <span className="cx-card__title">{isEp ? item.SeriesName : item.Name}</span>
      <span className="cx-card__sub">{isEp ? `${episodeLabel(item)} · ${item.Name}` : item.ProductionYear}</span>
    </Link>
  )
}

export function PersonCard({ person }: { person: Person }) {
  return (
    <div className="cx-person">
      <Img src={personUrl(person)} alt="" className="cx-person__img" />
      <span className="cx-card__title text-center">{person.Name}</span>
      {person.Role && <span className="cx-card__sub text-center">{person.Role}</span>}
    </div>
  )
}

export function Row({ title, kicker, href, children }: { title: string; kicker?: string; href?: string; children: ReactNode }) {
  return (
    <section className="am-shelf">
      <header className="flex items-end justify-between gap-4">
        <div className="space-y-1">
          {kicker && <Marquee>{kicker}</Marquee>}
          <h2 className="font-display text-[26px] font-medium tracking-tight m-0">{title}</h2>
        </div>
        {href && (
          <Link to={href} className="am-link shrink-0 inline-flex items-center">
            Ver tudo
            <SketchArrow />
          </Link>
        )}
      </header>
      <div className="am-shelf__track cx-row">{children}</div>
    </section>
  )
}

export function Grid({ children }: { children: ReactNode }) {
  return <div className="cx-grid">{children}</div>
}

export function GridSkeleton({ count = 12 }: { count?: number }) {
  return (
    <div className="cx-grid" aria-busy="true">
      <span className="sr-only" role="status">
        Carregando…
      </span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} aria-hidden="true">
          <span className="skel-shimmer block aspect-[2/3] w-full rounded-[8px]" />
          <span className="skel-shimmer mt-2.5 block h-3.5 w-3/4 rounded" />
        </div>
      ))}
    </div>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="cx-empty">
      <Marquee>{title}</Marquee>
      {children && <p className="mt-3 text-sm text-soft m-0">{children}</p>}
    </div>
  )
}

export function ErrorBox({ error }: { error: unknown }) {
  return (
    <div role="alert" className="rounded-[10px] border border-[var(--error-border)] bg-[var(--error-bg)] p-4 text-sm text-[var(--error-text)]">
      {error instanceof Error ? error.message : 'Algo deu errado.'}
    </div>
  )
}

// ---------- modal ----------

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    box.current?.querySelector<HTMLElement>('input, textarea, select, button:not([data-close])')?.focus()
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      prev?.focus?.()
    }
  }, [onClose])
  return (
    <div className="am-modal" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={title} className={`am-modal__box cx-window ${wide ? 'am-modal__box--wide' : ''}`}>
        <header className="flex items-center justify-between gap-3">
          <h2 className="font-display text-[24px] font-medium tracking-tight m-0">{title}</h2>
          <button type="button" data-close onClick={onClose} className="am-icon-btn text-soft" aria-label="Fechar">
            <X className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}

// ---------- aviso ----------

let toastState: { id: number; text: string; error: boolean } | null = null
let seq = 0
let timer: number | undefined
const toastListeners = new Set<() => void>()

export function toast(text: string, error = false) {
  toastState = { id: ++seq, text, error }
  toastListeners.forEach((fn) => fn())
  window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    toastState = null
    toastListeners.forEach((fn) => fn())
  }, error ? 5000 : 3000)
}

export function Toaster() {
  const t = useSyncExternalStore(
    (fn) => {
      toastListeners.add(fn)
      return () => {
        toastListeners.delete(fn)
      }
    },
    () => toastState,
    () => null,
  )
  if (!t) return null
  return (
    <div key={t.id} role={t.error ? 'alert' : 'status'} className={`am-toast ${t.error ? 'is-error' : ''}`}>
      {t.error ? <X className="h-4 w-4" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
      {t.text}
    </div>
  )
}

// ---------- seleção múltipla ----------

interface SelectionApi {
  selected: ReadonlySet<string>
  selecting: boolean
  toggle: (id: string, range?: boolean) => void
}

const SelectionContext = createContext<SelectionApi | null>(null)
export const useSelection = () => useContext(SelectionContext)

export function ItemSelection({ items, children, bar }: { items: Item[]; children: ReactNode; bar: (picked: Item[], clear: () => void, all: () => void) => ReactNode }) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const anchor = useRef<string | null>(null)
  const key = items.map((i) => i.Id).join(',')
  useEffect(() => {
    const ids = new Set(key.split(','))
    setSelected((prev) => new Set([...prev].filter((id) => ids.has(id))))
  }, [key])
  useEffect(() => {
    if (!selected.size) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSelected(new Set())
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected.size])
  const api = useMemo<SelectionApi>(
    () => ({
      selected,
      selecting: selected.size > 0,
      toggle: (id, range = false) => {
        setSelected((prev) => {
          const next = new Set(prev)
          const ids = items.map((i) => i.Id)
          if (range && anchor.current) {
            const [a, b] = [ids.indexOf(anchor.current), ids.indexOf(id)].sort((x, y) => x - y)
            for (let i = a; i <= b; i++) if (i >= 0) next.add(ids[i])
          } else if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
        if (!range) anchor.current = id
      },
    }),
    [selected, items],
  )
  const picked = items.filter((i) => selected.has(i.Id))
  return (
    <SelectionContext.Provider value={api}>
      {children}
      {picked.length > 0 &&
        bar(
          picked,
          () => setSelected(new Set()),
          () => setSelected(new Set(items.map((i) => i.Id))),
        )}
    </SelectionContext.Provider>
  )
}
