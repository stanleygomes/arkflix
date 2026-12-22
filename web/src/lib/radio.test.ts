import { describe, expect, it } from 'vitest'
import { radioKey, radioTabStop } from './radio'

describe('grupo de rádios', () => {
  it('o Tab para na marcada ou, sem nenhuma, na primeira', () => {
    expect(radioTabStop(2, 5)).toBe(2)
    expect(radioTabStop(-1, 5)).toBe(0)
    expect(radioTabStop(7, 5)).toBe(0)
  })

  it('setas andam e dão a volta nas pontas', () => {
    expect(radioKey('ArrowRight', 1, 5)).toBe(2)
    expect(radioKey('ArrowDown', 1, 5)).toBe(2)
    expect(radioKey('ArrowLeft', 1, 5)).toBe(0)
    expect(radioKey('ArrowUp', 1, 5)).toBe(0)
    expect(radioKey('ArrowRight', 4, 5)).toBe(0)
    expect(radioKey('ArrowLeft', 0, 5)).toBe(4)
  })

  it('Home e End vão pra primeira e última', () => {
    expect(radioKey('Home', 3, 5)).toBe(0)
    expect(radioKey('End', 0, 5)).toBe(4)
  })

  it('outras teclas e grupo vazio não mexem', () => {
    expect(radioKey('Enter', 2, 5)).toBeNull()
    expect(radioKey(' ', 2, 5)).toBeNull()
    expect(radioKey('ArrowRight', 0, 0)).toBeNull()
  })
})
