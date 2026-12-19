import { Cast } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useArk } from '../../lib/useArk'
import type { Item } from '../api'
import { resumeSeconds } from './sdk'
import { castItem, getCast, initCast, isCastReady, subscribeCast } from './sdk'

export const useCastState = () => useSyncExternalStore(subscribeCast, getCast, getCast)
const useReady = () => useSyncExternalStore(subscribeCast, isCastReady, () => false)

/** Botão "Transmitir": só aparece no Chrome/Edge, com o arkflix-server (o link de stream é dele). */
export function CastButton({ item, from, className = 'am-icon-btn cx-round', onStarted }: { item: Item; from?: () => number; className?: string; onStarted?: () => void }) {
  const ready = useReady()
  const { isArk } = useArk()
  const cast = useCastState()
  const [error, setError] = useState('')
  useEffect(() => {
    if (isArk) void initCast()
  }, [isArk])
  if (!ready || !isArk) return null
  const active = cast.phase !== 'off' && cast.phase !== 'connecting' && cast.media?.itemId === item.Id
  return (
    <>
      <button
        type="button"
        className={`${className} ${active ? 'is-on' : ''}`}
        title="Transmitir pro Chromecast"
        aria-label="Transmitir pro Chromecast"
        aria-pressed={active}
        onClick={async () => {
          setError('')
          try {
            // onStarted roda assim que o pedido sai pra TV (pausa o player local)
            await castItem(item, from ? from() : resumeSeconds(item), false, onStarted)
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e)
            if (!/cancel|Nenhum Chromecast/i.test(msg)) setError(msg)
          }
        }}
      >
        <Cast className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>
      {error && (
        <span role="alert" className="text-sm text-[var(--danger)]">
          {error}
        </span>
      )}
    </>
  )
}
