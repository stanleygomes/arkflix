// Perfis e contas no navegador: guarda tudo no localStorage (só tokens, nunca senha) e
// mantém os apps (Music, Games, Cinema) com a sessão das contas do perfil atual.
import { useSyncExternalStore } from 'react'
import { adoptSession as cinemaAdopt, getSession as cinemaSession, logout as cinemaLogout, subscribeSession as cinemaSub } from '../cinema/api'
import { adoptSession as gamesAdopt, getSession as gamesSession, subscribeSession as gamesSub } from '../games/api'
import { adoptSession as musicAdopt, getSession as musicSession, subscribeSession as musicSub } from '../music/api'
import { signIn, type AppId, type ServerKind, type SignInResult } from './accounts'
import {
  APPS, captureSession, createProfile, currentProfile, deleteProfile, firstName, migrate, parseState, removeAccount,
  renameProfile, selectProfile, sessionsOf, setColor, upsertAccount, useAccountFor, type Profile, type RawSession, type State,
} from './profiles'

const KEY = 'arkflix-profiles'
const WHO = 'arkflix-who' // "Quem está usando?" já respondido nesta aba

type Slot = { get: () => unknown; set: (v: never) => void; sub: (fn: () => void) => () => void }
const SLOTS: Record<AppId, Slot> = {
  music: { get: musicSession, set: musicAdopt as Slot['set'], sub: musicSub },
  games: { get: gamesSession, set: gamesAdopt as Slot['set'], sub: gamesSub },
  cinema: { get: cinemaSession, set: cinemaAdopt as Slot['set'], sub: cinemaSub },
}

let state: State = { v: 1, current: null, profiles: [] }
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

/** Deixa os apps com as sessões do perfil atual (ou sem nenhuma). */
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
  try {
    state = parseState(localStorage.getItem(KEY))
  } catch {
    /* sem storage */
  }
  if (!state.profiles.length) {
    const found: Partial<Record<AppId, RawSession>> = {}
    for (const app of APPS) {
      const s = SLOTS[app].get() as RawSession | null
      if (s) found[app] = s
    }
    const migrated = migrate(found)
    if (migrated) commit(migrated)
  } else {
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

export function whoAnswered(): boolean {
  try {
    return sessionStorage.getItem(WHO) === '1'
  } catch {
    return true
  }
}
const setWho = (v: boolean) => {
  try {
    if (v) sessionStorage.setItem(WHO, '1')
    else sessionStorage.removeItem(WHO)
  } catch {
    /* ignora */
  }
}

/** Recarrega em "/": cache, player e sessões dos apps começam limpos. */
function restartAtHome() {
  window.location.assign(import.meta.env.BASE_URL)
}

// ---------- ações ----------

export function chooseProfile(id: string) {
  commit(selectProfile(state, id))
  setWho(true)
  materialize()
}

/** Passa a usar outro perfil e recomeça no início, com o cache limpo. */
export function switchTo(id: string) {
  commit(selectProfile(state, id))
  setWho(true)
  materialize()
  restartAtHome()
}

/** Menu do avatar: troca de perfil voltando pra tela "Quem está usando?". */
export function switchProfile() {
  setWho(false)
  restartAtHome()
}

export function addProfile(name: string, color?: string): Profile {
  const r = createProfile(state, name, color)
  commit(r.state)
  return r.profile
}

export const renameCurrent = (id: string, name: string) => commit(renameProfile(state, id, name))
export const recolor = (id: string, color: string) => commit(setColor(state, id, color))
export const chooseAccount = (accountId: string, app: AppId) => {
  const p = currentProfile(state)
  if (!p) return
  commit(useAccountFor(state, p.id, accountId, app))
  materialize()
}

/** Apaga o perfil e as contas dele; se era o atual, ninguém fica selecionado. */
export async function removeProfile(id: string) {
  const p = state.profiles.find((x) => x.id === id)
  if (!p) return
  const wasCurrent = state.current === id
  if (wasCurrent) for (const a of [...p.accounts]) await dropAccount(a.id)
  commit(deleteProfile(state, id))
  materialize()
  if (wasCurrent) {
    setWho(false)
    restartAtHome()
  }
}

/** Entra numa conta e guarda no perfil atual (criando o 1º perfil se ainda não há nenhum). */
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
    let st = state
    let pid = currentProfile(st)?.id
    if (!pid) {
      const made = createProfile(st, firstName(username) || 'Perfil')
      st = selectProfile(made.state, made.profile.id)
      pid = made.profile.id
    }
    commit(upsertAccount(st, pid, { kind, server: at, username, sessions }))
    setWho(true)
    return r
  } finally {
    suspended = false
    materialize()
  }
}

async function dropAccount(accountId: string) {
  const p = currentProfile(state)
  const acc = p?.accounts.find((a) => a.id === accountId)
  if (!p || !acc) return
  suspended = true
  try {
    for (const app of APPS) {
      const raw = acc.sessions[app]
      if (!raw) continue
      SLOTS[app].set(raw as never)
      if (app === 'cinema') await cinemaLogout() // o Jellyfin revoga o token de verdade
    }
    commit(removeAccount(state, p.id, accountId))
  } finally {
    suspended = false
    materialize()
  }
}

export const removeCurrentAccount = dropAccount

/** "Sair deste perfil": tira todas as contas dele (e revoga o que der) e volta pro início. */
export async function signOutProfile() {
  const p = currentProfile(state)
  if (!p) return
  for (const a of [...p.accounts]) await dropAccount(a.id)
  setWho(false)
  restartAtHome()
}
