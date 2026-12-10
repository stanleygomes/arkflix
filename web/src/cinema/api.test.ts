import { describe, expect, it } from 'vitest'
import { clock, episodeLabel, normalizeServer, progressOf, runtime, TICKS, type Item } from './api'

describe('arkflix cinema api', () => {
  it('normaliza o servidor digitado no login', () => {
    expect(normalizeServer('filmes.exemplo.com/')).toBe('https://filmes.exemplo.com')
    expect(normalizeServer('http://localhost:8096')).toBe('http://localhost:8096')
    expect(() => normalizeServer('http://filmes.exemplo.com')).toThrow(/https/)
  })

  it('formata duração, relógio e episódio', () => {
    expect(runtime(63 * 60 * TICKS)).toBe('1h 03min')
    expect(runtime(42 * 60 * TICKS)).toBe('42 min')
    expect(clock(3725)).toBe('1:02:05')
    expect(episodeLabel({ ParentIndexNumber: 2, IndexNumber: 10 } as Item)).toBe('T2 · E10')
  })

  it('calcula o progresso pela posição quando o servidor não manda a porcentagem', () => {
    const item = { RunTimeTicks: 100 * TICKS, UserData: { PlaybackPositionTicks: 25 * TICKS } } as Item
    expect(progressOf(item)).toBe(25)
  })
})
