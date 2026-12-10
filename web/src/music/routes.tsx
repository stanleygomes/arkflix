import { Route, Routes } from 'react-router-dom'
import { AlbumPage, ArtistPage, PlaylistPage } from './DetailPages'
import { MusicHomePage } from './HomePage'
import { AlbumsPage, ArtistsPage, FavoritesPage, PlaylistsPage, SongsPage } from './LibraryPages'
import { ManagePage, RadiosPage } from './ManagePages'
import { MusicLayout } from './MusicLayout'
import { Empty } from './ui'

/** Tudo em /music/*: um chunk só, carregado quando entra no app. */
export default function MusicRoutes() {
  return (
    <Routes>
      <Route index element={<MusicHomePage />} />
      <Route path="albuns" element={<AlbumsPage />} />
      <Route path="album/:id" element={<AlbumPage />} />
      <Route path="artistas" element={<ArtistsPage />} />
      <Route path="artista/:id" element={<ArtistPage />} />
      <Route path="playlists" element={<PlaylistsPage />} />
      <Route path="playlist/:id" element={<PlaylistPage />} />
      <Route path="musicas" element={<SongsPage />} />
      <Route path="favoritas" element={<FavoritesPage />} />
      <Route path="radios" element={<RadiosPage />} />
      <Route path="gerenciar" element={<ManagePage />} />
      <Route
        path="*"
        element={
          <MusicLayout title="Não encontrado">
            <Empty title="Essa página não existe">Volte pro Ouvir agora.</Empty>
          </MusicLayout>
        }
      />
    </Routes>
  )
}
