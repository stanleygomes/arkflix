import { describe, expect, it } from 'vitest'
import { splitTabs, type TabItem } from './TabBar'

const t = (to: string, primary = false): TabItem => ({ to, label: to, primary })

describe('splitTabs', () => {
  it('até 5 abas: todas na barra, sem Mais', () => {
    const items = [t('a'), t('b'), t('c'), t('d'), t('e')]
    expect(splitTabs(items)).toEqual({ shown: items, more: [] })
  })
  it('mais de 5: as principais (até 4) na barra e o resto no Mais', () => {
    const items = [t('a', true), t('b'), t('c', true), t('d', true), t('e', true), t('f', true)]
    const { shown, more } = splitTabs(items)
    expect(shown.map((i) => i.to)).toEqual(['a', 'c', 'd', 'e'])
    expect(more.map((i) => i.to)).toEqual(['b', 'f'])
  })
  it('sem principais marcadas: as 4 primeiras', () => {
    const { shown, more } = splitTabs([t('a'), t('b'), t('c'), t('d'), t('e'), t('f')])
    expect(shown.map((i) => i.to)).toEqual(['a', 'b', 'c', 'd'])
    expect(more.map((i) => i.to)).toEqual(['e', 'f'])
  })
})
