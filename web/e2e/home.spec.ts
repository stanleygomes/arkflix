import { axe, expect, test } from './fixtures'

test('sessão expirada vira um card que leva pro login', async ({ page, app }) => {
  await page.route('**/nada/**', (route) => route.abort())
  await page.addInitScript((server) => {
    const session = { server: `${server}/nada/music`, username: 'stanley', token: 'x', salt: 'y' }
    const profile = {
      id: 'p1', name: 'Stanley', color: '#E8C9A0', kind: 'arkflix', server: `${server}/nada`, username: 'stanley',
      sessions: { music: session }, expired: ['games'],
    }
    localStorage.setItem('arkflix-profiles', JSON.stringify({ v: 2, current: 'p1', profiles: [profile] }))
    // o último app usado é o que venceu: a home não pode ficar indo e voltando
    localStorage.setItem('arkflix.last_app', 'games')
  }, app.url)
  await page.goto(app.url + '/')

  const cards = page.getByRole('region', { name: 'Seus apps' })
  await expect(cards.getByRole('link', { name: /Music/ })).toHaveAttribute('href', '/music/')
  const games = cards.getByRole('link', { name: /Games.*Sua sessão expirou.*Ir para o login/ })
  await expect(games).toBeVisible()
  await axe(page, 'home com sessão expirada')

  await games.click()
  await expect(page).toHaveURL(/\/entrar\?tipo=arkflix&next=%2Fgames%2F$/)
  await expect(page.getByLabel('Servidor do Arkflix')).toBeVisible()
})

test('a página do perfil mostra as estatísticas de cada conteúdo', async ({ page, app }) => {
  const music = (body: object) => ({ json: { 'subsonic-response': { status: 'ok', version: '1.16.1', ...body } } })
  await page.route('**/nada/**', (route) => {
    const url = route.request().url()
    if (/\/Items\/Counts/.test(url)) return route.fulfill({ json: { MovieCount: 68, SeriesCount: 15, EpisodeCount: 1823, BoxSetCount: 0 } })
    if (/getArtists/.test(url)) return route.fulfill(music({ artists: { index: [{ artist: [{ id: 'a', name: 'A', albumCount: 3 }, { id: 'b', name: 'B', albumCount: 4 }] }] } }))
    if (/getScanStatus/.test(url)) return route.fulfill(music({ scanStatus: { scanning: false, count: 90 } }))
    return route.abort() // games fora do ar: só o card dele some
  })
  await page.addInitScript((server) => {
    const base = `${server}/nada`
    const profile = {
      id: 'p1', name: 'Stanley', color: '#E8C9A0', kind: 'arkflix', server: base, username: 'stanley', expired: [],
      sessions: {
        music: { server: `${base}/music`, username: 'stanley', token: 'x', salt: 'y' },
        cinema: { server: `${base}/cinema`, username: 'stanley', userId: 'u1', token: 'x' },
        games: { server: `${base}/games`, username: 'stanley', access: 'x', refresh: 'y', expiresAt: Date.now() + 3.6e6 },
      },
    }
    localStorage.setItem('arkflix-profiles', JSON.stringify({ v: 2, current: 'p1', profiles: [profile] }))
  }, app.url)
  await page.goto(app.url + '/')

  const stats = page.getByRole('region', { name: 'Sua biblioteca' })
  await expect(stats.getByRole('listitem').filter({ hasText: 'Cinema' })).toContainText(/68\s*Filmes|Filmes\s*68/, { timeout: 15_000 })
  await expect(stats).toContainText('1.823')
  await expect(stats.getByRole('listitem').filter({ hasText: 'Music' })).toContainText(/Álbuns\s*7/)
  await expect(stats.getByRole('listitem')).toHaveCount(2)
  await axe(page, 'página do perfil com estatísticas')
  await page.screenshot({ path: test.info().outputPath('perfil.png'), fullPage: true })

  await page.goto(app.url + '/cinema/')
  await expect(page.getByRole('heading', { level: 1, name: 'Início' })).toBeAttached()
  await expect(page.getByText('Pipoca pronta')).toHaveCount(0)
})

test('o login é sempre do Arkflix, mesmo se o último foi em outro servidor', async ({ page, app }) => {
  await page.addInitScript(() => localStorage.setItem('arkflix-last', JSON.stringify({ kind: 'romm', server: 'https://jogos.example.com', username: 'ana' })))
  await page.goto(app.url + '/')
  await expect(page.getByLabel('Servidor do Arkflix')).toHaveValue('')
  await expect(page.getByRole('radio')).toHaveCount(0)
  await expect(page.getByText('Uma conta só abre Music, Games e Cinema.')).toBeVisible()
  await axe(page, 'login')
  await page.screenshot({ path: test.info().outputPath('login.png') })

  await page.goto(app.url + '/entrar?tipo=romm')
  await expect(page.getByRole('heading', { name: 'Entrar no RomM' })).toBeVisible()
  await expect(page.getByLabel('Servidor do RomM')).toHaveValue('https://jogos.example.com')
  await axe(page, 'login do RomM')
  await page.screenshot({ path: test.info().outputPath('romm.png') })
})

test('Cinema: o menu fica na linha do logo e vira cápsula no celular', async ({ page, app }) => {
  await page.route('**/nada/**', (route) => route.abort())
  await page.addInitScript((server) => {
    const cinema = { server: `${server}/nada/cinema`, username: 'stanley', userId: 'u1', token: 'x' }
    const profile = { id: 'p1', name: 'Stanley', color: '#E8C9A0', kind: 'arkflix', server: `${server}/nada`, username: 'stanley', expired: [], sessions: { cinema } }
    localStorage.setItem('arkflix-profiles', JSON.stringify({ v: 2, current: 'p1', profiles: [profile] }))
  }, app.url)
  await page.goto(app.url + '/cinema/filmes')

  const menu = page.getByRole('navigation', { name: 'Arkflix Cinema' })
  const logo = page.getByRole('link', { name: 'Arkflix Cinema' })
  await expect(menu.getByRole('link')).toHaveText(['Filmes', 'Séries', 'Minha lista'], { timeout: 15_000 })
  const boxes = async () => ({ logo: (await logo.boundingBox())!, first: (await menu.getByRole('link').first().boundingBox())!, last: (await menu.getByRole('link').last().boundingBox())! })
  for (const width of [1280, 768]) {
    await page.setViewportSize({ width, height: 800 })
    const b = await boxes()
    expect(b.first.x).toBeGreaterThan(b.logo.x + b.logo.width)
    expect(b.first.y).toBeLessThan(b.logo.y + b.logo.height)
    await page.screenshot({ path: test.info().outputPath(`menu-${width}.png`), clip: { x: 0, y: 0, width, height: 300 } })
  }
  await axe(page, 'menu do Cinema')

  // no celular: a cápsula do rodapé, com Início, e o marcador na aba atual
  const mark = page.locator('.dock__mark')
  const center = (b: { x: number; width: number }) => b.x + b.width / 2
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(menu.getByRole('link')).toHaveText(['Início', 'Filmes', 'Séries', 'Minha lista'])
    const b = await boxes()
    expect(b.first.y).toBeGreaterThan(700)
    expect(b.last.x + b.last.width).toBeLessThanOrEqual(width)
    expect(center((await mark.boundingBox())!)).toBeCloseTo(center((await menu.getByRole('link', { name: 'Filmes' }).boundingBox())!), 0)
  }
  // a cápsula é a mesma de uma página pra outra: é o que deixa o marcador deslizar
  await page.setViewportSize({ width: 390, height: 800 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await mark.evaluate((el) => {
    const seen: number[][] = ((window as any).seen = [])
    const t0 = performance.now()
    const tick = () => {
      const r = el.getBoundingClientRect()
      seen.push([r.left, r.width])
      if (performance.now() - t0 < 4000) requestAnimationFrame(tick)
    }
    tick()
  })
  await menu.getByRole('link', { name: 'Minha lista' }).click()
  await expect(menu.getByRole('link', { name: 'Minha lista' })).toHaveAttribute('aria-current', 'page')
  await expect.poll(async () => center((await mark.boundingBox())!)).toBeCloseTo(center((await menu.getByRole('link', { name: 'Minha lista' }).boundingBox())!), 0)
  const seen = await page.evaluate(() => (window as any).seen as number[][])
  const widths = seen.map((r) => r[1])
  expect(Math.max(...widths)).toBeGreaterThan(widths[0] * 1.15) // estica no caminho
  await page.emulateMedia({ reducedMotion: 'reduce' })
  // o topo diz a página, não o nome do app
  await expect(page.getByRole('banner').getByText('Minha lista').filter({ visible: true })).toHaveCount(1)
  expect((await logo.boundingBox())!.width).toBeLessThan(60)
  await page.screenshot({ path: test.info().outputPath('capsula.png') })
  await axe(page, 'menu do Cinema no celular')

  // o endereço antigo dos favoritos continua valendo
  await page.goto(app.url + '/cinema/favoritos')
  await expect(page).toHaveURL(/\/cinema\/minha-lista$/, { timeout: 15_000 })

  // Coleções está escondida, não removida: o endereço direto ainda abre
  await page.goto(app.url + '/cinema/colecoes')
  await expect(page.getByRole('heading', { level: 1, name: 'Coleções' })).toBeAttached()

  await logo.click()
  await expect(page).toHaveURL(/\/cinema\/$/)
  await expect(logo).toHaveAttribute('aria-current', 'page')
})

for (const [path, type, all] of [['filmes', 'Movie', 'Todos os filmes'], ['series', 'Series', 'Todas as séries']]) {
  test(`Cinema: ${path} abre com quatro destaques e fileiras por gênero`, async ({ page, app }) => {
    test.slow() // páginas cheias de capas: com a máquina ocupada passa de 30 s
    const items = Array.from({ length: 14 }, (_, n) => ({
      Id: `t${n}`, Name: `Título ${n}`, Type: type, ProductionYear: 1990 + n, CommunityRating: 9 - n / 10, DateCreated: `2026-01-${10 + n}`,
      Overview: 'Uma história de aventura.', Genres: n < 9 ? ['Família'] : ['Drama'], ImageTags: { Primary: 'p' }, BackdropImageTags: ['b'],
    }))
    await page.route('**/nada/**', (route) => {
      const url = new URL(route.request().url())
      if (url.pathname.endsWith('/cinema/Items')) return route.fulfill({ json: { Items: items, TotalRecordCount: items.length } })
      if (url.pathname.includes('/Images/')) return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#35506b"/></svg>' })
      return route.abort()
    })
    await page.addInitScript((server) => {
      const cinema = { server: `${server}/nada/cinema`, username: 'stanley', userId: 'u1', token: 'x' }
      const profile = { id: 'p1', name: 'Stanley', color: '#E8C9A0', kind: 'arkflix', server: `${server}/nada`, username: 'stanley', expired: [], sessions: { cinema } }
      localStorage.setItem('arkflix-profiles', JSON.stringify({ v: 2, current: 'p1', profiles: [profile] }))
    }, app.url)
    await page.goto(`${app.url}/cinema/${path}`)

    await expect(page.getByRole('region', { name: 'Em destaque' }).getByRole('tab')).toHaveCount(4, { timeout: 15_000 })
    await expect(page.getByRole('combobox')).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 2, name: /^(Recém-chegados|Família|Drama|Todos os filmes|Todas as séries)$/ })).toHaveText(['Recém-chegados', 'Família', 'Drama', all])
    await expect(page.getByRole('region', { name: all }).getByRole('link', { name: /^Título/ })).toHaveCount(14)
    await expect(page.getByRole('checkbox')).toHaveCount(0)
    await page.waitForTimeout(1000) // o destaque entra em fade: o axe mede a cor final
    await axe(page, path)
    await page.screenshot({ path: test.info().outputPath(`${path}.png`), fullPage: true })

    // com o mouse, a capa cresce e mostra as ações; no celular, só leva pro detalhe
    const catalog = page.getByRole('region', { name: all })
    const cover = catalog.getByRole('link', { name: /^Título 3,/ })
    await cover.scrollIntoViewIfNeeded()
    const small = (await cover.boundingBox())!
    await cover.hover()
    const peek = page.getByRole('group', { name: 'Prévia de Título 3' })
    await expect(peek.getByRole('link', { name: type === 'Movie' ? 'Assistir' : 'Ver episódios' })).toBeVisible()
    await expect(peek.getByRole('button', { name: 'Minha lista' })).toBeVisible()
    await expect.poll(async () => (await peek.boundingBox())!.width).toBeGreaterThan(small.width * 2)
    await axe(page, `prévia em ${path}`)
    await page.screenshot({ path: test.info().outputPath('previa.png') })
    // ir pro botão não fecha; Esc e sair com o mouse fecham
    await peek.getByRole('button', { name: 'Minha lista' }).hover()
    await expect(peek).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(peek).toHaveCount(0)
    await page.mouse.move(2, 400)
    await cover.hover()
    await expect(peek).toBeVisible()
    await page.mouse.move(2, 400)
    await expect(peek).toHaveCount(0)
    await page.setViewportSize({ width: 390, height: 800 })
    await cover.hover()
    await page.waitForTimeout(600)
    await expect(peek).toHaveCount(0)
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.mouse.move(2, 400)

    await page.locator(`a[href="/cinema/${path}?genero=Drama"]`).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Drama' })).toBeInViewport()
    await expect(page.getByRole('main').getByRole('link', { name: /^Título/ })).toHaveCount(5)
    await axe(page, `${path} de um gênero`)
    await page.getByRole('link', { name: all }).click()
    await expect(page.getByRole('region', { name: 'Em destaque' })).toBeVisible()
  })
}

test('Cinema: a série abre na temporada em que se está e volta nela depois do episódio', async ({ page, app }) => {
  const ep = (season: number, n: number, UserData = {}) => ({ Id: `t${season}e${n}`, Name: `Capítulo ${season}.${n}`, Type: 'Episode', SeriesId: 's1', SeasonId: `t${season}`, ParentIndexNumber: season, IndexNumber: n, UserData, MediaSources: [{ Id: `t${season}e${n}`, Container: 'mp4', MediaStreams: [] }] })
  const eps = [ep(1, 1), ep(1, 2), ep(2, 1, { Played: true, LastPlayedDate: '2026-12-25T10:00:00Z' }), ep(2, 2), ep(3, 1)]
  await page.route('**/nada/**', (route) => {
    const url = new URL(route.request().url())
    const list = (Items: object[]) => route.fulfill({ json: { Items, TotalRecordCount: Items.length } })
    if (url.pathname.endsWith('/UserItems/Resume')) return list([{ ...ep(2, 3), SeriesName: 'Série de Teste' }])
    if (url.pathname.endsWith('/Shows/NextUp')) return list([{ ...ep(2, 2), SeriesName: 'Série de Teste' }, { ...ep(1, 8), Id: 'u8', SeriesId: 's2', SeriesName: 'Outra' }])
    if (url.pathname.endsWith('/Items/Latest')) return route.fulfill({ json: [] })
    if (url.pathname.endsWith('/Shows/s1/Seasons')) return list([1, 2, 3].map((n) => ({ Id: `t${n}`, Name: `Temporada ${n}`, Type: 'Season', IndexNumber: n })))
    if (url.pathname.endsWith('/Shows/s1/Episodes')) return list(eps.filter((e) => [null, e.SeasonId].includes(url.searchParams.get('seasonId'))))
    if (url.pathname.endsWith('/Items/s1')) return route.fulfill({ json: { Id: 's1', Name: 'Série de Teste', Type: 'Series', ChildCount: 3 } })
    const one = eps.find((e) => url.pathname.endsWith(`/Items/${e.Id}`))
    if (one) return route.fulfill({ json: one })
    if (url.pathname.endsWith('/Similar')) return list([])
    return route.abort()
  })
  await page.addInitScript((server) => {
    const cinema = { server: `${server}/nada/cinema`, username: 'stanley', userId: 'u1', token: 'x' }
    const profile = { id: 'p1', name: 'Stanley', color: '#E8C9A0', kind: 'arkflix', server: `${server}/nada`, username: 'stanley', expired: [], sessions: { cinema } }
    localStorage.setItem('arkflix-profiles', JSON.stringify({ v: 2, current: 'p1', profiles: [profile] }))
  }, app.url)
  // no início, cada série aparece numa lista só: no meio do episódio em "continuar", senão em "próximos"
  await page.goto(app.url + '/cinema/')
  const shelf = (name: string) => page.locator('section', { has: page.getByRole('heading', { level: 2, name }) }).getByRole('link', { name: /T\d · E\d/ })
  await expect(shelf('Continuar assistindo')).toHaveCount(1, { timeout: 15_000 })
  await expect(shelf('Continuar assistindo')).toContainText('T2 · E3')
  await expect(shelf('Próximos episódios')).toHaveCount(1)
  await expect(shelf('Próximos episódios')).toContainText('T1 · E8')
  await page.goto(app.url + '/cinema/titulo/s1')
  const season = page.getByRole('combobox', { name: 'Temporada' })
  const main = page.getByRole('main')
  // a 1ª está por ver, mas a pessoa está na 2ª
  await expect(season).toHaveValue('t2', { timeout: 15_000 })
  await expect(main.getByRole('link', { name: 'Assistir T2 · E2' })).toBeVisible()

  await season.selectOption('t3')
  await expect(page).toHaveURL(/\?temporada=3$/)
  await axe(page, 'série com temporadas')
  await main.getByRole('link', { name: /Capítulo 3\.1/ }).click()
  await expect(page).toHaveURL(/\/cinema\/assistir\/t3e1$/)
  await page.goBack()
  await expect(season).toHaveValue('t3')
  await expect(main.getByRole('link', { name: /Capítulo 3\.1/ })).toBeVisible()
})
