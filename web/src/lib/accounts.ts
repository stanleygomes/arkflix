// Entrada única do web: o tipo de servidor decide como cada app (Music, Games,
// Cinema) autentica. Cada tipo usa o login nativo dele; "arkflix" faz os três
// de uma vez com a mesma conta. A senha só vai no login; guardamos tokens.
import { getSession as gamesSession, login as gamesLogin, logout as gamesLogout } from '../games/api'
import { getSession as cinemaSession, login as cinemaLogin, logout as cinemaLogout } from '../cinema/api'
import { getSession as musicSession, login as musicLogin, logout as musicLogout } from '../music/api'
import { forgetProbes, resolveService, serviceUrl } from './ark'

export type AppId = 'music' | 'games' | 'cinema'
export type ServerKind = 'arkflix' | 'jellyfin' | 'navidrome' | 'romm'

export interface KindInfo {
  label: string
  server: string
  hint: string
  placeholder: string
  apps: AppId[]
}

export const KINDS: Record<ServerKind, KindInfo> = {
  arkflix: {
    label: 'Arkflix',
    server: 'Servidor do Arkflix',
    hint: 'Uma conta só abre Music, Games e Cinema.',
    placeholder: 'arkflix.exemplo.com',
    apps: ['music', 'games', 'cinema'],
  },
  jellyfin: {
    label: 'Jellyfin',
    server: 'Servidor do Jellyfin',
    hint: 'Cinema, com o login do seu Jellyfin.',
    placeholder: 'filmes.exemplo.com',
    apps: ['cinema'],
  },
  navidrome: {
    label: 'Navidrome',
    server: 'Servidor do Navidrome',
    hint: 'Music, com o login do seu Navidrome ou Subsonic.',
    placeholder: 'musica.exemplo.com',
    apps: ['music'],
  },
  romm: {
    label: 'RomM',
    server: 'Servidor do RomM',
    hint: 'Games, com o login do seu RomM.',
    placeholder: 'jogos.exemplo.com',
    apps: ['games'],
  },
}

export const APP_LABEL: Record<AppId, string> = { music: 'Music', games: 'Games', cinema: 'Cinema' }
export const APP_PATH: Record<AppId, string> = { music: '/music/', games: '/games/', cinema: '/cinema/' }

type LoginFn = (server: string, username: string, password: string) => Promise<unknown>

export interface SignInResult {
  apps: AppId[]
  /** apps do tipo que não abriram (o resto abriu), com o motivo */
  failed: Array<{ app: AppId; message: string }>
}

export interface Logins {
  music: LoginFn
  games: LoginFn
  cinema: LoginFn
}

// Servidor de terceiros, ou um arkflix-server digitado só pela raiz (aí o prefixo entra sozinho).
const NATIVE: Logins = {
  music: async (s, u, p) => musicLogin(await resolveService(s, '/music'), u, p),
  games: async (s, u, p) => gamesLogin(await resolveService(s, '/games'), u, p),
  cinema: async (s, u, p) => cinemaLogin(await resolveService(s, '/cinema'), u, p),
}
// O arkflix-server atende cada API no seu prefixo: o usuário digita só o endereço.
const ARKFLIX: Logins = {
  music: (server, u, p) => musicLogin(serviceUrl(server, '/music'), u, p),
  games: (server, u, p) => gamesLogin(serviceUrl(server, '/games'), u, p),
  cinema: (server, u, p) => cinemaLogin(serviceUrl(server, '/cinema'), u, p),
}

const reason = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Falha ao entrar.')

/** Entra nos apps do tipo. Se nenhum abrir, lança o erro do primeiro. */
export async function signIn(
  kind: ServerKind,
  server: string,
  username: string,
  password: string,
  logins: Logins = kind === 'arkflix' ? ARKFLIX : NATIVE,
): Promise<SignInResult> {
  const apps = KINDS[kind].apps
  forgetProbes()
  const results = await Promise.allSettled(apps.map((app) => logins[app](server, username, password)))
  const opened: AppId[] = []
  const failed: SignInResult['failed'] = []
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') opened.push(apps[i])
    else failed.push({ app: apps[i], message: reason(r.reason) })
  })
  if (opened.length === 0) throw new Error(failed[0]?.message || 'Falha ao entrar.')
  return { apps: opened, failed }
}

/** Apps com sessão guardada neste navegador. */
export function openApps(): AppId[] {
  const apps: AppId[] = []
  if (musicSession()) apps.push('music')
  if (gamesSession()) apps.push('games')
  if (cinemaSession()) apps.push('cinema')
  return apps
}

export function signOutAll() {
  musicLogout()
  gamesLogout()
  void cinemaLogout()
}

/** Pra onde ir depois de entrar: o app, se só abriu um; senão a home. */
export function landingPath(apps: AppId[]): string {
  if (apps.length === 1) return APP_PATH[apps[0]]
  const last = readLastApp(apps)
  return last ? APP_PATH[last] : '/'
}

const LAST_APP_KEY = 'arkflix.last_app'

export function saveLastApp(app: AppId): void {
  try {
    localStorage.setItem(LAST_APP_KEY, app)
  } catch {
    // ignore storage quota/private mode errors
  }
}

export function readLastApp(allowed: AppId[]): AppId | null {
  try {
    const raw = localStorage.getItem(LAST_APP_KEY) as AppId | null
    return raw && allowed.includes(raw) ? raw : null
  } catch {
    return null
  }
}

/** Só caminhos dos apps valem como destino; nada de URL de fora. */
export function safeNext(raw: string | null): string | null {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return null
  return /^\/(music|games|cinema|videos)(\/|$|\?)/.test(raw) ? raw : null
}

/**
 * Endereço pra recarregar depois de entrar com outra conta: o `next` só vale se
 * for caminho de um app (safeNext). "/\site.com" viraria "//site.com" no navegador.
 */
export function reloadUrl(base: string, rawNext: string | null): string {
  const next = safeNext(rawNext)
  return base + (next ? next.replace(/^\//, '') : '')
}

/** Servido pelo próprio arkflix-server (/app/): o servidor é a própria origem. */
export function defaultServer(): string {
  if (typeof location === 'undefined') return ''
  return import.meta.env.BASE_URL === '/app/' ? location.origin : ''
}
