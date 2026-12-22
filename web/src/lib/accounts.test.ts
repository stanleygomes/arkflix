import { describe, expect, it, vi } from 'vitest'
import { KINDS, landingPath, readLastApp, reloadUrl, safeNext, saveLastApp, signIn, type Logins } from './accounts'

const ok = () => vi.fn().mockResolvedValue({})
const fail = (msg: string) => vi.fn().mockRejectedValue(new Error(msg))

describe('accounts', () => {
  it('arkflix: uma conta abre os três apps com os mesmos dados', async () => {
    const logins: Logins = { music: ok(), games: ok(), cinema: ok() }
    const r = await signIn('arkflix', 'https://a.exemplo.com', 'ana', 'segredo', logins)
    expect(r.apps).toEqual(['music', 'games', 'cinema'])
    expect(r.failed).toEqual([])
    for (const fn of [logins.music, logins.games, logins.cinema]) {
      expect(fn).toHaveBeenCalledWith('https://a.exemplo.com', 'ana', 'segredo')
    }
  })

  it('arkflix: um app que falha não derruba os outros', async () => {
    const logins: Logins = { music: ok(), games: fail('RomM fora'), cinema: ok() }
    const r = await signIn('arkflix', 's', 'u', 'p', logins)
    expect(r.apps).toEqual(['music', 'cinema'])
    expect(r.failed).toEqual([{ app: 'games', message: 'RomM fora' }])
  })

  it('lança o erro quando nenhum app abre', async () => {
    const logins: Logins = { music: fail('Usuário ou senha incorretos.'), games: fail('x'), cinema: fail('y') }
    await expect(signIn('arkflix', 's', 'u', 'p', logins)).rejects.toThrow('Usuário ou senha incorretos.')
  })

  it('tipos nativos só chamam o login do próprio app', async () => {
    const logins: Logins = { music: ok(), games: ok(), cinema: ok() }
    await signIn('jellyfin', 's', 'u', 'p', logins)
    expect(logins.cinema).toHaveBeenCalledOnce()
    expect(logins.music).not.toHaveBeenCalled()
    expect(logins.games).not.toHaveBeenCalled()
    expect(KINDS.romm.apps).toEqual(['games'])
    expect(KINDS.navidrome.apps).toEqual(['music'])
  })

  it('vai direto pro app quando só um abriu ou pro último usado no dispositivo', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    })
    try {
      expect(landingPath(['cinema'])).toBe('/cinema/')
      expect(landingPath(['music', 'games', 'cinema'])).toBe('/')
      saveLastApp('games')
      expect(readLastApp(['music', 'games', 'cinema'])).toBe('games')
      expect(landingPath(['music', 'games', 'cinema'])).toBe('/games/')
      expect(readLastApp(['music', 'cinema'])).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('só aceita destino dentro dos apps', () => {
    expect(safeNext('/music/albuns')).toBe('/music/albuns')
    expect(safeNext('/cinema/titulo/1?x=2')).toBe('/cinema/titulo/1?x=2')
    expect(safeNext('/videos/?canal=x')).toBe('/videos/?canal=x')
    expect(safeNext('//evil.com')).toBeNull()
    expect(safeNext('https://evil.com')).toBeNull()
    expect(safeNext('/outra')).toBeNull()
    expect(safeNext(null)).toBeNull()
  })
})

describe('recarregar depois de entrar com outra conta', () => {
  it('vai pro app pedido', () => {
    expect(reloadUrl('/app/', '/music/albuns')).toBe('/app/music/albuns')
    expect(reloadUrl('/', '/cinema/titulo/1')).toBe('/cinema/titulo/1')
    expect(reloadUrl('/app/', null)).toBe('/app/')
  })

  it('não sai do site com barra invertida nem endereço de fora', () => {
    for (const evil of ['/\\evil.com', '/\\/evil.com', '//evil.com', 'https://evil.com', '/%5Cevil.com']) {
      expect(reloadUrl('/', evil)).toBe('/')
      expect(reloadUrl('/app/', evil)).toBe('/app/')
    }
  })
})
