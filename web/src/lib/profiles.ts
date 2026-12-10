// Perfis (modelo da Netflix): cada login, ou seja, cada conta num servidor
// (arkflix-server, Jellyfin, Navidrome ou RomM), é um perfil neste navegador.
// Nome e cor nascem do usuário e dá pra editar. Só lógica, sem navegador: o
// armazenamento fica em profileStore.
import type { AppId, ServerKind } from './accounts'

export const APPS: AppId[] = ['music', 'games', 'cinema']

/** Sessão de um app como cada API a guarda (token, nunca senha). */
export type RawSession = { server: string; username: string } & Record<string, unknown>

export interface Profile {
  id: string
  name: string
  color: string
  kind: ServerKind
  server: string
  username: string
  sessions: Partial<Record<AppId, RawSession>>
  /** apps cuja sessão venceu: o perfil continua, pedindo novo login */
  expired: AppId[]
}

export interface State {
  v: 2
  current: string | null
  profiles: Profile[]
}

export const COLORS = ['#E8C9A0', '#B9D4B0', '#A9C7E0', '#D9B3D6', '#F0B7A4', '#E6D88F', '#B5B0E0', '#9FD3CF']

export const emptyState = (): State => ({ v: 2, current: null, profiles: [] })

let counter = 0
export const newId = (): string => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** "ana.silva@exemplo.com" → "Ana". */
export function firstName(username = ''): string {
  const first = username.split('@')[0].split(/[\s._-]+/)[0] ?? ''
  return first.charAt(0).toUpperCase() + first.slice(1)
}

export const initial = (name: string): string => (name.trim().charAt(0) || '?').toUpperCase()

const sameServer = (a: string, b: string) => a.trim().replace(/\/+$/, '').toLowerCase() === b.trim().replace(/\/+$/, '').toLowerCase()

export function currentProfile(s: State): Profile | null {
  return s.profiles.find((p) => p.id === s.current) ?? null
}

/** O que cada app deve ter guardado agora, para esse perfil. */
export function sessionsOf(p: Profile | null): Record<AppId, RawSession | null> {
  return { music: p?.sessions.music ?? null, games: p?.sessions.games ?? null, cinema: p?.sessions.cinema ?? null }
}

/** As seções que a conta abre (com sessão, ou que venceram). */
export function appsOf(p: Profile | null): AppId[] {
  return p ? APPS.filter((a) => p.sessions[a] || p.expired.includes(a)) : []
}

const mapProfile = (s: State, id: string, fn: (p: Profile) => Profile): State => ({ ...s, profiles: s.profiles.map((p) => (p.id === id ? fn(p) : p)) })

export type NewAccount = Pick<Profile, 'kind' | 'server' | 'username' | 'sessions'>

/**
 * Entrou numa conta: vira perfil novo e ativo. Se a conta (mesmo servidor e
 * usuário) já era um perfil, só troca as sessões e mantém nome e cor.
 */
export function signInProfile(s: State, acc: NewAccount): State {
  const old = s.profiles.find((p) => p.kind === acc.kind && sameServer(p.server, acc.server) && p.username.toLowerCase() === acc.username.toLowerCase())
  if (old) {
    return { ...mapProfile(s, old.id, (p) => ({ ...p, sessions: acc.sessions, expired: [] })), current: old.id }
  }
  const profile: Profile = {
    id: newId(),
    name: firstName(acc.username) || 'Perfil',
    color: COLORS[s.profiles.length % COLORS.length],
    ...acc,
    expired: [],
  }
  return { ...s, current: profile.id, profiles: [...s.profiles, profile] }
}

export function renameProfile(s: State, id: string, name: string): State {
  const n = name.trim()
  return n ? mapProfile(s, id, (p) => ({ ...p, name: n })) : s
}

export const setColor = (s: State, id: string, color: string): State => mapProfile(s, id, (p) => ({ ...p, color }))

export function removeProfile(s: State, id: string): State {
  return { ...s, profiles: s.profiles.filter((p) => p.id !== id), current: s.current === id ? null : s.current }
}

export const selectProfile = (s: State, id: string): State => (s.profiles.some((p) => p.id === id) ? { ...s, current: id } : s)

/**
 * Um app mudou a própria sessão (renovou o token, ou venceu). Atualiza o
 * perfil ativo; sessão que some vira "expirou", sem perder o perfil.
 */
export function captureSession(s: State, app: AppId, raw: RawSession | null): State {
  const p = currentProfile(s)
  if (!p) return s
  const sessions = { ...p.sessions }
  let expired = p.expired
  if (raw) {
    sessions[app] = raw
    expired = expired.filter((a) => a !== app)
  } else if (sessions[app]) {
    delete sessions[app]
    expired = expired.includes(app) ? expired : [...expired, app]
  } else {
    return s
  }
  return mapProfile(s, p.id, (q) => ({ ...q, sessions, expired }))
}

const PREFIX: Record<AppId, string> = { music: '/music', games: '/games', cinema: '/cinema' }
const KIND_OF: Record<AppId, ServerKind> = { music: 'navidrome', games: 'romm', cinema: 'jellyfin' }

/** Sessões soltas (de antes dos perfis) viram contas: as que dividem a origem, com o prefixo do arkflix-server, são uma só. */
export function accountsFromSessions(raw: Partial<Record<AppId, RawSession>>): NewAccount[] {
  const ark: NewAccount[] = []
  const alone: NewAccount[] = []
  for (const app of APPS) {
    const sess = raw[app]
    if (!sess) continue
    const server = sess.server.replace(/\/+$/, '')
    const root = server.endsWith(PREFIX[app]) ? server.slice(0, -PREFIX[app].length) : null
    const existing = root ? ark.find((a) => sameServer(a.server, root) && a.username === sess.username) : undefined
    if (existing) existing.sessions[app] = sess
    else if (root) ark.push({ kind: 'arkflix', server: root, username: sess.username, sessions: { [app]: sess } })
    else alone.push({ kind: KIND_OF[app], server, username: sess.username, sessions: { [app]: sess } })
  }
  return [...ark, ...alone]
}

/** Quem já estava logado antes dos perfis: cada conta vira um perfil, a primeira fica ativa. */
export function migrateSessions(raw: Partial<Record<AppId, RawSession>>): State | null {
  const accs = accountsFromSessions(raw)
  if (!accs.length) return null
  let s = emptyState()
  for (const a of accs) s = signInProfile(s, a)
  return selectProfile(s, s.profiles[0].id)
}

interface V1Account {
  kind: ServerKind
  server: string
  username: string
  sessions: Partial<Record<AppId, RawSession>>
  expired?: AppId[]
  id: string
}
interface V1State {
  v: 1
  current: string | null
  profiles: Array<{ id: string; name: string; color: string; accounts: V1Account[]; use: Partial<Record<AppId, string>> }>
}

/** Modelo anterior (perfil com várias contas): cada conta vira um perfil; o ativo é o da conta em uso. */
export function fromV1(old: V1State): State {
  const out: Profile[] = []
  let current: string | null = null
  for (const p of old.profiles) {
    p.accounts.forEach((a, i) => {
      const id = newId()
      const only = p.accounts.length === 1
      out.push({
        id,
        name: only ? p.name : firstName(a.username) || p.name,
        color: only || i === 0 ? p.color : COLORS[(out.length) % COLORS.length],
        kind: a.kind,
        server: a.server,
        username: a.username,
        sessions: a.sessions,
        expired: a.expired ?? [],
      })
      if (p.id === old.current) {
        const using = APPS.map((app) => p.use[app]).find(Boolean) ?? p.accounts[0].id
        if (a.id === using || (!current && i === 0)) current = id
      }
    })
  }
  return { v: 2, current, profiles: out }
}

export function parseState(json: string | null): State {
  try {
    const v = JSON.parse(json || 'null') as State | V1State | null
    if (v?.v === 2 && Array.isArray(v.profiles)) return v
    if (v?.v === 1 && Array.isArray(v.profiles)) return fromV1(v)
  } catch {
    /* corrompido: recomeça */
  }
  return emptyState()
}
