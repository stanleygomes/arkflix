import { describe, expect, it } from 'vitest'
import { ago, clock, isGoogleLogin, isVideoId, readPage, videoCard, videosQuery, type Video } from './api'

describe('videos', () => {
  it('lê a página da URL e monta a consulta', () => {
    expect(['pagina=3', 'pagina=-1', 'pagina=1.5', ''].map((q) => readPage(new URLSearchParams(q)))).toEqual([3, 1, 1, 1])
    expect(new URLSearchParams(videosQuery({ q: 'edição', channel: 'UCa', page: 3 })).toString()).toBe('limit=24&offset=48&q=edi%C3%A7%C3%A3o&channel=UCa')
    expect(videosQuery({ q: ' ', channel: '', page: 1 })).toBe('limit=24&offset=0')
  })

  it('formata duração e data', () => {
    expect([0, 59, 600, 3723].map(clock)).toEqual(['', '0:59', '10:00', '1:02:03'])
    const now = Date.parse('2026-12-20T12:00:00Z')
    expect(ago('2026-12-20T11:30:00Z', now)).toBe('agora há pouco')
    expect(ago('2026-12-20T07:00:00Z', now)).toBe('há 5 h')
    expect(ago('2026-12-19T10:00:00Z', now)).toBe('ontem')
    expect(ago('2026-12-17T10:00:00Z', now)).toBe('há 3 dias')
    expect(ago('', now)).toBe('')
  })

  it('só aceita id de vídeo e login do Google de verdade', () => {
    expect(isVideoId('dQw4w9WgXcQ')).toBe(true)
    expect(isVideoId('../../outro')).toBe(false)
    expect(isGoogleLogin('https://accounts.google.com/o/oauth2/v2/auth?x=1')).toBe(true)
    expect(isGoogleLogin('https://accounts.google.com.example.com/')).toBe(false)
    expect(isGoogleLogin('javascript:alert(1)')).toBe(false)
  })

  it('o card de um short diz que é short', () => {
    const v = { id: 'x', title: 't', channel: 'c', publishedAt: '', seconds: 50, short: true, description: '' } as Video
    expect(videoCard(v).badge).toBe('short')
    expect(videoCard({ ...v, short: false }).badge).toBe('0:50')
  })
})
