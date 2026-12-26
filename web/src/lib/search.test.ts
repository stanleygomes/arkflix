import { describe, expect, it } from 'vitest'
import { groupHits, matchPages, norm, type Hit } from './search'

describe('pesquisa global', () => {
  it('ignora acento e caixa', () => expect(norm('Álbuns')).toBe('albuns'))

  it('sem digitar, sugere só as telas principais', () => {
    expect(matchPages('', ['music', 'games', 'cinema']).length).toBe(4)
  })

  it('só oferece telas dos apps abertos', () => {
    const r = matchPages('favor', ['music'])
    expect(r.map((h) => h.href)).toEqual(['/music/favoritas'])
  })

  it('as telas de Vídeos só aparecem quando o servidor tem', () => {
    expect(matchPages('canais', ['cinema'])).toEqual([])
    expect(matchPages('canais', ['videos'])[0].href).toBe('/videos/canais')
  })

  it('acha tela sem acento', () => {
    expect(matchPages('albuns', ['music'])[0].href).toBe('/music/albuns')
  })

  it('agrupa na ordem fixa e some com grupo vazio', () => {
    const mk = (group: Hit['group'], key: string): Hit => ({ group, key, title: key, href: '/' })
    const g = groupHits([mk('cinema', 'c'), mk('telas', 't'), mk('music', 'm')])
    expect(g.map((x) => x.id)).toEqual(['telas', 'music', 'cinema'])
  })
})

describe('busca por seção', async () => {
  const { sectionOf, searchPlaceholder } = await import('./search')
  it('acha a seção pela rota', () => {
    expect(sectionOf('/cinema/filmes')).toBe('cinema')
    expect(sectionOf('/music/')).toBe('music')
    expect(sectionOf('/games')).toBe('games')
    expect(sectionOf('/videos/canais')).toBe('videos')
    expect(sectionOf('/')).toBeNull()
    expect(sectionOf('/musicas')).toBeNull()
  })
  it('o texto da caixa diz onde busca', () => {
    expect(searchPlaceholder('cinema')).toBe('Buscar filmes e séries…')
    expect(searchPlaceholder(null)).toContain('Music, Games, Cinema')
  })
})
