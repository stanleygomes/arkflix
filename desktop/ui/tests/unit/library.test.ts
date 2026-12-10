import { describe, expect, it } from 'vitest'
import { playableCount, playableLabel } from '../../src/lib/library'
import type { Game } from '../../src/lib/types'

const g = (id: string, over: Partial<Game> = {}) => ({ id, ...over }) as Game

describe('contagem de jogos do cartão Games', () => {
  it('soma locais e do servidor num número só', () => {
    const games = [g('a'), g('b'), g('c', { remote: true }), g('d', { remote: true })]
    expect(playableCount(games)).toBe(4)
  })
  it('só do servidor (34 no catálogo, nenhum local)', () => {
    const games = Array.from({ length: 34 }, (_, i) => g(`s${i}`, { remote: true }))
    expect(playableCount(games)).toBe(34)
    expect(playableLabel(34)).toBe('34 jogos')
  })
  it('jogo baixado (local e no servidor) conta uma vez', () => {
    expect(playableCount([g('a', { onServer: true }), g('a', { remote: true }), g('b')])).toBe(2)
  })
  it('ocultos não entram', () => {
    expect(playableCount([g('a'), g('b', { hidden: true })])).toBe(1)
  })
  it('rótulos no singular, plural e vazio', () => {
    expect(playableLabel(0)).toBe('Nenhum jogo ainda')
    expect(playableLabel(1)).toBe('1 jogo')
    expect(playableLabel(2)).toBe('2 jogos')
  })
})
