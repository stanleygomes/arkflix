import { describe, expect, it } from 'vitest'
import { canPlayBackground, clampIndex, criticBadges, episodeTitle, languages, peopleOf, ratingLabel, sectionOf, trailerEmbed, trailerKey } from './details'

describe('trailer', () => {
  it('lê a chave do YouTube', () => {
    expect(trailerKey({ RemoteTrailers: [{ Url: 'https://www.youtube.com/watch?v=abc123XYZ_-' }] })).toBe('abc123XYZ_-')
    expect(trailerKey({ RemoteTrailers: [{ Url: 'https://youtu.be/abc123XYZ' }] })).toBe('abc123XYZ')
  })
  it('sem trailer ou com URL de outro site, nada', () => {
    expect(trailerKey({})).toBeNull()
    expect(trailerKey({ RemoteTrailers: [{ Url: 'lixo' }, { Url: 'https://vimeo.com/123456789' }] })).toBeNull()
  })
  it('o embed é o domínio sem cookies', () => {
    expect(trailerEmbed('abc123')).toBe('https://www.youtube-nocookie.com/embed/abc123?autoplay=1&rel=0')
  })
})

describe('classificação', () => {
  it('por extenso', () => {
    expect(ratingLabel('L')).toBe('Livre')
    expect(ratingLabel('14')).toBe('14 anos')
    expect(ratingLabel('PG-13')).toBe('PG-13')
  })
})

describe('idiomas', () => {
  const s = [
    { Type: 'Video', Index: 0 },
    { Type: 'Audio', Index: 1, Language: 'por' },
    { Type: 'Audio', Index: 2, Language: 'eng' },
    { Type: 'Audio', Index: 3, Language: 'por' },
    { Type: 'Subtitle', Index: 4, Language: 'jpn' },
    { Type: 'Subtitle', Index: 5, Language: 'und' },
    { Type: 'Subtitle', Index: 6, Language: 'xx', DisplayLanguage: 'Klingon' },
  ]
  it('nomes em pt-BR, sem repetir nem lixo', () => {
    expect(languages(s, 'Audio')).toEqual(['Português', 'Inglês'])
    expect(languages(s, 'Subtitle')).toEqual(['Japonês', 'Klingon'])
    expect(languages(undefined, 'Audio')).toEqual([])
  })
})

describe('aba do menu', () => {
  it('segue o tipo do título', () => {
    expect(sectionOf('Series')).toBe('/cinema/series')
    expect(sectionOf('Movie')).toBe('/cinema/filmes')
    expect(sectionOf('BoxSet')).toBe('/cinema/colecoes')
    expect(sectionOf(undefined)).toBeUndefined()
  })
})

describe('nome do episódio', () => {
  it('numera, sem repetir o nome genérico', () => {
    expect(episodeTitle({ Name: 'Shabbat', IndexNumber: 2 })).toBe('2. Shabbat')
    expect(episodeTitle({ Name: 'Episódio 1', IndexNumber: 1 })).toBe('Episódio 1')
    expect(episodeTitle({ Name: 'Especial' })).toBe('Especial')
  })
})

describe('pessoas', () => {
  it('filtra o tipo e tira repetido', () => {
    const p = [
      { Id: '1', Name: 'A', Type: 'Actor' },
      { Id: '2', Name: 'A', Type: 'Actor' },
      { Id: '3', Name: 'B', Type: 'Director' },
    ]
    expect(peopleOf(p, 'Actor').map((x) => x.Name)).toEqual(['A'])
    expect(peopleOf(undefined, 'Actor')).toEqual([])
  })
})

describe('trailer de fundo', () => {
  const ok = { reducedMotion: false, saveData: false, castActive: false, key: 'abc123' }
  it('toca quando nada impede', () => expect(canPlayBackground(ok)).toBe(true))
  it.each([
    ['sem trailer', { key: null }],
    ['menos movimento', { reducedMotion: true }],
    ['economia de dados', { saveData: true }],
    ['Cast ativo', { castActive: true }],
  ])('não toca: %s', (_n, o) => expect(canPlayBackground({ ...ok, ...o })).toBe(false))
})

describe('criticBadges', () => {
  it('mostra só o que existe, com vírgula e fresco/podre', () => {
    expect(criticBadges({}).length).toBe(0)
    const all = criticBadges({ ImdbRating: 7.3, CriticRating: 98, Metascore: 83 })
    expect(all.map((b) => b.text)).toEqual(['★ IMDb 7,3', '🍅 98%', 'MC 83'])
    expect(all.map((b) => b.value)).toEqual(['7,3', '98%', '83'])
    expect(criticBadges({ CriticRating: 59 })[0].fresh).toBe(false)
    expect(criticBadges({ CriticRating: 60 })[0].fresh).toBe(true)
    expect(criticBadges({ Metascore: 70 }).map((b) => b.key)).toEqual(['mc'])
  })
})

describe('destaque', () => {
  it('não passa do fim quando a lista encolhe', () => {
    expect(clampIndex(4, 6)).toBe(4)
    expect(clampIndex(4, 3)).toBe(2)
    expect(clampIndex(5, 1)).toBe(0)
    expect(clampIndex(2, 0)).toBe(0)
    expect(clampIndex(-1, 3)).toBe(0)
  })
})
