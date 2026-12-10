import { beforeEach, describe, expect, it, vi } from 'vitest'

const music = vi.fn().mockResolvedValue({})
const games = vi.fn().mockResolvedValue({})
const cinema = vi.fn().mockResolvedValue({})

vi.mock('../music/api', () => ({ login: music, getSession: () => null, logout: vi.fn() }))
vi.mock('../games/api', () => ({ login: games, getSession: () => null, logout: vi.fn() }))
vi.mock('../cinema/api', () => ({ login: cinema, getSession: () => null, logout: vi.fn() }))

const { signIn } = await import('./accounts')

describe('login por prefixo', () => {
  beforeEach(() => vi.clearAllMocks())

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
