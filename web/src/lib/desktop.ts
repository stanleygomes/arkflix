/**
 * Ponte com o app desktop. Instalado no PC, o app serve este mesmo web e
 * expõe o núcleo local (emuladores, downloads, saves) em /api/call/<Método>.
 * No navegador comum ou servido pelo arkflix-server, nada disso existe:
 * desktopInfo() devolve null e o web segue como sempre.
 */
import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'

export interface DesktopInfo {
  app: 'arkflix-desktop'
  version: string
  platform: string
}

/** Jogo como o núcleo do desktop vê (só o que o web usa). */
export interface LocalGame {
  id: string
  name: string
  system: string
  remote: boolean // só no servidor: baixar antes de jogar
  onServer: boolean
  hasSaves: boolean
}

export function parseInfo(raw: unknown): DesktopInfo | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (r.app !== 'arkflix-desktop') return null
  return { app: 'arkflix-desktop', version: String(r.version ?? ''), platform: String(r.platform ?? '') }
}

let probe: Promise<DesktopInfo | null> | null = null

/** O app desktop serve o web na raiz: /api/info responde só lá. */
export function desktopInfo(): Promise<DesktopInfo | null> {
  if (typeof fetch === 'undefined' || typeof location === 'undefined') return Promise.resolve(null)
  probe ??= fetch('/api/info', { headers: { Accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : null))
    .then(parseInfo)
    .catch(() => null)
  return probe
}

/** Na janela do app, o Wails injeta o runtime dele (eventos sem SSE). */
type WailsRuntime = { EventsOn: (name: string, cb: (data: unknown) => void) => () => void }
const wails = (): WailsRuntime | undefined => (globalThis as { runtime?: WailsRuntime }).runtime

/** Abriu dentro do app: avisa que a interface está de pé e liga o F11. */
export async function startDesktop(): Promise<void> {
  if (!(await desktopInfo())) return
  void desktopCall('Ready').catch(() => undefined)
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'F11') return
    e.preventDefault()
    void desktopCall('ToggleFullscreen').catch(() => undefined)
  })
}

/** Chama um método do núcleo do desktop. O cabeçalho barra site de fora. */
export async function desktopCall<T>(method: string, ...args: unknown[]): Promise<T> {
  const r = await fetch(`/api/call/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Arkflix': '1' },
    body: JSON.stringify(args),
  })
  const body = (await r.json().catch(() => ({}))) as { result?: T; error?: string }
  if (!r.ok) throw new Error(body.error || `O app respondeu ${r.status}.`)
  return body.result as T
}

export function useDesktop() {
  return useQuery({ queryKey: ['desktop', 'info'], queryFn: desktopInfo, staleTime: Infinity, gcTime: Infinity }).data ?? null
}

/** Eventos do núcleo (library, task, game...) enquanto o componente vive. */
export function useDesktopEvents(on: boolean, handler: (name: string, data: unknown) => void) {
  // o handler de agora (não o do 1º render): ele lê estado que muda, como o jogo carregado
  const latest = useRef(handler)
  latest.current = handler
  useEffect(() => {
    if (!on) return
    const handler = (name: string, data: unknown) => latest.current(name, data)
    const rt = wails()
    if (rt) {
      return rt.EventsOn('arkflix:event', (raw) => {
        const msg = raw as { name: string; data: unknown }
        if (msg?.name) handler(msg.name, msg.data)
      })
    }
    if (typeof EventSource === 'undefined') return
    const es = new EventSource('/api/events')
    es.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data) as { name: string; data: unknown }
        handler(msg.name, msg.data)
      } catch {
        // mensagem quebrada: ignora
      }
    }
    return () => es.close()
  }, [on])
}

/** Liga a conta de jogos ao app, pra ele baixar e sincronizar saves. Só no login (a senha não fica). */
export async function linkGamesAccount(server: string, username: string, password: string): Promise<void> {
  if (!(await desktopInfo())) return
  try {
    await desktopCall('ConnectRemote', server, username, password)
  } catch (e) {
    console.warn('app desktop: não deu pra ligar a conta de jogos', e)
  }
}
