import { describe, expect, it } from 'vitest'
import {
  accountsFromSessions, appsOf, captureSession, currentProfile, emptyState, firstName, migrateSessions, parseState,
  removeProfile, renameProfile, selectProfile, sessionsOf, setColor, signInProfile, type RawSession,
} from './profiles'

const m = (server: string, username = 'ana', token = 't'): RawSession => ({ server, username, token })
const acc = (username: string, server = 'https://a.com') => ({ kind: 'navidrome' as const, server, username, sessions: { music: m(server, username) } })

describe('perfil = conta', () => {
  it('entrar cria o perfil, ativo, com nome e cor do usuário', () => {
    const s = signInProfile(emptyState(), acc('ana.silva@exemplo.com'))
    expect(s.profiles).toHaveLength(1)
    expect(s.profiles[0].name).toBe('Ana')
    expect(s.current).toBe(s.profiles[0].id)
  })

  it('outra conta vira outro perfil e fica ativa, com cor diferente', () => {
    let s = signInProfile(emptyState(), acc('ana'))
    s = signInProfile(s, acc('bia'))
    expect(s.profiles.map((p) => p.name)).toEqual(['Ana', 'Bia'])
    expect(s.profiles[0].color).not.toBe(s.profiles[1].color)
    expect(currentProfile(s)?.name).toBe('Bia')
  })

  it('entrar de novo na mesma conta não duplica: troca a sessão e mantém nome e cor', () => {
    let s = signInProfile(emptyState(), acc('ana'))
    s = renameProfile(s, s.profiles[0].id, 'Aninha')
    s = signInProfile(s, { ...acc('Ana', 'https://A.com/'), sessions: { music: m('https://a.com', 'ana', 'novo') } })
    expect(s.profiles).toHaveLength(1)
    expect(s.profiles[0].name).toBe('Aninha')
    expect(sessionsOf(s.profiles[0]).music?.token).toBe('novo')
  })

  it('renomear ignora vazio; cor muda; selecionar id que não existe é ignorado', () => {
    let s = signInProfile(emptyState(), acc('ana'))
    const id = s.profiles[0].id
    expect(renameProfile(s, id, '  ').profiles[0].name).toBe('Ana')
    expect(setColor(s, id, '#000000').profiles[0].color).toBe('#000000')
    expect(selectProfile(s, 'x')).toBe(s)
  })

  it('remover o ativo solta o ativo', () => {
    let s = signInProfile(emptyState(), acc('ana'))
    s = removeProfile(s, s.profiles[0].id)
    expect(s.profiles).toHaveLength(0)
    expect(s.current).toBeNull()
  })

  it('as seções vêm das sessões da conta', () => {
    const s = signInProfile(emptyState(), { kind: 'arkflix', server: 'https://x.com', username: 'ana', sessions: { music: m('https://x.com/music'), cinema: m('https://x.com/cinema') } })
    expect(appsOf(s.profiles[0])).toEqual(['music', 'cinema'])
    expect(appsOf(null)).toEqual([])
  })

  it('token renovado atualiza o ativo; sessão que some vira "expirou" sem perder o perfil', () => {
    let s = signInProfile(emptyState(), acc('ana'))
    s = captureSession(s, 'music', m('https://a.com', 'ana', 'renovado'))
    expect(sessionsOf(currentProfile(s)).music?.token).toBe('renovado')
    s = captureSession(s, 'music', null)
    const p = currentProfile(s)!
    expect(p.expired).toEqual(['music'])
    expect(appsOf(p)).toEqual(['music'])
    expect(sessionsOf(p).music).toBeNull()
    expect(captureSession(s, 'games', null)).toBe(s)
  })

  it('sem perfil ativo, nada é capturado', () => {
    expect(captureSession(emptyState(), 'music', m('https://a.com'))).toEqual(emptyState())
  })

  it('primeiro nome', () => {
    expect(firstName('ana.silva@exemplo.com')).toBe('Ana')
    expect(firstName('')).toBe('')
  })
})

describe('migração', () => {
  it('sessões soltas de antes dos perfis: o mesmo arkflix-server vira uma conta', () => {
    const accs = accountsFromSessions({ music: m('https://x.com/music'), games: m('https://x.com/games'), cinema: m('https://x.com/cinema') })
    expect(accs).toHaveLength(1)
    expect(accs[0].kind).toBe('arkflix')
    expect(accs[0].server).toBe('https://x.com')
  })

  it('servidores avulsos viram contas separadas, com o tipo de cada app', () => {
    const accs = accountsFromSessions({ music: m('https://nd.com'), cinema: m('https://jf.com') })
    expect(accs.map((a) => a.kind).sort()).toEqual(['jellyfin', 'navidrome'])
  })

  it('sem sessão antiga, não cria nada; com sessão, o 1º perfil fica ativo', () => {
    expect(migrateSessions({})).toBeNull()
    const s = migrateSessions({ music: m('https://x.com/music', 'carla.souza') })!
    expect(s.profiles[0].name).toBe('Carla')
    expect(s.current).toBe(s.profiles[0].id)
  })

  it('modelo anterior (perfil com várias contas): cada conta vira um perfil, o ativo é o da conta em uso', () => {
    const v1 = {
      v: 1, current: 'p1',
      profiles: [
        {
          id: 'p1', name: 'Casa', color: '#E8C9A0', use: { music: 'a2', cinema: 'a1' },
          accounts: [
            { id: 'a1', kind: 'jellyfin', server: 'https://jf.com', username: 'joao', sessions: { cinema: m('https://jf.com', 'joao') }, expired: [] },
            { id: 'a2', kind: 'navidrome', server: 'https://nd.com', username: 'maria', sessions: { music: m('https://nd.com', 'maria') }, expired: [] },
          ],
        },
        { id: 'p2', name: 'Vazio', color: '#B9D4B0', use: {}, accounts: [] },
        { id: 'p3', name: 'Bia', color: '#A9C7E0', use: {}, accounts: [{ id: 'a3', kind: 'romm', server: 'https://r.com', username: 'bia', sessions: { games: m('https://r.com', 'bia') } }] },
      ],
    }
    const s = parseState(JSON.stringify(v1))
    expect(s.v).toBe(2)
    expect(s.profiles.map((p) => p.name)).toEqual(['Joao', 'Maria', 'Bia'])
    expect(s.profiles[2].color).toBe('#A9C7E0')
    expect(currentProfile(s)?.username).toBe('maria')
  })

  it('JSON ruim recomeça vazio', () => {
    expect(parseState('{{')).toEqual(emptyState())
    expect(parseState(null)).toEqual(emptyState())
  })
})
