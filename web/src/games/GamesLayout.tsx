import { Gamepad2, Heart, House, Joystick, Library, Monitor, Settings2, type LucideIcon } from 'lucide-react'
import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Shell } from '../components/Shell'
import { useArk } from '../lib/useArk'
import { saveLastApp } from '../lib/accounts'
import { useDesktop } from '../lib/desktop'
import '@fontsource/press-start-2p/latin-400.css'
import './games.css'
import { getSession, subscribeSession } from './api'
import { GamesHost } from './manage'

export function useGamesSession() {
  return useSyncExternalStore(subscribeSession, getSession, () => null)
}

// `primary`: também é aba no celular; o resto vira atalho no início
const NAV: Array<{ to: string; label: string; icon: LucideIcon; primary?: boolean; match: (p: string) => boolean }> = [
  { to: '/games/jogos', label: 'Jogos', icon: Gamepad2, primary: true, match: (p) => p.startsWith('/games/jogo') },
  { to: '/games/consoles', label: 'Consoles', icon: Joystick, primary: true, match: (p) => p.startsWith('/games/console') },
  { to: '/games/colecoes', label: 'Coleções', icon: Library, primary: true, match: (p) => p.startsWith('/games/colec') },
  { to: '/games/favoritos', label: 'Favoritos', icon: Heart, primary: true, match: (p) => p.startsWith('/games/favoritos') },
  { to: '/games/gerenciar', label: 'Gerenciar', icon: Settings2, match: (p) => p.startsWith('/games/gerenciar') },
  { to: '/games/pc', label: 'Este PC', icon: Monitor, match: (p) => p.startsWith('/games/pc') },
]

export function GamesLayout({ children, title }: { children: ReactNode; title: string }) {
  const session = useGamesSession()
  // no arkflix-server a administração é a tela da conta (avatar): sem aba própria
  const isArk = useArk().isArk
  const desktop = useDesktop()
  const { pathname, search } = useLocation()

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [pathname])

  useEffect(() => {
    if (session) saveLastApp('games')
  }, [session])

  if (!session) return <Navigate to={`/?next=${encodeURIComponent(pathname + search)}`} replace />

  const nav = NAV.filter(({ to }) => !(isArk && to === '/games/gerenciar') && (desktop || to !== '/games/pc')).map(({ match, ...item }) => ({ ...item, active: match(pathname) }))
  return (
    <Shell
      wide
      app={{
        title: 'Arkflix Games',
        pageTitle: `${title} · Arkflix Games`,
        homeTo: '/games/',
        tabs: [{ to: '/games/', label: 'Início', icon: House, active: /^\/games\/?$/.test(pathname) }, ...nav.filter((i) => i.primary)],
        icon: (
          <span className="ag-logo h-8 w-8" aria-hidden="true">
            <Gamepad2 className="h-4 w-4" />
          </span>
        ),
        nav,
      }}
    >
      <div className="ag pt-6 sm:pt-8 space-y-12">
        {children}
      </div>
      <GamesHost />
    </Shell>
  )
}

export function PageTitle({ kicker, title, children }: { kicker?: string; title: string; children?: ReactNode }) {
  // no celular o topo já mostra o nome da seção: aqui fica só pro leitor de tela
  const inHeader = NAV.some((n) => n.label === title)
  return (
    <header className={`flex flex-wrap items-end justify-between gap-4 ${inHeader && !children ? 'max-md:sr-only' : ''}`}>
      <div className={`space-y-2 ${inHeader ? 'max-md:sr-only' : ''}`}>
        {kicker && <p className="ag-pixel ag-kicker m-0">{kicker}</p>}
        <h1 className="font-display text-[40px] sm:text-[48px] font-medium leading-[1.05] tracking-tight m-0">{title}</h1>
      </div>
      {children}
    </header>
  )
}
