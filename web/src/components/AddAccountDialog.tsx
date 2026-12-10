import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { LoginForm } from './LoginForm'

/** "Adicionar conta": o login (4 tipos) num modal. */
export function AddAccountDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'Tab' && box.current) {
        const f = [...box.current.querySelectorAll<HTMLElement>('button, input, a[href]')].filter((el) => !el.hasAttribute('disabled'))
        if (!f.length) return
        const first = f[0]
        const last = f[f.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      prev?.focus()
    }
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 px-4 py-[6vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div ref={box} role="dialog" aria-modal="true" aria-label="Adicionar conta" className="relative w-full max-w-[440px] rounded-[14px] border border-outline bg-bg p-5 text-text shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="absolute right-3 top-3 inline-flex h-[44px] w-[44px] items-center justify-center rounded-[8px] text-soft hover:bg-muted-bg hover:text-text cursor-pointer bg-transparent border-0"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
        <LoginForm heading="Adicionar conta" onDone={onDone} />
      </div>
    </div>
  )
}
