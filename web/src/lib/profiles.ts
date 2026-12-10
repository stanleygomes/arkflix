// Perfis e contas (modelo da Netflix): um perfil é uma pessoa neste navegador; cada
// perfil guarda suas contas (arkflix-server, ou Jellyfin, Navidrome e RomM avulsos).
// Este arquivo é só a lógica, sem navegador: o armazenamento fica em profileStore.
import type { AppId, ServerKind } from './accounts'

export const APPS: AppId[] = ['music', 'games', 'cinema']

/** Sessão de um app como cada API a guarda (token, nunca senha). */
export type RawSession = { server: string; username: string } & Record<string, unknown>

export interface Account {
  id: string
  kind: ServerKind
  server: string
  username: string
  sessions: Partial<Record<AppId, RawSession>>
  /** apps cuja sessão venceu: a conta continua listada, pedindo novo login */
  expired: AppId[]
}

export interface Profile {
  id: string
  name: string
  color: string
  accounts: Account[]
  /** qual conta responde por cada app quando há mais de uma */
  use: Partial<Record<AppId, string>>
}

export interface State {
  v: 1
  current: string | null
  profiles: Profile[]
}

export const COLORS = ['#E8C9A0', '#B9D4B0', '#A9C7E0', '#D9B3D6', '#F0B7A4', '#E6D88F', '#B5B0E0', '#9FD3CF']

export const emptyState = (): State => ({ v: 1, current: null, profiles: [] })

let counter = 0
export const newId = (): string => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

export function firstName(username = ''): string {
  const first = username.split('@')[0].split(/[\s._-]+/)[0] ?? ''
  return first.charAt(0).toUpperCase() + first.slice(1)
}

export const initial = (name: string): string => (name.trim().charAt(0) || '?').toUpperCase()

const sameServer = (a: string, b: string) => a.trim().replace(/\/+$/, '').toLowerCase() === b.trim().replace(/\/+$/, '').toLowerCase()

export function currentProfile(s: State): Profile | null {
  return s.profiles.find((p) => p.id === s.current) ?? null
}

/** A conta que responde pelo app: a escolhida, ou a primeira que tem sessão dele. */
export function activeAccount(p: Profile, app: AppId): Account | undefined {
  const chosen = p.accounts.find((a) => a.id === p.use[app] && a.sessions[app])
  return chosen ?? p.accounts.find((a) => a.sessions[app])
}

/** O que cada app deve ter guardado agora, para esse perfil. */
export function sessionsOf(p: Profile | null): Record<AppId, RawSession | null> {
  return {
    music: (p && activeAccount(p, 'music')?.sessions.music) || null,
    games: (p && activeAccount(p, 'games')?.sessions.games) || null,
    cinema: (p && activeAccount(p, 'cinema')?.sessions.cinema) || null,
  }
}

export function appsOf(p: Profile | null): AppId[] {
  const s = sessionsOf(p)
  return APPS.filter((a) => s[a])
}

const mapProfile = (s: State, id: string, fn: (p: Profile) => Profile): State => ({ ...s, profiles: s.profiles.map((p) => (p.id === id ? fn(p) : p)) })

export function createProfile(s: State, name: string, color?: string): { state: State; profile: Profile } {
  const profile: Profile = { id: newId(), name: name.trim() || 'Perfil', color: color ?? COLORS[s.profiles.length % COLORS.length], accounts: [], use: {} }
  return { state: { ...s, current: s.current ?? profile.id, profiles: [...s.profiles, profile] }, profile }
}

export function renameProfile(s: State, id: string, name: string): State {
  const n = name.trim()
  return n ? mapProfile(s, id, (p) => ({ ...p, name: n })) : s
}

export const setColor = (s: State, id: string, color: string): State => mapProfile(s, id, (p) => ({ ...p, color }))

export function deleteProfile(s: State, id: string): State {
  const profiles = s.profiles.filter((p) => p.id !== id)
  return { ...s, profiles, current: s.current === id ? null : s.current }
}

export const selectProfile = (s: State, id: string): State => (s.profiles.some((p) => p.id === id) ? { ...s, current: id } : s)

/** Entrou numa conta: troca a que tinha o mesmo servidor e usuário e passa a usá-la nos apps que abriu. */
export function upsertAccount(s: State, profileId: string, acc: Omit<Account, 'id' | 'expired'>): State {
  return mapProfile(s, profileId, (p) => {
    const old = p.accounts.find((a) => a.kind === acc.kind && sameServer(a.server, acc.server) && a.username.toLowerCase() === acc.username.toLowerCase())
    const next: Account = { ...acc, id: old?.id ?? newId(), expired: [] }
    const apps = Object.keys(acc.sessions) as AppId[]
    const use = { ...p.use }
    for (const a of apps) use[a] = next.id
    return { ...p, accounts: old ? p.accounts.map((a) => (a.id === old.id ? next : a)) : [...p.accounts, next], use }
  })
}

export function removeAccount(s: State, profileId: string, accountId: string): State {
  return mapProfile(s, profileId, (p) => {
    const use = { ...p.use }
    for (const a of APPS) if (use[a] === accountId) delete use[a]
    return { ...p, accounts: p.accounts.filter((a) => a.id !== accountId), use }
  })
}

export function useAccountFor(s: State, profileId: string, accountId: string, app: AppId): State {
  return mapProfile(s, profileId, (p) => ({ ...p, use: { ...p.use, [app]: accountId } }))
}

/**
 * Um app mudou a própria sessão (renovou o token, ou venceu). Atualiza a conta que
 * responde por ele; sessão que some vira "expirou", sem perder a conta.
 */
export function captureSession(s: State, app: AppId, raw: RawSession | null): State {
  const p = currentProfile(s)
  if (!p) return s
  const acc = activeAccount(p, app)
  if (!acc) return s
  const sessions = { ...acc.sessions }
  let expired = acc.expired
  if (raw) {
    sessions[app] = raw
    expired = expired.filter((a) => a !== app)
  } else {
    delete sessions[app]
    expired = expired.includes(app) ? expired : [...expired, app]
  }
  return mapProfile(s, p.id, (q) => ({ ...q, accounts: q.accounts.map((a) => (a.id === acc.id ? { ...a, sessions, expired } : a)) }))
}

const PREFIX: Record<AppId, string> = { music: '/music', games: '/games', cinema: '/cinema' }

/** Sessões soltas de antes dos perfis viram contas: as que dividem a origem (com o prefixo do arkflix-server) são uma só. */
export function accountsFromSessions(raw: Partial<Record<AppId, RawSession>>): Account[] {
  const ark: Account[] = []
  const alone: Account[] = []
  const KIND: Record<AppId, ServerKind> = { music: 'navidrome', games: 'romm', cinema: 'jellyfin' }
  for (const app of APPS) {
    const sess = raw[app]
    if (!sess) continue
    const server = sess.server.replace(/\/+$/, '')
    const root = server.endsWith(PREFIX[app]) ? server.slice(0, -PREFIX[app].length) : null
    const existing = root ? ark.find((a) => sameServer(a.server, root) && a.username === sess.username) : undefined
    if (existing) {
      existing.sessions[app] = sess
    } else if (root) {
      ark.push({ id: newId(), kind: 'arkflix', server: root, username: sess.username, sessions: { [app]: sess }, expired: [] })
    } else {
      alone.push({ id: newId(), kind: KIND[app], server, username: sess.username, sessions: { [app]: sess }, expired: [] })
    }
  }
  return [...ark, ...alone]
}

/** Quem já estava logado vira o 1º perfil, com as mesmas sessões. */
export function migrate(raw: Partial<Record<AppId, RawSession>>): State | null {
  const accounts = accountsFromSessions(raw)
  if (!accounts.length) return null
  const use: Profile['use'] = {}
  for (const a of accounts) for (const app of Object.keys(a.sessions) as AppId[]) use[app] ??= a.id
  const name = firstName(accounts[0].username) || 'Perfil'
  const profile: Profile = { id: newId(), name, color: COLORS[0], accounts, use }
  return { v: 1, current: profile.id, profiles: [profile] }
}

export function parseState(json: string | null): State {
  try {
    const v = JSON.parse(json || 'null') as State | null
    if (v?.v === 1 && Array.isArray(v.profiles)) return v
  } catch {
    /* corrompido: recomeça */
  }
  return emptyState()
}
