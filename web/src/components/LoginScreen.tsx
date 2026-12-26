import { useState, type ReactNode } from 'react'
import { LoginForm } from './LoginForm'
import { APP_LABEL, type ServerKind, type SignInResult } from '../lib/accounts'

export function Brand() {
  return (
    <header className="text-center">
      <h1 className="m-0 font-display text-[44px] sm:text-[56px] font-medium leading-[1.05] tracking-tight">Arkflix</h1>
      <p className="mx-auto mt-3 mb-0 max-w-[40ch] text-[17px] text-soft">Sua mídia preservada. A bordo, a salvo.</p>
    </header>
  )
}

/** A tela de login (logo, slogan e formulário do Arkflix), igual na home e em "Adicionar conta". */
export function LoginScreen({
  heading,
  note,
  onDone,
  footer,
  kind,
}: {
  kind?: ServerKind
  heading?: string
  note?: string
  onDone: (r: SignInResult) => void
  footer?: ReactNode
}) {
  const [warning, setWarning] = useState<string | null>(null)
  return (
    <div className="pt-10 sm:pt-14">
      <Brand />
      <section aria-label="Entrar" className="mx-auto mt-4 max-w-[380px]">
        <LoginForm
          heading={heading}
          note={note}
          kind={kind}
          onDone={(r) => {
            if (r.failed.length === 0) return onDone(r)
            setWarning(r.failed.map((f) => `${APP_LABEL[f.app]}: ${f.message}`).join(' · '))
          }}
        />
        {warning && (
          <p role="status" className="mt-2 mb-0 rounded-[10px] border border-[var(--warn-border)] bg-[var(--warn-bg)] px-3.5 py-2.5 text-center text-[13px] text-[var(--warn-text)]">
            Alguns apps não abriram. {warning}
          </p>
        )}
        {footer}
      </section>
    </div>
  )
}
