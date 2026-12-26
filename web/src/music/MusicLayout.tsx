import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Disc3, Disc, Heart, House, ListMusic, MicVocal, Music, Radio, Settings2, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Shell } from '../components/Shell'
import { useArk } from '../lib/useArk'
import { saveLastApp } from '../lib/accounts'
import { isAdmin } from './api'
import { useMusicSession } from './PlayerBar'
import { onStarChange } from './store'

// `primary`: também é aba no celular; o resto vira atalho no início
const NAV: Array<{ to: string; label: string; icon: LucideIcon; primary?: boolean; match: (p: string) => boolean }> = [
  { to: '/music/albuns', label: 'Álbuns', icon: Disc, primary: true, match: (p) => p.startsWith('/music/albuns') || p.startsWith('/music/album/') },
  { to: '/music/artistas', label: 'Artistas', icon: MicVocal, primary: true, match: (p) => p.startsWith('/music/artista') },
  { to: '/music/playlists', label: 'Playlists', icon: ListMusic, primary: true, match: (p) => p.startsWith('/music/playlist') },
  { to: '/music/musicas', label: 'Músicas', icon: Music, match: (p) => p.startsWith('/music/musicas') },
  { to: '/music/favoritas', label: 'Favoritas', icon: Heart, primary: true, match: (p) => p.startsWith('/music/favoritas') },
  { to: '/music/radios', label: 'Rádios', icon: Radio, match: (p) => p.startsWith('/music/radios') },
  { to: '/music/gerenciar', label: 'Gerenciar', icon: Settings2, match: (p) => p.startsWith('/music/gerenciar') },
]

export function MusicLayout({ children, title }: { children: ReactNode; title: string }) {
  const session = useMusicSession()
  const isArk = useArk().isArk
  // Gerenciar só existe pra admin de um Navidrome de verdade
  const admin = useQuery({ queryKey: ['music', 'admin'], queryFn: isAdmin, staleTime: 10 * 60_000 }).data ?? false
  const canManage = admin && !isArk
  const { pathname, search } = useLocation()
  const qc = useQueryClient()
  const top = useRef<HTMLDivElement>(null)

  useEffect(() => onStarChange(() => void qc.invalidateQueries({ queryKey: ['music', 'starred'] })), [qc])

  // trocou de página dentro do app: volta pro topo (o player continua tocando)
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [pathname])

  useEffect(() => {
    if (session) saveLastApp('music')
  }, [session])

  if (!session) {
    const next = encodeURIComponent(`${pathname}${search}`)
    return <Navigate to={`/?next=${next}`} replace />
  }

  // o arkflix-server não tem rádios da internet
  const nav = NAV.filter(({ to }) => !(isArk && to === '/music/radios') && (canManage || to !== '/music/gerenciar')).map(({ match, ...item }) => ({ ...item, active: match(pathname) }))
  return (
    <Shell
      wide
      app={{
        title: 'Arkflix Music',
        pageTitle: `${title} · Arkflix Music`,
        homeTo: '/music/',
        tabs: [{ to: '/music/', label: 'Início', icon: House, active: /^\/music\/?$/.test(pathname) }, ...nav.filter((i) => i.primary)],
        icon: (
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-ink text-on-ink" aria-hidden="true">
            <Disc3 className="h-4 w-4" />
          </span>
        ),
        nav,
      }}
    >
      <div ref={top} className="pt-6 sm:pt-8 space-y-12">
        {children}
      </div>
    </Shell>
  )
}

export function PageTitle({ kicker, title, children }: { kicker?: string; title: string; children?: ReactNode }) {
  // no celular o topo já mostra o nome da seção: aqui fica só pro leitor de tela
  const inHeader = NAV.some((n) => n.label === title)
  return (
    <header className={`flex flex-wrap items-end justify-between gap-4 ${inHeader && !children ? 'max-md:sr-only' : ''}`}>
      <div className={`space-y-1 ${inHeader ? 'max-md:sr-only' : ''}`}>
        {kicker && <p className="am-kicker m-0">{kicker}</p>}
        <h1 className="font-display text-[40px] sm:text-[48px] font-medium leading-[1.05] tracking-tight m-0">{title}</h1>
      </div>
      {children}
    </header>
  )
}
