import { Clapperboard, Film, House, ListVideo, ShieldCheck, Tv, type LucideIcon } from 'lucide-react'
import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Shell } from '../components/Shell'
import { useArk } from '../lib/useArk'
import { saveLastApp } from '../lib/accounts'
import './cinema.css'
import { getSession, subscribeSession } from './api'
import { CinemaHost } from './manage'
import { Marquee } from './ui'
import { CastBar } from './cast/CastBar'

export function useCinemaSession() {
  return useSyncExternalStore(subscribeSession, getSession, () => null)
}

/** `section`: aba do menu a marcar quando o endereço não diz qual é (a página do título). */
export function CinemaLayout({ children, title, bleed, section }: { children: ReactNode; title: string; bleed?: ReactNode; section?: string }) {
  const session = useCinemaSession()
  // no arkflix-server a administração é a tela da conta (avatar): sem aba própria
  const isArk = useArk().isArk
  const { pathname, search } = useLocation()
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [pathname])

  useEffect(() => {
    if (session) saveLastApp('cinema')
  }, [session])

  if (!session) return <Navigate to={`/?next=${encodeURIComponent(pathname + search)}`} replace />

  // /cinema/colecoes existe, mas fica escondida: sem aba aqui nem atalho na pesquisa
  const nav: Array<{ to: string; label: string; icon: LucideIcon; primary?: boolean; match: (p: string) => boolean }> = [
    { to: '/cinema/filmes', label: 'Filmes', icon: Film, primary: true, match: (p) => p.startsWith('/cinema/filmes') },
    { to: '/cinema/series', label: 'Séries', icon: Tv, primary: true, match: (p) => p.startsWith('/cinema/series') },
    { to: '/cinema/minha-lista', label: 'Minha lista', icon: ListVideo, primary: true, match: (p) => p.startsWith('/cinema/minha-lista') },
  ]
  if (session.isAdmin && !isArk) nav.push({ to: '/cinema/admin', label: 'Administrar', icon: ShieldCheck, match: (p) => p.startsWith('/cinema/admin') })

  const items = nav.map(({ match, ...item }) => ({ ...item, active: section ? item.to === section : match(pathname) }))
  return (
    <Shell
      wide
      app={{
        title: 'Arkflix Cinema',
        pageTitle: `${title} · Arkflix Cinema`,
        homeTo: '/cinema/',
        tabs: [{ to: '/cinema/', label: 'Início', icon: House, active: /^\/cinema\/?$/.test(pathname) }, ...items.filter((i) => i.primary)],
        icon: (
          <span className="cx-logo h-8 w-8" aria-hidden="true">
            <Clapperboard className="h-4 w-4" />
          </span>
        ),
        nav: items,
      }}
    >
      <div className="cx pt-6 sm:pt-8 space-y-12">
        {bleed}
        <div className="space-y-12">{children}</div>
      </div>
      <CinemaHost />
      <CastBar />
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
