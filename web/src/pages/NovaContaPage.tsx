import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { LoginScreen } from '../components/LoginScreen'
import { Shell } from '../components/Shell'
import { useProfiles } from '../lib/profileStore'

/** "Adicionar conta": a mesma tela de login da home, só com o contexto trocado. */
export function NovaContaPage() {
  const { profile } = useProfiles()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const raw = params.get('next')
  const next = raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/contas'

  return (
    <Shell wide bare>
      <LoginScreen
        heading="Adicionar conta"
        note={profile ? `A conta entra no perfil ${profile.name}.` : undefined}
        onDone={() => navigate(next, { replace: true })}
        footer={
          <p className="mt-4 mb-0 text-center">
            <Link to="/contas" className="inline-flex min-h-[44px] items-center text-sm font-medium text-soft hover:text-text">
              Voltar pras contas
            </Link>
          </p>
        }
      />
    </Shell>
  )
}
