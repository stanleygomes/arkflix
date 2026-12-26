import { axe, expect, signIn, test } from './fixtures'

test('Este PC: aparece no app e instala o que falta', async ({ page, app }) => {
  await signIn(page, app)
  await page.getByRole('link', { name: 'Este PC' }).click()
  await expect(page.getByRole('heading', { name: 'Falta instalar' })).toBeVisible()
  await expect(page.getByText('Cores do RetroArch: 8 de 9')).toBeVisible()
  await axe(page, 'Este PC')

  await page.getByRole('button', { name: 'Instalar o que falta' }).click()
  await expect(page.getByRole('heading', { name: 'Tudo instalado' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('Cores do RetroArch: 9 de 9')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Instalar o que falta' })).toBeDisabled()
})

test('jogo do servidor: baixa pro PC e abre no emulador', async ({ page, app }) => {
  await signIn(page, app)
  await page.goto(app.url + '/games/jogo/1')
  await expect(page.getByRole('heading', { name: 'Donkey Kong Country' })).toBeVisible()
  await page.getByRole('button', { name: 'Baixar pro PC' }).click()
  await expect(page.getByRole('button', { name: 'Jogar no PC' })).toBeVisible({ timeout: 15_000 })
  await axe(page, 'página do jogo')

  await page.getByRole('button', { name: 'Jogar no PC' }).click()
  await expect(page.getByText('Abrindo no emulador do PC.')).toBeVisible()
  await expect.poll(() => app.calls()).toContain('Donkey Kong Country')
})

test('jogo que já está no PC: joga direto', async ({ page, app }) => {
  await signIn(page, app)
  await page.goto(app.url + '/games/jogo/3')
  await expect(page.getByRole('button', { name: 'Jogar no PC' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Baixar pro PC' })).toHaveCount(0)
})

test.describe('download lento', () => {
  test.use({ romSlowMs: 300 })

  test('o botão mostra o andamento do download', async ({ page, app }) => {
    await signIn(page, app)
    await page.goto(app.url + '/games/jogo/1')
    await page.getByRole('button', { name: 'Baixar pro PC' }).click()
    await expect(page.getByRole('status').filter({ hasText: /Baixando \d+%/ })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Jogar no PC' })).toBeVisible({ timeout: 20_000 })
  })
})

// o RomM falso não tem estatísticas, tarefas nem coleções: cada lista mostra o erro
test('erro do servidor aparece no lugar da lista vazia', async ({ page, app }) => {
  await signIn(page, app)
  await page.goto(app.url + '/games/gerenciar')
  await expect(page.getByRole('heading', { name: 'Tarefas recentes' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(2)
  await expect(page.getByText('Nenhuma tarefa ainda.')).toHaveCount(0)
  await expect(page.getByText('JOGOS', { exact: true })).toHaveCount(0)
  await axe(page, 'gerenciar com erro')

  await page.goto(app.url + '/games/jogo/1')
  await page.getByRole('button', { name: 'Coleção', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible()
})

test('nota, progresso e status do jogo: uma parada no Tab e setas', async ({ page, app }) => {
  await signIn(page, app)
  // o RomM falso não grava props: guarda aqui e devolve no jogo
  let user: Record<string, unknown> = {}
  await page.route(/\/api\/roms\/1(\?.*)?$/, async (r) => {
    const res = await r.fetch()
    const rom = await res.json()
    rom.rom_user = { ...rom.rom_user, ...user }
    await r.fulfill({ response: res, json: rom })
  })
  await page.route(/\/api\/roms\/1\/props/, async (r) => {
    user = { ...user, ...r.request().postDataJSON() }
    await r.fulfill({ json: { rating: 0, completion: 0, difficulty: 0, status: null, now_playing: false, backlogged: false, ...user } })
  })
  await page.goto(app.url + '/games/jogo/1')
  const hearts = page.getByRole('radiogroup', { name: 'Sua nota' })
  await expect(hearts).toBeVisible()
  await expect(hearts.locator('[tabindex="0"]')).toHaveCount(1)
  await hearts.getByRole('radio').first().focus()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
  await expect(hearts.getByRole('radio', { name: '4.5 de 5' })).toBeFocused()
  await expect(hearts.getByRole('radio', { name: '4.5 de 5' })).toHaveAttribute('aria-checked', 'true')
  await expect.poll(() => user.rating).toBe(9)

  const level = page.getByRole('radiogroup', { name: /^Dificuldade/ })
  await expect(level.locator('[tabindex="0"]')).toHaveCount(1)
  await level.getByRole('radio').first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(level.getByRole('radio', { name: '2', exact: true })).toHaveAttribute('aria-checked', 'true')
  await expect.poll(() => user.difficulty).toBe(2)

  const status = page.getByRole('radiogroup', { name: 'Status' })
  await expect(status.locator('[tabindex="0"]')).toHaveCount(1)
  await status.getByRole('radio').first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(status.getByRole('radio').nth(1)).toBeFocused()
  await expect(status.getByRole('radio').nth(1)).toHaveAttribute('aria-checked', 'true')
  await axe(page, 'progresso do jogo')
})

test('Games: o menu fica na linha do logo e vira cápsula no celular', async ({ page, app }) => {
  test.slow() // passa por todas as páginas do Games
  await signIn(page, app)
  const menu = page.getByRole('navigation', { name: 'Arkflix Games' })
  const logo = page.getByRole('banner').getByRole('link', { name: 'Arkflix Games' })
  await expect(menu.getByRole('link')).toHaveText(['Jogos', 'Consoles', 'Coleções', 'Favoritos', 'Gerenciar', 'Este PC'])
  await expect(logo).toHaveAttribute('aria-current', 'page')
  for (const width of [1280, 768]) {
    await page.setViewportSize({ width, height: 800 })
    const [l, first] = [(await logo.boundingBox())!, (await menu.getByRole('link').first().boundingBox())!]
    expect(first.x).toBeGreaterThan(l.x + l.width)
    expect(first.y).toBeLessThan(l.y + l.height)
    expect(await menu.getByRole('list').evaluate((ul) => ul.scrollWidth - ul.clientWidth), `menu cortado em ${width}`).toBe(0)
    await page.screenshot({ path: test.info().outputPath(`games-${width}.png`) })
  }

  await page.setViewportSize({ width: 375, height: 667 })
  await expect(menu.getByRole('link')).toHaveText(['Início', 'Jogos', 'Consoles', 'Coleções', 'Favoritos'])
  // o que não é aba vira atalho no início
  const shortcuts = page.getByRole('navigation', { name: 'Atalhos' })
  await expect(shortcuts.getByRole('link')).toHaveText(['Gerenciar', 'Este PC'])
  for (const name of ['Início', 'Jogos', 'Consoles', 'Coleções', 'Favoritos']) {
    const tab = menu.getByRole('link', { name })
    await tab.click()
    await expect(tab).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('banner').getByText(name, { exact: true }).filter({ visible: true })).toHaveCount(1)
    await expect(page.getByText('Carregando…')).toHaveCount(0) // as capas fora da tela só carregam ao rolar
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBe(0)
    await axe(page, `Games no celular: ${name}`)
    await page.screenshot({ path: test.info().outputPath(`g-${name}.png`) })
  }
})
