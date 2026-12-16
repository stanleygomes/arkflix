import { afterEach, describe, expect, it, vi } from 'vitest'
import { desktopCall, parseInfo } from './desktop'

afterEach(() => vi.unstubAllGlobals())

describe('desktop', () => {
  it('só reconhece o app desktop', () => {
    expect(parseInfo({ app: 'arkflix-desktop', version: 'v1.2.3', platform: 'linux' })).toEqual({ app: 'arkflix-desktop', version: 'v1.2.3', platform: 'linux' })
    expect(parseInfo({ app: 'outro' })).toBeNull()
    expect(parseInfo('<!doctype html>')).toBeNull()
    expect(parseInfo(null)).toBeNull()
  })

  it('chama o núcleo com o cabeçalho e devolve o resultado', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ result: { id: 'abc', remote: false } })))
    vi.stubGlobal('fetch', fetch)
    await expect(desktopCall('LocalGame', 3, 'snes', 'smw.zip')).resolves.toEqual({ id: 'abc', remote: false })
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('/api/call/LocalGame')
    expect(init.headers['X-Arkflix']).toBe('1')
    expect(JSON.parse(init.body)).toEqual([3, 'snes', 'smw.zip'])
  })

  it('erro do núcleo vira a mensagem dele', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'já tem um jogo aberto' }), { status: 422 })))
    await expect(desktopCall('Play', 'abc', '')).rejects.toThrow('já tem um jogo aberto')
  })
})
