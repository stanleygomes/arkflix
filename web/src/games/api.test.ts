import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatBytes, login, normalizeServer, platformName, playUrl, plural } from './api'

describe('arkflix games api', () => {
  it('normaliza o servidor digitado no login', () => {
    expect(normalizeServer('jogos.exemplo.com')).toBe('https://jogos.exemplo.com')
    expect(normalizeServer('https://jogos.exemplo.com/')).toBe('https://jogos.exemplo.com')
    expect(normalizeServer('http://127.0.0.1:8080')).toBe('http://127.0.0.1:8080')
    expect(() => normalizeServer('http://jogos.exemplo.com')).toThrow(/https/)
    expect(() => normalizeServer('')).toThrow()
  })

  it('formata tamanho, plural e nome do console', () => {
    expect(formatBytes(0)).toBe('—')
    expect(formatBytes(677511168)).toBe('646 MB')
    expect(plural(1, 'jogo', 'jogos')).toBe('1 jogo')
    expect(platformName({ custom_name: '', display_name: 'PlayStation', name: 'psx' })).toBe('PlayStation')
    expect(platformName({ custom_name: 'PS1', display_name: 'PlayStation', name: 'psx' })).toBe('PS1')
  })

  it('o Jogar abre o emulador do próprio servidor, com o acesso só no fragmento', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ access_token: 'tok123', refresh_token: 'r', expires: 1800 }), { status: 200 })))
    await login('https://jogos.exemplo.com/games', 'bia', 'x').catch(() => undefined)
    vi.unstubAllGlobals()
    const url = new URL(playUrl({ id: 7, fs_name: 'Super Teste (USA).sfc', name: 'Super Teste', platform_slug: 'snes' })!)
    expect(url.origin + url.pathname).toBe('https://jogos.exemplo.com/emulator/play')
    expect(url.search).toBe('')
    const frag = new URLSearchParams(url.hash.slice(1))
    expect(frag.get('api')).toBe('https://jogos.exemplo.com/games')
    expect(frag.get('rom')).toBe('7')
    expect(frag.get('slug')).toBe('snes')
    expect(frag.get('file')).toBe('Super Teste (USA).sfc')
    expect(url.href).not.toMatch(/RomM/i)
  })

  describe('login', () => {
    afterEach(() => vi.unstubAllGlobals())

    const resposta = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

    it('conta comum: o 403 de escopo repete o pedido só com os escopos dela', async () => {
      const scopes: string[] = []
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) => {
          if (String(url).endsWith('/api/token')) {
            const scope = new URLSearchParams(String(init?.body)).get('scope') ?? ''
            scopes.push(scope)
            if (scope.includes('users.write')) return resposta(403, { detail: 'Insufficient scope' })
            return resposta(200, { access_token: 'a', refresh_token: 'r', expires: 1800 })
          }
          return resposta(200, { username: 'bia', role: 'viewer' })
        }),
      )
      const s = await login('https://jogos.exemplo.com', 'bia', 'segredo')
      expect(scopes).toHaveLength(2)
      expect(scopes[1]).not.toMatch(/users\.write|roms\.write|tasks\.run/)
      expect(s.access).toBe('a')
      expect(s.username).toBe('bia')
    })

    it('senha errada (401) não repete o pedido', async () => {
      const fetchMock = vi.fn(async () => resposta(401, {}))
      vi.stubGlobal('fetch', fetchMock)
      await expect(login('https://jogos.exemplo.com', 'bia', 'errada')).rejects.toThrow(/incorretos/)
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })
  })
})
