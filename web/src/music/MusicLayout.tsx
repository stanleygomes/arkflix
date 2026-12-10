import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Disc3, LogOut } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Shell } from '../components/Shell'
import { useArk } from '../lib/useArk'
import { isAdmin, logout } from './api'
import { useMusicSession } from './PlayerBar'
import { onStarChange } from './store'

const NAV: Array<{ to: string; label: string; match: (p: string) => boolean }> = [
  { to: '/music/', label: 'Ouvir agora', match: (p) => p === '/music/' || p === '/music' },
  { to: '/music/albuns', label: 'Álbuns', match: (p) => p.startsWith('/music/albuns') || p.startsWith('/music/album/') },
  { to: '/music/artistas', label: 'Artistas', match: (p) => p.startsWith('/music/artista') },
  { to: '/music/playlists', label: 'Playlists', match: (p) => p.startsWith('/music/playlist') },
  { to: '/music/musicas', label: 'Músicas', match: (p) => p.startsWith('/music/musicas') },
  { to: '/music/favoritas', label: 'Favoritas', match: (p) => p.startsWith('/music/favoritas') },
  { to: '/music/radios', label: 'Rádios', match: (p) => p.startsWith('/music/radios') },
  { to: '/music/gerenciar', label: 'Gerenciar', match: (p) => p.startsWith('/music/gerenciar') },
]

export function MusicLayout({ children, title }: { children: ReactNode; title: string }) {
  const session = useMusicSession()
  const isArk = useArk().isArk
  // Gerenciar só tem mais que Marcadores pra admin de um Navidrome de verdade
  const admin = useQuery({ queryKey: ['music', 'admin'], queryFn: isAdmin, staleTime: 10 * 60_000 }).data ?? false
  const manageLabel = admin && !isArk ? 'Gerenciar' : 'Marcadores'
  const { pathname, search } = useLocation()
  const qc = useQueryClient()
  const top = useRef<HTMLDivElement>(null)

  useEffect(() => onStarChange(() => void qc.invalidateQueries({ queryKey: ['music', 'starred'] })), [qc])

  // trocou de página dentro do app: volta pro topo (o player continua tocando)
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [pathname])

  if (!session) {
    const next = encodeURIComponent(`${pathname}${search}`)
    return <Navigate to={`/?next=${next}`} replace />
  }

  return (
    <Shell
      wide
      app={{
        title: 'Arkflix Music',
        pageTitle: `${title} · Arkflix Music`,
        homeTo: '/music/',
        icon: (
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-ink text-on-ink" aria-hidden="true">
            <Disc3 className="h-4 w-4" />
          </span>
        ),
        // o arkflix-server não tem rádios da internet
        nav: NAV.filter(({ to }) => !(isArk && to === '/music/radios')).map(({ to, label, match }) => ({
          to,
          label: to === '/music/gerenciar' ? manageLabel : label,
          active: match(pathname),
        })),
        actions: (
          <button
            type="button"
            onClick={() => {
              logout()
              qc.removeQueries({ queryKey: ['music'] })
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
      <div ref={top} className="pt-6 sm:pt-8 space-y-12">
        {children}
      </div>
    </Shell>
  )
}

export function PageTitle({ kicker, title, children }: { kicker?: string; title: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1">
        {kicker && <p className="am-kicker m-0">{kicker}</p>}
        <h1 className="font-display text-[40px] sm:text-[48px] font-medium leading-[1.05] tracking-tight m-0">{title}</h1>
      </div>
      {children}
    </header>
  )
}
