import { Link, useSearchParams } from 'react-router-dom'
import { LoginScreen } from '../components/LoginScreen'
import { Shell } from '../components/Shell'
import { KINDS, type ServerKind } from '../lib/accounts'
import { useProfiles } from '../lib/profileStore'

const BY_SERVICE: Record<string, ServerKind> = { music: 'navidrome', games: 'romm', cinema: 'jellyfin' }

/** "Entrar com outra conta": a mesma tela de login da home. A conta vira um perfil novo. */
export function EntrarPage() {
  const { state } = useProfiles()
  const [params] = useSearchParams()
  const tipo = params.get('tipo') ?? ''
  const kind = tipo in KINDS ? (tipo as ServerKind) : BY_SERVICE[tipo]
  const raw = params.get('next')
  const next = raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : ''

  return (
    <Shell wide bare>
      <LoginScreen
        heading="Entrar com outra conta"
        kind={kind}
        note={state.profiles.length ? 'A conta vira um perfil neste navegador.' : undefined}
        // recomeça do zero: nada do perfil anterior (cache, player) fica pra trás
        onDone={() => window.location.assign(import.meta.env.BASE_URL + next.replace(/^\//, ''))}
        footer={
          <p className="mt-4 mb-0 text-center">
            <Link to="/" className="inline-flex min-h-[44px] items-center text-sm font-medium text-soft hover:text-text">
              Voltar
            </Link>
          </p>
        }
      />
    </Shell>
  )
}
