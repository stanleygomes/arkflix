import { useQuery } from '@tanstack/react-query'
import { ListVideo, MonitorPlay, Sparkles, Users } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Shell } from '../components/Shell'
import { arkCredentials } from '../lib/ark'
import { useArk } from '../lib/useArk'
import { getStatus } from './api'
import './videos.css'

export const message = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Falha.')

/** Estado da conta; enquanto sincroniza, confere a cada 3 segundos. */
export function useStatus(waiting = false) {
  const { info } = useArk()
  return useQuery({
    queryKey: ['youtube', 'status'],
    queryFn: getStatus,
    enabled: !!info?.features.includes('youtube'),
    staleTime: 10_000,
    refetchInterval: (q) => (waiting || q.state.data?.running ? 3000 : false),
  })
}

export function Alert({ tone, title, children }: { tone: 'warn' | 'error' | 'info'; title: string; children?: ReactNode }) {
  return (
    <div className={`alert alert--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <span className="alert__icon" aria-hidden="true">
        !
      </span>
      <p className="alert__title">{title}</p>
      {children && <div className="alert__body">{children}</div>}
    </div>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <MonitorPlay className="empty__icon" aria-hidden="true" />
      <p className="empty__title">{title}</p>
      {children && <div className="empty__text">{children}</div>}
    </div>
  )
}

// a conta do YouTube fica na página do perfil (components/YouTubeCard)
const NAV = [
  { to: '/videos/', label: 'Feed', icon: Sparkles, match: (p: string) => p === '/videos' || p === '/videos/' },
  { to: '/videos/canais', label: 'Canais', icon: Users, match: (p: string) => p.startsWith('/videos/canais') },
  { to: '/videos/playlists', label: 'Playlists', icon: ListVideo, match: (p: string) => p.startsWith('/videos/playlists') },
]

/** `open`: a tela funciona sem a conta conectada (a própria tela da conta). `quiet`: a aba já diz o nome, o título é só pro leitor de tela. */
export function VideosLayout({ title, heading = title, open = false, quiet = false, children }: { title: string; heading?: ReactNode; open?: boolean; quiet?: boolean; children: ReactNode }) {
  const { pathname, search } = useLocation()
  const { info, loading } = useArk()
  const status = useStatus()
  const off = !loading && !info?.features.includes('youtube')

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [pathname])

  if (!arkCredentials()) return <Navigate to={`/?next=${encodeURIComponent(pathname + search)}`} replace />

  let body = children
  if (off) {
    body = <Empty title="Vídeos desligado">Este servidor não tem os canais do YouTube configurados.</Empty>
  } else if (!open && status.error) {
    body = (
      <Alert tone="error" title="Não deu pra abrir os vídeos">
        {message(status.error)}
      </Alert>
    )
  } else if (!open && !status.data) {
    body = <p className="m-0 text-soft">Carregando…</p>
  } else if (!open && !status.data?.connected) {
    body = (
      <Empty title="Conecte o YouTube">
        <p className="m-0">Os vídeos novos dos canais em que você está inscrito, na ordem em que saíram.</p>
        <Link to="/videos/conta" className="btn btn--lg mt-4 no-underline">
          Conectar a conta
        </Link>
      </Empty>
    )
  }

  const nav = NAV.map(({ match, ...item }) => ({ ...item, active: match(pathname) }))
  return (
    <Shell
      wide
      app={{
        title: 'Arkflix Vídeos',
        pageTitle: `${title} · Arkflix Vídeos`,
        homeTo: '/videos/',
        tabs: nav,
        icon: <MonitorPlay className="h-5 w-5" aria-hidden="true" />,
        nav,
      }}
    >
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 pt-6 sm:pt-8">
        {heading && <h1 className={quiet ? 'sr-only' : 'm-0 font-display text-[34px] font-medium leading-[1.1] tracking-tight sm:text-[42px]'}>{heading}</h1>}
        {!off && !open && status.data?.connected && status.data.error && (
          <Alert tone="warn" title="A última busca falhou">
            {status.data.error}. <Link to="/videos/conta">Ver a conta</Link>
          </Alert>
        )}
        {body}
      </div>
    </Shell>
  )
}
