// Folha do Cast no celular (padrão iOS): estado aberta/minimizada e a decisão
// do gesto. Só lógica, testável sem navegador.
import { useSyncExternalStore } from 'react'

export type SheetState = 'open' | 'min'

let state: SheetState = 'min'
const subs = new Set<() => void>()
export const getSheet = () => state
export function setSheet(next: SheetState) {
  if (next === state) return
  state = next
  subs.forEach((f) => f())
}
export const useSheet = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), getSheet, getSheet)

/** Quanto a folha precisa andar (fração da altura) ou a velocidade (px/ms) pra trocar de estado. */
export const SNAP_DISTANCE = 0.25
export const SNAP_VELOCITY = 0.5

/**
 * Solta o gesto: `dy` é o quanto arrastou pra baixo (negativo = pra cima),
 * `vy` a velocidade final (px/ms, positivo = pra baixo), `height` a altura da folha.
 * Um empurrão rápido vale mais que a distância (inércia).
 */
export function settle(from: SheetState, dy: number, vy: number, height: number): SheetState {
  if (height <= 0) return from
  const far = Math.abs(dy) / height > SNAP_DISTANCE
  if (from === 'open') {
    if (vy > SNAP_VELOCITY) return 'min'
    if (vy < -SNAP_VELOCITY) return 'open'
    return dy > 0 && far ? 'min' : 'open'
  }
  if (vy < -SNAP_VELOCITY) return 'open'
  if (vy > SNAP_VELOCITY) return 'min'
  return dy < 0 && far ? 'open' : 'min'
}

/** Com a folha seguindo o dedo, o deslocamento nunca passa do limite (borracha pra cima). */
export function follow(from: SheetState, dy: number, height: number): number {
  if (from === 'open') return dy < 0 ? dy / 6 : Math.min(dy, height)
  return dy > 0 ? dy / 6 : Math.max(dy, -height)
}

/** Transmitir de verdade (não recarregar a página): no celular abre a folha. */
export function openSheetIfMobile() {
  if (typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches) setSheet('open')
}
