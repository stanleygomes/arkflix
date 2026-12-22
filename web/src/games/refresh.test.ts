import { afterEach, describe, expect, it, vi } from 'vitest'
import { adoptSession, getRoms, getSession, type GamesSession } from './api'

const vencida: GamesSession = {
  server: 'https://jogos.exemplo.com',
  username: 'bia',
  role: 'viewer',
  access: 'velho',
  refresh: 'renova',
  expires: Date.now() - 1000,
}

const resposta = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('renovação do token do Games', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    adoptSession(null)
  })

  it('queda de rede na renovação não desloga', async () => {
    adoptSession(vencida)
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))
    await expect(getRoms()).rejects.toThrow(/conexão|falar/i)
    expect(getSession()?.refresh).toBe('renova')
  })

  it('servidor fora do ar (5xx) na renovação não desloga', async () => {
    adoptSession(vencida)
    vi.stubGlobal('fetch', vi.fn(async () => resposta(502, {})))
    await expect(getRoms()).rejects.toThrow()
    expect(getSession()?.refresh).toBe('renova')
  })

  it('renovação recusada (token vencido) volta pro login', async () => {
    adoptSession(vencida)
    vi.stubGlobal('fetch', vi.fn(async () => resposta(401, { detail: 'expired' })))
    await expect(getRoms()).rejects.toThrow()
    expect(getSession()).toBeNull()
  })
})
