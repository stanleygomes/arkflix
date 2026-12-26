import { Link, Route, Routes } from 'react-router-dom'
import { AccountPage, ChannelPage, ChannelsPage, FeedPage, PlaylistPage, PlaylistsPage, WatchPage } from './pages'
import { Empty, VideosLayout } from './VideosLayout'

/** Tudo em /videos/*: um chunk só, carregado quando entra. */
export default function VideosRoutes() {
  return (
    <Routes>
      <Route index element={<FeedPage />} />
      <Route path="canais" element={<ChannelsPage />} />
      <Route path="canais/:id" element={<ChannelPage />} />
      <Route path="playlists" element={<PlaylistsPage />} />
      <Route path="playlists/:id" element={<PlaylistPage />} />
      <Route path="assistir/:id" element={<WatchPage />} />
      <Route path="conta" element={<AccountPage />} />
      <Route
        path="*"
        element={
          <VideosLayout title="Não encontrado" open>
            <Empty title="Essa página não existe">
              <Link to="/videos/">Ver o feed</Link>
            </Empty>
          </VideosLayout>
        }
      />
    </Routes>
  )
}
