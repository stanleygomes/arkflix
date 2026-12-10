import { describe, expect, it } from 'vitest'
import { nowPlayingTitle } from './nowPlaying'

describe('nowPlayingTitle', () => {
  it('mostra play, faixa e artista', () => {
    expect(nowPlayingTitle('Hallelujah', 'Jeff Buckley', true)).toBe('▶ Hallelujah · Jeff Buckley')
  })
  it('mostra pausa e dispensa artista vazio', () => {
    expect(nowPlayingTitle('Hallelujah', undefined, false)).toBe('⏸ Hallelujah')
  })
})

describe('título da aba', () => {
  it('a música ganha da página e a página volta quando para', async () => {
    const doc = { title: '' }
    ;(globalThis as { document?: unknown }).document = doc
    const { setNowPlaying, setPageTitle } = await import('./nowPlaying')
    setPageTitle('Arkflix Cinema')
    expect(doc.title).toBe('Arkflix Cinema')
    setNowPlaying('▶ Faixa')
    setPageTitle('Filmes')
    expect(doc.title).toBe('▶ Faixa')
    setNowPlaying(null)
    expect(doc.title).toBe('Filmes')
  })
})
