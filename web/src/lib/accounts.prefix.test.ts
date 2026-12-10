import { beforeEach, describe, expect, it, vi } from 'vitest'

const music = vi.fn().mockResolvedValue({})
const games = vi.fn().mockResolvedValue({})
const cinema = vi.fn().mockResolvedValue({})

vi.mock('../music/api', () => ({ login: music, getSession: () => null, logout: vi.fn() }))
vi.mock('../games/api', () => ({ login: games, getSession: () => null, logout: vi.fn() }))
vi.mock('../cinema/api', () => ({ login: cinema, getSession: () => null, logout: vi.fn() }))

const { signIn } = await import('./accounts')
const { forgetProbes } = await import('./ark')

describe('login por prefixo', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    forgetProbes()
    // nenhum arkflix-server por perto: a sonda do /api/v1/info não acha nada
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
  })

  it('arkflix: cada app entra no prefixo dele a partir de um endereço só', async () => {
    await signIn('arkflix', 'https://a.exemplo.com/', 'ana', 'segredo')
    expect(music).toHaveBeenCalledWith('https://a.exemplo.com/music', 'ana', 'segredo')
    expect(games).toHaveBeenCalledWith('https://a.exemplo.com/games', 'ana', 'segredo')
    expect(cinema).toHaveBeenCalledWith('https://a.exemplo.com/cinema', 'ana', 'segredo')
  })

  it('servidor de terceiros: o endereço vai como foi digitado', async () => {
    await signIn('navidrome', 'https://m.exemplo.com', 'ana', 'segredo')
    expect(music).toHaveBeenCalledWith('https://m.exemplo.com', 'ana', 'segredo')
    expect(games).not.toHaveBeenCalled()
  })
})

describe('raiz de arkflix-server nos tipos nativos', () => {
  it('Jellyfin, Navidrome e RomM digitados pela raiz ganham o prefixo', async () => {
    forgetProbes()
    const info = { product: 'arkflix-server', name: 'a', version: '1', writable: false, features: [] }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(info))))
    await signIn('romm', 'https://ark.exemplo.com', 'ana', 'x')
    await signIn('jellyfin', 'https://ark.exemplo.com', 'ana', 'x')
    await signIn('navidrome', 'https://ark.exemplo.com', 'ana', 'x')
    expect(games).toHaveBeenCalledWith('https://ark.exemplo.com/games', 'ana', 'x')
    expect(cinema).toHaveBeenCalledWith('https://ark.exemplo.com/cinema', 'ana', 'x')
    expect(music).toHaveBeenCalledWith('https://ark.exemplo.com/music', 'ana', 'x')
  })
})
