import { useQueryClient } from '@tanstack/react-query'
import { Clapperboard, LogOut } from 'lucide-react'
import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Shell } from '../components/Shell'
import './cinema.css'
import { getSession, logout, subscribeSession } from './api'
import { CinemaHost } from './manage'
import { Marquee } from './ui'

export function useCinemaSession() {
  return useSyncExternalStore(subscribeSession, getSession, () => null)
}

export function CinemaLayout({ children, title, bleed }: { children: ReactNode; title: string; bleed?: ReactNode }) {
  const session = useCinemaSession()
  const { pathname, search } = useLocation()
  const qc = useQueryClient()
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [pathname])

  if (!session) return <Navigate to={`/?next=${encodeURIComponent(pathname + search)}`} replace />

  const nav: Array<{ to: string; label: string; match: (p: string) => boolean }> = [
    { to: '/cinema/', label: 'Início', match: (p) => p === '/cinema/' || p === '/cinema' },
    { to: '/cinema/filmes', label: 'Filmes', match: (p) => p.startsWith('/cinema/filmes') },
    { to: '/cinema/series', label: 'Séries', match: (p) => p.startsWith('/cinema/series') },
    { to: '/cinema/colecoes', label: 'Coleções', match: (p) => p.startsWith('/cinema/colec') },
    { to: '/cinema/favoritos', label: 'Favoritos', match: (p) => p.startsWith('/cinema/favoritos') },
  ]
  if (session.isAdmin) nav.push({ to: '/cinema/admin', label: 'Administrar', match: (p) => p.startsWith('/cinema/admin') })

  return (
    <Shell
      wide
      app={{
        title: 'Arkflix Cinema',
        pageTitle: `${title} · Arkflix Cinema`,
        homeTo: '/cinema/',
        backTo: '/',
        backLabel: 'Voltar ao início',
        icon: (
          <span className="cx-logo h-8 w-8" aria-hidden="true">
            <Clapperboard className="h-4 w-4" />
          </span>
        ),
        nav: nav.map(({ to, label, match }) => ({
          to,
          label,
          active: match(pathname),
        })),
        actions: (
          <button
            type="button"
            onClick={() => {
              void logout()
              qc.removeQueries({ queryKey: ['cinema'] })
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
      <div className="cx pt-6 sm:pt-8 space-y-12">
        {bleed}
        <div className="space-y-12">{children}</div>
      </div>
      <CinemaHost />
    </Shell>
  )
}

export function PageTitle({ kicker, title, children }: { kicker?: string; title: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-2">
        {kicker && <Marquee>{kicker}</Marquee>}
        <h1 className="font-display text-[40px] sm:text-[48px] font-medium leading-[1.05] tracking-tight m-0">{title}</h1>
      </div>
      {children}
    </header>
  )
}
