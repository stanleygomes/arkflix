import { afterEach, describe, expect, it, vi } from 'vitest'
import { adoptSession, clock, getAllItems, episodeLabel, loadingLabel, normalizeServer, playbackFallback, progressOf, runtime, TICKS, type Item } from './api'

describe('arkflix cinema api', () => {
  it('normaliza o servidor digitado no login', () => {
    expect(normalizeServer('filmes.exemplo.com/')).toBe('https://filmes.exemplo.com')
    expect(normalizeServer('http://localhost:8096')).toBe('http://localhost:8096')
    expect(() => normalizeServer('http://filmes.exemplo.com')).toThrow(/https/)
  })

  it('formata duração, relógio e episódio', () => {
    expect(runtime(63 * 60 * TICKS)).toBe('1h 03min')
    expect(runtime(42 * 60 * TICKS)).toBe('42 min')
    expect(runtime(20 * TICKS)).toBe('20 s')
    expect(runtime(TICKS / 4)).toBe('1 s')
    expect(runtime(45 * TICKS)).toBe('45 s')
    expect(runtime(59.6 * TICKS)).toBe('1 min')
    expect(runtime(90 * TICKS)).toBe('2 min')
    expect(clock(3725)).toBe('1:02:05')
    expect(episodeLabel({ ParentIndexNumber: 2, IndexNumber: 10 } as Item)).toBe('T2 · E10')
  })

  it('calcula o progresso pela posição quando o servidor não manda a porcentagem', () => {
    const item = { RunTimeTicks: 100 * TICKS, UserData: { PlaybackPositionTicks: 25 * TICKS } } as Item
    expect(progressOf(item)).toBe(25)
  })
})

describe('plano B do player', () => {
  it('converte uma vez quando o direto falha e depois mostra o erro', () => {
    let direct = true
    const tentativas: string[] = []
    for (let i = 0; i < 3; i++) {
      const r = playbackFallback(direct, true)
      tentativas.push(r)
      if (r === 'transcode') direct = false
      else break
    }
    expect(tentativas).toEqual(['transcode', 'fail'])
  })

  it('erro sem MediaError no direto não troca a fonte', () => {
    expect(playbackFallback(true, false)).toBe('fail')
  })
})

describe('biblioteca do Cinema', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('pagina até trazer todos os títulos, não só os 500 primeiros', async () => {
    adoptSession({ server: 'https://filmes.exemplo.com', userId: 'u1', username: 'bia', isAdmin: false, token: 't' })
    const total = 730
    const starts: number[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = new URL(String(url))
        const start = Number(u.searchParams.get('startIndex') ?? 0)
        const limit = Number(u.searchParams.get('limit'))
        starts.push(start)
        const n = Math.max(0, Math.min(limit, total - start))
        const Items = Array.from({ length: n }, (_, i) => ({ Id: `m${start + i}`, Name: `Filme ${start + i}`, Type: 'Movie' }))
        return new Response(JSON.stringify({ Items, TotalRecordCount: total }), { status: 200 })
      }),
    )
    const r = await getAllItems({ types: ['Movie'] })
    expect(r.Items).toHaveLength(total)
    expect(starts).toEqual([0, 500])
    adoptSession(null)
  })
})

describe('espera do player', () => {
  const base = { level: 1, seekTo: null, started: true, resumeAt: 0 }
  it('abre dizendo de onde retoma', () => {
    expect(loadingLabel({ ...base, started: false })).toBe('Preparando')
    expect(loadingLabel({ ...base, started: false, resumeAt: 3725 })).toBe('Retomando de 1:02:05')
  })
  it('mostra pra onde vai ao avançar', () => {
    expect(loadingLabel({ ...base, seekTo: 90 })).toBe('Indo pra 1:30')
    expect(loadingLabel(base)).toBe('Carregando')
  })
  it('fica mais direto quanto mais demora', () => {
    expect(loadingLabel({ ...base, level: 2, seekTo: 90 })).toBe('Ainda carregando…')
    expect(loadingLabel({ ...base, level: 3 })).toBe('Está demorando mais que o normal')
  })
})
