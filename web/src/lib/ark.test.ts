import { afterEach, describe, expect, it, vi } from 'vitest'
import { arkRoot, forgetProbes, probeArk, resolveService, serviceUrl } from './ark'

afterEach(() => {
  forgetProbes()
  vi.unstubAllGlobals()
})

describe('ark', () => {
  it('acha a raiz do servidor tirando o prefixo do serviço', () => {
    expect(arkRoot('https://a.exemplo.com')).toBe('https://a.exemplo.com')
    expect(arkRoot('https://a.exemplo.com/')).toBe('https://a.exemplo.com')
    expect(arkRoot('https://a.exemplo.com/music')).toBe('https://a.exemplo.com')
    expect(arkRoot('https://a.exemplo.com/Cinema/')).toBe('https://a.exemplo.com')
    expect(arkRoot('https://a.exemplo.com/games')).toBe('https://a.exemplo.com')
  })

  it('monta o endereço de cada serviço', () => {
    expect(serviceUrl('https://a.exemplo.com', '/music')).toBe('https://a.exemplo.com/music')
    expect(serviceUrl('https://a.exemplo.com/cinema', '/games')).toBe('https://a.exemplo.com/games')
  })

  it('só reconhece o arkflix-server pelo /api/v1/info', async () => {
    const info = { product: 'arkflix-server', name: 'a', version: '1', writable: false, features: [] }
    const f = vi.fn(async (url: string) =>
      url === 'https://ark.exemplo.com/api/v1/info'
        ? new Response(JSON.stringify(info))
        : new Response('nope', { status: 404 }),
    )
    vi.stubGlobal('fetch', f)
    expect((await probeArk('https://ark.exemplo.com/music'))?.product).toBe('arkflix-server')
    expect(await probeArk('https://jellyfin.exemplo.com')).toBeNull()
    await probeArk('https://ark.exemplo.com')
    expect(f).toHaveBeenCalledTimes(2) // a segunda chamada da mesma raiz vem do cache
  })
})

describe('resolveService', () => {
  const info = { product: 'arkflix-server', name: 'a', version: '1', writable: false, features: [] }
  const stub = () =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => (url === 'https://ark.exemplo.com/api/v1/info' ? new Response(JSON.stringify(info)) : new Response('', { status: 404 }))),
    )

  it('raiz de um arkflix-server ganha o prefixo', async () => {
    stub()
    expect(await resolveService('https://ark.exemplo.com', '/games')).toBe('https://ark.exemplo.com/games')
    expect(await resolveService('ark.exemplo.com/', '/cinema')).toBe('https://ark.exemplo.com/cinema')
  })

  it('endereço com caminho e servidor de terceiros ficam como vieram', async () => {
    stub()
    expect(await resolveService('https://ark.exemplo.com/games', '/games')).toBe('https://ark.exemplo.com/games')
    expect(await resolveService('https://romm.exemplo.com', '/games')).toBe('https://romm.exemplo.com')
  })
})
