import { Link, Route, Routes } from 'react-router-dom'
import { AccountPage, FeedPage, PlaylistPage, PlaylistsPage, WatchPage } from './pages'
import { Empty, VideosLayout } from './VideosLayout'

/** Tudo em /videos/*: um chunk só, carregado quando entra. */
export default function VideosRoutes() {
  return (
    <Routes>
      <Route index element={<FeedPage />} />
      <Route path="playlists" element={<PlaylistsPage />} />
      <Route path="playlists/:id" element={<PlaylistPage />} />
      <Route path="assistir/:id" element={<WatchPage />} />
      <Route path="conta" element={<AccountPage />} />
      <Route
        path="*"
        element={
          <VideosLayout title="Não encontrado" open>
            <Empty title="Essa página não existe">
              <Link to="/videos/">Ver os vídeos novos</Link>
            </Empty>
          </VideosLayout>
        }
      />
    </Routes>
  )
}
