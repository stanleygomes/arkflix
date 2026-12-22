import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song } from './api'

// <audio> de mentira: só o que o player usa
class FakeAudio {
  static last: FakeAudio
  src = ''
  currentTime = 0
  duration = 200
  paused = true
  readyState = 4
  volume = 1
  muted = false
  preload = ''
  playbackRate = 1
  buffered = { length: 0, end: () => 0 }
  plays = 0
  private handlers = new Map<string, Array<() => void>>()
  constructor() {
    FakeAudio.last = this
  }
  addEventListener(type: string, fn: () => void) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), fn])
  }
  emit(type: string) {
    for (const fn of this.handlers.get(type) ?? []) fn()
  }
  play() {
    this.plays++
    this.paused = false
    this.emit('play')
    return Promise.resolve()
  }
  pause() {
    this.paused = true
    this.emit('pause')
  }
  load() {}
  removeAttribute(name: string) {
    if (name === 'src') this.src = ''
  }
}

const song = (id: string): Song => ({ id, title: `Faixa ${id}`, duration: 200 })

type Store = typeof import('./store')
let store: Store
let urls: string[]
let handlers: Record<string, (d: { seekTime?: number; seekOffset?: number }) => void>

beforeEach(async () => {
  vi.resetModules()
  urls = []
  handlers = {}
  vi.stubGlobal('Audio', FakeAudio)
  vi.stubGlobal('window', { setTimeout, clearTimeout, addEventListener() {} })
  vi.stubGlobal('document', { addEventListener() {}, visibilityState: 'visible' })
  vi.stubGlobal('navigator', {
    mediaSession: {
      metadata: null,
      setActionHandler: (a: string, fn: (d: object) => void) => (handlers[a] = fn),
      setPositionState() {},
    },
  })
  vi.stubGlobal('MediaMetadata', class {})
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(String(url))
      return new Response(JSON.stringify({ 'subsonic-response': { status: 'ok' } }), { status: 200 })
    }),
  )
  const api = await import('./api')
  api.adoptSession({ server: 'https://musica.exemplo.com', username: 'bia', name: 'Bia', token: 't', salt: 's' })
  store = await import('./store')
})

afterEach(() => vi.unstubAllGlobals())

const submissions = () => urls.filter((u) => u.includes('/rest/scrobble') && u.includes('submission=true')).length

describe('player do Music', () => {
  it('repetir esta conta um play a cada volta', async () => {
    store.playList([song('a')])
    store.cycleRepeat()
    store.cycleRepeat()
    expect(store.getPlayer().repeat).toBe('one')
    const a = FakeAudio.last
    a.currentTime = 150
    a.emit('timeupdate')
    await Promise.resolve()
    expect(submissions()).toBe(1)
    a.emit('ended')
    a.currentTime = 150
    a.emit('timeupdate')
    await Promise.resolve()
    expect(submissions()).toBe(2)
  })

  it('o que entra na fila com o aleatório ligado continua ao desligar', () => {
    store.playList([song('a'), song('b'), song('c')], 0, { shuffle: true })
    store.addToQueue([song('d')])
    store.playNext([song('e')])
    store.toggleShuffle()
    const ids = store.getPlayer().queue.map((s) => s.id)
    expect(ids).toHaveLength(5)
    expect(ids).toEqual(expect.arrayContaining(['a', 'b', 'c', 'd', 'e']))
    expect(ids[ids.length - 1]).toBe('d')
    expect(store.currentSong()?.id).toBe(ids[store.getPlayer().index])
    // a próxima é a que foi pedida pra tocar em seguida
    expect(ids[store.getPlayer().index + 1]).toBe('e')
  })

  it('o que sai da fila com o aleatório ligado não volta ao desligar', () => {
    store.playList([song('a'), song('b'), song('c')], 0, { shuffle: true })
    const removed = store.getPlayer().queue[2].id
    store.removeFromQueue(2)
    store.toggleShuffle()
    const ids = store.getPlayer().queue.map((s) => s.id)
    expect(ids).toHaveLength(2)
    expect(ids).not.toContain(removed)
  })

  it('pausar pela tecla de mídia com a música parada não volta a tocar', () => {
    store.startPlayer()
    store.playList([song('a')])
    const a = FakeAudio.last
    a.pause()
    const plays = a.plays
    handlers.pause({})
    expect(a.paused).toBe(true)
    expect(a.plays).toBe(plays)
    handlers.play({})
    handlers.play({})
    expect(a.paused).toBe(false)
  })
})

describe('player do Music depois do F5', () => {
  it('voltar no meio de uma faixa já contada não conta o play de novo', async () => {
    const saved = { queue: [song('a')], index: 0, time: 150, volume: 1, muted: false, repeat: 'off' }
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (k === 'arkflix-music-player' ? JSON.stringify(saved) : null),
      setItem() {},
      removeItem() {},
    })
    store.startPlayer()
    const a = FakeAudio.last
    a.currentTime = 160
    a.emit('timeupdate')
    await Promise.resolve()
    expect(submissions()).toBe(0)
  })

  it('voltar antes da metade conta quando chegar lá', async () => {
    const saved = { queue: [song('a')], index: 0, time: 30, volume: 1, muted: false, repeat: 'off' }
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (k === 'arkflix-music-player' ? JSON.stringify(saved) : null),
      setItem() {},
      removeItem() {},
    })
    store.startPlayer()
    const a = FakeAudio.last
    a.currentTime = 120
    a.emit('timeupdate')
    await Promise.resolve()
    expect(submissions()).toBe(1)
  })
})

describe('nota', () => {
  it('manda as notas de um item em ordem, uma por vez', async () => {
    const sent: string[] = []
    const pending: Array<() => void> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (url: string) =>
          new Promise<Response>((resolve) => {
            sent.push(new URL(url).searchParams.get('rating') ?? '')
            pending.push(() => resolve(new Response(JSON.stringify({ 'subsonic-response': { status: 'ok' } }), { status: 200 })))
          }),
      ),
    )
    const flush = () => new Promise((r) => setTimeout(r, 0))
    const first = store.rate('x', 4)
    const second = store.rate('x', 5)
    expect(store.getPlayer().ratings.x).toBe(5)
    await flush()
    expect(sent).toEqual(['4'])
    pending.shift()!()
    await first
    await flush()
    expect(sent).toEqual(['4', '5'])
    pending.shift()!()
    await second
    expect(store.getPlayer().ratings.x).toBe(5)
  })
})
