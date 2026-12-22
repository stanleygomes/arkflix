import { Check, Gamepad2, X } from 'lucide-react'
import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useRadioGroup } from '../lib/useRadioGroup'
import { assetUrl, releaseYear, STATUS_LABEL, type Collection, type Platform, type Rom } from './api'

// ---------- cor por console (detalhe 8-bit, nunca texto longo) ----------

const CONSOLE_COLOR: Record<string, string> = {
  nes: '#E4352B',
  famicom: '#E4352B',
  snes: '#7E5BC2',
  n64: '#1E9E5A',
  gb: '#8BAC0F',
  gbc: '#8E44AD',
  gba: '#5B3FD0',
  nds: '#5F574F',
  genesis: '#1D2B53',
  megadrive: '#1D2B53',
  psx: '#83769C',
  ps2: '#1F5FAF',
  psp: '#29ADFF',
  arcade: '#F7B500',
}

export function consoleColor(slug: string | undefined): string {
  return (slug && CONSOLE_COLOR[slug]) || '#AB5236'
}

export function ConsoleTag({ slug, name }: { slug: string; name: string }) {
  return (
    <span className="ag-tag" style={{ '--ag-c': consoleColor(slug) } as React.CSSProperties}>
      <i aria-hidden="true" />
      {name}
    </span>
  )
}

// ---------- capa (caixa do jogo) ----------

export function BoxArt({ rom, large = false, className = '' }: { rom: Pick<Rom, 'path_cover_small' | 'path_cover_large' | 'name'>; large?: boolean; className?: string }) {
  const src = assetUrl(large ? rom.path_cover_large || rom.path_cover_small : rom.path_cover_small)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <span className={`ag-box ${loaded ? '' : 'skel-shimmer'} ${className}`}>
      {src && !failed ? (
        <>
          <img src={src} alt="" aria-hidden="true" className="ag-box__fill" loading="lazy" decoding="async" />
          <img
            src={src}
            alt={`Capa de ${rom.name}`}
            loading={large ? 'eager' : 'lazy'}
            decoding="async"
            draggable={false}
            onLoad={() => setLoaded(true)}
            onError={() => {
              setFailed(true)
              setLoaded(true)
            }}
            className={`ag-box__img ${loaded ? 'is-in' : ''}`}
          />
        </>
      ) : (
        <span className="ag-box__empty" aria-hidden="true">
          <Gamepad2 className="h-1/3 w-1/3" />
          <span>NO COVER</span>
        </span>
      )}
    </span>
  )
}

// ---------- corações (nota 0–10 = 5 corações, meio coração = 1) ----------

const HEART = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...']

function PixelHeart({ fill }: { fill: 0 | 1 | 2 }) {
  const id = useMemo(() => `h${Math.random().toString(36).slice(2, 8)}`, [])
  const rects = HEART.flatMap((row, y) => [...row].map((c, x) => (c === 'X' ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" /> : null)))
  return (
    <svg viewBox="0 0 7 6" className="ag-heart" shapeRendering="crispEdges" aria-hidden="true">
      <defs>
        <clipPath id={id}>
          <rect x="0" y="0" width={fill === 2 ? 7 : fill === 1 ? 3.5 : 0} height="6" />
        </clipPath>
      </defs>
      <g className="ag-heart__empty">{rects}</g>
      <g className="ag-heart__full" clipPath={`url(#${id})`}>
        {rects}
      </g>
    </svg>
  )
}

export function Hearts({ value, onChange, label }: { value: number; onChange?: (v: number) => void; label: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const shown = hover ?? value
  // meio coração = 1: dez rádios, uma parada no Tab e setas
  const radio = useRadioGroup(10, value - 1, (i) => onChange?.(i + 1))
  if (!onChange) {
    return (
      <span className="ag-hearts" role="img" aria-label={`${label}: ${value / 2} de 5`}>
        {[0, 1, 2, 3, 4].map((i) => (
          <PixelHeart key={i} fill={shown >= (i + 1) * 2 ? 2 : shown === i * 2 + 1 ? 1 : 0} />
        ))}
      </span>
    )
  }
  return (
    <div className="ag-hearts" role="radiogroup" aria-label={label} onMouseLeave={() => setHover(null)}>
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className="ag-hearts__cell">
          <PixelHeart fill={shown >= (i + 1) * 2 ? 2 : shown === i * 2 + 1 ? 1 : 0} />
          {[i * 2 + 1, i * 2 + 2].map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={value === v}
              aria-label={`${v / 2} de 5`}
              {...radio(v - 1)}
              className={v % 2 ? 'is-left' : 'is-right'}
              onMouseEnter={() => setHover(v)}
              onFocus={() => setHover(v)}
              onBlur={() => setHover(null)}
              onClick={() => onChange(value === v ? 0 : v)}
            />
          ))}
        </span>
      ))}
    </div>
  )
}

// ---------- barra de vida (progresso 0–100, dificuldade 0–10) ----------

export function LifeBar({
  value,
  max,
  onChange,
  label,
  tone = 'green',
}: {
  value: number
  max: number
  onChange?: (v: number) => void
  label: string
  tone?: 'green' | 'red'
}) {
  const steps = 10
  const filled = Math.round((value / max) * steps)
  const at = (i: number) => Math.round(((i + 1) / steps) * max)
  const radio = useRadioGroup(steps, filled - 1, (i) => onChange?.(at(i)))
  return (
    <div className={`ag-life ag-life--${tone}`} role={onChange ? 'radiogroup' : 'img'} aria-label={`${label}: ${value} de ${max}`}>
      {Array.from({ length: steps }, (_, i) =>
        onChange ? (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={filled === i + 1}
            aria-label={`${at(i)}`}
            {...radio(i)}
            className={i < filled ? 'is-on' : ''}
            onClick={() => onChange(filled === i + 1 ? 0 : at(i))}
          />
        ) : (
          <i key={i} className={i < filled ? 'is-on' : ''} />
        ),
      )}
    </div>
  )
}

// ---------- placar estilo arcade ----------

export function Score({ label, value, pad = 3 }: { label: string; value: number | string; pad?: number }) {
  const v = typeof value === 'number' ? String(value).padStart(pad, '0') : value
  return (
    <div className="ag-score">
      <span className="ag-score__label">{label}</span>
      <span className="ag-score__value">{v}</span>
    </div>
  )
}

export function StatusBadge({ rom }: { rom: Rom }) {
  const u = rom.rom_user
  if (u.status) return <span className={`ag-badge ag-badge--${u.status}`}>{STATUS_LABEL[u.status]}</span>
  if (u.now_playing) return <span className="ag-badge ag-badge--incomplete">Jogando</span>
  if (u.backlogged) return <span className="ag-badge">Na fila</span>
  return null
}

// ---------- cards ----------

export function GameCard({ rom, showPlatform = true }: { rom: Rom; showPlatform?: boolean }) {
  const sel = useSelection()
  const checked = !!sel?.selected.has(rom.id)
  const year = releaseYear(rom)
  return (
    <div className={`ag-card ${checked ? 'is-checked' : ''} ${sel?.selecting ? 'is-selecting' : ''}`}>
      <Link
        to={`/games/jogo/${rom.id}`}
        className="ag-card__link"
        onClick={(e) => {
          if (sel && (sel.selecting || e.ctrlKey || e.metaKey || e.shiftKey)) {
            e.preventDefault()
            sel.toggle(rom.id, e.shiftKey)
          }
        }}
      >
        <span className="relative block">
          <BoxArt rom={rom} className="ag-card__art" />
          <span className="ag-card__badges">
            <StatusBadge rom={rom} />
          </span>
        </span>
        <span className="ag-card__title">{rom.name}</span>
        <span className="ag-card__sub">
          {showPlatform ? rom.platform_display_name : ''}
          {showPlatform && year ? ' · ' : ''}
          {year ?? ''}
        </span>
      </Link>
      {sel && (
        <label className="ag-card__check">
          <input type="checkbox" checked={checked} onChange={() => {}} onClick={(e) => sel.toggle(rom.id, e.shiftKey)} aria-label={`Marcar ${rom.name}`} />
        </label>
      )}
    </div>
  )
}

export function PlatformCard({ platform }: { platform: Platform }) {
  const color = consoleColor(platform.slug)
  const photo = assetUrl(platform.logo_path)
  return (
    <Link to={`/games/console/${platform.id}`} className="ag-console" style={{ '--ag-c': color } as React.CSSProperties}>
      {photo ? (
        <span className="ag-console__cart ag-console__cart--photo" aria-hidden="true">
          <img src={photo} alt="" loading="lazy" />
        </span>
      ) : (
        <span className="ag-console__cart" aria-hidden="true">
          <span className="ag-console__label">
            {platform.url_logo ? <img src={platform.url_logo} alt="" loading="lazy" /> : <Gamepad2 className="h-8 w-8" />}
          </span>
        </span>
      )}
      <span className="ag-console__name">{platform.custom_name || platform.display_name}</span>
      <span className="ag-console__count">{String(platform.rom_count).padStart(2, '0')} jogos</span>
    </Link>
  )
}

export function CollectionCard({ c, to }: { c: Collection; to: string }) {
  const covers = (c.path_covers_small ?? []).slice(0, 4)
  return (
    <Link to={to} className="am-card group">
      <span className={`ag-stack ${covers.length >= 4 ? 'is-grid' : ''}`}>
        {covers.length ? (
          covers.map((p, i) => <img key={i} src={assetUrl(p) ?? ''} alt="" loading="lazy" />)
        ) : (
          <span className="ag-box__empty">
            <Gamepad2 className="h-1/3 w-1/3" />
          </span>
        )}
      </span>
      <span className="am-card__title">{c.is_favorite ? '♥ Favoritos' : c.name}</span>
      <span className="am-card__sub">
        {c.rom_count ?? c.rom_ids?.length ?? 0} jogos{c.is_public ? ' · pública' : ''}
      </span>
    </Link>
  )
}

export function GameGrid({ children }: { children: ReactNode }) {
  return <div className="ag-grid">{children}</div>
}

export function GridSkeleton({ count = 10 }: { count?: number }) {
  return (
    <div className="ag-grid" aria-busy="true">
      <span className="sr-only" role="status">
        Carregando…
      </span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} aria-hidden="true">
          <span className="skel-shimmer block aspect-[3/4] w-full rounded-[8px]" />
          <span className="skel-shimmer mt-2.5 block h-3.5 w-3/4 rounded" />
        </div>
      ))}
    </div>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="ag-empty">
      <p className="ag-pixel m-0">{title}</p>
      {children && <p className="mt-2 text-sm text-soft m-0">{children}</p>}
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

// ---------- modal (janela estilo RPG) ----------

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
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
      <div ref={box} role="dialog" aria-modal="true" aria-label={title} className="am-modal__box ag-window">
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
let toastSeq = 0
let toastTimer: number | undefined
const toastListeners = new Set<() => void>()

export function toast(text: string, error = false) {
  toastState = { id: ++toastSeq, text, error }
  toastListeners.forEach((fn) => fn())
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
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
    <div key={t.id} role={t.error ? 'alert' : 'status'} className={`am-toast ag-toast ${t.error ? 'is-error' : ''}`}>
      {t.error ? <X className="h-4 w-4" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
      {t.text}
    </div>
  )
}

// ---------- seleção múltipla ----------

interface SelectionApi {
  selected: ReadonlySet<number>
  selecting: boolean
  toggle: (id: number, range?: boolean) => void
}

const SelectionContext = createContext<SelectionApi | null>(null)

export function useSelection() {
  return useContext(SelectionContext)
}

/** Grade com caixinhas: Shift = intervalo, Ctrl/⌘ no clique também marca. `bar` recebe os marcados. */
export function GameSelection({
  roms,
  children,
  bar,
}: {
  roms: Rom[]
  children: ReactNode
  bar: (picked: Rom[], clear: () => void, all: () => void) => ReactNode
}) {
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const anchor = useRef<number | null>(null)
  const key = roms.map((r) => r.id).join(',')
  useEffect(() => {
    setSelected((prev) => new Set([...prev].filter((id) => key.split(',').includes(String(id)))))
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
          const ids = roms.map((r) => r.id)
          if (range && anchor.current !== null) {
            const [a, b] = [ids.indexOf(anchor.current), ids.indexOf(id)].sort((x, y) => x - y)
            for (let i = a; i <= b; i++) if (i >= 0) next.add(ids[i])
          } else if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
        if (!range) anchor.current = id
      },
    }),
    [selected, roms],
  )
  const picked = roms.filter((r) => selected.has(r.id))
  return (
    <SelectionContext.Provider value={api}>
      {children}
      {picked.length > 0 &&
        bar(
          picked,
          () => setSelected(new Set()),
          () => setSelected(new Set(roms.map((r) => r.id))),
        )}
    </SelectionContext.Provider>
  )
}
