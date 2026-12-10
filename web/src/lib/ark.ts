// API própria do arkflix-server (/api/v1): só existe quando o servidor é um
// arkflix-server (Jellyfin, Navidrome e RomM de verdade não têm). A tela do
// servidor usa isto; contra um servidor de terceiros, cada app segue com a API
// nativa dele.
import { getSession as cinemaSession } from '../cinema/api'
import { getSession as gamesSession } from '../games/api'
import { getSession as musicSession } from '../music/api'

export const SERVICE_PREFIXES = ['/music', '/cinema', '/games'] as const

/** Raiz do servidor: tira o prefixo do serviço (https://x/music -> https://x). */
export function arkRoot(server: string): string {
  const base = server.replace(/\/+$/, '')
  const hit = SERVICE_PREFIXES.find((p) => base.toLowerCase().endsWith(p))
  return hit ? base.slice(0, -hit.length) : base
}

/** Endereço de um serviço no arkflix-server a partir do que o usuário digitou. */
export function serviceUrl(server: string, prefix: (typeof SERVICE_PREFIXES)[number]): string {
  return arkRoot(server) + prefix
}

/**
 * Endereço de um serviço de terceiros (RomM, Jellyfin, Navidrome): se o que o
 * usuário digitou é a raiz de um arkflix-server, o serviço mora no prefixo.
 * Endereço com caminho, ou servidor que não é arkflix, segue como veio.
 */
export async function resolveService(server: string, prefix: (typeof SERVICE_PREFIXES)[number]): Promise<string> {
  const raw = server.trim()
  if (!raw) return server
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    return server
  }
  if (url.pathname.replace(/\/+$/, '') !== '') return server
  return (await probeArk(url.origin)) ? url.origin + prefix : server
}

export interface ArkInfo {
  product: string
  name: string
  version: string
  writable: boolean
  features: string[]
}

export class ArkError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

const probes = new Map<string, Promise<ArkInfo | null>>()

/** O /info público da raiz; null se não for um arkflix-server. Em cache por endereço. */
export function probeArk(server: string): Promise<ArkInfo | null> {
  const root = arkRoot(server)
  let p = probes.get(root)
  if (!p) {
    p = fetch(`${root}/api/v1/info`, { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<ArkInfo>) : null))
      .then((i) => (i && i.product === 'arkflix-server' ? i : null))
      .catch(() => null)
    probes.set(root, p)
  }
  return p
}

export function forgetProbes() {
  probes.clear()
}

interface Credentials {
  root: string
  headers: Record<string, string>
}

/** Qualquer sessão aberta serve: o servidor aceita o token dos três apps. */
export function arkCredentials(): Credentials | null {
  const c = cinemaSession()
  if (c) return { root: arkRoot(c.server), headers: { 'X-Emby-Token': c.token } }
  const g = gamesSession()
  if (g) return { root: arkRoot(g.server), headers: { Authorization: `Bearer ${g.access}` } }
  const m = musicSession()
  if (m?.jwt) return { root: arkRoot(m.server), headers: { Authorization: `Bearer ${m.jwt}` } }
  return null
}

export async function ark<T = void>(path: string, init: { method?: string; json?: unknown } = {}): Promise<T> {
  const cred = arkCredentials()
  if (!cred) throw new ArkError('Entre no servidor primeiro.', 401)
  const headers: Record<string, string> = { ...cred.headers, Accept: 'application/json' }
  if (init.json !== undefined) headers['Content-Type'] = 'application/json'
  let res: Response
  try {
    res = await fetch(`${cred.root}/api/v1${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.json === undefined ? undefined : JSON.stringify(init.json),
      cache: 'no-store',
    })
  } catch {
    throw new ArkError('Não deu pra falar com o servidor.', 0)
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new ArkError(body?.error || `Falha (HTTP ${res.status}).`, res.status)
  }
  if (res.status === 204 || res.status === 202) return undefined as T
  return (await res.json()) as T
}

export interface ArkLibrary {
  id: string
  name: string
  path: string
  count: number
  episodes?: number
  albums?: number
  artists?: number
  platforms?: number
  online: boolean
}

export interface ArkStatus {
  version: string
  writable: boolean
  startedAt: string | null
  libraries: ArkLibrary[]
  scan: { running: boolean; startedAt: string | null; finishedAt: string | null; count: number; error: string }
  metadata: { enabled: boolean; tmdb: boolean; running: boolean; pending: number; error: string }
  sessions: Array<{ user: string; client: string; device: string; lastSeen: string | null }>
}

export interface ArkUser {
  id: string
  rid: number
  name: string
  admin: boolean
  createdAt: string | null
  lastLogin: string | null
}

export interface ArkHidden {
  id: string
  itemId: string
  kind: string
  name: string
  library: string
  hiddenAt: string
  hiddenBy: string
}

export const getArkStatus = () => ark<ArkStatus>('/status')
export const startArkScan = () => ark('/scan', { method: 'POST' })
export const getArkUsers = () => ark<ArkUser[]>('/users')
export const createArkUser = (u: { name: string; password: string; admin: boolean }) => ark('/users', { method: 'POST', json: u })
export const patchArkUser = (id: string, p: { password?: string; admin?: boolean }) => ark(`/users/${id}`, { method: 'PATCH', json: p })
export const deleteArkUser = (id: string) => ark(`/users/${id}`, { method: 'DELETE' })
export const getArkHidden = () => ark<{ items: ArkHidden[]; writable: boolean }>('/hidden')
export const restoreArkHidden = (id: string) => ark(`/hidden/${id}/restore`, { method: 'POST' })
export const purgeArkHidden = (id: string) => ark(`/hidden/${id}`, { method: 'DELETE' })
export const hideArkItem = (id: string) => ark(`/items/${encodeURIComponent(id)}/hide`, { method: 'POST' })
