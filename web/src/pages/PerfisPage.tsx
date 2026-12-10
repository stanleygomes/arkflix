import { Shell } from '../components/Shell'
import { ProfileGrid } from '../components/ProfileGrid'

/** /perfis é a mesma grade de "Quem está usando?", com o modo Gerenciar em ?gerenciar=1. */
export function PerfisPage() {
  return (
    <Shell wide bare>
      <ProfileGrid />
    </Shell>
  )
}
