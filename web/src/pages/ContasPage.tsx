import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AddAccountDialog } from '../components/AddAccountDialog'
import { Shell } from '../components/Shell'
import { APP_LABEL, KINDS, type AppId } from '../lib/accounts'
import { chooseAccount, removeCurrentAccount, useProfiles } from '../lib/profileStore'
import { APPS, activeAccount, type Account } from '../lib/profiles'

const GROUPS: Array<{ app: AppId; title: string }> = APPS.map((app) => ({ app, title: APP_LABEL[app] }))

function host(server: string) {
  try {
    return new URL(server).host
  } catch {
    return server
  }
}

export function ContasPage() {
  const { profile } = useProfiles()
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  async function remove(a: Account) {
    if (!window.confirm(`Remover a conta ${a.username} em ${host(a.server)}?`)) return
    setBusy(a.id)
    await removeCurrentAccount(a.id)
    setBusy(null)
  }

  return (
    <Shell wide>
      <div className="pt-8 space-y-8">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="m-0 font-display text-[34px] font-medium tracking-tight">Contas</h1>
            <p className="mt-1 mb-0 text-soft">{profile ? `Servidores em que ${profile.name} está conectado.` : 'Crie um perfil entrando numa conta.'}</p>
          </div>
          <button type="button" onClick={() => setAdding(true)} className="min-h-[44px] rounded-[10px] bg-ink px-5 text-[15px] font-semibold text-on-ink hover:bg-ink-hover cursor-pointer border-0">
            Adicionar conta
          </button>
        </header>

        {!profile || profile.accounts.length === 0 ? (
          <p className="m-0 text-soft" role="status">Nenhuma conta ainda. Adicione uma pra abrir músicas, jogos e filmes.</p>
        ) : (
          GROUPS.map(({ app, title }) => {
            const list = profile.accounts.filter((a) => a.sessions[app] || a.expired.includes(app))
            if (!list.length) return null
            const using = activeAccount(profile, app)?.id
            return (
              <section key={app} aria-labelledby={`g-${app}`} className="space-y-2">
                <h2 id={`g-${app}`} className="m-0 font-display text-[22px] font-semibold">{title}</h2>
                <ul className="m-0 grid list-none gap-2 p-0">
                  {list.map((a) => {
                    const expired = a.expired.includes(app)
                    return (
                      <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-outline bg-card px-4 py-3">
                        <div className="min-w-0">
                          <p className="m-0 truncate font-semibold">{a.username}</p>
                          <p className="m-0 truncate text-sm text-soft">
                            {KINDS[a.kind].label} · {host(a.server)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${expired ? 'bg-[var(--warn-bg)] text-[var(--warn-text)]' : 'bg-muted-bg text-soft'}`}
                          >
                            {expired ? 'Expirou' : using === a.id ? 'Em uso' : 'Ok'}
                          </span>
                          {!expired && using !== a.id && (
                            <button type="button" onClick={() => chooseAccount(a.id, app)} className="min-h-[44px] rounded-[8px] border border-outline px-3 text-sm font-medium hover:border-control cursor-pointer bg-transparent text-text">
                              Usar
                            </button>
                          )}
                          {expired && (
                            <button type="button" onClick={() => setAdding(true)} className="min-h-[44px] rounded-[8px] border border-outline px-3 text-sm font-medium hover:border-control cursor-pointer bg-transparent text-text">
                              Entrar de novo
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy === a.id}
                            onClick={() => void remove(a)}
                            aria-label={`Remover ${a.username} (${title})`}
                            className="min-h-[44px] rounded-[8px] px-3 text-sm font-medium text-soft hover:text-text cursor-pointer bg-transparent border-0"
                          >
                            Remover
                          </button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })
        )}

        <p className="m-0"><Link to="/" className="text-soft hover:text-text">Voltar ao início</Link></p>
      </div>
      {adding && <AddAccountDialog onClose={() => setAdding(false)} onDone={() => setAdding(false)} />}
    </Shell>
  )
}
