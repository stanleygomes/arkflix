import { Pencil, Plus } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Avatar } from './Avatar'
import { switchTo, useProfiles } from '../lib/profileStore'

/** "Quem está usando?" (escolher) e "Gerenciar perfis" (editar): a mesma grade, dois modos. */
export function ProfileGrid() {
  const { state } = useProfiles()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const manage = params.get('gerenciar') === '1'

  const tile = 'group flex w-[132px] flex-col items-center gap-3 rounded-[14px] border-0 bg-transparent p-2 text-text no-underline cursor-pointer'
  const square = 'relative grid h-[120px] w-[120px] place-items-center overflow-hidden rounded-[14px] ring-2 ring-transparent transition group-hover:ring-ink group-focus-visible:ring-ink'

  return (
    <div className="pt-14 sm:pt-20 text-center">
      <h1 className="m-0 font-display text-[40px] sm:text-[52px] font-medium tracking-tight">{manage ? 'Gerenciar perfis' : 'Quem está usando?'}</h1>
      <ul className="m-0 mt-10 flex list-none flex-wrap justify-center gap-4 p-0 sm:gap-6">
        {state.profiles.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => (manage ? navigate(`/perfis/${p.id}`) : switchTo(p.id))}
              aria-label={manage ? `${p.name}, editar perfil` : undefined}
              className={tile}
            >
              <span className={square} style={{ background: p.color }}>
                <Avatar name={p.name} color={p.color} size={120} square />
                {manage && (
                  <span className="absolute inset-0 grid place-items-center bg-black/45 text-white" aria-hidden="true">
                    <Pencil className="h-7 w-7" />
                  </span>
                )}
              </span>
              <span className="max-w-full truncate text-[16px] font-medium text-soft group-hover:text-text">{p.name}</span>
            </button>
          </li>
        ))}
        <li>
          <Link to="/perfis/novo" className={tile}>
            <span className={`${square} border-2 border-dashed border-outline text-soft group-hover:text-text`}>
              <Plus className="h-10 w-10" aria-hidden="true" />
            </span>
            <span className="text-[16px] font-medium text-soft group-hover:text-text">Novo perfil</span>
          </Link>
        </li>
      </ul>
      <p className="mt-10 mb-0">
        <button
          type="button"
          onClick={() => setParams(manage ? {} : { gerenciar: '1' })}
          className="inline-flex min-h-[44px] items-center rounded-[10px] border border-outline bg-transparent px-6 text-[15px] font-medium text-text hover:border-control cursor-pointer"
        >
          {manage ? 'Pronto' : 'Gerenciar perfis'}
        </button>
      </p>
    </div>
  )
}
