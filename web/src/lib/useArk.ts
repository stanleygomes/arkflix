import { useQuery } from '@tanstack/react-query'
import { ark, arkCredentials, probeArk, type ArkInfo } from './ark'

export interface ArkState {
  /** null = ainda checando (ou sem sessão) */
  info: ArkInfo | null
  isArk: boolean
  isAdmin: boolean
  loading: boolean
}

/** O servidor das sessões abertas é um arkflix-server? E o usuário é admin nele? */
export function useArk(): ArkState {
  const root = arkCredentials()?.root ?? ''
  const info = useQuery({ queryKey: ['ark', 'info', root], queryFn: () => probeArk(root), enabled: !!root, staleTime: 5 * 60_000 })
  const isArk = !!info.data
  const me = useQuery({
    queryKey: ['ark', 'me', root],
    queryFn: () => ark<{ admin: boolean }>('/me'),
    enabled: isArk,
    staleTime: 5 * 60_000,
    retry: false,
  })
  return { info: info.data ?? null, isArk, isAdmin: isArk && !!me.data?.admin, loading: !!root && (info.isLoading || (isArk && me.isLoading)) }
}
