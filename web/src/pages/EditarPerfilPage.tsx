import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { Avatar } from '../components/Avatar'
import { Shell } from '../components/Shell'
import { APP_LABEL, KINDS } from '../lib/accounts'
import { addProfile, recolor, removeProfile, renameCurrent, useProfiles } from '../lib/profileStore'
import { APPS, COLORS, type Profile } from '../lib/profiles'

const BACK = '/perfis?gerenciar=1'

function host(server: string) {
  try {
    return new URL(server).host
  } catch {
    return server
  }
}

export function EditarPerfilPage() {
  const { id } = useParams()
  const { state } = useProfiles()
  const existing = id ? state.profiles.find((p) => p.id === id) : undefined
  if (id && !existing) return <Navigate to={BACK} replace />
  return <Editor key={id ?? 'novo'} profile={existing} isCurrent={!!existing && existing.id === state.current} />
}

function Editor({ profile, isCurrent }: { profile?: Profile; isCurrent: boolean }) {
  const navigate = useNavigate()
  const [name, setName] = useState(profile?.name ?? '')
  const [color, setColor] = useState(profile?.color ?? COLORS[Math.floor(Math.random() * COLORS.length)])
  const [busy, setBusy] = useState(false)
  const valid = name.trim().length > 0

  function save() {
    if (!valid) return
    if (profile) {
      renameCurrent(profile.id, name)
      recolor(profile.id, color)
    } else {
      addProfile(name, color)
    }
    navigate(BACK)
  }

  async function erase() {
    if (!profile) return
    if (!window.confirm(`Apagar o perfil ${profile.name}? As contas dele saem junto deste navegador.`)) return
    setBusy(true)
    await removeProfile(profile.id)
    navigate(BACK, { replace: true })
  }

  return (
    <Shell>
      <form
        className="pt-8 space-y-8"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <h1 className="m-0 font-display text-[34px] font-medium tracking-tight">{profile ? 'Editar perfil' : 'Novo perfil'}</h1>

        <div className="flex flex-wrap items-start gap-6">
          <Avatar name={name || '?'} color={color} size={120} square />
          <div className="min-w-[240px] flex-1 space-y-5">
            <label className="block">
              <span className="mb-1.5 block text-sm font-semibold">Nome</span>
              <input
                value={name}
                maxLength={24}
                autoFocus
                onChange={(e) => setName(e.target.value)}
                className="h-[46px] w-full rounded-[10px] border border-outline bg-card px-3.5 text-[15px] text-text outline-none focus:border-accent"
              />
            </label>
            <div role="radiogroup" aria-label="Cor">
              <span className="mb-1.5 block text-sm font-semibold" aria-hidden="true">Cor</span>
              <div className="flex flex-wrap gap-2">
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
            </div>
          </div>
        </div>

        {profile && (
          <section aria-label="Contas do perfil" className="space-y-2">
            <h2 className="m-0 font-display text-[22px] font-semibold">Contas</h2>
            {profile.accounts.length === 0 ? (
              <p className="m-0 text-soft">Nenhuma conta neste perfil.</p>
            ) : (
              <ul className="m-0 grid list-none gap-2 p-0">
                {profile.accounts.map((a) => (
                  <li key={a.id} className="rounded-[12px] border border-outline bg-card px-4 py-2.5 text-sm">
                    <span className="font-semibold">{a.username}</span> <span className="text-soft">· {KINDS[a.kind].label} · {host(a.server)}</span>
                    <span className="block text-soft">
                      {APPS.filter((x) => a.sessions[x] || a.expired.includes(x)).map((x) => APP_LABEL[x]).join(', ')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {isCurrent ? (
              <Link to="/contas" className="inline-flex min-h-[44px] items-center text-[15px] font-medium text-text">
                Gerenciar contas →
              </Link>
            ) : (
              <p className="m-0 text-sm text-soft">Entre neste perfil pra gerenciar as contas.</p>
            )}
          </section>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={!valid} className="min-h-[46px] rounded-[10px] bg-ink px-6 text-[15px] font-semibold text-on-ink hover:bg-ink-hover disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer border-0">
            Salvar
          </button>
          <Link to={BACK} className="inline-flex min-h-[46px] items-center rounded-[10px] border border-outline px-6 text-[15px] font-medium text-text no-underline hover:border-control">
            Cancelar
          </Link>
        </div>

        {profile && (
          <div className="border-t border-outline pt-6">
            <button
              type="button"
              disabled={busy}
              onClick={() => void erase()}
              className="min-h-[44px] rounded-[10px] border border-[var(--danger)] bg-transparent px-5 text-[15px] font-semibold text-[var(--danger)] hover:bg-[var(--danger)] hover:text-[var(--bg)] cursor-pointer"
            >
              Apagar perfil
            </button>
          </div>
        )}
      </form>
    </Shell>
  )
}
