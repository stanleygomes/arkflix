import { setPageTitle } from '../lib/nowPlaying'
import { useQuery } from '@tanstack/react-query'
import { Clapperboard, Disc3, Download, Gamepad2, LogIn, MonitorPlay, Pencil, Plus, Users } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { LibraryStats } from '../components/LibraryStats'
import { LoginScreen } from '../components/LoginScreen'
import { Shell } from '../components/Shell'
import { SketchArrow } from '../components/Sketch'
import { APP_LABEL, APP_PATH, KINDS, landingPath, readLastApp, safeNext, type AppId, type ServerKind, type SignInResult } from '../lib/accounts'
import { getResume } from '../cinema/api'
import { getRoms } from '../games/api'
import { getAlbumList } from '../music/api'
import { Avatar } from '../components/Avatar'
import { YouTubeCard } from '../components/YouTubeCard'
import { askWho, recolor, renameCurrent, signOutProfile, switchTo, useProfiles, whoAnswered, whoAsked } from '../lib/profileStore'
import { COLORS, appsOf, type Profile } from '../lib/profiles'
import { useArk } from '../lib/useArk'
import { useRadioGroup } from '../lib/useRadioGroup'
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

/** "/" decide pelo estado: sem perfil, login; com 2+ e nenhum escolhido nesta aba, "Quem está usando?"; senão a home. */
export function HomePage() {
  const { state, profile } = useProfiles()
  useEffect(() => {
    setPageTitle('Arkflix')
  }, [])
  if (state.profiles.length === 0) return <LoginPage />
  if (!profile || whoAsked() || (state.profiles.length > 1 && !whoAnswered())) return <WhoPage />
  return <Hub />
}

function LoginPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()

  function done(r: SignInResult) {
    const next = safeNext(params.get('next'))
    const nextApp = (['music', 'games', 'cinema'] as AppId[]).find((a) => next?.startsWith(APP_PATH[a].slice(0, -1)))
    if (next && (nextApp ? r.apps.includes(nextApp) : next.startsWith('/videos'))) navigate(next, { replace: true })
    else navigate(landingPath(r.apps))
  }

  return (
    <Shell wide bare>
      <LoginScreen onDone={done} />
      <DownloadBlock />
    </Shell>
  )
}

function saudacao(): string {
  const h = new Date().getHours()
  return h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'
}

const SECTION: Record<AppId, { blurb: string; kind: string }> = {
  music: { blurb: 'Seus álbuns, artistas e playlists.', kind: 'Navidrome ou Arkflix' },
  games: { blurb: 'Sua biblioteca de jogos, com saves na nuvem.', kind: 'Arkflix' },
  cinema: { blurb: 'Filmes e séries pra continuar de onde parou.', kind: 'Jellyfin ou Arkflix' },
}

/** Uma linha do que o perfil estava fazendo naquele app (some se a API não responde). */
function useHook(app: AppId, profileId: string): string | null {
  const q = useQuery({
    queryKey: ['hub-hook', app, profileId],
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
  return q.data ?? null
}

function SectionCard({ app, profileId }: { app: AppId; profileId: string }) {
  const hook = useHook(app, profileId)
  return (
    <SectionLink to={APP_PATH[app]} icon={APP_ICON[app]} title={APP_LABEL[app]}>
      {hook ?? SECTION[app].blurb}
    </SectionLink>
  )
}

function SectionLink({ to, icon, title, children }: { to: string; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="flex h-full min-h-[132px] flex-col items-start gap-2 rounded-[14px] border border-outline bg-card px-4 py-5 text-left text-text no-underline transition-colors hover:border-control"
    >
      <span className="flex w-full items-center justify-between">
        {icon}
        <SketchArrow />
      </span>
      <span className="font-display text-[18px] font-semibold">{title}</span>
      <span className="text-sm text-soft">{children}</span>
    </Link>
  )
}

/** O app cuja sessão venceu: mesmo lugar na grade, em tom de aviso, e leva pro login (que volta pro app). */
function ExpiredCard({ app, kind }: { app: AppId; kind: ServerKind }) {
  return (
    <Link
      to={`/entrar?tipo=${kind}&next=${encodeURIComponent(APP_PATH[app])}`}
      className="flex h-full min-h-[132px] flex-col items-start gap-2 rounded-[14px] border border-dashed border-[var(--warn-border)] bg-[var(--warn-bg)] px-4 py-5 text-left text-[var(--warn-text)] no-underline transition-colors hover:border-[var(--warn-text)]"
    >
      <span className="flex w-full items-center justify-between">
        {APP_ICON[app]}
        <LogIn className="h-5 w-5" aria-hidden="true" />
      </span>
      <span className="font-display text-[18px] font-semibold">{APP_LABEL[app]}</span>
      <span className="text-sm">
        Sua sessão expirou. <span className="font-semibold underline">Ir para o login</span>
      </span>
    </Link>
  )
}

/** "Quem está usando?": grade de avatares e "Entrar com outra conta". */
function WhoPage() {
  const { state } = useProfiles()
  return (
    <Shell wide bare>
      <div className="pt-14 sm:pt-20 text-center">
        <h1 className="m-0 font-display text-[40px] sm:text-[52px] font-medium tracking-tight">Quem está usando?</h1>
        <ul className="m-0 mt-10 flex list-none flex-wrap justify-center gap-4 p-0 sm:gap-6">
          {state.profiles.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => switchTo(p.id)} className={WHO_TILE}>
                <span className={WHO_SQUARE}>
                  <Avatar name={p.name} color={p.color} size={120} square />
                </span>
                <span className="max-w-full truncate text-[16px] font-medium text-soft group-hover:text-text">{p.name}</span>
              </button>
            </li>
          ))}
          <li>
            <Link to="/entrar" className={WHO_TILE}>
              <span className={`${WHO_SQUARE} border-2 border-dashed border-outline text-soft group-hover:text-text`}>
                <Plus className="h-10 w-10" aria-hidden="true" />
              </span>
              <span className="text-[16px] font-medium text-soft group-hover:text-text">Entrar com outra conta</span>
            </Link>
          </li>
        </ul>
      </div>
    </Shell>
  )
}

const WHO_TILE = 'group flex w-[132px] flex-col items-center gap-3 rounded-[14px] border-0 bg-transparent p-2 text-text no-underline cursor-pointer'
const WHO_SQUARE = 'relative grid h-[120px] w-[120px] place-items-center overflow-hidden rounded-[14px] ring-2 ring-transparent transition group-hover:ring-ink group-focus-visible:ring-ink'

/** A home do perfil: saudação, Trocar e Editar, e as seções que a conta abre. */
function Hub() {
  const { profile } = useProfiles()
  const { isAdmin: arkAdmin, info } = useArk()
  const location = useLocation()
  const [editing, setEditing] = useState(false)
  if (!profile) return null
  const apps = appsOf(profile)
  const stayOnHub = Boolean((location.state as { hub?: boolean } | null)?.hub)
  // app com a sessão vencida não vale: ele devolveria pra cá, em círculo
  const lastApp = !stayOnHub ? readLastApp(apps.filter((app) => profile.sessions[app])) : null
  if (lastApp) return <Navigate to={APP_PATH[lastApp]} replace />
  const sources = [...apps.filter((app) => profile.sessions[app]), ...(info?.features.includes('youtube') ? (['videos'] as const) : [])]
  const data = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <Shell>
      <div className="pt-8 sm:pt-10 space-y-8">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="m-0 text-sm text-soft first-letter:uppercase">{data}</p>
            <h1 className="m-0 font-display text-[34px] sm:text-[42px] font-medium leading-[1.1] tracking-tight">
              {saudacao()}, {profile.name}
            </h1>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={askWho} className={LINK_BTN}>
              <Users className="h-4 w-4" aria-hidden="true" />
              Trocar
            </button>
            <button type="button" onClick={() => setEditing((v) => !v)} aria-expanded={editing} className={LINK_BTN}>
              <Pencil className="h-4 w-4" aria-hidden="true" />
              Editar
            </button>
          </div>
        </header>

        {editing && <ProfileEditor key={profile.id} profile={profile} onClose={() => setEditing(false)} />}

        <section aria-label="Seus apps">
          <ul className={`m-0 grid list-none gap-3 p-0 ${info?.features.includes('youtube') ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
            {apps.map((app) => (
              <li key={app}>
                {profile.sessions[app] ? <SectionCard app={app} profileId={profile.id} /> : <ExpiredCard app={app} kind={profile.kind} />}
              </li>
            ))}
            {info?.features.includes('youtube') && (
              <li>
                <SectionLink to="/videos/" icon={<MonitorPlay className="h-5 w-5" aria-hidden="true" />} title="Vídeos">
                  Os vídeos novos dos seus canais do YouTube.
                </SectionLink>
              </li>
            )}
          </ul>
          {arkAdmin && (
            <p className="mt-3 mb-0">
              <Link to="/servidor" className="inline-flex min-h-[44px] items-center text-sm font-medium text-soft hover:text-text">
                Administrar o servidor
              </Link>
            </p>
          )}
        </section>

        <LibraryStats sources={sources} profileId={profile.id} />

        {info?.features.includes('youtube') && <YouTubeCard />}
      </div>
    </Shell>
  )
}

const LINK_BTN = 'inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[8px] border-0 bg-transparent px-3 text-sm font-medium text-soft hover:text-text'

/** Edição inline: nome, cor e Sair (tira o perfil deste navegador). */
function ProfileEditor({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const [name, setName] = useState(profile.name)
  const [color, setColor] = useState(profile.color)
  const colorRadio = useRadioGroup(COLORS.length, COLORS.indexOf(color), (i) => setColor(COLORS[i]))
  const [busy, setBusy] = useState(false)
  const valid = name.trim().length > 0

  return (
    <form
      aria-label="Editar perfil"
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid) return
        renameCurrent(profile.id, name)
        recolor(profile.id, color)
        onClose()
      }}
      className="flex flex-col gap-4 rounded-[12px] border border-outline bg-card p-4"
    >
      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={name || '?'} color={color} size={56} />
        <label className="min-w-[200px] flex-1">
          <span className="mb-1 block text-sm font-semibold">Nome</span>
          <input
            value={name}
            maxLength={24}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            className="h-[44px] w-full rounded-[10px] border border-outline bg-bg px-3 text-[15px] text-text outline-none focus:border-accent"
          />
        </label>
      </div>
      <div role="radiogroup" aria-label="Cor" className="flex flex-wrap gap-2">
        {COLORS.map((c, i) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={color === c}
            aria-label={`Cor ${i + 1}`}
            {...colorRadio(i)}
            onClick={() => setColor(c)}
            className={`h-[44px] w-[44px] cursor-pointer rounded-full border-2 ${color === c ? 'border-ink' : 'border-transparent'}`}
            style={{ background: c }}
          />
        ))}
      </div>
      <p className="m-0 text-sm text-soft">
        {KINDS[profile.kind].label} · {hostOf(profile.server)} · {profile.username}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={!valid} className="min-h-[44px] cursor-pointer rounded-[10px] border-0 bg-ink px-5 text-[15px] font-semibold text-on-ink hover:bg-ink-hover disabled:cursor-not-allowed disabled:opacity-60">
          Salvar
        </button>
        <button type="button" onClick={onClose} className="min-h-[44px] cursor-pointer rounded-[10px] border border-outline bg-transparent px-5 text-[15px] font-medium text-text hover:border-control">
          Cancelar
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (!window.confirm(`Sair e remover o perfil ${profile.name} deste navegador?`)) return
            setBusy(true)
            await signOutProfile(profile.id)
          }}
          className="ml-auto min-h-[44px] cursor-pointer rounded-[10px] border border-[var(--danger)] bg-transparent px-4 text-[15px] font-semibold text-[var(--danger)] hover:bg-[var(--danger)] hover:text-[var(--bg)]"
        >
          Sair
        </button>
      </div>
    </form>
  )
}

function hostOf(server: string) {
  try {
    return new URL(server).host
  } catch {
    return server
  }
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
      <p className="mt-1 mb-4 text-[15px] text-soft">Games, Cinema e Music num app só, com emuladores e controle.</p>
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
