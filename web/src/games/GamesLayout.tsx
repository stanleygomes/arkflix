import { useQueryClient } from '@tanstack/react-query'
import { Gamepad2, LogOut } from 'lucide-react'
import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Shell } from '../components/Shell'
import '@fontsource/press-start-2p/latin-400.css'
import './games.css'
import { getSession, logout, subscribeSession } from './api'
import { GamesHost } from './manage'

export function useGamesSession() {
  return useSyncExternalStore(subscribeSession, getSession, () => null)
}

const NAV: Array<{ to: string; label: string; match: (p: string) => boolean }> = [
  { to: '/games/', label: 'Início', match: (p) => p === '/games/' || p === '/games' },
  { to: '/games/jogos', label: 'Jogos', match: (p) => p.startsWith('/games/jogo') },
  { to: '/games/consoles', label: 'Consoles', match: (p) => p.startsWith('/games/console') },
  { to: '/games/colecoes', label: 'Coleções', match: (p) => p.startsWith('/games/colec') },
  { to: '/games/favoritos', label: 'Favoritos', match: (p) => p.startsWith('/games/favoritos') },
  { to: '/games/gerenciar', label: 'Gerenciar', match: (p) => p.startsWith('/games/gerenciar') },
]

export function GamesLayout({ children, title }: { children: ReactNode; title: string }) {
  const session = useGamesSession()
  const { pathname, search } = useLocation()
  const qc = useQueryClient()

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [pathname])

  if (!session) return <Navigate to={`/?next=${encodeURIComponent(pathname + search)}`} replace />

  return (
    <Shell
      wide
      app={{
        title: 'Arkflix Games',
        pageTitle: `${title} · Arkflix Games`,
        homeTo: '/games/',
        backTo: '/',
        backLabel: 'Voltar ao início',
        icon: (
          <span className="ag-logo h-8 w-8" aria-hidden="true">
            <Gamepad2 className="h-4 w-4" />
          </span>
        ),
        nav: NAV.map(({ to, label, match }) => ({
          to,
          label,
          active: match(pathname),
        })),
        actions: (
          <button
            type="button"
            onClick={() => {
              logout()
              qc.removeQueries({ queryKey: ['games'] })
            }}
            aria-label="Sair"
            title="Sair"
            className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-[8px] text-soft hover:bg-muted-bg hover:text-text cursor-pointer transition-colors"
          >
            <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        ),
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
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-2">
        {kicker && <p className="ag-pixel ag-kicker m-0">{kicker}</p>}
        <h1 className="font-display text-[40px] sm:text-[48px] font-medium leading-[1.05] tracking-tight m-0">{title}</h1>
      </div>
      {children}
    </header>
  )
}
