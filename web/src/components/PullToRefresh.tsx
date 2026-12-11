import { useQueryClient } from '@tanstack/react-query'
import { ArrowDown, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import './pull.css'

const TRIGGER = 72 // px puxados (já com a resistência) pra atualizar
const MAX = 110

/** Resistência do puxão: anda menos que o dedo, como no iOS. */
export function pullDistance(dy: number): number {
  if (dy <= 0) return 0
  return Math.min(MAX, dy * 0.5)
}

/**
 * Puxar pra atualizar no celular: com a página no topo, arrastar pra baixo e
 * soltar recarrega os dados da tela (as consultas ativas), sem recarregar a
 * página: player e Cast seguem tocando. O do navegador fica desligado pra não
 * disparar dois.
 */
export function PullToRefresh() {
  const qc = useQueryClient()
  const [pull, setPull] = useState(0)
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState(false)
  const start = useRef<{ x: number; y: number } | null>(null)
  const dist = useRef(0)
  const busyRef = useRef(false)

  useEffect(() => {
    const html = document.documentElement
    html.classList.add('has-pull')

    const blocked = (t: EventTarget | null) =>
      document.body.style.overflow === 'hidden' ||
      (t instanceof Element && !!t.closest('[role="dialog"], .cx-sheet, input, textarea, select, [data-no-pull]'))

    const onStart = (e: TouchEvent) => {
      if (busyRef.current || e.touches.length !== 1 || window.scrollY > 0 || blocked(e.target)) {
        start.current = null
        return
      }
      start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      dist.current = 0
    }
    const onMove = (e: TouchEvent) => {
      const s = start.current
      if (!s) return
      const dx = e.touches[0].clientX - s.x
      const dy = e.touches[0].clientY - s.y
      // rolagem de fileira (pro lado) ou subindo: não é puxão
      if (dist.current === 0 && (Math.abs(dx) > Math.abs(dy) || dy < 0)) {
        start.current = null
        return
      }
      if (window.scrollY > 0) return
      dist.current = pullDistance(dy)
      setDrag(true)
      setPull(dist.current)
      if (dy > 0 && e.cancelable) e.preventDefault()
    }
    const onEnd = () => {
      if (!start.current) return
      start.current = null
      setDrag(false)
      if (dist.current >= TRIGGER) {
        busyRef.current = true
        setBusy(true)
        setPull(TRIGGER)
        void qc.refetchQueries({ type: 'active' }).finally(() => {
          busyRef.current = false
          setBusy(false)
          setPull(0)
        })
      } else setPull(0)
      dist.current = 0
    }

    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend', onEnd)
    window.addEventListener('touchcancel', onEnd)
    return () => {
      html.classList.remove('has-pull')
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onEnd)
    }
  }, [qc])

  const ready = pull >= TRIGGER
  return (
    <div
      className={`ark-pull ${pull || busy ? 'is-on' : ''} ${drag ? 'is-drag' : ''}`}
      style={{ transform: `translate(-50%, ${pull - 48}px)` }}
      role="status"
      aria-live="polite"
    >
      {busy ? (
        <>
          <LoaderCircle className="animate-spin" aria-hidden="true" />
          <span className="sr-only">Atualizando</span>
        </>
      ) : (
        <ArrowDown aria-hidden="true" style={{ transform: `rotate(${ready ? 180 : 0}deg)` }} />
      )}
    </div>
  )
}
