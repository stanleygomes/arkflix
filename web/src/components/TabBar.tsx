import { Ellipsis, Search, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import './tabbar.css'

export interface TabItem {
  to: string
  label: string
  /** nome curto na barra (ex.: "Ouvir agora" vira "Início") */
  short?: string
  icon?: LucideIcon
  /** fica na barra quando não cabe tudo; o resto vai pro "Mais" */
  primary?: boolean
  active?: boolean
}

const MAX = 5

/** Quais abas ficam na barra e quais vão pro "Mais". */
export function splitTabs(items: TabItem[]): { shown: TabItem[]; more: TabItem[] } {
  if (items.length <= MAX) return { shown: items, more: [] }
  const primary = items.filter((i) => i.primary).slice(0, MAX - 1)
  const shown = primary.length ? primary : items.slice(0, MAX - 1)
  return { shown, more: items.filter((i) => !shown.includes(i)) }
}

/**
 * Barra de abas flutuante do celular, no jeito do iOS: pílula de vidro com as
 * abas e um círculo à parte com a busca. Some ao rolar pra baixo e volta ao
 * rolar pra cima. No computador não aparece (as abas ficam no topo).
 */
export function TabBar({ items, label, onSearch }: { items: TabItem[]; label: string; onSearch: () => void }) {
  const { shown, more } = splitTabs(items)
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const moreActive = more.some((i) => i.active)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => setOpen(false), [pathname])

  // marca a página (o resto da UI sobe o mini player e a folga do rodapé)
  useEffect(() => {
    const html = document.documentElement
    html.classList.add('has-tabbar')
    let last = window.scrollY
    const onScroll = () => {
      const y = window.scrollY
      if (Math.abs(y - last) < 8) return
      html.classList.toggle('tabbar-away', y > last && y > 120)
      last = y
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      html.classList.remove('has-tabbar', 'tabbar-away')
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!panel.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="ark-tabbar" ref={panel}>
      {open && (
        <ul className="ark-tabbar__more" aria-label="Mais opções">
          {more.map((i) => (
            <li key={i.to}>
              <Link to={i.to} aria-current={i.active ? 'page' : undefined}>
                {i.icon && <i.icon aria-hidden="true" />}
                {i.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <nav className="ark-tabbar__pill" aria-label={label}>
        {shown.map((i) => (
          <Link key={i.to} to={i.to} className="ark-tab" aria-current={i.active ? 'page' : undefined}>
            {i.icon && <i.icon aria-hidden="true" />}
            <span>{i.short ?? i.label}</span>
          </Link>
        ))}
        {more.length > 0 && (
          <button type="button" className={`ark-tab ${moreActive ? 'is-active' : ''}`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            <Ellipsis aria-hidden="true" />
            <span>Mais</span>
          </button>
        )}
      </nav>
      <button type="button" className="ark-tabbar__search" aria-label="Pesquisar" onClick={onSearch}>
        <Search aria-hidden="true" />
      </button>
    </div>
  )
}
