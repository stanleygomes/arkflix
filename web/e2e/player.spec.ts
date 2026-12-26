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
  // Android: o RemotePlayer segue preso na mídia antiga e a nova só entra na lista da sessão
  const entry = (id, m) => ({ mediaSessionId: id, idleReason: null, activeTrackIds: [], playerState: 'PLAYING', media: m, addUpdateListener() {}, getEstimatedTime: () => 3, pause() { window.castCalls.push('pause ' + m.customData.itemId); this.playerState = 'PAUSED' } });
  const stuck = [entry(1, media)];
  const session = { getCastDevice: () => ({ friendlyName: 'Sala de TV' }), getMediaSession: () => ms, getSessionId: () => 's', getSessionObj: () => ({ sessionId: 's', media: window.castStuck ? stuck : [] }), getApplicationMetadata: () => ({}), getSessionState: () => 'S', loadMedia: async (r) => { window.castCalls.push('load ' + r.media.customData.itemId + ' ' + r.currentTime); if (window.castStuck) return void stuck.push(entry(stuck.length + 1, r.media)); player.mediaInfo = ms.media = r.media; player.currentTime = r.currentTime; player.duration = r.media.duration } };
  window.castFire = () => listeners.forEach((f) => f({}));
  window.chrome = window.chrome || {};
  window.chrome.cast = { AutoJoinPolicy: {}, Image: function (url) { this.url = url }, media: { DEFAULT_MEDIA_RECEIVER_APP_ID: 'x', StreamType: {}, TrackType: {}, TextTrackType: {},
    MediaInfo: function (id, type) { this.contentId = id; this.contentType = type }, TvShowMediaMetadata: function () {}, MovieMediaMetadata: function () {}, LoadRequest: function (m) { this.media = m }, QueueItem: function (m) { this.media = m }, QueueData: function () {}, PauseRequest: function () {} } };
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
  test.slow() // passa por todas as páginas do Music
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
  // uma cápsula só: o player em cima das abas; Músicas vira atalho no início
  await expect(menu.getByRole('link')).toHaveText(['Início', 'Álbuns', 'Artistas', 'Playlists', 'Favoritas'])
  await expect(page.getByRole('navigation', { name: 'Atalhos' }).getByRole('link', { name: 'Músicas' })).toBeVisible()
  const capsule = (await page.locator('.dock').boundingBox())!
  const inside = (await page.getByRole('region', { name: 'Player do Arkflix Music' }).boundingBox())!
  const tabs = (await menu.boundingBox())!
  expect(inside.y).toBeGreaterThanOrEqual(capsule.y)
  expect(inside.y + inside.height).toBeLessThanOrEqual(tabs.y + 1)
  expect(tabs.y + tabs.height).toBeLessThanOrEqual(capsule.y + capsule.height)
  await axe(page, 'Music no celular')
  await page.screenshot({ path: test.info().outputPath('music-m.png') })
  await menu.getByRole('link', { name: 'Álbuns' }).click()
  // o nome da página está no topo: sem título repetido, e nada rola de lado
  await page.setViewportSize({ width: 375, height: 667 })
  for (const name of ['Álbuns', 'Artistas', 'Playlists', 'Favoritas', 'Músicas']) {
    if (name === 'Músicas') {
      await menu.getByRole('link', { name: 'Início' }).click()
      await page.getByRole('navigation', { name: 'Atalhos' }).getByRole('link', { name }).click()
    } else await menu.getByRole('link', { name }).click()
    const h1 = page.getByRole('heading', { level: 1, name })
    await expect(h1).toBeAttached()
    expect((await h1.boundingBox())!.width).toBeLessThanOrEqual(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBe(0)
    if (name === 'Álbuns') await expect(page.getByRole('group', { name: 'Ordenar' }).getByRole('link')).toHaveText(['A–Z', 'Adicionados', 'Mais tocados'])
    if (name === 'Álbuns') await expect(page.getByRole('group', { name: 'Ordenar' }).getByText('Tocados', { exact: true })).toBeHidden()
    await axe(page, `${name} no celular`)
    await page.screenshot({ path: test.info().outputPath(`m-${name}.png`) })
  }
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

test('Cinema com o Chromecast ativo: o play manda pra TV e fica na página', async ({ page, app }) => {
  await setup(page, app)
  // a TV só alcança servidor https
  const server = 'https://cinema.example.com/nada'
  const crashes: string[] = []
  page.on('pageerror', (e) => crashes.push(e.message))
  await page.addInitScript((to) => {
    const raw = localStorage.getItem('arkflix-profiles')!
    localStorage.setItem('arkflix-profiles', raw.replace(/http:[^"]*?\/nada/g, to))
  }, server)
  const film = { Id: 'f1', Name: 'Carros de Teste', Type: 'Movie', ProductionYear: 2006, RunTimeTicks: 6000 * 1e7, UserData: { PlaybackPositionTicks: 120 * 1e7, PlayedPercentage: 2 } }
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  await page.route(`${server}/**`, (route) => {
    const path = new URL(route.request().url()).pathname
    const json = (body: object) => route.fulfill({ headers: cors, json: body })
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (path.endsWith('/api/v1/info')) return json({ product: 'arkflix-server', name: 'x', version: '1', writable: false, features: [] })
    if (path.endsWith('/api/v1/me')) return json({ admin: false })
    if (path.endsWith('/items/f1/cast')) return json({ token: 't', mode: 'direct', contentType: 'video/mp4', mediaPath: '/v', posterPath: '/p', title: film.Name, subtitle: '2006', duration: 6000, subtitles: [] })
    if (path.endsWith('/UserItems/Resume')) return json({ Items: [film], TotalRecordCount: 1 })
    if (path.endsWith('/Items/Latest')) return json([])
    if (path.endsWith('/Items/f1')) return json(film)
    if (path.includes('/Images/')) return route.abort()
    return json({ Items: [], TotalRecordCount: 0 })
  })

  await page.goto(app.url + '/cinema/')
  const bar = page.getByRole('region', { name: 'Transmitindo pro Chromecast' })
  await expect(bar).toContainText('As Novas Aventuras do Ursinho Pooh', { timeout: 15_000 })
  const play = page.getByRole('main').getByRole('link', { name: /Carros de Teste/ }).first()
  expect(crashes).toEqual([])
  await expect(play).toHaveAttribute('href', '/cinema/assistir/f1')
  await play.click()
  // retoma de onde parou, na TV, sem sair daqui
  await expect.poll(() => page.evaluate(() => (window as any).castCalls)).toEqual(['load f1 120'])
  await expect(page).toHaveURL(app.url + '/cinema/')
  await expect(bar).toContainText('Carros de Teste')

  // na página do filme, o Assistir faz o mesmo; e não há botão de coleção
  await page.goto(app.url + '/cinema/titulo/f1')
  await expect(bar).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('group', { name: 'Ações' }).getByRole('button')).toHaveText(['Assistido', 'Minha lista'])
  await page.getByRole('main').getByRole('link', { name: /Continuar de 2%/ }).click()
  await expect.poll(() => page.evaluate(() => (window as any).castCalls)).toEqual(['load f1 120'])
  await expect(page).toHaveURL(/\/cinema\/titulo\/f1$/)
  await axe(page, 'filme com o Chromecast ativo')
})

test('Chromecast no celular: trocar de episódio troca também a folha e a barra', async ({ page, app }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await setup(page, app)
  const server = 'https://cinema.example.com/nada'
  await page.addInitScript((to) => {
    ;(window as any).castStuck = true
    localStorage.setItem('arkflix-profiles', localStorage.getItem('arkflix-profiles')!.replace(/http:[^"]*?\/nada/g, to))
  }, server)
  const ep = (n: number) => ({ Id: `e${n}`, Name: `Episódio ${n}`, Type: 'Episode', IndexNumber: n, ParentIndexNumber: 1, SeriesId: 's1', SeasonId: 't1', SeriesName: 'Série', MediaSources: [{ Id: `e${n}` }] })
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  await page.route(`${server}/**`, (route) => {
    const path = new URL(route.request().url()).pathname
    const json = (body: object) => route.fulfill({ headers: cors, json: body })
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (path.endsWith('/api/v1/info')) return json({ product: 'arkflix-server', name: 'x', version: '1', writable: false, features: [] })
    if (path.endsWith('/api/v1/me')) return json({ admin: false })
    const cast = /\/items\/e(\d)\/cast$/.exec(path)
    if (cast) return json({ token: 't', mode: 'direct', contentType: 'video/mp4', mediaPath: '/v', posterPath: '/p', title: 'Série', subtitle: `T1 E${cast[1]} · Episódio ${cast[1]}`, duration: 440, subtitles: [] })
    const one = /\/Items\/e(\d)$/.exec(path)
    if (one) return json(ep(Number(one[1])))
    if (path.endsWith('/Shows/s1/Seasons')) return json({ Items: [{ Id: 't1', Name: 'Temporada 1' }], TotalRecordCount: 1 })
    if (path.endsWith('/Shows/s1/Episodes')) return json({ Items: [1, 2, 3].map(ep), TotalRecordCount: 3 })
    if (path.includes('/Images/')) return route.abort()
    return json({ Items: [], TotalRecordCount: 0 })
  })
  await page.goto(app.url + '/cinema/minha-lista')
  const bar = page.getByRole('region', { name: 'Transmitindo pro Chromecast' })
  await bar.getByRole('button', { name: 'Abrir controles do Chromecast' }).click({ timeout: 15_000 })
  const sheet = page.getByRole('dialog', { name: 'Controles do Chromecast' })
  for (const n of [3, 2]) {
    await sheet.getByRole('button', { name: new RegExp(`${n}\\. Episódio ${n}`) }).click()
    await expect(sheet).toContainText(`T1 E${n} · Episódio ${n}`)
    // o que a TV antiga ainda manda não traz o anterior de volta
    await page.evaluate(() => (window as any).castFire())
    await expect(sheet).toContainText(`T1 E${n} · Episódio ${n}`)
    await expect(sheet.getByRole('listitem').filter({ hasText: 'Na TV agora' })).toContainText(`${n}. Episódio ${n}`)
  }
  await sheet.getByRole('button', { name: 'Pausar' }).click()
  expect(await page.evaluate(() => (window as any).castCalls)).toEqual(['load e3 0', 'load e2 0', 'pause e2'])
  await axe(page, 'folha do Chromecast depois de trocar de episódio')
  await page.screenshot({ path: test.info().outputPath('troca.png') })
  await sheet.getByRole('button', { name: 'Minimizar' }).click()
  await expect(bar).toContainText('T1 E2 · Episódio 2')
})
