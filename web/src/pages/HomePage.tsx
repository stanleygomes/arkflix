import { useQuery } from '@tanstack/react-query'
import { Clapperboard, Disc3, Download, Gamepad2 } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { LoginScreen } from '../components/LoginScreen'
import { ProfileGrid } from '../components/ProfileGrid'
import { Shell } from '../components/Shell'
import { APP_LABEL, APP_PATH, landingPath, safeNext, type AppId, type SignInResult } from '../lib/accounts'
import { getResume } from '../cinema/api'
import { getRoms } from '../games/api'
import { getAlbumList } from '../music/api'
import { Avatar } from '../components/Avatar'
import { useProfiles, whoAnswered } from '../lib/profileStore'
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

function WhoPage() {
  return (
    <Shell wide bare>
      <ProfileGrid />
    </Shell>
  )
}

function saudacao(): string {
  const h = new Date().getHours()
  return h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'
}

const SECTION: Record<AppId, { blurb: string; kind: string }> = {
  music: { blurb: 'Seus álbuns, artistas e playlists.', kind: 'Navidrome ou Arkflix' },
  games: { blurb: 'Sua biblioteca de jogos, com saves na nuvem.', kind: 'RomM ou Arkflix' },
  cinema: { blurb: 'Filmes e séries pra continuar de onde parou.', kind: 'Jellyfin ou Arkflix' },
}

/** Uma linha do que o perfil estava fazendo naquele app (some se a API não responde). */
function useHook(app: AppId, on: boolean): string | null {
  const q = useQuery({
    queryKey: ['hub-hook', app],
    enabled: on,
    staleTime: 2 * 60_000,
    retry: 0,
    queryFn: async (): Promise<string | null> => {
      if (app === 'music') {
        const [a] = await getAlbumList('recent', 1)
        return a ? `Continue: ${a.name}${a.artist ? ` · ${a.artist}` : ''}` : null
      }
      if (app === 'games') {
        const r = await getRoms({ lastPlayed: true, limit: 1 })
        return r.items[0] ? `Último jogo: ${r.items[0].name}` : null
      }
      const r = await getResume()
      const i = r.Items?.[0]
      if (!i) return null
      const title = i.SeriesName ? `${i.SeriesName} · ${i.Name}` : i.Name
      return `Continuar assistindo: ${title}`
    },
  })
  return on ? (q.data ?? null) : null
}

function SectionCard({ app, connected }: { app: AppId; connected: boolean }) {
  const hook = useHook(app, connected)
  const base = 'flex h-full min-h-[132px] flex-col items-start gap-2 rounded-[14px] px-4 py-5 text-left text-text no-underline transition-colors'
  const tipo = app
  return connected ? (
    <Link to={APP_PATH[app]} className={`${base} border border-outline bg-card hover:border-control`}>
      {APP_ICON[app]}
      <span className="font-display text-[18px] font-semibold">{APP_LABEL[app]}</span>
      <span className="text-sm text-soft">{hook ?? SECTION[app].blurb}</span>
    </Link>
  ) : (
    <Link to={`/contas/nova?tipo=${tipo}`} className={`${base} border-2 border-dashed border-outline text-soft hover:border-control hover:text-text`}>
      {APP_ICON[app]}
      <span className="font-display text-[18px] font-semibold">{APP_LABEL[app]}</span>
      <span className="text-sm">Conectar · {SECTION[app].kind}</span>
    </Link>
  )
}

/** Hub: quem está usando, e as 3 seções (com gancho se há conta, "Conectar" se não há). */
function Hub() {
  const { state, profile } = useProfiles()
  const apps = appsOf(profile)
  const arkAdmin = useArk().isAdmin
  if (!profile) return null
  const data = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <Shell wide bare>
      <div className="pt-16 sm:pt-20">
        <header className="mx-auto flex max-w-[640px] flex-wrap items-center gap-5">
          <Avatar name={profile.name} color={profile.color} size={72} square />
          <div className="min-w-0 flex-1">
            <p className="m-0 text-sm text-soft first-letter:uppercase">{data}</p>
            <h1 className="m-0 font-display text-[34px] sm:text-[42px] font-medium leading-[1.1] tracking-tight">
              {saudacao()}, {profile.name}
            </h1>
            <Link to={state.profiles.length > 1 ? '/perfis' : '/perfis?gerenciar=1'} className="inline-flex min-h-[44px] items-center text-sm font-medium text-soft hover:text-text">
              {state.profiles.length > 1 ? 'Trocar de perfil' : 'Gerenciar perfis'}
            </Link>
          </div>
        </header>
        <section aria-label="Seus apps" className="mx-auto mt-6 max-w-[640px]">
          <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-3">
            {(['music', 'games', 'cinema'] as AppId[]).map((app) => (
              <li key={app}>
                <SectionCard app={app} connected={apps.includes(app)} />
              </li>
            ))}
          </ul>
          {arkAdmin && (
            <p className="mt-3 mb-0 text-center">
              <Link to="/servidor" className="inline-flex min-h-[44px] items-center text-sm font-medium text-soft hover:text-text">
                Administrar o servidor
              </Link>
            </p>
          )}
        </section>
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
