import { Route, Routes } from 'react-router-dom'
import { ArkAdminRedirect } from '../components/ArkAdminRedirect'
import { CollectionPage, CollectionsPage, FavoritesPage, ManagePage, VirtualCollectionPage } from './CollectionPages'
import { GamePage } from './GamePage'
import { GamesLayout } from './GamesLayout'
import { GamesHomePage, GamesListPage, PlatformPage, PlatformsPage } from './pages'
import { Empty } from './ui'

/** Tudo em /games/*: um chunk só (com a fonte pixel), carregado quando entra no app. */
export default function GamesRoutes() {
  return (
    <Routes>
      <Route index element={<GamesHomePage />} />
      <Route path="jogos" element={<GamesListPage />} />
      <Route path="jogo/:id" element={<GamePage />} />
      <Route path="consoles" element={<PlatformsPage />} />
      <Route path="console/:id" element={<PlatformPage />} />
      <Route path="colecoes" element={<CollectionsPage />} />
      <Route path="colecao/:id" element={<CollectionPage />} />
      <Route path="colecao-auto/:id" element={<VirtualCollectionPage />} />
      <Route path="favoritos" element={<FavoritesPage />} />
      <Route
        path="gerenciar"
        element={
          <ArkAdminRedirect>
            <ManagePage />
          </ArkAdminRedirect>
        }
      />
      <Route
        path="*"
        element={
          <GamesLayout title="Não encontrado">
            <Empty title="404 · STAGE NOT FOUND">Volte pro início.</Empty>
          </GamesLayout>
        }
      />
    </Routes>
  )
}
