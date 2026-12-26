import { Navigate, Route, Routes } from 'react-router-dom'
import { ArkAdminRedirect } from '../components/ArkAdminRedirect'
import { AdminPage } from './AdminPage'
import { CinemaLayout } from './CinemaLayout'
import { DetailPage } from './DetailPage'
import { CinemaHomePage, CollectionsPage, MyListPage, LibraryPage } from './pages'
import { PlayerPage } from './PlayerPage'
import { Empty } from './ui'

/** Tudo em /cinema/*: um chunk só, carregado quando entra no app. */
export default function CinemaRoutes() {
  return (
    <Routes>
      <Route index element={<CinemaHomePage />} />
      <Route path="filmes" element={<LibraryPage key="movies" type="Movie" />} />
      <Route path="series" element={<LibraryPage key="series" type="Series" />} />
      <Route path="colecoes" element={<CollectionsPage />} />
      <Route path="minha-lista" element={<MyListPage />} />
      <Route path="favoritos" element={<Navigate to="/cinema/minha-lista" replace />} />
      <Route path="titulo/:id" element={<DetailPage />} />
      <Route path="assistir/:id" element={<PlayerPage />} />
      <Route
        path="admin"
        element={
          <ArkAdminRedirect>
            <AdminPage />
          </ArkAdminRedirect>
        }
      />
      <Route
        path="*"
        element={
          <CinemaLayout title="Não encontrado">
            <Empty title="Fim da sessão">Essa página não existe.</Empty>
          </CinemaLayout>
        }
      />
    </Routes>
  )
}
