import { useState, type FormEvent } from 'react'
import { ArkflixLogin } from './ArkflixLogin'
import { KINDS, defaultServer, type ServerKind, type SignInResult } from '../lib/accounts'
import { signInAndRegister } from '../lib/profileStore'
import { useRadioGroup } from '../lib/useRadioGroup'

const LAST_KEY = 'arkflix-last' // só tipo, servidor e usuário: nunca senha ou token
const KIND_ORDER: ServerKind[] = ['arkflix', 'jellyfin', 'navidrome', 'romm']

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

/** Login com os 4 tipos de servidor; entrar guarda a conta no perfil atual. */
export function LoginForm({ heading = 'Entre na sua conta', note, kind: forced, onDone }: { heading?: string; note?: string; kind?: ServerKind; onDone: (r: SignInResult) => void }) {
  const initial = lastLogin()
  const [kind, setKind] = useState<ServerKind>(forced ?? initial.kind)
  const [server, setServer] = useState(forced && forced !== initial.kind ? defaultServer() : initial.server)
  const [username, setUsername] = useState(initial.username)
  const [password, setPassword] = useState('')
  const pick = (k: ServerKind) => {
    setKind(k)
    setError(null)
  }
  const radio = useRadioGroup(KIND_ORDER.length, KIND_ORDER.indexOf(kind), (i) => pick(KIND_ORDER[i]))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ready = !!server.trim() && !!username.trim() && !!password
  const info = KINDS[kind]

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!ready) {
      setError('Preencha servidor, usuário e senha.')
      return
    }
    setError(null)
    setBusy(true)
    try {
      const r = await signInAndRegister(kind, server, username.trim(), password)
      try {
        localStorage.setItem(LAST_KEY, JSON.stringify({ kind, server: server.trim(), username: username.trim() }))
      } catch {
        /* modo privado */
      }
      setPassword('')
      setBusy(false)
      onDone(r)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao entrar.')
      setBusy(false)
    }
  }

  return (
    <>
      <div role="radiogroup" aria-label="Tipo de servidor" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {KIND_ORDER.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            {...radio(KIND_ORDER.indexOf(k))}
            onClick={() => pick(k)}
            className={`min-h-[44px] rounded-[10px] border px-2 text-[14px] font-semibold cursor-pointer transition-colors ${
              kind === k ? 'border-ink bg-ink text-on-ink' : 'border-outline bg-card text-soft hover:border-control hover:text-text'
            }`}
          >
            {KINDS[k].label}
          </button>
        ))}
      </div>
      <ArkflixLogin
        appName=""
        appIcon={null}
        heading={heading}
        subtitle={note ? `${note} ${info.hint}` : info.hint}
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
        onSubmit={submit}
      />
    </>
  )
}
