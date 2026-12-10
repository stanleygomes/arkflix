import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useArk } from '../lib/useArk'

/** No arkflix-server a administração é uma tela só (/servidor); nos servidores de terceiros, a de cada app. */
export function ArkAdminRedirect({ children }: { children: ReactNode }) {
  const a = useArk()
  if (a.loading) return null
  return a.isArk ? <Navigate to="/servidor" replace /> : children
}
