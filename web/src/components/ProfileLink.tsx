import { Link } from 'react-router-dom'
import { Avatar } from './Avatar'
import { useProfiles } from '../lib/profileStore'

/** Avatar do perfil no topo: um clique leva pra home (nada de menu). */
export function ProfileLink() {
  const { profile } = useProfiles()
  if (!profile) return null
  return (
    <Link
      to="/"
      state={{ hub: true }}
      aria-label={`Início, perfil ${profile.name}`}
      title={profile.name}
      className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-full no-underline hover:bg-muted-bg"
    >
      <Avatar name={profile.name} color={profile.color} size={32} />
    </Link>
  )
}
