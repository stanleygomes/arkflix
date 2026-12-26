import { beforeEach, describe, expect, it, vi } from 'vitest'

// Receptor falso: o mesmo contrato do Cast Web Sender, na medida do que usamos.
const calls = vi.hoisted(() => ({ start: [] as string[], progress: [] as Array<{ pos: number; paused: boolean }>, stopped: [] as number[], loads: [] as any[], logs: [] as Array<{ event: string; data: any }>, server: 'https://ark.exemplo.com/cinema' }))
const SESSION_TOKEN = 'sessao-secreta'

vi.mock('../api', () => ({
  TICKS: 10_000_000,
  clock: (n: number) => String(n),
  getSession: () => ({ server: calls.server, token: SESSION_TOKEN }),
  reportStart: async (r: { itemId: string }) => void calls.start.push(r.itemId),
  reportProgress: async (r: { positionSeconds: number; isPaused: boolean }) => void calls.progress.push({ pos: r.positionSeconds, paused: r.isPaused }),
  reportStopped: async (r: { positionSeconds: number }) => void calls.stopped.push(r.positionSeconds),
  getItem: async (id: string) => ({ Id: id, Type: 'Episode', SeriesId: 's', SeasonId: 'se', MediaSources: [{ Id: id }] }),
  getEpisodes: async () => ({ Items: [{ Id: 'e1' }, { Id: 'e2' }] }),
}))
vi.mock('../../lib/ark', () => ({
  ark: async (path: string, init?: { json?: any }) => path === '/cast/log' ? void calls.logs.push(init?.json) : ({
    token: 'cast_abc',
    mode: path.includes('e1') ? 'direct' : 'hls',
    contentType: 'video/mp4',
    mediaPath: `/Videos/x/stream?api_key=cast_abc&static=true`,
    posterPath: '/Items/x/Images/Primary?api_key=cast_abc',
    subtitles: [{ index: 2, language: 'por', title: 'Português', path: '/Videos/x/x/Subtitles/2/Stream.vtt?api_key=cast_abc' }],
    title: 'Série',
    subtitle: 'T1 E1 · Piloto',
    duration: 1200,
  }),
}))

type Listener = (e: any) => void
class FakeSession {
  media: any = null
  loadMedia = vi.fn(async (req: any) => {
    calls.loads.push(req)
    this.media = req.media
  })
  getCastDevice = () => ({ friendlyName: 'Sala' })
  getMediaSession = () => ({ idleReason: fw.idle, activeTrackIds: [], editTracksInfo: vi.fn() })
}
const fw = {
  session: null as FakeSession | null,
  ctxListeners: [] as Listener[],
  ctrl: [] as Listener[],
  idle: null as string | null,
  player: { isConnected: true, isMediaLoaded: false, playerState: null as string | null, currentTime: 0, duration: 0, volumeLevel: 1, isMuted: false, isPaused: false, mediaInfo: null as any },
}
function fire() {
  fw.ctrl.forEach((fn) => fn({}))
}
function install() {
  fw.session = null
  fw.ctxListeners = []
  fw.ctrl = []
  fw.idle = null
  Object.assign(fw.player, { isConnected: true, isMediaLoaded: false, playerState: null, currentTime: 0, duration: 0, mediaInfo: null })
  const ctx = {
    setOptions: vi.fn(),
    getCurrentSession: () => fw.session,
    requestSession: vi.fn(async () => {
      fw.session = new FakeSession()
    }),
    endCurrentSession: vi.fn(() => {
      fw.session = null
      fw.ctxListeners.forEach((fn) => fn({ sessionState: 'SESSION_ENDED' }))
    }),
    addEventListener: (_t: string, fn: Listener) => fw.ctxListeners.push(fn),
  }
  class Plain {
    constructor(public a?: any, public b?: any) {}
  }
  ;(globalThis as any).cast = {
    framework: {
      CastContext: { getInstance: () => ctx },
      CastContextEventType: { SESSION_STATE_CHANGED: 'S' },
      SessionState: { SESSION_STARTING: 'SESSION_STARTING', SESSION_STARTED: 'SESSION_STARTED', SESSION_RESUMED: 'SESSION_RESUMED', SESSION_START_FAILED: 'SESSION_START_FAILED', SESSION_ENDED: 'SESSION_ENDED' },
      RemotePlayer: class {
        constructor() {
          return fw.player
        }
      },
      RemotePlayerController: class {
        constructor() {
          return { addEventListener: (_t: string, fn: Listener) => fw.ctrl.push(fn), playOrPause: vi.fn(), seek: vi.fn(), stop: vi.fn(), setVolumeLevel: vi.fn(), muteOrUnmute: vi.fn() }
        }
      },
      RemotePlayerEventType: { ANY_CHANGE: 'A' },
    },
  }
  ;(globalThis as any).chrome = {
    cast: {
      AutoJoinPolicy: { ORIGIN_SCOPED: 'origin_scoped' },
      Image: Plain,
      media: {
        DEFAULT_MEDIA_RECEIVER_APP_ID: 'CC1AD845',
        StreamType: { BUFFERED: 'BUFFERED' },
        TrackType: { TEXT: 'TEXT' },
        TextTrackType: { SUBTITLES: 'SUBTITLES' },
        MediaInfo: class {
          customData: any
          metadata: any
          tracks: any[] = []
          streamType = ''
          duration: any
          constructor(public contentId: string, public contentType: string) {}
        },
        LoadRequest: class {
          autoplay = false
          currentTime = 0
          constructor(public media: any) {}
        },
        QueueItem: class {
          autoplay = false
          preloadTime = 0
          startTime = 0
          constructor(public media: any) {}
        },
        QueueData: class {
          constructor(_id: unknown, _name: unknown, _desc: unknown, public repeatMode: string, public items: any[], public startIndex: number, public startTime: number) {}
        },
        RepeatMode: { OFF: 'REPEAT_OFF' },
        MovieMediaMetadata: class {},
        TvShowMediaMetadata: class {},
        Track: class {
          constructor(public trackId: number, public type: string) {}
        },
        EditTracksInfoRequest: Plain,
      },
    },
  }
}

const item = (id: string, pos = 0) => ({ Id: id, Type: 'Episode', MediaSources: [{ Id: id }], UserData: { PlaybackPositionTicks: pos * 10_000_000 } }) as any

describe('Cast com receptor falso', () => {
  let sdk: typeof import('./sdk')
  beforeEach(async () => {
    vi.resetModules()
    calls.start.length = calls.progress.length = calls.stopped.length = calls.loads.length = calls.logs.length = 0
    calls.server = 'https://ark.exemplo.com/cinema'
    install()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    sdk = await import('./sdk')
    sdk.resetCastForTests()
    sdk.attachFramework()
  })

  it('ativa o auto-join por origem e retoma a sessão guardada', () => {
    const ctx = (globalThis as any).cast.framework.CastContext.getInstance()
    expect(ctx.setOptions).toHaveBeenCalledWith(expect.objectContaining({ autoJoinPolicy: 'origin_scoped', resumeSavedSession: true, receiverApplicationId: 'CC1AD845' }))
    expect(sdk.isCastReady()).toBe(true)
  })

  it('manda só o token curto do item, com título, capa, legenda e ponto de retomada', async () => {
    await sdk.castItem(item('e1', 90), 90)
    const req = calls.loads[0]
    expect(req.autoplay).toBe(true)
    expect(req.currentTime).toBe(90)
    expect(req.media.contentId).toBe('https://ark.exemplo.com/cinema/Videos/x/stream?api_key=cast_abc&static=true')
    expect(JSON.stringify(req)).not.toContain(SESSION_TOKEN)
    expect(req.media.tracks[0]).toMatchObject({ trackContentType: 'text/vtt', language: 'por', name: 'Português', subtype: 'SUBTITLES' })
    expect(req.media.customData).toMatchObject({ itemId: 'e1', mode: 'direct' })
    expect(sdk.getCast().phase).toBe('loading')
  })

  it('recusa servidor sem https público', async () => {
    calls.server = 'http://192.168.0.2/cinema'
    const s2 = sdk
    await expect(s2.castItem(item('e1'), 0)).rejects.toThrow(/https/)
  })

  it('eventos do receptor: tocando, pausa grava o ponto, parar grava o fim', async () => {
    await sdk.castItem(item('e1'), 0)
    Object.assign(fw.player, { isMediaLoaded: true, playerState: 'PLAYING', currentTime: 5, duration: 1200, mediaInfo: fw.session!.media })
    fire()
    expect(sdk.getCast().phase).toBe('playing')
    expect(calls.start).toEqual(['e1'])
    Object.assign(fw.player, { playerState: 'PAUSED', currentTime: 42 })
    fire()
    expect(sdk.getCast().phase).toBe('paused')
    expect(calls.progress.at(-1)).toEqual({ pos: 42, paused: true })
    sdk.castStop()
    expect(sdk.getCast().phase).toBe('off')
    expect(calls.stopped.at(-1)).toBe(42)
  })

  it('perder a conexão não esconde nada; voltar retoma', async () => {
    await sdk.castItem(item('e1'), 0)
    Object.assign(fw.player, { isMediaLoaded: true, playerState: 'PLAYING', currentTime: 5, duration: 1200, mediaInfo: fw.session!.media })
    fire()
    fw.player.isConnected = false
    fire()
    expect(sdk.getCast().phase).toBe('reconnecting')
    expect(sdk.getCast().media?.itemId).toBe('e1')
    fw.player.isConnected = true
    fire()
    expect(sdk.getCast().phase).toBe('playing')
  })

  it('recarregar a página: sessão retomada traz a mídia de volta do receptor', () => {
    install()
    fw.session = new FakeSession()
    fw.session.media = { customData: { itemId: 'e1', mediaSourceId: 'e1', playSessionId: 'p', mode: 'direct' }, metadata: { title: 'Série', subtitle: 'T1 E1', images: [{ url: 'u' }] }, tracks: [] }
    Object.assign(fw.player, { isMediaLoaded: true, playerState: 'PAUSED', currentTime: 300, duration: 1200, mediaInfo: fw.session.media })
    sdk.resetCastForTests()
    sdk.attachFramework()
    expect(sdk.getCast().phase).toBe('paused')
    expect(sdk.getCast().media?.title).toBe('Série')
    expect(sdk.getCast().time).toBe(300)
  })

  it('terminou o episódio: salva e abre o próximo', async () => {
    await sdk.castItem(item('e1'), 0)
    Object.assign(fw.player, { isMediaLoaded: true, playerState: 'PLAYING', currentTime: 5, duration: 1200, mediaInfo: fw.session!.media })
    fire()
    fw.idle = 'FINISHED'
    Object.assign(fw.player, { playerState: 'IDLE', isMediaLoaded: false, currentTime: 1200 })
    fire()
    await vi.waitFor(() => expect(calls.loads).toHaveLength(2), { timeout: 5000 })
    expect(calls.stopped.at(-1)).toBe(1200)
    expect(calls.loads[1].media.customData.itemId).toBe('e2')
  })

  it('acabou e a TV some com a mídia sem dizer FINISHED: abre o próximo; parar no meio, não', async () => {
    const play = (at: number) => {
      Object.assign(fw.player, { isMediaLoaded: true, playerState: 'PLAYING', currentTime: at, duration: 1200, mediaInfo: fw.session!.media })
      fire()
    }
    const vanish = () => {
      Object.assign(fw.player, { playerState: 'IDLE', isMediaLoaded: false, mediaInfo: null })
      fire()
    }
    vi.useFakeTimers()
    try {
      await sdk.castItem(item('e1'), 0)
      play(400)
      vanish()
      await vi.advanceTimersByTimeAsync(sdk.NEXT_GRACE_MS + 100)
      expect(calls.loads).toHaveLength(1)

      await sdk.castItem(item('e1'), 0)
      play(1195)
      vanish()
      await vi.advanceTimersByTimeAsync(sdk.NEXT_GRACE_MS + 100)
      await vi.waitFor(() => expect(calls.loads).toHaveLength(3))
      expect(calls.loads[2].media.customData.itemId).toBe('e2')
    } finally {
      vi.useRealTimers()
    }
  })

  it('sessão que acaba de fora (TV desligou) zera tudo', async () => {
    await sdk.castItem(item('e1'), 0)
    fw.ctxListeners.forEach((fn) => fn({ sessionState: 'SESSION_ENDED' }))
    expect(sdk.getCast().phase).toBe('off')
  })

  it('erro do loadMedia: mostra o código e loga no servidor sem token', async () => {
    await sdk.castItem(item('e1'), 0)
    fw.session!.loadMedia.mockRejectedValueOnce({ code: 'session_error', description: 'sessão morta', details: null })
    await expect(sdk.castItem(item('e2'), 0)).rejects.toThrow('session_error: sessão morta')
    const fail = calls.logs.find((l) => l.event === 'load-failed')
    expect(fail?.data.code).toBe('session_error')
    expect(fail?.data.device).toBe('Sala')
    expect(calls.logs.map((l) => l.event)).toContain('link')
    expect(JSON.stringify(calls.logs)).not.toContain(SESSION_TOKEN)
  })

  it('TV parou com IDLE/ERROR: loga uma vez', async () => {
    await sdk.castItem(item('e1'), 0)
    Object.assign(fw.player, { isMediaLoaded: true, playerState: 'IDLE' })
    fw.idle = 'ERROR'
    fire()
    fire()
    expect(calls.logs.filter((l) => l.event === 'idle-error')).toHaveLength(1)
  })

  it('episódio de série envia fila pro Chromecast avançar sozinho na TV', async () => {
    await sdk.castItem({ ...item('e1', 30), SeriesId: 's' }, 30)
    expect(calls.loads[0]).toMatchObject({ autoplay: true, currentTime: 30 })
    const req = calls.loads[0].queueData
    expect(req).toMatchObject({ startIndex: 0, startTime: 30 })
    expect(req.items).toHaveLength(2)
    expect(req.items[0]).toMatchObject({ autoplay: true, startTime: 30 })
    expect(req.items[0].media.customData.itemId).toBe('e1')
    expect(req.items[1]).toMatchObject({ autoplay: true, startTime: 0 })
    expect(req.items[1].media.customData.itemId).toBe('e2')

    // TV avança sozinha pro e2: grava o fim do e1 e o início do e2
    Object.assign(fw.player, { isMediaLoaded: true, playerState: 'PLAYING', currentTime: 30, duration: 1200, mediaInfo: req.items[0].media })
    fire()
    Object.assign(fw.player, { playerState: 'PLAYING', currentTime: 1, duration: 1200, mediaInfo: req.items[1].media })
    fire()
    expect(calls.stopped).toContain(1200)
    expect(calls.start).toEqual(['e1', 'e2'])
  })

  // o RemotePlayer do Android segue preso na mídia antiga; a nova só aparece na lista da sessão
  it('trocar de episódio com o RemotePlayer preso: tela, comandos e próximo seguem a mídia nova', async () => {
    const M = (globalThis as any).chrome.cast.media
    M.PlayRequest = M.PauseRequest = M.SeekRequest = class {}
    const media = (id: number, info: any) => ({ mediaSessionId: id, idleReason: null as string | null, playerState: 'PLAYING', media: { ...info, duration: 1200 }, activeTrackIds: [], at: 0, update: () => {}, addUpdateListener(fn: () => void) { this.update = fn }, getEstimatedTime() { return this.at }, play: vi.fn(), pause: vi.fn(), seek: vi.fn() })
    await sdk.castItem(item('e1'), 0)
    const s = fw.session as any
    const old = media(1, fw.session!.media)
    const obj = { sessionId: 'x', media: [old] }
    s.getSessionObj = () => obj
    Object.assign(fw.player, { isMediaLoaded: true, playerState: 'PLAYING', currentTime: 21, duration: 1200, mediaInfo: old.media })
    fire()
    expect(sdk.getCast()).toMatchObject({ phase: 'playing', media: { itemId: 'e1' } })

    let answer = () => {}
    s.loadMedia = vi.fn((req: any) => new Promise<void>((ok) => {
      answer = () => {
        obj.media.push(media(2, req.media))
        ok()
      }
    }))
    const sent = sdk.castEpisode('e2')
    await vi.waitFor(() => expect(sdk.getCast().phase).toBe('loading'))
    expect(calls.stopped).toEqual([21]) // parou onde estava, não "visto até o fim"
    fire() // a antiga ainda fala: não volta pra tela
    expect(sdk.getCast()).toMatchObject({ phase: 'loading', media: { itemId: 'e2' } })
    answer()
    await sent
    fire()
    expect(sdk.getCast()).toMatchObject({ phase: 'playing', media: { itemId: 'e2' } })

    const now = obj.media[1]
    now.at = 50
    now.update()
    expect(sdk.getCast().time).toBe(50)
    sdk.castPlayPause()
    expect(now.pause).toHaveBeenCalledOnce()
    sdk.castSeek(80)
    expect(now.seek.mock.calls[0][0]).toMatchObject({ currentTime: 80 })
    expect(old.pause).not.toHaveBeenCalled()

    // a nova acaba e sai da lista; a antiga continua lá e não pode voltar
    now.idleReason = 'FINISHED'
    obj.media.pop()
    now.update()
    expect(sdk.getCast()).toMatchObject({ phase: 'ended', media: { itemId: 'e2' } })
  })

  it('TV não responde ao load: avisa o player local na hora e vira erro após o prazo', async () => {
    vi.useFakeTimers()
    try {
      install()
      sdk.resetCastForTests()
      sdk.attachFramework()
      fw.session = new FakeSession()
      fw.session.loadMedia.mockImplementationOnce(() => new Promise(() => {}))
      const sent = vi.fn()
      void sdk.castItem(item('e1'), 0, false, sent)
      await vi.waitFor(() => expect(sdk.getCast().phase).toBe('loading'))
      expect(sent).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(sdk.LOAD_TIMEOUT_MS)
      expect(sdk.getCast().phase).toBe('error')
      expect(sdk.getCast().media?.itemId).toBe('e1')
      expect(calls.logs.map((l) => l.event)).toContain('load-timeout')
    } finally {
      vi.useRealTimers()
    }
  })

  it('RemotePlayer cego (sessão de outro aparelho): usa o status da mídia da sessão', async () => {
    await sdk.castItem(item('e1'), 0)
    const media = fw.session!.media
    fw.session!.getMediaSession = () => ({ idleReason: null, activeTrackIds: [], editTracksInfo: vi.fn(), media: { ...media, duration: 1200 }, playerState: 'PLAYING', getEstimatedTime: () => 12 }) as any
    Object.assign(fw.player, { isMediaLoaded: false, playerState: null, mediaInfo: null })
    fire()
    expect(sdk.getCast().phase).toBe('playing')
    expect(sdk.getCast().time).toBe(12)
    expect(sdk.getCast().media?.itemId).toBe('e1')
  })

  it('session_error encerra a sessão morta pra próxima tentativa reconectar', async () => {
    await sdk.castItem(item('e1'), 0)
    fw.session!.loadMedia.mockRejectedValueOnce({ code: 'session_error', description: 'sessão morta', details: null })
    await expect(sdk.castItem(item('e2'), 0)).rejects.toThrow('session_error: sessão morta')
    expect(sdk.getCast().phase).toBe('off')
  })
})
