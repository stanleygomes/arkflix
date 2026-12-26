import { axe, expect, test } from './fixtures'

test('Vídeos: feed sem filtros, canais, busca do topo e conta no perfil', async ({ page, app }) => {
  const asked: string[] = []
  await page.route('https://i.ytimg.com/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#35506b"/></svg>' }))
  await page.route('https://www.youtube-nocookie.com/**', (route) => route.abort())
  await page.route('**/nada/**', (route) => {
    const url = route.request().url()
    if (url.endsWith('/api/v1/info')) return route.fulfill({ json: { product: 'arkflix-server', name: 'x', version: '1', writable: false, features: ['youtube'] } })
    if (url.endsWith('/api/v1/youtube')) return route.fulfill({ json: { connected: true, canLogin: true, running: false, syncedAt: '2026-12-26T10:00:00Z', expiresAt: '', error: '', channels: 2, failing: 0, videos: 5 } })
    if (url.includes('/youtube/channels')) return route.fulfill({ json: [{ id: 'UCa', title: 'Canal da Ana', videos: 4, error: '' }, { id: 'UCb', title: 'Oficina', videos: 1, error: '' }] })
    if (url.includes('/youtube/videos')) {
      const p = new URL(url).searchParams
      asked.push(p.get('channel') ?? p.get('q') ?? 'feed')
      const n = p.get('channel') ? 4 : 5
      return route.fulfill({ json: { total: n, items: Array.from({ length: n }, (_, i) => ({ id: `abcdefghij${i}`, channelId: 'UCa', channel: 'Canal da Ana', title: `Vídeo número ${i}`, description: '', publishedAt: '2026-12-25T10:00:00Z', seconds: 600 + i, views: 1, short: false })) } })
    }
    return route.abort()
  })
  await page.addInitScript((server) => {
    const cinema = { server: `${server}/nada/cinema`, username: 'stanley', userId: 'u1', token: 'x' }
    const profile = { id: 'p1', name: 'Stanley', color: '#E8C9A0', kind: 'arkflix', server: `${server}/nada`, username: 'stanley', expired: [], sessions: { cinema } }
    localStorage.setItem('arkflix-profiles', JSON.stringify({ v: 2, current: 'p1', profiles: [profile] }))
  }, app.url)
  await page.goto(app.url + '/videos/')
  await expect(page.getByRole('heading', { level: 1, name: 'Feed' })).toBeAttached({ timeout: 15_000 })
  const menu = page.getByRole('navigation', { name: 'Arkflix Vídeos' })
  await expect(menu.getByRole('link')).toHaveText(['Feed', 'Canais', 'Playlists'])
  const logo = (await page.getByRole('banner').getByRole('link', { name: 'Arkflix Vídeos' }).boundingBox())!
  const first = (await menu.getByRole('link').first().boundingBox())!
  expect(first.x).toBeGreaterThan(logo.x + logo.width)
  expect(first.y).toBeLessThan(logo.y + logo.height)
  const main = page.getByRole('main')
  await expect(main.getByRole('link', { name: /Vídeo número/ })).toHaveCount(5)
  await expect(main.getByRole('combobox')).toHaveCount(0)
  await expect(main.getByRole('searchbox')).toHaveCount(0)
  await axe(page, 'feed de vídeos')
  await page.screenshot({ path: test.info().outputPath('videos.png') })
  await page.setViewportSize({ width: 390, height: 800 })
  await expect(menu.getByRole('link')).toHaveText(['Feed', 'Canais', 'Playlists'])
  await axe(page, 'feed no celular')
  await page.screenshot({ path: test.info().outputPath('videos-m.png') })
  await page.setViewportSize({ width: 1280, height: 900 })

  // canais: página própria, e cada um com os vídeos dele
  await menu.getByRole('link', { name: 'Canais' }).click()
  await expect(main.getByRole('listitem')).toHaveCount(2)
  await axe(page, 'canais')
  await page.screenshot({ path: test.info().outputPath('canais.png') })
  await main.getByRole('link', { name: /Canal da Ana/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Canal da Ana' })).toBeVisible()
  await expect(main.getByRole('link', { name: /Vídeo número/ })).toHaveCount(4)
  expect(asked).toContain('UCa')
  await page.goto(app.url + '/videos/?canal=UCb')
  await expect(page).toHaveURL(/\/videos\/canais\/UCb$/, { timeout: 15_000 })

  // a lupa do topo acha canais e vídeos
  await page.getByRole('button', { name: /Pesquisar/ }).click()
  await page.getByRole('combobox', { name: 'Pesquisar' }).fill('ana')
  const results = page.getByRole('listbox', { name: 'Resultados' })
  await expect(results.getByRole('option', { name: /Canal da Ana Canal/ })).toBeVisible()
  await axe(page, 'busca de vídeos')
  await results.getByRole('option', { name: /Vídeo número 2/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Vídeo número 2' })).toBeVisible()

  // a conta do YouTube mora na página do perfil
  await page.getByRole('link', { name: /^Início, perfil/ }).click()
  const account = page.getByRole('link', { name: /Conta do YouTube.*Conectada/ })
  await expect(account).toBeVisible()
  await axe(page, 'perfil com a conta do YouTube')
  await page.screenshot({ path: test.info().outputPath('perfil-yt.png'), fullPage: true })
  await account.click()
  await expect(page.getByRole('heading', { level: 1, name: 'Conta do YouTube' })).toBeVisible()
})
