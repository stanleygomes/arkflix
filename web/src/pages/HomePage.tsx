import { useQuery } from '@tanstack/react-query'
import { Clapperboard, Disc3, Download, Gamepad2, Plus } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Brand, LoginScreen } from '../components/LoginScreen'
import { Avatar } from '../components/Avatar'
import { Shell } from '../components/Shell'
import { APP_LABEL, APP_PATH, landingPath, safeNext, type AppId, type SignInResult } from '../lib/accounts'
import { chooseProfile, useProfiles, whoAnswered } from '../lib/profileStore'
import { appsOf } from '../lib/profiles'
import { useArk } from '../lib/useArk'
import {
  PLATFORM_LABEL,
  REPO,
  detectPlatform,
  fetchLatestRelease,
  installerFor,
  type Platform,
  type Release,
} from '../lib/release'

const APP_ICON: Record<AppId, ReactNode> = {
  music: <Disc3 className="h-5 w-5" aria-hidden="true" />,
  games: <Gamepad2 className="h-5 w-5" aria-hidden="true" />,
  cinema: <Clapperboard className="h-5 w-5" aria-hidden="true" />,
}

/** "/" decide pelo estado: sem perfil, login; com perfis, "Quem está usando?" (2+) ou o hub. */
export function HomePage() {
  const { state, profile } = useProfiles()
  useEffect(() => {
    document.title = 'Arkflix'
  }, [])
  if (state.profiles.length === 0) return <LoginPage />
  if (!profile || (state.profiles.length > 1 && !whoAnswered())) return <WhoPage />
  return <Hub />
}

function LoginPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()

  function done(r: SignInResult) {
    const next = safeNext(params.get('next'))
    const nextApp = (['music', 'games', 'cinema'] as AppId[]).find((a) => next?.startsWith(APP_PATH[a].slice(0, -1)))
    if (next && nextApp && r.apps.includes(nextApp)) navigate(next, { replace: true })
    else navigate(landingPath(r.apps))
  }

  return (
    <Shell wide bare>
      <LoginScreen onDone={done} />
      <DownloadBlock />
    </Shell>
  )
}

/** "Quem está usando?": grade de avatares, como a Netflix. */
function WhoPage() {
  const { state } = useProfiles()
  return (
    <Shell wide bare>
      <div className="pt-14 sm:pt-20 text-center">
        <h1 className="m-0 font-display text-[40px] sm:text-[52px] font-medium tracking-tight">Quem está usando?</h1>
        <ul className="m-0 mt-10 flex list-none flex-wrap justify-center gap-6 p-0 sm:gap-8">
          {state.profiles.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => chooseProfile(p.id)}
                className="group flex w-[120px] flex-col items-center gap-3 rounded-[14px] border-0 bg-transparent p-2 text-text cursor-pointer"
              >
                <span className="rounded-full ring-2 ring-transparent transition group-hover:ring-ink group-focus-visible:ring-ink">
                  <Avatar name={p.name} color={p.color} size={104} />
                </span>
                <span className="max-w-full truncate text-[16px] font-medium text-soft group-hover:text-text">{p.name}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-10 mb-0">
          <Link to="/perfis" className="inline-flex min-h-[44px] items-center rounded-[10px] border border-outline px-5 text-[15px] font-medium text-text no-underline hover:border-control">
            Gerenciar perfis
          </Link>
        </p>
      </div>
    </Shell>
  )
}

/** Hub: as seções que o perfil tem, sem formulário. */
function Hub() {
  const { profile } = useProfiles()
  const apps = appsOf(profile)
  const arkAdmin = useArk().isAdmin

  return (
    <Shell wide bare>
      <div className="pt-10 sm:pt-14">
        <Brand />
        <section aria-label="Seus apps" className="mx-auto mt-10 max-w-[560px]">
          {apps.length > 0 ? (
            <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-3">
              {apps.map((app) => (
                <li key={app}>
                  <Link
                    to={APP_PATH[app]}
                    className="flex h-full flex-col items-center gap-2 rounded-[14px] border border-outline bg-card px-4 py-5 text-center text-text no-underline transition-colors hover:border-control"
                  >
                    {APP_ICON[app]}
                    <span className="font-display text-[18px] font-semibold">{APP_LABEL[app]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-center text-soft" role="status">Este perfil ainda não tem contas.</p>
          )}
          <p className="mt-4 mb-0 flex flex-wrap items-center justify-center gap-x-5">
            <Link to="/contas/nova" className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-soft hover:text-text">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Adicionar conta
            </Link>
            {arkAdmin && (
              <Link to="/servidor" className="inline-flex min-h-[44px] items-center text-sm font-medium text-soft hover:text-text">
                Administrar o servidor
              </Link>
            )}
          </p>
        </section>
        <DownloadBlock />
      </div>
          </Shell>
  )
}

/** Instalador do desktop pro sistema de quem visita, lido do último release. */
export function DownloadBlock({ platform }: { platform?: Platform }) {
  const detected = platform ?? detectPlatform(typeof navigator === 'undefined' ? '' : navigator.userAgent)
  const { data, isPending } = useQuery<Release | null>({
    queryKey: ['release'],
    queryFn: ({ signal }) => fetchLatestRelease(signal),
    staleTime: 10 * 60_000,
  })
  const mine = data ? installerFor(detected, data.assets) : undefined
  const others = (['linux', 'windows', 'macos'] as Platform[])
    .filter((p) => p !== detected)
    .map((p) => ({ p, a: data ? installerFor(p, data.assets) : undefined }))
    .filter((x) => x.a)

  return (
    <section aria-label="Baixar o app" className="mx-auto mt-14 max-w-[560px] border-t border-outline pt-8 text-center">
      <h2 className="m-0 font-display text-[24px] font-semibold text-text">App desktop</h2>
      <p className="mt-1 mb-4 text-[15px] text-soft">Seus jogos, filmes e músicas num app só, com emuladores e controle.</p>
      {isPending ? (
        <p className="m-0 text-sm text-soft">Procurando o último release…</p>
      ) : data ? (
        <>
          {mine ? (
            <a
              href={mine.url}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[10px] bg-ink px-5 text-[15px] font-semibold text-on-ink no-underline hover:bg-ink-hover"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Baixar para {PLATFORM_LABEL[detected]} · {data.tag}
            </a>
          ) : (
            <a href={data.url} className="text-[15px] font-semibold text-accent">
              Ver o release {data.tag} ({detected === 'other' ? 'escolha seu sistema' : `sem instalador pra ${PLATFORM_LABEL[detected]}`})
            </a>
          )}
          {others.length > 0 && (
            <p className="mt-3 mb-0 text-sm text-soft">
              Também:{' '}
              {others.map((x, i) => (
                <span key={x.p}>
                  {i > 0 && ' · '}
                  <a href={x.a!.url} className="text-inherit underline hover:text-text">
                    {PLATFORM_LABEL[x.p]}
                  </a>
                </span>
              ))}
            </p>
          )}
        </>
      ) : (
        <a href={`https://github.com/${REPO}/releases/latest`} className="text-[15px] font-semibold text-accent">
          Ver os releases no GitHub
        </a>
      )}
    </section>
  )
}
