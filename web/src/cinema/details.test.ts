import { describe, expect, it } from 'vitest'
import type { Item } from './api'
import { byNewest, canPlayBackground, clampIndex, criticBadges, episodeTitle, genreRows, languages, peopleOf, pickFeatured, ratingLabel, sectionOf, trailerEmbed, trailerKey, previewBox, currentEpisode, homeQueues } from './details'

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

describe('vitrine de filmes e séries', () => {
  const mk = (n: number, o: Partial<Item> = {}): Item => ({ Id: `i${n}`, Name: `T${n}`, Type: 'Movie', BackdropImageTags: ['b'], CommunityRating: 10 - n / 10, ...o })
  const many = Array.from({ length: 20 }, (_, n) => mk(n))
  const day = 86_400_000

  it('destaca quatro, só com imagem de fundo, entre os de melhor nota', () => {
    const got = pickFeatured([mk(50, { BackdropImageTags: [], CommunityRating: 10 }), ...many], 0)
    expect(got.map((i) => i.Id)).toEqual(['i0', 'i1', 'i2', 'i3'])
  })
  it('troca a cada dia e dá a volta sem repetir', () => {
    expect(pickFeatured(many, day)[0].Id).toBe('i4')
    expect(pickFeatured(many, 3 * day)[0].Id).toBe('i0')
    expect(new Set(pickFeatured(many.slice(0, 5), day).map((i) => i.Id)).size).toBe(4)
  })
  it('acervo pequeno mostra o que tem', () => {
    expect(pickFeatured(many.slice(0, 2), day)).toHaveLength(2)
    expect(pickFeatured([], day)).toEqual([])
  })
  it('gêneros com títulos suficientes viram fileira, do maior pro menor', () => {
    const list = many.map((i, n) => ({ ...i, Genres: n < 4 ? ['Drama', 'Família'] : n < 10 ? ['Família'] : n === 10 ? ['Terror'] : [] }))
    expect(genreRows(list).map((r) => [r.genre, r.items.length])).toEqual([['Família', 10], ['Drama', 4]])
  })
  it('os mais novos primeiro, sem mexer na lista original', () => {
    const list = [mk(1, { DateCreated: '2026-01-01' }), mk(2, { DateCreated: '2026-03-01' }), mk(3)]
    expect(byNewest(list).map((i) => i.Id)).toEqual(['i2', 'i1', 'i3'])
    expect(list[0].Id).toBe('i1')
  })
})

describe('previewBox', () => {
  const poster = (left: number) => ({ left, top: 300, width: 150, height: 225 })
  it('cresce centrada na capa, em 16:9', () => {
    const b = previewBox(poster(500), 1280)
    expect(b.left + b.width / 2).toBeCloseTo(575)
    expect(b.top + b.height / 2).toBeCloseTo(412.5)
    expect(b.width / b.height).toBeCloseTo(16 / 9)
  })
  it('nas pontas, não sai da tela', () => {
    expect(previewBox(poster(20), 1280).left).toBe(16)
    const right = previewBox(poster(1110), 1280)
    expect(right.left + right.width).toBeCloseTo(1264)
  })
})

describe('currentEpisode', () => {
  const ep = (Id: string, Played = false, LastPlayedDate?: string) => ({ Id, Name: Id, Type: 'Episode', UserData: { Played, LastPlayedDate } }) as Item
  it('segue de onde a pessoa está, mesmo com a 1ª temporada por ver', () => {
    expect(currentEpisode([ep('t1e1'), ep('t1e2'), ep('t2e1', true, '2026-12-25T10:00:00Z'), ep('t2e2'), ep('t2e3')])?.Id).toBe('t2e2')
    expect(currentEpisode([ep('t1e1'), ep('t2e1', true, '2026-12-25T10:00:00Z'), ep('t2e2', false, '2026-12-26T10:00:00Z')])?.Id).toBe('t2e2')
  })
  it('sem nada visto, o primeiro; tudo visto, nenhum; no fim, volta pro que falta', () => {
    expect(currentEpisode([ep('t1e1'), ep('t1e2')])?.Id).toBe('t1e1')
    expect(currentEpisode([ep('t1e1', true, '2026-12-25T10:00:00Z')])).toBeNull()
    expect(currentEpisode([ep('t1e1'), ep('t1e2', true, '2026-12-25T10:00:00Z')])?.Id).toBe('t1e1')
  })
})

describe('homeQueues', () => {
  const it_ = (Id: string, SeriesId?: string) => ({ Id, Name: Id, Type: SeriesId ? 'Episode' : 'Movie', SeriesId }) as Item
  it('cada série aparece uma vez só, em continuar ou em próximos', () => {
    const q = homeQueues([it_('pooh-t2e3', 'pooh'), it_('carros'), it_('pooh-t1e1', 'pooh')], [it_('pooh-t2e2', 'pooh'), it_('urso-t1e8', 'urso')])
    expect(q.resume.map((i) => i.Id)).toEqual(['pooh-t2e3', 'carros'])
    expect(q.nextUp.map((i) => i.Id)).toEqual(['urso-t1e8'])
  })
})
