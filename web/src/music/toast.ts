// Avisos curtos ("3 músicas adicionadas a cash"): um por vez, somem sozinhos.
import { useSyncExternalStore } from 'react'

export type ToastKind = 'ok' | 'error'
export interface Toast {
  id: number
  text: string
  kind: ToastKind
}

let current: Toast | null = null
let seq = 0
let timer: number | undefined
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((fn) => fn())
}

export function toast(text: string, kind: ToastKind = 'ok') {
  current = { id: ++seq, text, kind }
  emit()
  window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    current = null
    emit()
  }, kind === 'error' ? 5000 : 3000)
}

export function useToast(): Toast | null {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    () => current,
    () => null,
  )
}
