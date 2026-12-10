import { describe, expect, it } from 'vitest'
import { formatBytes, normalizeServer, platformName, plural } from './api'

describe('arkflix games api', () => {
  it('normaliza o servidor digitado no login', () => {
    expect(normalizeServer('jogos.exemplo.com')).toBe('https://jogos.exemplo.com')
    expect(normalizeServer('https://jogos.exemplo.com/')).toBe('https://jogos.exemplo.com')
    expect(normalizeServer('http://127.0.0.1:8080')).toBe('http://127.0.0.1:8080')
    expect(() => normalizeServer('http://jogos.exemplo.com')).toThrow(/https/)
    expect(() => normalizeServer('')).toThrow()
  })

  it('formata tamanho, plural e nome do console', () => {
    expect(formatBytes(0)).toBe('—')
    expect(formatBytes(677511168)).toBe('646 MB')
    expect(plural(1, 'jogo', 'jogos')).toBe('1 jogo')
    expect(platformName({ custom_name: '', display_name: 'PlayStation', name: 'psx' })).toBe('PlayStation')
    expect(platformName({ custom_name: 'PS1', display_name: 'PlayStation', name: 'psx' })).toBe('PS1')
  })
})
