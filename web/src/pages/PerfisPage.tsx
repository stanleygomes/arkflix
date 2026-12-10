import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Avatar } from '../components/Avatar'
import { Shell } from '../components/Shell'
import { addProfile, recolor, removeProfile, renameCurrent, switchTo, useProfiles } from '../lib/profileStore'
import { COLORS, type Profile } from '../lib/profiles'

function ProfileRow({ p, current }: { p: Profile; current: boolean }) {
  const [name, setName] = useState(p.name)
  const [busy, setBusy] = useState(false)
  return (
    <li className="space-y-3 rounded-[12px] border border-outline bg-card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={name || p.name} color={p.color} size={48} />
        <label className="min-w-[160px] flex-1">
          <span className="sr-only">Nome do perfil</span>
          <input
            value={name}
            maxLength={24}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => (name.trim() ? renameCurrent(p.id, name) : setName(p.name))}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            aria-label={`Nome do perfil ${p.name}`}
            className="h-[44px] w-full rounded-[10px] border border-outline bg-bg px-3 text-[15px] text-text outline-none focus:border-accent"
          />
        </label>
        {current ? (
          <span className="rounded-full bg-muted-bg px-2.5 py-1 text-xs font-semibold text-soft">Em uso</span>
        ) : (
          <button type="button" onClick={() => switchTo(p.id)} className="min-h-[44px] rounded-[8px] border border-outline px-3 text-sm font-medium hover:border-control cursor-pointer bg-transparent text-text">
            Usar este perfil
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (!window.confirm(`Apagar o perfil ${p.name} e as contas dele neste navegador?`)) return
            setBusy(true)
            await removeProfile(p.id)
          }}
          className="min-h-[44px] rounded-[8px] px-3 text-sm font-medium text-soft hover:text-text cursor-pointer bg-transparent border-0"
          aria-label={`Apagar o perfil ${p.name}`}
        >
          Apagar
        </button>
      </div>
      <div role="radiogroup" aria-label={`Cor do perfil ${p.name}`} className="flex flex-wrap gap-2">
        {COLORS.map((c, i) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={p.color === c}
            aria-label={`Cor ${i + 1}`}
            onClick={() => recolor(p.id, c)}
            className={`h-[44px] w-[44px] cursor-pointer rounded-full border-2 ${p.color === c ? 'border-ink' : 'border-transparent'}`}
            style={{ background: c }}
          />
        ))}
      </div>
    </li>
  )
}

export function PerfisPage() {
  const { state } = useProfiles()
  const [name, setName] = useState('')

  return (
    <Shell wide>
      <div className="pt-8 space-y-6">
        <header>
          <h1 className="m-0 font-display text-[34px] font-medium tracking-tight">Gerenciar perfis</h1>
          <p className="mt-1 mb-0 text-soft">Cada perfil tem as próprias contas neste navegador.</p>
        </header>

        <ul className="m-0 grid list-none gap-3 p-0">
          {state.profiles.map((p) => (
            <ProfileRow key={p.id} p={p} current={p.id === state.current} />
          ))}
        </ul>

        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!name.trim()) return
            addProfile(name)
            setName('')
          }}
        >
          <label className="min-w-[200px] flex-1">
            <span className="sr-only">Nome do novo perfil</span>
            <input
              value={name}
              maxLength={24}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nome do novo perfil"
              className="h-[44px] w-full rounded-[10px] border border-outline bg-bg px-3 text-[15px] text-text outline-none focus:border-accent"
            />
          </label>
          <button type="submit" disabled={!name.trim()} className="min-h-[44px] rounded-[10px] bg-ink px-5 text-[15px] font-semibold text-on-ink hover:bg-ink-hover disabled:opacity-50 cursor-pointer border-0">
            Criar perfil
          </button>
        </form>

        <p className="m-0"><Link to="/" className="text-soft hover:text-text">Voltar ao início</Link></p>
      </div>
    </Shell>
  )
}
