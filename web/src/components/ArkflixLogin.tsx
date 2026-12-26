import { Eye, EyeOff, LoaderCircle, Lock, Server, User } from 'lucide-react'
import { useState, type FormEvent } from 'react'

export interface ArkflixLoginProps {
  heading?: string
  note?: string
  /** o que essa conta abre, embaixo do botão */
  hint: string
  serverLabel: string
  serverPlaceholder: string
  server: string
  onServerChange: (value: string) => void
  username: string
  onUsernameChange: (value: string) => void
  password: string
  onPasswordChange: (value: string) => void
  ready: boolean
  busy: boolean
  error: string | null
  submitLabel?: string
  busyLabel?: string
  onSubmit: (e: FormEvent) => void
}

const INPUT_CLS =
  'h-[46px] w-full rounded-[10px] border border-outline bg-card/55 pl-10 pr-3.5 text-[15px] text-text placeholder:text-soft/75 outline-none transition-colors focus:border-accent focus:bg-bg focus:ring-3 focus:ring-accent/15'

export function ArkflixLogin({
  heading,
  note,
  hint,
  serverLabel,
  serverPlaceholder,
  server,
  onServerChange,
  username,
  onUsernameChange,
  password,
  onPasswordChange,
  ready,
  busy,
  error,
  submitLabel = 'Entrar',
  busyLabel = 'Entrando…',
  onSubmit,
}: ArkflixLoginProps) {
  const [showPass, setShowPass] = useState(false)

  return (
    <>
      <div className="flex flex-col items-center justify-center py-6">
        <div className="w-full max-w-[380px]">
          {heading && (
            <header className="mb-7 text-center">
              <h2 className="m-0 text-[22px] sm:text-[24px] font-bold leading-[1.2] tracking-tight text-text">{heading}</h2>
              {note && <p className="mt-2 mb-0 text-[15px] leading-relaxed text-soft">{note}</p>}
            </header>
          )}

          <form onSubmit={onSubmit} className="grid gap-3" noValidate>
            <div className="group relative flex items-center">
              <Server
                className="pointer-events-none absolute left-3.5 h-[17px] w-[17px] text-soft transition-colors group-focus-within:text-accent"
                aria-hidden="true"
              />
              <input
                className={INPUT_CLS}
                type="url"
                inputMode="url"
                autoComplete="url"
                aria-label={serverLabel}
                placeholder={`Servidor (ex.: ${serverPlaceholder})`}
                value={server}
                onChange={(e) => onServerChange(e.target.value)}
                autoFocus
                required
                spellCheck={false}
                autoCapitalize="none"
              />
            </div>

            <div className="group relative flex items-center">
              <User
                className="pointer-events-none absolute left-3.5 h-[17px] w-[17px] text-soft transition-colors group-focus-within:text-accent"
                aria-hidden="true"
              />
              <input
                className={INPUT_CLS}
                autoComplete="username"
                aria-label="Usuário"
                placeholder="Usuário"
                value={username}
                onChange={(e) => onUsernameChange(e.target.value)}
                required
                spellCheck={false}
                autoCapitalize="none"
              />
            </div>

            <div className="group relative flex items-center">
              <Lock
                className="pointer-events-none absolute left-3.5 h-[17px] w-[17px] text-soft transition-colors group-focus-within:text-accent"
                aria-hidden="true"
              />
              <input
                className={`${INPUT_CLS} pr-11`}
                type={showPass ? 'text' : 'password'}
                autoComplete="current-password"
                aria-label="Senha"
                placeholder="Senha"
                value={password}
                onChange={(e) => onPasswordChange(e.target.value)}
                required
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Esconder senha' : 'Mostrar senha'}
                aria-pressed={showPass}
                className="absolute right-1.5 grid h-8 w-8 place-items-center rounded-[7px] text-soft transition-colors hover:bg-muted-bg hover:text-text cursor-pointer"
              >
                {showPass ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
              </button>
            </div>

            {error && (
              <p
                role="alert"
                className="m-0 rounded-[10px] border border-[var(--error-border)] bg-[var(--error-bg)] px-3.5 py-2.5 text-center text-[13px] leading-snug text-[var(--error-text)]"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              aria-busy={busy}
              className={`mt-1 flex h-[46px] w-full items-center justify-center gap-2 rounded-[10px] text-[15px] font-semibold transition-colors cursor-pointer disabled:cursor-wait disabled:opacity-65 ${
                ready ? 'bg-ink text-on-ink hover:bg-ink-hover' : 'border border-outline bg-muted-bg text-soft hover:border-control'
              }`}
            >
              {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              {busy ? busyLabel : submitLabel}
            </button>
          </form>

          <p className="mt-5 mb-0 text-center text-[13px] leading-relaxed text-soft">
            {hint}
          </p>
        </div>
      </div>
    </>
  )
}
