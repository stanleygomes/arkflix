import { useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { PLATFORM_LABEL, detectPlatform, fetchLatestRelease, installerFor, type Platform, type Release } from '../lib/release'

/** Linha discreta do rodapé: o instalador do desktop pro sistema de quem visita. */
export function DesktopLine() {
  const { data } = useQuery<Release | null>({ queryKey: ['release'], queryFn: ({ signal }) => fetchLatestRelease(signal), staleTime: 10 * 60_000 })
  if (!data) return null
  const detected = detectPlatform(typeof navigator === 'undefined' ? '' : navigator.userAgent)
  const links = (['linux', 'windows', 'macos'] as Platform[]).map((p) => ({ p, a: installerFor(p, data.assets) })).filter((x) => x.a)
  if (!links.length) return null
  return (
    <p className="m-0 flex flex-wrap items-center gap-x-2 text-sm text-soft">
      <Download className="h-3.5 w-3.5" aria-hidden="true" />
      <span>App desktop {data.tag}:</span>
      {links.map((x, i) => (
        <span key={x.p}>
          {i > 0 && '· '}
          <a href={x.a!.url} className={`text-inherit underline hover:text-text ${x.p === detected ? 'font-semibold text-text' : ''}`}>
            {PLATFORM_LABEL[x.p]}
          </a>
        </span>
      ))}
    </p>
  )
}

