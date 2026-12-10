import { useQuery } from '@tanstack/react-query'
import { Clapperboard, Disc3, Download, Gamepad2, Pencil, Plus } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { LoginScreen } from '../components/LoginScreen'
import { Shell } from '../components/Shell'
import { APP_LABEL, APP_PATH, KINDS, landingPath, safeNext, type AppId, type SignInResult } from '../lib/accounts'
import { getResume } from '../cinema/api'
import { getRoms } from '../games/api'
import { getAlbumList } from '../music/api'
import { Avatar } from '../components/Avatar'
import { addProfile, chooseAccount, recolor, removeCurrentAccount, removeProfile, renameCurrent, signOutProfile, switchTo, useProfiles } from '../lib/profileStore'
import { APPS, COLORS, activeAccount, appsOf } from '../lib/profiles'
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
  const { state } = useProfiles()
  useEffect(() => {
    document.title = 'Arkflix'
  }, [])
  if (state.profiles.length === 0) return <LoginPage />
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

/** A home com perfil: perfis, seções, contas do perfil e sair, numa tela só. */
function Hub() {
  const { state, profile } = useProfiles()
  const apps = appsOf(profile)
  const arkAdmin = useArk().isAdmin
  const [mode, setMode] = useState<'none' | 'edit' | 'new'>('none')
  const data = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <Shell>
      <div className="pt-8 sm:pt-10 space-y-8">
        <ProfileRow mode={mode} onMode={setMode} />
        {mode !== 'none' && <ProfileEditor key={mode + (profile?.id ?? '')} mode={mode} onClose={() => setMode('none')} />}

        {profile ? (
          <>
            <header>
              <p className="m-0 text-sm text-soft first-letter:uppercase">{data}</p>
              <h1 className="m-0 font-display text-[34px] sm:text-[42px] font-medium leading-[1.1] tracking-tight">
                {saudacao()}, {profile.name}
              </h1>
            </header>
            <section aria-label="Seus apps">
              <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-3">
                {(['games', 'cinema', 'music'] as AppId[]).map((app) => (
                  <li key={app}>
                    <SectionCard app={app} connected={apps.includes(app)} />
                  </li>
                ))}
              </ul>
              {arkAdmin && (
                <p className="mt-3 mb-0">
                  <Link to="/servidor" className="inline-flex min-h-[44px] items-center text-sm font-medium text-soft hover:text-text">
                    Administrar o servidor
                  </Link>
                </p>
              )}
            </section>
            <AccountsList />
            <p className="m-0 border-t border-outline pt-4">
              <button
                type="button"
                onClick={() => void signOutProfile()}
                className="inline-flex min-h-[44px] items-center text-sm font-medium text-soft hover:text-text cursor-pointer bg-transparent border-0"
              >
                Sair deste perfil
              </button>
            </p>
          </>
        ) : (
          <p className="m-0 text-soft" role="status">{state.profiles.length ? 'Escolha um perfil.' : ''}</p>
        )}
      </div>
    </Shell>
  )
}

/** Fileira de perfis: clicar troca, "+" cria, ✎ edita o ativo. */
function ProfileRow({ mode, onMode }: { mode: 'none' | 'edit' | 'new'; onMode: (m: 'none' | 'edit' | 'new') => void }) {
  const { state, profile } = useProfiles()
  return (
    <nav aria-label="Perfis" className="flex flex-wrap items-center gap-3">
      <ul className="m-0 flex list-none flex-wrap items-center gap-3 p-0">
        {state.profiles.map((p) => {
          const on = p.id === profile?.id
          return (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => (on ? undefined : switchTo(p.id))}
                aria-current={on ? 'true' : undefined}
                aria-label={on ? `${p.name} (perfil atual)` : `Trocar para ${p.name}`}
                title={p.name}
                className={`inline-flex h-[52px] w-[52px] items-center justify-center rounded-full border-0 bg-transparent p-0 ${on ? 'ring-2 ring-ink ring-offset-2 ring-offset-bg' : 'cursor-pointer opacity-80 hover:opacity-100'}`}
              >
                <Avatar name={p.name} color={p.color} size={44} />
              </button>
            </li>
          )
        })}
        <li>
          <button
            type="button"
            onClick={() => onMode(mode === 'new' ? 'none' : 'new')}
            aria-label="Novo perfil"
            title="Novo perfil"
            className="inline-flex h-[52px] w-[52px] cursor-pointer items-center justify-center rounded-full border-2 border-dashed border-outline bg-transparent p-0 text-soft hover:text-text"
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
          </button>
        </li>
      </ul>
      {profile && (
        <button
          type="button"
          onClick={() => onMode(mode === 'edit' ? 'none' : 'edit')}
          aria-label="Editar perfil"
          aria-expanded={mode === 'edit'}
          className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[8px] border-0 bg-transparent px-2 text-sm font-medium text-soft hover:text-text"
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
          Editar
        </button>
      )}
    </nav>
  )
}

/** Edição inline do perfil ativo (nome, cor, apagar) ou criação de um novo. */
function ProfileEditor({ mode, onClose }: { mode: 'edit' | 'new'; onClose: () => void }) {
  const { profile } = useProfiles()
  const editing = mode === 'edit' ? profile : null
  const [name, setName] = useState(editing?.name ?? '')
  const [color, setColor] = useState(editing?.color ?? COLORS[Math.floor(Math.random() * COLORS.length)])
  const [busy, setBusy] = useState(false)
  const valid = name.trim().length > 0

  function save() {
    if (!valid) return
    if (editing) {
      renameCurrent(editing.id, name)
      recolor(editing.id, color)
      onClose()
    } else {
      const p = addProfile(name, color)
      switchTo(p.id)
    }
  }

  return (
    <form
      aria-label={editing ? 'Editar perfil' : 'Novo perfil'}
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
      className="space-y-4 rounded-[12px] border border-outline bg-card p-4"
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
            onClick={() => setColor(c)}
            className={`h-[44px] w-[44px] cursor-pointer rounded-full border-2 ${color === c ? 'border-ink' : 'border-transparent'}`}
            style={{ background: c }}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={!valid} className="min-h-[44px] cursor-pointer rounded-[10px] border-0 bg-ink px-5 text-[15px] font-semibold text-on-ink hover:bg-ink-hover disabled:cursor-not-allowed disabled:opacity-60">
          {editing ? 'Salvar' : 'Criar perfil'}
        </button>
        <button type="button" onClick={onClose} className="min-h-[44px] cursor-pointer rounded-[10px] border border-outline bg-transparent px-5 text-[15px] font-medium text-text hover:border-control">
          Cancelar
        </button>
        {editing && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (!window.confirm(`Apagar o perfil ${editing.name}? As contas dele saem junto deste navegador.`)) return
              setBusy(true)
              await removeProfile(editing.id)
            }}
            className="ml-auto min-h-[44px] cursor-pointer rounded-[10px] border border-[var(--danger)] bg-transparent px-4 text-[15px] font-semibold text-[var(--danger)] hover:bg-[var(--danger)] hover:text-[var(--bg)]"
          >
            Apagar perfil
          </button>
        )}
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

/** "Contas deste perfil": lista compacta, Remover e "+ Adicionar conta". */
function AccountsList() {
  const { profile } = useProfiles()
  const [busy, setBusy] = useState<string | null>(null)
  if (!profile) return null
  return (
    <section aria-labelledby="contas-titulo" className="space-y-3">
      <h2 id="contas-titulo" className="m-0 font-display text-[22px] font-semibold">Contas deste perfil</h2>
      {profile.accounts.length === 0 ? (
        <p className="m-0 text-soft" role="status">Nenhuma conta ainda.</p>
      ) : (
        <ul className="m-0 grid list-none gap-2 p-0">
          {profile.accounts.map((a) => {
            const apps = APPS.filter((x) => a.sessions[x] || a.expired.includes(x))
            const expired = a.expired.length > 0
            return (
              <li key={a.id} className="space-y-2 rounded-[12px] border border-outline bg-card px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="m-0 truncate font-semibold">{a.username}</p>
                    <p className="m-0 truncate text-sm text-soft">
                      {KINDS[a.kind].label} · {hostOf(a.server)} · {apps.map((x) => APP_LABEL[x]).join(', ')}
                      {expired && <strong className="text-[var(--warn-text)]"> · Expirou</strong>}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy === a.id}
                    aria-label={`Remover ${a.username} em ${hostOf(a.server)}`}
                    onClick={async () => {
                      if (!window.confirm(`Remover a conta ${a.username} em ${hostOf(a.server)}?`)) return
                      setBusy(a.id)
                      await removeCurrentAccount(a.id)
                      setBusy(null)
                    }}
                    className="min-h-[44px] cursor-pointer rounded-[8px] border-0 bg-transparent px-3 text-sm font-medium text-soft hover:text-text"
                  >
                    Remover
                  </button>
                </div>
                {apps
                  .filter((x) => profile.accounts.filter((o) => o.sessions[x]).length > 1 && a.sessions[x])
                  .map((x) => (
                    <p key={x} className="m-0 text-sm text-soft">
                      {APP_LABEL[x]}:{' '}
                      {activeAccount(profile, x)?.id === a.id ? (
                        <strong>em uso</strong>
                      ) : (
                        <button type="button" onClick={() => chooseAccount(a.id, x)} className="cursor-pointer border-0 bg-transparent p-0 text-sm font-medium text-text underline">
                          usar esta conta
                        </button>
                      )}
                    </p>
                  ))}
              </li>
            )
          })}
        </ul>
      )}
      <Link to="/contas/nova" className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-text no-underline hover:underline">
        <Plus className="h-4 w-4" aria-hidden="true" />
        Adicionar conta
      </Link>
    </section>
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
