import { useLayoutEffect, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { ShellNavItem } from './Shell'
import './dock.css'

// A cápsula do rodapé no celular: as abas do app e, quando algo toca, o player
// em cima delas, na mesma moldura. Mora na raiz do App e não some ao trocar de
// página: é isso que deixa o marcador deslizar de uma aba pra outra. O Shell
// publica as abas; o MiniPlayer entra pelo `slot` (portal). No desktop a
// cápsula não existe (display: contents) e o player é a barra de sempre.

interface Tabs {
  title: string
  items: ShellNavItem[]
}

let tabs: Tabs | null = null
let slot: HTMLElement | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach((fn) => fn())
const subscribe = (fn: () => void) => {
  subs.add(fn)
  return () => void subs.delete(fn)
}
const setSlot = (el: HTMLElement | null) => {
  slot = el
  emit()
}
const same = (a: Tabs | null, b: Tabs | null) =>
  a === b || (!!a && !!b && a.title === b.title && a.items.length === b.items.length && a.items.every((x, i) => x.to === b.items[i].to && x.label === b.items[i].label && x.active === b.items[i].active))

/** Onde o player se encaixa. */
export const useDockSlot = () => useSyncExternalStore(subscribe, () => slot, () => null)

/** O Shell da página atual diz quais são as abas. */
export function usePublishTabs(title: string, items: ShellNavItem[] | undefined) {
  useLayoutEffect(() => {
    const next = items ? { title, items } : null
    if (same(tabs, next)) return
    tabs = next
    emit()
  })
  useLayoutEffect(
    () => () => {
      tabs = null
      emit()
    },
    [],
  )
}

export function Dock() {
  const current = useSyncExternalStore(subscribe, () => tabs, () => null)
  const has = !!current
  // reserva o espaço no fim da página (dock.css)
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('has-tabs', has)
  }, [has])
  return (
    <div className={`dock ${has ? 'has-tabs' : ''}`}>
      <div className="dock__player">
        <div ref={setSlot} className="dock__slot" />
      </div>
      {current && <TabBar key={current.title} {...current} />}
    </div>
  )
}

function TabBar({ title, items }: Tabs) {
  const { pathname } = useLocation()
  // página fora das abas (um vídeo aberto, um atalho do início): a primeira, de onde se chega nela
  const index = Math.max(0, items.findIndex((t) => t.active))
  const [at, setAt] = useState({ index, dir: '' })
  if (at.index !== index) setAt({ index, dir: index > at.index ? 'right' : 'left' })
  return (
    <nav aria-label={title} className="dock__tabs" style={{ '--i': index, '--n': items.length } as CSSProperties}>
      <span className="dock__mark" data-dir={at.dir} aria-hidden="true" />
      <ul>
        {items.map(({ to, label, icon: Icon, active }, i) => (
          <li key={to}>
            <Link
              to={to}
              // com o mouse, puxar o player pra cima não pode virar "arrastar o link"
              draggable={false}
              aria-current={active ? 'page' : undefined}
              className={i === index ? 'is-on' : ''}
              // tocar na aba em que já se está volta pro topo, como nos apps
              onClick={() => pathname === to && window.scrollTo({ top: 0, behavior: 'smooth' })}
            >
              {Icon && <Icon aria-hidden="true" />}
              <span>{label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
