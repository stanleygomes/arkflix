import { describe, expect, it } from 'vitest'
import { castReducer, initialCast, showMini, type CastEvent, type CastMedia, type CastState, type PlayerSnapshot } from './machine'

const media: CastMedia = { itemId: 'm1', mediaSourceId: 'm1', playSessionId: 'ps', title: 'Filme', subtitle: '2020', poster: '', duration: 600, tracks: [{ id: 1, title: 'Português', language: 'por' }] }
const snap = (o: Partial<PlayerSnapshot> = {}): PlayerSnapshot => ({ playerState: 'PLAYING', mediaLoaded: true, time: 10, duration: 600, volume: 1, muted: false, activeTrack: null, media, ...o })
const run = (events: CastEvent[], from: CastState = initialCast()) => events.reduce(castReducer, from)
const playing = () => run([{ type: 'session-starting' }, { type: 'session-started', device: 'Sala' }, { type: 'load', media, time: 0 }, { type: 'player', p: snap() }])

describe('máquina do Cast', () => {
  it('conectar, carregar e tocar', () => {
    let s = run([{ type: 'session-starting' }])
    expect(s.phase).toBe('connecting')
    expect(showMini(s)).toBe(false)
    s = run([{ type: 'session-started', device: 'Sala' }], s)
    expect(s.phase).toBe('idle')
    s = run([{ type: 'load', media, time: 30 }], s)
    expect(s.phase).toBe('loading')
    expect(s.time).toBe(30)
    expect(showMini(s)).toBe(true)
    s = run([{ type: 'player', p: snap({ playerState: 'BUFFERING', time: 30 }) }], s)
    expect(s.phase).toBe('buffering')
    s = run([{ type: 'player', p: snap({ time: 31 }) }], s)
    expect(s.phase).toBe('playing')
    expect(s.device).toBe('Sala')
  })

  it('o IDLE que sobra da mídia anterior não derruba o carregamento', () => {
    const s = run([{ type: 'load', media, time: 0 }, { type: 'player', p: snap({ playerState: 'IDLE', mediaLoaded: false, media: null }) }], playing())
    expect(s.phase).toBe('loading')
    expect(s.media).toEqual(media)
  })

  it('TV que não responde ao load vira erro (com tentar de novo); depois de tocar, o prazo não mexe', () => {
    const stuck = run([{ type: 'load', media, time: 0 }, { type: 'load-timeout' }], playing())
    expect(stuck.phase).toBe('error')
    expect(stuck.media).toEqual(media)
    expect(run([{ type: 'load-timeout' }], playing()).phase).toBe('playing')
  })

  it('pausa e volta: otimista na hora, evento confirma', () => {
    let s = run([{ type: 'opt-pause' }], playing())
    expect(s.phase).toBe('paused')
    s = run([{ type: 'player', p: snap({ playerState: 'PAUSED', time: 11 }) }], s)
    expect(s.phase).toBe('paused')
    s = run([{ type: 'opt-play' }], s)
    expect(s.phase).toBe('playing')
  })

  it('seek mostra o tempo na hora e o receptor corrige', () => {
    let s = run([{ type: 'opt-seek', time: 300 }], playing())
    expect(s.time).toBe(300)
    s = run([{ type: 'opt-seek', time: 9999 }], s)
    expect(s.time).toBe(600)
    s = run([{ type: 'player', p: snap({ time: 301 }) }], s)
    expect(s.time).toBe(301)
  })

  it('volume e mudo; legenda', () => {
    let s = run([{ type: 'opt-volume', volume: 0.4 }], playing())
    expect(s.volume).toBe(0.4)
    s = run([{ type: 'opt-mute', muted: true }, { type: 'opt-track', id: 1 }], s)
    expect(s.muted).toBe(true)
    expect(s.activeTrack).toBe(1)
  })

  it('terminar: fica "ended" com a mídia (o app decide o próximo)', () => {
    const s = run([{ type: 'player', p: snap({ playerState: 'IDLE', idleReason: 'FINISHED', time: 600 }) }], playing())
    expect(s.phase).toBe('ended')
    expect(s.media?.itemId).toBe('m1')
    expect(showMini(s)).toBe(true)
  })

  it('a TV recusar o vídeo (IDLE + ERROR): a barra fica em "error", não some', () => {
    let s = run([{ type: 'player', p: snap({ playerState: 'IDLE', idleReason: 'ERROR', mediaLoaded: false }) }], playing())
    expect(s.phase).toBe('error')
    expect(s.media?.itemId).toBe('m1')
    expect(showMini(s)).toBe(true)
    s = run([{ type: 'load', media, time: 0 }], s)
    expect(s.phase).toBe('loading')
  })

  it('erro logo ao carregar também vira "error"', () => {
    const s = run([{ type: 'load', media, time: 0 }, { type: 'player', p: snap({ playerState: 'IDLE', idleReason: 'ERROR', mediaLoaded: false }) }], initialCast())
    expect(s.phase).toBe('error')
  })

  it('próximo: carrega a nova mídia sem passar por "off"', () => {
    const next = { ...media, itemId: 'm2', title: 'Próximo' }
    let s = run([{ type: 'player', p: snap({ playerState: 'IDLE', idleReason: 'FINISHED' }) }], playing())
    s = run([{ type: 'load', media: next, time: 0 }], s)
    expect(s.phase).toBe('loading')
    expect(showMini(s)).toBe(true)
    expect(s.media?.itemId).toBe('m2')
  })

  it('perder a conexão vira "reconnecting" e volta ao que estava', () => {
    let s = run([{ type: 'connection', connected: false }], playing())
    expect(s.phase).toBe('reconnecting')
    expect(showMini(s)).toBe(true)
    s = run([{ type: 'connection', connected: false }], s)
    expect(s.phase).toBe('reconnecting')
    s = run([{ type: 'connection', connected: true }], s)
    expect(s.phase).toBe('playing')
  })

  it('evento do receptor durante a reconexão atualiza sem sair dela, e ao voltar usa o novo', () => {
    let s = run([{ type: 'connection', connected: false }, { type: 'player', p: snap({ playerState: 'PAUSED', time: 50 }) }], playing())
    expect(s.phase).toBe('reconnecting')
    s = run([{ type: 'connection', connected: true }], s)
    expect(s.phase).toBe('paused')
    expect(s.time).toBe(50)
  })

  it('só some quando a sessão acaba de fato', () => {
    expect(run([{ type: 'session-ended' }], playing())).toEqual(initialCast())
    // receptor parou (outro app): sem mídia, mini player some mas a sessão segue
    const s = run([{ type: 'player', p: snap({ playerState: 'IDLE', mediaLoaded: false, media: null }) }], playing())
    expect(s.phase).toBe('idle')
    expect(showMini(s)).toBe(false)
  })

  it('recarregar a página: a sessão volta e o receptor devolve a mídia (customData)', () => {
    const s = run([
      { type: 'session-starting' },
      { type: 'session-started', device: 'Sala' },
      { type: 'player', p: snap({ playerState: 'PAUSED', time: 120 }) },
    ])
    expect(s.phase).toBe('paused')
    expect(s.media?.title).toBe('Filme')
    expect(s.time).toBe(120)
    expect(showMini(s)).toBe(true)
  })

  it('sessão de outro aparelho (mídia sem customData nosso) não quebra', () => {
    const s = run([{ type: 'session-started', device: 'Sala' }, { type: 'player', p: snap({ media: null }) }])
    expect(s.phase).toBe('playing')
    expect(showMini(s)).toBe(false)
  })

  it('falha ao carregar volta pro que estava; eventos sem sessão são ignorados', () => {
    expect(run([{ type: 'load-failed' }], run([{ type: 'session-started', device: 'x' }])).phase).toBe('idle')
    expect(run([{ type: 'player', p: snap() }]).phase).toBe('off')
    expect(run([{ type: 'connection', connected: false }]).phase).toBe('off')
  })
})
