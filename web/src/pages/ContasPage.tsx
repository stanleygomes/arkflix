import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Shell } from '../components/Shell'
import { APP_LABEL, KINDS, type AppId } from '../lib/accounts'
import { chooseAccount, removeCurrentAccount, useProfiles } from '../lib/profileStore'
import { APPS, activeAccount, type Account } from '../lib/profiles'

function host(server: string) {
  try {
    return new URL(server).host
  } catch {
    return server
  }
}

const btn = 'min-h-[44px] rounded-[8px] border border-outline px-3 text-sm font-medium hover:border-control cursor-pointer bg-transparent text-text'

export function ContasPage() {
  const { profile } = useProfiles()
  const [busy, setBusy] = useState<string | null>(null)

  async function remove(a: Account) {
    if (!window.confirm(`Remover a conta ${a.username} em ${host(a.server)}?`)) return
    setBusy(a.id)
    await removeCurrentAccount(a.id)
    setBusy(null)
  }

  return (
    <Shell>
      <div className="pt-8 space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="m-0 font-display text-[34px] font-medium tracking-tight">Contas</h1>
            <p className="mt-1 mb-0 text-soft">{profile ? `Servidores em que ${profile.name} está conectado.` : 'Crie um perfil entrando numa conta.'}</p>
          </div>
          <Link to="/contas/nova" className="inline-flex min-h-[44px] items-center rounded-[10px] bg-ink px-5 text-[15px] font-semibold text-on-ink no-underline hover:bg-ink-hover">
            Adicionar conta
          </Link>
        </header>

        {!profile || profile.accounts.length === 0 ? (
          <p className="m-0 text-soft" role="status">Nenhuma conta ainda. Adicione uma pra abrir músicas, jogos e filmes.</p>
        ) : (
          <ul className="m-0 grid list-none gap-3 p-0">
            {profile.accounts.map((a) => {
              const apps = APPS.filter((app) => a.sessions[app] || a.expired.includes(app))
              return (
                <li key={a.id} className="space-y-3 rounded-[12px] border border-outline bg-card px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="m-0 truncate font-semibold">{a.username}</p>
                      <p className="m-0 truncate text-sm text-soft">
                        {KINDS[a.kind].label} · {host(a.server)}
                      </p>
                      <p className="m-0 text-sm text-soft">{apps.map((x) => APP_LABEL[x]).join(', ')}</p>
                    </div>
                    <button
                      type="button"
                      disabled={busy === a.id}
                      onClick={() => void remove(a)}
                      aria-label={`Remover ${a.username} em ${host(a.server)}`}
                      className="min-h-[44px] rounded-[8px] px-3 text-sm font-medium text-soft hover:text-text cursor-pointer bg-transparent border-0"
                    >
                      Remover
                    </button>
                  </div>
                  <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                    {apps.map((app) => (
                      <AppState key={app} app={app} account={a} profileUsing={profile ? activeAccount(profile, app)?.id : undefined} />
                    ))}
                  </ul>
                </li>
              )
            })}
          </ul>
        )}

        <p className="m-0"><Link to="/" className="text-soft hover:text-text">Voltar ao início</Link></p>
      </div>
    </Shell>
  )
}

function AppState({ app, account, profileUsing }: { app: AppId; account: Account; profileUsing?: string }) {
  const expired = account.expired.includes(app)
  const label = expired ? 'Expirou' : profileUsing === account.id ? 'Em uso' : 'Ok'
  return (
    <li className="flex items-center gap-2 rounded-full bg-muted-bg py-1 pl-3 pr-1 text-sm">
      <span>
        {APP_LABEL[app]}: <strong className={expired ? 'text-[var(--warn-text)]' : ''}>{label}</strong>
      </span>
      {expired ? (
        <Link to="/contas/nova" className="inline-flex min-h-[32px] items-center rounded-full px-3 text-sm font-medium text-text underline">
          Entrar de novo
        </Link>
      ) : label === 'Ok' ? (
        <button type="button" onClick={() => chooseAccount(account.id, app)} className={`${btn} !min-h-[32px] !rounded-full`}>
          Usar
        </button>
      ) : null}
    </li>
  )
}
