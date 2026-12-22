import { afterEach, describe, expect, it, vi } from 'vitest'
import { adoptSession, getAllRoms, getRoms, getSession, type GamesSession } from './api'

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

describe('biblioteca do Games', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    adoptSession(null)
  })

  it('pagina até trazer todos os jogos, não só os 500 primeiros', async () => {
    adoptSession({ ...vencida, access: 'ok', expires: Date.now() + 60_000 })
    const total = 1203
    const offsets: number[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = new URL(String(url))
        const offset = Number(u.searchParams.get('offset'))
        const limit = Number(u.searchParams.get('limit'))
        offsets.push(offset)
        const n = Math.max(0, Math.min(limit, total - offset))
        const items = Array.from({ length: n }, (_, i) => ({ id: offset + i + 1, name: `Jogo ${offset + i + 1}` }))
        return resposta(200, { items, total })
      }),
    )
    const r = await getAllRoms()
    expect(r.items).toHaveLength(total)
    expect(new Set(r.items.map((x) => x.id)).size).toBe(total)
    expect(offsets).toEqual([0, 500, 1000])
  })
})
