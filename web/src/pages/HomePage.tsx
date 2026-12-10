import { useQuery } from '@tanstack/react-query'
import { Clapperboard, Disc3, Download, Gamepad2, LogOut } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import { useArk } from '../lib/useArk'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArkflixLogin } from '../components/ArkflixLogin'
import { Shell } from '../components/Shell'
import { subscribeSession as cinemaSubscribe } from '../cinema/api'
import { subscribeSession as gamesSubscribe } from '../games/api'
import { subscribeSession as musicSubscribe } from '../music/api'
import {
  APP_LABEL,
  APP_PATH,
  KINDS,
  defaultServer,
  landingPath,
  openApps,
  safeNext,
  signIn,
  signOutAll,
  type AppId,
  type ServerKind,
} from '../lib/accounts'
import {
  PLATFORM_LABEL,
  REPO,
  detectPlatform,
  fetchLatestRelease,
  installerFor,
  type Platform,
  type Release,
} from '../lib/release'

const LAST_KEY = 'arkflix-last' // só tipo, servidor e usuário: nunca senha ou token
const KIND_ORDER: ServerKind[] = ['arkflix', 'jellyfin', 'navidrome', 'romm']

const APP_ICON: Record<AppId, ReactNode> = {
  music: <Disc3 className="h-5 w-5" aria-hidden="true" />,
  games: <Gamepad2 className="h-5 w-5" aria-hidden="true" />,
  cinema: <Clapperboard className="h-5 w-5" aria-hidden="true" />,
}

interface Last {
  kind: ServerKind
  server: string
  username: string
}

function lastLogin(): Last {
  const fallback: Last = { kind: 'arkflix', server: defaultServer(), username: '' }
  try {
    const v = JSON.parse(localStorage.getItem(LAST_KEY) || '{}') as Partial<Last>
    const kind = v.kind && v.kind in KINDS ? v.kind : fallback.kind
    return { kind, server: v.server || fallback.server, username: v.username || '' }
  } catch {
    return fallback
  }
}

function subscribeAll(fn: () => void) {
  const offs = [musicSubscribe(fn), gamesSubscribe(fn), cinemaSubscribe(fn)]
  return () => offs.forEach((off) => off())
}

function useOpenApps(): AppId[] {
  const key = useSyncExternalStore(subscribeAll, () => openApps().join(','), () => '')
  return key ? (key.split(',') as AppId[]) : []
}

export function HomePage() {
  const apps = useOpenApps()
  const arkAdmin = useArk().isAdmin
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const initial = lastLogin()
  const [kind, setKind] = useState<ServerKind>(initial.kind)
  const [server, setServer] = useState(initial.server)
  const [username, setUsername] = useState(initial.username)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | null>(null)
  const ready = !!server.trim() && !!username.trim() && !!password
  const info = KINDS[kind]

  useEffect(() => {
    document.title = 'Arkflix'
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!ready) {
      setError('Preencha servidor, usuário e senha.')
      return
    }
    setError(null)
    setWarning(null)
    setBusy(true)
    try {
      const r = await signIn(kind, server, username.trim(), password)
      try {
        localStorage.setItem(LAST_KEY, JSON.stringify({ kind, server: server.trim(), username: username.trim() }))
      } catch {
        /* modo privado */
      }
      setPassword('')
      setBusy(false)
      const next = safeNext(params.get('next'))
      const nextApp = (['music', 'games', 'cinema'] as AppId[]).find((a) => next?.startsWith(APP_PATH[a].slice(0, -1)))
      if (next && nextApp && r.apps.includes(nextApp)) navigate(next, { replace: true })
      else if (r.failed.length === 0) navigate(landingPath(r.apps))
      else setWarning(r.failed.map((f) => `${APP_LABEL[f.app]}: ${f.message}`).join(' · '))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao entrar.')
      setBusy(false)
    }
  }

  return (
    <Shell wide>
      <div className="pt-10 sm:pt-14">
        <header className="text-center">
          <h1 className="m-0 font-display text-[44px] sm:text-[56px] font-medium leading-[1.05] tracking-tight">Arkflix</h1>
          <p className="mx-auto mt-3 mb-0 max-w-[40ch] text-[17px] text-soft">Sua mídia preservada. A bordo, a salvo.</p>
        </header>

        {apps.length > 0 && (
          <section aria-label="Seus apps" className="mx-auto mt-10 max-w-[560px]">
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
            {arkAdmin && (
              <p className="mt-3 mb-0 text-center">
                <Link to="/servidor" className="inline-flex min-h-[44px] items-center text-sm font-medium text-soft hover:text-text">
                  Administrar o servidor
                </Link>
              </p>
            )}
            <p className="mt-3 mb-0 text-center">
              <button
                type="button"
                onClick={signOutAll}
                className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-soft hover:text-text cursor-pointer"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sair de tudo
              </button>
            </p>
          </section>
        )}

        <section aria-label="Entrar" className="mx-auto mt-8 max-w-[380px]">
          <div role="radiogroup" aria-label="Tipo de servidor" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {KIND_ORDER.map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => {
                  setKind(k)
                  setError(null)
                }}
                className={`min-h-[44px] rounded-[10px] border px-2 text-[14px] font-semibold cursor-pointer transition-colors ${
                  kind === k ? 'border-ink bg-ink text-on-ink' : 'border-outline bg-card text-soft hover:border-control hover:text-text'
                }`}
              >
                {KINDS[k].label}
              </button>
            ))}
          </div>
          <ArkflixLogin
            appName={apps.length ? 'Adicionar servidor' : ''}
            appIcon={null}
            heading={kind === 'arkflix' ? 'Entre no seu Arkflix' : `Entre no seu ${info.label}`}
            subtitle={info.hint}
            serverLabel={info.server}
            serverPlaceholder={info.placeholder}
            server={server}
            onServerChange={setServer}
            username={username}
            onUsernameChange={setUsername}
            password={password}
            onPasswordChange={setPassword}
            ready={ready}
            busy={busy}
            error={error}
            securityLine1={`A senha vai direto pro seu ${kind === 'arkflix' ? 'servidor' : info.label}.`}
            securityLine2="Aqui só ficam os tokens de acesso, e o Sair apaga."
            onSubmit={submit}
          />
          {warning && (
            <p role="status" className="mt-2 mb-0 rounded-[10px] border border-[var(--warn-border)] bg-[var(--warn-bg)] px-3.5 py-2.5 text-center text-[13px] text-[var(--warn-text)]">
              Alguns apps não abriram. {warning}
            </p>
          )}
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
