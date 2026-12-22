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
