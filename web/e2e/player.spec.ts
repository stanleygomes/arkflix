// O player do rodapé: o mesmo componente no Chromecast (Cinema) e no Music.
import type { Page } from '@playwright/test'
import { axe, expect, test, type App } from './fixtures'

/** SDK do Cast falso: já nasce com um episódio tocando na "Sala de TV". */
const CAST_SDK = `
  const listeners = [];
  window.castCalls = [];
  const media = { duration: 1393, tracks: [{ trackId: 1, type: 'TEXT', name: 'Português', language: 'por' }], customData: { itemId: 'e1', mediaSourceId: 'e1', playSessionId: 'p' },
    metadata: { title: 'As Novas Aventuras do Ursinho Pooh', subtitle: 'T2 E1 · Me and My Shadow', images: [] } };
  const player = window.castPlayer = { isConnected: true, isMediaLoaded: true, playerState: 'PLAYING', currentTime: 400, duration: 1393, volumeLevel: 0.9, isMuted: false, mediaInfo: media };
  const ms = window.castMedia = { idleReason: null, activeTrackIds: [], playerState: 'PLAYING', media };
  const session = { getCastDevice: () => ({ friendlyName: 'Sala de TV' }), getMediaSession: () => ms, getSessionId: () => 's', getSessionObj: () => ({}), getApplicationMetadata: () => ({}), getSessionState: () => 'S' };
  window.castFire = () => listeners.forEach((f) => f({}));
  window.chrome = window.chrome || {};
  window.chrome.cast = { AutoJoinPolicy: {}, media: { DEFAULT_MEDIA_RECEIVER_APP_ID: 'x' } };
  window.cast = { framework: {
    CastContext: { getInstance: () => ({ setOptions() {}, getCurrentSession: () => session, addEventListener() {}, endCurrentSession() {} }) },
    CastContextEventType: {}, SessionState: { SESSION_STARTING: 1, SESSION_STARTED: 2, SESSION_RESUMED: 3, SESSION_START_FAILED: 4, SESSION_ENDED: 5 }, RemotePlayerEventType: {},
    RemotePlayer: function () { return player },
    RemotePlayerController: function () { return { addEventListener: (_, f) => listeners.push(f), playOrPause: () => window.castCalls.push('playOrPause'), seek: () => window.castCalls.push('seek ' + player.currentTime), setVolumeLevel() {}, muteOrUnmute() {}, stop() {} } },
  } };
  window.__onGCastApiAvailable(true);`

async function setup(page: Page, app: App) {
  await page.route('https://www.gstatic.com/cv/**', (route) => route.fulfill({ contentType: 'text/javascript', body: CAST_SDK }))
  await page.route('**/nada/**', (route) => {
    const url = route.request().url()
    const music = (body: object) => route.fulfill({ json: { 'subsonic-response': { status: 'ok', version: '1.16.1', ...body } } })
    if (url.endsWith('/api/v1/info')) return route.fulfill({ json: { product: 'arkflix-server', name: 'x', version: '1', writable: false, features: [] } })
    if (url.endsWith('/api/v1/me')) return route.fulfill({ json: { admin: false } })
    if (url.includes('/rest/getAlbumList2')) return music({ albumList2: { album: [] } })
    if (url.includes('/rest/')) return music({})
    return route.abort()
  })
  await page.addInitScript((server) => {
    const base = `${server}/nada`
    const sessions = {
      cinema: { server: `${base}/cinema`, username: 'stanley', userId: 'u1', token: 'x' },
      music: { server: `${base}/music`, username: 'stanley', name: 'Stanley', token: 'x', salt: 'y' },
    }
    const profile = { id: 'p1', name: 'Stanley', color: '#E8C9A0', kind: 'arkflix', server: base, username: 'stanley', expired: [], sessions }
    localStorage.setItem('arkflix-profiles', JSON.stringify({ v: 2, current: 'p1', profiles: [profile] }))
  }, app.url)
}

test('Chromecast no computador: a barra do Music com os controles de vídeo', async ({ page, app }) => {
  await setup(page, app)
  await page.goto(app.url + '/cinema/minha-lista')
  const bar = page.getByRole('region', { name: 'Transmitindo pro Chromecast' })
  await expect(bar).toBeVisible({ timeout: 15_000 })
  await expect(bar).toContainText('Sala de TV · T2 E1 · Me and My Shadow')
  for (const name of ['Episódio anterior', 'Voltar 10 segundos', 'Pausar', 'Avançar 10 segundos', 'Próximo episódio', 'Silenciar', 'Legendas', 'Episódios', 'Parar de transmitir']) {
    await expect(bar.getByRole('button', { name, exact: true })).toBeVisible()
  }
  await axe(page, 'barra do Chromecast')
  await page.screenshot({ path: test.info().outputPath('cast.png') })

  await bar.getByRole('button', { name: 'Pausar' }).click()
  await bar.getByRole('slider', { name: 'Progresso' }).press('ArrowRight')
  await expect.poll(() => page.evaluate(() => (window as any).castCalls)).toEqual(['playOrPause', 'seek 401'])

  await bar.getByRole('button', { name: 'Legendas' }).click()
  await expect(bar.getByRole('menuitemradio', { name: 'Português' })).toBeVisible()
  await axe(page, 'legendas do Chromecast')

  // a TV recusou o vídeo: avisa e oferece tentar de novo
  await page.evaluate(() => {
    const w = window as any
    w.castPlayer.playerState = 'IDLE'
    w.castMedia.idleReason = 'ERROR'
    w.castFire()
  })
  await expect(bar.getByRole('alert')).toHaveText('Não tocou na TV.')
  await expect(bar.getByRole('button', { name: 'Tentar de novo' })).toBeVisible()
  await axe(page, 'erro do Chromecast')
})

test('Chromecast no celular: a barra compacta abre a folha', async ({ page, app }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await setup(page, app)
  await page.goto(app.url + '/cinema/minha-lista')
  const bar = page.getByRole('region', { name: 'Transmitindo pro Chromecast' })
  await expect(bar).toBeVisible({ timeout: 15_000 })
  await expect(bar.getByRole('button', { name: 'Parar de transmitir' })).toBeHidden()
  await axe(page, 'barra compacta do Chromecast')
  await page.screenshot({ path: test.info().outputPath('cast-m.png') })

  await bar.getByRole('button', { name: 'Abrir controles do Chromecast' }).click()
  const sheet = page.getByRole('dialog', { name: 'Controles do Chromecast' })
  await expect(sheet.getByRole('button', { name: 'Parar de transmitir' })).toBeVisible()
  await expect(bar).toBeHidden()
  await page.screenshot({ path: test.info().outputPath('sheet.png') })
  await sheet.getByRole('button', { name: 'Minimizar' }).click()
  await expect(bar).toBeVisible()
  // arrastar a barra pra cima também abre
  const box = (await bar.boundingBox())!
  await page.mouse.move(box.x + 150, box.y + 30)
  await page.mouse.down()
  await page.mouse.move(box.x + 150, box.y - 400, { steps: 8 })
  await page.mouse.up()
  await expect(sheet.getByRole('button', { name: 'Minimizar' })).toBeVisible()
})

test('Music e Chromecast usam a mesma barra, no mesmo lugar', async ({ page, app }) => {
  await setup(page, app)
  await page.addInitScript(() => {
    const song = { id: 's1', title: 'Canção', album: 'Disco', albumId: 'a1', artist: 'Banda', artistId: 'b1', duration: 200 }
    localStorage.setItem('arkflix-music-player', JSON.stringify({ queue: [song], index: 0, time: 50, volume: 0.9, muted: false, repeat: 'off' }))
  })
  const shape = async (name: string, seek: string) => {
    const bar = page.getByRole('region', { name })
    await expect(bar).toBeVisible({ timeout: 15_000 })
    const rects = [bar, bar.getByRole('button', { name: /^(Tocar|Pausar)$/ }), bar.getByRole('slider', { name: seek })]
    return Promise.all(rects.map(async (l) => Object.values((await l.boundingBox())!).map(Math.round)))
  }
  await page.goto(app.url + '/music/')
  const music = await shape('Player do Arkflix Music', 'Posição da música')
  // o início abre direto no conteúdo; o menu fica na linha do logo, que faz as vezes de "Ouvir agora"
  const menu = page.getByRole('navigation', { name: 'Arkflix Music' })
  const logo = page.getByRole('banner').getByRole('link', { name: 'Arkflix Music' })
  await expect(menu.getByRole('link')).toHaveText(['Álbuns', 'Artistas', 'Playlists', 'Músicas', 'Favoritas'])
  await expect(page.getByText(/^(Bom dia|Boa tarde|Boa noite|Boa madrugada),/)).toHaveCount(0)
  await expect(logo).toHaveAttribute('aria-current', 'page')
  expect((await menu.boundingBox())!.x).toBeGreaterThan((await logo.boundingBox())!.x)
  expect((await menu.boundingBox())!.y).toBeLessThan((await logo.boundingBox())!.y + 44)
  await axe(page, 'barra do Music')
  await page.screenshot({ path: test.info().outputPath('music.png') })
  await page.setViewportSize({ width: 390, height: 800 })
  await axe(page, 'Music no celular')
  await page.screenshot({ path: test.info().outputPath('music-m.png') })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(app.url + '/cinema/minha-lista')
  const cast = await shape('Transmitindo pro Chromecast', 'Progresso')
  expect(cast[0]).toEqual(music[0]) // moldura
  expect(cast[1]).toEqual(music[1]) // tocar/pausar
  expect(cast[2][1]).toBe(music[2][1]) // altura da barra de tempo

  // trocar de app sem recarregar: o espaço reservado continua e só uma barra aparece
  await page.getByRole('link', { name: /^Início, perfil/ }).click()
  await expect(page.locator('html')).not.toHaveClass(/has-mini-player/)
  await page.getByRole('link', { name: /^Music/ }).click()
  await expect(page.getByRole('region', { name: 'Player do Arkflix Music' })).toBeVisible()
  await expect(page.locator('html')).toHaveClass(/has-mini-player/)
})

test('Tocando agora: o fundo se move devagar, e para com movimento reduzido', async ({ page, app }) => {
  await setup(page, app)
  await page.route('**/rest/getCoverArt**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="#c01515"/><circle cx="90" cy="80" r="70" fill="#f0c9a0"/><circle cx="240" cy="230" r="50" fill="#204a80"/></svg>',
    }),
  )
  await page.addInitScript(() => {
    const song = (n: number) => ({ id: `s${n}`, title: `Canção ${n}`, album: 'Disco', albumId: 'a1', artist: 'Banda', artistId: 'b1', coverArt: 'c1', duration: 200 })
    localStorage.setItem('arkflix-music-player', JSON.stringify({ queue: [song(1), song(2), song(3)], index: 0, time: 50, volume: 0.9, muted: false, repeat: 'off' }))
  })
  await page.goto(app.url + '/music/')
  await page.getByRole('button', { name: 'Abrir tocando agora' }).click({ timeout: 15_000 })
  const now = page.getByRole('dialog', { name: /Tocando agora/ })
  await expect(now).toBeVisible()
  const layers = page.locator('.am-now__bg img')
  await expect(layers).toHaveCount(2)
  const transforms = () => layers.evaluateAll((els) => els.map((e) => getComputedStyle(e).transform))
  expect(await transforms()).toEqual(['none', 'none']) // a suíte roda com movimento reduzido
  await axe(page, 'tocando agora')

  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const before = await transforms()
  await page.screenshot({ path: test.info().outputPath('now-1.png') })
  // adianta as animações pro fim do trajeto, em vez de esperar
  await page.evaluate(() => document.getAnimations().forEach((a) => String((a as CSSAnimation).animationName).startsWith('am-drift') && (a.currentTime = 25_000)))
  const after = await transforms()
  expect(after[0]).not.toBe(before[0])
  expect(after[1]).not.toBe(before[1])
  await page.screenshot({ path: test.info().outputPath('now-2.png') })
})
