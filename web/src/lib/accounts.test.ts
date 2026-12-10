import { describe, expect, it, vi } from 'vitest'
import { KINDS, landingPath, safeNext, signIn, type Logins } from './accounts'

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

  it('vai direto pro app quando só um abriu', () => {
    expect(landingPath(['cinema'])).toBe('/cinema/')
    expect(landingPath(['music', 'games', 'cinema'])).toBe('/')
  })

  it('só aceita destino dentro dos apps', () => {
    expect(safeNext('/music/albuns')).toBe('/music/albuns')
    expect(safeNext('/cinema/titulo/1?x=2')).toBe('/cinema/titulo/1?x=2')
    expect(safeNext('//evil.com')).toBeNull()
    expect(safeNext('https://evil.com')).toBeNull()
    expect(safeNext('/outra')).toBeNull()
    expect(safeNext(null)).toBeNull()
  })
})
