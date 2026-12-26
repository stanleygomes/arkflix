import { useQuery } from '@tanstack/react-query'
import { getCounts } from '../cinema/api'
import { formatBytes, getStats } from '../games/api'
import { APP_LABEL, type AppId } from '../lib/accounts'
import { getArtists, getScanStatus } from '../music/api'
import { getStatus } from '../videos/api'

type Source = AppId | 'videos'
type Stat = [label: string, value: number | string]

const LOAD: Record<Source, () => Promise<Stat[]>> = {
  cinema: async () => {
    const c = await getCounts()
    return [['Filmes', c.MovieCount], ['Séries', c.SeriesCount], ['Episódios', c.EpisodeCount]]
  },
  music: async () => {
    const [artists, scan] = await Promise.all([getArtists(), getScanStatus()])
    const stats: Stat[] = [['Artistas', artists.length], ['Álbuns', artists.reduce((n, a) => n + (a.albumCount ?? 0), 0)]]
    // durante o scan a contagem é o progresso dele, não o acervo
    if (!scan.scanning && scan.count != null) stats.push(['Músicas', scan.count])
    return stats
  },
  games: async () => {
    const s = await getStats()
    return [['Jogos', s.ROMS], ['Consoles', s.PLATFORMS], ['Saves', s.SAVES + s.STATES], ['Em disco', formatBytes(s.TOTAL_FILESIZE_BYTES)]]
  },
  videos: async () => {
    const s = await getStatus()
    return s.connected ? [['Canais', s.channels], ['Vídeos', s.videos]] : []
  },
}

/** O tamanho do acervo de um app; some se a API não responde. */
function StatsCard({ source, profileId }: { source: Source; profileId: string }) {
  const { data } = useQuery({ queryKey: ['hub-stats', source, profileId], queryFn: LOAD[source], staleTime: 2 * 60_000, retry: 0 })
  if (!data?.length) return null
  return (
    <li className="rounded-[14px] border border-outline bg-card px-4 py-4">
      <h3 className="m-0 text-sm font-semibold text-soft">{source === 'videos' ? 'Vídeos' : APP_LABEL[source]}</h3>
      <dl className="m-0 mt-2 flex flex-wrap gap-x-6 gap-y-3">
        {data.map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse">
            <dt className="text-sm text-soft">{label}</dt>
            <dd className="m-0 font-display text-[26px] font-medium leading-tight text-text">
              {typeof value === 'number' ? value.toLocaleString('pt-BR') : value}
            </dd>
          </div>
        ))}
      </dl>
    </li>
  )
}

/** Estatísticas de cada tipo de conteúdo que o perfil abre. */
export function LibraryStats({ sources, profileId }: { sources: Source[]; profileId: string }) {
  if (!sources.length) return null
  return (
    // sem nenhuma resposta, o título também não aparece
    <section aria-labelledby="estatisticas" className="hidden has-[li]:block">
      <h2 id="estatisticas" className="m-0 mb-3 font-display text-[22px] font-semibold">
        Sua biblioteca
      </h2>
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
        {sources.map((s) => (
          <StatsCard key={s} source={s} profileId={profileId} />
        ))}
      </ul>
    </section>
  )
}
