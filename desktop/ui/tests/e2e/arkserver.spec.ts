import type { Page } from '@playwright/test'
import { axe, expect, gameOption, open, test, type App, toGames } from './fixtures'

const call = async (page: Page, app: App, m: string, args: unknown[] = []) => {
  const res = await page.request.post(`${app.url}/api/call/${m}`, { data: args, headers: { 'X-Arkflix': '1' } })
  const body = await res.json()
  expect(res.ok(), `${m}: ${body.error}`).toBeTruthy()
  return body.result
}

/** Liga o perfil (Jellyfin) e o app (RomM) no arkflix-server falso. */
async function link(page: Page, app: App, profile = 'main') {
  const base = `${app.url}/fake-arkflix`
  await call(page, app, 'ConnectWatch', [profile, base, 'stanley', 'senha123'])
  if (profile === 'main') await call(page, app, 'ConnectRemote', [base, 'stanley', 'senha123'])
  // o catálogo do RomM chega em segundo plano: espera os jogos do servidor
  await expect.poll(async () => (await call(page, app, 'RemoteStatus')).games).toBe(3)
}

test('servidor arkflix: listas em filmes e jogos', async ({ page, app }) => {
  await page.goto(app.url)
  await toGames(page)
  await link(page, app)
  await open(page, app)

  // jogos: a lista do servidor vira fileira do Início (só o que está aqui)
  const shelf = page.locator('section.shelf', { hasText: 'Sessão de sábado' })
  await expect(shelf.locator('[data-game]')).toHaveCount(1)
  await expect(shelf.getByText('(lista do servidor)')).toBeAttached()

  // filmes e séries: aba Listas com uma fileira por lista
  await page.locator('[data-section="watch"]').click()
  await page.locator('[data-watch-tab="lists"]').click()
  const row = page.locator('section.shelf', { hasText: 'Sessão de sábado' })
  await expect(row.locator('[data-item]')).toHaveCount(2)
  await expect(row.locator('[data-item="m1"] img')).toHaveAttribute('src', /\/api\/v1\/items\/m1\/image/)
  await axe(page, 'aba listas')

  // abrir a lista: grade, jogos e tirar item (botão West)
  await row.getByRole('button', { name: 'Abrir lista Sessão de sábado' }).click()
  await expect(page.getByRole('heading', { name: 'Sessão de sábado', level: 1 })).toBeVisible()
  const grid = page.locator('.grid [data-item]')
  await expect(grid).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Ver os jogos (2)' })).toBeVisible()
  await axe(page, 'lista do servidor')
  await grid.first().focus()
  await page.keyboard.press('i')
  await expect(grid).toHaveCount(1)
  await expect(page.getByText('saiu da lista')).toBeVisible()

  // jogos da lista na Biblioteca (o remoto também)
  await page.getByRole('button', { name: 'Ver os jogos (2)' }).click()
  await expect(page.locator('.grid [data-game]')).toHaveCount(2)
  await axe(page, 'jogos da lista do servidor')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')

  // página do filme: adicionar à lista (e criar uma)
  await page.locator('[data-watch-tab="movies"]').click()
  await page.locator('.grid [data-item="m3"]').click()
  await page.getByRole('button', { name: 'Adicionar à lista' }).click()
  const picker = page.getByRole('dialog', { name: 'Listas do servidor' })
  const check = picker.getByRole('checkbox', { name: /Sessão de sábado/ })
  await expect(check).toHaveAttribute('aria-checked', 'false')
  await check.click()
  await expect(check).toHaveAttribute('aria-checked', 'true')
  await picker.getByRole('button', { name: 'Nova lista' }).click()
  await page.getByRole('dialog', { name: 'Nova lista do servidor' }).getByLabel('Nova lista do servidor').fill('Pra Nina')
  await page.keyboard.press('Enter')
  await expect(picker.getByRole('checkbox', { name: /Pra Nina/ })).toHaveAttribute('aria-checked', 'true')
  await axe(page, 'listas do servidor no filme')
  await picker.getByRole('button', { name: 'Pronto' }).click()
  await expect(page.getByRole('button', { name: 'Esconder do servidor' })).toHaveCount(0) // o desktop só consome

  // jogo do servidor: listas de lá no menu Opções
  await page.keyboard.press('Escape') // sai da página do filme
  await page.locator('[data-section="games"]').click()
  await page.locator('.shelf [data-game][aria-label^="Super Mario World"]').first().click()
  await gameOption(page, 'Listas do servidor')
  const gp = page.getByRole('dialog', { name: 'Listas do servidor' })
  await expect(gp.getByRole('checkbox', { name: /Sessão de sábado/ })).toHaveAttribute('aria-checked', 'true')
  await gp.getByRole('button', { name: 'Pronto' }).click()
  await page.getByRole('button', { name: 'Opções', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Opções' }).getByRole('button', { name: 'Esconder do servidor' })).toHaveCount(0)
})

test('servidor arkflix: perfil infantil só vê as listas', async ({ page, app }) => {
  await page.goto(app.url)
  await toGames(page)
  const nina = await call(page, app, 'CreateProfile', ['Nina', 'mushroom', '#d8579a'])
  await call(page, app, 'SetProfileKids', [nina.id, true])
  await link(page, app)
  await link(page, app, nina.id)
  await page.goto(app.url)
  await toGames(page)
  await page.getByRole('button', { name: /^Nina/ }).click()
  await toGames(page)
  await expect(page.getByRole('button', { name: /^Você: Nina/ })).toBeVisible()

  await page.locator('[data-section="watch"]').click()
  await page.locator('[data-watch-tab="lists"]').click()
  await page.getByRole('button', { name: 'Abrir lista Sessão de sábado' }).click()
  await expect(page.locator('.grid [data-item]')).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Renomear' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Apagar lista' })).toHaveCount(0)
  await axe(page, 'lista do servidor no infantil')
  await page.locator('.grid [data-item="m1"]').click()
  await expect(page.getByRole('heading', { name: 'O Grande Teste' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Adicionar à lista' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Esconder do servidor' })).toHaveCount(0)

  await page.getByRole('button', { name: /^Você: Nina/ }).click()
  await expect(page.locator('main.you [data-item]')).toHaveText([/Perfil/, /Central/])
})
