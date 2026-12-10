import { Link } from 'react-router-dom'
import { Shell } from '../components/Shell'

export function NotFoundPage() {
  return (
    <Shell>
      <div className="pt-16 text-center">
        <h1 className="m-0 font-display text-[40px] font-medium">Não encontrado</h1>
        <p className="mt-2 text-soft">Essa página não existe.</p>
        <Link to="/" className="text-accent">
          Voltar ao início
        </Link>
      </div>
    </Shell>
  )
}
