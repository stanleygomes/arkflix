import { useState, type FormEvent } from 'react'
import { ArkflixLogin } from './ArkflixLogin'
import { KINDS, defaultServer, type ServerKind, type SignInResult } from '../lib/accounts'
import { signInAndRegister } from '../lib/profileStore'

const LAST_KEY = 'arkflix-last' // só tipo, servidor e usuário: nunca senha ou token

/** O último servidor e usuário deste tipo; de outro tipo não serve. */
function lastLogin(kind: ServerKind): { server: string; username: string } {
  const fallback = { server: defaultServer(), username: '' }
  try {
    const v = JSON.parse(localStorage.getItem(LAST_KEY) || '{}') as { kind?: string; server?: string; username?: string }
    if (v.kind !== kind) return fallback
    return { server: v.server || fallback.server, username: v.username || '' }
  } catch {
    return fallback
  }
}

/** Login no Arkflix; outro tipo só quando a tela pede (conta antiga cuja sessão expirou). Entrar guarda a conta no perfil. */
export function LoginForm({ heading, note, kind = 'arkflix', onDone }: { heading?: string; note?: string; kind?: ServerKind; onDone: (r: SignInResult) => void }) {
  const [initial] = useState(() => lastLogin(kind))
  const [server, setServer] = useState(initial.server)
  const [username, setUsername] = useState(initial.username)
  const [password, setPassword] = useState('')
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
    <ArkflixLogin
      heading={heading}
      note={note}
      hint={info.hint}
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
  )
}
