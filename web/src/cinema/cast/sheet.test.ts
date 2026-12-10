import { describe, expect, it } from 'vitest'
import { follow, getSheet, setSheet, settle } from './sheet'

describe('folha do Cast', () => {
  it('puxar pra baixo além de 25% minimiza; pouco, volta', () => {
    expect(settle('open', 300, 0.1, 800)).toBe('min')
    expect(settle('open', 100, 0.1, 800)).toBe('open')
  })
  it('um empurrão rápido pra baixo minimiza mesmo curto (inércia)', () => {
    expect(settle('open', 40, 0.9, 800)).toBe('min')
  })
  it('puxar o mini pra cima abre; empurrão rápido também', () => {
    expect(settle('min', -300, -0.1, 800)).toBe('open')
    expect(settle('min', -20, -0.8, 800)).toBe('open')
    expect(settle('min', -20, -0.1, 800)).toBe('min')
  })
  it('empurrão contrário ao gesto cancela', () => {
    expect(settle('open', 400, -0.9, 800)).toBe('open')
  })
  it('altura zero não muda nada', () => {
    expect(settle('open', 500, 1, 0)).toBe('open')
  })
  it('o dedo segue pra baixo, e pra cima só com resistência', () => {
    expect(follow('open', 120, 800)).toBe(120)
    expect(follow('open', 2000, 800)).toBe(800)
    expect(follow('open', -60, 800)).toBe(-10)
    expect(follow('min', -200, 800)).toBe(-200)
    expect(follow('min', 60, 800)).toBe(10)
  })
  it('estado abre e fecha', () => {
    setSheet('open')
    expect(getSheet()).toBe('open')
    setSheet('min')
    expect(getSheet()).toBe('min')
  })
})
