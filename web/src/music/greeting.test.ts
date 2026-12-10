import { describe, expect, it } from 'vitest'
import { firstName } from './HomePage'

describe('firstName', () => {
  it('usa só o primeiro nome', () => expect(firstName('Stanley Gomes')).toBe('Stanley'))
  it('corta o e-mail no @ e capitaliza', () => expect(firstName('music@arkflix.vercel.app')).toBe('Music'))
  it('separa por ponto e traço', () => expect(firstName('ana.maria@x.com')).toBe('Ana'))
  it('aguenta vazio', () => expect(firstName(undefined)).toBe(''))
})
