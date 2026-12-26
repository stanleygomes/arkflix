import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Dock } from './components/Dock'
import { Shell } from './components/Shell'
import { PlayerBar } from './music/PlayerBar'
import { HomePage } from './pages/HomePage'
import { NotFoundPage } from './pages/NotFoundPage'

const ServerPage = lazy(() => import('./pages/ServerPage').then((m) => ({ default: m.ServerPage })))

const EntrarPage = lazy(() => import('./pages/EntrarPage').then((m) => ({ default: m.EntrarPage })))

const MusicRoutes = lazy(() => import('./music/routes'))
const GamesRoutes = lazy(() => import('./games/routes'))
const CinemaRoutes = lazy(() => import('./cinema/routes'))
const VideosRoutes = lazy(() => import('./videos/routes'))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 60_000, refetchOnWindowFocus: false, retry: 1 },
  },
})

/** /contas/nova virou /entrar (mantém ?tipo e ?next). */
function RedirectEntrar() {
  const { search } = useLocation()
  return <Navigate to={`/entrar${search}`} replace />
}

function PageFallback() {
  return (
    <Shell>
      <p className="pt-8 text-soft">Carregando…</p>
    </Shell>
  )
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || undefined}>
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/music/*" element={<MusicRoutes />} />
            <Route path="/games/*" element={<GamesRoutes />} />
            <Route path="/cinema/*" element={<CinemaRoutes />} />
            <Route path="/videos/*" element={<VideosRoutes />} />
            <Route path="/contas" element={<Navigate to="/" replace />} />
            <Route path="/entrar" element={<EntrarPage />} />
            <Route path="/contas/nova" element={<RedirectEntrar />} />
            <Route path="/perfis/*" element={<Navigate to="/" replace />} />
            <Route path="/servidor" element={<ServerPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
        <Dock />
        <PlayerBar />
      </BrowserRouter>
    </QueryClientProvider>
  )
}
