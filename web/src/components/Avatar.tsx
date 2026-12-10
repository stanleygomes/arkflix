import { initial } from '../lib/profiles'

/** Avatar de perfil: letra sobre uma cor (sem personagens). */
export function Avatar({ name, color, size = 36, square = false }: { name: string; color: string; size?: number; square?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-grid shrink-0 select-none place-items-center ${square ? 'rounded-[14px]' : 'rounded-full'} font-display font-semibold text-[#1F1E1B]`}
      style={{ width: size, height: size, background: color, fontSize: Math.round(size * 0.46) }}
    >
      {initial(name)}
    </span>
  )
}
