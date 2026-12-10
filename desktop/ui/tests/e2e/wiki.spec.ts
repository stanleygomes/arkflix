import { axe, expect, open, settings, test } from './fixtures'

test('configurações: completa em lote os jogos sem informação', async ({ page, app }) => {
  await open(page, app)
  await settings(page)
  const button = page.getByRole('button', { name: /^Completar informações que faltam \(\d+ jogos\)/ })
  await expect(button).toBeEnabled()
  await axe(page, 'configurações da biblioteca com completar informações')
  await button.click()
  await expect(page.locator('.toasts')).toContainText('Completando informações: 2 jogo(s) completado(s)', { timeout: 15000 })
  await expect(page.getByRole('button', { name: 'Completar informações que faltam (0 jogos)' })).toBeDisabled()

  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.locator('.shelf [data-game][aria-label^="Crash Bandicoot"]').first().click()
  await expect(page.locator('main')).toContainText('Naughty Dog')
})
