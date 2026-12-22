import { afterEach, describe, expect, it, vi } from 'vitest'
import { albumTitle, formatLong, formatTime, login, normalizeServer, plainText } from './api'

describe('arkflix music api', () => {
  it('normaliza o servidor digitado no login', () => {
    expect(normalizeServer('musica.exemplo.com')).toBe('https://musica.exemplo.com')
    expect(normalizeServer(' https://musica.exemplo.com/ ')).toBe('https://musica.exemplo.com')
    expect(normalizeServer('https://exemplo.com/navidrome/')).toBe('https://exemplo.com/navidrome')
    expect(normalizeServer('http://localhost:4533')).toBe('http://localhost:4533')
  })

  it('recusa servidor vazio, inválido ou http fora de localhost', () => {
    expect(() => normalizeServer('')).toThrow()
    expect(() => normalizeServer('http://musica.exemplo.com')).toThrow(/https/)
    expect(() => normalizeServer('https://')).toThrow()
  })

  it('formata tempos e títulos', () => {
    expect(formatTime(0)).toBe('0:00')
    expect(formatTime(65)).toBe('1:05')
    expect(formatTime(3725)).toBe('1:02:05')
    expect(formatLong(7571)).toBe('2 h 6 min')
    expect(formatLong(20)).toBe('20 s')
    expect(formatLong(0.3)).toBe('1 s')
    expect(formatLong(59.6)).toBe('1 min')
    expect(formatLong(125)).toBe('2 min')
    expect(albumTitle('[Unknown Album]', 'Single')).toBe('Single')
    expect(albumTitle('A/B')).toBe('A/B')
  })

  it('tira o HTML da biografia sem executar nada', () => {
    expect(plainText('Oi <b>mundo</b> &amp; cia. <a href="https://x">Read more</a>')).toBe('Oi mundo & cia.')
  })

  describe('login', () => {
    afterEach(() => vi.unstubAllGlobals())

    it('sem /auth/login (404) cai no login pela API Subsonic', async () => {
      const urls: string[] = []
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          urls.push(String(url))
          if (String(url).includes('/auth/login')) return new Response('', { status: 404 })
          return new Response(JSON.stringify({ 'subsonic-response': { status: 'ok' } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }),
      )
      const s = await login('https://musica.exemplo.com', 'bia', 'segredo')
      expect(urls[0]).toContain('/auth/login')
      expect(urls[1]).toContain('/rest/ping')
      expect(urls[1]).not.toContain('segredo')
      expect(s.username).toBe('bia')
      expect(s.jwt).toBeUndefined()
    })
  })
})

describe('álbuns', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('pagina até trazer todos, não só os 500 primeiros', async () => {
    const { adoptSession, getAllAlbums } = await import('./api')
    adoptSession({ server: 'https://musica.exemplo.com', username: 'bia', name: 'Bia', token: 't', salt: 's' })
    const total = 1100
    const offsets: number[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = new URL(String(url))
        const offset = Number(u.searchParams.get('offset'))
        const size = Number(u.searchParams.get('size'))
        offsets.push(offset)
        const n = Math.max(0, Math.min(size, total - offset))
        const album = Array.from({ length: n }, (_, i) => ({ id: `al${offset + i}`, name: `Álbum ${offset + i}` }))
        return new Response(JSON.stringify({ 'subsonic-response': { status: 'ok', albumList2: { album } } }), { status: 200 })
      }),
    )
    const all = await getAllAlbums('alphabeticalByName')
    expect(all).toHaveLength(total)
    expect(offsets).toEqual([0, 500, 1000])
    adoptSession(null)
  })
})
