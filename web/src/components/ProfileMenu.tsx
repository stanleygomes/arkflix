import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Avatar } from './Avatar'
import { signOutProfile, switchProfile, useProfiles } from '../lib/profileStore'

const ITEM = 'flex min-h-[44px] w-full items-center rounded-[8px] px-3 text-left text-[15px] text-text no-underline hover:bg-muted-bg cursor-pointer bg-transparent border-0'

/** Avatar do perfil no topo, com o menu: trocar de perfil, Contas, Gerenciar perfis e Sair. */
export function ProfileMenu() {
  const { state, profile } = useProfiles()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        btn.current?.focus()
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = [...(box.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])]
        if (!items.length) return
        e.preventDefault()
        const at = items.indexOf(document.activeElement as HTMLElement)
        items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    box.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus()
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!profile) return null
  const close = () => setOpen(false)

  return (
    <div ref={box} className="relative">
      <button
        ref={btn}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Perfil: ${profile.name}`}
        title={profile.name}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-full hover:bg-muted-bg cursor-pointer bg-transparent border-0"
      >
        <Avatar name={profile.name} color={profile.color} size={32} />
      </button>
      {open && (
        <div role="menu" aria-label="Perfil" className="absolute right-0 top-[48px] z-50 w-[230px] rounded-[12px] border border-outline bg-card p-1.5 text-text shadow-2xl">
          <p className="m-0 flex items-center gap-2.5 px-3 pt-2 pb-2.5 text-sm font-semibold">
            <Avatar name={profile.name} color={profile.color} size={28} />
            <span className="truncate">{profile.name}</span>
          </p>
          {state.profiles.length > 1 && (
            <button type="button" role="menuitem" className={ITEM} onClick={() => switchProfile()}>
              Trocar de perfil
            </button>
          )}
          <Link to="/contas" role="menuitem" className={ITEM} onClick={close}>
            Contas
          </Link>
          <Link to="/contas/nova" role="menuitem" className={ITEM} onClick={close}>
            Adicionar conta
          </Link>
          <Link to="/perfis?gerenciar=1" role="menuitem" className={ITEM} onClick={close}>
            Gerenciar perfis
          </Link>
          <button
            type="button"
            role="menuitem"
            className={`${ITEM} border-t border-outline rounded-t-none mt-1`}
            onClick={() => {
              close()
              void signOutProfile()
            }}
          >
            Sair deste perfil
          </button>
        </div>
      )}
    </div>
  )
}
