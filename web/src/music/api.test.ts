import { describe, expect, it } from 'vitest'
import { albumTitle, formatLong, formatTime, normalizeServer, plainText } from './api'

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
    expect(albumTitle('[Unknown Album]', 'Single')).toBe('Single')
    expect(albumTitle('A/B')).toBe('A/B')
  })

  it('tira o HTML da biografia sem executar nada', () => {
    expect(plainText('Oi <b>mundo</b> &amp; cia. <a href="https://x">Read more</a>')).toBe('Oi mundo & cia.')
  })
})
