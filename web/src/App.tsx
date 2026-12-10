import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Shell } from './components/Shell'
import { PlayerBar } from './music/PlayerBar'
import { HomePage } from './pages/HomePage'
import { NotFoundPage } from './pages/NotFoundPage'

const ServerPage = lazy(() => import('./pages/ServerPage').then((m) => ({ default: m.ServerPage })))

const ContasPage = lazy(() => import('./pages/ContasPage').then((m) => ({ default: m.ContasPage })))
const NovaContaPage = lazy(() => import('./pages/NovaContaPage').then((m) => ({ default: m.NovaContaPage })))
const PerfisPage = lazy(() => import('./pages/PerfisPage').then((m) => ({ default: m.PerfisPage })))
const EditarPerfilPage = lazy(() => import('./pages/EditarPerfilPage').then((m) => ({ default: m.EditarPerfilPage })))

const MusicRoutes = lazy(() => import('./music/routes'))
const GamesRoutes = lazy(() => import('./games/routes'))
const CinemaRoutes = lazy(() => import('./cinema/routes'))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 60_000, refetchOnWindowFocus: false, retry: 1 },
  },
})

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
            <Route path="/contas" element={<ContasPage />} />
            <Route path="/contas/nova" element={<NovaContaPage />} />
            <Route path="/perfis" element={<PerfisPage />} />
            <Route path="/perfis/novo" element={<EditarPerfilPage />} />
            <Route path="/perfis/:id" element={<EditarPerfilPage />} />
            <Route path="/servidor" element={<ServerPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
        <PlayerBar />
      </BrowserRouter>
    </QueryClientProvider>
  )
}
