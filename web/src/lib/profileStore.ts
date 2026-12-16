// Perfis no navegador: cada login é um perfil. Guarda tudo no localStorage (só
// tokens, nunca senha) e mantém os apps (Music, Games, Cinema) com a sessão do
// perfil ativo.
import { useSyncExternalStore } from 'react'
import { adoptSession as cinemaAdopt, getSession as cinemaSession, logout as cinemaLogout, subscribeSession as cinemaSub } from '../cinema/api'
import { adoptSession as gamesAdopt, getSession as gamesSession, subscribeSession as gamesSub } from '../games/api'
import { adoptSession as musicAdopt, getSession as musicSession, subscribeSession as musicSub } from '../music/api'
import { linkGamesAccount } from './desktop'
import { signIn, type AppId, type ServerKind, type SignInResult } from './accounts'
import {
  APPS, captureSession, currentProfile, migrateSessions, parseState, removeProfile as dropProfile, renameProfile,
  selectProfile, sessionsOf, setColor, signInProfile, type Profile, type RawSession, type State,
} from './profiles'

const KEY = 'arkflix-profiles'
const WHO = 'arkflix-who' // "Quem está usando?" já respondido nesta aba

type Slot = { get: () => unknown; set: (v: never) => void; sub: (fn: () => void) => () => void }
const SLOTS: Record<AppId, Slot> = {
  music: { get: musicSession, set: musicAdopt as Slot['set'], sub: musicSub },
  games: { get: gamesSession, set: gamesAdopt as Slot['set'], sub: gamesSub },
  cinema: { get: cinemaSession, set: cinemaAdopt as Slot['set'], sub: cinemaSub },
}

let state: State = { v: 2, current: null, profiles: [] }
let suspended = false
let applying = false
const listeners = new Set<() => void>()

function commit(next: State) {
  state = next
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    /* modo privado: fica só na memória */
  }
  listeners.forEach((fn) => fn())
}

/** Deixa os apps com as sessões do perfil ativo (ou sem nenhuma). */
function materialize() {
  const want = sessionsOf(currentProfile(state))
  applying = true
  try {
    for (const app of APPS) SLOTS[app].set(want[app] as never)
  } finally {
    applying = false
  }
}

function onAppSession(app: AppId) {
  if (applying || suspended) return
  const next = captureSession(state, app, SLOTS[app].get() as RawSession | null)
  if (next !== state) commit(next)
}

let started = false
/** Chame uma vez, antes de desenhar: lê os perfis, migra quem já estava logado e liga os apps. */
export function initProfiles() {
  if (started) return
  started = true
  let migrated = false
  try {
    const raw = localStorage.getItem(KEY)
    state = parseState(raw)
    migrated = !!raw && (JSON.parse(raw) as { v?: number }).v === 1
  } catch {
    /* sem storage */
  }
  if (!state.profiles.length) {
    const found: Partial<Record<AppId, RawSession>> = {}
    for (const app of APPS) {
      const s = SLOTS[app].get() as RawSession | null
      if (s) found[app] = s
    }
    const m = migrateSessions(found)
    if (m) commit(m)
  } else {
    // um perfil só e nenhum ativo: é ele
    if (!currentProfile(state) && state.profiles.length === 1) state = selectProfile(state, state.profiles[0].id)
    if (migrated) commit(state)
    materialize()
  }
  for (const app of APPS) SLOTS[app].sub(() => onAppSession(app))
}

export function subscribeProfiles(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export const getState = () => state

export function useProfiles(): { state: State; profile: Profile | null } {
  const s = useSyncExternalStore(subscribeProfiles, getState, getState)
  return { state: s, profile: currentProfile(s) }
}

// ---------- "Quem está usando?" ----------

/** Com 2 ou mais perfis, a tela "Quem está usando?" aparece uma vez por aba (e no "Trocar"). */
export function whoAnswered(): boolean {
  try {
    return sessionStorage.getItem(WHO) === '1'
  } catch {
    return true
  }
}
/** Pediu "Trocar": a escolha aparece mesmo com um perfil só (tem "Entrar com outra conta"). */
export function whoAsked(): boolean {
  try {
    return sessionStorage.getItem(WHO) === '0'
  } catch {
    return false
  }
}
const setWho = (v: boolean) => {
  try {
    sessionStorage.setItem(WHO, v ? '1' : '0')
  } catch {
    /* ignora */
  }
}

/** Recarrega em "/": cache, player e sessões dos apps começam limpos. */
function restartAtHome() {
  window.location.assign(import.meta.env.BASE_URL)
}

// ---------- ações ----------

/** Escolheu um perfil: ele fica ativo e a home recomeça com o cache limpo. */
export function switchTo(id: string) {
  commit(selectProfile(state, id))
  setWho(true)
  materialize()
  restartAtHome()
}

/** "Trocar": volta pra "Quem está usando?". */
export function askWho() {
  setWho(false)
  restartAtHome()
}

export const renameCurrent = (id: string, name: string) => commit(renameProfile(state, id, name))
export const recolor = (id: string, color: string) => commit(setColor(state, id, color))

/** Entra numa conta: vira perfil novo e ativo (ou atualiza o que já era dessa conta). */
export async function signInAndRegister(kind: ServerKind, server: string, username: string, password: string): Promise<SignInResult> {
  suspended = true
  try {
    const r = await signIn(kind, server, username, password)
    const sessions: Partial<Record<AppId, RawSession>> = {}
    for (const app of r.apps) {
      const s = SLOTS[app].get() as RawSession | null
      if (s) sessions[app] = s
    }
    const first = Object.values(sessions)[0]
    let at = first ? first.server : server
    if (kind === 'arkflix') at = at.replace(/\/(music|games|cinema)\/?$/, '')
    commit(signInProfile(state, { kind, server: at, username, sessions }))
    if (sessions.games) void linkGamesAccount(sessions.games.server, username, password)
    setWho(true)
    return r
  } finally {
    suspended = false
    materialize()
  }
}

/** Sair: tira o perfil deste navegador, revogando o token quando a API deixa (o Jellyfin deixa). */
export async function signOutProfile(id: string) {
  const p = state.profiles.find((x) => x.id === id)
  if (!p) return
  const wasCurrent = state.current === id
  suspended = true
  try {
    if (p.sessions.cinema) {
      cinemaAdopt(p.sessions.cinema as never)
      await cinemaLogout()
    }
    commit(dropProfile(state, id))
  } finally {
    suspended = false
    materialize()
  }
  if (wasCurrent) {
    // escolhe de novo só se sobrou mais de um perfil
    try {
      sessionStorage.removeItem(WHO)
    } catch {
      /* ignora */
    }
    restartAtHome()
  }
}
