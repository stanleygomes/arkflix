import type { Page } from '@playwright/test'
import { axe, expect, open, test, type App } from './fixtures'

const call = async (page: Page, app: App, m: string, args: unknown[] = []) => {
  const res = await page.request.post(`${app.url}/api/call/${m}`, { data: args, headers: { 'X-Arkflix': '1' } })
  const body = await res.json()
  return { ok: res.ok(), result: body.result, error: body.error as string }
}

/** Vincula o Navidrome falso pelo formulário do perfil (Contas vinculadas). */
async function linkByForm(page: Page, app: App) {
  await page.locator('[data-section="music"]').click()
  await page.getByRole('button', { name: 'Vincular conta de músicas' }).click()
  const acc = page.locator('[data-account="music"]')
  await expect(acc).toBeVisible()
  await acc.getByLabel('Servidor de músicas').fill(`${app.url}/fake-navidrome`)
  await acc.getByLabel('Conta de músicas').fill('stanley')
  return acc
}

/** Vincula pela API (testes que não são do formulário). */
async function link(page: Page, app: App, profile = 'main', user = 'stanley', base = `${app.url}/fake-navidrome`) {
  const r = await call(page, app, 'ConnectMusic', [profile, base, user, 'senha123', ''])
  expect(r.ok, r.error).toBeTruthy()
}

const mini = (page: Page) => page.getByRole('complementary', { name: 'Música' })

test('músicas: vincula a conta, navega, toca e a barrinha segue entre as telas', async ({ page, app }) => {
  await open(page, app)
  await page.locator('[data-section="music"]').click()
  await expect(page.getByRole('heading', { name: 'Músicas' })).toBeVisible()
  await axe(page, 'músicas sem conta')
  await page.locator('[data-section="games"]').click()

  const acc = await linkByForm(page, app)
  const pass = acc.getByLabel('Senha das músicas')
  await expect(pass).toHaveAttribute('type', 'password')
  await pass.fill('errada')
  await acc.getByRole('button', { name: 'Conectar músicas' }).click()
  await expect(page.getByRole('alert')).toContainText('senha')
  await pass.fill('senha123')
  await acc.getByRole('button', { name: 'Conectar músicas' }).click()
  await expect(acc).toContainText('como stanley (navidrome)')
  const saved = app.read(`${app.data}/subsonic.json`)
  expect(saved).toContain('"salt"')
  expect(saved).not.toContain('senha123')
  await axe(page, 'conta de músicas no perfil')

  // início: fileiras de álbuns pelo proxy (capa sem a conta na URL)
  await page.keyboard.press('Escape')
  await expect(page.locator('section.shelf', { hasText: 'Adicionados' }).locator('[data-item^="album:"]')).toHaveCount(3)
  const img = page.locator('[data-item="album:al2"] img').first()
  await expect(img).toHaveAttribute('src', /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/rest\/getCoverArt\?id=al2/)
  expect(await img.getAttribute('src')).not.toMatch(/[?&](t|s|u|p)=/)
  await axe(page, 'início das músicas')

  // artistas por letra, álbuns com ordem
  await page.locator('[data-music-tab="artists"]').click()
  await expect(page.getByRole('navigation', { name: 'Índice de artistas' }).getByRole('button')).toHaveCount(2)
  await expect(page.locator('[data-item="artist:ar2"]')).toHaveAttribute('aria-label', 'Orquestra Pixel, 1 álbum')
  await axe(page, 'artistas')
  await page.locator('[data-music-tab="albums"]').click()
  await page.getByRole('button', { name: 'A-Z' }).click()
  await expect(page.locator('.grid [data-item]')).toHaveCount(3)
  await expect(page.locator('.grid [data-item]').first()).toHaveAttribute('aria-label', /^Ao Vivo no Teste/)
  await axe(page, 'álbuns')

  // álbum: faixas, toca, a barrinha aparece
  await page.locator('.grid [data-item="album:al1"]').click()
  await expect(page.getByRole('heading', { name: 'Disco Teste' })).toBeVisible()
  const tracks = page.getByRole('list', { name: 'Faixas de Disco Teste' })
  await expect(tracks.locator('[data-track]')).toHaveCount(2)
  await expect(tracks.locator('[data-track="1"]')).toHaveAttribute('aria-label', /^2\. Solo de Teste, 0:02, favorita/)
  await axe(page, 'página do álbum')
  await page.getByRole('button', { name: 'Tocar', exact: true }).click()
  await expect(mini(page)).toContainText('Bip')
  await expect(mini(page).getByRole('button', { name: 'Pausar música' })).toBeVisible({ timeout: 10_000 })
  await expect(tracks.locator('[data-track="0"]')).toHaveAttribute('aria-label', /tocando$/)

  // troca de tela: a música continua e a barra de atalhos continua à vista
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.locator('[data-section="games"]').click()
  await expect(page.locator('footer.help')).toBeVisible()
  await expect(mini(page)).toBeVisible()
  const help = await page.locator('footer.help').boundingBox()
  const bar = await mini(page).boundingBox()
  expect(help!.y + help!.height).toBeLessThanOrEqual(bar!.y + 1)
  await axe(page, 'tela com a barrinha da música')

  // tocando agora: fila, próxima, Start pausa, Y favorita
  await mini(page).getByRole('button', { name: /^Tocando agora/ }).click()
  await expect(page.getByRole('heading', { name: 'Bip' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Fila' }).locator('[data-track]')).toHaveCount(2)
  await expect(mini(page)).toHaveCount(0)
  await axe(page, 'tocando agora')
  await page.getByRole('button', { name: 'Próxima faixa' }).click()
  await expect(page.getByRole('heading', { name: 'Solo de Teste' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible({ timeout: 10_000 })
  await app.pad('start')
  await expect(page.getByRole('button', { name: 'Tocar', exact: true })).toBeVisible()
  const fav = page.getByRole('button', { name: 'Favorita', exact: true })
  await expect(fav).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Tocar', exact: true }).focus()
  await app.pad('north')
  await expect(fav).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: /^Repetir/ }).click()
  await expect(page.getByRole('button', { name: 'Repetir: a fila' })).toBeVisible()

  // busca acha artista, álbum e faixa junto com os jogos
  await page.keyboard.press('/')
  await page.getByLabel('Buscar jogo, console ou configuração').fill('pixel')
  await expect(page.locator('.music-found [data-item="artist:ar2"]')).toBeVisible()
  await page.getByLabel('Buscar jogo, console ou configuração').fill('bip')
  await expect(page.getByRole('list', { name: 'Faixas encontradas' }).locator('[data-track]')).toHaveCount(2)
  await axe(page, 'busca com músicas')
})

test('músicas: o jogo pausa a música e ela volta quando o jogo fecha', async ({ page, app }) => {
  await open(page, app)
  await link(page, app)
  await page.reload()
  await page.locator('[data-section="music"]').click()
  await page.locator('[data-item="album:al3"]').first().click()
  await page.getByRole('button', { name: 'Tocar', exact: true }).click()
  await expect(mini(page).getByRole('button', { name: 'Pausar música' })).toBeVisible({ timeout: 10_000 })
  // repete a faixa pra não acabar durante o jogo
  await mini(page).getByRole('button', { name: /^Tocando agora/ }).click()
  await page.getByRole('button', { name: /^Repetir/ }).click()
  await page.getByRole('button', { name: /^Repetir/ }).click()
  await expect(page.getByRole('button', { name: 'Repetir: esta faixa' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.locator('[data-section="games"]').click()
  await page.locator('.shelf [data-game]').first().click()
  await page.getByRole('button', { name: /^Jogar/ }).first().click()
  await expect(mini(page)).toContainText('pausado pelo jogo')
  await expect(mini(page).getByRole('button', { name: 'Tocar música' })).toBeVisible()
  // o emulador falso fecha sozinho: a música volta
  await expect(mini(page).getByRole('button', { name: 'Pausar música' })).toBeVisible({ timeout: 15_000 })
})

test('músicas: playlists (criar, pôr álbum, tirar faixa, renomear e apagar)', async ({ page, app }) => {
  await open(page, app)
  await link(page, app)
  await page.reload()
  await page.locator('[data-section="music"]').click()
  await page.locator('[data-music-tab="playlists"]').click()
  await expect(page.locator('[data-item="playlist:pl1"]')).toHaveAttribute('aria-label', 'Pra Viagem, 2 faixas')
  await axe(page, 'playlists')

  await page.getByRole('button', { name: 'Nova playlist' }).click()
  await page.getByRole('dialog', { name: 'Nova playlist' }).getByLabel('Nova playlist').fill('Treino')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Treino' })).toBeVisible()
  await expect(page.getByText('Playlist vazia')).toBeVisible()
  await axe(page, 'playlist vazia')
  await page.keyboard.press('Escape')

  // álbum inteiro na playlist
  await page.locator('[data-music-tab="albums"]').click()
  await page.locator('.grid [data-item="album:al3"]').click()
  await page.getByRole('button', { name: 'Adicionar à playlist' }).click()
  const picker = page.getByRole('dialog', { name: 'Adicionar à playlist' })
  await expect(picker.getByRole('button', { name: /Treino/ })).toBeVisible()
  await axe(page, 'escolher playlist')
  await picker.getByRole('button', { name: /Treino/ }).click()
  await expect(picker).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // faixa solta pelas opções (X / I)
  await page.keyboard.press('Escape')
  await page.locator('.grid [data-item="album:al2"]').click()
  await page.locator('[data-track="0"]').focus()
  await page.keyboard.press('i')
  const menu = page.getByRole('dialog', { name: 'Bip Sem Perdas' })
  await expect(menu).toBeVisible()
  await axe(page, 'opções da faixa')
  await menu.getByRole('button', { name: 'Adicionar à playlist' }).click()
  await page.getByRole('dialog', { name: 'Adicionar à playlist' }).getByRole('button', { name: /Treino/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.locator('[data-music-tab="playlists"]').click()
  await page.locator('[data-item^="playlist:"]', { hasText: 'Treino' }).click()
  const list = page.getByRole('list', { name: 'Faixas de Treino' })
  await expect(list.locator('[data-track]')).toHaveCount(3)
  await axe(page, 'página da playlist')

  // desce a primeira e tira a do meio
  await list.getByRole('button', { name: 'Opções de Tema do Menu' }).click()
  await page.getByRole('dialog', { name: 'Tema do Menu' }).getByRole('button', { name: 'Descer uma posição' }).click()
  await expect(list.locator('[data-track="0"]')).toHaveAttribute('aria-label', /^1\. Fase Final/)
  await list.getByRole('button', { name: 'Opções de Tema do Menu' }).click()
  await page.getByRole('dialog', { name: 'Tema do Menu' }).getByRole('button', { name: 'Tirar da playlist' }).click()
  await expect(list.locator('[data-track]')).toHaveCount(2)

  await page.getByRole('button', { name: 'Renomear' }).click()
  await page.getByRole('dialog', { name: 'Nome da playlist' }).getByLabel('Nome da playlist').fill('Corrida')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Corrida' })).toBeVisible()
  await page.getByRole('button', { name: 'Apagar playlist' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Apagar playlist' }).click()
  await expect(page.locator('[data-item^="playlist:"]')).toHaveCount(1)
})

test('músicas: baixar pro PC, selo "No PC" e apagar a cópia', async ({ page, app }) => {
  await open(page, app)
  await link(page, app)
  await page.reload()
  await page.locator('[data-section="music"]').click()
  await page.locator('[data-music-tab="local"]').click()
  await expect(page.getByRole('heading', { name: 'Nada no PC' })).toBeVisible()
  await axe(page, 'nada no PC')
  await page.locator('[data-music-tab="albums"]').click()
  await page.locator('.grid [data-item="album:al1"]').click()
  await page.getByRole('button', { name: 'Baixar pro PC' }).click()
  await expect(page.getByRole('button', { name: 'Apagar do PC' })).toBeVisible({ timeout: 10_000 })
  expect(app.exists('home/Music/arkflix/Banda Teste/Disco Teste/01 - Bip.mp3')).toBe(true)
  expect(app.exists('home/Music/arkflix/Banda Teste/Disco Teste/02 - Solo de Teste.mp3')).toBe(true)
  await expect(page.locator('[data-track="0"]')).toHaveAttribute('aria-label', /No PC/)
  await axe(page, 'álbum no PC')

  // playlist também (com o .m3u8)
  await page.keyboard.press('Escape')
  await page.locator('[data-music-tab="playlists"]').click()
  await page.locator('[data-item="playlist:pl1"]').click()
  await page.getByRole('button', { name: 'Baixar pro PC' }).click()
  await expect(page.getByRole('button', { name: 'Apagar do PC' })).toBeVisible({ timeout: 10_000 })
  expect(app.read('home/Music/arkflix/Playlists/Pra Viagem.m3u8')).toContain('../Orquestra Pixel/Trilhas 8-bit/01 - Tema do Menu.mp3')
  await page.keyboard.press('Escape')

  await page.locator('[data-music-tab="local"]').click()
  await expect(page.locator('.grid [data-item]')).toHaveCount(2)
  await expect(page.locator('[data-item="album:al1"]')).toHaveAttribute('aria-label', /no PC$/)
  await axe(page, 'aba No PC')

  await page.locator('[data-item="album:al1"]').click()
  await page.getByRole('button', { name: 'Apagar do PC' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Apagar do PC' }).click()
  await expect(page.getByRole('button', { name: 'Baixar pro PC' })).toBeVisible()
  // o Bip continua: a playlist baixada também usa
  expect(app.exists('home/Music/arkflix/Banda Teste/Disco Teste/01 - Bip.mp3')).toBe(true)
  expect(app.exists('home/Music/arkflix/Banda Teste/Disco Teste/02 - Solo de Teste.mp3')).toBe(false)
})

test('músicas: perfil infantil ouve com a conta do adulto, mas não mexe', async ({ page, app }) => {
  await page.goto(app.url)
  const nina = (await call(page, app, 'CreateProfile', ['Nina', 'mushroom', '#d8579a'])).result
  await link(page, app, nina.id, 'ana')
  expect((await call(page, app, 'SetProfileKids', [nina.id, true])).ok).toBeTruthy()
  await page.goto(app.url)
  await page.getByRole('button', { name: /^Nina/ }).click()
  await expect(page.getByRole('button', { name: /^Você: Nina/ })).toBeVisible()
  await page.locator('[data-section="music"]').click()
  await expect(page.locator('section.shelf', { hasText: 'Adicionados' })).toBeVisible()
  await axe(page, 'músicas no infantil')
  await page.locator('[data-music-tab="playlists"]').click()
  await expect(page.getByRole('button', { name: 'Nova playlist' })).toHaveCount(0)
  await page.locator('[data-music-tab="albums"]').click()
  await page.locator('.grid [data-item="album:al1"]').click()
  await expect(page.getByRole('heading', { name: 'Disco Teste' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Baixar pro PC' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Adicionar à playlist' })).toHaveCount(0)
  await axe(page, 'álbum no infantil')
  // a API também trava
  expect((await call(page, app, 'MusicCreatePlaylist', ['x', []])).ok).toBe(false)
  expect((await call(page, app, 'MusicDownload', ['album', 'al1'])).ok).toBe(false)
})
