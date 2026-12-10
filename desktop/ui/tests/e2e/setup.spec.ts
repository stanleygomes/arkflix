import { axe, expect, test } from './fixtures'

test.describe('primeira vez', () => {
  test.use({ firstRun: '1' })

  test('tela de boas-vindas: entra no RomM e o nome do perfil vem de lá', async ({ page, app }) => {
    await page.goto(app.url)
    await expect(page.getByRole('heading', { name: 'Entre na sua conta' })).toBeVisible()
    await page.keyboard.press('Escape') // sem "voltar" aqui
    await expect(page.getByRole('heading', { name: 'Entre na sua conta' })).toBeVisible()
    await axe(page, 'boas-vindas')

    const form = page.getByRole('form', { name: 'Entrar em Games' })
    await form.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.getByRole('alert')).toContainText('Preencha')

    const fill = (field: RegExp, value: string) => form.getByLabel(field).fill(value)
    await fill(/^Servidor/, `${app.url}/fake-romm`)
    await fill(/^Usuário/, 'stanley')
    await fill(/^Senha/, 'errada')
    await expect(form.getByLabel(/^Senha/)).toHaveAttribute('type', 'password')
    await form.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.getByRole('alert')).toContainText('senha')
    await fill(/^Senha/, 'senha123')
    await form.getByRole('button', { name: 'Entrar' }).click()

    await expect(page.getByRole('heading', { name: 'Boas-vindas! Monte seu perfil' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Nome/ })).toContainText('Stanley')
    await page.getByRole('button', { name: 'Começar' }).click()
    await expect(page.getByRole('button', { name: /^Você: Stanley/ })).toBeVisible()
    await expect(page.locator('[data-view="store"]')).toContainText(/\d/, { timeout: 10_000 }) // o Catálogo conta os do servidor
    await page.locator('[data-view="store"]').click()
    await expect(page.locator('.shelf [data-game][aria-label*="no servidor"]').first()).toBeVisible()
    expect(app.read(`${app.data}/romm.json`)).not.toContain('senha123')
  })

  test('tela de boas-vindas: escolhe o Jellyfin e já entra em filmes e séries', async ({ page, app }) => {
    await page.goto(app.url)
    const kinds = page.getByRole('radiogroup', { name: 'Entrar em' })
    await expect(kinds.getByRole('radio', { name: /^Games/ })).toHaveAttribute('aria-checked', 'true')
    await kinds.getByRole('radio', { name: /^Cinema/ }).click()
    await expect(kinds.getByRole('radio', { name: /^Cinema/ })).toHaveAttribute('aria-checked', 'true')
    const form = page.getByRole('form', { name: 'Entrar em Cinema' })
    await expect(form.getByLabel(/^Servidor/)).toHaveAttribute('placeholder', /\/cinema$/)
    await axe(page, 'boas-vindas com Jellyfin')

    const fill = (field: RegExp, value: string) => form.getByLabel(field).fill(value)
    await fill(/^Servidor/, `${app.url}/fake-jellyfin`)
    await fill(/^Usuário/, 'stanley')
    await fill(/^Senha/, 'errada')
    await form.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.getByRole('alert')).toContainText('senha')
    await fill(/^Senha/, 'senha123')
    await form.getByRole('button', { name: 'Entrar' }).click()

    await expect(page.getByRole('heading', { name: 'Boas-vindas! Monte seu perfil' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Nome/ })).toContainText('Stanley')
    await page.getByRole('button', { name: 'Começar' }).click()
    await page.locator('[data-section="watch"]').click()
    await expect(page.getByRole('heading', { name: 'O Grande Teste' })).toBeVisible()
    expect(app.read(`${app.data}/jellyfin.json`)).not.toContain('senha123')
    expect(app.exists(`${app.data}/romm.json`)).toBe(false)
  })

  test('tela de boas-vindas: escolhe o Navidrome e já entra nas músicas', async ({ page, app }) => {
    await page.goto(app.url)
    const kinds = page.getByRole('radiogroup', { name: 'Entrar em' })
    await kinds.getByRole('radio', { name: /^Music/ }).click()
    await expect(kinds.getByRole('radio', { name: /^Music/ })).toHaveAttribute('aria-checked', 'true')
    const form = page.getByRole('form', { name: 'Entrar em Music' })
    await expect(form.getByLabel(/^Servidor/)).toHaveAttribute('placeholder', /\/music$/)
    await axe(page, 'boas-vindas com Navidrome')

    const fill = (field: RegExp, value: string) => form.getByLabel(field).fill(value)
    await fill(/^Servidor/, `${app.url}/fake-navidrome`)
    await fill(/^Usuário/, 'stanley')
    await fill(/^Senha/, 'senha123')
    await form.getByRole('button', { name: 'Entrar' }).click()

    await expect(page.getByRole('heading', { name: 'Boas-vindas! Monte seu perfil' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Nome/ })).toContainText('Stanley')
    await page.getByRole('button', { name: 'Começar' }).click()
    await page.locator('[data-section="music"]').click()
    await expect(page.locator('section.shelf', { hasText: 'Adicionados' })).toBeVisible()
    expect(app.read(`${app.data}/subsonic.json`)).not.toContain('senha123')
    expect(app.exists(`${app.data}/romm.json`)).toBe(false)
  })

  test('tela de boas-vindas: endereço do arkflix-server sem o prefixo acha o /games e erro honesto', async ({ page, app }) => {
    await page.goto(app.url)
    const form = page.getByRole('form', { name: 'Entrar em Games' })
    await form.getByLabel(/^Servidor/).fill(`${app.url}/nao-existe`)
    await form.getByLabel(/^Usuário/).fill('stanley')
    await form.getByLabel(/^Senha/).fill('senha123')
    await form.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.getByRole('alert')).toContainText('Não achei um servidor RomM')
    await expect(page.getByRole('alert')).not.toContainText('senha')

    await form.getByLabel(/^Servidor/).fill(`${app.url}/fake-arkflix`) // a raiz, sem /games
    await form.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.getByRole('heading', { name: 'Boas-vindas! Monte seu perfil' })).toBeVisible()
    expect(app.read(`${app.data}/romm.json`)).toContain('/fake-arkflix/games')
  })

  test('app novo abre na configuração do perfil: nome e personagem', async ({ page, app }) => {
    await page.goto(app.url)
    const form = page.getByRole('form', { name: 'Entrar em Games' })
    await form.getByLabel(/^Servidor/).fill(`${app.url}/fake-romm`)
    await form.getByLabel(/^Usuário/).fill('stanley')
    await form.getByLabel(/^Senha/).fill('senha123')
    await form.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.getByRole('heading', { name: 'Boas-vindas! Monte seu perfil' })).toBeVisible()
    const start = page.getByRole('button', { name: 'Começar' })
    await expect(page.getByRole('button', { name: /^Nome/ })).toContainText('Stanley') // o nome vem do servidor
    await page.keyboard.press('Escape') // não pula
    await expect(page.getByRole('heading', { name: 'Boas-vindas! Monte seu perfil' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Voltar' })).toHaveCount(0)

    const avatars = page.getByRole('radiogroup', { name: 'Avatar' }).getByRole('radio')
    expect(await avatars.count()).toBeGreaterThan(40)
    await expect(page.getByRole('radio', { name: 'Mario' })).toHaveAttribute('aria-checked', 'true')
    await page.getByRole('radio', { name: 'Sonic' }).click()
    const img = page.locator('.preview img')
    await expect(img).toHaveAttribute('src', '/avatars/sonic.png')
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(64)
    const broken = await page.locator('.choices img').evaluateAll((imgs) => imgs.filter((i) => (i as HTMLImageElement).naturalWidth === 0).map((i) => i.getAttribute('src')))
    expect(broken, 'todo personagem tem imagem').toEqual([])

    await page.getByRole('button', { name: /^Nome/ }).click()
    await page.locator('#prompt-input').fill('Stanley')
    await page.keyboard.press('Enter')
    await axe(page, 'primeira vez')
    await start.click()
    await expect(page.getByRole('button', { name: /^Você: Stanley/ })).toBeVisible()
    expect(JSON.parse(app.read(`${app.data}/profiles.json`))[0]).toMatchObject({ id: 'main', name: 'Stanley', avatar: 'sonic' })

    await page.reload()
    await expect(page.getByRole('button', { name: /^Você: Stanley/ })).toBeVisible()
    await expect(page.getByRole('heading', { name: /Boas-vindas/ })).toHaveCount(0)
  })
})
