import { describe, expect, it } from 'vitest'
import {
  accountsFromSessions, activeAccount, captureSession, createProfile, deleteProfile, emptyState, firstName, migrate,
  parseState, removeAccount, renameProfile, sessionsOf, upsertAccount, useAccountFor, type RawSession,
} from './profiles'

const m = (server: string, username = 'ana'): RawSession => ({ server, username, token: 't' })

function base() {
  const { state, profile } = createProfile(emptyState(), 'Ana')
  return { state, id: profile.id }
}

describe('perfis', () => {
  it('o 1º perfil vira o atual, o 2º não', () => {
    const { state } = base()
    const two = createProfile(state, 'Bia')
    expect(two.state.current).toBe(state.current)
    expect(two.state.profiles).toHaveLength(2)
    expect(two.profile.color).not.toBe(state.profiles[0].color)
  })

  it('primeiro nome do usuário', () => {
    expect(firstName('ana.silva@exemplo.com')).toBe('Ana')
    expect(firstName('')).toBe('')
  })

  it('renomear ignora nome vazio; apagar o atual solta o atual', () => {
    const { state, id } = base()
    expect(renameProfile(state, id, '  ').profiles[0].name).toBe('Ana')
    expect(renameProfile(state, id, 'Ani').profiles[0].name).toBe('Ani')
    const gone = deleteProfile(state, id)
    expect(gone.profiles).toHaveLength(0)
    expect(gone.current).toBeNull()
  })
})

describe('contas', () => {
  it('entrar de novo na mesma conta troca a sessão em vez de duplicar', () => {
    const { state, id } = base()
    const a = upsertAccount(state, id, { kind: 'arkflix', server: 'https://x.com', username: 'ana', sessions: { music: m('https://x.com/music') } })
    const b = upsertAccount(a, id, { kind: 'arkflix', server: 'https://X.com/', username: 'Ana', sessions: { music: { ...m('https://x.com/music'), token: 'novo' } } })
    expect(b.profiles[0].accounts).toHaveLength(1)
    expect(sessionsOf(b.profiles[0]).music?.token).toBe('novo')
  })

  it('a conta nova passa a responder pelos apps que abriu; dá pra voltar pra outra', () => {
    const { state, id } = base()
    const a = upsertAccount(state, id, { kind: 'navidrome', server: 'https://a.com', username: 'ana', sessions: { music: m('https://a.com') } })
    const b = upsertAccount(a, id, { kind: 'navidrome', server: 'https://b.com', username: 'ana', sessions: { music: m('https://b.com') } })
    const p = b.profiles[0]
    expect(sessionsOf(p).music?.server).toBe('https://b.com')
    const back = useAccountFor(b, id, p.accounts[0].id, 'music')
    expect(sessionsOf(back.profiles[0]).music?.server).toBe('https://a.com')
  })

  it('remover a conta em uso passa o app pra outra, ou deixa sem', () => {
    const { state, id } = base()
    const a = upsertAccount(state, id, { kind: 'navidrome', server: 'https://a.com', username: 'ana', sessions: { music: m('https://a.com') } })
    const b = upsertAccount(a, id, { kind: 'navidrome', server: 'https://b.com', username: 'ana', sessions: { music: m('https://b.com') } })
    const r = removeAccount(b, id, b.profiles[0].accounts[1].id)
    expect(sessionsOf(r.profiles[0]).music?.server).toBe('https://a.com')
    const none = removeAccount(r, id, r.profiles[0].accounts[0].id)
    expect(sessionsOf(none.profiles[0]).music).toBeNull()
  })

  it('token renovado atualiza a conta; sessão que some vira "expirou" sem sumir com a conta', () => {
    const { state, id } = base()
    const a = upsertAccount(state, id, { kind: 'navidrome', server: 'https://a.com', username: 'ana', sessions: { music: m('https://a.com') } })
    const renewed = captureSession(a, 'music', { ...m('https://a.com'), token: 'renovado' })
    expect(sessionsOf(renewed.profiles[0]).music?.token).toBe('renovado')
    const gone = captureSession(renewed, 'music', null)
    const acc = gone.profiles[0].accounts[0]
    expect(acc.expired).toEqual(['music'])
    expect(acc.sessions.music).toBeUndefined()
    expect(activeAccount(gone.profiles[0], 'music')).toBeUndefined()
  })

  it('sem perfil atual, nada é capturado', () => {
    expect(captureSession(emptyState(), 'music', m('https://a.com'))).toEqual(emptyState())
  })
})

describe('migração', () => {
  it('sem sessão antiga, não cria perfil', () => expect(migrate({})).toBeNull())

  it('as 3 sessões do mesmo arkflix-server viram uma conta', () => {
    const accs = accountsFromSessions({ music: m('https://x.com/music'), games: m('https://x.com/games'), cinema: m('https://x.com/cinema') })
    expect(accs).toHaveLength(1)
    expect(accs[0].kind).toBe('arkflix')
    expect(accs[0].server).toBe('https://x.com')
    expect(Object.keys(accs[0].sessions)).toHaveLength(3)
  })

  it('sessões de servidores avulsos viram contas separadas com o tipo de cada app', () => {
    const accs = accountsFromSessions({ music: m('https://nd.com'), cinema: m('https://jf.com') })
    expect(accs.map((a) => a.kind).sort()).toEqual(['jellyfin', 'navidrome'])
  })

  it('o 1º perfil mantém as sessões e leva o nome do usuário', () => {
    const s = migrate({ music: m('https://x.com/music', 'carla.souza') })!
    expect(s.profiles[0].name).toBe('Carla')
    expect(s.current).toBe(s.profiles[0].id)
    expect(sessionsOf(s.profiles[0]).music?.username).toBe('carla.souza')
  })
})

describe('armazenamento', () => {
  it('JSON ruim recomeça vazio', () => {
    expect(parseState('{{')).toEqual(emptyState())
    expect(parseState(null)).toEqual(emptyState())
  })
})
