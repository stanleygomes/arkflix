import { useEffect, useSyncExternalStore } from 'react'
import { COMPACT } from '../../components/MiniPlayer'
import { useArk } from '../../lib/useArk'
import { useCastState } from './CastButton'
import { CastMini } from './CastMini'
import { CastSheet } from './CastSheet'
import { showMini } from './machine'
import { initCast } from './sdk'

const query = () => (typeof matchMedia === 'function' ? matchMedia(COMPACT) : null)
function onCompactChange(fn: () => void) {
  const q = query()
  q?.addEventListener('change', fn)
  return () => q?.removeEventListener('change', fn)
}

/** Carrega o SDK quando há arkflix-server (uma vez) e mostra a barra enquanto transmite; na tela estreita ela abre a folha. */
export function CastBar() {
  const { isArk } = useArk()
  const s = useCastState()
  const compact = useSyncExternalStore(onCompactChange, () => !!query()?.matches, () => false)
  useEffect(() => {
    if (isArk) void initCast()
  }, [isArk])
  if (!showMini(s)) return null
  return compact ? <CastSheet /> : <CastMini />
}
