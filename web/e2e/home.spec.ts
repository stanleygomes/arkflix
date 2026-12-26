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

test('Cinema: o menu fica na linha do logo e desce no celular', async ({ page, app }) => {
  await page.route('**/nada/**', (route) => route.abort())
  await page.addInitScript((server) => {
    const cinema = { server: `${server}/nada/cinema`, username: 'stanley', userId: 'u1', token: 'x' }
    const profile = { id: 'p1', name: 'Stanley', color: '#E8C9A0', kind: 'arkflix', server: `${server}/nada`, username: 'stanley', expired: [], sessions: { cinema } }
    localStorage.setItem('arkflix-profiles', JSON.stringify({ v: 2, current: 'p1', profiles: [profile] }))
  }, app.url)
  await page.goto(app.url + '/cinema/filmes')

  const menu = page.getByRole('navigation', { name: 'Arkflix Cinema' })
  const logo = page.getByRole('link', { name: 'Arkflix Cinema' })
  await expect(menu.getByRole('link')).toHaveText(['Filmes', 'Séries', 'Coleções', 'Favoritos'])
  const boxes = async () => ({ logo: (await logo.boundingBox())!, first: (await menu.getByRole('link').first().boundingBox())!, last: (await menu.getByRole('link').last().boundingBox())! })
  for (const width of [1280, 768]) {
    await page.setViewportSize({ width, height: 800 })
    const b = await boxes()
    expect(b.first.x).toBeGreaterThan(b.logo.x + b.logo.width)
    expect(b.first.y).toBeLessThan(b.logo.y + b.logo.height)
    await page.screenshot({ path: test.info().outputPath(`menu-${width}.png`), clip: { x: 0, y: 0, width, height: 300 } })
  }
  await axe(page, 'menu do Cinema')

  // no celular: segunda linha, com as quatro abas inteiras na tela
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 800 })
    const b = await boxes()
    expect(b.first.y).toBeGreaterThanOrEqual(b.logo.y + b.logo.height)
    expect(b.last.x + b.last.width).toBeLessThanOrEqual(width)
    await page.screenshot({ path: test.info().outputPath(`menu-${width}.png`), clip: { x: 0, y: 0, width, height: 300 } })
  }
  await axe(page, 'menu do Cinema no celular')

  await logo.click()
  await expect(page).toHaveURL(/\/cinema\/$/)
  await expect(logo).toHaveAttribute('aria-current', 'page')
})
