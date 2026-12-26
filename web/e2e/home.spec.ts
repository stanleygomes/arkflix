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
  await expect(page.getByRole('radio', { name: 'Arkflix' })).toBeChecked()
})
